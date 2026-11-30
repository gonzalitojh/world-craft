/**
 * Operaciones inmutables sobre el documento de mapa v3 (#154, #155).
 *
 * Cada función devuelve un documento nuevo (o el mismo si no hay cambios) y un
 * resultado tipado. Nunca lanza por datos del usuario: los límites, los IDs, los
 * nombres, los estilos, las geometrías y las etiquetas se validan antes de tocar
 * el documento.
 *
 * Reglas de edición:
 * - Las features solo se crean, mueven o borran en capas existentes y
 *   desbloqueadas.
 * - La geometría debe pertenecer a la familia de la capa (`region` → polígono,
 *   `path` → línea, `point` → punto).
 * - Los polígonos con agujeros no admiten edición de geometría
 *   (`feature-read-only`), pero sí borrado, duplicado y etiqueta.
 * - Las operaciones en lote devuelven un único documento para que el historial
 *   las trate como un solo paso.
 * - `replaceFeatures` es atómica: si un elemento falla, no se aplica nada.
 */
import {
  MAP_DOCUMENT_LIMITS,
  MAP_DOCUMENT_VERSION,
  MAP_ELEMENT_ID_PATTERN,
  MAP_DOCUMENT_FORMAT,
  MAP_LABEL_SIZE_MAX,
  MAP_LABEL_SIZE_MIN,
  MAP_LABEL_TEXT_MAX_LENGTH,
  countMapLabels,
  isMapLayerKind,
  normalizeMapLabelText,
  type MapDocument,
  type MapFeature,
  type MapFeatureProperties,
  type MapGeometry,
  type MapLabel,
  type MapLabelColorRole,
  type MapLayer,
} from '../../../shared/maps/document';
import {
  createDefaultMapLayerStyle,
  isMapColorRole,
  isMapLabelColorRole,
  type MapLayerStyleSettings,
} from '../../../shared/maps/kinds';
import { sanitizeMapProperties } from '../../../shared/maps/geojson';
import {
  countVertices,
  isGeometryAllowedInLayer,
  isReadOnlyGeometry,
  normalizeDraftGeometry,
  offsetGeometry,
} from './geometry';

/** Códigos estables de rechazo de una operación. */
export type MapOperationErrorCode =
  | 'not-found'
  | 'layer-locked'
  | 'feature-read-only'
  | 'limit-layers'
  | 'limit-features'
  | 'limit-labels'
  | 'limit-vertices'
  | 'invalid-id'
  | 'invalid-geometry'
  | 'invalid-label'
  | 'invalid-name'
  | 'invalid-style'
  | 'duplicate-id';

/** Resultado tipado de una operación sobre el documento. */
export type MapOperationResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly error: { readonly code: MapOperationErrorCode };
    };

/** Resultado de una operación que devuelve un documento. */
export type MapDocumentOperation = MapOperationResult<{
  readonly document: MapDocument;
}>;

/** Resultado de una operación que devuelve un documento y una feature. */
export type MapFeatureOperation = MapOperationResult<{
  readonly document: MapDocument;
  readonly feature: MapFeature;
}>;

/** Resultado de una operación que devuelve un documento y una capa. */
export type MapLayerOperation = MapOperationResult<{
  readonly document: MapDocument;
  readonly layer: MapLayer;
}>;

/** Entrada para crear una feature. */
export interface MapAddFeatureInput {
  readonly id: string;
  readonly layerId: string;
  readonly geometry: MapGeometry;
  readonly properties?: MapFeatureProperties | undefined;
}

/** Desplazamiento por defecto al duplicar una feature, en grados. */
export const MAP_DUPLICATE_OFFSET_DEGREES = 0.00001;

/** Opciones al duplicar una feature. */
export interface MapDuplicateFeatureOptions {
  /** Desplazamiento en grados; por defecto `0,00001°`. */
  readonly offsetDegrees?: number | undefined;
}

/** Entrada para crear una capa. */
export interface MapCreateLayerInput {
  readonly id: string;
  readonly name: string;
  readonly kind: MapLayer['kind'];
}

/** Parche parcial de estilo de capa. */
export interface MapLayerStylePatch {
  readonly fill?: MapLayer['style']['fill'];
  readonly stroke?: MapLayer['style']['stroke'];
  readonly width?: number | null;
  readonly opacity?: number | null;
}

function success<T>(value: T): MapOperationResult<T> {
  return { ok: true, value };
}

