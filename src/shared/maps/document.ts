/**
 * Documento de mapa v3 (`world-craft-map`).
 *
 * Es un módulo puro: no importa Electron, Node ni React. Lo comparten el
 * proceso principal (validación de escritura y lectura), el worker de
 * transferencia y el renderer (tipos y validación previa).
 *
 * Forma del documento v3:
 * - Capas ordenadas en un array: el orden del array es el orden Z.
 * - Features planas con `layerId`; las capas no anidan features.
 * - IDs opacos y estables (`[A-Za-z0-9][A-Za-z0-9_-]{0,63}`).
 * - Solo `Point`, `LineString` y `Polygon`. Las herramientas de dibujo
 *   (rectángulo, círculo) se guardan como `Polygon`; no se persisten geometrías
 *   de edición.
 * - Cada capa declara `locked` y un `style` propio. Los colores del estilo son
 *   roles cerrados o `null` (heredan el estilo de su tipo); nunca hex.
 * - Cada feature puede llevar una etiqueta opcional (`label`) con texto plano
 *   normalizado, tamaño de pantalla y un rol de color cerrado. Nunca es HTML ni
 *   un array aparte: viaja con la feature y se remapea con ella.
 *
 * Lectura y escritura:
 * - `validateMapDocument` acepta **solo v3**: es la puerta de escritura.
 * - `parseMapDocumentJson` y `parseMapDocument` aceptan v1, v2 y v3 y devuelven
 *   siempre v3 migrado. La migración v1 aplica `place` → `point`, fija
 *   `locked: false` y deja el estilo de capa en `null` (hereda del tipo). La
 *   lectura v1/v2 no reescribe el original: el dato cambia al guardar.
 * - Una versión 4 o superior devuelve `MAP_DOCUMENT_UNSUPPORTED_VERSION`; no se
 *   inventa una migración hacia delante.
 *
 * Límites duros del ADR 0034 y 0036: 8 MiB serializados, 64 capas, 2.000
 * features, 10.000 vértices por feature y 500 etiquetas por documento. Superar
 * un límite devuelve un error tipado; no se recorta contenido en silencio.
 */
import { z } from 'zod';

import {
  MAP_LABEL_COLOR_ROLES,
  MAP_LABEL_COLOR_TOKENS,
  MAP_LABEL_SIZE_MAX,
  MAP_LABEL_SIZE_MIN,
  MAP_LABEL_TEXT_MAX_LENGTH,
  MAP_LAYER_KINDS,
  MAP_LAYER_STYLE_WIDTH_MAX,
  MAP_LAYER_STYLE_WIDTH_MIN,
  MAP_COLOR_ROLES,
  createDefaultMapLayerStyle,
  isMapLabelColorRole,
  isMapLayerKind,
  type MapColorRole,
  type MapLabelColorRole,
  type MapLayerKind,
  type MapLayerStyleSettings,
} from './kinds';

/** Identificador del formato del documento. */
export const MAP_DOCUMENT_FORMAT = 'world-craft-map' as const;

/** Versión del documento que entiende esta aplicación. */
export const MAP_DOCUMENT_VERSION = 3 as const;

/** Versión 2 que se sigue leyendo y se migra a v3. */
export const MAP_DOCUMENT_V2_VERSION = 2 as const;

/** Versión 1 que se sigue leyendo y se migra a v3. */
export const MAP_DOCUMENT_LEGACY_VERSION = 1 as const;

export type { MapLayerKind };

export {
  MAP_LABEL_COLOR_ROLES,
  MAP_LABEL_COLOR_TOKENS,
  MAP_LABEL_SIZE_MAX,
  MAP_LABEL_SIZE_MIN,
  MAP_LABEL_TEXT_MAX_LENGTH,
  isMapLabelColorRole,
};
export type { MapLabelColorRole };

