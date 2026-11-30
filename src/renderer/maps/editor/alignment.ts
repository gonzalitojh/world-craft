/**
 * Guías de alineación y ajuste de ángulo del editor de mapas (#155).
 *
 * Devuelve como máximo una guía horizontal y otra vertical, recortadas a 200 px
 * desde el punto móvil, y ajusta un segmento a 0/90/180/270° dentro de una
 * tolerancia. Módulo puro: sin DOM ni MapLibre.
 */
import type { MapScreenPoint } from './geometry';

/** Tolerancia de alineación en píxeles. */
export const MAP_ALIGNMENT_TOLERANCE_PX = 6;

/** Longitud máxima de una guía desde el punto móvil, en píxeles. */
export const MAP_ALIGNMENT_MAX_LENGTH_PX = 200;

/** Tolerancia angular del ajuste a 90°, en grados. */
export const MAP_ANGLE_SNAP_TOLERANCE_DEGREES = 5;

/** Guía de alineación entre el punto móvil y un objetivo. */
export interface MapAlignmentGuide {
  readonly orientation: 'horizontal' | 'vertical';
  readonly from: MapScreenPoint;
  readonly to: MapScreenPoint;
}

function isFinitePoint(point: MapScreenPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function clampSpan(from: number, to: number, maxLength: number): number {
  const delta = to - from;

  if (delta === 0) {
    return from;
  }

  return from + Math.sign(delta) * Math.min(Math.abs(delta), maxLength);
}

function readTolerance(value: number): number {
  return Number.isFinite(value) && value >= 0
    ? value
    : MAP_ALIGNMENT_TOLERANCE_PX;
}

function readMaxLength(value: number): number {
  return Number.isFinite(value) && value > 0
    ? value
    : MAP_ALIGNMENT_MAX_LENGTH_PX;
}

/**
 * Construye las guías de alineación de un punto móvil contra sus objetivos.
 *
 * Por orientación se queda con el objetivo más cercano. Una guía de longitud
 * cero no se devuelve: no hay nada que señalar.
 */
export function buildAlignmentGuides(
  pointPx: MapScreenPoint,
  targetsPx: readonly MapScreenPoint[],
  tolerancePx: number = MAP_ALIGNMENT_TOLERANCE_PX,
  maxLengthPx: number = MAP_ALIGNMENT_MAX_LENGTH_PX,
): readonly MapAlignmentGuide[] {
  if (!isFinitePoint(pointPx) || !Array.isArray(targetsPx)) {
    return [];
  }

  const tolerance = readTolerance(tolerancePx);
  const maxLength = readMaxLength(maxLengthPx);
  let vertical: MapScreenPoint | null = null;
  let verticalDelta = Number.POSITIVE_INFINITY;
  let horizontal: MapScreenPoint | null = null;
  let horizontalDelta = Number.POSITIVE_INFINITY;

  for (const target of targetsPx) {
    if (!isFinitePoint(target)) {
      continue;
    }

    const deltaX = Math.abs(target.x - pointPx.x);

    if (deltaX <= tolerance && deltaX < verticalDelta) {
      vertical = target;
      verticalDelta = deltaX;
    }

    const deltaY = Math.abs(target.y - pointPx.y);

    if (deltaY <= tolerance && deltaY < horizontalDelta) {
      horizontal = target;
      horizontalDelta = deltaY;
    }
  }

  const guides: MapAlignmentGuide[] = [];

  if (vertical !== null) {
    const endY = clampSpan(pointPx.y, vertical.y, maxLength);

    if (endY !== pointPx.y) {
      guides.push({
        orientation: 'vertical',
        from: { x: vertical.x, y: pointPx.y },
        to: { x: vertical.x, y: endY },
      });
    }
  }

  if (horizontal !== null) {
    const endX = clampSpan(pointPx.x, horizontal.x, maxLength);

    if (endX !== pointPx.x) {
      guides.push({
        orientation: 'horizontal',
        from: { x: pointPx.x, y: horizontal.y },
        to: { x: endX, y: horizontal.y },
      });
    }
  }

  return guides;
}

/**
 * Ajusta el extremo de un segmento a 0/90/180/270° si está dentro de la
 * tolerancia, conservando su longitud. Fuera de tolerancia devuelve el extremo
 * tal cual.
 */
export function snapAngleTo90(
  startPx: MapScreenPoint,
  endPx: MapScreenPoint,
  toleranceDegrees: number = MAP_ANGLE_SNAP_TOLERANCE_DEGREES,
): MapScreenPoint {
  if (!isFinitePoint(startPx) || !isFinitePoint(endPx)) {
    return endPx;
  }

  const dx = endPx.x - startPx.x;
  const dy = endPx.y - startPx.y;
  const length = Math.hypot(dx, dy);

  if (length === 0) {
    return endPx;
  }

  const tolerance =
    Number.isFinite(toleranceDegrees) && toleranceDegrees >= 0
      ? toleranceDegrees
      : MAP_ANGLE_SNAP_TOLERANCE_DEGREES;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const snapped = Math.round(angle / 90) * 90;

  if (Math.abs(angle - snapped) > tolerance) {
    return endPx;
  }

  const radians = (snapped * Math.PI) / 180;

  return {
    x: startPx.x + Math.cos(radians) * length,
    y: startPx.y + Math.sin(radians) * length,
  };
}
