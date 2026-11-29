import { describe, expect, it } from 'vitest';

import { MAP_PALETTE_FALLBACK } from '@/renderer/maps/palette';
import type { MapPalette } from '@/renderer/maps/palette';
import { createDefaultMapStyle } from '@/shared/maps/style';
import {
  MAP_EDITOR_BACKGROUND_LAYER_ID,
  MAP_EDITOR_CIRCLE_LAYER_ID,
  MAP_EDITOR_FEATURE_ID_PROPERTY,
  MAP_EDITOR_FEATURE_LAYER_PROPERTY,
  MAP_EDITOR_FILL_FILTER,
  MAP_EDITOR_FILL_LAYER_ID,
  MAP_EDITOR_LINE_FILTER,
  MAP_EDITOR_LINE_LAYER_ID,
  MAP_EDITOR_POINT_FILTER,
  MAP_EDITOR_SELECTION_HALO_LAYER_ID,
  MAP_EDITOR_SELECTION_LINE_LAYER_ID,
  MAP_EDITOR_SELECTION_POINT_LAYER_ID,
  MAP_EDITOR_SELECTION_SOURCE_ID,
  MAP_EDITOR_SOURCE_ID,
  mapEditorFeatureCollection,
  mapEditorFeatures,
  mapEditorPaintUpdates,
  mapEditorSelectionCollection,
  mapEditorSelectionLayers,
  mapEditorStyleLayers,
  mapEditorStyleSpec,
  mapEditorVisibleLayerIds,
} from '@/renderer/maps/editor-style';
import type { MapFeatureSelection } from '@/renderer/maps/editor/selection';
import {
  sampleDocument,
  squareRing,
  testDocument,
  testFeature,
  testLayer,
} from './editor-fixtures';

function matchEntries(expression: unknown): readonly string[] {
  if (!Array.isArray(expression)) {
    return [];
  }

  expect(expression[0]).toBe('match');

  const entries: string[] = [];

  for (let index = 2; index < expression.length - 1; index += 2) {
    entries.push(String(expression[index]));
  }

  return entries;
}

function matchValueFor(expression: unknown, layerId: string): unknown {
  if (!Array.isArray(expression)) {
    return undefined;
  }

  for (let index = 2; index < expression.length - 1; index += 2) {
    if (expression[index] === layerId) {
      return expression[index + 1];
    }
  }

  return expression[expression.length - 1];
}

function paintFor(
  document: ReturnType<typeof sampleDocument>,
  layerId: string,
): Readonly<Record<string, unknown>> | undefined {
  return mapEditorStyleLayers(
    document,
    createDefaultMapStyle(),
    MAP_PALETTE_FALLBACK,
  ).find((layer) => layer.id === layerId)?.paint;
}

