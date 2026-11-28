import { describe, expect, it } from 'vitest';

import {
  computeFeatureBounds,
  isMapBounds,
  parseMapBoundsJson,
  serializeMapBounds,
  validateMapBounds,
} from '@/shared/maps/bounds';
import { createEmptyMapDocument } from '@/shared/maps/document';

describe('bounds del visor', () => {
  it('valida un encuadre y rellena zoom nulo', () => {
    const result = validateMapBounds({
      west: -10,
      south: -5,
      east: 10,
      north: 5,
    });

    expect(result).toEqual({
      ok: true,
      bounds: { west: -10, south: -5, east: 10, north: 5, zoom: null },
    });
    expect(isMapBounds(result.ok ? result.bounds : null)).toBe(true);
  });

  it('rechaza encuadres invertidos, fuera de rango o con campos extra', () => {
    for (const value of [
      { west: 10, south: 0, east: -10, north: 5 },
      { west: 0, south: 10, east: 5, north: -10 },
      { west: -181, south: 0, east: 0, north: 10 },
      { west: 0, south: -91, east: 5, north: 10 },
      { west: 0, south: 0, east: 5, north: 10, zoom: 30 },
      { west: 0, south: 0, east: 5, north: 10, extra: true },
      { west: 0, south: 0, east: 5 },
      null,
      'bounds',
    ]) {
      expect(validateMapBounds(value).ok).toBe(false);
    }
  });

  it('serializa y vuelve a leer', () => {
    const bounds = {
      west: -10.123456789,
      south: -5,
      east: 10,
      north: 5,
      zoom: 3.5,
    };
    const parsed = validateMapBounds(bounds);

    expect(parsed.ok).toBe(true);

    if (parsed.ok) {
      expect(parseMapBoundsJson(serializeMapBounds(parsed.bounds))).toEqual({
        ok: true,
        bounds: parsed.bounds,
      });
      expect(parsed.bounds.west).toBe(-10.1234568);
    }
  });

  it('calcula el bounding box de las capas visibles', () => {
    const document = {
      ...createEmptyMapDocument(),
      features: [
        {
          id: 'f1',
          layerId: 'places',
          geometry: { type: 'Point' as const, coordinates: [5, 6] as const },
          properties: {},
        },
        {
          id: 'f2',
          layerId: 'regions',
          geometry: {
            type: 'Polygon' as const,
            coordinates: [
              [
                [-2, -1] as const,
                [4, -1] as const,
                [4, 3] as const,
                [-2, -1] as const,
              ],
            ],
          },
          properties: {},
        },
      ],
    };

    expect(computeFeatureBounds(document)).toEqual({
      west: -2,
      south: -1,
      east: 5,
      north: 6,
      zoom: null,
    });

    expect(computeFeatureBounds(document, new Set(['places']))).toEqual({
      west: 5,
      south: 6,
      east: 5,
      north: 6,
      zoom: null,
    });

    expect(computeFeatureBounds(document, new Set(['paths']))).toBeNull();
  });
});
