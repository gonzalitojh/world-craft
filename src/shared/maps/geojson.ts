/**
 * Importación y exportación GeoJSON pura.
 *
 * La importación es **atómica**: valida el lote completo antes de devolver
 * ninguna feature. `MultiPoint`, `MultiLineString` y `MultiPolygon` se
 * aplanan en N `Point`, N `LineString` y N `Polygon` conservando los anillos;
 * cada parte recibe un ID nuevo con el generador inyectado. `GeometryCollection`
 * se rechaza con `MAP_GEOJSON_GEOMETRY_COLLECTION`. Los polígonos con agujeros
 * se aceptan y se conservan.
 *
 * Las propiedades del archivo se sanean: solo se conservan cadenas, números
 * finitos y booleanos, sin claves reservadas y con los límites del documento.
 * Las etiquetas del documento no se exportan: GeoJSON es datos vectoriales.
 *
 * Límites de importación: 5 MiB de texto, 2.000 features de entrada y 2.000
 * features de salida tras aplanar. Los IDs del archivo se ignoran: cada feature
 * recibe un ID nuevo.
 */
import { z } from 'zod';

import {
  MAP_DOCUMENT_LIMITS,
  MAP_ELEMENT_ID_PATTERN,
  MAP_RESERVED_PROPERTY_KEYS,
  countMapGeometryVertices,
  isClosedMapRing,
  mapGeometrySchema,
  type MapFeature,
  type MapFeatureProperties,
  type MapGeometry,
  type MapPosition,
  type MapPropertyValue,
} from './document';

/** Texto máximo admitido antes de parsear (5 MiB). */
export const MAP_GEOJSON_MAX_BYTES = 5 * 1024 * 1024;

/** Features máximas por colección importada. */
export const MAP_GEOJSON_MAX_FEATURES = 2_000;

/** Propiedad que conserva la capa al exportar e importar. */
export const MAP_GEOJSON_LAYER_PROPERTY = 'worldCraftLayerId';

/** Códigos estables de error de importación. */
export type MapGeoJsonErrorCode =
  | 'MAP_GEOJSON_INVALID_INPUT'
  | 'MAP_GEOJSON_TOO_LARGE'
  | 'MAP_GEOJSON_INVALID_JSON'
  | 'MAP_GEOJSON_TOO_MANY_FEATURES'
  | 'MAP_GEOJSON_INVALID_COLLECTION'
  | 'MAP_GEOJSON_MULTI_GEOMETRY'
  | 'MAP_GEOJSON_GEOMETRY_COLLECTION'
  | 'MAP_GEOJSON_UNSUPPORTED_GEOMETRY'
  | 'MAP_GEOJSON_INVALID_GEOMETRY'
  | 'MAP_GEOJSON_POLYGON_HOLES'
  | 'MAP_GEOJSON_INVALID_LAYER'
  | 'MAP_GEOJSON_LAYER_MISMATCH'
  | 'MAP_GEOJSON_TOO_MANY_VERTICES';

/** Resultado tipado de una operación GeoJSON. */
export type MapGeoJsonResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly error: { readonly code: MapGeoJsonErrorCode };
    };

/** Opciones de importación. */
export interface MapGeoJsonImportOptions {
  /** Capa destino obligatoria; el archivo no puede elegir una capa del mapa. */
  readonly layerId: string;
  /** Generador de IDs nuevos para las features. */
  readonly generateId: () => string;
}

/** Resumen de una importación. */
export interface MapGeoJsonImportResult {
  readonly features: readonly MapFeature[];
  /**
   * Número de features de **entrada** que eran `Multi*` y se aplanaron.
   *
   * No es el número de partes generadas: un `MultiPolygon` con tres polígonos
   * cuenta 1. La interfaz lo usa para avisar del aplanado.
   */
  readonly flattened: number;
}

const collectionEnvelopeSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(z.unknown()),
});

