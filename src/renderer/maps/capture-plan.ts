/**
 * Plan de captura de la miniatura de un mapa (#153).
 *
 * Módulo puro: describe el mapa temporal de 960×540 px con las capas visibles,
 * la cámara actual y el tema activo. La captura real (`capture.ts`) crea un
 * MapLibre desechable con `preserveDrawingBuffer: true`; el mapa principal del
 * visor lo mantiene siempre en `false`.
 */
import { MAP_THUMBNAIL_MAX_DIMENSION } from '../../shared/contracts/maps';
import type {
  MapDocument,
  MapFeature,
  MapLayer,
} from '../../shared/maps/document';
import type { MapStyle } from '../../shared/maps/style';
import { computeVisibleFeatureBounds } from './camera';
import type { MapPalette } from './palette';

/** Tamaño fijo de la miniatura (16:9). */
export const MAP_THUMBNAIL_WIDTH = 960;
export const MAP_THUMBNAIL_HEIGHT = 540;

/**
 * Contexto WebGL del mapa principal del visor: nunca conserva el búfer de
 * dibujo. La captura usa un mapa temporal aparte.
 */
export const MAP_VIEWER_CANVAS_CONTEXT = Object.freeze({
  preserveDrawingBuffer: false,
});

/** Contexto WebGL del mapa temporal de captura. */
export const MAP_CAPTURE_CANVAS_CONTEXT = Object.freeze({
  preserveDrawingBuffer: true,
});

/** Cámara de la captura; sin rotación ni inclinación. */
export interface MapCaptureCamera {
  readonly center: readonly [number, number];
  readonly zoom: number;
  readonly bearing: 0;
  readonly pitch: 0;
}

/** Entrada del plan de captura. */
export interface MapCapturePlanInput {
  readonly document: MapDocument;
  readonly style: MapStyle;
  readonly palette: MapPalette;
  readonly camera: MapCaptureCamera;
  readonly visibleLayerIds: readonly string[];
  /**
   * Tamaño opcional de la captura. La miniatura usa 960×540; la exportación PNG
   * pide un tamaño mayor calculado por `export-plan`.
   */
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

/** Límite técnico del mapa temporal de captura (no del contrato de miniatura). */
export const MAP_CAPTURE_MAX_DIMENSION = 8_192;

function captureDimension(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }

  return Math.min(MAP_CAPTURE_MAX_DIMENSION, Math.max(1, Math.round(value)));
}

/** Plan completo para el mapa temporal de captura. */
export interface MapCapturePlan {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: 1;
  readonly interactive: false;
  readonly attributionControl: false;
  readonly renderWorldCopies: false;
  readonly fadeDuration: 0;
  readonly bearing: 0;
  readonly pitch: 0;
  readonly preserveDrawingBuffer: true;
  readonly camera: MapCaptureCamera;
  readonly document: MapDocument;
  readonly style: MapStyle;
  readonly palette: MapPalette;
  readonly visibleLayerIds: readonly string[];
}

function uniqueVisibleLayerIds(
  document: MapDocument,
  visibleLayerIds: readonly string[],
): readonly string[] {
  const existing = new Set(document.layers.map((layer) => layer.id));
  const seen = new Set<string>();

  return visibleLayerIds.filter((id) => {
    if (!existing.has(id) || seen.has(id)) {
      return false;
    }

    seen.add(id);
    return true;
  });
}

/**
 * Recorta el documento a las capas visibles.
 *
 * El mapa temporal no necesita las capas ocultas ni sus features: así el PNG
 * no contiene datos que el usuario no está viendo y el contexto se libera antes.
 */
export function captureDocument(
  document: MapDocument,
  visibleLayerIds: readonly string[],
): MapDocument {
  const visible = new Set(uniqueVisibleLayerIds(document, visibleLayerIds));
  const layers: readonly MapLayer[] = document.layers.filter((layer) =>
    visible.has(layer.id),
  );
  const features: readonly MapFeature[] = document.features.filter((feature) =>
    visible.has(feature.layerId),
  );

  return { ...document, layers, features };
}

/** Normaliza la cámara: sin rotación, sin inclinación y con dos coordenadas. */
export function normalizeCaptureCamera(
  camera: MapCaptureCamera,
): MapCaptureCamera {
  return {
    center: [
      Number.isFinite(camera.center[0]) ? camera.center[0] : 0,
      Number.isFinite(camera.center[1]) ? camera.center[1] : 0,
    ],
    zoom: Number.isFinite(camera.zoom)
      ? Math.min(24, Math.max(0, camera.zoom))
      : 1.2,
    bearing: 0,
    pitch: 0,
  };
}

/**
 * Crea el plan de captura.
 *
 * Los límites del contrato (960×540 y un máximo de 1.024 px por lado) se
 * respetan sin recortar el encuadre. Si la cámara cae fuera de rango, se
 * normaliza para que MapLibre no reciba valores no finitos.
 */
export function createMapCapturePlan(
  input: MapCapturePlanInput,
): MapCapturePlan {
  const visibleLayerIds = uniqueVisibleLayerIds(
    input.document,
    input.visibleLayerIds,
  );
  const defaultWidth = Math.min(
    MAP_THUMBNAIL_WIDTH,
    MAP_THUMBNAIL_MAX_DIMENSION,
  );
  const defaultHeight = Math.min(
    MAP_THUMBNAIL_HEIGHT,
    MAP_THUMBNAIL_MAX_DIMENSION,
  );
  const width = captureDimension(input.width, defaultWidth);
  const height = captureDimension(input.height, defaultHeight);

  return {
    width,
    height,
    pixelRatio: 1,
    interactive: false,
    attributionControl: false,
    renderWorldCopies: false,
    fadeDuration: 0,
    bearing: 0,
    pitch: 0,
    preserveDrawingBuffer: true,
    camera: normalizeCaptureCamera(input.camera),
    document: captureDocument(input.document, visibleLayerIds),
    style: input.style,
    palette: input.palette,
    visibleLayerIds,
  };
}

/** Bounds de la captura a partir del documento completo y la visibilidad. */
export function captureBounds(
  document: MapDocument,
  visibleLayerIds: readonly string[],
) {
  const visible = new Set(visibleLayerIds);

  return computeVisibleFeatureBounds(
    document,
    Object.fromEntries(
      document.layers.map((layer) => [layer.id, visible.has(layer.id)]),
    ),
  );
}