function failure(code: MapOperationErrorCode): MapOperationResult<never> {
  return { ok: false, error: { code } };
}

function hasValidId(id: string): boolean {
  return typeof id === 'string' && MAP_ELEMENT_ID_PATTERN.test(id);
}

function readLayerName(name: string): string | null {
  if (typeof name !== 'string') {
    return null;
  }

  const trimmed = name.trim();

  if (
    trimmed.length === 0 ||
    trimmed.length > MAP_DOCUMENT_LIMITS.maxLayerNameLength ||
    /[\p{Cc}]/u.test(trimmed)
  ) {
    return null;
  }

  return trimmed;
}

function withDocument(
  document: MapDocument,
  changes: Partial<Pick<MapDocument, 'layers' | 'features'>>,
): MapDocument {
  return {
    format: MAP_DOCUMENT_FORMAT,
    version: MAP_DOCUMENT_VERSION,
    layers: changes.layers ?? document.layers,
    features: changes.features ?? document.features,
  };
}

function findLayer(
  document: MapDocument,
  layerId: string,
): MapLayer | undefined {
  return document.layers.find((layer) => layer.id === layerId);
}

function findFeature(
  document: MapDocument,
  featureId: string,
): MapFeature | undefined {
  return document.features.find((feature) => feature.id === featureId);
}

function validateEditableFeature(
  document: MapDocument,
  feature: MapFeature,
): MapOperationErrorCode | null {
  const layer = findLayer(document, feature.layerId);

  if (layer === undefined) {
    return 'not-found';
  }

  if (layer.locked) {
    return 'layer-locked';
  }

  return null;
}

function validateGeometryForLayer(
  geometry: MapGeometry,
  layer: MapLayer,
): MapOperationErrorCode | null {
  if (!isGeometryAllowedInLayer(geometry.type, layer.kind)) {
    return 'invalid-geometry';
  }

  if (countVertices(geometry) > MAP_DOCUMENT_LIMITS.maxVerticesPerFeature) {
    return 'limit-vertices';
  }

  return null;
}

function createFeature(
  input: MapAddFeatureInput,
  overrides?: {
    readonly id?: string;
    readonly geometry?: MapGeometry;
    readonly properties?: MapFeatureProperties;
  },
): MapFeature {
  return {
    id: overrides?.id ?? input.id,
    layerId: input.layerId,
    geometry: overrides?.geometry ?? input.geometry,
    properties:
      overrides?.properties ?? sanitizeMapProperties(input.properties ?? {}),
  };
}

function validStylePatch(patch: MapLayerStylePatch): boolean {
  if (patch.fill !== undefined && patch.fill !== null) {
    if (!isMapColorRole(patch.fill)) {
      return false;
    }
  }

  if (patch.stroke !== undefined && patch.stroke !== null) {
    if (!isMapColorRole(patch.stroke)) {
      return false;
    }
  }

  if (patch.width !== undefined && patch.width !== null) {
    if (!Number.isFinite(patch.width) || patch.width < 0.5 || patch.width > 8) {
      return false;
    }
  }

  if (patch.opacity !== undefined && patch.opacity !== null) {
    if (
      !Number.isFinite(patch.opacity) ||
      patch.opacity < 0 ||
      patch.opacity > 1
    ) {
      return false;
    }
  }

  return true;
}

/** Añade una feature al final de su capa (encima del resto). */
export function addFeature(
  document: MapDocument,
  input: MapAddFeatureInput,
): MapFeatureOperation {
  if (!hasValidId(input.id)) {
    return failure('invalid-id');
  }

  if (findFeature(document, input.id) !== undefined) {
    return failure('duplicate-id');
  }

  const layer = findLayer(document, input.layerId);

  if (layer === undefined) {
    return failure('not-found');
  }

  if (layer.locked) {
    return failure('layer-locked');
  }

  if (document.features.length >= MAP_DOCUMENT_LIMITS.maxFeatures) {
    return failure('limit-features');
  }

  const normalized = normalizeDraftGeometry(input.geometry);

  if (!normalized.ok) {
    return failure(
      normalized.error.code === 'limit-vertices'
        ? 'limit-vertices'
        : 'invalid-geometry',
    );
  }

  const geometryError = validateGeometryForLayer(normalized.geometry, layer);

  if (geometryError !== null) {
    return failure(geometryError);
  }

  const feature = createFeature(input, { geometry: normalized.geometry });

  return success({
    document: withDocument(document, {
      features: [...document.features, feature],
    }),
    feature,
  });
}

