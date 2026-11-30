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
import type { MapColorRole } from '../../../shared/maps/kinds';
import {
  resolveMapLayerStyle,
  type MapBackgroundBounds,
  type MapStyle,
} from '../../../shared/maps/style';
import {
  createMapCapturePlan,
  type MapCaptureBackground,
  type MapCaptureCamera,
  type MapCapturePlan,
} from '../capture-plan';
import type { MapPalette } from '../palette';
import {
  computeExportViewport,
  resolveExportViewport,
  type MapExportExtent,
} from './export-extent';
import { buildLegendEntries } from './legend';
import { chooseScaleBar, metersPerPixel } from './scale-bar';
import {
  buildMapSvg,
  type MapSvgExportResult,
  type MapSvgLegendRow,
} from './svg';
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

/** Tope de la data URL base64 del raster incrustado en el SVG (1,5 MiB). */
export const MAP_SVG_BACKGROUND_MAX_BYTES = 1.5 * 1024 * 1024;

/** Indica si la data URL del raster cabe en el SVG sin superar el tope. */
export function backgroundDataUrlFits(dataUrl: string): boolean {
  const comma = dataUrl.indexOf(',');
  const payload = comma === -1 ? dataUrl : dataUrl.slice(comma + 1);

  return payload.length <= MAP_SVG_BACKGROUND_MAX_BYTES;
}

/**
 * Opciones de exportación del editor (#155).
 *
 * El diálogo de F5 pasa sus casillas; los valores por defecto son «encuadre
 * actual», etiquetas sí y escala/leyenda no. GeoJSON ignora las opciones.
 */
export interface MapEditorExportOptions {
  readonly extent?: MapExportExtent | undefined;
  readonly includeLabels?: boolean | undefined;
  readonly includeScaleBar?: boolean | undefined;
  readonly includeLegend?: boolean | undefined;
}

/** Opciones ya resueltas con los valores por defecto del editor. */
export interface ResolvedMapEditorExportOptions {
  readonly extent: MapExportExtent;
  readonly includeLabels: boolean;
  readonly includeScaleBar: boolean;
  readonly includeLegend: boolean;
}

/** Opciones por defecto de una exportación. */
export const DEFAULT_MAP_EXPORT_OPTIONS: ResolvedMapEditorExportOptions =
  Object.freeze({
    extent: 'current',
    includeLabels: true,
    includeScaleBar: false,
    includeLegend: false,
  });

/**
 * Resuelve las opciones de exportación.
 *
 * Un valor ausente usa el defecto; `extent` solo admite `current` o `full`.
 */
export function resolveMapExportOptions(
  options: MapEditorExportOptions = {},
): ResolvedMapEditorExportOptions {
  return {
    extent: options.extent === 'full' ? 'full' : 'current',
    includeLabels: options.includeLabels ?? true,
    includeScaleBar: options.includeScaleBar ?? false,
    includeLegend: options.includeLegend ?? false,
  };
}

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

/** Fondo raster ya resuelto por el llamador (data URL + bounds + opacidad). */
export interface MapSvgBackgroundOptions {
  readonly bounds: MapBackgroundBounds;
  readonly opacity: number;
}

/** Opciones de composición del SVG exportado. */
export interface MapSvgExportOptions {
  /** Encuadre actual (por defecto) o extensión completa del contenido visible. */
  readonly extent?: MapExportExtent;
  /** Incluye etiquetas; por defecto sí (la serialización omite si no hay). */
  readonly includeLabels?: boolean;
  /** Incluye la escala gráfica. Por defecto no. */
  readonly includeScaleBar?: boolean;
  /** Incluye la leyenda. Por defecto no. */
  readonly includeLegend?: boolean;
  /** Data URL del raster ya validada (`data:image/...`). */
  readonly backgroundDataUrl?: string | null;
  /** Bounds y opacidad del raster que acompaña a `backgroundDataUrl`. */
  readonly background?: MapSvgBackgroundOptions | null;
  /** Locale para `Intl.NumberFormat` de la escala. Por defecto `es`. */
  readonly locale?: string;
  /** Texto ya formateado de la escala; si falta se calcula. */
  readonly scaleBarText?: string;
  /** Título de la leyenda; por defecto «Leyenda». */
  readonly legendTitle?: string;
  /** Rótulos de rol de capa; si faltan se usa el mapa español por defecto. */
  readonly legendRoleLabels?: Readonly<Record<MapColorRole, string>>;
  /**
   * Solo etiquetas, escala y leyenda, con fondo transparente.
   *
   * Lo usa la composición PNG: el mapa temporal ya pinta geometría y raster y
   * el overlay se superpone encima.
   */
  readonly overlayOnly?: boolean | undefined;
}

