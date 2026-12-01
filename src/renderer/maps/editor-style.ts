/**
 * Estilo MapLibre del editor de mapas (#154, fase F4).
 *
 * Una sola fuente GeoJSON (`wc-editor-document`) y tres capas MapLibre
 * (`fill` para polígonos, `line` para polígonos y líneas y `circle` para
 * puntos). La apariencia por capa del documento se resuelve con expresiones
 * `match` sobre la propiedad interna `wcLayerId`, así que cambiar un estilo o
 * el tema no recrea el estilo ni las fuentes: solo se actualiza la pintura.
 *
 * Ventajas frente a una fuente por capa:
 * - El orden de las features del documento se conserva en el orden Z de la
 *   fuente y el render es estable con cientos de elementos.
 * - Ocultar una capa es recalcular la fuente, no tocar el estilo.
 * - La feature activa se excluye de la fuente porque Terra Draw la pinta; al
 *   cerrar el borrador vuelve sola.
 *
 * Módulo puro: no importa MapLibre, React ni Electron.
 */
import type {
  MapDocument,
  MapFeature,
  MapGeometry,
  MapLayer,
  MapPosition,
} from '../../shared/maps/document';
import { resolveMapLayerStyle, type MapStyle } from '../../shared/maps/style';
import type { MapEditorMeasureMode } from './editor/measure';
import type { MapScreenPoint } from './editor/geometry';
import type { MapScreenRect } from './editor/multiselect';
import type { MapFeatureSelection } from './editor/selection';
import type { MapPalette } from './palette';

/** Fuente única del documento que se está editando. */
export const MAP_EDITOR_SOURCE_ID = 'wc-editor-document';

/** Fuente de la selección de solo lectura (sin asas). */
export const MAP_EDITOR_SELECTION_SOURCE_ID = 'wc-editor-selection';

/** Capa del fondo del lienzo. */
export const MAP_EDITOR_BACKGROUND_LAYER_ID = 'wc-editor-background';

/** Fuente raster del fondo georreferenciado (#155). */
export const MAP_EDITOR_RASTER_SOURCE_ID = 'wc-editor-raster';

/** Capa raster del fondo georreferenciado; vive bajo los vectores. */
export const MAP_EDITOR_RASTER_LAYER_ID = 'wc-editor-raster-layer';

/** Capa de relleno de polígonos. */
export const MAP_EDITOR_FILL_LAYER_ID = 'wc-editor-fill';

/** Capa de borde de polígonos y de líneas. */
export const MAP_EDITOR_LINE_LAYER_ID = 'wc-editor-line';

/** Capa de puntos. */
export const MAP_EDITOR_CIRCLE_LAYER_ID = 'wc-editor-circle';

/** Halo de la selección de solo lectura. */
export const MAP_EDITOR_SELECTION_HALO_LAYER_ID = 'wc-editor-selection-halo';

/** Línea de la selección de solo lectura. */
export const MAP_EDITOR_SELECTION_LINE_LAYER_ID = 'wc-editor-selection-line';

/** Punto de la selección de solo lectura (capa bloqueada). */
export const MAP_EDITOR_SELECTION_POINT_LAYER_ID = 'wc-editor-selection-point';

/** Fuente de la marquesina de selección (`Shift` + arrastrar). */
export const MAP_EDITOR_MARQUEE_SOURCE_ID = 'wc-editor-marquee';

/** Relleno del 10 % de la marquesina. */
export const MAP_EDITOR_MARQUEE_FILL_LAYER_ID = 'wc-editor-marquee-fill';

/** Halo de la marquesina. */
export const MAP_EDITOR_MARQUEE_HALO_LAYER_ID = 'wc-editor-marquee-halo';

/** Línea discontinua de la marquesina. */
export const MAP_EDITOR_MARQUEE_LINE_LAYER_ID = 'wc-editor-marquee-line';

/** Fuente de la medida efímera. */
export const MAP_EDITOR_MEASURE_SOURCE_ID = 'wc-editor-measure';

/** Relleno del 12 % de la medida de área. */
export const MAP_EDITOR_MEASURE_FILL_LAYER_ID = 'wc-editor-measure-fill';

/** Halo de la medida. */
export const MAP_EDITOR_MEASURE_HALO_LAYER_ID = 'wc-editor-measure-halo';

