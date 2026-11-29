/**
 * Geometría pura del editor de mapas (#154).
 *
 * Normaliza borradores de Terra Draw al documento v2, clasifica geometrías,
 * desplaza features duplicadas y resuelve la selección por pantalla sin
 * MapLibre. Todo es inmutable y no toca el DOM: la proyección se inyecta o llega
 * ya resuelta.
 */
import {
  MAP_DOCUMENT_LIMITS,
  isClosedMapRing,
  normalizeMapPosition,
  type MapGeometry,
  type MapLayerKind,
  type MapPosition,
} from '../../../shared/maps/document';

/** Tipo de geometría persistible. */
export type MapGeometryKind = MapGeometry['type'];

/** Punto en píxeles de pantalla. */
export interface MapScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** Tolerancia de selección para puntos y líneas, en píxeles. */
export const MAP_HIT_TOLERANCE_PX = 6;

/** Radios de selección por defecto. */
export const MAP_HIT_OPTIONS_DEFAULT = Object.freeze({
  tolerancePx: MAP_HIT_TOLERANCE_PX,
});

const MAX_VERTICES = MAP_DOCUMENT_LIMITS.maxVerticesPerFeature;

/** Códigos estables de normalización de geometría. */
export type MapGeometryNormalizationErrorCode =
  'invalid-geometry' | 'degenerate' | 'holes' | 'limit-vertices';

/** Resultado tipado de normalizar una geometría de borrador. */
export type MapGeometryNormalizationResult =
  | { readonly ok: true; readonly geometry: MapGeometry }
  | {
      readonly ok: false;
      readonly error: { readonly code: MapGeometryNormalizationErrorCode };
    };

/** Geometría ya proyectada a píxeles de pantalla. */
export type MapProjectedGeometry =
  | { readonly type: 'Point'; readonly coordinates: MapScreenPoint }
  | {
      readonly type: 'LineString';
      readonly coordinates: readonly MapScreenPoint[];
    }
  | {
      readonly type: 'Polygon';
      readonly coordinates: readonly (readonly MapScreenPoint[])[];
    };

/** Feature candidata a la selección por pantalla. */
export interface MapHitTestCandidate {
  readonly featureId: string;
  readonly layerId: string;
  /** Índice de la capa en el documento (mayor = se pinta encima). */
  readonly layerIndex: number;
  /** Índice de la feature en el documento (mayor = se pinta encima). */
  readonly featureIndex: number;
  readonly geometry: MapProjectedGeometry;
  /** Una capa oculta no se pinta ni se puede seleccionar. */
  readonly hidden?: boolean;
}

/** Opciones de la prueba de impacto. */
export interface MapHitTestOptions {
  readonly tolerancePx?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readPosition(value: unknown): MapPosition | null {
  if (!Array.isArray(value) || value.length < 2) {
    return null;
  }

  const longitude = value[0];
  const latitude = value[1];

  if (typeof longitude !== 'number' || !Number.isFinite(longitude)) {
    return null;
  }

  if (typeof latitude !== 'number' || !Number.isFinite(latitude)) {
    return null;
  }

  return normalizeMapPosition([longitude, latitude]);
}

function samePosition(first: MapPosition, second: MapPosition): boolean {
  return first[0] === second[0] && first[1] === second[1];
}

/** Quita posiciones consecutivas repetidas tras normalizar. */
function dedupePositions(
  positions: readonly MapPosition[],
): readonly MapPosition[] {
  const result: MapPosition[] = [];

  for (const position of positions) {
    const last = result[result.length - 1];

    if (last === undefined || !samePosition(last, position)) {
      result.push(position);
    }
  }

  return result;
}

function distinctCount(positions: readonly MapPosition[]): number {
  const seen = new Set<string>();

  for (const position of positions) {
    seen.add(`${position[0]},${position[1]}`);
  }

  return seen.size;
}

function failGeometry(
  code: MapGeometryNormalizationErrorCode,
): MapGeometryNormalizationResult {
  return { ok: false, error: { code } };
}

function normalizePoint(coordinates: unknown): MapGeometryNormalizationResult {
  const position = readPosition(coordinates);

  if (position === null) {
    return failGeometry('invalid-geometry');
  }

  return { ok: true, geometry: { type: 'Point', coordinates: position } };
}

function normalizeLineString(
  coordinates: unknown,
): MapGeometryNormalizationResult {
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    return failGeometry('invalid-geometry');
  }

  const positions: MapPosition[] = [];

