/**
 * Ajuste (snap) del editor de mapas (#155).
 *
 * Construye una vez los candidatos proyectados (vértices, segmentos y bbox de
 * cada feature visible) y busca el más cercano a un punto de pantalla. La
 * prioridad es vértice > segmento > feature y se excluyen la feature activa y
 * las capas ocultas. No conoce MapLibre: recibe la proyección.
 */
import type {
  MapDocument,
  MapGeometry,
  MapPosition,
} from '../../../shared/maps/document';
import type { MapScreenPoint } from './geometry';

/** Tolerancia de ajuste en píxeles de pantalla. */
export const MAP_SNAP_TOLERANCE_PX = 8;

/** Tipo de objetivo de ajuste. */
export type MapSnapKind = 'vertex' | 'segment' | 'feature';

/** Vértice de una feature visible. */
export interface MapSnapVertex {
  readonly kind: 'vertex';
  readonly featureId: string;
  readonly position: MapScreenPoint;
}

/** Segmento de una feature visible. */
export interface MapSnapSegment {
  readonly kind: 'segment';
  readonly featureId: string;
  readonly start: MapScreenPoint;
  readonly end: MapScreenPoint;
}

/** Bounding box proyectado de una feature visible. */
export interface MapSnapBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Feature visible como objetivo de último recurso. */
export interface MapSnapFeature {
  readonly kind: 'feature';
  readonly featureId: string;
  readonly bounds: MapSnapBounds;
}

/** Candidatos de ajuste ya proyectados. */
export interface MapSnapCandidates {
  readonly vertices: readonly MapSnapVertex[];
  readonly segments: readonly MapSnapSegment[];
  readonly features: readonly MapSnapFeature[];
}

/** Resultado de un ajuste. */
export interface MapSnapResult {
  /** Punto de pantalla al que se pega el vértice. */
  readonly position: MapScreenPoint;
  /** Punto de pantalla de entrada (el puntero sin ajustar). */
  readonly screen: MapScreenPoint;
  readonly kind: MapSnapKind;
  readonly featureId: string;
}

function isFinitePoint(point: MapScreenPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function samePoint(first: MapScreenPoint, second: MapScreenPoint): boolean {
  return first.x === second.x && first.y === second.y;
}

function distance(first: MapScreenPoint, second: MapScreenPoint): number {
  return Math.hypot(first.x - second.x, first.y - second.y);
}

/** Punto del segmento `start`→`end` más cercano al punto dado. */
function closestPointOnSegment(
  point: MapScreenPoint,
  start: MapScreenPoint,
  end: MapScreenPoint,
): MapScreenPoint {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    return start;
  }

  const t = Math.min(
    1,
    Math.max(
      0,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared,
    ),
  );

  return { x: start.x + t * dx, y: start.y + t * dy };
}

/** Punto del borde del bbox más cercano al punto dado. */
function closestPointOnBounds(
  point: MapScreenPoint,
  bounds: MapSnapBounds,
): MapScreenPoint {
  const corners = [
    closestPointOnSegment(
      point,
      { x: bounds.minX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.minY },
    ),
    closestPointOnSegment(
      point,
      { x: bounds.maxX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.maxY },
    ),
    closestPointOnSegment(
      point,
      { x: bounds.maxX, y: bounds.maxY },
      { x: bounds.minX, y: bounds.maxY },
    ),
    closestPointOnSegment(
      point,
      { x: bounds.minX, y: bounds.maxY },
      { x: bounds.minX, y: bounds.minY },
    ),
  ];
  let best = corners[0];

  if (best === undefined) {
    return point;
  }

  for (const candidate of corners) {
    if (distance(point, candidate) < distance(point, best)) {
      best = candidate;
    }
  }

  return best;
}