/** Límites del documento, compartidos por main, worker y renderer. */
export const MAP_DOCUMENT_LIMITS = {
  maxBytes: 8 * 1024 * 1024,
  maxLayers: 64,
  maxFeatures: 2_000,
  maxVerticesPerFeature: 10_000,
  maxLabels: 500,
  maxIdLength: 64,
  maxLayerNameLength: 120,
  maxProperties: 64,
  maxPropertyKeyLength: 64,
  maxPropertyStringLength: 2_000,
} as const;

/** Decimales a los que se normalizan las coordenadas. */
export const MAP_COORDINATE_DECIMALS = 7;

/** Patrón de IDs opacos de capas y features. */
export const MAP_ELEMENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Claves de propiedades reservadas que nunca se aceptan. */
export const MAP_RESERVED_PROPERTY_KEYS = Object.freeze([
  '__proto__',
  'constructor',
  'prototype',
] as const);

/** Posición GeoJSON `[longitud, latitud]` ya normalizada. */
export type MapPosition = readonly [number, number];

export interface MapPointGeometry {
  readonly type: 'Point';
  readonly coordinates: MapPosition;
}

export interface MapLineStringGeometry {
  readonly type: 'LineString';
  readonly coordinates: readonly MapPosition[];
}

export interface MapPolygonGeometry {
  readonly type: 'Polygon';
  readonly coordinates: readonly (readonly MapPosition[])[];
}

export type MapGeometry =
  MapPointGeometry | MapLineStringGeometry | MapPolygonGeometry;

/** Valor admitido en las propiedades de una feature. */
export type MapPropertyValue = string | number | boolean;

/** Propiedades saneadas de una feature. */
export type MapFeatureProperties = Readonly<Record<string, MapPropertyValue>>;

/** Etiqueta visible de una feature. El texto nunca se interpreta como HTML. */
export interface MapLabel {
  /** Texto ya normalizado (sin controles, tabs ni saltos colapsados). */
  readonly text: string;
  /** Tamaño en píxeles de pantalla, entero entre 8 y 48. */
  readonly size: number;
  /** Rol de color cerrado; `null` hereda `ink` (`--fg`). */
  readonly color: MapLabelColorRole | null;
  /** `true` pide halo reforzado; `false`, halo fino (nunca sin halo). */
  readonly halo: boolean;
}

/** Feature de v1 y v2: sin etiqueta. */
export interface MapFeatureV2 {
  readonly id: string;
  readonly layerId: string;
  readonly geometry: MapGeometry;
  readonly properties: MapFeatureProperties;
}

/** Feature de v3: igual que v2 con una etiqueta opcional. */
export interface MapFeature extends MapFeatureV2 {
  // `| undefined` mantiene el contrato con `exactOptionalPropertyTypes`: el
  // campo puede faltar y, si Zod lo materializa como `undefined`, es válido.
  readonly label?: MapLabel | undefined;
}

/** Capa v2 con bloqueo y estilo propio. */
export interface MapLayer {
  readonly id: string;
  readonly name: string;
  readonly kind: MapLayerKind;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly style: MapLayerStyleSettings;
}

/** Capa v1: sin bloqueo ni estilo propio y con `place` en lugar de `point`. */
export interface MapLayerV1 {
  readonly id: string;
  readonly name: string;
  readonly kind: MapLayerKind | 'place';
  readonly visible: boolean;
}

export interface MapDocument {
  readonly format: typeof MAP_DOCUMENT_FORMAT;
  readonly version: typeof MAP_DOCUMENT_VERSION;
  readonly layers: readonly MapLayer[];
  readonly features: readonly MapFeature[];
}

export interface MapDocumentV1 {
  readonly format: typeof MAP_DOCUMENT_FORMAT;
  readonly version: typeof MAP_DOCUMENT_LEGACY_VERSION;
  readonly layers: readonly MapLayerV1[];
  readonly features: readonly MapFeatureV2[];
}

