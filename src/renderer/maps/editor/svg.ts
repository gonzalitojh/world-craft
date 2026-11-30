/**
 * Exportación SVG determinista del editor de mapas (#154, #155).
 *
 * Pinta en orden el fondo del tema, el raster (si se pasa), las capas visibles,
 * las etiquetas, la escala gráfica y la leyenda. No incluye propiedades del
 * usuario, handles de selección, IDs aleatorios ni `DOCTYPE`: el mismo
 * documento, estilo, viewport y opciones producen siempre la misma cadena.
 *
 * La proyección es Web Mercator pura (sin MapLibre) y los números se redondean a
 * dos decimales con `-0` normalizado. El texto de las etiquetas se escapa y
 * nunca se interpreta como HTML.
 */
import type {
  MapDocument,
  MapGeometry,
  MapPosition,
} from '../../../shared/maps/document';
import {
  resolveMapLayerStyle,
  type MapBackgroundBounds,
  type MapStyle,
  type ResolvedMapLayerStyle,
} from '../../../shared/maps/style';
import type { MapPalette } from '../palette';
import { computeExportViewport, type MapExportExtent } from './export-extent';
import type { MapScreenPoint } from './geometry';
import { labelHaloWidth, projectLabels } from './labels';
import { projectToViewport, type MapViewport } from './projection';

/** Límite del SVG de exportación (16 MiB). */
export const MAP_SVG_MAX_BYTES = 16 * 1024 * 1024;

/** Radio de los puntos en el SVG de producto. */
export const MAP_SVG_POINT_RADIUS = 5;

/** Códigos estables de error del SVG. */
export type MapSvgErrorCode = 'too-large' | 'invalid-viewport';

/** Fuente de UI para las etiquetas exportadas (sin fuentes remotas). */
export const MAP_SVG_LABEL_FONT_FAMILY =
  "system-ui, 'Segoe UI', -apple-system, sans-serif";

/** Fuente monoespaciada para el texto de la escala. */
export const MAP_SVG_SCALE_FONT_FAMILY =
  "ui-monospace, 'Cascadia Mono', 'Consolas', monospace";

/** Geometría de la placa de escala, en píxeles del viewport exportado. */
export const MAP_SVG_SCALE_BAR_MARGIN = 12;
export const MAP_SVG_SCALE_BAR_HEIGHT = 32;
export const MAP_SVG_SCALE_BAR_PADDING_X = 12;

/** Raster ya validado por el llamador y listo para incrustar. */
export interface MapSvgBackgroundImage {
  /** Data URL validada (`data:image/...`). */
  readonly dataUrl: string;
  readonly bounds: MapBackgroundBounds;
  readonly opacity: number;
}

/** Escala gráfica ya formateada por el llamador. */
export interface MapSvgScaleBar {
  readonly label: string;
  readonly widthPx: number;
}

/** Fila de leyenda con colores ya resueltos. */
export interface MapSvgLegendRow {
  readonly label: string;
  readonly count: number;
  readonly fill: string;
  readonly stroke: string;
}

/** Leyenda con textos ya formados (sin i18n en el serializador). */
export interface MapSvgLegend {
  readonly title: string;
  readonly rows: readonly MapSvgLegendRow[];
}

/** Entrada del serializador SVG. */
export interface MapSvgExportInput {
  readonly document: MapDocument;
  readonly visibleLayerIds: readonly string[];
  readonly style: MapStyle;
  readonly palette: MapPalette;
  readonly viewport: MapViewport;
  /** El fondo del tema se pinta por defecto; se puede omitir para incrustar. */
  readonly includeBackground?: boolean | undefined;
  /**
   * Tope de bytes para pruebas o para un consumidor con un límite menor. Por
   * defecto, `MAP_SVG_MAX_BYTES`.
   */
  readonly maxBytes?: number | undefined;
  /**
   * Se acepta por compatibilidad con el editor, pero el SVG de producto no
   * incluye selección ni handles: la selección es un estado de la interfaz.
   */
  readonly selectedIds?: readonly string[] | undefined;
  /** Encuadre actual o extensión completa del contenido visible. */
  readonly extent?: MapExportExtent | undefined;
  /** Incluye las etiquetas del documento (por defecto sí). */
  readonly includeLabels?: boolean | undefined;
  /** Raster georreferenciado ya validado; se pinta bajo los vectores. */
  readonly background?: MapSvgBackgroundImage | null | undefined;
  /** Escala gráfica ya formateada; `null` no la pinta. */
  readonly scaleBar?: MapSvgScaleBar | null | undefined;
  /** Leyenda ya formateada; `null` no la pinta. */
  readonly legend?: MapSvgLegend | null | undefined;
  /**
   * Solo etiquetas, escala y leyenda, sin fondo, raster ni geometría.
   *
   * Es la composición que se superpone al PNG capturado del mapa.
   */
  readonly overlayOnly?: boolean | undefined;
}

