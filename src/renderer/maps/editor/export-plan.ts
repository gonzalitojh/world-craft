/**
 * Preparación de la exportación del editor de mapas (#154).
 *
 * Módulo puro: serializa SVG y GeoJSON, calcula el plan de captura PNG y sugiere
 * nombres de archivo saneados (sin rutas ni extensión). El proceso principal es
 * quien abre el diálogo nativo y escribe el archivo.
 */
import { MAP_EXPORT_MAX_BYTES } from '../../../shared/contracts/maps';
import type { MapDocument } from '../../../shared/maps/document';
import { serializeMapFeaturesGeoJson } from '../../../shared/maps/geojson';
import type { MapStyle } from '../../../shared/maps/style';
import {
  createMapCapturePlan,
  type MapCaptureCamera,
  type MapCapturePlan,
} from '../capture-plan';
import type { MapPalette } from '../palette';
import { buildMapSvg, type MapSvgExportResult } from './svg';
import type { MapViewport } from './projection';

/** Ancho mínimo y máximo del PNG de exportación. */
export const MAP_PNG_MIN_WIDTH = 1_920;
export const MAP_PNG_MAX_WIDTH = 4_096;
/** Alto máximo del PNG de exportación. */
export const MAP_PNG_MAX_HEIGHT = 2_304;
/** Largo máximo del nombre de archivo sugerido. */
export const MAP_EXPORT_NAME_MAX_LENGTH = 120;
/** Nombre de reserva si el mapa no tiene uno utilizable. */
export const MAP_EXPORT_FALLBACK_NAME = 'mapa';

/** Códigos de error de la preparación de exportación. */
export type MapExportPlanErrorCode = 'too-large' | 'invalid-viewport';

/** Exportación de texto ya lista para enviar por IPC. */
export type MapTextExportResult =
  | {
      readonly ok: true;
      readonly text: string;
      readonly content: Uint8Array;
      readonly bytes: number;
      readonly featureCount: number;
    }
  | {
      readonly ok: false;
      readonly error: { readonly code: MapExportPlanErrorCode };
    };

/** Construye el SVG del viewport actual a partir del documento. */
export function buildSvgExport(
  document: MapDocument,
  visibleLayerIds: readonly string[],
  style: MapStyle,
  palette: MapPalette,
  viewport: MapViewport,
): MapSvgExportResult {
  return buildMapSvg({
    document,
    visibleLayerIds,
    style,
    palette,
    viewport,
  });
}

/** Construye el GeoJSON de las capas visibles. */
export function buildGeoJsonExport(
  document: MapDocument,
  visibleLayerIds: readonly string[],
): MapTextExportResult {
  const visible = new Set(visibleLayerIds);
  const features = document.features.filter((feature) =>
    visible.has(feature.layerId),
  );
  const text = serializeMapFeaturesGeoJson(features);
  const content = new TextEncoder().encode(text);
  const bytes = content.byteLength;

  if (bytes > MAP_EXPORT_MAX_BYTES.geojson) {
    return { ok: false, error: { code: 'too-large' } };
  }

  return {
    ok: true,
    text,
    content,
    bytes,
    featureCount: features.length,
  };
}

/**
 * Calcula el plan de captura PNG del encuadre actual.
 *
 * El ancho es `clamp(1920, 2 × ancho CSS, 4096)` y el alto proporcional con tope
 * 2304. La miniatura 960×540 conserva su acción explícita y sus medidas.
 */
export function buildPngPlan(
  document: MapDocument,
  visibleLayerIds: readonly string[],
  style: MapStyle,
  palette: MapPalette,
  camera: MapCaptureCamera,
  cssWidth: number,
  cssHeight: number,
): MapCapturePlan {
  const safeWidth = Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : 960;
  const safeHeight =
    Number.isFinite(cssHeight) && cssHeight > 0 ? cssHeight : 540;
  const width = Math.min(
    MAP_PNG_MAX_WIDTH,
    Math.max(MAP_PNG_MIN_WIDTH, Math.round(safeWidth * 2)),
  );
  const height = Math.min(
    MAP_PNG_MAX_HEIGHT,
    Math.max(1, Math.round((width * safeHeight) / safeWidth)),
  );

  return createMapCapturePlan({
    document,
    visibleLayerIds,
    style,
    palette,
    camera,
    width,
    height,
  });
}

/**
 * Sanea un nombre de archivo sugerido.
 *
 * Quita rutas, caracteres prohibidos por Windows, controles, puntos finales y
 * una extensión de exportación escrita por el usuario. Mantiene acentos y
 * espacios simples, limita a 120 caracteres y cae a «mapa» si queda vacío.
 */
export function sanitizeMapExportName(name: string): string {
  const source = typeof name === 'string' ? name : '';
  const withoutExtension = source.replace(/\.(geojson|svg|png)\s*$/i, '');
  const cleaned = withoutExtension
    .replace(/[\p{Cc}<>:"/\\|?*]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const limited = [...cleaned].slice(0, MAP_EXPORT_NAME_MAX_LENGTH).join('');
  const trimmed = limited.trim();

  return trimmed.length > 0 ? trimmed : MAP_EXPORT_FALLBACK_NAME;
}

/** Nombre sugerido a partir del nombre visible del mapa. */
export function suggestMapExportName(mapName: string): string {
  return sanitizeMapExportName(mapName);
}
