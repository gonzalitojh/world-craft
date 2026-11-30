/**
 * Encuadre de exportación y extensión completa (#155).
 *
 * Módulo puro: calcula la unión del bounding box de las features visibles y los
 * `bounds` del fondo raster visible, y la encaja en un viewport con padding.
 * No conoce MapLibre ni escribe archivos.
 *
 * La extensión completa respeta la decisión D-155-11: incluye únicamente el
 * contenido de las capas visibles y el fondo visible; las capas ocultas no se
 * exportan.
 */
import {
  computeFeatureBounds,
  type MapBounds,
} from '../../../shared/maps/bounds';
import type { MapDocument } from '../../../shared/maps/document';
import type { MapStyle } from '../../../shared/maps/style';
import { fitViewportToBounds, type MapViewport } from './projection';

/** Modo de encuadre de la exportación. */
export type MapExportExtent = 'current' | 'full';

/** Margen de la extensión completa como fracción del lado menor. */
export const MAP_EXPORT_EXTENT_PADDING_RATIO = 0.08;

/** Margen mínimo de la extensión completa, en píxeles. */
export const MAP_EXPORT_EXTENT_MIN_PADDING_PX = 16;

function positiveDimension(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Padding de la extensión completa: 8 % del lado menor, mínimo 16 px. */
export function exportExtentPadding(width: number, height: number): number {
  const safeWidth = positiveDimension(width, 1);
  const safeHeight = positiveDimension(height, 1);
  const side = Math.min(safeWidth, safeHeight);
  const padding = Math.round(side * MAP_EXPORT_EXTENT_PADDING_RATIO);

  return Math.max(MAP_EXPORT_EXTENT_MIN_PADDING_PX, padding);
}

function backgroundBounds(style: MapStyle): MapBounds | null {
  const background = style.background;

  if (background === null || !(background.opacity > 0)) {
    return null;
  }

  const { west, south, east, north } = background.bounds;

  if (
    !Number.isFinite(west) ||
    !Number.isFinite(south) ||
    !Number.isFinite(east) ||
    !Number.isFinite(north)
  ) {
    return null;
  }

  return { west, south, east, north, zoom: null };
}

function mergeBounds(
  first: MapBounds | null,
  second: MapBounds | null,
): MapBounds | null {
  if (first === null) {
    return second;
  }

  if (second === null) {
    return first;
  }

  return {
    west: Math.min(first.west, second.west),
    south: Math.min(first.south, second.south),
    east: Math.max(first.east, second.east),
    north: Math.max(first.north, second.north),
    zoom: null,
  };
}

/**
 * Unión del bbox de las features visibles y del fondo raster visible.
 *
 * Devuelve `null` si no hay contenido exportable.
 */
export function computeExportBounds(
  document: MapDocument,
  visibleLayerIds: readonly string[],
  style: MapStyle,
): MapBounds | null {
  const featureBounds = computeFeatureBounds(
    document,
    new Set(visibleLayerIds),
  );

  return mergeBounds(featureBounds, backgroundBounds(style));
}

/**
 * Calcula el viewport de la extensión completa.
 *
 * Encaja la unión de contenido visible en `width × height` con el padding de
 * extensión. Devuelve `null` si no hay contenido o si el encuadre no es
 * calculable, para que el llamador conserve el viewport actual.
 */
export function computeExportViewport(
  document: MapDocument,
  visibleLayerIds: readonly string[],
  style: MapStyle,
  width: number,
  height: number,
  padding?: number,
): MapViewport | null {
  const bounds = computeExportBounds(document, visibleLayerIds, style);

  if (bounds === null) {
    return null;
  }

  const safeWidth = positiveDimension(width, 1);
  const safeHeight = positiveDimension(height, 1);
  const safePadding =
    padding !== undefined && Number.isFinite(padding)
      ? Math.max(0, padding)
      : exportExtentPadding(safeWidth, safeHeight);
  const fitted = fitViewportToBounds(
    bounds,
    safeWidth,
    safeHeight,
    safePadding,
  );

  if (fitted === null) {
    return null;
  }

  return {
    center: fitted.center,
    zoom: fitted.zoom,
    width: safeWidth,
    height: safeHeight,
  };
}

/**
 * Resuelve el viewport de exportación.
 *
 * `current` devuelve el viewport recibido. `full` calcula la extensión completa y
 * cae al viewport actual si no hay contenido exportable.
 */
export function resolveExportViewport(
  document: MapDocument,
  visibleLayerIds: readonly string[],
  style: MapStyle,
  currentViewport: MapViewport,
  extent: MapExportExtent,
): MapViewport {
  if (extent !== 'full') {
    return currentViewport;
  }

  return (
    computeExportViewport(
      document,
      visibleLayerIds,
      style,
      currentViewport.width,
      currentViewport.height,
    ) ?? currentViewport
  );
}
