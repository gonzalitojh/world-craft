/**
 * Operaciones inmutables sobre el documento de mapa v2 (#154).
 *
 * Cada función devuelve un documento nuevo (o el mismo si no hay cambios) y un
 * resultado tipado. Nunca lanza por datos del usuario: los límites, los IDs, los
 * nombres, los estilos y las geometrías se validan antes de tocar el documento.
 *
 * Reglas de edición:
 * - Las features solo se crean, mueven o borran en capas existentes y
 *   desbloqueadas.
 * - La geometría debe pertenecer a la familia de la capa (`region` → polígono,
 *   `path` → línea, `point` → punto).
 * - `replaceFeatures` es atómica: si un elemento falla, no se aplica nada.
 */
import {
  MAP_DOCUMENT_LIMITS,
  MAP_DOCUMENT_VERSION,
  MAP_ELEMENT_ID_PATTERN,
  MAP_DOCUMENT_FORMAT,
  isMapLayerKind,
  type MapDocument,
  type MapFeature,
  type MapFeatureProperties,
  type MapGeometry,
  type MapLayer,
  type MapPosition,
} from '../../../shared/maps/document';
import {
  createDefaultMapLayerStyle,
  isMapColorRole,
  type MapLayerStyleSettings,
} from '../../../shared/maps/kinds';
import { sanitizeMapProperties } from '../../../shared/maps/geojson';
import {
  countVertices,
  isGeometryAllowedInLayer,
  normalizeDraftGeometry,
} from './geometry';

/** Códigos estables de rechazo de una operación. */
export type MapOperationErrorCode =
  | 'not-found'
  | 'layer-locked'
  | 'limit-layers'
  | 'limit-features'
  | 'limit-vertices'
  | 'invalid-id'
  | 'invalid-geometry'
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

  const normalized = normalizeDraftGeometry(geometry);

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
  const shifted = shiftMapGeometry(source.geometry, safeOffset);
  const normalized = normalizeDraftGeometry(shifted);
  const geometry = normalized.ok ? normalized.geometry : source.geometry;

  const duplicate: MapFeature = {
    id: newId,
    layerId: source.layerId,
    geometry,
    properties: { ...source.properties },
  };
  const index = document.features.findIndex((entry) => entry.id === featureId);
  const features = [...document.features];

  features.splice(index + 1, 0, duplicate);

  return success({
    document: withDocument(document, { features }),
    feature: duplicate,
  });
}

function shiftMapGeometry(geometry: MapGeometry, delta: number): MapGeometry {
  if (delta === 0) {
    return geometry;
  }

  const shift = (position: MapPosition): MapPosition =>
    [position[0] + delta, position[1] + delta] as [number, number];

  switch (geometry.type) {
    case 'Point':
      return { type: 'Point', coordinates: shift(geometry.coordinates) };
    case 'LineString':
      return {
        type: 'LineString',
        coordinates: geometry.coordinates.map(shift),
      };
    case 'Polygon':
      return {
        type: 'Polygon',
        coordinates: geometry.coordinates.map((ring) => ring.map(shift)),
      };
  }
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
