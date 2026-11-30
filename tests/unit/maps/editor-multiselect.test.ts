import { describe, expect, it } from 'vitest';

import type { MapPosition } from '@/shared/maps/document';
import type { MapViewport } from '@/renderer/maps/editor/projection';
import {
  featureGeometryOffsetDelta,
  featuresInBox,
  moveFeaturesByPixelDelta,
  pixelDeltaToDegrees,
  primarySelection,
  selectionAfterToggle,
} from '@/renderer/maps/editor/multiselect';
import { testDocument, testFeature, testLayer } from './editor-fixtures';

const project = (position: MapPosition) => ({
  x: position[0],
  y: position[1],
});

const viewport: MapViewport = {
  center: [0, 0],
  zoom: 10,
  width: 512,
  height: 512,
};

const document = testDocument(
  [
    testLayer('places', 'point'),
    testLayer('paths', 'path'),
    testLayer('locked', 'point', { locked: true }),
  ],
  [
    testFeature('near', 'places', { type: 'Point', coordinates: [10, 10] }),
    testFeature('middle', 'places', { type: 'Point', coordinates: [50, 50] }),
    testFeature('far', 'places', { type: 'Point', coordinates: [100, 80] }),
    testFeature('path-1', 'paths', {
      type: 'LineString',
      coordinates: [
        [0, 0],
        [100, 0],
      ],
    }),
    testFeature('locked-1', 'locked', {
      type: 'Point',
      coordinates: [20, 20],
    }),
  ],
);

describe('featuresInBox', () => {
  it('selecciona las features de la capa cuyo bbox intersecta', () => {
    expect(
      featuresInBox(
        document,
        'places',
        { x1: 0, y1: 0, x2: 60, y2: 60 },
        project,
      ),
    ).toEqual(['near', 'middle']);
  });

  it('normaliza la marquesina arrastrada en cualquier dirección', () => {
    expect(
      featuresInBox(
        document,
        'places',
        { x1: 60, y1: 60, x2: 0, y2: 0 },
        project,
      ),
    ).toEqual(['near', 'middle']);
  });

  it('solo mira la capa activa', () => {
    expect(
      featuresInBox(
        document,
        'places',
        { x1: 0, y1: 0, x2: 200, y2: 200 },
        project,
      ),
    ).toEqual(['near', 'middle', 'far']);
  });

  it('devuelve vacío con una capa oculta o inexistente', () => {
    const hidden = testDocument(
      [testLayer('places', 'point', { visible: false })],
      document.features.filter((feature) => feature.layerId === 'places'),
    );

    expect(
      featuresInBox(
        hidden,
        'places',
        { x1: 0, y1: 0, x2: 60, y2: 60 },
        project,
      ),
    ).toEqual([]);
    expect(
      featuresInBox(
        document,
        'missing',
        { x1: 0, y1: 0, x2: 60, y2: 60 },
        project,
      ),
    ).toEqual([]);
  });
});

describe('pixelDeltaToDegrees', () => {
  it('convierte un píxel en grados al zoom actual', () => {
    const [dLng, dLat] = pixelDeltaToDegrees(viewport, 1, 1);

    expect(dLng).toBeCloseTo(360 / 524_288, 9);
    expect(dLat).toBeCloseTo(-360 / 524_288, 9);
  });

  it('devuelve cero con un delta no finito', () => {
    expect(pixelDeltaToDegrees(viewport, Number.NaN, 0)).toEqual([0, 0]);
  });
});

describe('moveFeaturesByPixelDelta', () => {
  it('desplaza solo los IDs indicados', () => {
    const moved = moveFeaturesByPixelDelta(
      document,
      ['near'],
      { x: 1, y: 1 },
      viewport,
    );
    const near = moved.features.find((feature) => feature.id === 'near');
    const middle = moved.features.find((feature) => feature.id === 'middle');

    expect(near?.geometry.type).toBe('Point');
    if (near?.geometry.type === 'Point') {
      // El documento normaliza a siete decimales: 10 ± 0,0006866.
      expect(near.geometry.coordinates[0]).toBeCloseTo(10.0006866, 7);
      expect(near.geometry.coordinates[1]).toBeCloseTo(9.9993134, 7);
    }
    expect(middle).toBe(document.features[1]);
  });

  it('no mueve features de capas bloqueadas', () => {
    const moved = moveFeaturesByPixelDelta(
      document,
      ['locked-1'],
      { x: 10, y: 10 },
      viewport,
    );

    expect(moved).toBe(document);
  });

  it('ignora IDs que no existen', () => {
    expect(
      moveFeaturesByPixelDelta(document, ['missing'], { x: 4, y: 4 }, viewport),
    ).toBe(document);
  });
});

describe('selección múltiple', () => {
  it('añade y quita IDs con Shift+clic', () => {
    expect(selectionAfterToggle([], 'a')).toEqual(['a']);
    expect(selectionAfterToggle(['a'], 'b')).toEqual(['a', 'b']);
    expect(selectionAfterToggle(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('usa la última añadida como primaria', () => {
    expect(primarySelection([])).toBeNull();
    expect(primarySelection(['a'])).toBe('a');
    expect(primarySelection(['a', 'b'])).toBe('b');
  });
});

describe('featureGeometryOffsetDelta', () => {
  it('calcula el delta de la geometría primaria antes y después', () => {
    const before = document.features.find(
      (feature) => feature.id === 'near',
    )!.geometry;
    const after = {
      type: 'Point' as const,
      coordinates: [12.5, 8.25] as const,
    };

    expect(featureGeometryOffsetDelta(before, after)).toEqual([2.5, -1.75]);
  });

  it('usa el primer vértice en líneas y polígonos y tolera nulos', () => {
    const line = {
      type: 'LineString' as const,
      coordinates: [
        [0, 0],
        [4, 4],
      ] as const,
    };
    const moved = {
      type: 'LineString' as const,
      coordinates: [
        [1, 2],
        [5, 6],
      ] as const,
    };

    expect(featureGeometryOffsetDelta(line, moved)).toEqual([1, 2]);
    expect(featureGeometryOffsetDelta(null, line)).toBeNull();
    expect(featureGeometryOffsetDelta(line, null)).toBeNull();
  });
});
