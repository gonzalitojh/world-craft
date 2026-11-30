import { describe, expect, it } from 'vitest';

import type { MapViewport } from '@/renderer/maps/editor/projection';
import {
  canAddPointTool,
  editPointCoordinatesInDocument,
  MAP_ENTER_ADDS_POINT_TOOL,
  nextFeatureId,
  nudgeSelectionInDocument,
} from '@/renderer/maps/editor/keyboard-edit';
import { testDocument, testFeature, testLayer } from './editor-fixtures';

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
    testLayer('empty', 'point'),
  ],
  [
    testFeature('p1', 'places', { type: 'Point', coordinates: [0, 0] }),
    testFeature('p2', 'places', { type: 'Point', coordinates: [1, 1] }),
    testFeature('p3', 'places', { type: 'Point', coordinates: [2, 2] }),
    testFeature('line-1', 'paths', {
      type: 'LineString',
      coordinates: [
        [0, 0],
        [1, 1],
      ],
    }),
    testFeature('locked-1', 'locked', {
      type: 'Point',
      coordinates: [0, 0],
    }),
  ],
);

describe('nextFeatureId', () => {
  it('cicla los elementos de la capa activa', () => {
    expect(nextFeatureId(document, 'places', 'p3', 'next')).toBe('p1');
    expect(nextFeatureId(document, 'places', 'p1', 'previous')).toBe('p3');
    expect(nextFeatureId(document, 'places', 'p1', 'next')).toBe('p2');
  });

  it('empieza por el primero o el último sin selección previa', () => {
    expect(nextFeatureId(document, 'places', null, 'next')).toBe('p1');
    expect(nextFeatureId(document, 'places', null, 'previous')).toBe('p3');
    expect(nextFeatureId(document, 'places', 'missing', 'next')).toBe('p1');
  });

  it('devuelve null para una capa sin elementos', () => {
    expect(nextFeatureId(document, 'empty', null, 'next')).toBeNull();
  });
});

describe('editPointCoordinatesInDocument', () => {
  it('actualiza las coordenadas de un punto normalizadas', () => {
    const result = editPointCoordinatesInDocument(
      document,
      'p2',
      [10.123456789, 20],
    );

    expect(result.ok).toBe(true);

    if (result.ok) {
      const feature = result.value.feature;

      expect(feature.geometry).toEqual({
        type: 'Point',
        coordinates: [10.1234568, 20],
      });
    }
  });

  it('rechaza líneas, capas bloqueadas y elementos inexistentes', () => {
    expect(editPointCoordinatesInDocument(document, 'line-1', [0, 0])).toEqual({
      ok: false,
      error: { code: 'invalid-geometry' },
    });
    expect(
      editPointCoordinatesInDocument(document, 'locked-1', [0, 0]),
    ).toEqual({ ok: false, error: { code: 'layer-locked' } });
    expect(editPointCoordinatesInDocument(document, 'missing', [0, 0])).toEqual(
      {
        ok: false,
        error: { code: 'not-found' },
      },
    );
  });
});

describe('nudgeSelectionInDocument', () => {
  it('mueve la selección un píxel', () => {
    const result = nudgeSelectionInDocument(
      document,
      ['p1'],
      { x: 1, y: 0 },
      viewport,
    );

    expect(result.ok).toBe(true);

    if (result.ok) {
      const feature = result.value.document.features.find(
        (entry) => entry.id === 'p1',
      );

      expect(feature?.geometry.type).toBe('Point');
      if (feature?.geometry.type === 'Point') {
        // El documento normaliza a siete decimales.
        expect(feature.geometry.coordinates[0]).toBeCloseTo(0.0006866, 7);
      }
    }
  });

  it('no mueve una capa bloqueada', () => {
    const result = nudgeSelectionInDocument(
      document,
      ['locked-1'],
      { x: 1, y: 0 },
      viewport,
    );

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.value.document).toBe(document);
    }
  });

  it('rechaza una selección vacía o desconocida', () => {
    expect(
      nudgeSelectionInDocument(document, [], { x: 1, y: 0 }, viewport),
    ).toEqual({ ok: false, error: { code: 'not-found' } });
    expect(
      nudgeSelectionInDocument(document, ['missing'], { x: 1, y: 0 }, viewport),
    ).toEqual({ ok: false, error: { code: 'not-found' } });
  });
});

describe('canAddPointTool', () => {
  it('solo deja añadir un punto con la herramienta Punto', () => {
    expect(MAP_ENTER_ADDS_POINT_TOOL).toBe('point');
    expect(canAddPointTool('point')).toBe(true);
    expect(canAddPointTool('select')).toBe(false);
    expect(canAddPointTool(null)).toBe(false);
    expect(canAddPointTool(undefined)).toBe(false);
  });
});