function projectedPaths(
  geometry: MapGeometry,
  project: (position: MapPosition) => MapScreenPoint,
): readonly (readonly MapScreenPoint[])[] {
  switch (geometry.type) {
    case 'Point':
      return [[project(geometry.coordinates)]];
    case 'LineString':
      return [geometry.coordinates.map((position) => project(position))];
    case 'Polygon':
      return geometry.coordinates.map((ring) =>
        ring.map((position) => project(position)),
      );
  }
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
 * Construye los candidatos de ajuste del documento.
 *
 * Proyecta cada feature una sola vez. Excluye la feature activa y las capas
 * ocultas; las bloqueadas sí se pueden usar como destino.
 */
export function buildSnapCandidates(
  document: MapDocument,
  visibleLayerIds: ReadonlySet<string> | readonly string[] | null | undefined,
  excludeFeatureId: string | null | undefined,
  project: (position: MapPosition) => MapScreenPoint,
): MapSnapCandidates {
  const visible = resolveVisibleLayerIds(document, visibleLayerIds);
  const vertices: MapSnapVertex[] = [];
  const segments: MapSnapSegment[] = [];
  const features: MapSnapFeature[] = [];

  for (const feature of document.features) {
    if (feature.id === excludeFeatureId || !visible.has(feature.layerId)) {
      continue;
    }

    const paths = projectedPaths(feature.geometry, project);

    if (paths.some((path) => path.some((point) => !isFinitePoint(point)))) {
      continue;
    }

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const path of paths) {
      let previous: MapScreenPoint | null = null;

      for (const point of path) {
        minX = Math.min(minX, point.x);
        minY = Math.min(minY, point.y);
        maxX = Math.max(maxX, point.x);
        maxY = Math.max(maxY, point.y);

        if (previous === null || !samePoint(previous, point)) {
          vertices.push({
            kind: 'vertex',
            featureId: feature.id,
            position: point,
          });
        }

        if (previous !== null && !samePoint(previous, point)) {
          segments.push({
            kind: 'segment',
            featureId: feature.id,
            start: previous,
            end: point,
          });
        }

        previous = point;
      }
    }

    if (Number.isFinite(minX)) {
      features.push({
        kind: 'feature',
        featureId: feature.id,
        bounds: { minX, minY, maxX, maxY },
      });
    }
  }

  return { vertices, segments, features };
}

/**
 * Busca el candidato de ajuste más cercano al punto de pantalla.
 *
 * Devuelve `null` si no hay ninguno dentro de la tolerancia. El vértice gana al
 * segmento y el segmento al borde del bbox.
 */
export function findSnap(
  pointPx: MapScreenPoint,
  candidates: MapSnapCandidates,
  tolerancePx: number = MAP_SNAP_TOLERANCE_PX,
): MapSnapResult | null {
  if (!isFinitePoint(pointPx)) {
    return null;
  }

  const tolerance =
    Number.isFinite(tolerancePx) && tolerancePx >= 0
      ? tolerancePx
      : MAP_SNAP_TOLERANCE_PX;
  const nearest = <Candidate>(
    entries: readonly Candidate[],
    kind: MapSnapKind,
    target: (candidate: Candidate) => {
      readonly featureId: string;
      readonly position: MapScreenPoint;
    },
  ): MapSnapResult | null => {
    let best: MapSnapResult | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const entry of entries) {
      const { featureId, position } = target(entry);
      const current = distance(pointPx, position);

      if (current > tolerance || current >= bestDistance) {
        continue;
      }

      best = { position, screen: pointPx, kind, featureId };
      bestDistance = current;
    }

    return best;
  };

  const vertex = nearest(
    candidates.vertices,
    'vertex',
    (candidate) => candidate,
  );

  if (vertex !== null) {
    return vertex;
  }

  const segment = nearest(candidates.segments, 'segment', (candidate) => ({
    featureId: candidate.featureId,
    position: closestPointOnSegment(pointPx, candidate.start, candidate.end),
  }));

  if (segment !== null) {
    return segment;
  }

  return nearest(candidates.features, 'feature', (candidate) => ({
    featureId: candidate.featureId,
    position: closestPointOnBounds(pointPx, candidate.bounds),
  }));
}
