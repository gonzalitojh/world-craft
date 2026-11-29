/**
 * Ayudas puras de visibilidad, recuentos y elementos de los mapas.
 *
 * La visibilidad de capa vive en el documento (v2) y se expone aquí como un
 * mapa derivado para la cámara, la exportación y los recuentos. Este módulo no
 * conoce React ni MapLibre.
 */
import type { MapDocument, MapLayer } from '../../shared/maps/document';

/** Visibilidad por defecto: la que declara el documento capa a capa. */
export function initialLayerVisibility(
  document: MapDocument | null,
): Readonly<Record<string, boolean>> {
  if (document === null) {
    return {};
  }

  return Object.fromEntries(
    document.layers.map((layer) => [layer.id, layer.visible]),
  );
}

/** Cuenta las features de cada capa; las capas sin features aparecen en 0. */
export function countFeaturesByLayer(
  document: MapDocument | null,
): Readonly<Record<string, number>> {
  if (document === null) {
    return {};
  }

  const counts: Record<string, number> = Object.fromEntries(
    document.layers.map((layer) => [layer.id, 0]),
  );

  for (const feature of document.features) {
    counts[feature.layerId] = (counts[feature.layerId] ?? 0) + 1;
  }

  return counts;
}

/** Indica si una capa está marcada como visible en la sesión. */
function isVisible(
  layer: MapLayer,
  visibility: Readonly<Record<string, boolean>>,
): boolean {
  return visibility[layer.id] ?? layer.visible;
}

/** Capas visibles de la sesión. */
export function visibleLayers(
  document: MapDocument | null,
  visibility: Readonly<Record<string, boolean>>,
): readonly MapLayer[] {
  if (document === null) {
    return [];
  }

  return document.layers.filter((layer) => isVisible(layer, visibility));
}

/** Número de capas visibles. */
export function visibleLayerCount(
  document: MapDocument | null,
  visibility: Readonly<Record<string, boolean>>,
): number {
  return visibleLayers(document, visibility).length;
}

/** Número total de capas del documento. */
export function totalLayerCount(document: MapDocument | null): number {
  return document?.layers.length ?? 0;
}

/** Indica si alguna capa visible contiene features. */
export function hasVisibleFeatures(
  document: MapDocument | null,
  visibility: Readonly<Record<string, boolean>>,
): boolean {
  if (document === null) {
    return false;
  }

  const visibleIds = new Set(
    visibleLayers(document, visibility).map((layer) => layer.id),
  );

  return document.features.some((feature) => visibleIds.has(feature.layerId));
}

/** Indica si el documento tiene features aunque ahora estén todas ocultas. */
export function hasAnyFeatures(document: MapDocument | null): boolean {
  return (document?.features.length ?? 0) > 0;
}

/** Número de features en capas visibles. */
export function visibleFeatureCount(
  document: MapDocument | null,
  visibility: Readonly<Record<string, boolean>>,
): number {
  if (document === null) {
    return 0;
  }

  const visibleIds = new Set(
    visibleLayers(document, visibility).map((layer) => layer.id),
  );

  return document.features.filter((feature) => visibleIds.has(feature.layerId))
    .length;
}
