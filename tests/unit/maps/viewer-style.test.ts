import { describe, expect, it } from 'vitest';

import type { MapDocument } from '@/shared/maps/document';
import { createDefaultMapStyle } from '@/shared/maps/style';
import { MAP_PALETTE_FALLBACK } from '@/renderer/maps/palette';
import {
  MAP_BACKGROUND_LAYER_ID,
  buildMapStyle,
  mapLayerIdsFor,
  mapPaintUpdates,
} from '@/renderer/maps/style';

const document: MapDocument = {
  format: 'world-craft-map',
  version: 1,
  layers: [
    { id: 'regions', name: 'Regiones', kind: 'region', visible: true },
    { id: 'paths', name: 'Caminos', kind: 'path', visible: true },
    { id: 'places', name: 'Lugares', kind: 'place', visible: true },
  ],
  features: [
    {
      id: 'f1',
      layerId: 'regions',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
      properties: {},
    },
    {
      id: 'f2',
      layerId: 'paths',
      geometry: {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      },
      properties: {},
    },
    {
      id: 'f3',
      layerId: 'places',
      geometry: { type: 'Point', coordinates: [0.5, 0.5] },
      properties: { name: 'Puerto' },
    },
  ],
};

const style = createDefaultMapStyle();

describe('estilo MapLibre del visor', () => {
  it('crea una fuente por capa y un estilo inline sin recursos remotos', () => {
    const spec = buildMapStyle(document, style, MAP_PALETTE_FALLBACK);

    expect(spec.version).toBe(8);
    expect(Object.keys(spec.sources)).toEqual([
      'wc-map-source-regions',
      'wc-map-source-paths',
      'wc-map-source-places',
    ]);
    expect(spec.sources['wc-map-source-regions']?.data.features).toHaveLength(
      1,
    );
    expect(spec.sources['wc-map-source-paths']?.data.features).toHaveLength(1);
    expect(spec.sources['wc-map-source-places']?.data.features).toHaveLength(1);
    expect(spec.layers[0]).toEqual({
      id: MAP_BACKGROUND_LAYER_ID,
      type: 'background',
      paint: { 'background-color': MAP_PALETTE_FALLBACK.background },
    });
    expect(JSON.stringify(spec)).not.toContain('http');
    expect(JSON.stringify(spec)).not.toContain('glyphs');
    expect(JSON.stringify(spec)).not.toContain('sprite');
  });

  it('respeta la visibilidad de la sesión con layout.visibility', () => {
    const spec = buildMapStyle(document, style, MAP_PALETTE_FALLBACK, {
      regions: false,
      paths: true,
      places: true,
    });
    const fill = spec.layers.find(
      (layer) => layer.id === 'wc-map-layer-regions-fill',
    );
    const line = spec.layers.find(
      (layer) => layer.id === 'wc-map-layer-regions-outline',
    );

    expect(fill?.layout?.visibility).toBe('none');
    expect(line?.layout?.visibility).toBe('none');
  });

  it('expone las actualizaciones de color para el cambio de tema', () => {
    const updates = mapPaintUpdates(document, style, MAP_PALETTE_FALLBACK);

    expect(updates[0]).toEqual({
      layerId: MAP_BACKGROUND_LAYER_ID,
      property: 'background-color',
      value: MAP_PALETTE_FALLBACK.background,
    });
    expect(
      updates.some(
        (update) =>
          update.layerId === 'wc-map-layer-regions-fill' &&
          update.property === 'fill-color' &&
          update.value === MAP_PALETTE_FALLBACK.colors.moss,
      ),
    ).toBe(true);
    expect(
      updates.some(
        (update) =>
          update.layerId === 'wc-map-layer-paths-line' &&
          update.property === 'line-color',
      ),
    ).toBe(true);
    expect(
      updates.some(
        (update) =>
          update.layerId === 'wc-map-layer-places-circle' &&
          update.property === 'circle-stroke-color',
      ),
    ).toBe(true);
  });

  it('devuelve los ids de MapLibre de cada tipo de capa', () => {
    expect(mapLayerIdsFor(document.layers[0]!)).toEqual([
      'wc-map-layer-regions-fill',
      'wc-map-layer-regions-outline',
    ]);
    expect(mapLayerIdsFor(document.layers[1]!)).toEqual([
      'wc-map-layer-paths-line',
    ]);
    expect(mapLayerIdsFor(document.layers[2]!)).toEqual([
      'wc-map-layer-places-circle',
    ]);
  });
});
