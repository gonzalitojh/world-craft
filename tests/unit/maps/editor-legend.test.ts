import { describe, expect, it } from 'vitest';

import { createDefaultMapStyle } from '@/shared/maps/style';
import {
  buildLegendEntries,
  MAP_LEGEND_DEFAULT_MAX_ROWS,
  overlayLegendRows,
} from '@/renderer/maps/editor/legend';
import { testDocument, testFeature, testLayer } from './editor-fixtures';

const document = testDocument(
  [
    testLayer('regions', 'region', { name: 'Regiones' }),
    testLayer('paths', 'path', { name: 'Caminos', visible: false }),
    testLayer('places', 'point', { name: 'Lugares' }),
    testLayer('empty', 'region', { name: 'Vacía' }),
  ],
  [
    testFeature('region-1', 'regions', {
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
    testFeature('path-1', 'paths', {
      type: 'LineString',
      coordinates: [
        [0, 0],
        [1, 1],
      ],
    }),
    testFeature('place-1', 'places', { type: 'Point', coordinates: [1, 1] }),
    testFeature('place-2', 'places', { type: 'Point', coordinates: [2, 2] }),
  ],
);

describe('buildLegendEntries', () => {
  it('lista las capas visibles con elementos de frente a fondo', () => {
    const entries = buildLegendEntries(
      document,
      ['regions', 'paths', 'places', 'empty'],
      createDefaultMapStyle(),
    );

    expect(entries).toEqual([
      { layerId: 'places', name: 'Lugares', role: 'prussian', count: 2 },
      { layerId: 'regions', name: 'Regiones', role: 'moss', count: 1 },
    ]);
  });

  it('respeta el estilo de capa resuelto', () => {
    const styled = testDocument(
      [
        testLayer('regions', 'region', {
          name: 'Regiones',
          style: { fill: 'danger', stroke: null, width: null, opacity: null },
        }),
      ],
      [
        testFeature('region-1', 'regions', {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [2, 0],
              [2, 2],
              [0, 0],
            ],
          ],
        }),
      ],
    );

    const entries = buildLegendEntries(
      styled,
      ['regions'],
      createDefaultMapStyle(),
    );

    expect(entries).toEqual([
      { layerId: 'regions', name: 'Regiones', role: 'danger', count: 1 },
    ]);
  });

  it('no lista capas ocultas, sin elementos ni fuera de la lista visible', () => {
    expect(
      buildLegendEntries(document, ['places'], createDefaultMapStyle()),
    ).toEqual([
      { layerId: 'places', name: 'Lugares', role: 'prussian', count: 2 },
    ]);
  });
});

describe('overlayLegendRows', () => {
  const entries = Array.from({ length: 9 }, (_, index) => ({
    layerId: `layer-${index}`,
    name: `Capa ${index}`,
    role: 'moss' as const,
    count: 1,
  }));

  it('limita las filas visibles y cuenta las ocultas', () => {
    const overlay = overlayLegendRows(entries);

    expect(overlay.rows).toHaveLength(MAP_LEGEND_DEFAULT_MAX_ROWS);
    expect(overlay.hiddenCount).toBe(3);
  });

  it('acepta un tope explícito sin truncar la exportación', () => {
    const overlay = overlayLegendRows(entries, 3);

    expect(overlay.rows.map((row) => row.layerId)).toEqual([
      'layer-0',
      'layer-1',
      'layer-2',
    ]);
    expect(overlay.hiddenCount).toBe(6);
  });

  it('no oculta nada cuando caben todas las filas', () => {
    const overlay = overlayLegendRows(entries.slice(0, 2));

    expect(overlay.rows).toHaveLength(2);
    expect(overlay.hiddenCount).toBe(0);
  });
});
