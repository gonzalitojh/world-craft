/**
 * Viewport persistido de un mapa (`bounds`).
 *
 * No es el bounding box de las features: guarda el encuadre con el que el
 * usuario dejó el visor para reabrirlo en el mismo sitio. Se valida de forma
 * estricta y se normaliza a siete decimales.
 */
import { z } from 'zod';

import {
  MAP_COORDINATE_DECIMALS,
  type MapDocument,
  type MapGeometry,
  type MapPosition,
  normalizeMapLatitude,
  normalizeMapLongitude,
  isClosedMapRing,
} from './document';

/** Encuadre persistido. `zoom` es opcional para encuadres antiguos. */
export interface MapBounds {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
  readonly zoom: number | null;
}

const roundCoordinate = (value: number): number =>
  Math.round(value * 10 ** MAP_COORDINATE_DECIMALS) /
  10 ** MAP_COORDINATE_DECIMALS;

/** Esquema estricto del encuadre. */
export const mapBoundsSchema = z
  .strictObject({
    west: z.number().finite().min(-180).max(180),
    south: z.number().finite().min(-90).max(90),
    east: z.number().finite().min(-180).max(180),
    north: z.number().finite().min(-90).max(90),
    zoom: z.number().finite().min(0).max(24).nullable().default(null),
  })
  .refine((bounds) => bounds.west <= bounds.east, {
    message: 'El encuadre cruza el antimeridiano o está invertido.',
  })
  .refine((bounds) => bounds.south <= bounds.north, {
    message: 'El encuadre tiene el sur por encima del norte.',
  })
  .transform((bounds) => ({
    west: roundCoordinate(bounds.west),
    south: roundCoordinate(bounds.south),
    east: roundCoordinate(bounds.east),
    north: roundCoordinate(bounds.north),
    zoom: bounds.zoom === null ? null : roundCoordinate(bounds.zoom),
  }));

/** Resultado de validar un encuadre. */
export type MapBoundsResult =
  { readonly ok: true; readonly bounds: MapBounds } | { readonly ok: false };

/** Valida un encuadre deserializado. */
export function validateMapBounds(value: unknown): MapBoundsResult {
  try {
    const parsed = mapBoundsSchema.safeParse(value);

    return parsed.success ? { ok: true, bounds: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Valida un encuadre desde JSON. */
export function parseMapBoundsJson(text: string): MapBoundsResult {
  try {
    return validateMapBounds(JSON.parse(text) as unknown);
  } catch {
    return { ok: false };
  }
}

/** Serializa un encuadre con formato estable. */
export function serializeMapBounds(bounds: MapBounds): string {
  return `${JSON.stringify(bounds, null, 2)}\n`;
}

/** Indica si un valor es un encuadre bien formado. */
export function isMapBounds(value: unknown): value is MapBounds {
  return validateMapBounds(value).ok;
}

/**
 * Calcula el bounding box de las features visibles.
 *
 * Se usa cuando el mapa no tiene `bounds` guardado. Devuelve `null` si no hay
 * ninguna feature visible.
 */
export function computeFeatureBounds(
  document: MapDocument,
  visibleLayerIds?: ReadonlySet<string>,
): MapBounds | null {
  const layers = new Set(
    document.layers
      .filter(
        (layer) =>
          layer.visible &&
          (visibleLayerIds === undefined || visibleLayerIds.has(layer.id)),
      )
      .map((layer) => layer.id),
  );
  let west = Number.POSITIVE_INFINITY;
  let south = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;

  for (const feature of document.features) {
    if (!layers.has(feature.layerId)) {
      continue;
    }

    for (const position of geometryPositions(feature.geometry)) {
      west = Math.min(west, position[0]);
      east = Math.max(east, position[0]);
      south = Math.min(south, position[1]);
      north = Math.max(north, position[1]);
    }
  }

  if (!Number.isFinite(west) || !Number.isFinite(south)) {
    return null;
  }

  return {
    west: normalizeMapLongitude(west),
    south: normalizeMapLatitude(south),
    east: normalizeMapLongitude(east),
    north: normalizeMapLatitude(north),
    zoom: null,
  };
}

function* geometryPositions(
  geometry: MapGeometry,
): Generator<MapPosition, void, unknown> {
  switch (geometry.type) {
    case 'Point':
      yield geometry.coordinates;
      break;
    case 'LineString':
      yield* geometry.coordinates;
      break;
    case 'Polygon':
      for (const ring of geometry.coordinates) {
        // El último punto repite el primero; no aporta al bounding box.
        for (const position of isClosedMapRing(ring)
          ? ring.slice(0, -1)
          : ring) {
          yield position;
        }
      }
      break;
  }
}