/** Sustituye la geometría de una feature conservando su capa y propiedades. */
export function updateFeatureGeometry(
  document: MapDocument,
  featureId: string,
  geometry: MapGeometry,
): MapFeatureOperation {
  const feature = findFeature(document, featureId);

  if (feature === undefined) {
    return failure('not-found');
  }

  const layer = findLayer(document, feature.layerId);

  if (layer === undefined) {
    return failure('not-found');
  }

  if (layer.locked) {
    return failure('layer-locked');
  }

  if (isReadOnlyGeometry(feature.geometry)) {
    return failure('feature-read-only');
  }

  const normalized = normalizeDraftGeometry(geometry);

  if (!normalized.ok) {
    return failure(
      normalized.error.code === 'limit-vertices'
        ? 'limit-vertices'
        : 'invalid-geometry',
    );
  }

  if (isReadOnlyGeometry(normalized.geometry)) {
    return failure('feature-read-only');
  }

  const geometryError = validateGeometryForLayer(normalized.geometry, layer);

  if (geometryError !== null) {
    return failure(geometryError);
  }

  const nextFeature: MapFeature = { ...feature, geometry: normalized.geometry };

  return success({
    document: withDocument(document, {
      features: document.features.map((entry) =>
        entry.id === featureId ? nextFeature : entry,
      ),
    }),
    feature: nextFeature,
  });
}

/** Elimina una feature de una capa desbloqueada. */
export function removeFeature(
  document: MapDocument,
  featureId: string,
): MapDocumentOperation {
  const feature = findFeature(document, featureId);

  if (feature === undefined) {
    return failure('not-found');
  }

  const featureError = validateEditableFeature(document, feature);

  if (featureError !== null) {
    return failure(featureError);
  }

  return success({
    document: withDocument(document, {
      features: document.features.filter((entry) => entry.id !== featureId),
    }),
  });
}

/**
 * Duplica una feature con un ID nuevo.
 *
 * La copia se inserta justo encima del original (índice siguiente) y se desplaza
 * ligeramente para que no quede exactamente superpuesta. Si el desplazamiento
 * no produce una geometría válida, se conserva la original.
 */
export function duplicateFeature(
  document: MapDocument,
  featureId: string,
  newId: string,
  options: MapDuplicateFeatureOptions = {},
): MapFeatureOperation {
  if (!hasValidId(newId)) {
    return failure('invalid-id');
  }

  if (findFeature(document, newId) !== undefined) {
    return failure('duplicate-id');
  }

  const source = findFeature(document, featureId);

  if (source === undefined) {
    return failure('not-found');
  }

  const layer = findLayer(document, source.layerId);

  if (layer === undefined) {
    return failure('not-found');
  }

  if (layer.locked) {
    return failure('layer-locked');
  }

  if (document.features.length >= MAP_DOCUMENT_LIMITS.maxFeatures) {
    return failure('limit-features');
  }

  const offset = options.offsetDegrees ?? MAP_DUPLICATE_OFFSET_DEGREES;
  const safeOffset = Number.isFinite(offset) ? offset : 0;
  const shifted =
    safeOffset === 0
      ? source.geometry
      : offsetGeometry(source.geometry, [safeOffset, safeOffset]);
  const normalized = normalizeDraftGeometry(shifted);
  const geometry = normalized.ok ? normalized.geometry : source.geometry;

  const duplicate: MapFeature = {
    id: newId,
    layerId: source.layerId,
    geometry,
    properties: { ...source.properties },
    ...(source.label === undefined ? {} : { label: { ...source.label } }),
  };
  const index = document.features.findIndex((entry) => entry.id === featureId);
  const features = [...document.features];

  features.splice(index + 1, 0, duplicate);

  return success({
    document: withDocument(document, { features }),
    feature: duplicate,
  });
}

/** Resultado de una operación que devuelve un documento y varias features. */
export type MapFeaturesOperation = MapOperationResult<{
  readonly document: MapDocument;
  readonly features: readonly MapFeature[];
}>;

