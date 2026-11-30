/**
 * Leyenda del editor de mapas (#155).
 *
 * Lista las capas visibles con al menos un elemento, de frente a fondo (el
 * orden de la lista de capas), con el rol resuelto y el recuento. La exportación
 * no se trunca: el tope de filas es solo del overlay del lienzo.
 */
import type { MapDocument } from '../../../shared/maps/document';
import {
  resolveMapLayerStyle,
  type MapColorRole,
  type MapStyle,
} from '../../../shared/maps/style';

/** Fila de la leyenda. */
export interface MapLegendEntry {
  readonly layerId: string;
  readonly name: string;
  /** Rol efectivo del relleno de la capa (la muestra usa relleno y borde). */
  readonly role: MapColorRole;
  readonly count: number;
}

/** Filas visibles en el overlay y capas que quedan fuera. */
export interface MapLegendOverlay {
  readonly rows: readonly MapLegendEntry[];
  readonly hiddenCount: number;
}

/** Tope de filas del overlay en el lienzo. */
export const MAP_LEGEND_DEFAULT_MAX_ROWS = 6;

function resolveVisibleLayerIds(
  document: MapDocument,
  visibleLayerIds: ReadonlySet<string> | readonly string[] | null | undefined,
): ReadonlySet<string> {
  const requested =
    visibleLayerIds === null || visibleLayerIds === undefined
      ? null
      : new Set(visibleLayerIds);
  const visible = new Set<string>();

  for (const layer of document.layers) {
    if (!layer.visible) {
      continue;
    }

    if (requested !== null && !requested.has(layer.id)) {
      continue;
    }

    visible.add(layer.id);
  }

  return visible;
}

/**
 * Construye las filas de la leyenda.
 *
 * El orden es el de la lista de capas (frente primero), no el del array del
 * documento (fondo primero).
 */
export function buildLegendEntries(
  document: MapDocument,
  visibleLayerIds: ReadonlySet<string> | readonly string[] | null | undefined,
  style: MapStyle,
): readonly MapLegendEntry[] {
  const visible = resolveVisibleLayerIds(document, visibleLayerIds);
  const counts = new Map<string, number>();

  for (const feature of document.features) {
    counts.set(feature.layerId, (counts.get(feature.layerId) ?? 0) + 1);
  }

  const entries: MapLegendEntry[] = [];

  for (const layer of [...document.layers].reverse()) {
    if (!visible.has(layer.id)) {
      continue;
    }

    const count = counts.get(layer.id) ?? 0;

    if (count === 0) {
      continue;
    }

    entries.push({
      layerId: layer.id,
      name: layer.name,
      role: resolveMapLayerStyle(style, layer).fill,
      count,
    });
  }

  return entries;
}

/**
 * Recorta las filas del overlay y cuenta las que quedan fuera.
 *
 * No modifica las entradas originales: la exportación usa la lista completa.
 */
export function overlayLegendRows(
  entries: readonly MapLegendEntry[],
  maxRows: number = MAP_LEGEND_DEFAULT_MAX_ROWS,
): MapLegendOverlay {
  const limit =
    Number.isFinite(maxRows) && maxRows >= 1
      ? Math.floor(maxRows)
      : MAP_LEGEND_DEFAULT_MAX_ROWS;
  const rows = entries.slice(0, limit);

  return {
    rows,
    hiddenCount: Math.max(0, entries.length - rows.length),
  };
}
