/**
 * Construcción del estilo MapLibre del visor de mapas (#154, documento v2).
 *
 * Módulo puro: no importa MapLibre ni toca el DOM. Genera un estilo inline sin
 * teselas, glifos, sprites ni fuentes remotas; cada capa del documento tiene su
 * propia fuente GeoJSON y su visibilidad se controla con `layout.visibility`.
 *
 * El estilo v2 resuelve la apariencia por capa con `resolveMapLayerStyle`. Para
 * tolerar datos antiguos con geometrías mezcladas, cada capa lógica se pinta
 * con tres subcapas filtradas por geometría: relleno para `Polygon`, línea para
 * `Polygon` y `LineString`, y círculo para `Point`.
 */
import type {
  MapDocument,
  MapGeometry,
  MapLayer,
  MapPropertyValue,
} from '../../shared/maps/document';
import { resolveMapLayerStyle, type MapStyle } from '../../shared/maps/style';
import type { MapPalette } from './palette';

/** Identificador de la capa de fondo del estilo. */
export const MAP_BACKGROUND_LAYER_ID = 'wc-map-background';

/** Prefijos estables de fuentes y capas de MapLibre. */
export const MAP_SOURCE_PREFIX = 'wc-map-source-';
export const MAP_LAYER_PREFIX = 'wc-map-layer-';

/** Feature GeoJSON serializable del estilo. */
export interface MapGeoJsonFeature {
  readonly type: 'Feature';
  readonly id: string;
  readonly geometry: MapGeometry;
  readonly properties: Readonly<Record<string, MapPropertyValue>>;
}

/** Fuente GeoJSON por capa del documento. */
export interface MapGeoJsonSource {
  readonly type: 'geojson';
  readonly data: {
    readonly type: 'FeatureCollection';
    readonly features: readonly MapGeoJsonFeature[];
  };
}

/** Valor de pintura admitido por el estilo generado. */
export type MapPaintValue = string | number;

/** Capa del estilo generado. */
export interface MapStyleLayer {
  readonly id: string;
  readonly type: 'background' | 'fill' | 'line' | 'circle';
  readonly source?: string;
  readonly filter?: readonly unknown[];
  readonly paint: Readonly<Record<string, MapPaintValue>>;
  readonly layout?: Readonly<Record<string, string>>;
}

/** Estilo mínimo compatible con `StyleSpecification` de MapLibre. */
export interface MapStyleSpecification {
  readonly version: 8;
  readonly sources: Readonly<Record<string, MapGeoJsonSource>>;
  readonly layers: readonly MapStyleLayer[];
}

/** Actualización de pintura para el cambio de tema sin recrear el mapa. */
export interface MapPaintUpdate {
  readonly layerId: string;
  readonly property:
    | 'background-color'
    | 'fill-color'
    | 'line-color'
    | 'circle-color'
    | 'circle-stroke-color';
  readonly value: string;
}

/** Filtro de relleno: solo polígonos. */
export const MAP_POLYGON_FILTER = ['==', ['geometry-type'], 'Polygon'] as const;

/** Filtro de línea: polígonos y líneas. */
export const MAP_LINE_FILTER = [
  'in',
  ['geometry-type'],
  ['literal', ['Polygon', 'LineString']],
] as const;

/** Filtro de punto: solo puntos. */
export const MAP_POINT_FILTER = ['==', ['geometry-type'], 'Point'] as const;

/** Filtros por geometría que usan las subcapas de cada capa lógica. */
export const MAP_GEOMETRY_FILTERS = Object.freeze({
  fill: MAP_POLYGON_FILTER,
  line: MAP_LINE_FILTER,
  point: MAP_POINT_FILTER,
});

/** Fuente de una capa del documento. */
export function mapSourceId(layerId: string): string {
  return `${MAP_SOURCE_PREFIX}${layerId}`;
}

/** Capa de relleno de una región. */
export function mapFillLayerId(layerId: string): string {
  return `${MAP_LAYER_PREFIX}${layerId}-fill`;
}

/** Capa de línea de una capa del documento. */
export function mapLineLayerId(layerId: string): string {
  return `${MAP_LAYER_PREFIX}${layerId}-line`;
}

/**
 * Alias histórico del contorno de una región.
 *
 * En v2 el contorno comparte la subcapa de línea, que también pinta
 * `LineString`; se conserva para consumidores de #153.
 */
export function mapOutlineLayerId(layerId: string): string {
  return mapLineLayerId(layerId);
}

/** Capa de un punto. */
export function mapCircleLayerId(layerId: string): string {
  return `${MAP_LAYER_PREFIX}${layerId}-circle`;
}

/**
 * Identificadores de las capas MapLibre que representan una capa lógica.
 *
 * Siempre son tres subcapas filtradas por geometría; así una capa con datos
 * mezclados no pierde features y la visibilidad se aplica a todas a la vez.
 */