const featureEnvelopeSchema = z.object({
  type: z.literal('Feature'),
  geometry: z
    .object({
      type: z.string(),
      // `GeometryCollection` no tiene `coordinates`: se detecta por su tipo y
      // se rechaza con el código específico antes de validar la geometría.
      coordinates: z.unknown().optional(),
    })
    .nullable(),
  properties: z.record(z.string(), z.unknown()).nullish(),
});

const PROPERTY_KEY_MAX_LENGTH = MAP_DOCUMENT_LIMITS.maxPropertyKeyLength;
const PROPERTY_STRING_MAX_LENGTH = MAP_DOCUMENT_LIMITS.maxPropertyStringLength;
const MAX_PROPERTIES = MAP_DOCUMENT_LIMITS.maxProperties;
const MAX_VERTICES = MAP_DOCUMENT_LIMITS.maxVerticesPerFeature;

function ok<T>(data: T): MapGeoJsonResult<T> {
  return { ok: true, data };
}

function fail(code: MapGeoJsonErrorCode): MapGeoJsonResult<never> {
  return { ok: false, error: { code } };
}

function isReservedKey(key: string): boolean {
  return (MAP_RESERVED_PROPERTY_KEYS as readonly string[]).includes(key);
}

/**
 * Sanea las propiedades de una feature.
 *
 * Descarta valores no admitidos (objetos, arrays, nulos), claves reservadas o
 * demasiado largas y recorta las cadenas al máximo. Es deliberadamente
 * tolerante: los datos del usuario no deben impedir importar el resto, pero el
 * resultado siempre cumple el esquema del documento.
 */
export function sanitizeMapProperties(
  raw: Readonly<Record<string, unknown>> | null | undefined,
): MapFeatureProperties {
  const properties: Record<string, MapPropertyValue> = {};

  if (raw === null || raw === undefined) {
    return properties;
  }

  for (const [key, value] of Object.entries(raw)) {
    if (Object.keys(properties).length >= MAX_PROPERTIES) {
      break;
    }

    if (
      key.length === 0 ||
      key.length > PROPERTY_KEY_MAX_LENGTH ||
      key === MAP_GEOJSON_LAYER_PROPERTY ||
      isReservedKey(key) ||
      /[\p{Cc}]/u.test(key)
    ) {
      continue;
    }

    if (typeof value === 'string') {
      properties[key] = value.slice(0, PROPERTY_STRING_MAX_LENGTH);
      continue;
    }

    if (typeof value === 'number' && Number.isFinite(value)) {
      properties[key] = value;
      continue;
    }

    if (typeof value === 'boolean') {
      properties[key] = value;
    }
  }

  return properties;
}

interface ParsedGeometryBatch {
  readonly geometries: readonly MapGeometry[];
  /** `true` si la feature de entrada era `Multi*`. */
  readonly multi: boolean;
}

function parseSingleGeometry(
  rawGeometry: unknown,
): MapGeoJsonResult<MapGeometry> {
  const parsed = mapGeometrySchema.safeParse(rawGeometry);

  if (!parsed.success) {
    return fail('MAP_GEOJSON_INVALID_GEOMETRY');
  }

  if (countMapGeometryVertices(parsed.data) > MAX_VERTICES) {
    return fail('MAP_GEOJSON_TOO_MANY_VERTICES');
  }

  return ok(parsed.data);
}

function flattenMultiGeometry(
  type: 'MultiPoint' | 'MultiLineString' | 'MultiPolygon',
  coordinates: unknown,
): MapGeoJsonResult<readonly MapGeometry[]> {
  if (!Array.isArray(coordinates)) {
    return fail('MAP_GEOJSON_INVALID_GEOMETRY');
  }

  const partType =
    type === 'MultiPoint'
      ? 'Point'
      : type === 'MultiLineString'
        ? 'LineString'
        : 'Polygon';
  const geometries: MapGeometry[] = [];

  for (const part of coordinates) {
    const parsed = parseSingleGeometry({ type: partType, coordinates: part });

    if (!parsed.ok) {
      return parsed;
    }

    geometries.push(parsed.data);
  }

  return ok(geometries);
}

