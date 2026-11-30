/**
 * Piezas puras de Terra Draw del editor de mapas (#154, fase F4).
 *
 * Este módulo no instancia Terra Draw ni toca MapLibre: decide los estilos de
 * cada modo a partir de la paleta del tema, las banderas de edición del modo
 * `select` y la normalización de lo dibujado (rectángulo y círculo se guardan
 * como `Polygon`). El hook es quien construye los modos y los conecta.
 *
 * Todos los colores salen de roles del tema: no hay hex de producto.
 */
import type { ResolvedMapLayerStyle } from '../../../shared/maps/style';
import type { SnapToCustom } from 'terra-draw';
import type { MapPalette } from '../palette';
import {
  normalizeDraftGeometry,
  type MapGeometryNormalizationResult,
} from './geometry';
import type { MapEditorTool } from './shortcuts';

/** Prefijo de las capas y fuentes que crea el adaptador de Terra Draw. */
export const MAP_EDITOR_DRAW_PREFIX = 'wc-editor-draw';

/** Modos de dibujo (todos menos `select`). */
export const MAP_EDITOR_DRAW_MODES = [
  'point',
  'linestring',
  'polygon',
  'rectangle',
  'circle',
] as const;

/** Entrada de estilo de un modo de dibujo. */
export interface MapEditorDrawStyleInput {
  readonly palette: MapPalette;
  readonly fill: string;
  readonly stroke: string;
  readonly width: number;
  readonly opacity: number;
}

/**
 * Banderas del modo `select`: arrastrar la feature y editar vértices y
 * midpoints, como en el contrato (§4.2). Las capas bloqueadas no llegan aquí.
 */
export const MAP_EDITOR_SELECT_FLAGS = Object.freeze({
  point: {
    feature: { draggable: true },
  },
  linestring: {
    feature: {
      draggable: true,
      coordinates: { midpoints: true, draggable: true, deletable: true },
    },
  },
  polygon: {
    feature: {
      draggable: true,
      coordinates: { midpoints: true, draggable: true, deletable: true },
    },
  },
  rectangle: {
    feature: {
      draggable: true,
      coordinates: { midpoints: true, draggable: true, deletable: true },
    },
  },
  circle: {
    feature: {
      draggable: true,
      coordinates: { midpoints: true, draggable: true, deletable: true },
    },
  },
});

/**
 * Configuración de ajuste que consumen los modos de Terra Draw.
 *
 * Es el subconjunto que el editor usa: predicado propio, ángulo a 90° e
 * indicador nativo. Terra Draw no exporta su tipo `Snapping`, así que se
 * declara aquí con la forma que espera.
 */
export interface MapEditorSnapping {
  readonly toCustom?: SnapToCustom | undefined;
  readonly toDegree?: { readonly degree: number } | undefined;
  readonly showSnappingPoint?: boolean | undefined;
}

/**
 * Banderas de edición del modo `select` con ajuste opcional.
 *
 * Clona las banderas de #154 y añade `snappable` a las coordenadas: el ajuste
 * de vértices al arrastrarlos usa el mismo predicado que el dibujo. Sin ajuste
 * (`undefined`) las banderas quedan como en #154.
 */
export function mapEditorSelectFlags(
  snapping: MapEditorSnapping | undefined,
): Record<string, unknown> {
  const coordinates = {
    midpoints: true,
    draggable: true,
    deletable: true,
    snappable: snapping,
  };

  return {
    point: {
      feature: { draggable: true, coordinates: { snappable: snapping } },
    },
    linestring: { feature: { draggable: true, coordinates } },
    polygon: { feature: { draggable: true, coordinates } },
    rectangle: { feature: { draggable: true, coordinates } },
    circle: { feature: { draggable: true, coordinates } },
  };
}

/** Estilos de dibujo de las asas y las guías. */
function vertexStyles(palette: MapPalette): Record<string, unknown> {
  return {
    coordinatePointColor: palette.raised,
    coordinatePointOutlineColor: palette.selection,
    coordinatePointWidth: 9,
    coordinatePointOutlineWidth: 1.5,
    closingPointColor: palette.raised,
    closingPointOutlineColor: palette.selection,
    closingPointWidth: 9,
    closingPointOutlineWidth: 1.5,
    snappingPointColor: palette.strong,
    snappingPointOutlineColor: palette.raised,
    snappingPointWidth: 9,
    snappingPointOutlineWidth: 1.5,
  };
}

