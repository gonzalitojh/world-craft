import { describe, expect, it } from 'vitest';

import type { MapDocument } from '@/shared/maps/document';
import {
  countFeaturesByLayer,
  hasAnyFeatures,
  hasVisibleFeatures,
  initialLayerVisibility,
  totalLayerCount,
  visibleFeatureCount,
  visibleLayerCount,
} from '@/renderer/maps/layers';

function makeDocument(): MapDocument {
  return {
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
        visible: false,
        locked: true,
        style: { fill: null, stroke: null, width: null, opacity: null },
      },
    ],
    features: [
      {
        id: 'a',
        layerId: 'regions',
        geometry: { type: 'Point', coordinates: [0, 0] },
        properties: {},
      },
      {
        id: 'b',
        layerId: 'regions',
        geometry: { type: 'Point', coordinates: [1, 1] },
        properties: {},
      },
      {
        id: 'c',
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
    ],
  };
}

describe('ayudas de capas del visor', () => {
  it('parte de la visibilidad del documento y cuenta features por capa', () => {
    const document = makeDocument();

    expect(initialLayerVisibility(document)).toEqual({
      regions: true,
      paths: false,
    });
    expect(countFeaturesByLayer(document)).toEqual({ regions: 2, paths: 1 });
    expect(totalLayerCount(document)).toBe(2);
  });

  it('calcula capas y features visibles con la visibilidad de sesión', () => {
    const document = makeDocument();

    expect(visibleLayerCount(document, { regions: true, paths: true })).toBe(2);
    expect(visibleLayerCount(document, { regions: true, paths: false })).toBe(
      1,
    );
    expect(visibleFeatureCount(document, { regions: true, paths: false })).toBe(
      2,
    );
    expect(hasVisibleFeatures(document, { regions: false, paths: false })).toBe(
      false,
    );
    expect(hasAnyFeatures(document)).toBe(true);
  });
});