function normalizeFeatureLabel(label: MapLabel): MapLabel | null {
  if (typeof label !== 'object' || label === null) {
    return null;
  }

  if (typeof label.text !== 'string') {
    return null;
  }

  const text = normalizeMapLabelText(label.text);

  if (text.length < 1 || text.length > MAP_LABEL_TEXT_MAX_LENGTH) {
    return null;
  }

  if (
    !Number.isInteger(label.size) ||
    label.size < MAP_LABEL_SIZE_MIN ||
    label.size > MAP_LABEL_SIZE_MAX
  ) {
    return null;
  }

  if (label.color !== null && !isMapLabelColorRole(label.color)) {
    return null;
  }

  if (typeof label.halo !== 'boolean') {
    return null;
  }

  return {
    text,
    size: label.size,
    color: label.color as MapLabelColorRole | null,
    halo: label.halo,
  };
}

function sameLabel(first: MapLabel, second: MapLabel): boolean {
  return (
    first.text === second.text &&
    first.size === second.size &&
    first.color === second.color &&
    first.halo === second.halo
  );
}

/**
 * Crea o edita la etiqueta de una feature.
 *
 * Normaliza el texto, valida tamaño/color/halo, exige una capa desbloqueada y
 * respeta el máximo de etiquetas del documento. Un cambio sin efecto devuelve
 * el mismo documento para no crear un paso de historial vacío.
 */
export function setFeatureLabel(
  document: MapDocument,
  featureId: string,
  label: MapLabel,
): MapFeatureOperation {
  const feature = findFeature(document, featureId);

  if (feature === undefined) {
    return failure('not-found');
  }

  const layer = findLayer(document, feature.layerId);

  if (layer === undefined) {
    return failure('not-found');
  }

  if (layer.locked) {
    return failure('layer-locked');
  }

  const normalized = normalizeFeatureLabel(label);

  if (normalized === null) {
    return failure('invalid-label');
  }

  const current = feature.label;

  if (current !== undefined && sameLabel(current, normalized)) {
    return success({ document, feature });
  }

  if (
    current === undefined &&
    countMapLabels(document) >= MAP_DOCUMENT_LIMITS.maxLabels
  ) {
    return failure('limit-labels');
  }

  const nextFeature: MapFeature = { ...feature, label: normalized };

  return success({
    document: withDocument(document, {
      features: document.features.map((entry) =>
        entry.id === featureId ? nextFeature : entry,
      ),
    }),
    feature: nextFeature,
  });
}

/**
 * Quita la etiqueta de una feature.
 *
 * Si la feature no tenía etiqueta devuelve el mismo documento sin error y sin
 * paso de historial.
 */
export function removeFeatureLabel(
  document: MapDocument,
  featureId: string,
): MapFeatureOperation {
  const feature = findFeature(document, featureId);

  if (feature === undefined) {
    return failure('not-found');
  }

  const layer = findLayer(document, feature.layerId);

  if (layer === undefined) {
    return failure('not-found');
  }

  if (layer.locked) {
    return failure('layer-locked');
  }

  if (feature.label === undefined) {
    return success({ document, feature });
  }

  const nextFeature: MapFeature = {
    id: feature.id,
    layerId: feature.layerId,
    geometry: feature.geometry,
    properties: feature.properties,
  };

  return success({
    document: withDocument(document, {
      features: document.features.map((entry) =>
        entry.id === featureId ? nextFeature : entry,
      ),
    }),
    feature: nextFeature,
  });
}

/**
 * Desplaza en lote un conjunto de features como una única operación.
 *
 * Acepta un delta uniforme (grados en longitud y latitud) o un par
 * `[longitud, latitud]` para arrastrar la selección en cualquier dirección.
 * Rechaza agujeros (solo lectura) y capas bloqueadas antes de tocar nada. Aplica
 * `offsetGeometry` y vuelve a validar geometría, familia y vértices. Un delta
 * nulo o sin IDs devuelve el mismo documento.
 */
