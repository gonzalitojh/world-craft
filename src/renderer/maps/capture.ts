/**
 * Captura de la miniatura y del PNG exportado de un mapa (#153, #155).
 *
 * Solo se ejecuta cuando el usuario lo pide desde el visor o el editor. Se usa
 * un MapLibre temporal con `preserveDrawingBuffer: true`, sus propias fuentes y
 * capas visibles, y se destruye en `finally`. El mapa principal conserva
 * siempre `preserveDrawingBuffer: false`.
 *
 * Desde #155 el mapa temporal puede incluir el fondo raster georreferenciado
 * como fuente `canvas` bajo los vectores. Para el PNG exportado se compone el
 * mapa con el overlay SVG de etiquetas, escala y leyenda en un canvas 2D; el
 * overlay se rasteriza desde un Blob URL local (`img-src blob:` ya permitido),
 * sin tocar la CSP.
 */
import {
  Map as MapLibreMap,
  setWorkerUrl,
  type ErrorEvent as MapLibreErrorEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

import {
  MAP_CAPTURE_RASTER_LAYER_ID,
  MAP_CAPTURE_RASTER_SOURCE_ID,
  MAP_CAPTURE_CANVAS_CONTEXT,
  type MapCaptureBackground,
  type MapCapturePlan,
} from './capture-plan';
import { mapRasterCanvasSize, mapRasterCoordinates } from './raster';
import { buildMapStyle } from './style';

/** Contenedor del mapa temporal; nunca usa `display: none`. */
const OFFSCREEN_POSITION = {
  position: 'fixed',
  left: '-20000px',
  top: '0',
  pointerEvents: 'none',
  visibility: 'hidden',
} as const;

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

/** Evita que una captura quede pendiente si el mapa temporal no responde. */
function withTimeout<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new Error('La captura de la miniatura agotó el tiempo de espera.'),
      );
    }, milliseconds);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function waitForLoad(map: MapLibreMap): Promise<void> {
  return new Promise((resolve, reject) => {
    const handleLoad = (): void => {
      map.off('error', handleError);
      resolve();
    };
    const handleError = (event: MapLibreErrorEvent): void => {
      map.off('load', handleLoad);
      reject(event.error ?? new Error('El mapa temporal no pudo cargarse.'));
    };

    map.once('load', handleLoad);
    map.once('error', handleError);
  });
}

function waitForIdle(map: MapLibreMap): Promise<void> {
  return new Promise((resolve) => {
    if (map.loaded()) {
      resolve();
      return;
    }

    map.once('idle', () => {
      resolve();
    });
  });
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(new Error('El lienzo no produjo una imagen.'));
        return;
      }

      void blob.arrayBuffer().then((buffer) => {
        resolve(new Uint8Array(buffer));
      }, reject);
    }, 'image/png');
  });
}

/**
 * Carga una imagen local (data URL o Blob URL) en un canvas fuera del DOM.
 *
 * El canvas se acota a `MAP_RASTER_MAX_DIMENSION` por lado manteniendo la
 * proporción. Se usa tanto en el editor como en la captura temporal; la URL
 * siempre es local y la CSP ya permite `img-src data: blob:`.
 */
export function loadRasterCanvas(url: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => {
      reject(new Error('El raster del mapa agotó el tiempo de espera.'));
    }, 15_000);
    const finish = (): void => {
      clearTimeout(timer);
    };

    image.onload = (): void => {
      finish();

      try {
        const size = mapRasterCanvasSize(
          image.naturalWidth || image.width,
          image.naturalHeight || image.height,
        );
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');

        if (context === null) {
          reject(new Error('El raster no pudo dibujarse.'));
          return;
        }

        canvas.width = size.width;
        canvas.height = size.height;
        context.drawImage(image, 0, 0, size.width, size.height);
        resolve(canvas);
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = (): void => {
      finish();
      reject(new Error('El raster del mapa no se pudo cargar.'));
    };
    image.src = url;
  });
}

function loadSvgOverlay(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const image = new Image();
    const timer = setTimeout(() => {
      URL.revokeObjectURL(url);
      reject(new Error('El overlay del mapa agotó el tiempo de espera.'));
    }, 15_000);
    const release = (): void => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    };

    image.onload = (): void => {
      release();
      resolve(image);
    };
    image.onerror = (): void => {
      release();
      reject(new Error('El overlay del mapa no se pudo rasterizar.'));
    };
    image.src = url;
  });
}

interface CaptureRaster {
  readonly canvas: HTMLCanvasElement;
  readonly source: Record<string, unknown>;
  readonly layer: Record<string, unknown>;
}