describe('estilo del editor de mapas', () => {
  it('usa una sola fuente con propiedades internas y tres capas', () => {
    const spec = mapEditorStyleSpec(
      sampleDocument(),
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
    );

    expect(Object.keys(spec.sources)).toEqual([MAP_EDITOR_SOURCE_ID]);
    expect(spec.layers.map((layer) => layer.id)).toEqual([
      MAP_EDITOR_BACKGROUND_LAYER_ID,
      MAP_EDITOR_FILL_LAYER_ID,
      MAP_EDITOR_LINE_LAYER_ID,
      MAP_EDITOR_CIRCLE_LAYER_ID,
    ]);
    expect(spec.layers[0]).toMatchObject({
      id: MAP_EDITOR_BACKGROUND_LAYER_ID,
      type: 'background',
    });

    const features = spec.sources[MAP_EDITOR_SOURCE_ID]?.data.features ?? [];

    expect(features).toHaveLength(3);
    expect(features[0]?.properties).toEqual({
      [MAP_EDITOR_FEATURE_ID_PROPERTY]: 'region-1',
      [MAP_EDITOR_FEATURE_LAYER_PROPERTY]: 'regions',
    });
  });

  it('no declara teselas, glifos ni sprites', () => {
    const spec = mapEditorStyleSpec(
      sampleDocument(),
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
    );

    expect('glyphs' in spec).toBe(false);
    expect('sprite' in spec).toBe(false);
  });

  it('mezcla geometrías y mantiene los filtros por tipo', () => {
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
    const layers = mapEditorStyleLayers(
      mixed,
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
    );

    expect(
      layers.find((layer) => layer.id === MAP_EDITOR_FILL_LAYER_ID)?.filter,
    ).toEqual(MAP_EDITOR_FILL_FILTER);
    expect(
      layers.find((layer) => layer.id === MAP_EDITOR_LINE_LAYER_ID)?.filter,
    ).toEqual(MAP_EDITOR_LINE_FILTER);
    expect(
      layers.find((layer) => layer.id === MAP_EDITOR_CIRCLE_LAYER_ID)?.filter,
    ).toEqual(MAP_EDITOR_POINT_FILTER);
    expect(mapEditorFeatures(mixed).map((feature) => feature.id)).toEqual([
      'polygon',
      'line',
      'point',
    ]);
  });

  it('excluye las capas ocultas del render y de la selección', () => {
    const document = testDocument(
      [
        testLayer('regions', 'region'),
        testLayer('paths', 'path', { visible: false }),
        testLayer('places', 'point'),
      ],
      [
        testFeature('region', 'regions', {
          type: 'Polygon',
          coordinates: [squareRing()],
        }),
        testFeature('path', 'paths', {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        }),
      ],
    );

    expect(mapEditorVisibleLayerIds(document)).toEqual(['regions', 'places']);
    expect(
      mapEditorFeatureCollection(document).features.map((f) => f.id),
    ).toEqual(['region']);

    const paint = paintFor(document, MAP_EDITOR_FILL_LAYER_ID);

    expect(matchEntries(paint?.['fill-color'])).toEqual(['regions', 'places']);
  });

  it('conserva el orden Z por capa y por orden de feature dentro de la capa', () => {
    const document = testDocument(
      [testLayer('back', 'region'), testLayer('front', 'region')],
      [
        testFeature('front-1', 'front', {
          type: 'Polygon',
          coordinates: [squareRing(1, [4, 0])],
        }),
        testFeature('back-1', 'back', {
          type: 'Polygon',
          coordinates: [squareRing(1, [0, 0])],
        }),
        testFeature('back-2', 'back', {
          type: 'Polygon',
          coordinates: [squareRing(1, [2, 0])],
        }),
      ],
    );

    expect(mapEditorFeatures(document).map((feature) => feature.id)).toEqual([
      'back-1',
      'back-2',
      'front-1',
    ]);
  });

  it('excluye la feature activa y la restaura al cerrar el borrador', () => {
    const document = sampleDocument();
    const withoutActive = mapEditorFeatureCollection(document, {
      excludeFeatureId: 'region-1',
    });

    expect(withoutActive.features.map((feature) => feature.id)).toEqual([
      'path-1',
      'place-1',
    ]);
    expect(
      mapEditorFeatureCollection(document).features.map(
        (feature) => feature.id,
      ),
    ).toContain('region-1');
    expect(
      mapEditorFeatureCollection(document, { excludeFeatureId: 'missing' })
        .features,
    ).toHaveLength(3);
  });

  it('resuelve relleno, borde, grosor y opacidad por capa con expresiones match', () => {
    const document = testDocument(
      [
        testLayer('regions', 'region', {
          style: { fill: 'danger', stroke: 'prussian', width: 4, opacity: 0.5 },
        }),
        testLayer('paths', 'path'),
      ],
      [],
    );
    const fill = paintFor(document, MAP_EDITOR_FILL_LAYER_ID);
    const line = paintFor(document, MAP_EDITOR_LINE_LAYER_ID);
    const circle = paintFor(document, MAP_EDITOR_CIRCLE_LAYER_ID);

    expect(fill?.['fill-color']).toEqual([
      'match',
      ['get', 'wcLayerId'],
      'regions',
      MAP_PALETTE_FALLBACK.colors.danger,
      'paths',
      MAP_PALETTE_FALLBACK.colors.ochre,
      MAP_PALETTE_FALLBACK.background,
    ]);
    expect(matchValueFor(fill?.['fill-opacity'], 'regions')).toBe(0.5);
    expect(matchValueFor(fill?.['fill-opacity'], 'paths')).toBe(0.9);
    expect(matchValueFor(line?.['line-color'], 'regions')).toBe(
      MAP_PALETTE_FALLBACK.colors.prussian,
    );
    expect(matchValueFor(line?.['line-width'], 'regions')).toBe(4);
    expect(matchValueFor(line?.['line-width'], 'paths')).toBe(2);
    expect(matchValueFor(circle?.['circle-stroke-width'], 'regions')).toBe(4);
    expect(matchValueFor(circle?.['circle-stroke-width'], 'paths')).toBe(2);
  });

  it('actualiza la pintura con un cambio de tema sin recrear el estilo', () => {
    const document = sampleDocument();
    const dark: MapPalette = {
      ...MAP_PALETTE_FALLBACK,
      background: '#0f1210',
      raised: '#222723',
      selection: '#9acbaf',
      colors: {
        moss: '#7fb99b',
        ochre: '#c9a860',
        prussian: '#9db4bf',
        danger: '#e0857f',
      },
    };
    const updates = mapEditorPaintUpdates(
      document,
      createDefaultMapStyle(),
      dark,
    );

    expect(updates[0]).toEqual({
      layerId: MAP_EDITOR_BACKGROUND_LAYER_ID,
      property: 'background-color',
      value: '#0f1210',
    });
    expect(
      updates.find(
        (update) =>
          update.layerId === MAP_EDITOR_FILL_LAYER_ID &&
          update.property === 'fill-color',
      )?.value,
    ).toEqual([
      'match',
      ['get', 'wcLayerId'],
      'regions',
      '#7fb99b',
      'paths',
      '#c9a860',
      'places',
      '#9db4bf',
      '#0f1210',
    ]);
  });

  it('reserva la paleta de selección para las capas bloqueadas', () => {
    const document = sampleDocument();
    const editableSelection: MapFeatureSelection = {
      featureId: 'region-1',
      layerId: 'regions',
      layerName: 'Regions',
      layerKind: 'region',
      geometry: {
        type: 'Polygon',
        coordinates: [squareRing()],
      },
      geometryKind: 'Polygon',
      visible: true,
      locked: false,
    };

    expect(mapEditorSelectionCollection(editableSelection).features).toEqual(
      [],
    );

    const lockedSelection: MapFeatureSelection = {
      ...editableSelection,
      locked: true,
    };
    const collection = mapEditorSelectionCollection(lockedSelection);

    expect(collection.features).toHaveLength(1);
    expect(collection.features[0]?.id).toBe('region-1');
    expect(
      mapEditorSelectionCollection({ ...lockedSelection, visible: false })
        .features,
    ).toEqual([]);
    expect(document.layers).toHaveLength(3);
  });

  it('pinta la selección con halo y línea de foco, discontinua si está bloqueada', () => {
    const layers = mapEditorSelectionLayers(MAP_PALETTE_FALLBACK);

    expect(layers.map((layer) => layer.id)).toEqual([
      MAP_EDITOR_SELECTION_HALO_LAYER_ID,
      MAP_EDITOR_SELECTION_LINE_LAYER_ID,
      MAP_EDITOR_SELECTION_POINT_LAYER_ID,
    ]);
    expect(
      layers.every((layer) => layer.source === MAP_EDITOR_SELECTION_SOURCE_ID),
    ).toBe(true);
    expect(layers[0]?.paint['line-color']).toBe(MAP_PALETTE_FALLBACK.raised);
    expect(layers[0]?.paint['line-width']).toBe(6);
    expect(layers[1]?.paint['line-color']).toBe(MAP_PALETTE_FALLBACK.selection);
    expect(layers[1]?.paint['line-width']).toBe(1.5);
    expect(layers[1]?.paint['line-dasharray']).toEqual([4, 3]);
    expect(layers[2]?.paint['circle-stroke-color']).toBe(
      MAP_PALETTE_FALLBACK.selection,
    );
  });
});