/** Línea discontinua de la medida. */
export const MAP_EDITOR_MEASURE_LINE_LAYER_ID = 'wc-editor-measure-line';

/** Trazo discontinuo de la marquesina. */
export const MAP_EDITOR_MARQUEE_DASH = [4, 3] as const;

/** Trazo discontinuo de la medida. */
export const MAP_EDITOR_MEASURE_DASH = [6, 4] as const;

/** Opacidad del relleno de la marquesina. */
export const MAP_EDITOR_MARQUEE_FILL_OPACITY = 0.1;

/** Opacidad del relleno de la medida. */
export const MAP_EDITOR_MEASURE_FILL_OPACITY = 0.12;

/** Propiedad interna con el id de la feature. */
export const MAP_EDITOR_FEATURE_ID_PROPERTY = 'wcId' as const;

/** Propiedad interna con el id de la capa de la feature. */
export const MAP_EDITOR_FEATURE_LAYER_PROPERTY = 'wcLayerId' as const;

/** Radio de los puntos en el lienzo. */
export const MAP_EDITOR_POINT_RADIUS = 5;

/** Opacidad del relleno de la selección de solo lectura. */
export const MAP_EDITOR_SELECTION_FILL_OPACITY = 0.08;

/** Grosor del halo de la selección (3 px a cada lado). */
export const MAP_EDITOR_SELECTION_HALO_WIDTH = 6;

/** Grosor de la línea interior de la selección. */
export const MAP_EDITOR_SELECTION_LINE_WIDTH = 1.5;

/** Trazo discontinuo de la selección de una capa bloqueada. */
export const MAP_EDITOR_SELECTION_LOCKED_DASH = [4, 3] as const;

/** Filtro de relleno: solo polígonos. */
export const MAP_EDITOR_FILL_FILTER = [
  '==',
  ['geometry-type'],
  'Polygon',
] as const;

/** Filtro de línea: polígonos y líneas. */
export const MAP_EDITOR_LINE_FILTER = [
  'in',
  ['geometry-type'],
  ['literal', ['Polygon', 'LineString']],
] as const;

/** Filtro de punto: solo puntos. */
export const MAP_EDITOR_POINT_FILTER = [
  '==',
  ['geometry-type'],
  'Point',
] as const;

/** Feature GeoJSON del editor con las propiedades internas. */
export interface MapEditorFeature {
  readonly type: 'Feature';
  readonly id: string;
  readonly geometry: MapGeometry;
  readonly properties: {
    readonly [MAP_EDITOR_FEATURE_ID_PROPERTY]: string;
    readonly [MAP_EDITOR_FEATURE_LAYER_PROPERTY]: string;
  };
}

/** Colección GeoJSON de una fuente del editor. */
export interface MapEditorFeatureCollection {
  readonly type: 'FeatureCollection';
  readonly features: readonly MapEditorFeature[];
}

/** Fuente GeoJSON del editor. */
export interface MapEditorGeoJsonSource {
  readonly type: 'geojson';
  readonly data: MapEditorFeatureCollection;
}

/** Propiedades admitidas por una capa del estilo del editor. */
export interface MapEditorStyleLayer {
  readonly id: string;
  readonly type: 'background' | 'fill' | 'line' | 'circle' | 'raster';
  readonly source?: string | undefined;
  readonly filter?: readonly unknown[] | undefined;
  readonly paint: Readonly<Record<string, unknown>>;
  readonly layout?: Readonly<Record<string, unknown>> | undefined;
}

/** Estilo inline completo del editor, sin teselas, glifos ni sprites. */
export interface MapEditorStyleSpecification {
  readonly version: 8;
  readonly sources: Readonly<Record<string, MapEditorGeoJsonSource>>;
  readonly layers: readonly MapEditorStyleLayer[];
}

/** Propiedades de pintura que el editor actualiza sin recrear el mapa. */
export type MapEditorPaintProperty =
  | 'background-color'
  | 'fill-color'
  | 'fill-opacity'
  | 'line-color'
  | 'line-width'
  | 'line-opacity'
  | 'line-dasharray'
  | 'circle-color'
  | 'circle-radius'
  | 'circle-opacity'
  | 'circle-stroke-color'
  | 'circle-stroke-width'
  | 'raster-opacity'
  | 'raster-fade-duration';