  for (const raw of coordinates) {
    const position = readPosition(raw);

    if (position === null) {
      return failGeometry('invalid-geometry');
    }

    positions.push(position);
  }

  const deduped = dedupePositions(positions);

  if (deduped.length < 2) {
    return failGeometry('degenerate');
  }

  if (deduped.length > MAX_VERTICES) {
    return failGeometry('limit-vertices');
  }

  return {
    ok: true,
    geometry: { type: 'LineString', coordinates: deduped },
  };
}

/**
 * Normaliza un polígono simple.
 *
 * El documento v2 solo admite un anillo exterior; un polígono con más anillos
 * (agujeros) se rechaza con un código propio. El anillo se cierra, se deduplica
 * y debe conservar al menos tres vértices distintos.
 */
function normalizePolygon(
  coordinates: unknown,
): MapGeometryNormalizationResult {
  if (!Array.isArray(coordinates) || coordinates.length === 0) {
    return failGeometry('invalid-geometry');
  }

  if (coordinates.length > 1) {
    return failGeometry('holes');
  }

  const rawRing = coordinates[0];

  if (!Array.isArray(rawRing)) {
    return failGeometry('invalid-geometry');
  }

  const positions: MapPosition[] = [];

  for (const raw of rawRing) {
    const position = readPosition(raw);

    if (position === null) {
      return failGeometry('invalid-geometry');
    }

    positions.push(position);
  }

  const deduped = dedupePositions(positions);

  if (distinctCount(deduped) < 3) {
    return failGeometry('degenerate');
  }

  const first = deduped[0];

  if (first === undefined) {
    return failGeometry('degenerate');
  }

  const last = deduped[deduped.length - 1];
  const closed =
    last !== undefined && samePosition(first, last)
      ? deduped
      : [...deduped, first];

  if (closed.length > MAX_VERTICES) {
    return failGeometry('limit-vertices');
  }

  return {
    ok: true,
    geometry: { type: 'Polygon', coordinates: [closed] },
  };
}

/**
 * Normaliza la geometría que devuelve Terra Draw o un dibujo del editor.
 *
 * Cierra anillos, deduplica posiciones consecutivas, redondea a siete
 * decimales y rechaza geometrías degeneradas. No lanza por datos del usuario.
 */
export function normalizeDraftGeometry(
  input: unknown,
): MapGeometryNormalizationResult {
  if (!isRecord(input) || typeof input.type !== 'string') {
    return failGeometry('invalid-geometry');
  }

  const coordinates = input.coordinates;

  switch (input.type) {
    case 'Point':
      return normalizePoint(coordinates);
    case 'LineString':
      return normalizeLineString(coordinates);
    case 'Polygon':
      return normalizePolygon(coordinates);
    default:
      return failGeometry('invalid-geometry');
  }
}

/** Tipo de geometría guardada (`Point`, `LineString` o `Polygon`). */
export function geometryKindOf(geometry: MapGeometry): MapGeometryKind {
  return geometry.type;
}

/** Familia de capa que corresponde a una geometría. */
export function layerKindForGeometry(
  geometryKind: MapGeometryKind,
): MapLayerKind {
  switch (geometryKind) {
    case 'Point':
      return 'point';
    case 'LineString':
      return 'path';
    case 'Polygon':
      return 'region';
  }
}

/** Indica si una capa admite la geometría indicada. */
export function isGeometryAllowedInLayer(
  geometryKind: MapGeometryKind,
  layerKind: MapLayerKind,
): boolean {
  switch (layerKind) {
    case 'region':
      return geometryKind === 'Polygon';
    case 'path':
      return geometryKind === 'LineString';
    case 'point':
      return geometryKind === 'Point';
  }
}

/**
 * Cuenta los vértices visibles de una geometría.
 *
 * El punto cuenta uno y los anillos cerrados no repiten el vértice de cierre.
 */
export function countVertices(geometry: MapGeometry): number {
  switch (geometry.type) {
    case 'Point':
      return 1;
    case 'LineString':
      return geometry.coordinates.length;
    case 'Polygon':
      return geometry.coordinates.reduce(
        (total, ring) =>
          total + (isClosedMapRing(ring) ? ring.length - 1 : ring.length),
        0,
      );
  }
}

/**
 * Desplaza una geometría en grados.
 *
 * Las posiciones se normalizan de nuevo; un polígono conserva el cierre. No
 * modifica la geometría original.
 */
