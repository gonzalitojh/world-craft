/**
 * Captura de la miniatura de un mapa (#153).
 *
 * Solo se ejecuta cuando el usuario lo pide desde el menú del visor. Se usa un
 * MapLibre temporal de 960×540 px con `preserveDrawingBuffer: true`, sus propias
 * fuentes y capas visibles, y se destruye en `finally`. El mapa principal del
 * visor conserva siempre `preserveDrawingBuffer: false`.
 */
import {
  Map as MapLibreMap,
  setWorkerUrl,
  type ErrorEvent as MapLibreErrorEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

import type { MapCapturePlan } from './capture-plan';
import { MAP_CAPTURE_CANVAS_CONTEXT } from './capture-plan';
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

function canvasToPng(map: MapLibreMap): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    map.getCanvas().toBlob((blob) => {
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
 * Renderiza el plan en un mapa temporal y devuelve los bytes PNG.
 *
 * El contenedor existe fuera de pantalla pero con layout real. El mapa se
 * elimina siempre al terminar, incluso si la captura falla, para no dejar
 * contextos WebGL vivos.
 */
export async function captureMapThumbnail(
  plan: MapCapturePlan,
): Promise<Uint8Array> {
  const container = document.createElement('div');

  Object.assign(container.style, OFFSCREEN_POSITION);
  container.style.width = `${plan.width}px`;
  container.style.height = `${plan.height}px`;
  container.setAttribute('aria-hidden', 'true');
  document.body.append(container);

  let map: MapLibreMap | null = null;

  try {
    setWorkerUrl(workerUrl);

    map = new MapLibreMap({
      container,
      style: buildMapStyle(
        plan.document,
        plan.style,
        plan.palette,
      ) as unknown as StyleSpecification,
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

    return await canvasToPng(map);
  } finally {
    try {
      map?.remove();
    } catch {
      // El contexto pudo perderse durante la captura.
    }

    container.remove();
  }
}