async function prepareCaptureRaster(
  background: MapCaptureBackground | null,
): Promise<CaptureRaster | null> {
  if (background === null) {
    return null;
  }

  const canvas = await loadRasterCanvas(background.dataUrl);

  return {
    canvas,
    source: {
      type: 'canvas',
      canvas,
      coordinates: mapRasterCoordinates(background.bounds),
      animate: false,
    },
    layer: {
      id: MAP_CAPTURE_RASTER_LAYER_ID,
      type: 'raster',
      source: MAP_CAPTURE_RASTER_SOURCE_ID,
      paint: {
        'raster-opacity': background.opacity,
        'raster-fade-duration': 0,
      },
    },
  };
}

function buildCaptureStyle(
  plan: MapCapturePlan,
  raster: CaptureRaster | null,
): StyleSpecification {
  const base = buildMapStyle(
    plan.document,
    plan.style,
    plan.palette,
  ) as unknown as {
    readonly version: 8;
    readonly sources: Readonly<Record<string, unknown>>;
    readonly layers: readonly unknown[];
  };

  if (raster === null) {
    return base as unknown as StyleSpecification;
  }

  const [first, ...rest] = base.layers;

  return {
    version: 8,
    sources: {
      ...base.sources,
      [MAP_CAPTURE_RASTER_SOURCE_ID]: raster.source,
    },
    layers:
      first === undefined ? [raster.layer] : [first, raster.layer, ...rest],
  } as unknown as StyleSpecification;
}

/**
 * Crea un mapa temporal fuera de pantalla y ejecuta `run` con él.
 *
 * El contenedor existe fuera de pantalla pero con layout real. El mapa y el
 * canvas del raster se eliminan siempre al terminar, incluso si la captura
 * falla, para no dejar contextos WebGL vivos.
 */
async function withTemporaryMap<T>(
  plan: MapCapturePlan,
  run: (map: MapLibreMap) => Promise<T>,
): Promise<T> {
  const container = document.createElement('div');

  Object.assign(container.style, OFFSCREEN_POSITION);
  container.style.width = `${plan.width}px`;
  container.style.height = `${plan.height}px`;
  container.setAttribute('aria-hidden', 'true');
  document.body.append(container);

  let map: MapLibreMap | null = null;

  try {
    setWorkerUrl(workerUrl);

    const raster = await prepareCaptureRaster(plan.background);
    const style = buildCaptureStyle(plan, raster);

    map = new MapLibreMap({
      container,
      style,
      center: [plan.camera.center[0], plan.camera.center[1]],
      zoom: plan.camera.zoom,
      bearing: 0,
      pitch: 0,
      interactive: false,
      attributionControl: false,
      renderWorldCopies: false,
      fadeDuration: 0,
      pixelRatio: 1,
      canvasContextAttributes: MAP_CAPTURE_CANVAS_CONTEXT,
    });

    await withTimeout(waitForLoad(map), 15_000);
    await withTimeout(waitForIdle(map), 10_000);
    await nextFrame();

    return await run(map);
  } finally {
    try {
      map?.remove();
    } catch {
      // El contexto pudo perderse durante la captura.
    }

    container.remove();
  }
}

/**
 * Renderiza el plan en un mapa temporal y devuelve los bytes PNG.
 *
 * El contenedor existe fuera de pantalla pero con layout real. El mapa se
 * elimina siempre al terminar, incluso si la captura falla, para no dejar
 * contextos WebGL vivos.
 */
export async function captureMapThumbnail(
  plan: MapCapturePlan,
): Promise<Uint8Array> {
  return withTemporaryMap(plan, (map) => canvasToPng(map.getCanvas()));
}

/**
 * Compone el PNG exportado: mapa temporal (geometría + raster) y overlay SVG.
 *
 * El overlay contiene solo etiquetas, escala y leyenda; el raster y las capas
 * vectoriales ya están en el canvas del mapa. Se dibuja todo en un canvas 2D y
 * se devuelve un PNG, sin archivos intermedios en `userData`.
 */
export async function captureMapComposite(
  plan: MapCapturePlan,
  overlaySvg: string | null,
): Promise<Uint8Array> {
  return withTemporaryMap(plan, async (map) => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');

    if (context === null) {
      throw new Error('El PNG del mapa no pudo componerse.');
    }

    canvas.width = plan.width;
    canvas.height = plan.height;
    context.drawImage(map.getCanvas(), 0, 0, plan.width, plan.height);

    if (overlaySvg !== null && overlaySvg.length > 0) {
      const overlay = await loadSvgOverlay(overlaySvg);

      context.drawImage(overlay, 0, 0, plan.width, plan.height);
    }

    return canvasToPng(canvas);
  });
}