/** Actualización de una propiedad de pintura sin recrear el mapa. */
export interface MapEditorPaintUpdate {
  readonly layerId: string;
  readonly property: MapEditorPaintProperty;
  readonly value: unknown;
}

/** Opciones del render del documento. */
export interface MapEditorRenderOptions {
  /** Feature activa que pinta Terra Draw y no debe duplicarse. */
  readonly excludeFeatureId?: string | undefined;
}

/**
 * Construye una expresión `match` sobre `wcLayerId`.
 *
 * Sin entradas devuelve directamente la reserva: `match` con solo el fallback
 * no es una expresión válida en MapLibre.
 */
function matchExpression(
  entries: readonly (readonly [string, unknown])[],
  fallback: unknown,
): unknown {
  if (entries.length === 0) {
    return fallback;
  }

  return [
    'match',
    ['get', MAP_EDITOR_FEATURE_LAYER_PROPERTY],
    ...entries.flatMap(([layerId, value]) => [layerId, value]),
    fallback,
  ];
}

/** Capas visibles del documento, en orden de pintado. */
export function mapEditorVisibleLayers(
  document: MapDocument,
): readonly MapLayer[] {
  return document.layers.filter((layer) => layer.visible);
}

/** Ids de las capas visibles, en orden de pintado. */
export function mapEditorVisibleLayerIds(
  document: MapDocument,
): readonly string[] {
  return mapEditorVisibleLayers(document).map((layer) => layer.id);
}

/**
 * Features de las capas visibles, en orden de pintado.
 *
 * Se ordenan por índice de capa (fondo → frente) y, dentro de cada capa, por su
 * posición en el documento. Así el orden Z no depende de que la fuente tenga
 * una entrada por capa y ocultar una capa no reordena el resto.
 */
export function mapEditorFeatures(
  document: MapDocument,
  options: MapEditorRenderOptions = {},
): readonly MapEditorFeature[] {
  const layerIndex = new Map(
    document.layers.map((layer, index) => [layer.id, index]),
  );
  const visible = new Set(mapEditorVisibleLayerIds(document));
  const exclude = options.excludeFeatureId;
  const ordered: {
    readonly feature: MapFeature;
    readonly layer: number;
    readonly featureIndex: number;
  }[] = [];

  for (const [featureIndex, feature] of document.features.entries()) {
    if (feature.id === exclude || !visible.has(feature.layerId)) {
      continue;
    }

    const layer = layerIndex.get(feature.layerId);

    if (layer === undefined) {
      continue;
    }

    ordered.push({ feature, layer, featureIndex });
  }

  ordered.sort(
    (first, second) =>
      first.layer - second.layer || first.featureIndex - second.featureIndex,
  );

  return ordered.map(({ feature }) => ({
    type: 'Feature' as const,
    id: feature.id,
    geometry: feature.geometry,
    properties: {
      [MAP_EDITOR_FEATURE_ID_PROPERTY]: feature.id,
      [MAP_EDITOR_FEATURE_LAYER_PROPERTY]: feature.layerId,
    },
  }));
}

/** Colección GeoJSON de las capas visibles. */
export function mapEditorFeatureCollection(
  document: MapDocument,
  options: MapEditorRenderOptions = {},
): MapEditorFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: mapEditorFeatures(document, options),
  };
}

/**
 * Capa raster del fondo georreferenciado.
 *
 * Se añade dinámicamente cuando el fondo está listo y siempre por debajo de la
 * capa de relleno de los vectores. `raster-fade-duration: 0` evita que un cambio
 * de opacidad o de bounds muestre un fundido a medias en una captura.
 */
export function mapEditorRasterLayer(opacity: number): MapEditorStyleLayer {
  const value = Number.isFinite(opacity)
    ? Math.min(1, Math.max(0, opacity))
    : 1;

  return {
    id: MAP_EDITOR_RASTER_LAYER_ID,
    type: 'raster',
    source: MAP_EDITOR_RASTER_SOURCE_ID,
    paint: {
      'raster-opacity': value,
      'raster-fade-duration': 0,
    },
  };
}

