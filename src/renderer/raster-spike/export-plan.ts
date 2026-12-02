/**
 * Plan de exportación del spike (puro, sin escritura ni temporales).
 *
 * Decide si una escala PNG cabe en el tope de píxeles, qué nombres de archivo
 * usar y si un SVG respeta el presupuesto de bytes. La UI y los motores llaman
 * a estas funciones antes de asignar memoria o generar un archivo.
 */
import {
  RASTER_EXPORT_SCALES,
  type RasterEngineKind,
  type RasterExportFailureReason,
  type RasterExportScale,
} from './contracts';

/** Tope de píxeles para una exportación PNG (40 MPx). */
export const DEFAULT_MAX_EXPORT_PIXELS = 40_000_000;

/** Presupuesto máximo del SVG exportado (16 MiB). */
export const MAX_SVG_BYTES = 16 * 1024 * 1024;

/** Motivo del plan de exportación PNG. */
export type PngExportPlanReason =
  'ok' | 'unsupported-scale' | 'invalid-size' | 'pixel-budget';

/** Petición de exportación PNG. */
export interface PngExportRequest {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly maxPixels?: number;
}

/** Resultado del plan de exportación PNG. */
export interface PngExportPlan {
  readonly allowed: boolean;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  readonly pixels: number;
  readonly maxPixels: number;
  readonly reason: PngExportPlanReason;
}

function isPositiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function isExportScale(value: number): value is RasterExportScale {
  return (RASTER_EXPORT_SCALES as readonly number[]).includes(value);
}

/** Calcula el plan de una escala PNG para un tamaño de documento. */
export function planPngExport(request: PngExportRequest): PngExportPlan {
  const maxPixels = request.maxPixels ?? DEFAULT_MAX_EXPORT_PIXELS;
  const safeMaxPixels =
    Number.isSafeInteger(maxPixels) && maxPixels > 0
      ? maxPixels
      : DEFAULT_MAX_EXPORT_PIXELS;

  if (!isExportScale(request.scale)) {
    return {
      allowed: false,
      scale: request.scale,
      width: 0,
      height: 0,
      pixels: 0,
      maxPixels: safeMaxPixels,
      reason: 'unsupported-scale',
    };
  }

  if (!isPositiveInteger(request.width) || !isPositiveInteger(request.height)) {
    return {
      allowed: false,
      scale: request.scale,
      width: 0,
      height: 0,
      pixels: 0,
      maxPixels: safeMaxPixels,
      reason: 'invalid-size',
    };
  }

  const width = request.width * request.scale;
  const height = request.height * request.scale;
  const pixels = width * height;

  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)) {
    return {
      allowed: false,
      scale: request.scale,
      width,
      height,
      pixels,
      maxPixels: safeMaxPixels,
      reason: 'invalid-size',
    };
  }

  return {
    allowed: pixels <= safeMaxPixels,
    scale: request.scale,
    width,
    height,
    pixels,
    maxPixels: safeMaxPixels,
    reason: pixels <= safeMaxPixels ? 'ok' : 'pixel-budget',
  };
}

/** Escalas disponibles para un documento y un tope de píxeles. */
export function availablePngScales(
  width: number,
  height: number,
  maxPixels: number = DEFAULT_MAX_EXPORT_PIXELS,
): readonly RasterExportScale[] {
  return RASTER_EXPORT_SCALES.filter(
    (scale) => planPngExport({ width, height, scale, maxPixels }).allowed,
  );
}

/** Resultado del presupuesto de bytes del SVG. */
export interface SvgBudgetCheck {
  readonly allowed: boolean;
  readonly bytes: number;
  readonly limit: number;
  readonly reason: 'ok' | Extract<RasterExportFailureReason, 'byte-budget'>;
}

/** Comprueba si el SVG cabe en el presupuesto del plan. */
export function checkSvgBudget(
  bytes: number,
  limit: number = MAX_SVG_BYTES,
): SvgBudgetCheck {
  const safeLimit =
    Number.isSafeInteger(limit) && limit > 0 ? limit : MAX_SVG_BYTES;
  const safeBytes = Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : 0;

  return {
    allowed: safeBytes <= safeLimit,
    bytes: safeBytes,
    limit: safeLimit,
    reason: safeBytes <= safeLimit ? 'ok' : 'byte-budget',
  };
}

/** Entrada para construir el nombre de un archivo exportado. */
export interface ExportFileNameInput {
  readonly format: 'png' | 'svg';
  readonly engine: RasterEngineKind;
  readonly width: number;
  readonly height: number;
  readonly scale?: number;
  readonly documentName?: string;
}

function sanitizeSegment(value: string, fallback: string): string {
  const sanitized = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

  return sanitized === '' ? fallback : sanitized;
}

/**
 * Nombre de archivo seguro para la exportación.
 *
 * Elimina rutas, acentos y separadores; nunca devuelve `..` ni una ruta
 * absoluta. El nombre es determinista para el mismo documento y motor.
 */
export function exportFileName(input: ExportFileNameInput): string {
  const name = sanitizeSegment(input.documentName ?? '', 'map');
  const dimensions = `${Math.max(0, Math.trunc(input.width))}x${Math.max(
    0,
    Math.trunc(input.height),
  )}`;
  const scale =
    input.format === 'png' &&
    input.scale !== undefined &&
    isExportScale(input.scale)
      ? `-${input.scale}x`
      : '';
  const extension = input.format === 'png' ? 'png' : 'svg';

  return `world-craft-raster-spike-${name}-${input.engine}-${dimensions}${scale}.${extension}`;
}