function parseGeometryBatch(rawGeometry: {
  readonly type: string;
  readonly coordinates?: unknown;
}): MapGeoJsonResult<ParsedGeometryBatch> {
  if (rawGeometry.type === 'GeometryCollection') {
    return fail('MAP_GEOJSON_GEOMETRY_COLLECTION');
  }

  if (
    rawGeometry.type === 'MultiPoint' ||
    rawGeometry.type === 'MultiLineString' ||
    rawGeometry.type === 'MultiPolygon'
  ) {
    const flattened = flattenMultiGeometry(
      rawGeometry.type,
      rawGeometry.coordinates,
    );

    return flattened.ok
      ? ok({ geometries: flattened.data, multi: true })
      : flattened;
  }

  if (
    rawGeometry.type !== 'Point' &&
    rawGeometry.type !== 'LineString' &&
    rawGeometry.type !== 'Polygon'
  ) {
    return fail('MAP_GEOJSON_UNSUPPORTED_GEOMETRY');
  }

  const parsed = parseSingleGeometry(rawGeometry);

  return parsed.ok ? ok({ geometries: [parsed.data], multi: false }) : parsed;
}

function resolveLayerId(
  rawLayer: unknown,
  targetLayerId: string | undefined,
): MapGeoJsonResult<string> {
  if (targetLayerId !== undefined) {
    if (!MAP_ELEMENT_ID_PATTERN.test(targetLayerId)) {
      return fail('MAP_GEOJSON_INVALID_INPUT');
    }

    if (rawLayer !== undefined && rawLayer !== targetLayerId) {
      return fail('MAP_GEOJSON_LAYER_MISMATCH');
    }

    return ok(targetLayerId);
  }

  if (typeof rawLayer === 'string' && MAP_ELEMENT_ID_PATTERN.test(rawLayer)) {
    return ok(rawLayer);
  }

  return fail('MAP_GEOJSON_INVALID_LAYER');
}

interface ParsedFeatureBatch {
  readonly features: readonly MapFeature[];
  readonly flattened: boolean;
}

function parseFeature(
  rawFeature: unknown,
  options: {
    readonly layerId?: string | undefined;
    readonly generateId: () => string;
  },
): MapGeoJsonResult<ParsedFeatureBatch> {
  const envelope = featureEnvelopeSchema.safeParse(rawFeature);

  if (!envelope.success) {
    return fail('MAP_GEOJSON_INVALID_COLLECTION');
  }

  if (envelope.data.geometry === null) {
    return fail('MAP_GEOJSON_INVALID_GEOMETRY');
  }

  const batch = parseGeometryBatch(envelope.data.geometry);

  if (!batch.ok) {
    return batch;
  }

  const rawProperties = envelope.data.properties ?? {};
  const layer = resolveLayerId(
    rawProperties[MAP_GEOJSON_LAYER_PROPERTY],
    options.layerId,
  );

  if (!layer.ok) {
    return layer;
  }

  const properties = sanitizeMapProperties(rawProperties);
  const features: MapFeature[] = [];

  for (const geometry of batch.data.geometries) {
    const id = options.generateId();

    if (!MAP_ELEMENT_ID_PATTERN.test(id)) {
      return fail('MAP_GEOJSON_INVALID_INPUT');
    }

    features.push({
      id,
      layerId: layer.data,
      geometry,
      properties: { ...properties },
    });
  }

  return ok({ features, flattened: batch.data.multi });
}