/** Documento v2: capas con bloqueo/estilo y features sin etiqueta. */
export interface MapDocumentV2 {
  readonly format: typeof MAP_DOCUMENT_FORMAT;
  readonly version: typeof MAP_DOCUMENT_V2_VERSION;
  readonly layers: readonly MapLayer[];
  readonly features: readonly MapFeatureV2[];
}

/** Códigos estables de rechazo del documento. */
export type MapDocumentErrorCode =
  | 'MAP_DOCUMENT_INVALID'
  | 'MAP_DOCUMENT_TOO_LARGE'
  | 'MAP_DOCUMENT_TOO_MANY_LAYERS'
  | 'MAP_DOCUMENT_TOO_MANY_FEATURES'
  | 'MAP_DOCUMENT_TOO_MANY_VERTICES'
  | 'MAP_DOCUMENT_TOO_MANY_LABELS'
  | 'MAP_DOCUMENT_UNSUPPORTED_VERSION'
  | 'MAP_DOCUMENT_INVALID_JSON';

/** Resultado tipado de una validación de documento. */
export type MapDocumentResult =
  | { readonly ok: true; readonly document: MapDocument }
  | {
      readonly ok: false;
      readonly error: { readonly code: MapDocumentErrorCode };
    };

const roundCoordinate = (value: number): number =>
  Math.round(value * 10 ** MAP_COORDINATE_DECIMALS) /
  10 ** MAP_COORDINATE_DECIMALS;

/** Envuelve una longitud en `[-180, 180]` y la redondea. */
export function normalizeMapLongitude(value: number): number {
  const wrapped = ((((value + 180) % 360) + 360) % 360) - 180;

  return roundCoordinate(wrapped === -180 && value > 0 ? 180 : wrapped);
}

/** Acota una latitud a `[-90, 90]` y la redondea. */
export function normalizeMapLatitude(value: number): number {
  return roundCoordinate(Math.min(90, Math.max(-90, value)));
}

/** Normaliza una posición GeoJSON completa. */
export function normalizeMapPosition(
  position: readonly [number, number],
): MapPosition {
  return [
    normalizeMapLongitude(position[0]),
    normalizeMapLatitude(position[1]),
  ] as const;
}

/**
 * Normaliza el texto de una etiqueta.
 *
 * Los caracteres de control, los tabuladores y los saltos de línea se
 * convierten en un espacio; después se colapsan los espacios y se recorta.
 * Nunca se interpreta como HTML: el render debe escapar o usar `textContent`.
 */
export function normalizeMapLabelText(raw: string): string {
  return raw.replace(/[\p{Cc}\s]+/gu, ' ').trim();
}

const labelSchema = z.strictObject({
  text: z
    .string()
    .transform(normalizeMapLabelText)
    .refine(
      (text) => text.length >= 1 && text.length <= MAP_LABEL_TEXT_MAX_LENGTH,
      { message: 'El texto de la etiqueta no tiene una longitud admitida.' },
    ),
  size: z.number().int().min(MAP_LABEL_SIZE_MIN).max(MAP_LABEL_SIZE_MAX),
  color: z.enum(MAP_LABEL_COLOR_ROLES).nullable(),
  halo: z.boolean(),
});

const positionSchema = z
  .tuple([z.number().finite(), z.number().finite()])
  .transform(([longitude, latitude]) =>
    normalizeMapPosition([longitude, latitude]),
  );

const linearRingSchema = z
  .array(positionSchema)
  .min(4)
  .max(MAP_DOCUMENT_LIMITS.maxVerticesPerFeature)
  .refine(isClosedMapRing, { message: 'El anillo no está cerrado.' })
  .refine(hasThreeDistinctMapPositions, {
    message: 'El anillo no tiene tres vértices distintos.',
  });

const pointGeometrySchema = z.strictObject({
  type: z.literal('Point'),
  coordinates: positionSchema,
});