/** Fondo, relleno, línea y puntos del documento. */
export function mapEditorStyleLayers(
  document: MapDocument,
  style: MapStyle,
  palette: MapPalette,
): readonly MapEditorStyleLayer[] {
  const visible = mapEditorVisibleLayers(document);
  const resolved = visible.map((layer) => ({
    layer,
    value: resolveMapLayerStyle(style, layer),
  }));
  const fillEntries = resolved.map(
    ({ layer, value }) => [layer.id, palette.colors[value.fill]] as const,
  );
  const strokeEntries = resolved.map(
    ({ layer, value }) => [layer.id, palette.colors[value.stroke]] as const,
  );
  const opacityEntries = resolved.map(
    ({ layer, value }) => [layer.id, value.opacity] as const,
  );
  const widthEntries = resolved.map(
    ({ layer, value }) => [layer.id, value.width] as const,
  );

  return [
    {
      id: MAP_EDITOR_BACKGROUND_LAYER_ID,
      type: 'background',
      paint: { 'background-color': palette.background },
    },
    {
      id: MAP_EDITOR_FILL_LAYER_ID,
      type: 'fill',
      source: MAP_EDITOR_SOURCE_ID,
      filter: MAP_EDITOR_FILL_FILTER,
      paint: {
        'fill-color': matchExpression(fillEntries, palette.background),
        'fill-opacity': matchExpression(opacityEntries, 0),
      },
    },
    {
      id: MAP_EDITOR_LINE_LAYER_ID,
      type: 'line',
      source: MAP_EDITOR_SOURCE_ID,
      filter: MAP_EDITOR_LINE_FILTER,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': matchExpression(strokeEntries, palette.background),
        'line-width': matchExpression(widthEntries, 1),
        'line-opacity': matchExpression(opacityEntries, 0),
      },
    },
    {
      id: MAP_EDITOR_CIRCLE_LAYER_ID,
      type: 'circle',
      source: MAP_EDITOR_SOURCE_ID,
      filter: MAP_EDITOR_POINT_FILTER,
      paint: {
        'circle-color': matchExpression(fillEntries, palette.background),
        'circle-radius': MAP_EDITOR_POINT_RADIUS,
        'circle-opacity': matchExpression(opacityEntries, 0),
        'circle-stroke-color': matchExpression(
          strokeEntries,
          palette.background,
        ),
        'circle-stroke-width': matchExpression(
          widthEntries.map(
            ([layerId, width]) => [layerId, Math.max(1, width)] as const,
          ),
          1,
        ),
      },
    },
  ];
}

/** Estilo inline completo del editor. */
export function mapEditorStyleSpec(
  document: MapDocument,
  style: MapStyle,
  palette: MapPalette,
  options: MapEditorRenderOptions = {},
): MapEditorStyleSpecification {
  return {
    version: 8,
    sources: {
      [MAP_EDITOR_SOURCE_ID]: {
        type: 'geojson',
        data: mapEditorFeatureCollection(document, options),
      },
    },
    layers: mapEditorStyleLayers(document, style, palette),
  };
}

/**
 * Actualizaciones de pintura para un cambio de tema o de estilo.
 *
 * Se aplican con `setPaintProperty`: no recrean el mapa, no mueven la cámara y
 * no tocan las fuentes. La opacidad y el grosor también se reenvían porque un
 * cambio de estilo por capa puede modificarlos sin cambiar el documento.
 */
export function mapEditorPaintUpdates(
  document: MapDocument,
  style: MapStyle,
  palette: MapPalette,
): readonly MapEditorPaintUpdate[] {
  const updates: MapEditorPaintUpdate[] = [
    {
      layerId: MAP_EDITOR_BACKGROUND_LAYER_ID,
      property: 'background-color',
      value: palette.background,
    },
  ];

  const layers = mapEditorStyleLayers(document, style, palette);

  for (const layer of layers) {
    if (layer.type === 'background') {
      continue;
    }

    for (const [property, value] of Object.entries(layer.paint)) {
      updates.push({
        layerId: layer.id,
        property: property as MapEditorPaintProperty,
        value,
      });
    }
  }

  return updates;
}

/**
 * Selección de solo lectura: la primaria editable vive en Terra Draw (con asas)
 * y no se duplica aquí; las secundarias y la primaria bloqueada o con agujeros
 * se pintan en la fuente de selección con la línea discontinua de #154.
 *
 * Acepta una única selección (firma de #154) o una lista con su primaria.
 */