function parseFeatureCollectionValue(
  value: unknown,
  options: {
    readonly layerId?: string | undefined;
    readonly generateId: () => string;
  },
): MapGeoJsonResult<MapGeoJsonImportResult> {
  const collection = collectionEnvelopeSchema.safeParse(value);

  if (!collection.success) {
    return fail('MAP_GEOJSON_INVALID_COLLECTION');
  }

  if (collection.data.features.length > MAP_GEOJSON_MAX_FEATURES) {
    return fail('MAP_GEOJSON_TOO_MANY_FEATURES');
  }

  const features: MapFeature[] = [];
  let flattened = 0;

  for (const rawFeature of collection.data.features) {
    const batch = parseFeature(rawFeature, options);

    if (!batch.ok) {
      return batch;
    }

    if (batch.data.flattened) {
      flattened += 1;
    }

    for (const feature of batch.data.features) {
      features.push(feature);

      if (features.length > MAP_GEOJSON_MAX_FEATURES) {
        return fail('MAP_GEOJSON_TOO_MANY_FEATURES');
      }
    }
  }

  return ok({ features, flattened });
}

/**
 * Importa una `FeatureCollection` a la capa indicada.
 *
 * El `layerId` del archivo se ignora si no coincide con la capa destino; una
 * capa distinta invalida el lote completo. El `mode` y cualquier propiedad
 * derivada de Terra Draw se descartan al sanear.
 */
export function parseMapGeoJson(
  text: string,
  options: MapGeoJsonImportOptions,
): MapGeoJsonResult<MapGeoJsonImportResult> {
  if (
    typeof text !== 'string' ||
    typeof options.generateId !== 'function' ||
    !MAP_ELEMENT_ID_PATTERN.test(options.layerId)
  ) {
    return fail('MAP_GEOJSON_INVALID_INPUT');
  }

  if (byteLength(text) > MAP_GEOJSON_MAX_BYTES) {
    return fail('MAP_GEOJSON_TOO_LARGE');
  }

  let value: unknown;

  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return fail('MAP_GEOJSON_INVALID_JSON');
  }

  return parseFeatureCollectionValue(value, {
    layerId: options.layerId,
    generateId: options.generateId,
  });
}

/**
 * Importa una `FeatureCollection` usando la capa de cada feature.
 *
 * Es la variante para importaciones que ya conocen las capas del documento
 * (por ejemplo, un mundo transferido). Sin capa válida el lote se rechaza.
 */
export function parseMapGeoJsonAuto(
  text: string,
  options: { readonly generateId: () => string },
): MapGeoJsonResult<MapGeoJsonImportResult> {
  if (typeof text !== 'string' || typeof options.generateId !== 'function') {
    return fail('MAP_GEOJSON_INVALID_INPUT');
  }

  if (byteLength(text) > MAP_GEOJSON_MAX_BYTES) {
    return fail('MAP_GEOJSON_TOO_LARGE');
  }

  let value: unknown;

  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return fail('MAP_GEOJSON_INVALID_JSON');
  }

  return parseFeatureCollectionValue(value, {
    generateId: options.generateId,
  });
}

/**
 * Exporta features como `FeatureCollection` determinista.
 *
 * Las propiedades del usuario se conservan y se añade
 * `worldCraftLayerId` para que la reimportación no pierda la capa. No se
 * exportan IDs internos ni propiedades de edición.
 */
export function serializeMapFeaturesGeoJson(
  features: readonly MapFeature[],
): string {
  const collection = {
    type: 'FeatureCollection' as const,
    features: features.map((feature) => ({
      type: 'Feature' as const,
      geometry: feature.geometry,
      properties: {
        ...feature.properties,
        [MAP_GEOJSON_LAYER_PROPERTY]: feature.layerId,
      },
    })),
  };

  return `${JSON.stringify(collection, null, 2)}\n`;
}

/**
 * Comprueba que un anillo es cerrado y simple lo suficiente para el documento.
 *
 * Se exporta para que las pruebas y el futuro editor compartan la misma regla.
 */
export function isImportableMapRing(ring: readonly MapPosition[]): boolean {
  return isClosedMapRing(ring) && ring.length >= 4;
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/** Indica si una feature tiene una geometría admitida por la importación. */
export function isImportableMapGeometry(geometry: MapGeometry): boolean {
  return (
    (geometry.type === 'Point' ||
      geometry.type === 'LineString' ||
      geometry.type === 'Polygon') &&
    countMapGeometryVertices(geometry) <= MAX_VERTICES
  );
}