const lineStringGeometrySchema = z.strictObject({
  type: z.literal('LineString'),
  coordinates: z
    .array(positionSchema)
    .min(2)
    .max(MAP_DOCUMENT_LIMITS.maxVerticesPerFeature),
});

const polygonGeometrySchema = z.strictObject({
  type: z.literal('Polygon'),
  coordinates: z
    .array(linearRingSchema)
    .min(1)
    .max(MAP_DOCUMENT_LIMITS.maxVerticesPerFeature),
});

/** Esquema estricto de una geometría persistible. */
export const mapGeometrySchema = z.discriminatedUnion('type', [
  pointGeometrySchema,
  lineStringGeometrySchema,
  polygonGeometrySchema,
]);

const propertyValueSchema = z.union([
  z.string().max(MAP_DOCUMENT_LIMITS.maxPropertyStringLength),
  z.number().finite(),
  z.boolean(),
]);

const propertiesSchema = z
  .record(z.string(), propertyValueSchema)
  .superRefine((properties, context) => {
    const keys = Object.keys(properties);

    if (keys.length > MAP_DOCUMENT_LIMITS.maxProperties) {
      context.addIssue({
        code: 'custom',
        message: 'La feature tiene demasiadas propiedades.',
      });
    }

    for (const key of keys) {
      if (
        key.length === 0 ||
        key.length > MAP_DOCUMENT_LIMITS.maxPropertyKeyLength
      ) {
        context.addIssue({
          code: 'custom',
          message: 'La clave de propiedad no tiene una longitud admitida.',
        });
        continue;
      }

      if (isReservedMapPropertyKey(key)) {
        context.addIssue({
          code: 'custom',
          message: 'La clave de propiedad está reservada.',
        });
      }

      if (/[\p{Cc}]/u.test(key)) {
        context.addIssue({
          code: 'custom',
          message: 'La clave de propiedad contiene caracteres de control.',
        });
      }
    }
  });

const elementIdSchema = z
  .string()
  .min(1)
  .max(MAP_DOCUMENT_LIMITS.maxIdLength)
  .regex(MAP_ELEMENT_ID_PATTERN);

const layerNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAP_DOCUMENT_LIMITS.maxLayerNameLength)
  .refine((name) => !/[\p{Cc}]/u.test(name), {
    message: 'El nombre de capa contiene caracteres de control.',
  });

const colorRoleSchema = z.enum(MAP_COLOR_ROLES);

const layerStyleSchema = z.strictObject({
  fill: colorRoleSchema.nullable(),
  stroke: colorRoleSchema.nullable(),
  width: z
    .number()
    .finite()
    .min(MAP_LAYER_STYLE_WIDTH_MIN)
    .max(MAP_LAYER_STYLE_WIDTH_MAX)
    .nullable(),
  opacity: z.number().finite().min(0).max(1).nullable(),
});

const layerSchema = z.strictObject({
  id: elementIdSchema,
  name: layerNameSchema,
  kind: z.enum(MAP_LAYER_KINDS),
  visible: z.boolean(),
  locked: z.boolean(),
  style: layerStyleSchema,
});

const layerV1Schema = z.strictObject({
  id: elementIdSchema,
  name: layerNameSchema,
  kind: z.enum(['region', 'path', 'place']),
  visible: z.boolean(),
});

/** Esquema estricto de una feature de v1/v2 (sin etiqueta). */
export const mapFeatureV2Schema = z.strictObject({
  id: elementIdSchema,
  layerId: elementIdSchema,
  geometry: mapGeometrySchema,
  properties: propertiesSchema,
});

/** Esquema estricto de una feature v3: etiqueta opcional. */
export const mapFeatureSchema = z.strictObject({
  id: elementIdSchema,
  layerId: elementIdSchema,
  geometry: mapGeometrySchema,
  properties: propertiesSchema,
  label: labelSchema.optional(),
});