/** Resultado de la exportación SVG. */
export type MapSvgExportResult =
  | {
      readonly ok: true;
      readonly svg: string;
      readonly bytes: number;
      readonly featureCount: number;
      readonly labelCount: number;
      readonly viewBox: string;
      /** El raster se omitió por tamaño (solo lo rellena `buildSvgExport`). */
      readonly backgroundOmitted?: boolean | undefined;
    }
  | {
      readonly ok: false;
      readonly error: { readonly code: MapSvgErrorCode };
    };

const NUMBER_PRECISION = 100;

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) < 1 / 10 ** 6) {
    return '0';
  }

  const rounded = Math.round(value * NUMBER_PRECISION) / NUMBER_PRECISION;

  if (rounded === 0) {
    return '0';
  }

  return Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function safeDimension(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 1;
}

function color(value: string): string {
  return typeof value === 'string' && value.trim().length > 0
    ? escapeXml(value.trim())
    : 'none';
}

function validPosition(position: MapPosition): boolean {
  const [longitude, latitude] = position;

  return (
    Number.isFinite(longitude) &&
    Number.isFinite(latitude) &&
    longitude >= -180 &&
    longitude <= 180 &&
    latitude >= -90 &&
    latitude <= 90
  );
}

function validScreenPoint(point: MapScreenPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function pathForRing(
  ring: readonly MapPosition[],
  viewport: MapViewport,
): string | null {
  if (ring.length < 3 || ring.some((position) => !validPosition(position))) {
    return null;
  }

  const points = ring.map((position) => projectToViewport(position, viewport));

  if (points.some((point) => !validScreenPoint(point))) {
    return null;
  }

  const commands = points.map(
    (point, index) =>
      `${index === 0 ? 'M' : 'L'} ${formatNumber(point.x)} ${formatNumber(point.y)}`,
  );

  return `${commands.join(' ')} Z`;
}

function pathForLine(
  coordinates: readonly MapPosition[],
  viewport: MapViewport,
): string | null {
  if (
    coordinates.length < 2 ||
    coordinates.some((position) => !validPosition(position))
  ) {
    return null;
  }

  const points = coordinates.map((position) =>
    projectToViewport(position, viewport),
  );

  if (points.some((point) => !validScreenPoint(point))) {
    return null;
  }

  return points
    .map(
      (point, index) =>
        `${index === 0 ? 'M' : 'L'} ${formatNumber(point.x)} ${formatNumber(point.y)}`,
    )
    .join(' ');
}

function pointMarkup(
  geometry: Extract<MapGeometry, { type: 'Point' }>,
  viewport: MapViewport,
  fill: string,
  stroke: string,
  width: number,
  opacity: number,
): string | null {
  if (!validPosition(geometry.coordinates)) {
    return null;
  }

  const point = projectToViewport(geometry.coordinates, viewport);

  if (!validScreenPoint(point)) {
    return null;
  }

  return `<circle cx="${formatNumber(point.x)}" cy="${formatNumber(point.y)}" r="${formatNumber(MAP_SVG_POINT_RADIUS)}" fill="${color(fill)}" fill-opacity="${formatNumber(opacity)}" stroke="${color(stroke)}" stroke-opacity="${formatNumber(opacity)}" stroke-width="${formatNumber(width)}" />`;
}

function lineMarkup(
  geometry: Extract<MapGeometry, { type: 'LineString' }>,
  viewport: MapViewport,
  stroke: string,
  width: number,
  opacity: number,
): string | null {
  const path = pathForLine(geometry.coordinates, viewport);

  if (path === null) {
    return null;
  }

  return `<path d="${path}" fill="none" stroke="${color(stroke)}" stroke-opacity="${formatNumber(opacity)}" stroke-width="${formatNumber(width)}" stroke-linecap="round" stroke-linejoin="round" />`;
}

function polygonMarkup(
  geometry: Extract<MapGeometry, { type: 'Polygon' }>,
  viewport: MapViewport,
  fill: string,
  stroke: string,
  width: number,
  opacity: number,
): string | null {
  const paths: string[] = [];

  for (const ring of geometry.coordinates) {
    const path = pathForRing(ring, viewport);

    if (path === null) {
      if (ring === geometry.coordinates[0]) {
        return null;
      }

      continue;
    }

    paths.push(path);
  }

  if (paths.length === 0) {
    return null;
  }

  return `<path d="${paths.join(' ')}" fill="${color(fill)}" fill-opacity="${formatNumber(opacity)}" fill-rule="evenodd" stroke="${color(stroke)}" stroke-opacity="${formatNumber(opacity)}" stroke-width="${formatNumber(width)}" stroke-linejoin="round" />`;
}

function featureMarkup(
  geometry: MapGeometry,
  resolved: ResolvedMapLayerStyle,
  palette: MapPalette,
  viewport: MapViewport,
): string | null {
  const fill = palette.colors[resolved.fill];
  const stroke = palette.colors[resolved.stroke];
  const width =
    Number.isFinite(resolved.width) && resolved.width > 0 ? resolved.width : 1;
  const opacity =
    Number.isFinite(resolved.opacity) && resolved.opacity >= 0
      ? Math.min(1, resolved.opacity)
      : 1;

  switch (geometry.type) {
    case 'Point':
      return pointMarkup(geometry, viewport, fill, stroke, width, opacity);
    case 'LineString':
      return lineMarkup(geometry, viewport, stroke, width, opacity);
    case 'Polygon':
      return polygonMarkup(geometry, viewport, fill, stroke, width, opacity);
  }
}

function backgroundMarkup(
  background: MapSvgBackgroundImage,
  viewport: MapViewport,
): string | null {
  const dataUrl = background.dataUrl;

  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return null;
  }

  const { west, south, east, north } = background.bounds;

  if (
    !Number.isFinite(west) ||
    !Number.isFinite(south) ||
    !Number.isFinite(east) ||
    !Number.isFinite(north)
  ) {
    return null;
  }

  const northWest = projectToViewport([west, north], viewport);
  const southEast = projectToViewport([east, south], viewport);

  if (!validScreenPoint(northWest) || !validScreenPoint(southEast)) {
    return null;
  }

  const x = Math.min(northWest.x, southEast.x);
  const y = Math.min(northWest.y, southEast.y);
  const width = Math.abs(southEast.x - northWest.x);
  const height = Math.abs(southEast.y - northWest.y);

  if (!(width > 0) || !(height > 0)) {
    return null;
  }

  const opacity = Number.isFinite(background.opacity)
    ? Math.min(1, Math.max(0, background.opacity))
    : 1;

  return `<image x="${formatNumber(x)}" y="${formatNumber(y)}" width="${formatNumber(width)}" height="${formatNumber(height)}" href="${escapeXml(dataUrl)}" preserveAspectRatio="none" opacity="${formatNumber(opacity)}" />`;
}

