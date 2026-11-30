/**
 * Etiquetas del editor de mapas (#155).
 *
 * Layout puro: ancla geográfica por tipo de geometría, proyección a pantalla,
 * offset de lectura y grosor del halo. No toca el DOM ni MapLibre: el hook y el
 * exportador convierten estas etiquetas en SVG con `textContent`, nunca HTML.
 *
 * Reglas del contrato de #155 §4:
 * - Punto: 10 px por encima del punto, centrada.
 * - Línea: punto medio por longitud, 8 px por encima.
 * - Polígono: centroide del anillo exterior; los agujeros no lo mueven.
 * - El texto se normaliza con `normalizeMapLabelText` (sin controles ni saltos).
 * - Una etiqueta vacía o de una capa oculta no se pinta.
 */
import {
  MAP_LABEL_SIZE_MAX,
  MAP_LABEL_SIZE_MIN,
  normalizeMapLabelText,
  normalizeMapPosition,
  type MapDocument,
  type MapGeometry,
  type MapLabelColorRole,
  type MapPosition,
} from '../../../shared/maps/document';
import type { MapScreenPoint } from './geometry';
import { haversineMeters } from './measure';

/** Separación vertical de una etiqueta de punto, en píxeles de pantalla. */
export const MAP_LABEL_POINT_OFFSET_PX = 10;

/** Separación vertical de una etiqueta de línea, en píxeles de pantalla. */
export const MAP_LABEL_LINE_OFFSET_PX = 8;

/** Separación vertical de una etiqueta de polígono (centroide). */
export const MAP_LABEL_POLYGON_OFFSET_PX = 0;

/** Rol que hereda una etiqueta sin color propio. */
export const MAP_LABEL_DEFAULT_COLOR_ROLE: MapLabelColorRole = 'ink';

/** Proporción del tamaño para el halo fino (`halo: false`). */
export const MAP_LABEL_HALO_FINE_RATIO = 0.08;

/** Proporción del tamaño para el halo reforzado (`halo: true`). */
export const MAP_LABEL_HALO_STRONG_RATIO = 0.22;

/** Etiqueta ya proyectada a píxeles de pantalla. */
export interface MapProjectedLabel {
  readonly featureId: string;
  readonly layerId: string;
  readonly text: string;
  readonly size: number;
  readonly color: MapLabelColorRole;
  readonly halo: boolean;
  readonly x: number;
  readonly y: number;
}

/** Opciones de la proyección de etiquetas. */
export interface MapProjectLabelsOptions {
  /** Ancho del viewport en píxeles; si se pasa, se recortan las de fuera. */
  readonly width?: number | undefined;
  /** Alto del viewport en píxeles; si se pasa, se recortan las de fuera. */
  readonly height?: number | undefined;
}

function isFinitePosition(position: MapPosition): boolean {
  return Number.isFinite(position[0]) && Number.isFinite(position[1]);
}

function clampLabelSize(size: number): number {
  if (!Number.isFinite(size)) {
    return MAP_LABEL_SIZE_MIN;
  }

  return Math.min(
    MAP_LABEL_SIZE_MAX,
    Math.max(MAP_LABEL_SIZE_MIN, Math.round(size)),
  );
}

/**
 * Calcula el punto medio por longitud de una polilínea.
 *
 * Cada tramo se mide con la distancia esférica y la posición se interpola de
 * forma lineal entre los dos vértices que contienen la mitad del recorrido.
 */
function lineAnchor(coordinates: readonly MapPosition[]): MapPosition | null {
  if (coordinates.length < 2) {
    return null;
  }

  if (!coordinates.every(isFinitePosition)) {
    return null;
  }

  const lengths: number[] = [];
  let total = 0;

  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1];
    const end = coordinates[index];

    if (start === undefined || end === undefined) {
      return null;
    }

    const length = haversineMeters(start, end);

    lengths.push(length);
    total += length;
  }

  if (!(total > 0)) {
    return null;
  }

  const half = total / 2;
  let travelled = 0;

  for (let index = 0; index < lengths.length; index += 1) {
    const length = lengths[index] ?? 0;

    if (travelled + length >= half) {
      const start = coordinates[index];
      const end = coordinates[index + 1];

      if (start === undefined || end === undefined) {
        return null;
      }

      const ratio = length > 0 ? (half - travelled) / length : 0;

      return normalizeMapPosition([
        start[0] + (end[0] - start[0]) * ratio,
        start[1] + (end[1] - start[1]) * ratio,
      ]);
    }

    travelled += length;
  }

  const last = coordinates[coordinates.length - 1];

  return last === undefined ? null : last;
}

