/**
 * Cámara inicial y encuadre del visor de mapas (#153).
 *
 * Módulo puro: usa el encuadre persistido, el bounding box de las features
 * visibles o una cámara neutra. No importa MapLibre.
 */
import {
  computeFeatureBounds,
  type MapBounds,
} from '../../shared/maps/bounds';
import type { MapDocument } from '../../shared/maps/document';
import { visibleLayers } from './layers';

/** Margen del encuadre en píxeles. */
export const MAP_FIT_PADDING = 32;

/** Cámara neutra cuando no hay bounds ni features visibles. */
export const MAP_NEUTRAL_CAMERA = Object.freeze({
  center: [0, 0] as const,
  zoom: 1.2,
});

/** Resultado del cálculo de cámara inicial. */
export type InitialMapCamera =
  | { readonly kind: 'fit'; readonly bounds: MapBounds }
  | {
      readonly kind: 'neutral';
      readonly center: readonly [number, number];
      readonly zoom: number;
    };

/**
 * Resuelve la cámara inicial.
 *
 * Prioridad: `bounds` persistido del mapa, bounding box de las features de las
 * capas visibles y, por último, cámara neutra. La visibilidad de sesión manda
 * sobre la del documento.
 */
export function resolveInitialCamera(
  document: MapDocument | null,
  bounds: MapBounds | null,
  visibility?: Readonly<Record<string, boolean>>,
): InitialMapCamera {
  if (bounds !== null) {
    return { kind: 'fit', bounds };
  }

  const featureBounds = computeVisibleFeatureBounds(document, visibility);

  if (featureBounds !== null) {
    return { kind: 'fit', bounds: featureBounds };
  }

  return {
    kind: 'neutral',
    center: MAP_NEUTRAL_CAMERA.center,
    zoom: MAP_NEUTRAL_CAMERA.zoom,
  };
}

/** Bounding box de las features de las capas visibles. */
export function computeVisibleFeatureBounds(
  document: MapDocument | null,
  visibility?: Readonly<Record<string, boolean>>,
): MapBounds | null {
  if (document === null) {
    return null;
  }

  const layers = visibleLayers(document, visibility ?? {});
  const visibleIds = new Set(layers.map((layer) => layer.id));
  // `computeFeatureBounds` vuelve a comprobar `layer.visible`; se normaliza la
  // copia para que la visibilidad de sesión mande sobre la del documento.
  const normalized = {
    ...document,
    layers: document.layers.map((layer) => ({
      ...layer,
      visible: visibleIds.has(layer.id),
    })),
  };

  return computeFeatureBounds(normalized, visibleIds);
}

/** Indica si la cámara contiene algún encuadre calculable. */
export function hasFitBounds(camera: InitialMapCamera): boolean {
  return camera.kind === 'fit';
}