export function offsetFeatures(
  document: MapDocument,
  featureIds: readonly string[],
  deltaDegrees: number | readonly [number, number],
): MapDocumentOperation {
  const ids = [...new Set(featureIds)];
  const [deltaLongitude, deltaLatitude] = Array.isArray(deltaDegrees)
    ? [
        Number.isFinite(deltaDegrees[0]) ? deltaDegrees[0] : 0,
        Number.isFinite(deltaDegrees[1]) ? deltaDegrees[1] : 0,
      ]
    : [
        Number.isFinite(deltaDegrees) ? deltaDegrees : 0,
        Number.isFinite(deltaDegrees) ? deltaDegrees : 0,
      ];

  if (ids.length === 0 || (deltaLongitude === 0 && deltaLatitude === 0)) {
    return success({ document });
  }

  const targets: MapFeature[] = [];

  for (const featureId of ids) {
    const feature = findFeature(document, featureId);

    if (feature === undefined) {
      return failure('not-found');
    }

    const featureError = validateEditableFeature(document, feature);

    if (featureError !== null) {
      return failure(featureError);
    }

    if (isReadOnlyGeometry(feature.geometry)) {
      return failure('feature-read-only');
    }

    targets.push(feature);
  }

  const shiftedById = new Map<string, MapFeature>();

  for (const feature of targets) {
    const layer = findLayer(document, feature.layerId);

    if (layer === undefined) {
      return failure('not-found');
    }

    const normalized = normalizeDraftGeometry(
      offsetGeometry(feature.geometry, [deltaLongitude, deltaLatitude]),
    );

    if (!normalized.ok) {
      return failure(
        normalized.error.code === 'limit-vertices'
          ? 'limit-vertices'
          : 'invalid-geometry',
      );
    }

    const geometryError = validateGeometryForLayer(normalized.geometry, layer);

    if (geometryError !== null) {
      return failure(geometryError);
    }

    shiftedById.set(feature.id, { ...feature, geometry: normalized.geometry });
  }

  const features = document.features.map(
    (feature) => shiftedById.get(feature.id) ?? feature,
  );

  return success({ document: withDocument(document, { features }) });
}

/**
 * Borra en lote un conjunto de features como una única operación.
 *
 * Es atómica: si algún ID no existe o pertenece a una capa bloqueada no se
 * borra nada. Los polígonos con agujeros se pueden borrar.
 */
export function removeFeatures(
  document: MapDocument,
  featureIds: readonly string[],
): MapDocumentOperation {
  const ids = new Set(featureIds);

  if (ids.size === 0) {
    return success({ document });
  }

  for (const featureId of ids) {
    const feature = findFeature(document, featureId);

    if (feature === undefined) {
      return failure('not-found');
    }

    const featureError = validateEditableFeature(document, feature);

    if (featureError !== null) {
      return failure(featureError);
    }
  }

  return success({
    document: withDocument(document, {
      features: document.features.filter((feature) => !ids.has(feature.id)),
    }),
  });
}

/**
 * Duplica en lote un conjunto de features como una única operación.
 *
 * Cada copia se inserta justo encima de su original y conserva etiqueta y
 * propiedades. Los agujeros se conservan con el desplazamiento indicado. Es
 * atómica: si un ID falla (inexistente, capa bloqueada, límite o geometría no
 * válida) no se aplica ninguna copia. Devuelve las copias en el orden pedido.
 */
export function duplicateFeatures(
  document: MapDocument,
  featureIds: readonly string[],
  generateId: () => string,
  offsetDegrees: number = MAP_DUPLICATE_OFFSET_DEGREES,
): MapFeaturesOperation {
  const ids = [...new Set(featureIds)];

  if (ids.length === 0) {
    return success({ document, features: [] });
  }

  if (document.features.length + ids.length > MAP_DOCUMENT_LIMITS.maxFeatures) {
    return failure('limit-features');
  }

  const sources: MapFeature[] = [];

  for (const featureId of ids) {
    const feature = findFeature(document, featureId);

    if (feature === undefined) {
      return failure('not-found');
    }

    const featureError = validateEditableFeature(document, feature);

    if (featureError !== null) {
      return failure(featureError);
    }

    sources.push(feature);
  }

  const existingIds = new Set(document.features.map((feature) => feature.id));
  const safeOffset = Number.isFinite(offsetDegrees) ? offsetDegrees : 0;
  const copies: MapFeature[] = [];

  for (const source of sources) {
    const layer = findLayer(document, source.layerId);

    if (layer === undefined) {
      return failure('not-found');
    }

    let newId = generateId();
    let attempts = 0;

    while (!hasValidId(newId) || existingIds.has(newId)) {
      if (attempts > 10_000) {
        return failure('invalid-id');
      }

      attempts += 1;
      newId = generateId();
    }

    existingIds.add(newId);

    const shifted =
      safeOffset === 0
        ? source.geometry
        : offsetGeometry(source.geometry, [safeOffset, safeOffset]);
    const normalized = normalizeDraftGeometry(shifted);

    if (!normalized.ok) {
      return failure(
        normalized.error.code === 'limit-vertices'
          ? 'limit-vertices'
          : 'invalid-geometry',
      );
    }

    const geometryError = validateGeometryForLayer(normalized.geometry, layer);

    if (geometryError !== null) {
      return failure(geometryError);
    }

    copies.push({
      id: newId,
      layerId: source.layerId,
      geometry: normalized.geometry,
      properties: { ...source.properties },
      ...(source.label === undefined ? {} : { label: { ...source.label } }),
    });
  }

  const copyBySourceId = new Map<string, MapFeature>();

  for (const [index, source] of sources.entries()) {
    const copy = copies[index];

    if (copy !== undefined) {
      copyBySourceId.set(source.id, copy);
    }
  }

  const features: MapFeature[] = [];

  for (const feature of document.features) {
    features.push(feature);

    const copy = copyBySourceId.get(feature.id);

    if (copy !== undefined) {
      features.push(copy);
    }
  }

  return success({
    document: withDocument(document, { features }),
    features: copies,
  });
}

