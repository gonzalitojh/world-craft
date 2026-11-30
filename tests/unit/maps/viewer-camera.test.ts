import { describe, expect, it } from 'vitest';

import type { MapBounds } from '@/shared/maps/bounds';
import type { MapDocument } from '@/shared/maps/document';
import {
  computeVisibleFeatureBounds,
  MAP_NEUTRAL_CAMERA,
  resolveInitialCamera,
} from '@/renderer/maps/camera';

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
        id: 'places',
        name: 'Lugares',
        kind: 'point',
        visible: false,
        locked: false,
        style: { fill: null, stroke: null, width: null, opacity: null },
      },
    ],
    features: [
      {
        id: 'region',
        layerId: 'regions',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-10, -5],
              [10, -5],
              [10, 5],
              [-10, -5],
            ],
          ],
        },
        properties: {},
      },
      {
        id: 'place',
        layerId: 'places',
        geometry: { type: 'Point', coordinates: [50, 50] },
        properties: {},
      },
    ],
  };
}

describe('cámara inicial del visor', () => {
  it('prioriza el encuadre persistido sobre las features', () => {
    const bounds: MapBounds = {
      west: -1,
      south: -2,
      east: 3,
      north: 4,
      zoom: 5,
    };

    expect(resolveInitialCamera(makeDocument(), bounds)).toEqual({
      kind: 'fit',
      bounds,
    });
  });

  it('calcula el bounding box solo de las capas visibles', () => {
    const document = makeDocument();
    const bounds = computeVisibleFeatureBounds(document);

    expect(bounds).toMatchObject({
      west: -10,
      south: -5,
      east: 10,
      north: 5,
    });
  });

  it('respeta la visibilidad de la sesión', () => {
    expect(
      computeVisibleFeatureBounds(makeDocument(), { regions: false }),
    ).toBeNull();
  });

  it('cae en la cámara neutra sin bounds ni features visibles', () => {
    expect(
      resolveInitialCamera(makeDocument(), null, { regions: false }),
    ).toEqual({
      kind: 'neutral',
      center: MAP_NEUTRAL_CAMERA.center,
      zoom: MAP_NEUTRAL_CAMERA.zoom,
    });
    expect(resolveInitialCamera(null, null)).toMatchObject({ kind: 'neutral' });
  });
});