/** Esquema estricto del documento v1 (solo lectura). */
export const mapDocumentV1Schema = z
  .strictObject({
    format: z.literal(MAP_DOCUMENT_FORMAT),
    version: z.literal(MAP_DOCUMENT_LEGACY_VERSION),
    layers: z
      .array(layerV1Schema)
      .max(MAP_DOCUMENT_LIMITS.maxLayers)
      .refine(
        (layers) =>
          new Set(layers.map((layer) => layer.id)).size === layers.length,
        { message: 'El documento repite el identificador de una capa.' },
      ),
    features: z
      .array(mapFeatureV2Schema)
      .max(MAP_DOCUMENT_LIMITS.maxFeatures)
      .refine(
        (features) =>
          new Set(features.map((feature) => feature.id)).size ===
          features.length,
        { message: 'El documento repite el identificador de una feature.' },
      ),
  })
  .superRefine(refineDocumentReferences);

/** Esquema estricto del documento v2 (solo lectura, se migra a v3). */
export const mapDocumentV2Schema = z
  .strictObject({
    format: z.literal(MAP_DOCUMENT_FORMAT),
    version: z.literal(MAP_DOCUMENT_V2_VERSION),
    layers: z
      .array(layerSchema)
      .max(MAP_DOCUMENT_LIMITS.maxLayers)
      .refine(
        (layers) =>
          new Set(layers.map((layer) => layer.id)).size === layers.length,
        { message: 'El documento repite el identificador de una capa.' },
      ),
    features: z
      .array(mapFeatureV2Schema)
      .max(MAP_DOCUMENT_LIMITS.maxFeatures)
      .refine(
        (features) =>
          new Set(features.map((feature) => feature.id)).size ===
          features.length,
        { message: 'El documento repite el identificador de una feature.' },
      ),
  })
  .superRefine(refineDocumentReferences);

/** Esquema estricto del documento v3; es la puerta de escritura. */
export const mapDocumentSchema = z
  .strictObject({
    format: z.literal(MAP_DOCUMENT_FORMAT),
    version: z.literal(MAP_DOCUMENT_VERSION),
    layers: z
      .array(layerSchema)
      .max(MAP_DOCUMENT_LIMITS.maxLayers)
      .refine(
        (layers) =>
          new Set(layers.map((layer) => layer.id)).size === layers.length,
        { message: 'El documento repite el identificador de una capa.' },
      ),
    features: z
      .array(mapFeatureSchema)
      .max(MAP_DOCUMENT_LIMITS.maxFeatures)
      .refine(
        (features) =>
          new Set(features.map((feature) => feature.id)).size ===
          features.length,
        { message: 'El documento repite el identificador de una feature.' },
      )
      .refine(
        (features) =>
          countMapLabelsFromFeatures(features) <= MAP_DOCUMENT_LIMITS.maxLabels,
        { message: 'El documento supera el máximo de etiquetas.' },
      ),
  })
  .superRefine(refineDocumentReferences);

/** Indica si una posición de anillo coincide con la primera. */
export function isClosedMapRing(ring: readonly MapPosition[]): boolean {
  const first = ring[0];
  const last = ring[ring.length - 1];

  if (first === undefined || last === undefined) {
    return false;
  }

  return (
    Math.abs(first[0] - last[0]) <= 1e-9 && Math.abs(first[1] - last[1]) <= 1e-9
  );
}

/** Indica si el anillo tiene al menos tres vértices distintos. */
export function hasThreeDistinctMapPositions(
  ring: readonly MapPosition[],
): boolean {
  const seen = new Set<string>();

  for (const position of ring) {
    seen.add(`${position[0]},${position[1]}`);

    if (seen.size >= 3) {
      return true;
    }
  }

  return false;
}

/** Cuenta los vértices de una geometría. */
export function countMapGeometryVertices(geometry: MapGeometry): number {
  switch (geometry.type) {
    case 'Point':
      return 1;
    case 'LineString':
      return geometry.coordinates.length;
    case 'Polygon':
      return geometry.coordinates.reduce(
        (total, ring) => total + ring.length,
        0,
      );
  }
}