/**
 * Sustituye la lista completa de features de forma atómica.
 *
 * Es la vía de la importación GeoJSON: el renderer calcula la lista fusionada y
 * la aplica como un único paso. Las features ya existentes se conservan tal
 * cual; las nuevas se validan contra su capa (existente y desbloqueada). No se
 * puede eliminar contenido de una capa bloqueada.
 */
export function replaceFeatures(
  document: MapDocument,
  features: readonly MapFeature[],
): MapOperationResult<{
  readonly document: MapDocument;
  readonly added: number;
}> {
  if (!Array.isArray(features)) {
    return failure('invalid-geometry');
  }

  const existing = new Map(
    document.features.map((feature) => [feature.id, feature]),
  );
  const seen = new Set<string>();
  const nextFeatures: MapFeature[] = [];
  let added = 0;

  for (const candidate of features) {
    if (!hasValidId(candidate.id)) {
      return failure('invalid-id');
    }

    if (seen.has(candidate.id)) {
      return failure('duplicate-id');
    }

    seen.add(candidate.id);

    const previous = existing.get(candidate.id);

    if (previous !== undefined) {
      nextFeatures.push(previous);
      continue;
    }

    const layer = findLayer(document, candidate.layerId);

    if (layer === undefined) {
      return failure('not-found');
    }

    if (layer.locked) {
      return failure('layer-locked');
    }

    const normalized = normalizeDraftGeometry(candidate.geometry);

    if (!normalized.ok) {
      return failure(
        normalized.error.code === 'limit-vertices'
          ? 'limit-vertices'
          : 'invalid-geometry',
      );
    }

    const geometryError = validateGeometryForLayer(normalized.geometry, layer);

    if (geometryError !== null) {
      return failure(geometryError);
    }

    nextFeatures.push({
      id: candidate.id,
      layerId: candidate.layerId,
      geometry: normalized.geometry,
      properties: sanitizeMapProperties(candidate.properties),
    });
    added += 1;
  }

  const kept = new Set(seen);

  for (const feature of document.features) {
    if (kept.has(feature.id)) {
      continue;
    }

    const layer = findLayer(document, feature.layerId);

    if (layer?.locked === true) {
      return failure('layer-locked');
    }
  }

  if (nextFeatures.length > MAP_DOCUMENT_LIMITS.maxFeatures) {
    return failure('limit-features');
  }

  return success({
    document: withDocument(document, { features: nextFeatures }),
    added,
  });
}

/** Crea una capa al frente (final del array) con estilo heredado. */
export function createLayer(
  document: MapDocument,
  input: MapCreateLayerInput,
): MapLayerOperation {
  if (document.layers.length >= MAP_DOCUMENT_LIMITS.maxLayers) {
    return failure('limit-layers');
  }

  if (!hasValidId(input.id)) {
    return failure('invalid-id');
  }

  if (findLayer(document, input.id) !== undefined) {
    return failure('duplicate-id');
  }
  if (!isMapLayerKind(input.kind)) {
    return failure('invalid-style');
  }

  const name = readLayerName(input.name);

  if (name === null) {
    return failure('invalid-name');
  }

  const layer: MapLayer = {
    id: input.id,
    name,
    kind: input.kind,
    visible: true,
    locked: false,
    style: createDefaultMapLayerStyle(),
  };

  return success({
    document: withDocument(document, { layers: [...document.layers, layer] }),
    layer,
  });
}

