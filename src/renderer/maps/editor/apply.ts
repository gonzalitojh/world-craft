/**
 * Ayudas puras del render diferencial del editor (#154).
 *
 * Reutiliza el estilo MapLibre del visor (`maps/style.ts`) y expone las piezas
 * que F4 aplica con `setData`/`addLayer` en vez de recrear el estilo entero:
 * fuentes por capa, subcapas filtradas por geometría en orden Z y actualizaciones
 * de color para el cambio de tema.
 *
 * La feature activa se excluye de su fuente para que Terra Draw no la duplique.
 *
 * **F4 usa `maps/editor-style.ts`**, que agrupa todas las capas visibles en una
 * única fuente GeoJSON con expresiones `match` por capa. Este módulo se mantiene
 * como variante por capa de #153 y sus pruebas siguen cubriéndolo.
 */
import type { MapDocument } from '../../../shared/maps/document';
import type { MapStyle } from '../../../shared/maps/style';
import type { MapPalette } from '../palette';
import {
  MAP_BACKGROUND_LAYER_ID,
  MAP_GEOMETRY_FILTERS,
  mapCircleLayerId,
  mapFeaturesForLayer,
  mapFillLayerId,
  mapLayerIdsFor,
  mapLineLayerId,
  mapPaintUpdates,
  mapSourceId,
  mapStyleLayersForLayer,
  type MapGeoJsonSource,
  type MapPaintUpdate,
  type MapStyleLayer,
} from '../style';

export {
  MAP_BACKGROUND_LAYER_ID,
  MAP_GEOMETRY_FILTERS,
  mapCircleLayerId,
  mapFillLayerId,
  mapLayerIdsFor,
  mapLineLayerId,
  mapSourceId,
};

/** Fuentes GeoJSON de todas las capas, en orden de pintado. */
export function sourcesForDocument(
  document: MapDocument,
  excludeFeatureId?: string,
): Readonly<Record<string, MapGeoJsonSource>> {
  const sources: Record<string, MapGeoJsonSource> = {};

  for (const layer of document.layers) {
    sources[mapSourceId(layer.id)] = {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: mapFeaturesForLayer(document, layer, excludeFeatureId),
      },
    };
  }

  return sources;
}

/** Subcapas de todas las capas, en orden Z (fondo → frente). */
export function layersForDocument(
  document: MapDocument,
  style: MapStyle,
  palette: MapPalette,
  visibility?: Readonly<Record<string, boolean>>,
): readonly MapStyleLayer[] {
  const layers: MapStyleLayer[] = [];

  for (const layer of document.layers) {
    layers.push(...mapStyleLayersForLayer(layer, style, palette, visibility));
  }

  return layers;
}

/** Actualizaciones de pintura para el cambio de tema sin recrear el mapa. */
export function paintUpdatesForDocument(
  document: MapDocument,
  style: MapStyle,
  palette: MapPalette,
): readonly MapPaintUpdate[] {
  return mapPaintUpdates(document, style, palette);
}

/** Orden Z de las capas del documento (índice 0 = fondo). */
export function layerOrderForDocument(
  document: MapDocument,
): readonly string[] {
  return document.layers.map((layer) => layer.id);
}