/** Cuenta las features de un documento. */
export function countMapFeatures(document: MapDocument): number {
  return document.features.length;
}

/** Cuenta las features que declaran una etiqueta. */
export function countMapLabels(document: MapDocument): number {
  return countMapLabelsFromFeatures(document.features);
}

function countMapLabelsFromFeatures(features: readonly MapFeature[]): number {
  return features.reduce(
    (total, feature) => (feature.label === undefined ? total : total + 1),
    0,
  );
}

/** Indica si una clave está reservada y no debe persistirse. */
export function isReservedMapPropertyKey(key: string): boolean {
  return (MAP_RESERVED_PROPERTY_KEYS as readonly string[]).includes(key);
}

/** Capas por defecto de un mapa recién creado. */
export function createDefaultMapLayers(): readonly MapLayer[] {
  return [
    {
      id: 'regions',
      name: 'Regiones',
      kind: 'region',
      visible: true,
      locked: false,
      style: createDefaultMapLayerStyle(),
    },
    {
      id: 'paths',
      name: 'Caminos',
      kind: 'path',
      visible: true,
      locked: false,
      style: createDefaultMapLayerStyle(),
    },
    {
      id: 'places',
      name: 'Lugares',
      kind: 'point',
      visible: true,
      locked: false,
      style: createDefaultMapLayerStyle(),
    },
  ];
}

/** Documento vacío v3 con las tres capas por defecto. */
export function createEmptyMapDocument(): MapDocument {
  return {
    format: MAP_DOCUMENT_FORMAT,
    version: MAP_DOCUMENT_VERSION,
    layers: createDefaultMapLayers(),
    features: [],
  };
}

/**
 * Migra un documento v1 a v3.
 *
 * `place` pasa a `point`, cada capa se desbloquea y su estilo queda a `null`
 * para heredar del tipo. Las features y el resto de campos no cambian; v1 no
 * tenía etiquetas.
 */
export function migrateMapDocumentV1(document: MapDocumentV1): MapDocument {
  return {
    format: MAP_DOCUMENT_FORMAT,
    version: MAP_DOCUMENT_VERSION,
    layers: document.layers.map((layer) => ({
      id: layer.id,
      name: layer.name,
      kind: layer.kind === 'place' ? 'point' : layer.kind,
      visible: layer.visible,
      locked: false,
      style: createDefaultMapLayerStyle(),
    })),
    features: document.features.map(migrateFeatureV2ToV3),
  };
}

/**
 * Migra un documento v2 a v3.
 *
 * La forma no cambia: solo sube la versión y se clona la estructura. v2 no
 * tenía etiquetas, así que `label` queda ausente.
 */
export function migrateMapDocumentV2(document: MapDocumentV2): MapDocument {
  return {
    format: MAP_DOCUMENT_FORMAT,
    version: MAP_DOCUMENT_VERSION,
    layers: document.layers.map((layer) => ({
      ...layer,
      style: { ...layer.style },
    })),
    features: document.features.map(migrateFeatureV2ToV3),
  };
}

function migrateFeatureV2ToV3(feature: MapFeatureV2): MapFeature {
  return {
    ...feature,
    geometry: cloneMapGeometry(feature.geometry),
    properties: { ...feature.properties },
  };
}

/**
 * Valida un documento ya deserializado para **escritura** (solo v3).
 *
 * Devuelve códigos estables y no lanza por datos del usuario. La comprobación
 * de tamaño se hace sobre el JSON serializado, no sobre el número de claves.
 */
