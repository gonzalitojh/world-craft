/**
 * Modelo compartido de tamaños de papel de la escritura.
 *
 * Módulo puro: declara la lista admitida, sus dimensiones en milímetros y
 * funciones deterministas para consultarlas. No conoce Electron, el DOM ni
 * Node, no incluye textos de interfaz ni lógica de layout: la hoja y la
 * exportación PDF consumen estos mismos datos para coincidir en formato.
 *
 * Ningún tamaño desconocido lanza: se normaliza explícitamente a A4.
 */

/** Tamaños de papel admitidos. */
export type WritingPaperSize = 'a4' | 'a5' | 'letter';

/** Orientación de la hoja. */
export type WritingPaperOrientation = 'portrait' | 'landscape';

/** Dimensiones de papel en milímetros, siempre en orientación vertical. */
export interface WritingPaperDimensions {
  readonly widthMm: number;
  readonly heightMm: number;
}

/** Tamaños admitidos, en el orden en que se ofrecen. */
export const WRITING_PAPER_SIZES: readonly WritingPaperSize[] = Object.freeze([
  'a4',
  'a5',
  'letter',
] as const);

/** Orientaciones admitidas. */
export const WRITING_PAPER_ORIENTATIONS: readonly WritingPaperOrientation[] =
  Object.freeze(['portrait', 'landscape'] as const);

/** Tamaño que se aplica cuando llega un valor desconocido. */
export const WRITING_PAPER_SIZE_DEFAULT: WritingPaperSize = 'a4';

/** Orientación por defecto de la hoja. */
export const WRITING_PAPER_ORIENTATION_DEFAULT: WritingPaperOrientation =
  'portrait';

/**
 * Dimensiones verticales de cada tamaño, en milímetros.
 *
 * A4 mide 210×297, A5 148×210 y Carta (Letter) 215,9×279,4. La orientación
 * horizontal se obtiene intercambiando ancho y alto.
 */
export const WRITING_PAPER_DIMENSIONS: Readonly<
  Record<WritingPaperSize, WritingPaperDimensions>
> = Object.freeze({
  a4: Object.freeze({ widthMm: 210, heightMm: 297 }),
  a5: Object.freeze({ widthMm: 148, heightMm: 210 }),
  letter: Object.freeze({ widthMm: 215.9, heightMm: 279.4 }),
});

/** Indica si un valor es un tamaño de papel admitido. */
export function isWritingPaperSize(value: unknown): value is WritingPaperSize {
  return (
    typeof value === 'string' &&
    (WRITING_PAPER_SIZES as readonly string[]).includes(value)
  );
}

/** Indica si un valor es una orientación admitida. */
export function isWritingPaperOrientation(
  value: unknown,
): value is WritingPaperOrientation {
  return (
    typeof value === 'string' &&
    (WRITING_PAPER_ORIENTATIONS as readonly string[]).includes(value)
  );
}

/**
 * Normaliza un valor desconocido a un tamaño admitido.
 *
 * Cualquier valor que no sea A4, A5 o Letter cae explícitamente en A4 y nunca
 * lanza. Úsalo en los límites donde el tamaño llega sin tipar.
 */
export function normalizeWritingPaperSize(value: unknown): WritingPaperSize {
  return isWritingPaperSize(value) ? value : WRITING_PAPER_SIZE_DEFAULT;
}

/**
 * Dimensiones de un tamaño en milímetros.
 *
 * La orientación por defecto es vertical; `landscape` intercambia ancho y
 * alto. Es determinista: la misma entrada devuelve siempre los mismos valores.
 * Un tamaño no reconocido en tiempo de ejecución cae explícitamente en A4 en
 * lugar de lanzar.
 */
export function writingPaperDimensions(
  size: WritingPaperSize,
  orientation: WritingPaperOrientation = WRITING_PAPER_ORIENTATION_DEFAULT,
): WritingPaperDimensions {
  const dimensions = WRITING_PAPER_DIMENSIONS[normalizeWritingPaperSize(size)];

  return orientation === 'landscape'
    ? landscapeDimensions(dimensions)
    : dimensions;
}

/** Ancho de la hoja en milímetros para el tamaño y la orientación dados. */
export function writingPaperWidthMm(
  size: WritingPaperSize,
  orientation?: WritingPaperOrientation,
): number {
  return writingPaperDimensions(size, orientation).widthMm;
}

/** Alto de la hoja en milímetros para el tamaño y la orientación dados. */
export function writingPaperHeightMm(
  size: WritingPaperSize,
  orientation?: WritingPaperOrientation,
): number {
  return writingPaperDimensions(size, orientation).heightMm;
}

/**
 * Valor CSS de tamaño de página para `@page { size: ... }`.
 *
 * Devuelve ancho y alto en milímetros separados por un espacio, por ejemplo
 * `210mm 297mm` para A4 vertical.
 */
export function writingPaperPageSizeCss(
  size: WritingPaperSize,
  orientation?: WritingPaperOrientation,
): string {
  const { widthMm, heightMm } = writingPaperDimensions(size, orientation);

  return `${widthMm}mm ${heightMm}mm`;
}

function landscapeDimensions(
  dimensions: WritingPaperDimensions,
): WritingPaperDimensions {
  return { widthMm: dimensions.heightMm, heightMm: dimensions.widthMm };
}
