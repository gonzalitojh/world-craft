/**
 * Medidas efímeras del editor raster v4 (#191).
 *
 * Módulo puro: trabaja en píxeles del documento y convierte a unidades del mapa
 * con `canvas.metersPerPixel`. Reutiliza los formateadores de la medida v3
 * (`maps/editor/measure`) para que la lectura, los decimales y las unidades
 * coincidan con el editor vectorial. Ninguna función lanza por datos del
 * usuario: una entrada inválida devuelve 0 y la medida no se guarda.
 */

import {
  formatMeasureAreaValue,
  formatMeasureDistanceValue,
  type MapMeasureNumberFormat,
  type MapMeasureUnits,
} from '../maps/editor/measure';

/** Punto en píxeles del documento. */
export interface RasterMeasurePoint {
  readonly x: number;
  readonly y: number;
}

/** Distancia acumulada en píxeles y en metros del mapa. */
export interface RasterDistanceMeasurement {
  readonly pixels: number;
  readonly meters: number;
}

/** Área y perímetro en píxeles y en unidades del mapa. */
export interface RasterAreaMeasurement {
  readonly squarePixels: number;
  readonly squareMeters: number;
  readonly perimeterPixels: number;
  readonly perimeterMeters: number;
}

function isFinitePoint(point: RasterMeasurePoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function validScale(metersPerPixel: number): boolean {
  return Number.isFinite(metersPerPixel) && metersPerPixel > 0;
}

/** Longitud acumulada de una polilínea en píxeles del documento. */
export function rasterPolylinePixels(
  points: readonly RasterMeasurePoint[],
): number {
  if (!Array.isArray(points) || points.length < 2) {
    return 0;
  }

  let total = 0;

  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];

    if (
      start === undefined ||
      end === undefined ||
      !isFinitePoint(start) ||
      !isFinitePoint(end)
    ) {
      return 0;
    }

    total += Math.hypot(end.x - start.x, end.y - start.y);
  }

  return total;
}

/** Área de un anillo cerrado por la fórmula del cordón (shoelace), en px². */
export function rasterRingAreaPixels(
  points: readonly RasterMeasurePoint[],
): number {
  if (!Array.isArray(points) || points.length < 3) {
    return 0;
  }

  let sum = 0;

  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];

    if (
      current === undefined ||
      next === undefined ||
      !isFinitePoint(current) ||
      !isFinitePoint(next)
    ) {
      return 0;
    }

    sum += current.x * next.y - next.x * current.y;
  }

  return Math.abs(sum) / 2;
}

/** Perímetro de un anillo cerrado, en píxeles del documento. */
export function rasterRingPerimeterPixels(
  points: readonly RasterMeasurePoint[],
): number {
  if (!Array.isArray(points) || points.length < 3) {
    return 0;
  }

  let total = 0;

  for (let index = 0; index < points.length; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];

    if (
      start === undefined ||
      end === undefined ||
      !isFinitePoint(start) ||
      !isFinitePoint(end)
    ) {
      return 0;
    }

    total += Math.hypot(end.x - start.x, end.y - start.y);
  }

  return total;
}

/**
 * Distancia de una medida: píxeles recorridos y su equivalencia en metros.
 *
 * Con una escala inválida los metros son 0; los píxeles siguen siendo útiles
 * para la lectura de pantalla.
 */
export function measureRasterDistance(
  points: readonly RasterMeasurePoint[],
  metersPerPixel: number,
): RasterDistanceMeasurement {
  const pixels = rasterPolylinePixels(points);

  return {
    pixels,
    meters: validScale(metersPerPixel) ? pixels * metersPerPixel : 0,
  };
}

/** Área y perímetro de una medida de área en píxeles y unidades del mapa. */
export function measureRasterArea(
  points: readonly RasterMeasurePoint[],
  metersPerPixel: number,
): RasterAreaMeasurement {
  const squarePixels = rasterRingAreaPixels(points);
  const perimeterPixels = rasterRingPerimeterPixels(points);
  const scale = validScale(metersPerPixel) ? metersPerPixel : 0;

  return {
    squarePixels,
    squareMeters: squarePixels * scale * scale,
    perimeterPixels,
    perimeterMeters: perimeterPixels * scale,
  };
}

/** Formatea una distancia con la unidad y los decimales de la medida v3. */
export function formatRasterDistance(
  measurement: RasterDistanceMeasurement,
  format: MapMeasureNumberFormat,
  units: MapMeasureUnits,
): string {
  return formatMeasureDistanceValue(measurement.meters, format, units);
}

/** Formatea un área con la unidad y los decimales de la medida v3. */
export function formatRasterArea(
  measurement: RasterAreaMeasurement,
  format: MapMeasureNumberFormat,
  units: MapMeasureUnits,
): string {
  return formatMeasureAreaValue(measurement.squareMeters, format, units);
}

/** Formatea el perímetro de una medida de área con la medida v3. */
export function formatRasterPerimeter(
  measurement: RasterAreaMeasurement,
  format: MapMeasureNumberFormat,
  units: MapMeasureUnits,
): string {
  return formatMeasureDistanceValue(measurement.perimeterMeters, format, units);
}