export function validateMapDocument(value: unknown): MapDocumentResult {
  const preflight = preflightMapDocument(value);

  if (preflight !== null) {
    return failMapDocument(preflight);
  }

  let parsed;

  try {
    parsed = mapDocumentSchema.safeParse(value);
  } catch {
    return failMapDocument('MAP_DOCUMENT_INVALID');
  }

  if (!parsed.success) {
    return failMapDocument('MAP_DOCUMENT_INVALID');
  }

  const serialized = serializeMapDocument(parsed.data);

  if (byteLength(serialized) > MAP_DOCUMENT_LIMITS.maxBytes) {
    return failMapDocument('MAP_DOCUMENT_TOO_LARGE');
  }

  return { ok: true, document: parsed.data };
}

/**
 * Valida y normaliza un documento ya deserializado (v1, v2 o v3).
 *
 * Siempre devuelve v3. v1 y v2 se migran sin reescribir el original; una
 * versión 4 o superior se rechaza con `MAP_DOCUMENT_UNSUPPORTED_VERSION`.
 */
export function parseMapDocument(value: unknown): MapDocumentResult {
  const preflight = preflightMapDocument(value);

  if (preflight !== null) {
    return failMapDocument(preflight);
  }

  if (isRecord(value) && value.version === MAP_DOCUMENT_LEGACY_VERSION) {
    let parsedV1;

    try {
      parsedV1 = mapDocumentV1Schema.safeParse(value);
    } catch {
      return failMapDocument('MAP_DOCUMENT_INVALID');
    }

    if (!parsedV1.success) {
      return failMapDocument('MAP_DOCUMENT_INVALID');
    }

    return validateMapDocument(migrateMapDocumentV1(parsedV1.data));
  }

  if (isRecord(value) && value.version === MAP_DOCUMENT_V2_VERSION) {
    let parsedV2;

    try {
      parsedV2 = mapDocumentV2Schema.safeParse(value);
    } catch {
      return failMapDocument('MAP_DOCUMENT_INVALID');
    }

    if (!parsedV2.success) {
      return failMapDocument('MAP_DOCUMENT_INVALID');
    }

    return validateMapDocument(migrateMapDocumentV2(parsedV2.data));
  }

  return validateMapDocument(value);
}

/**
 * Valida un documento desde JSON.
 *
 * El tamaño se comprueba antes de parsear para no cargar un texto desmedido.
 * Acepta v1, v2 y v3 y devuelve siempre v3 migrado.
 */
export function parseMapDocumentJson(text: string): MapDocumentResult {
  if (typeof text !== 'string') {
    return failMapDocument('MAP_DOCUMENT_INVALID');
  }

  if (byteLength(text) > MAP_DOCUMENT_LIMITS.maxBytes) {
    return failMapDocument('MAP_DOCUMENT_TOO_LARGE');
  }

  let value: unknown;

  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return failMapDocument('MAP_DOCUMENT_INVALID_JSON');
  }

  return parseMapDocument(value);
}

