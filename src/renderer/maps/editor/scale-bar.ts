/**
 * Escala gráfica del editor de mapas (#155).
 *
 * Metros por píxel con la misma proyección Web Mercator que MapLibre (teselas
 * de 512 px) y elección de un paso 1-2-5 para que la barra mida entre 64 y
 * 144 px con un objetivo de 96. Módulo puro: sin DOM ni MapLibre.
 */
import {
  MAP_MAX_MERCATOR_LATITUDE,
  MAP_MERCATOR_TILE_SIZE,
} from './projection';

/**
 * Circunferencia ecuatorial WGS84 que usa MapLibre, en metros.
 *
 * No se reutiliza `EARTH_RADIUS_METERS` (radio medio, para haversine): la
 * escala gráfica debe coincidir con la cámara del mapa.
 */
export const MAP_MERCATOR_EARTH_CIRCUMFERENCE_METERS = 40_075_016.68557849;

/** Rango por defecto de la barra, en píxeles. */
export const MAP_SCALE_BAR_MIN_PX = 64;
export const MAP_SCALE_BAR_MAX_PX = 144;
export const MAP_SCALE_BAR_TARGET_PX = 96;

/** Opciones de la elección de escala. */
export interface MapScaleBarOptions {
  readonly minPx?: number | undefined;
  readonly maxPx?: number | undefined;
  readonly targetPx?: number | undefined;
}

/** Barra de escala elegida: distancia redonda y ancho en píxeles. */
export interface MapScaleBar {
  readonly meters: number;
  readonly widthPx: number;
}

function readPositive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

/**
 * Metros por píxel a un zoom y una latitud dados.
 *
 * La latitud se acota al límite de Mercator y los valores no finitos se tratan
 * como 0. Devuelve un número finito y no negativo.
 */
export function metersPerPixel(zoom: number, latitude: number): number {
  const safeZoom = Number.isFinite(zoom) ? Math.max(0, zoom) : 0;
  const safeLatitude = Number.isFinite(latitude)
    ? Math.min(
        MAP_MAX_MERCATOR_LATITUDE,
        Math.max(-MAP_MAX_MERCATOR_LATITUDE, latitude),
      )
    : 0;
  const worldSize = MAP_MERCATOR_TILE_SIZE * 2 ** safeZoom;
  const cosine = Math.cos((safeLatitude * Math.PI) / 180);

  return (
    (cosine * MAP_MERCATOR_EARTH_CIRCUMFERENCE_METERS) / Math.max(1, worldSize)
  );
}

/**
 * Elige la barra de escala más cercana al ancho objetivo.
 *
 * Los pasos son 1-2-5 × 10ⁿ. Se prefiere un ancho dentro de `[minPx, maxPx]`;
 * si ningún paso cae en el rango, se usa el más cercano al objetivo (caso
 * excepcional que el diseño declara). Devuelve `null` si `metersPerPixel` no es
 * un número positivo finito.
 */
export function chooseScaleBar(
  metersPerPixelValue: number,
  options: MapScaleBarOptions = {},
): MapScaleBar | null {
  if (!Number.isFinite(metersPerPixelValue) || metersPerPixelValue <= 0) {
    return null;
  }

  const minPx = readPositive(options.minPx, MAP_SCALE_BAR_MIN_PX);
  const maxPx = readPositive(options.maxPx, MAP_SCALE_BAR_MAX_PX);
  const targetPx = readPositive(options.targetPx, MAP_SCALE_BAR_TARGET_PX);
  const lower = Math.min(minPx, maxPx);
  const upper = Math.max(minPx, maxPx);
  const candidates: MapScaleBar[] = [];

  for (let exponent = -12; exponent <= 18; exponent += 1) {
    for (const mantissa of [1, 2, 5]) {
      const meters = mantissa * 10 ** exponent;

      candidates.push({
        meters,
        widthPx: meters / metersPerPixelValue,
      });
    }
  }

  const inRange = candidates.filter(
    (candidate) => candidate.widthPx >= lower && candidate.widthPx <= upper,
  );
  const pool = inRange.length > 0 ? inRange : candidates;
  let best = pool[0];

  if (best === undefined) {
    return null;
  }

  for (const candidate of pool) {
    if (
      Math.abs(candidate.widthPx - targetPx) < Math.abs(best.widthPx - targetPx)
    ) {
      best = candidate;
    }
  }

  return best;
}
