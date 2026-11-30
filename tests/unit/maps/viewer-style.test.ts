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
  version: 3,
  layers: [
    {
      id: 'regions',
      name: 'Regiones',
      kind: 'region',
      visible: true,
      locked: false,
      style: { fill: null, stroke: null, width: null, opacity: null },
    },
    {
      id: 'paths',
      name: 'Caminos',
      kind: 'path',
      visible: true,
      locked: false,
      style: { fill: null, stroke: null, width: null, opacity: null },
    },
    {
      id: 'places',
      name: 'Lugares',
      kind: 'point',
      visible: true,
      locked: false,
      style: { fill: null, stroke: null, width: null, opacity: null },
    },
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
  it('crea una fuente por capa y subcapas filtradas por geometría', () => {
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
    expect(spec.layers).toHaveLength(1 + document.layers.length * 3);

    const fill = spec.layers.find(
      (layer) => layer.id === 'wc-map-layer-regions-fill',
    );
    const line = spec.layers.find(
      (layer) => layer.id === 'wc-map-layer-regions-line',
    );
    const circle = spec.layers.find(
      (layer) => layer.id === 'wc-map-layer-regions-circle',
    );

    expect(fill?.filter).toEqual(['==', ['geometry-type'], 'Polygon']);
    expect(line?.filter).toEqual([
      'in',
      ['geometry-type'],
      ['literal', ['Polygon', 'LineString']],
    ]);
    expect(circle?.filter).toEqual(['==', ['geometry-type'], 'Point']);
    expect(JSON.stringify(spec)).not.toContain('http');
    expect(JSON.stringify(spec)).not.toContain('glyphs');
    expect(JSON.stringify(spec)).not.toContain('sprite');
  });

  it('respeta la visibilidad de la sesión en las tres subcapas', () => {
    const spec = buildMapStyle(document, style, MAP_PALETTE_FALLBACK, {
      regions: false,
      paths: true,
      places: true,
    });

    for (const suffix of ['fill', 'line', 'circle']) {
      const layer = spec.layers.find(
        (entry) => entry.id === `wc-map-layer-regions-${suffix}`,
      );

      expect(layer?.layout?.visibility).toBe('none');
    }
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
          update.property === 'line-color' &&
          update.value === MAP_PALETTE_FALLBACK.colors.ochre,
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

  it('devuelve los ids de MapLibre de cada capa lógica', () => {
    for (const layer of document.layers) {
      expect(mapLayerIdsFor(layer)).toEqual([
        `wc-map-layer-${layer.id}-fill`,
        `wc-map-layer-${layer.id}-line`,
        `wc-map-layer-${layer.id}-circle`,
      ]);
    }
  });
});