export function mapEditorSelectionCollection(
  selection: MapFeatureSelection | null,
): MapEditorFeatureCollection;
export function mapEditorSelectionCollection(
  selections: readonly MapFeatureSelection[],
  primaryId?: string | null,
): MapEditorFeatureCollection;
export function mapEditorSelectionCollection(
  input: MapFeatureSelection | readonly MapFeatureSelection[] | null,
  primaryId?: string | null,
): MapEditorFeatureCollection {
  const selections: readonly MapFeatureSelection[] =
    input === null
      ? []
      : Array.isArray(input)
        ? input
        : [input as MapFeatureSelection];
  const primary =
    primaryId === undefined
      ? input === null || Array.isArray(input)
        ? null
        : (input as MapFeatureSelection).featureId
      : primaryId;

  const features = selections
    .filter(
      (selection) =>
        selection.visible &&
        !(
          selection.featureId === primary &&
          !selection.readOnly &&
          !selection.locked
        ),
    )
    .map((selection) => ({
      type: 'Feature' as const,
      id: selection.featureId,
      geometry: selection.geometry,
      properties: {
        [MAP_EDITOR_FEATURE_ID_PROPERTY]: selection.featureId,
        [MAP_EDITOR_FEATURE_LAYER_PROPERTY]: selection.layerId,
      },
    }));

  return { type: 'FeatureCollection', features };
}

/**
 * Colección de la marquesina: un polígono cerrado con las esquinas
 * desproyectadas. Sin rectángulo o con coordenadas no finitas devuelve vacío.
 */
export function mapEditorMarqueeCollection(
  rect: MapScreenRect | null,
  unproject: (point: MapScreenPoint) => MapPosition,
): MapEditorFeatureCollection {
  if (rect === null) {
    return { type: 'FeatureCollection', features: [] };
  }

  const values = [rect.x1, rect.y1, rect.x2, rect.y2];

  if (values.some((value) => !Number.isFinite(value))) {
    return { type: 'FeatureCollection', features: [] };
  }

  const minX = Math.min(rect.x1, rect.x2);
  const minY = Math.min(rect.y1, rect.y2);
  const maxX = Math.max(rect.x1, rect.x2);
  const maxY = Math.max(rect.y1, rect.y2);

  if (minX === maxX || minY === maxY) {
    return { type: 'FeatureCollection', features: [] };
  }

  const corners: readonly MapScreenPoint[] = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
  const ring = corners.map((corner) => unproject(corner));
  const first = ring[0];

  if (
    first === undefined ||
    ring.some((position) => !isFinitePosition(position))
  ) {
    return { type: 'FeatureCollection', features: [] };
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 'marquee',
        geometry: {
          type: 'Polygon',
          coordinates: [[...ring, first]],
        },
        properties: {
          [MAP_EDITOR_FEATURE_ID_PROPERTY]: 'marquee',
          [MAP_EDITOR_FEATURE_LAYER_PROPERTY]: 'marquee',
        },
      },
    ],
  };
}

function isFinitePosition(position: MapPosition): boolean {
  return Number.isFinite(position[0]) && Number.isFinite(position[1]);
}

/** Opciones de la colección de la medida efímera. */
export interface MapEditorMeasureCollectionOptions {
  /** Punto elástico bajo el puntero; no forma parte de la lectura. */
  readonly hover?: MapPosition | null | undefined;
  /** Medida terminada: no se dibuja el segmento elástico. */
  readonly finished?: boolean | undefined;
  /** Distancia dibuja siempre una polilínea; área cierra desde tres puntos. */
  readonly mode: MapEditorMeasureMode;
}

/**
 * Colección de la medida: polilínea en distancia y anillo cerrado en área.
 *
 * En modo distancia nunca se cierra ni se rellena, aunque haya cuatro o más
 * puntos. En modo área se cierra desde el tercer punto; con uno o dos se dibuja
 * la polilínea sin cierre. Con un único punto no se dibuja nada salvo que haya
 * un punto elástico bajo el puntero. No toca el documento ni el historial: es
 * una fuente efímera.
 */
