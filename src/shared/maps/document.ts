/**
 * Documento de mapa v1 (`world-craft-map`).
 *
 * Es un módulo puro: no importa Electron, Node ni React. Lo comparten el
 * proceso principal (validación de escritura y lectura), el worker de
 * transferencia y el renderer (tipos y validación previa).
 *
 * Forma del documento:
 * - Capas ordenadas en un array: el orden del array es el orden Z.
 * - Features planas con `layerId`; las capas no anidan features.
 * - IDs opacos y estables (`[A-Za-z0-9][A-Za-z0-9_-]{0,63}`).
 * - Solo `Point`, `LineString` y `Polygon`. Las herramientas de dibujo
 *   (rectángulo, círculo) se guardan como `Polygon`; no se persisten geometrías
 *   de edición.
 *
 * Límites duros del ADR 0034: 8 MiB serializados, 64 capas, 2.000 features y
 * 10.000 vértices por feature. Superar un límite devuelve un error tipado; no
 * se recorta contenido en silencio.
 */
import { z } from 'zod';

/** Identificador del formato del documento. */
export const MAP_DOCUMENT_FORMAT = 'world-craft-map' as const;

/** Versión del documento que entiende esta aplicación. */
export const MAP_DOCUMENT_VERSION = 1 as const;

/** Tipos de capa visibles en la interfaz. */
export const MAP_LAYER_KINDS = ['region', 'path', 'place'] as const;

export type MapLayerKind = (typeof MAP_LAYER_KINDS)[number];

/** Límites del documento, compartidos por main, worker y renderer. */
export const MAP_DOCUMENT_LIMITS = {
  maxBytes: 8 * 1024 * 1024,
  maxLayers: 64,
  maxFeatures: 2_000,
  maxVerticesPerFeature: 10_000,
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

export interface MapFeature {
  readonly id: string;
  readonly layerId: string;
  readonly geometry: MapGeometry;
  readonly properties: MapFeatureProperties;
}

export interface MapLayer {
  readonly id: string;
  readonly name: string;
  readonly kind: MapLayerKind;
  readonly visible: boolean;
}

export interface MapDocument {
  readonly format: typeof MAP_DOCUMENT_FORMAT;
  readonly version: typeof MAP_DOCUMENT_VERSION;
  readonly layers: readonly MapLayer[];
  readonly features: readonly MapFeature[];
}

/** Códigos estables de rechazo del documento. */
export type MapDocumentErrorCode =
  | 'MAP_DOCUMENT_INVALID'
  | 'MAP_DOCUMENT_TOO_LARGE'
  | 'MAP_DOCUMENT_TOO_MANY_LAYERS'
  | 'MAP_DOCUMENT_TOO_MANY_FEATURES'
  | 'MAP_DOCUMENT_TOO_MANY_VERTICES'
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

const layerSchema = z.strictObject({
  id: elementIdSchema,
  name: z
    .string()
    .trim()
    .min(1)
    .max(MAP_DOCUMENT_LIMITS.maxLayerNameLength)
    .refine((name) => !/[\p{Cc}]/u.test(name), {
      message: 'El nombre de capa contiene caracteres de control.',
    }),
  kind: z.enum(MAP_LAYER_KINDS),
  visible: z.boolean(),
});

/** Esquema estricto de una feature del documento. */
export const mapFeatureSchema = z.strictObject({
  id: elementIdSchema,
  layerId: elementIdSchema,
  geometry: mapGeometrySchema,
  properties: propertiesSchema,
});

/** Esquema estricto del documento completo. */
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
      ),
  })
  .superRefine((document, context) => {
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
  });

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

/** Indica si una clave está reservada y no debe persistirse. */
export function isReservedMapPropertyKey(key: string): boolean {
  return (MAP_RESERVED_PROPERTY_KEYS as readonly string[]).includes(key);
}

/** Capas por defecto de un mapa recién creado. */
export function createDefaultMapLayers(): readonly MapLayer[] {
  return [
    { id: 'regions', name: 'Regiones', kind: 'region', visible: true },
    { id: 'paths', name: 'Caminos', kind: 'path', visible: true },
    { id: 'places', name: 'Lugares', kind: 'place', visible: true },
  ];
}

/** Documento vacío con las tres capas por defecto. */
export function createEmptyMapDocument(): MapDocument {
  return {
    format: MAP_DOCUMENT_FORMAT,
    version: MAP_DOCUMENT_VERSION,
    layers: createDefaultMapLayers(),
    features: [],
  };
}

/**
 * Valida un documento ya deserializado.
 *
 * Devuelve códigos estables y no lanza por datos del usuario. La comprobación
 * de tamaño se hace sobre el JSON serializado, no sobre el número de claves.
 */
export function validateMapDocument(value: unknown): MapDocumentResult {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const candidate = value as {
      readonly layers?: unknown;
      readonly features?: unknown;
    };

    if (
      Array.isArray(candidate.layers) &&
      candidate.layers.length > MAP_DOCUMENT_LIMITS.maxLayers
    ) {
      return failMapDocument('MAP_DOCUMENT_TOO_MANY_LAYERS');
    }

    if (
      Array.isArray(candidate.features) &&
      candidate.features.length > MAP_DOCUMENT_LIMITS.maxFeatures
    ) {
      return failMapDocument('MAP_DOCUMENT_TOO_MANY_FEATURES');
    }

    if (
      Array.isArray(candidate.features) &&
      !hasValidRawMapProperties(candidate.features)
    ) {
      return failMapDocument('MAP_DOCUMENT_INVALID');
    }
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
 * Valida un documento desde JSON.
 *
 * El tamaño se comprueba antes de parsear para no cargar un texto desmedido.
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

  return validateMapDocument(value);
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
