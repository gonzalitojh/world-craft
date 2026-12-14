/**
 * Composición PNG del documento raster v4 (#220, #221).
 *
 * Compone la imagen fuera de pantalla con el mismo renderer de operaciones y
 * el fondo del documento. La exportación usa el tamaño del papel (1:1) y la
 * miniatura un lienzo de 960×540 en el que se escala el documento completo
 * para que quepa. En ambos casos la cámara se centra en el papel: no dependen
 * del zoom ni del paneo actuales. El renderer pinta primero las capas visibles
 * sobre un canvas transparente y el fondo se compone después por debajo para
 * que el PNG quede opaco sin tapar las operaciones.
 *
 * El módulo no conoce React ni IPC: devuelve los bytes ya codificados o un
 * estado controlado para que la página decida qué anunciar. Nunca lanza por
 * datos del documento ni por la falta de contexto gráfico.
 */
import type { MapDocumentV4 } from '../../shared/maps/document-v4';
import {
  MAP_EXPORT_MAX_BYTES,
  MAP_THUMBNAIL_MAX_BYTES,
} from '../../shared/contracts/maps';
import { suggestMapExportName } from './export-name';
import {
  createRasterOperationsRenderer,
  type RasterOperationsRenderer,
} from './operations-renderer';

/** Ancho del lienzo de la miniatura PNG (960 px). */
const MAP_THUMBNAIL_WIDTH = 960;
/** Alto del lienzo de la miniatura PNG (540 px). */
const MAP_THUMBNAIL_HEIGHT = 540;

/** Resultado de componer la exportación PNG de un documento raster. */
export type RasterPngExportResult =
  | {
      readonly status: 'ready';
      /** Bytes del PNG ya codificado, listos para el canal `maps:export`. */
      readonly content: Uint8Array;
      /** Nombre sin extensión que el proceso principal saneará. */
      readonly suggestedName: string;
    }
  | { readonly status: 'too-large' }
  | { readonly status: 'unavailable' };

/** Resultado de componer la miniatura PNG de un documento raster. */
export type RasterMapThumbnailResult =
  | { readonly status: 'ready'; readonly content: Uint8Array }
  | { readonly status: 'too-large' }
  | { readonly status: 'unavailable' };

/** Dependencias inyectables para pruebas y composición. */
export interface RasterPngExportDeps {
  /** Fábrica de canvas offscreen; por defecto usa el documento del renderer. */
  readonly createCanvas?: () => HTMLCanvasElement;
  /** Fábrica del renderer de operaciones; por defecto usa el Canvas2D real. */
  readonly createRenderer?: (
    canvas: HTMLCanvasElement,
  ) => RasterOperationsRenderer | null;
}

/** PNG compuesto, antes de aplicar el límite de bytes de cada consumidor. */
type RasterPngComposition =
  | { readonly status: 'ready'; readonly content: Uint8Array }
  | { readonly status: 'unavailable' };

/** Crea un canvas mediante el documento global, si está disponible. */
function createDefaultCanvas(): HTMLCanvasElement {
  return globalThis.document.createElement('canvas');
}

/**
 * Serializa un canvas a PNG.
 *
 * Devuelve `null` si el entorno no puede codificar la imagen (sin `toBlob`,
 * error síncrono o blob vacío). Es la señal que la exportación traduce a
 * «no disponible» sin propagar una excepción.
 */
function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }

    try {
      canvas.toBlob((blob) => {
        resolve(blob !== null && blob.size > 0 ? blob : null);
      }, 'image/png');
    } catch {
      resolve(null);
    }
  });
}

/**
 * Compone y codifica el PNG del documento en un lienzo de tamaño destino.
 *
 * La cámara se centra en el papel y escala lo justo para que el documento
 * completo quepa en el lienzo; con destino igual al papel la escala es `1`.
 * Devuelve `unavailable` ante cualquier fallo de canvas, renderer o
 * serialización: nunca lanza.
 */