/** Serializa un documento con formato estable e inspeccionable. */
export function serializeMapDocument(document: MapDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

/** Serializa sin indentación para medir el tamaño mínimo real. */
export function serializeMapDocumentCompact(document: MapDocument): string {
  return JSON.stringify(document);
}

/** Cuenta bytes UTF-8 sin depender de Node. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function failMapDocument(code: MapDocumentErrorCode): MapDocumentResult {
  return { ok: false, error: { code } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Comprobaciones baratas antes de Zod.
 *
 * Detecta versiones futuras, excesos de capas o features y propiedades en bruto
 * inválidas sin asignar memoria al documento completo.
 */
function preflightMapDocument(value: unknown): MapDocumentErrorCode | null {
  if (!isRecord(value)) {
    return null;
  }

  if (
    typeof value.version === 'number' &&
    Number.isInteger(value.version) &&
    value.version >= MAP_DOCUMENT_VERSION + 1
  ) {
    return 'MAP_DOCUMENT_UNSUPPORTED_VERSION';
  }

  if (
    Array.isArray(value.layers) &&
    value.layers.length > MAP_DOCUMENT_LIMITS.maxLayers
  ) {
    return 'MAP_DOCUMENT_TOO_MANY_LAYERS';
  }

  if (
    Array.isArray(value.features) &&
    value.features.length > MAP_DOCUMENT_LIMITS.maxFeatures
  ) {
    return 'MAP_DOCUMENT_TOO_MANY_FEATURES';
  }

  if (
    Array.isArray(value.features) &&
    countRawMapLabels(value.features) > MAP_DOCUMENT_LIMITS.maxLabels
  ) {
    return 'MAP_DOCUMENT_TOO_MANY_LABELS';
  }

  if (
    Array.isArray(value.features) &&
    !hasValidRawMapProperties(value.features)
  ) {
    return 'MAP_DOCUMENT_INVALID';
  }

  return null;
}

/** Cuenta etiquetas en bruto antes de Zod, sin asignar el documento. */
function countRawMapLabels(features: readonly unknown[]): number {
  let total = 0;

  for (const feature of features) {
    if (isRecord(feature) && isRecord(feature.label)) {
      total += 1;
    }
  }

  return total;
}

/** Refina referencias y vértices comunes a v1, v2 y v3. */
function refineDocumentReferences(
  document: {
    readonly layers: readonly { readonly id: string }[];
    readonly features: readonly MapFeature[];
  },
  context: z.RefinementCtx,
): void {
  const layerIds = new Set(document.layers.map((layer) => layer.id));

  for (const [index, feature] of document.features.entries()) {
    if (!layerIds.has(feature.layerId)) {
      context.addIssue({
        code: 'custom',
        message: 'La feature referencia una capa inexistente.',
        path: ['features', index, 'layerId'],
      });
    }

    if (
      countMapGeometryVertices(feature.geometry) >
      MAP_DOCUMENT_LIMITS.maxVerticesPerFeature
    ) {
      context.addIssue({
        code: 'custom',
        message: 'La feature supera el número máximo de vértices.',
        path: ['features', index, 'geometry'],
      });
    }
  }
}

/**
 * Comprueba las propiedades en bruto antes de Zod.
 *
 * Zod descarta `__proto__` al construir un `record`, así que la comprobación
 * explícita evita aceptar un documento que cambia en silencio. También detecta
 * claves y valores desmedidos antes de asignar memoria.
 */
function hasValidRawMapProperties(features: readonly unknown[]): boolean {
  for (const feature of features) {
    if (typeof feature !== 'object' || feature === null) {
      continue;
    }

    const properties = (feature as { readonly properties?: unknown })
      .properties;

    if (properties === undefined) {
      continue;
    }

    if (
      typeof properties !== 'object' ||
      properties === null ||
      Array.isArray(properties)
    ) {
      return false;
    }

    const keys = Object.keys(properties);

    if (keys.length > MAP_DOCUMENT_LIMITS.maxProperties) {
      return false;
    }

    for (const key of keys) {
      if (
        key.length === 0 ||
        key.length > MAP_DOCUMENT_LIMITS.maxPropertyKeyLength ||
        isReservedMapPropertyKey(key) ||
        /[\p{Cc}]/u.test(key)
      ) {
        return false;
      }
    }
  }

  return true;
}

function cloneMapGeometry(geometry: MapGeometry): MapGeometry {
  switch (geometry.type) {
    case 'Point':
      return { type: 'Point', coordinates: [...geometry.coordinates] as const };
    case 'LineString':
      return {
        type: 'LineString',
        coordinates: geometry.coordinates.map(
          (position) => [...position] as const,
        ),
      };
    case 'Polygon':
      return {
        type: 'Polygon',
        coordinates: geometry.coordinates.map((ring) =>
          ring.map((position) => [...position] as const),
        ),
      };
  }
}

/** Reexporta tipos de color para consumidores del documento. */
export type { MapColorRole };
export { isMapLayerKind, MAP_LAYER_KINDS };