export function mapLayerIdsFor(_layer: MapLayer): readonly string[] {
  return [
    mapFillLayerId(_layer.id),
    mapLineLayerId(_layer.id),
    mapCircleLayerId(_layer.id),
  ];
}

/**
 * Features GeoJSON de una capa del documento.
 *
 * `excludeFeatureId` permite sacar del render la feature que Terra Draw está
 * editando para no pintarla dos veces.
 */
export function mapFeaturesForLayer(
  document: MapDocument,
  layer: Pick<MapLayer, 'id'>,
  excludeFeatureId?: string,
): readonly MapGeoJsonFeature[] {
  return document.features
    .filter(
      (feature) =>
        feature.layerId === layer.id && feature.id !== excludeFeatureId,
    )
    .map((feature) => ({
      type: 'Feature' as const,
      id: feature.id,
      geometry: feature.geometry,
      properties: feature.properties,
    }));
}

function visibilityOf(
  layer: MapLayer,
  visibility: Readonly<Record<string, boolean>> | undefined,
): 'visible' | 'none' {
  return (visibility?.[layer.id] ?? layer.visible) ? 'visible' : 'none';
}

/** Subcapas MapLibre (relleno, línea y círculo) de una capa lógica. */
export function mapStyleLayersForLayer(
  layer: MapLayer,
  style: MapStyle,
  palette: MapPalette,
  visibility: Readonly<Record<string, boolean>> | undefined,
): readonly MapStyleLayer[] {
  const source = mapSourceId(layer.id);
  const layout = { visibility: visibilityOf(layer, visibility) };
  const resolved = resolveMapLayerStyle(style, layer);
  const fillColor = palette.colors[resolved.fill];
  const strokeColor = palette.colors[resolved.stroke];

  return [
    {
      id: mapFillLayerId(layer.id),
      type: 'fill',
      source,
      filter: MAP_POLYGON_FILTER,
      layout,
      paint: {
        'fill-color': fillColor,
        'fill-opacity': resolved.opacity,
      },
    },
    {
      id: mapLineLayerId(layer.id),
      type: 'line',
      source,
      filter: MAP_LINE_FILTER,
      layout,
      paint: {
        'line-color': strokeColor,
        'line-width': resolved.width,
        'line-opacity': resolved.opacity,
      },
    },
    {
      id: mapCircleLayerId(layer.id),
      type: 'circle',
      source,
      filter: MAP_POINT_FILTER,
      layout,
      paint: {
        'circle-color': fillColor,
        'circle-radius': 5,
        'circle-opacity': resolved.opacity,
        'circle-stroke-color': palette.raised,
        'circle-stroke-width': Math.max(1, resolved.width),
      },
    },
  ];
}

/**
 * Construye el estilo completo del documento.
 *
 * `visibility` permite aplicar la visibilidad de la sesión sin modificar el
 * documento ni el estilo guardado. Si falta, se usa la visibilidad del
 * documento.
 */
export function buildMapStyle(
  document: MapDocument,
  style: MapStyle,
  palette: MapPalette,
  visibility?: Readonly<Record<string, boolean>>,
): MapStyleSpecification {
  const sources: Record<string, MapGeoJsonSource> = {};
  const layers: MapStyleLayer[] = [
    {
      id: MAP_BACKGROUND_LAYER_ID,
      type: 'background',
      paint: { 'background-color': palette.background },
    },
  ];

  for (const layer of document.layers) {
    sources[mapSourceId(layer.id)] = {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: mapFeaturesForLayer(document, layer),
      },
    };
    layers.push(...mapStyleLayersForLayer(layer, style, palette, visibility));
  }

  return { version: 8, sources, layers };
}

/**
 * Devuelve las actualizaciones de color para un cambio de tema.
 *
 * El mapa no se recrea: el hook aplica estas propiedades con
 * `setPaintProperty`. La cámara, las fuentes y la visibilidad no cambian.
 */
export function mapPaintUpdates(
  document: MapDocument,
  style: MapStyle,
  palette: MapPalette,
): readonly MapPaintUpdate[] {
  const updates: MapPaintUpdate[] = [
    {
      layerId: MAP_BACKGROUND_LAYER_ID,
      property: 'background-color',
      value: palette.background,
    },
  ];

  for (const layer of document.layers) {
    const resolved = resolveMapLayerStyle(style, layer);
    const fillColor = palette.colors[resolved.fill];
    const strokeColor = palette.colors[resolved.stroke];

    updates.push(
      {
        layerId: mapFillLayerId(layer.id),
        property: 'fill-color',
        value: fillColor,
      },
      {
        layerId: mapLineLayerId(layer.id),
        property: 'line-color',
        value: strokeColor,
      },
      {
        layerId: mapCircleLayerId(layer.id),
        property: 'circle-color',
        value: fillColor,
      },
      {
        layerId: mapCircleLayerId(layer.id),
        property: 'circle-stroke-color',
        value: palette.raised,
      },
    );
  }

  return updates;
}