/** Estilos del modo `select`: selección y asas, sin rellenar el mapa. */
export function mapEditorSelectStyles(
  palette: MapPalette,
): Record<string, unknown> {
  return {
    selectedPointColor: palette.selection,
    selectedPointWidth: 9,
    selectedPointOutlineColor: palette.raised,
    selectedPointOutlineWidth: 2,
    selectedLineStringColor: palette.selection,
    selectedLineStringWidth: 3,
    selectedPolygonColor: palette.selection,
    selectedPolygonFillOpacity: 0.08,
    selectedPolygonOutlineColor: palette.selection,
    selectedPolygonOutlineWidth: 3,
    selectionPointColor: palette.selection,
    selectionPointOutlineColor: palette.raised,
    selectionPointWidth: 9,
    selectionPointOutlineWidth: 1.5,
    midPointColor: palette.raised,
    midPointOutlineColor: palette.selection,
    midPointWidth: 9,
    midPointOutlineWidth: 1.5,
    ...vertexStyles(palette),
  };
}

/**
 * Estilos de un modo de dibujo.
 *
 * El punto usa el relleno de la capa en el interior y su borde en el anillo; la
 * línea y el polígono usan el borde de la capa con su grosor y su opacidad para
 * que el borrador se parezca al resultado guardado.
 */
export function mapEditorDrawStyles(
  tool: MapEditorTool,
  input: MapEditorDrawStyleInput,
): Record<string, unknown> {
  const { palette, fill, stroke, width, opacity } = input;

  if (tool === 'select') {
    return mapEditorSelectStyles(palette);
  }

  if (tool === 'point') {
    return {
      ...vertexStyles(palette),
      pointColor: fill,
      pointWidth: 7,
      pointOpacity: opacity,
      pointOutlineColor: stroke,
      pointOutlineWidth: Math.max(1, width),
    };
  }

  if (tool === 'linestring') {
    return {
      ...vertexStyles(palette),
      lineStringColor: stroke,
      lineStringWidth: width,
      lineStringOpacity: opacity,
    };
  }

  return {
    ...vertexStyles(palette),
    fillColor: fill,
    fillOpacity: opacity,
    outlineColor: stroke,
    outlineWidth: width,
    outlineOpacity: opacity,
  };
}

/** Resuelve los colores del tema para un estilo efectivo de capa. */
export function mapEditorDrawStyleInput(
  palette: MapPalette,
  resolved: ResolvedMapLayerStyle,
): MapEditorDrawStyleInput {
  return {
    palette,
    fill: palette.colors[resolved.fill],
    stroke: palette.colors[resolved.stroke],
    width: resolved.width,
    opacity: resolved.opacity,
  };
}

/**
 * Normaliza la geometría que devuelve Terra Draw para el documento.
 *
 * Rectángulo y círculo llegan como un `Polygon` de Terra Draw y se guardan como
 * un polígono normalizado; una forma degenerada se rechaza con `degenerate`.
 */
export function normalizeEditorDrawGeometry(
  tool: MapEditorTool,
  geometry: unknown,
): MapGeometryNormalizationResult {
  const normalized = normalizeDraftGeometry(geometry);

  if (!normalized.ok) {
    return normalized;
  }

  if (tool === 'point' && normalized.geometry.type !== 'Point') {
    return { ok: false, error: { code: 'invalid-geometry' } };
  }

  if (tool === 'linestring' && normalized.geometry.type !== 'LineString') {
    return { ok: false, error: { code: 'invalid-geometry' } };
  }

  if (
    (tool === 'polygon' || tool === 'rectangle' || tool === 'circle') &&
    normalized.geometry.type !== 'Polygon'
  ) {
    return { ok: false, error: { code: 'invalid-geometry' } };
  }

  return normalized;
}
