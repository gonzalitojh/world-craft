/**
 * Operaciones puras sobre el fondo raster del estilo (#155, fase F4b).
 *
 * El fondo vive en `MapStyle.background` (fuente única) y el hook lo actualiza
 * de forma inmutable. Estas funciones no tocan React, MapLibre ni el DOM: el
 * autoguardado recibe el mismo documento y el estilo nuevo por referencia, y el
 * estilo resultante sigue siendo válido para `validateMapStyle`.
 */
import type {
  MapBackground,
  MapBackgroundBounds,
  MapStyle,
} from '../../../shared/maps/style';

/** Estado del fondo raster del mapa. */
export type MapEditorBackgroundStatus =
  'none' | 'loading' | 'ready' | 'missing' | 'error';

/** Opacidad inicial de un fondo recién importado. */
export const MAP_BACKGROUND_DEFAULT_OPACITY = 0.8;

/** Acota una opacidad al rango `[0, 1]`; un valor no finito cae a 0. */
export function clampMapBackgroundOpacity(opacity: number): number {
  if (!Number.isFinite(opacity)) {
    return 0;
  }

  return Math.min(1, Math.max(0, opacity));
}

/** Indica si unos bounds son finitos, están en rango y no están invertidos. */
export function isValidMapBackgroundBounds(
  bounds: MapBackgroundBounds,
): boolean {
  const { west, south, east, north } = bounds;

  return (
    Number.isFinite(west) &&
    Number.isFinite(south) &&
    Number.isFinite(east) &&
    Number.isFinite(north) &&
    west >= -180 &&
    east <= 180 &&
    south >= -90 &&
    north <= 90 &&
    west <= east &&
    south <= north
  );
}

function sameBounds(
  first: MapBackgroundBounds,
  second: MapBackgroundBounds,
): boolean {
  return (
    first.west === second.west &&
    first.south === second.south &&
    first.east === second.east &&
    first.north === second.north
  );
}

function sameBackground(
  first: MapBackground | null,
  second: MapBackground | null,
): boolean {
  if (first === null || second === null) {
    return first === second;
  }

  return (
    first.assetId === second.assetId &&
    first.opacity === second.opacity &&
    sameBounds(first.bounds, second.bounds)
  );
}

/** Crea la referencia del fondo con la opacidad inicial del editor. */
export function createMapBackground(
  assetId: string,
  bounds: MapBackgroundBounds,
  opacity: number = MAP_BACKGROUND_DEFAULT_OPACITY,
): MapBackground {
  return {
    assetId,
    bounds: { ...bounds },
    opacity: clampMapBackgroundOpacity(opacity),
  };
}

/** Devuelve el estilo con el fondo indicado (`null` lo quita). */
export function withMapBackground(
  style: MapStyle,
  background: MapBackground | null,
): MapStyle {
  if (sameBackground(style.background, background)) {
    return style;
  }

  return { ...style, background };
}

/**
 * Cambia la opacidad del fondo sin tocar el documento.
 *
 * Sin fondo o con la misma opacidad devuelve el estilo original para no marcar
 * el mapa como sucio sin necesidad.
 */
export function withMapBackgroundOpacity(
  style: MapStyle,
  opacity: number,
): MapStyle {
  const background = style.background;

  if (background === null) {
    return style;
  }

  const value = clampMapBackgroundOpacity(opacity);

  if (background.opacity === value) {
    return style;
  }

  return {
    ...style,
    background: { ...background, opacity: value },
  };
}

/**
 * Cambia los bounds del fondo.
 *
 * Unos bounds inválidos (no finitos, fuera de rango o invertidos) se ignoran y
 * se conserva el estilo: la validación de la interfaz es la primera puerta,
 * pero el hook no debe poder guardar un estilo que `validateMapStyle` rechace.
 */
export function withMapBackgroundBounds(
  style: MapStyle,
  bounds: MapBackgroundBounds,
): MapStyle {
  const background = style.background;

  if (background === null || !isValidMapBackgroundBounds(bounds)) {
    return style;
  }

  if (sameBounds(background.bounds, bounds)) {
    return style;
  }

  return {
    ...style,
    background: { ...background, bounds: { ...bounds } },
  };
}