function labelsMarkup(
  document: MapDocument,
  visibleLayerIds: readonly string[],
  palette: MapPalette,
  viewport: MapViewport,
  width: number,
  height: number,
): { readonly markup: readonly string[]; readonly count: number } {
  const labels = projectLabels(
    document,
    visibleLayerIds,
    (position) => projectToViewport(position, viewport),
    { width, height },
  );
  const markup = labels.map((label) => {
    const fill = palette.labelColors[label.color] ?? palette.ink;
    const halo = labelHaloWidth(label.size, label.halo);

    return `<text x="${formatNumber(label.x)}" y="${formatNumber(label.y)}" text-anchor="middle" font-family="${escapeXml(MAP_SVG_LABEL_FONT_FAMILY)}" font-size="${formatNumber(label.size)}" font-weight="500" fill="${color(fill)}" stroke="${color(palette.raised)}" stroke-width="${formatNumber(halo)}" paint-order="stroke fill" stroke-linejoin="round">${escapeXml(label.text)}</text>`;
  });

  return { markup, count: labels.length };
}

function scaleBarMarkup(
  scaleBar: MapSvgScaleBar,
  palette: MapPalette,
  width: number,
  height: number,
): string | null {
  const available =
    width - (MAP_SVG_SCALE_BAR_MARGIN * 2 + MAP_SVG_SCALE_BAR_PADDING_X * 2);

  if (!(available > 0)) {
    return null;
  }

  const barWidth = Math.min(
    Math.max(1, Number.isFinite(scaleBar.widthPx) ? scaleBar.widthPx : 1),
    available,
  );
  const plateWidth = barWidth + MAP_SVG_SCALE_BAR_PADDING_X * 2;
  const plateHeight = MAP_SVG_SCALE_BAR_HEIGHT;
  const plateX = MAP_SVG_SCALE_BAR_MARGIN;
  const plateY = height - MAP_SVG_SCALE_BAR_MARGIN - plateHeight;
  const lineY = plateY + plateHeight - 10;
  const startX = plateX + MAP_SVG_SCALE_BAR_PADDING_X;
  const endX = startX + barWidth;
  const label = typeof scaleBar.label === 'string' ? scaleBar.label : '';
  const parts = [
    `<g data-layer="scale-bar">`,
    `<rect x="${formatNumber(plateX)}" y="${formatNumber(plateY)}" width="${formatNumber(plateWidth)}" height="${formatNumber(plateHeight)}" rx="3" fill="${color(palette.raised)}" stroke="${color(palette.strong)}" stroke-width="1" />`,
    `<text x="${formatNumber(startX)}" y="${formatNumber(plateY + 14)}" font-family="${escapeXml(MAP_SVG_SCALE_FONT_FAMILY)}" font-size="12" fill="${color(palette.ink)}">${escapeXml(label)}</text>`,
    `<path d="M ${formatNumber(startX)} ${formatNumber(lineY - 4)} L ${formatNumber(startX)} ${formatNumber(lineY + 4)} M ${formatNumber(startX)} ${formatNumber(lineY)} L ${formatNumber(endX)} ${formatNumber(lineY)} M ${formatNumber(endX)} ${formatNumber(lineY - 4)} L ${formatNumber(endX)} ${formatNumber(lineY + 4)}" fill="none" stroke="${color(palette.ink)}" stroke-width="1" />`,
    `</g>`,
  ];

  return parts.join('\n');
}

