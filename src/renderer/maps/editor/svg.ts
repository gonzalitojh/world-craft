/**
 * Exportación SVG determinista del editor de mapas (#154).
 *
 * Solo pinta las capas visibles, en el orden del documento y con el orden de sus
 * features. No incluye etiquetas, propiedades del usuario, handles de selección,
 * IDs aleatorios ni `DOCTYPE`: el mismo documento, estilo y viewport producen
 * siempre la misma cadena.
 *
 * La proyección es Web Mercator pura (sin MapLibre) y los números se redondean a
 * dos decimales con `-0` normalizado.
 */
import type {
  MapDocument,
  MapGeometry,
  MapPosition,
} from '../../../shared/maps/document';
import {
  resolveMapLayerStyle,
  type MapStyle,
  type ResolvedMapLayerStyle,
} from '../../../shared/maps/style';
import type { MapPalette } from '../palette';
import type { MapScreenPoint } from './geometry';
import { projectToViewport, type MapViewport } from './projection';

/** Límite del SVG de exportación (16 MiB). */
export const MAP_SVG_MAX_BYTES = 16 * 1024 * 1024;

/** Radio de los puntos en el SVG de producto. */
export const MAP_SVG_POINT_RADIUS = 5;

/** Códigos estables de error del SVG. */
export type MapSvgErrorCode = 'too-large' | 'invalid-viewport';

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
}

/** Resultado de la exportación SVG. */
export type MapSvgExportResult =
  | {
      readonly ok: true;
      readonly svg: string;
      readonly bytes: number;
      readonly featureCount: number;
      readonly viewBox: string;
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

/**
 * Serializa el viewport actual a un SVG XML determinista.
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
  const projectionViewport: MapViewport = { ...viewport, width, height };
  const visible = new Set(input.visibleLayerIds);
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}">`,
  ];

  if (input.includeBackground !== false) {
    parts.push(
      `<rect x="0" y="0" width="${width}" height="${height}" fill="${color(input.palette.background)}" />`,
    );
  }

  let featureCount = 0;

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

  return { ok: true, svg, bytes, featureCount, viewBox };
}
