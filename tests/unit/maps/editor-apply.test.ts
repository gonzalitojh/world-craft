import { describe, expect, it } from 'vitest';

import { createDefaultMapStyle } from '@/shared/maps/style';
import { MAP_PALETTE_FALLBACK } from '@/renderer/maps/palette';
import {
  layerOrderForDocument,
  layersForDocument,
  paintUpdatesForDocument,
  sourcesForDocument,
} from '@/renderer/maps/editor/apply';
import {
  sampleDocument,
  squareRing,
  testDocument,
  testFeature,
  testLayer,
} from './editor-fixtures';

describe('render diferencial del editor', () => {
  it('crea una fuente por capa en orden de pintado', () => {
    const sources = sourcesForDocument(sampleDocument());

    expect(Object.keys(sources)).toEqual([
      'wc-map-source-regions',
      'wc-map-source-paths',
      'wc-map-source-places',
    ]);
    expect(sources['wc-map-source-regions']?.data.features).toHaveLength(1);
    expect(layerOrderForDocument(sampleDocument())).toEqual([
      'regions',
      'paths',
      'places',
    ]);
  });

  it('mantiene juntas las geometrías mezcladas de una capa', () => {
    const mixed = testDocument(
      [testLayer('mixed', 'region')],
      [
        testFeature('polygon', 'mixed', {
          type: 'Polygon',
          coordinates: [squareRing()],
        }),
        testFeature('line', 'mixed', {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        }),
        testFeature('point', 'mixed', {
          type: 'Point',
          coordinates: [0.5, 0.5],
        }),
      ],
    );
    const sources = sourcesForDocument(mixed);
    const features = sources['wc-map-source-mixed']?.data.features ?? [];

    expect(features.map((feature) => feature.geometry.type)).toEqual([
      'Polygon',
      'LineString',
      'Point',
    ]);
  });

  it('excluye de la fuente la feature que Terra Draw está editando', () => {
    const sources = sourcesForDocument(sampleDocument(), 'region-1');

    expect(sources['wc-map-source-regions']?.data.features).toHaveLength(0);
    expect(sources['wc-map-source-paths']?.data.features).toHaveLength(1);
    expect(
      sourcesForDocument(sampleDocument(), 'missing')['wc-map-source-regions']
        ?.data.features,
    ).toHaveLength(1);
  });

  it('pinta tres subcapas filtradas por geometría por capa, con visibilidad', () => {
    const layers = layersForDocument(
      sampleDocument(),
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      { paths: false },
    );

    expect(layers.map((layer) => layer.id)).toEqual([
      'wc-map-layer-regions-fill',
      'wc-map-layer-regions-line',
      'wc-map-layer-regions-circle',
      'wc-map-layer-paths-fill',
      'wc-map-layer-paths-line',
      'wc-map-layer-paths-circle',
      'wc-map-layer-places-fill',
      'wc-map-layer-places-line',
      'wc-map-layer-places-circle',
    ]);
    expect(layers.every((layer) => layer.type !== 'background')).toBe(true);
    expect(
      layers.find((layer) => layer.id === 'wc-map-layer-regions-fill')?.filter,
    ).toEqual(['==', ['geometry-type'], 'Polygon']);
    expect(
      layers.find((layer) => layer.id === 'wc-map-layer-paths-line')?.filter,
    ).toEqual([
      'in',
      ['geometry-type'],
      ['literal', ['Polygon', 'LineString']],
    ]);
    expect(
      layers.find((layer) => layer.id === 'wc-map-layer-paths-fill')?.layout
        ?.visibility,
    ).toBe('none');
    expect(
      layers.find((layer) => layer.id === 'wc-map-layer-places-circle')?.layout
        ?.visibility,
    ).toBe('visible');
  });

  it('reutiliza las actualizaciones de pintura del visor', () => {
    const updates = paintUpdatesForDocument(
      sampleDocument(),
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
    );

    expect(updates[0]).toMatchObject({
      layerId: 'wc-map-background',
      property: 'background-color',
      value: MAP_PALETTE_FALLBACK.background,
    });
    expect(
      updates.filter(
        (update) => update.layerId === 'wc-map-layer-regions-fill',
      ),
    ).toEqual([
      {
        layerId: 'wc-map-layer-regions-fill',
        property: 'fill-color',
        value: MAP_PALETTE_FALLBACK.colors.moss,
      },
    ]);
  });
});