/**
 * Calcula el centroide del anillo exterior de un polígono.
 *
 * Usa la fórmula del centroide poligonal sobre longitud/latitud; los agujeros
 * no intervienen. Un anillo degenerado (área nula) no tiene centroide y no se
 * etiqueta.
 */
function polygonAnchor(
  rings: readonly (readonly MapPosition[])[],
): MapPosition | null {
  const ring = rings[0];

  if (ring === undefined || ring.length < 3) {
    return null;
  }

  if (!ring.every(isFinitePosition)) {
    return null;
  }

  let twiceArea = 0;
  let weightedX = 0;
  let weightedY = 0;

  for (let index = 0; index < ring.length; index += 1) {
    const current = ring[index];
    const next = ring[(index + 1) % ring.length];

    if (current === undefined || next === undefined) {
      return null;
    }

    const cross = current[0] * next[1] - next[0] * current[1];

    twiceArea += cross;
    weightedX += (current[0] + next[0]) * cross;
    weightedY += (current[1] + next[1]) * cross;
  }

  if (twiceArea === 0 || !Number.isFinite(twiceArea)) {
    return null;
  }

  const longitude = weightedX / (3 * twiceArea);
  const latitude = weightedY / (3 * twiceArea);

  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    return null;
  }

  return normalizeMapPosition([longitude, latitude]);
}

/**
 * Ancla geográfica de la etiqueta de una geometría.
 *
 * Devuelve `null` para geometrías no válidas (sin vértices suficientes,
 * coordenadas no finitas o anillo degenerado).
 */
export function labelAnchorPosition(geometry: MapGeometry): MapPosition | null {
  switch (geometry.type) {
    case 'Point':
      return isFinitePosition(geometry.coordinates)
        ? geometry.coordinates
        : null;
    case 'LineString':
      return lineAnchor(geometry.coordinates);
    case 'Polygon':
      return polygonAnchor(geometry.coordinates);
  }
}

/** Grosor del halo de una etiqueta según su tamaño y refuerzo. */
export function labelHaloWidth(size: number, halo: boolean): number {
  const safeSize = clampLabelSize(size);

  return halo
    ? Math.max(2, Math.round(safeSize * MAP_LABEL_HALO_STRONG_RATIO))
    : Math.max(1, Math.round(safeSize * MAP_LABEL_HALO_FINE_RATIO));
}

function screenOffset(kind: MapGeometry['type']): number {
  switch (kind) {
    case 'Point':
      return MAP_LABEL_POINT_OFFSET_PX;
    case 'LineString':
      return MAP_LABEL_LINE_OFFSET_PX;
    case 'Polygon':
      return MAP_LABEL_POLYGON_OFFSET_PX;
  }
}

function readViewportSize(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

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
 * Proyecta las etiquetas visibles del documento.
 *
 * Excluye features sin etiqueta, etiquetas vacías y capas ocultas. Si se pasa
 * `width`/`height`, descarta las etiquetas cuyo ancla queda fuera del viewport.
 * El orden es el del documento (fondo → frente).
 */
export function projectLabels(
  document: MapDocument,
  visibleLayerIds: ReadonlySet<string> | readonly string[] | null | undefined,
  project: (position: MapPosition) => MapScreenPoint,
  options: MapProjectLabelsOptions = {},
): readonly MapProjectedLabel[] {
  const visible = resolveVisibleLayerIds(document, visibleLayerIds);
  const viewportWidth = readViewportSize(options.width);
  const viewportHeight = readViewportSize(options.height);
  const labels: MapProjectedLabel[] = [];

  for (const feature of document.features) {
    const label = feature.label;

    if (label === undefined || !visible.has(feature.layerId)) {
      continue;
    }

    const text = normalizeMapLabelText(label.text);

    if (text.length === 0) {
      continue;
    }

    const anchor = labelAnchorPosition(feature.geometry);

    if (anchor === null) {
      continue;
    }

    const point = project(anchor);

    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      continue;
    }

    const x = Object.is(point.x, -0) ? 0 : point.x;
    const y = Object.is(point.y, -0)
      ? 0
      : point.y - screenOffset(feature.geometry.type);

    if (
      viewportWidth !== null &&
      viewportHeight !== null &&
      (x < 0 || y < 0 || x > viewportWidth || y > viewportHeight)
    ) {
      continue;
    }

    labels.push({
      featureId: feature.id,
      layerId: feature.layerId,
      text,
      size: clampLabelSize(label.size),
      color: label.color ?? MAP_LABEL_DEFAULT_COLOR_ROLE,
      halo: label.halo,
      x,
      y,
    });
  }

  return labels;
}