function estimateTextWidth(text: string, fontSize: number): number {
  return [...text].length * fontSize * 0.62;
}

function legendMarkup(
  legend: MapSvgLegend,
  palette: MapPalette,
  width: number,
): string | null {
  if (legend.rows.length === 0) {
    return null;
  }

  const padding = 10;
  const titleHeight = 18;
  const rowHeight = 18;
  const sampleSize = 10;
  const sampleGap = 8;
  const countGap = 10;
  const columnGap = 16;
  const columns = legend.rows.length > 8 ? 2 : 1;
  const rowsPerColumn = Math.ceil(legend.rows.length / columns);
  const title = typeof legend.title === 'string' ? legend.title : '';
  let columnWidth = estimateTextWidth(title, 12);

  for (const row of legend.rows) {
    const label = typeof row.label === 'string' ? row.label : '';
    const count = String(row.count);
    columnWidth = Math.max(
      columnWidth,
      sampleSize +
        sampleGap +
        estimateTextWidth(label, 12) +
        countGap +
        estimateTextWidth(count, 12),
    );
  }

  columnWidth = Math.ceil(columnWidth);
  const plateWidth =
    padding * 2 + columns * columnWidth + (columns - 1) * columnGap;
  const plateHeight = padding * 2 + titleHeight + rowsPerColumn * rowHeight;
  const plateX = Math.max(
    MAP_SVG_SCALE_BAR_MARGIN,
    width - MAP_SVG_SCALE_BAR_MARGIN - plateWidth,
  );
  const plateY = MAP_SVG_SCALE_BAR_MARGIN;
  const parts: string[] = [
    `<g data-layer="legend">`,
    `<rect x="${formatNumber(plateX)}" y="${formatNumber(plateY)}" width="${formatNumber(plateWidth)}" height="${formatNumber(plateHeight)}" rx="3" fill="${color(palette.raised)}" stroke="${color(palette.strong)}" stroke-width="1" />`,
    `<text x="${formatNumber(plateX + padding)}" y="${formatNumber(plateY + padding + 11)}" font-family="${escapeXml(MAP_SVG_LABEL_FONT_FAMILY)}" font-size="12" fill="${color(palette.muted)}">${escapeXml(title)}</text>`,
  ];

  for (const [index, row] of legend.rows.entries()) {
    const column = Math.floor(index / rowsPerColumn);
    const rowIndex = index % rowsPerColumn;
    const columnX = plateX + padding + column * (columnWidth + columnGap);
    const rowY = plateY + padding + titleHeight + rowIndex * rowHeight + 11;
    const label = typeof row.label === 'string' ? row.label : '';

    parts.push(
      `<rect x="${formatNumber(columnX)}" y="${formatNumber(rowY - 9)}" width="${sampleSize}" height="${sampleSize}" fill="${color(row.fill)}" stroke="${color(row.stroke)}" stroke-width="1" />`,
    );
    parts.push(
      `<text x="${formatNumber(columnX + sampleSize + sampleGap)}" y="${formatNumber(rowY)}" font-family="${escapeXml(MAP_SVG_LABEL_FONT_FAMILY)}" font-size="12" fill="${color(palette.ink)}">${escapeXml(label)}</text>`,
    );
    parts.push(
      `<text x="${formatNumber(columnX + columnWidth)}" y="${formatNumber(rowY)}" text-anchor="end" font-family="${escapeXml(MAP_SVG_LABEL_FONT_FAMILY)}" font-size="12" fill="${color(palette.muted)}">${formatNumber(row.count)}</text>`,
    );
  }

  parts.push('</g>');

  return parts.join('\n');
}

