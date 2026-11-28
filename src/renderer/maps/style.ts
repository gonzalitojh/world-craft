/**
 * Construcción del estilo MapLibre del visor de mapas (#153).
 *
 * Módulo puro: no importa MapLibre ni toca el DOM. Genera un estilo inline sin
 * teselas, glifos, sprites ni fuentes remotas; cada capa del documento tiene su
 * propia fuente GeoJSON y su visibilidad se controla con `layout.visibility`.
 *
 * Los colores salen de los roles del tema (`moss`, `ochre`, `prussian`,
 * `danger`) resueltos por el estilo v1. No se admiten hex libres en el
 * documento: el color por capa individual queda para #154.
 */
import type {
  MapDocument,
  MapGeometry,
  MapLayer,
  MapLayerKind,
  MapPropertyValue,
} from '../../shared/maps/document';
import {
  resolveMapColorRole,
  type MapStyle,
} from '../../shared/maps/style';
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

/** Fuente de una capa del documento. */
export function mapSourceId(layerId: string): string {
  return `${MAP_SOURCE_PREFIX}${layerId}`;
}

/** Capa de relleno de una región. */
export function mapFillLayerId(layerId: string): string {
  return `${MAP_LAYER_PREFIX}${layerId}-fill`;
}

/** Capa de contorno de una región. */
export function mapOutlineLayerId(layerId: string): string {
  return `${MAP_LAYER_PREFIX}${layerId}-outline`;
}

/** Capa de una línea o camino. */
export function mapLineLayerId(layerId: string): string {
  return `${MAP_LAYER_PREFIX}${layerId}-line`;
}

/** Capa de un lugar puntual. */
export function mapCircleLayerId(layerId: string): string {
  return `${MAP_LAYER_PREFIX}${layerId}-circle`;
}

/** Identificadores de las capas MapLibre que representan una capa lógica. */
export function mapLayerIdsFor(layer: MapLayer): readonly string[] {
  switch (layer.kind) {
    case 'region':
      return [mapFillLayerId(layer.id), mapOutlineLayerId(layer.id)];
    case 'path':
      return [mapLineLayerId(layer.id)];
    case 'place':
      return [mapCircleLayerId(layer.id)];
  }
}

function featuresForLayer(
  document: MapDocument,
  layer: MapLayer,
): readonly MapGeoJsonFeature[] {
  return document.features
    .filter((feature) => feature.layerId === layer.id)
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

function colorOf(
  style: MapStyle,
  kind: MapLayerKind,
  palette: MapPalette,
): string {
  return palette.colors[resolveMapColorRole(style, kind)];
}

function layersForDocumentLayer(
  layer: MapLayer,
  style: MapStyle,
  palette: MapPalette,
  visibility: Readonly<Record<string, boolean>> | undefined,
): readonly MapStyleLayer[] {
  const source = mapSourceId(layer.id);
  const layout = { visibility: visibilityOf(layer, visibility) };
  const color = colorOf(style, layer.kind, palette);

  switch (layer.kind) {
    case 'region':
      return [
        {
          id: mapFillLayerId(layer.id),
          type: 'fill',
          source,
          layout,
          paint: {
            'fill-color': color,
            'fill-opacity': style.region.opacity,
          },
        },
        {
          id: mapOutlineLayerId(layer.id),
          type: 'line',
          source,
          layout,
          paint: {
            'line-color': color,
            'line-width': style.region.strokeWidth,
            'line-opacity': 1,
          },
        },
      ];
    case 'path':
      return [
        {
          id: mapLineLayerId(layer.id),
          type: 'line',
          source,
          layout,
          paint: {
            'line-color': color,
            'line-width': style.path.strokeWidth,
            'line-opacity': style.path.opacity,
          },
        },
      ];
    case 'place':
      return [
        {
          id: mapCircleLayerId(layer.id),
          type: 'circle',
          source,
          layout,
          paint: {
            'circle-color': color,
            'circle-radius': 5,
            'circle-opacity': style.place.opacity,
            'circle-stroke-color': palette.raised,
            'circle-stroke-width': Math.max(1, style.place.strokeWidth),
          },
        },
      ];
  }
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
        features: featuresForLayer(document, layer),
      },
    };
    layers.push(
      ...layersForDocumentLayer(
        layer,
        style,
        palette,
        visibility,
      ),
    );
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
    const color = colorOf(style, layer.kind, palette);

    switch (layer.kind) {
      case 'region':
        updates.push(
          {
            layerId: mapFillLayerId(layer.id),
            property: 'fill-color',
            value: color,
          },
          {
            layerId: mapOutlineLayerId(layer.id),
            property: 'line-color',
            value: color,
          },
        );
        break;
      case 'path':
        updates.push({
          layerId: mapLineLayerId(layer.id),
          property: 'line-color',
          value: color,
        });
        break;
      case 'place':
        updates.push(
          {
            layerId: mapCircleLayerId(layer.id),
            property: 'circle-color',
            value: color,
          },
          {
            layerId: mapCircleLayerId(layer.id),
            property: 'circle-stroke-color',
            value: palette.raised,
          },
        );
        break;
    }
  }

  return updates;
}
