/**
 * Proyección Web Mercator pura (#154).
 *
 * Usa la misma fórmula que MapLibre (teselas de 512 px) sin importar la
 * librería. La escala gráfica del editor raster reutiliza sus constantes.
 */
import type { MapBounds } from '../../../shared/maps/bounds';
import type { MapPosition } from '../../../shared/maps/document';

/** Punto en píxeles de pantalla. */
export interface MapScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** Latitud máxima representable por Web Mercator. */
export const MAP_MAX_MERCATOR_LATITUDE = 85.0511287798066;

/** Tamaño de tesela de MapLibre GL. */
export const MAP_MERCATOR_TILE_SIZE = 512;

/** Zoom máximo del editor. */
export const MAP_MAX_ZOOM = 22;

/** Encuadre de pantalla del editor. */
export interface MapViewport {
  readonly center: readonly [number, number];
  readonly zoom: number;
  readonly width: number;
  readonly height: number;
}

function normalizeNumber(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

function clampLatitude(latitude: number): number {
  if (!Number.isFinite(latitude)) {
    return 0;
  }

  return Math.min(
    MAP_MAX_MERCATOR_LATITUDE,
    Math.max(-MAP_MAX_MERCATOR_LATITUDE, latitude),
  );
}

/** Tamaño del mundo en píxeles al zoom indicado. */
export function mercatorWorldSize(zoom: number): number {
  const safeZoom = Number.isFinite(zoom) ? Math.max(0, zoom) : 0;

  return MAP_MERCATOR_TILE_SIZE * 2 ** safeZoom;
}

/** Proyecta una posición a píxeles de mundo al zoom indicado. */
export function lngLatToWorldPoint(
  position: MapPosition,
  zoom: number,
): MapScreenPoint {
  const size = mercatorWorldSize(zoom);
  const longitude = Number.isFinite(position[0]) ? position[0] : 0;
  const latitude = clampLatitude(position[1]);
  const sin = Math.sin((latitude * Math.PI) / 180);

  return {
    x: normalizeNumber(((longitude + 180) / 360) * size),
    y: normalizeNumber(
      (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
    ),
  };
}

/** Inversa de `lngLatToWorldPoint`. */
export function worldPointToLngLat(
  point: MapScreenPoint,
  zoom: number,
): MapPosition {
  const size = mercatorWorldSize(zoom);
  const x = Number.isFinite(point.x) ? point.x : 0;
  const y = Number.isFinite(point.y) ? point.y : 0;
  const longitude = (x / size) * 360 - 180;
  const mercatorY = Math.PI * (1 - (2 * y) / size);
  const latitude = (Math.atan(Math.sinh(mercatorY)) * 180) / Math.PI;

  return [normalizeNumber(longitude), normalizeNumber(clampLatitude(latitude))];
}

/** Proyecta una posición geográfica al viewport actual. */
export function projectToViewport(
  position: MapPosition,
  viewport: MapViewport,
): MapScreenPoint {
  const world = lngLatToWorldPoint(position, viewport.zoom);
  const center = lngLatToWorldPoint(
    [viewport.center[0], viewport.center[1]],
    viewport.zoom,
  );

  return {
    x: normalizeNumber(world.x - center.x + viewport.width / 2),
    y: normalizeNumber(world.y - center.y + viewport.height / 2),
  };
}

/** Inversa de `projectToViewport`. */
export function unprojectFromViewport(
  point: MapScreenPoint,
  viewport: MapViewport,
): MapPosition {
  const center = lngLatToWorldPoint(
    [viewport.center[0], viewport.center[1]],
    viewport.zoom,
  );

  return worldPointToLngLat(
    {
      x: point.x + center.x - viewport.width / 2,
      y: point.y + center.y - viewport.height / 2,
    },
    viewport.zoom,
  );
}

/**
 * Calcula centro y zoom para encajar un encuadre en un viewport.
 *
 * Devuelve `null` si el encuadre no es finito o no tiene área. El zoom se limita
 * a `[0, MAP_MAX_ZOOM]` y el centro nunca devuelve `-0`.
 */
export function fitViewportToBounds(
  bounds: MapBounds,
  width: number,
  height: number,
  padding = 24,
): {
  readonly center: readonly [number, number];
  readonly zoom: number;
} | null {
  const values = [bounds.west, bounds.south, bounds.east, bounds.north];

  if (values.some((value) => !Number.isFinite(value))) {
    return null;
  }

  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1;
  const safePadding = Number.isFinite(padding) ? Math.max(0, padding) : 0;
  const availableWidth = Math.max(1, safeWidth - safePadding * 2);
  const availableHeight = Math.max(1, safeHeight - safePadding * 2);

  const northWest = lngLatToWorldPoint([bounds.west, bounds.north], 0);
  const southEast = lngLatToWorldPoint([bounds.east, bounds.south], 0);
  const spanX = Math.max(Number.EPSILON, southEast.x - northWest.x);
  const spanY = Math.max(Number.EPSILON, southEast.y - northWest.y);
  const zoomX = Math.log2(availableWidth / spanX);
  const zoomY = Math.log2(availableHeight / spanY);
  const zoom = Math.min(MAP_MAX_ZOOM, Math.max(0, Math.min(zoomX, zoomY)));
  const center = worldPointToLngLat(
    {
      x: (northWest.x + southEast.x) / 2,
      y: (northWest.y + southEast.y) / 2,
    },
    0,
  );

  return { center, zoom: normalizeNumber(zoom) };
}