/** Renombra una capa; el nombre se recorta y se valida. */
export function renameLayer(
  document: MapDocument,
  layerId: string,
  name: string,
): MapLayerOperation {
  const layer = findLayer(document, layerId);

  if (layer === undefined) {
    return failure('not-found');
  }

  const validName = readLayerName(name);

  if (validName === null) {
    return failure('invalid-name');
  }

  const nextLayer: MapLayer = { ...layer, name: validName };

  return success({
    document: withDocument(document, {
      layers: document.layers.map((entry) =>
        entry.id === layerId ? nextLayer : entry,
      ),
    }),
    layer: nextLayer,
  });
}

/** Elimina una capa y todas sus features. */
export function deleteLayer(
  document: MapDocument,
  layerId: string,
): MapDocumentOperation {
  const layer = findLayer(document, layerId);

  if (layer === undefined) {
    return failure('not-found');
  }

  return success({
    document: withDocument(document, {
      layers: document.layers.filter((entry) => entry.id !== layerId),
      features: document.features.filter(
        (feature) => feature.layerId !== layerId,
      ),
    }),
  });
}

/**
 * Sube o baja una capa en el orden de pintado.
 *
 * `up` la acerca al frente (índice mayor) y `down` la aleja. Si ya está en el
 * extremo, devuelve el mismo documento sin error.
 */
export function reorderLayer(
  document: MapDocument,
  layerId: string,
  direction: 'up' | 'down',
): MapDocumentOperation {
  const index = document.layers.findIndex((layer) => layer.id === layerId);

  if (index < 0) {
    return failure('not-found');
  }

  const target = direction === 'up' ? index + 1 : index - 1;

  if (target < 0 || target >= document.layers.length) {
    return success({ document });
  }

  const layers = [...document.layers];
  const current = layers[index];
  const swap = layers[target];

  if (current === undefined || swap === undefined) {
    return success({ document });
  }

  layers[index] = swap;
  layers[target] = current;

  return success({ document: withDocument(document, { layers }) });
}

/** Cambia la visibilidad de una capa. */
export function setLayerVisible(
  document: MapDocument,
  layerId: string,
  visible: boolean,
): MapDocumentOperation {
  const layer = findLayer(document, layerId);

  if (layer === undefined) {
    return failure('not-found');
  }

  if (layer.visible === visible) {
    return success({ document });
  }

  return success({
    document: withDocument(document, {
      layers: document.layers.map((entry) =>
        entry.id === layerId ? { ...entry, visible } : entry,
      ),
    }),
  });
}

/** Cambia el bloqueo de una capa. */
export function setLayerLocked(
  document: MapDocument,
  layerId: string,
  locked: boolean,
): MapDocumentOperation {
  const layer = findLayer(document, layerId);

  if (layer === undefined) {
    return failure('not-found');
  }

  if (layer.locked === locked) {
    return success({ document });
  }

  return success({
    document: withDocument(document, {
      layers: document.layers.map((entry) =>
        entry.id === layerId ? { ...entry, locked } : entry,
      ),
    }),
  });
}

/**
 * Fusiona parcialmente el estilo de una capa.
 *
 * `null` restablece la herencia del tipo. Un cambio sin efecto devuelve el mismo
 * documento para que el historial no cree pasos vacíos.
 */
export function setLayerStyle(
  document: MapDocument,
  layerId: string,
  patch: MapLayerStylePatch,
): MapLayerOperation {
  const layer = findLayer(document, layerId);

  if (layer === undefined) {
    return failure('not-found');
  }

  if (!validStylePatch(patch)) {
    return failure('invalid-style');
  }

  const style: MapLayerStyleSettings = {
    fill: patch.fill === undefined ? layer.style.fill : patch.fill,
    stroke: patch.stroke === undefined ? layer.style.stroke : patch.stroke,
    width: patch.width === undefined ? layer.style.width : patch.width,
    opacity: patch.opacity === undefined ? layer.style.opacity : patch.opacity,
  };

  if (
    style.fill === layer.style.fill &&
    style.stroke === layer.style.stroke &&
    style.width === layer.style.width &&
    style.opacity === layer.style.opacity
  ) {
    return success({ document, layer });
  }

  const nextLayer: MapLayer = { ...layer, style };

  return success({
    document: withDocument(document, {
      layers: document.layers.map((entry) =>
        entry.id === layerId ? nextLayer : entry,
      ),
    }),
    layer: nextLayer,
  });
}
