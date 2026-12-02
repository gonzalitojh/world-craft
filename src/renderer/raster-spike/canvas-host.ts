/**
 * Adaptadores DOM compartidos por los dos motores.
 *
 * El renderer crea canvas con una factoría inyectable para que el motor no
 * dependa de `document` al importarse. Todo el canvas vive fuera del DOM salvo
 * el lienzo destino que entrega la UI.
 */
import type { RasterAtlasSheet } from './atlas';
import type { RegionSnapshot } from './undo-plan';

/** Factoría de canvas; en producción usa `document.createElement`. */
export interface RasterCanvasFactory {
  create(width: number, height: number): HTMLCanvasElement;
}

/** Factoría real del renderer. */
export const browserCanvasFactory: RasterCanvasFactory = {
  create(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
};

/** Canvas con su contexto 2D ya validado. */
export interface RasterCanvasSurface {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
}

/** Crea un canvas offscreen con contexto 2D; `null` si el contexto falla. */
export function createCanvasSurface(
  factory: RasterCanvasFactory,
  width: number,
  height: number,
  willReadFrequently = false,
): RasterCanvasSurface | null {
  if (!(width > 0) || !(height > 0)) {
    return null;
  }

  const canvas = factory.create(width, height);
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently });

  return context === null ? null : { canvas, context };
}

/** Convierte la tira RGBA del atlas en un canvas 2D. */
export function atlasCanvasFromSheet(
  sheet: RasterAtlasSheet,
  factory: RasterCanvasFactory,
): HTMLCanvasElement {
  const surface = createCanvasSurface(factory, sheet.width, sheet.height);

  if (surface === null) {
    throw new Error('No se pudo crear el canvas del atlas.');
  }

  const image = surface.context.createImageData(sheet.width, sheet.height);
  image.data.set(sheet.rgba);
  surface.context.putImageData(image, 0, 0);
  return surface.canvas;
}

/** Copia los píxeles de un `ImageData` para que el canvas pueda cambiar. */
export function regionSnapshotFromImageData(
  image: ImageData,
  rect: RegionSnapshot['rect'],
): RegionSnapshot {
  return {
    rect,
    pixels: new Uint8ClampedArray(image.data),
  };
}

/** Crea un `ImageData` a partir de un snapshot de región. */
export function imageDataFromSnapshot(
  context: CanvasRenderingContext2D,
  snapshot: RegionSnapshot,
): ImageData {
  const image = context.createImageData(
    snapshot.rect.width,
    snapshot.rect.height,
  );
  image.data.set(snapshot.pixels);
  return image;
}

/** PNG en bytes a partir de un canvas; sin blobs temporales en disco. */
export async function canvasToPngBytes(
  canvas: HTMLCanvasElement,
): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        resolve(null);
        return;
      }

      blob
        .arrayBuffer()
        .then((buffer) => resolve(new Uint8Array(buffer)))
        .catch(() => resolve(null));
    }, 'image/png');
  });
}

/** Calidad del raster WebP embebido en el SVG. */
export const SVG_RASTER_WEBP_QUALITY = 0.9;

/**
 * Data URL para el raster del SVG.
 *
 * Prefiere WebP de calidad 0,90; si el navegador no lo codifica devuelve PNG.
 * El PNG exportado por el motor sigue siendo PNG y no pasa por aquí.
 */
export function canvasToSvgDataUrl(canvas: HTMLCanvasElement): string {
  const webp = canvas.toDataURL('image/webp', SVG_RASTER_WEBP_QUALITY);

  if (webp.startsWith('data:image/webp;')) {
    return webp;
  }

  return canvas.toDataURL('image/png');
}

/** Data URL WebP (o PNG de fallback) a partir de píxeles RGBA orientados. */
export function rgbaToSvgDataUrl(
  factory: RasterCanvasFactory,
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): string | null {
  const surface = createCanvasSurface(factory, width, height);

  if (surface === null) {
    return null;
  }

  const image = surface.context.createImageData(width, height);
  image.data.set(pixels);
  surface.context.putImageData(image, 0, 0);
  return canvasToSvgDataUrl(surface.canvas);
}

/** Libera el backing store de un canvas offscreen. */
export function disposeCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}