/**
 * Serializa el viewport actual a un SVG XML determinista.
 *
 * Con `extent: 'full'` se recalcula el viewport a partir de la unión de las
 * features y del raster visibles, manteniendo el ancho y alto de entrada.
 */
export function buildMapSvg(input: MapSvgExportInput): MapSvgExportResult {
  const viewport = input.viewport;

  if (
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    !Number.isFinite(viewport.zoom) ||
    !Number.isFinite(viewport.center[0]) ||
    !Number.isFinite(viewport.center[1])
  ) {
    return { ok: false, error: { code: 'invalid-viewport' } };
  }

  const width = safeDimension(viewport.width);
  const height = safeDimension(viewport.height);
  const viewBox = `0 0 ${width} ${height}`;
  const extent = input.extent ?? 'current';
  const contentViewport =
    extent === 'full'
      ? computeExportViewport(
          input.document,
          input.visibleLayerIds,
          input.style,
          width,
          height,
        )
      : null;
  const projectionViewport: MapViewport = {
    center: contentViewport?.center ?? viewport.center,
    zoom: contentViewport?.zoom ?? viewport.zoom,
    width,
    height,
  };
  const overlayOnly = input.overlayOnly === true;
  const visible = new Set(input.visibleLayerIds);
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}">`,
  ];

  if (!overlayOnly && input.includeBackground !== false) {
    parts.push(
      `<rect x="0" y="0" width="${width}" height="${height}" fill="${color(input.palette.background)}" />`,
    );
  }

  if (
    !overlayOnly &&
    input.background !== null &&
    input.background !== undefined
  ) {
    const raster = backgroundMarkup(input.background, projectionViewport);

    if (raster !== null) {
      parts.push(raster);
    }
  }

  let featureCount = 0;

  if (!overlayOnly) {
    for (const layer of input.document.layers) {
      if (!visible.has(layer.id)) {
        continue;
      }

      const markup: string[] = [];
      const resolved = resolveMapLayerStyle(input.style, layer);

      for (const feature of input.document.features) {
        if (feature.layerId !== layer.id) {
          continue;
        }

        const rendered = featureMarkup(
          feature.geometry,
          resolved,
          input.palette,
          projectionViewport,
        );

        if (rendered !== null) {
          featureCount += 1;
          markup.push(rendered);
        }
      }

      parts.push(`<g data-layer-id="${escapeXml(layer.id)}">`);
      parts.push(...markup);
      parts.push('</g>');
    }
  }

  const labels =
    input.includeLabels === false
      ? { markup: [] as readonly string[], count: 0 }
      : labelsMarkup(
          input.document,
          input.visibleLayerIds,
          input.palette,
          projectionViewport,
          width,
          height,
        );

  if (labels.markup.length > 0) {
    parts.push('<g data-layer="labels">');
    parts.push(...labels.markup);
    parts.push('</g>');
  }

  if (input.scaleBar !== null && input.scaleBar !== undefined) {
    const scale = scaleBarMarkup(input.scaleBar, input.palette, width, height);

    if (scale !== null) {
      parts.push(scale);
    }
  }

  if (input.legend !== null && input.legend !== undefined) {
    const legend = legendMarkup(input.legend, input.palette, width);

    if (legend !== null) {
      parts.push(legend);
    }
  }

  parts.push('</svg>');

  const svg = `${parts.join('\n')}\n`;
  const bytes = new TextEncoder().encode(svg).byteLength;
  const limit =
    input.maxBytes !== undefined &&
    Number.isFinite(input.maxBytes) &&
    input.maxBytes > 0
      ? input.maxBytes
      : MAP_SVG_MAX_BYTES;

  if (bytes > limit) {
    return { ok: false, error: { code: 'too-large' } };
  }

  return {
    ok: true,
    svg,
    bytes,
    featureCount,
    labelCount: labels.count,
    viewBox,
  };
}