export function mapEditorMeasureCollection(
  points: readonly MapPosition[],
  options: MapEditorMeasureCollectionOptions = { mode: 'distance' },
): MapEditorFeatureCollection {
  const valid = points.filter((position) => isFinitePosition(position));
  const hover =
    options.finished === true ||
    options.hover === null ||
    options.hover === undefined ||
    !isFinitePosition(options.hover)
      ? null
      : options.hover;
  const coordinates: MapPosition[] =
    hover === null ? [...valid] : [...valid, hover];

  if (coordinates.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }

  const closeRing = options.mode === 'area' && coordinates.length >= 3;
  const geometry: MapGeometry = closeRing
    ? {
        type: 'Polygon',
        coordinates: [[...coordinates, coordinates[0] as MapPosition]],
      }
    : { type: 'LineString', coordinates };

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 'measure',
        geometry,
        properties: {
          [MAP_EDITOR_FEATURE_ID_PROPERTY]: 'measure',
          [MAP_EDITOR_FEATURE_LAYER_PROPERTY]: 'measure',
        },
      },
    ],
  };
}

/** Capas de la marquesina de selección. */
export function mapEditorMarqueeLayers(
  palette: MapPalette,
): readonly MapEditorStyleLayer[] {
  return [
    {
      id: MAP_EDITOR_MARQUEE_FILL_LAYER_ID,
      type: 'fill',
      source: MAP_EDITOR_MARQUEE_SOURCE_ID,
      paint: {
        'fill-color': palette.selection,
        'fill-opacity': MAP_EDITOR_MARQUEE_FILL_OPACITY,
      },
    },
    {
      id: MAP_EDITOR_MARQUEE_HALO_LAYER_ID,
      type: 'line',
      source: MAP_EDITOR_MARQUEE_SOURCE_ID,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': palette.raised,
        'line-width': 3,
        'line-opacity': 1,
      },
    },
    {
      id: MAP_EDITOR_MARQUEE_LINE_LAYER_ID,
      type: 'line',
      source: MAP_EDITOR_MARQUEE_SOURCE_ID,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': palette.selection,
        'line-width': 1,
        'line-opacity': 1,
        'line-dasharray': [...MAP_EDITOR_MARQUEE_DASH],
      },
    },
  ];
}

/** Capas de la medida efímera. */
export function mapEditorMeasureLayers(
  palette: MapPalette,
): readonly MapEditorStyleLayer[] {
  return [
    {
      id: MAP_EDITOR_MEASURE_FILL_LAYER_ID,
      type: 'fill',
      source: MAP_EDITOR_MEASURE_SOURCE_ID,
      filter: MAP_EDITOR_FILL_FILTER,
      paint: {
        'fill-color': palette.selection,
        'fill-opacity': MAP_EDITOR_MEASURE_FILL_OPACITY,
      },
    },
    {
      id: MAP_EDITOR_MEASURE_HALO_LAYER_ID,
      type: 'line',
      source: MAP_EDITOR_MEASURE_SOURCE_ID,
      filter: MAP_EDITOR_LINE_FILTER,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': palette.raised,
        'line-width': 3,
        'line-opacity': 1,
      },
    },
    {
      id: MAP_EDITOR_MEASURE_LINE_LAYER_ID,
      type: 'line',
      source: MAP_EDITOR_MEASURE_SOURCE_ID,
      filter: MAP_EDITOR_LINE_FILTER,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': palette.selection,
        'line-width': 1.5,
        'line-opacity': 1,
        'line-dasharray': [...MAP_EDITOR_MEASURE_DASH],
      },
    },
  ];
}

/** Actualizaciones de color de marquesina y medida al cambiar de tema. */
export function mapEditorOverlayPaintUpdates(
  palette: MapPalette,
): readonly MapEditorPaintUpdate[] {
  return [
    {
      layerId: MAP_EDITOR_MARQUEE_FILL_LAYER_ID,
      property: 'fill-color',
      value: palette.selection,
    },
    {
      layerId: MAP_EDITOR_MARQUEE_HALO_LAYER_ID,
      property: 'line-color',
      value: palette.raised,
    },
    {
      layerId: MAP_EDITOR_MARQUEE_LINE_LAYER_ID,
      property: 'line-color',
      value: palette.selection,
    },
    {
      layerId: MAP_EDITOR_MEASURE_FILL_LAYER_ID,
      property: 'fill-color',
      value: palette.selection,
    },
    {
      layerId: MAP_EDITOR_MEASURE_HALO_LAYER_ID,
      property: 'line-color',
      value: palette.raised,
    },
    {
      layerId: MAP_EDITOR_MEASURE_LINE_LAYER_ID,
      property: 'line-color',
      value: palette.selection,
    },
  ];
}