/** Rótulos de rol por defecto para la leyenda exportada. */
export const MAP_LEGEND_DEFAULT_ROLE_LABELS: Readonly<
  Record<MapColorRole, string>
> = Object.freeze({
  moss: 'Musgo',
  ochre: 'Ocre',
  prussian: 'Pizarra',
  danger: 'Peligro',
});

/** Título por defecto de la leyenda exportada. */
export const MAP_LEGEND_DEFAULT_TITLE = 'Leyenda';

function formatScaleDistance(meters: number, locale: string): string {
  const format = (value: number, maximumFractionDigits: number): string =>
    new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value);

  if (meters >= 1000) {
    return `${format(meters / 1000, 2)} km`;
  }

  return `${format(meters, 2)} m`;
}

/**
 * Calcula la escala gráfica del viewport exportado.
 *
 * Usa metros por píxel en la latitud del centro y un paso 1-2-5. El texto se
 * formatea con `Intl` para que sea reproducible.
 */
export function buildScaleBar(
  viewport: MapViewport,
  locale = 'es',
): { readonly label: string; readonly widthPx: number } | null {
  const metersPerPx = metersPerPixel(viewport.zoom, viewport.center[1]);
  const bar = chooseScaleBar(metersPerPx);

  if (bar === null) {
    return null;
  }

  return {
    label: formatScaleDistance(bar.meters, locale),
    widthPx: bar.widthPx,
  };
}

/**
 * Construye el SVG del viewport actual o de la extensión completa.
 *
 * La escala se calcula sobre el viewport exportado; la leyenda usa las capas
 * visibles con elementos y los colores resueltos del tema. Las etiquetas se
 * pintan por defecto con su texto escapado.
 */
export function buildSvgExport(
  document: MapDocument,
  visibleLayerIds: readonly string[],
  style: MapStyle,
  palette: MapPalette,
  viewport: MapViewport,
  options: MapSvgExportOptions = {},
): MapSvgExportResult {
  const extent = options.extent ?? 'current';
  const exportViewport = resolveExportViewport(
    document,
    visibleLayerIds,
    style,
    viewport,
    extent,
  );
  const scaleBar =
    options.includeScaleBar === true
      ? buildScaleBar(exportViewport, options.locale ?? 'es')
      : null;
  const requestedBackground =
    typeof options.backgroundDataUrl === 'string' &&
    options.backgroundDataUrl.length > 0 &&
    options.background !== null &&
    options.background !== undefined
      ? {
          dataUrl: options.backgroundDataUrl,
          bounds: options.background.bounds,
          opacity: options.background.opacity,
        }
      : null;
  const backgroundOmitted =
    requestedBackground !== null &&
    !backgroundDataUrlFits(requestedBackground.dataUrl);
  const backgroundImage = backgroundOmitted ? null : requestedBackground;
  const legendRoleLabels =
    options.legendRoleLabels ?? MAP_LEGEND_DEFAULT_ROLE_LABELS;
  const legend =
    options.includeLegend === true
      ? {
          title: options.legendTitle ?? MAP_LEGEND_DEFAULT_TITLE,
          rows: buildLegendEntries(document, visibleLayerIds, style).map(
            (entry): MapSvgLegendRow => {
              const layer = document.layers.find(
                (candidate) => candidate.id === entry.layerId,
              );
              const stroke =
                layer === undefined
                  ? palette.strong
                  : palette.colors[
                      resolveMapLayerStyle(style, layer).stroke
                    ];

              return {
                label: `${entry.name} · ${legendRoleLabels[entry.role]}`,
                count: entry.count,
                fill: palette.colors[entry.role],
                stroke,
              };
            },
          ),
        }
      : null;

  const result = buildMapSvg({
    document,
    visibleLayerIds,
    style,
    palette,
    viewport,
    extent,
    includeLabels: options.includeLabels,
    background: backgroundImage,
    scaleBar:
      scaleBar === null
        ? null
        : {
            label: options.scaleBarText ?? scaleBar.label,
            widthPx: scaleBar.widthPx,
          },
    legend,
    overlayOnly: options.overlayOnly,
  });

  return result.ok ? { ...result, backgroundOmitted } : result;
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
  extent: MapExportExtent = 'current',
  background?: MapCaptureBackground | null | undefined,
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
  const exportViewport =
    extent === 'full'
      ? computeExportViewport(
          document,
          visibleLayerIds,
          style,
          width,
          height,
        )
      : null;
  const effectiveCamera: MapCaptureCamera =
    exportViewport === null
      ? camera
      : {
          center: exportViewport.center,
          zoom: exportViewport.zoom,
          bearing: 0,
          pitch: 0,
        };

  return createMapCapturePlan({
    document,
    visibleLayerIds,
    style,
    palette,
    camera: effectiveCamera,
    width,
    height,
    background,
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