export function offsetGeometry(
  geometry: MapGeometry,
  delta: readonly [number, number],
): MapGeometry {
  const shift = (position: MapPosition): MapPosition =>
    normalizeMapPosition([position[0] + delta[0], position[1] + delta[1]]);

  switch (geometry.type) {
    case 'Point':
      return { type: 'Point', coordinates: shift(geometry.coordinates) };
    case 'LineString':
      return {
        type: 'LineString',
        coordinates: geometry.coordinates.map(shift),
      };
    case 'Polygon':
      return {
        type: 'Polygon',
        coordinates: geometry.coordinates.map((ring) => ring.map(shift)),
      };
  }
}

/** Proyecta una geometría entera con una función inyectada. */
export function projectMapGeometry(
  geometry: MapGeometry,
  project: (position: MapPosition) => MapScreenPoint,
): MapProjectedGeometry {
  switch (geometry.type) {
    case 'Point':
      return { type: 'Point', coordinates: project(geometry.coordinates) };
    case 'LineString':
      return {
        type: 'LineString',
        coordinates: geometry.coordinates.map((position) => project(position)),
      };
    case 'Polygon':
      return {
        type: 'Polygon',
        coordinates: geometry.coordinates.map((ring) =>
          ring.map((position) => project(position)),
        ),
      };
  }
}

function distanceToSegment(
  point: MapScreenPoint,
  start: MapScreenPoint,
  end: MapScreenPoint,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }

  const t = Math.min(
    1,
    Math.max(
      0,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared,
    ),
  );
  const closestX = start.x + t * dx;
  const closestY = start.y + t * dy;

  return Math.hypot(point.x - closestX, point.y - closestY);
}

function pointInRing(point: MapScreenPoint, ring: readonly MapScreenPoint[]) {
  let inside = false;

  for (
    let index = 0, previous = ring.length - 1;
    index < ring.length;
    previous = index, index += 1
  ) {
    const current = ring[index];
    const before = ring[previous];

    if (current === undefined || before === undefined) {
      continue;
    }

    const crosses =
      current.y > point.y !== before.y > point.y &&
      point.x <
        ((before.x - current.x) * (point.y - current.y)) /
          (before.y - current.y) +
          current.x;

    if (crosses) {
      inside = !inside;
    }
  }

  return inside;
}

function lineHits(
  coordinates: readonly MapScreenPoint[],
  point: MapScreenPoint,
  tolerance: number,
): boolean {
  if (coordinates.length === 1) {
    const only = coordinates[0];

    return (
      only !== undefined &&
      Math.hypot(point.x - only.x, point.y - only.y) <= tolerance
    );
  }

  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1];
    const end = coordinates[index];

    if (
      start !== undefined &&
      end !== undefined &&
      distanceToSegment(point, start, end) <= tolerance
    ) {
      return true;
    }
  }

  return false;
}

function geometryHits(
  geometry: MapProjectedGeometry,
  point: MapScreenPoint,
  tolerance: number,
): boolean {
  switch (geometry.type) {
    case 'Point': {
      return (
        Math.hypot(
          point.x - geometry.coordinates.x,
          point.y - geometry.coordinates.y,
        ) <= tolerance
      );
    }
    case 'LineString':
      return lineHits(geometry.coordinates, point, tolerance);
    case 'Polygon':
      return geometry.coordinates.some((ring) => pointInRing(point, ring));
  }
}

/**
 * Devuelve la feature superior bajo un punto de pantalla.
 *
 * El orden es el de pintado: capa de índice mayor primero y, dentro de la capa,
 * la feature de índice mayor. Las capas ocultas se descartan; las bloqueadas se
 * pueden seleccionar (el bloqueo solo impide editarlas).
 */
export function hitTest(
  candidates: readonly MapHitTestCandidate[],
  point: MapScreenPoint,
  options: MapHitTestOptions = {},
): MapHitTestCandidate | null {
  const requested = options.tolerancePx ?? MAP_HIT_TOLERANCE_PX;
  const tolerance =
    Number.isFinite(requested) && requested >= 0
      ? requested
      : MAP_HIT_TOLERANCE_PX;
  const ordered = candidates
    .filter((candidate) => candidate.hidden !== true)
    .slice()
    .sort(
      (first, second) =>
        second.layerIndex - first.layerIndex ||
        second.featureIndex - first.featureIndex,
    );

  for (const candidate of ordered) {
    if (geometryHits(candidate.geometry, point, tolerance)) {
      return candidate;
    }
  }

  return null;
}