/**
 * Capas de la selección de solo lectura.
 *
 * Halo exterior de 3 px con `--surface-raised` y línea interior de 1,5 px con
 * `--focus`; con una capa bloqueada la línea es discontinua (§4.2 y §9.1).
 */
export function mapEditorSelectionLayers(
  palette: MapPalette,
): readonly MapEditorStyleLayer[] {
  return [
    {
      id: MAP_EDITOR_SELECTION_HALO_LAYER_ID,
      type: 'line',
      source: MAP_EDITOR_SELECTION_SOURCE_ID,
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
        visibility: 'none',
      },
      paint: {
        'line-color': palette.raised,
        'line-width': MAP_EDITOR_SELECTION_HALO_WIDTH,
        'line-opacity': 1,
      },
    },
    {
      id: MAP_EDITOR_SELECTION_LINE_LAYER_ID,
      type: 'line',
      source: MAP_EDITOR_SELECTION_SOURCE_ID,
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
        visibility: 'none',
      },
      paint: {
        'line-color': palette.selection,
        'line-width': MAP_EDITOR_SELECTION_LINE_WIDTH,
        'line-opacity': 1,
        'line-dasharray': [...MAP_EDITOR_SELECTION_LOCKED_DASH],
      },
    },
    {
      id: MAP_EDITOR_SELECTION_POINT_LAYER_ID,
      type: 'circle',
      source: MAP_EDITOR_SELECTION_SOURCE_ID,
      layout: { visibility: 'none' },
      paint: {
        'circle-color': palette.raised,
        'circle-radius': 8,
        'circle-opacity': 1,
        'circle-stroke-color': palette.selection,
        'circle-stroke-width': 3,
      },
    },
  ];
}

/**
 * Actualizaciones de color de la selección al cambiar de tema.
 *
 * El estado de la capa (bloqueada o no) no cambia con el tema, así que el hook
 * aplica solo los colores y mantiene la visibilidad que ya tenía.
 */
export function mapEditorSelectionPaintUpdates(
  palette: MapPalette,
): readonly MapEditorPaintUpdate[] {
  return [
    {
      layerId: MAP_EDITOR_SELECTION_HALO_LAYER_ID,
      property: 'line-color',
      value: palette.raised,
    },
    {
      layerId: MAP_EDITOR_SELECTION_LINE_LAYER_ID,
      property: 'line-color',
      value: palette.selection,
    },
    {
      layerId: MAP_EDITOR_SELECTION_POINT_LAYER_ID,
      property: 'circle-color',
      value: palette.raised,
    },
    {
      layerId: MAP_EDITOR_SELECTION_POINT_LAYER_ID,
      property: 'circle-stroke-color',
      value: palette.selection,
    },
  ];
}

/** Orden de las capas del estilo del editor (fondo → frente). */
export function mapEditorLayerOrder(): readonly string[] {
  return [
    MAP_EDITOR_BACKGROUND_LAYER_ID,
    MAP_EDITOR_RASTER_LAYER_ID,
    MAP_EDITOR_FILL_LAYER_ID,
    MAP_EDITOR_LINE_LAYER_ID,
    MAP_EDITOR_CIRCLE_LAYER_ID,
    MAP_EDITOR_MEASURE_FILL_LAYER_ID,
    MAP_EDITOR_MEASURE_HALO_LAYER_ID,
    MAP_EDITOR_MEASURE_LINE_LAYER_ID,
    MAP_EDITOR_MARQUEE_FILL_LAYER_ID,
    MAP_EDITOR_MARQUEE_HALO_LAYER_ID,
    MAP_EDITOR_MARQUEE_LINE_LAYER_ID,
    MAP_EDITOR_SELECTION_HALO_LAYER_ID,
    MAP_EDITOR_SELECTION_LINE_LAYER_ID,
    MAP_EDITOR_SELECTION_POINT_LAYER_ID,
  ];
}
