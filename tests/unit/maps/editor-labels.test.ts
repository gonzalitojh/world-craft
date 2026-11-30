import { describe, expect, it } from 'vitest';

import type { MapDocument, MapPosition } from '@/shared/maps/document';
import {
  labelAnchorPosition,
  labelHaloWidth,
  MAP_LABEL_LINE_OFFSET_PX,
  MAP_LABEL_POINT_OFFSET_PX,
  projectLabels,
} from '@/renderer/maps/editor/labels';
import { testDocument, testFeature, testLayer } from './editor-fixtures';

const project = (position: MapPosition) => ({
  x: position[0] * 10,
  y: position[1] * 10,
});

function labelled(
  document: MapDocument,
  featureId: string,
  label: { text: string; size: number; color: null | 'moss'; halo: boolean },
): MapDocument {
  return {
    ...document,
    features: document.features.map((feature) =>
      feature.id === featureId ? { ...feature, label } : feature,
    ),
  };
}

describe('labelAnchorPosition', () => {
  it('ancla un punto en su coordenada', () => {
    expect(
      labelAnchorPosition({ type: 'Point', coordinates: [10.5, 42.25] }),
    ).toEqual([10.5, 42.25]);
  });

  it('ancla una línea en su punto medio por longitud', () => {
    expect(
      labelAnchorPosition({
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 0],
        ],
      }),
    ).toEqual([0.5, 0]);
  });

  it('interpola el punto medio entre vértices con longitudes distintas', () => {
    expect(
      labelAnchorPosition({
        type: 'LineString',
        coordinates: [
          [0, 0],
          [0, 1],
          [0, 3],
        ],
      }),
    ).toEqual([0, 1.5]);
  });

  it('ancla un polígono en el centroide del anillo exterior', () => {
    expect(
      labelAnchorPosition({
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 2],
            [0, 0],
          ],
        ],
      }),
    ).toEqual([1, 1]);
  });

  it('no mueve el centroide por los agujeros', () => {
    expect(
      labelAnchorPosition({
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 4],
            [0, 0],
          ],
          [
            [1, 1],
            [2, 1],
            [2, 2],
            [1, 2],
            [1, 1],
          ],
        ],
      }),
    ).toEqual([2, 2]);
  });

  it('devuelve null para geometrías no válidas', () => {
    expect(
      labelAnchorPosition({ type: 'LineString', coordinates: [[0, 0]] }),
    ).toBeNull();
    expect(
      labelAnchorPosition({
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 1],
            [2, 2],
            [0, 0],
          ],
        ],
      }),
    ).toBeNull();
    expect(
      labelAnchorPosition({ type: 'Point', coordinates: [Number.NaN, 0] }),
    ).toBeNull();
  });
});

describe('projectLabels', () => {
  const document = labelled(
    labelled(
      labelled(
        testDocument(
          [
            testLayer('regions', 'region'),
            testLayer('paths', 'path'),
            testLayer('places', 'point', { visible: false }),
          ],
          [
            testFeature('place-hidden', 'places', {
              type: 'Point',
              coordinates: [5, 5],
            }),
            testFeature('path-1', 'paths', {
              type: 'LineString',
              coordinates: [
                [0, 0],
                [10, 0],
              ],
            }),
            testFeature('region-1', 'regions', {
              type: 'Polygon',
              coordinates: [
                [
                  [0, 0],
                  [10, 0],
                  [10, 10],
                  [0, 10],
                  [0, 0],
                ],
              ],
            }),
            testFeature('region-2', 'regions', {
              type: 'Polygon',
              coordinates: [
                [
                  [0, 0],
                  [1, 0],
                  [1, 1],
                  [0, 0],
                ],
              ],
            }),
          ],
        ),
        'place-hidden',
        { text: 'Oculta', size: 14, color: null, halo: true },
      ),
      'path-1',
      { text: '  Camino   Norte ', size: 16, color: 'moss', halo: false },
    ),
    'region-1',
    { text: 'Región', size: 20, color: null, halo: true },
  );

  it('proyecta etiquetas visibles, normaliza el texto y aplica el offset', () => {
    const labels = projectLabels(document, ['regions', 'paths'], project);

    expect(labels).toEqual([
      {
        featureId: 'path-1',
        layerId: 'paths',
        text: 'Camino Norte',
        size: 16,
        color: 'moss',
        halo: false,
        x: 50,
        y: 0 - MAP_LABEL_LINE_OFFSET_PX,
      },
      {
        featureId: 'region-1',
        layerId: 'regions',
        text: 'Región',
        size: 20,
        color: 'ink',
        halo: true,
        x: 50,
        y: 50,
      },
    ]);
  });

  it('excluye capas ocultas, etiquetas vacías y features sin etiqueta', () => {
    const labels = projectLabels(document, ['regions'], project);

    expect(labels.map((label) => label.featureId)).toEqual(['region-1']);
  });

  it('no pinta etiquetas cuyo ancla cae fuera del viewport', () => {
    const points = testDocument(
      [testLayer('places', 'point')],
      [
        testFeature('inside', 'places', { type: 'Point', coordinates: [1, 1] }),
        testFeature('outside', 'places', {
          type: 'Point',
          coordinates: [9, 9],
        }),
      ],
    );
    const withLabels = labelled(
      labelled(points, 'inside', {
        text: 'Dentro',
        size: 12,
        color: null,
        halo: false,
      }),
      'outside',
      { text: 'Fuera', size: 12, color: null, halo: false },
    );

    const labels = projectLabels(withLabels, ['places'], project, {
      width: 50,
      height: 50,
    });

    expect(labels.map((label) => label.featureId)).toEqual(['inside']);
  });

  it('aplica el offset de punto sobre su ancla', () => {
    const points = labelled(
      testDocument(
        [testLayer('places', 'point')],
        [
          testFeature('place-1', 'places', {
            type: 'Point',
            coordinates: [5, 5],
          }),
        ],
      ),
      'place-1',
      { text: 'Puerto', size: 18, color: null, halo: true },
    );

    const [label] = projectLabels(points, ['places'], project);

    expect(label?.x).toBe(50);
    expect(label?.y).toBe(50 - MAP_LABEL_POINT_OFFSET_PX);
  });
});

describe('labelHaloWidth', () => {
  it('usa un halo fino con la regla del diseño', () => {
    expect(labelHaloWidth(18, false)).toBe(1);
    expect(labelHaloWidth(8, false)).toBe(1);
    expect(labelHaloWidth(48, false)).toBe(4);
  });

  it('usa un halo reforzado con la regla del diseño', () => {
    expect(labelHaloWidth(18, true)).toBe(4);
    expect(labelHaloWidth(8, true)).toBe(2);
    expect(labelHaloWidth(48, true)).toBe(11);
  });

  it('acota tamaños fuera de rango', () => {
    expect(labelHaloWidth(Number.NaN, false)).toBe(1);
    expect(labelHaloWidth(1_000, true)).toBe(11);
  });
});