async function composeRasterPng(
  mapDocument: MapDocumentV4,
  targetWidth: number,
  targetHeight: number,
  deps?: RasterPngExportDeps,
): Promise<RasterPngComposition> {
  const width = mapDocument.canvas.width;
  const height = mapDocument.canvas.height;

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return { status: 'unavailable' };
  }

  let canvas: HTMLCanvasElement;

  try {
    canvas = (deps?.createCanvas ?? createDefaultCanvas)();
  } catch {
    return { status: 'unavailable' };
  }

  canvas.width = targetWidth;
  canvas.height = targetHeight;

  let context: CanvasRenderingContext2D | null;

  try {
    context = canvas.getContext('2d');
  } catch {
    context = null;
  }

  if (context === null) {
    return { status: 'unavailable' };
  }

  const createRenderer = deps?.createRenderer ?? createRasterOperationsRenderer;
  let renderer: RasterOperationsRenderer | null;

  try {
    renderer = createRenderer(canvas);
  } catch {
    return { status: 'unavailable' };
  }

  if (renderer === null) {
    return { status: 'unavailable' };
  }

  try {
    renderer.draw({
      camera: {
        centerX: width / 2,
        centerY: height / 2,
        scale: Math.min(targetWidth / width, targetHeight / height),
      },
      viewport: { width: targetWidth, height: targetHeight },
      document: mapDocument,
    });
  } catch {
    return { status: 'unavailable' };
  } finally {
    renderer.dispose();
  }

  // El renderer limpia el canvas al empezar, así que el fondo se compone
  // después y por debajo de las operaciones ya pintadas.
  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = mapDocument.canvas.background;
  context.fillRect(0, 0, targetWidth, targetHeight);
  context.globalCompositeOperation = 'source-over';

  const blob = await canvasToPngBlob(canvas);

  if (blob === null) {
    return { status: 'unavailable' };
  }

  try {
    return {
      status: 'ready',
      content: new Uint8Array(await blob.arrayBuffer()),
    };
  } catch {
    return { status: 'unavailable' };
  }
}

/**
 * Compone y codifica el PNG del documento raster a tamaño 1:1.
 *
 * La cámara usa el centro del papel y escala `1`, de modo que cada píxel del
 * documento ocupa un píxel de la imagen final. La composición respeta el orden
 * de capas, su visibilidad y opacidad; las capas bloqueadas se exportan igual
 * que se dibujan. Si el PNG supera el máximo del canal se devuelve `too-large`
 * sin tocar ningún dato.
 */
export async function exportRasterMapPng(
  mapDocument: MapDocumentV4,
  mapName: string,
  deps?: RasterPngExportDeps,
): Promise<RasterPngExportResult> {
  const composed = await composeRasterPng(
    mapDocument,
    mapDocument.canvas.width,
    mapDocument.canvas.height,
    deps,
  );

  if (composed.status !== 'ready') {
    return { status: 'unavailable' };
  }

  if (composed.content.byteLength > MAP_EXPORT_MAX_BYTES.png) {
    return { status: 'too-large' };
  }

  return {
    status: 'ready',
    content: composed.content,
    suggestedName: suggestMapExportName(mapName),
  };
}

/**
 * Compone la miniatura PNG del documento completo (960×540).
 *
 * Escala el papel para que quepa entero en el lienzo de la miniatura, que ya
 * respeta la dimensión máxima de 1024 px del canal. Aplica el máximo de bytes
 * de las miniaturas: si el PNG resultante no cabe, se devuelve `too-large`.
 */
export async function exportRasterMapThumbnail(
  mapDocument: MapDocumentV4,
  deps?: RasterPngExportDeps,
): Promise<RasterMapThumbnailResult> {
  const composed = await composeRasterPng(
    mapDocument,
    MAP_THUMBNAIL_WIDTH,
    MAP_THUMBNAIL_HEIGHT,
    deps,
  );

  if (composed.status !== 'ready') {
    return { status: 'unavailable' };
  }

  if (composed.content.byteLength > MAP_THUMBNAIL_MAX_BYTES) {
    return { status: 'too-large' };
  }

  return { status: 'ready', content: composed.content };
}
