/**
 * Exportación PNG del documento raster v4 (#220).
 *
 * Compone la imagen fuera de pantalla con el mismo renderer de operaciones y
 * el fondo del documento, a escala 1:1 del canvas (2048×1152) y con una cámara
 * centrada en el papel: la exportación no depende del zoom ni del paneo
 * actuales. El renderer pinta primero las capas visibles sobre un canvas
 * transparente y el fondo se compone después por debajo para que el PNG quede
 * opaco sin tapar las operaciones.
 *
 * El módulo no conoce React ni IPC: devuelve los bytes ya codificados o un
 * estado controlado para que la página decida qué anunciar. Nunca lanza por
 * datos del documento ni por la falta de contexto gráfico.
 */
import type { MapDocumentV4 } from '../../shared/maps/document-v4';
import { MAP_EXPORT_MAX_BYTES } from '../../shared/contracts/maps';
import { suggestMapExportName } from '../maps/editor/export-plan';
import {
  createRasterOperationsRenderer,
  type RasterOperationsRenderer,
} from './operations-renderer';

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

/** Dependencias inyectables para pruebas y composición. */
export interface RasterPngExportDeps {
  /** Fábrica de canvas offscreen; por defecto usa el documento del renderer. */
  readonly createCanvas?: () => HTMLCanvasElement;
  /** Fábrica del renderer de operaciones; por defecto usa el Canvas2D real. */
  readonly createRenderer?: (
    canvas: HTMLCanvasElement,
  ) => RasterOperationsRenderer | null;
}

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
 * Compone y codifica el PNG del documento raster.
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

  canvas.width = width;
  canvas.height = height;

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
      camera: { centerX: width / 2, centerY: height / 2, scale: 1 },
      viewport: { width, height },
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
  context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = 'source-over';

  const blob = await canvasToPngBlob(canvas);

  if (blob === null) {
    return { status: 'unavailable' };
  }

  let content: Uint8Array;

  try {
    content = new Uint8Array(await blob.arrayBuffer());
  } catch {
    return { status: 'unavailable' };
  }

  if (content.byteLength > MAP_EXPORT_MAX_BYTES.png) {
    return { status: 'too-large' };
  }

  return {
    status: 'ready',
    content,
    suggestedName: suggestMapExportName(mapName),
  };
}
