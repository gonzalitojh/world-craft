import { describe, expect, it } from 'vitest';

import type { MapPosition } from '@/shared/maps/document';
import {
  countVertices,
  geometryKindOf,
  hasMapGeometryHoles,
  hitTest,
  isGeometryAllowedInLayer,
  isReadOnlyGeometry,
  layerKindForGeometry,
  normalizeDraftGeometry,
  offsetGeometry,
  projectMapGeometry,
  type MapHitTestCandidate,
  type MapProjectedGeometry,
} from '@/renderer/maps/editor/geometry';

const identity = (position: MapPosition) => ({
  x: position[0] * 100,
  y: position[1] * 100,
});

function candidate(
  featureId: string,
  layerIndex: number,
  featureIndex: number,
  geometry: MapProjectedGeometry,
  hidden = false,
): MapHitTestCandidate {
  return {
    featureId,
    layerId: `layer-${layerIndex}`,
    layerIndex,
    featureIndex,
    geometry,
    hidden,
  };
}

describe('normalizeDraftGeometry', () => {
  it('normaliza un punto a siete decimales y envuelve la longitud', () => {
    const result = normalizeDraftGeometry({
      type: 'Point',
      coordinates: [190.123456789, 91],
    });

    expect(result).toEqual({
      ok: true,
      geometry: { type: 'Point', coordinates: [-169.8765432, 90] },
    });
  });

  it('deduplica posiciones consecutivas de una línea', () => {
    const result = normalizeDraftGeometry({
      type: 'LineString',
      coordinates: [
        [0, 0],
        [0, 0],
        [1, 1],
        [1, 1],
        [2, 2],
      ],
    });

    expect(result.ok && result.geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [0, 0],
        [1, 1],
        [2, 2],
      ],
    });
  });

  it('rechaza una línea degenerada y las posiciones no finitas', () => {
    expect(
      normalizeDraftGeometry({
        type: 'LineString',
        coordinates: [
          [1, 1],
          [1, 1],
        ],
      }),
    ).toEqual({ ok: false, error: { code: 'degenerate' } });

    expect(
      normalizeDraftGeometry({
        type: 'LineString',
        coordinates: [
          [0, 0],
          [Number.NaN, 1],
        ],
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-geometry' } });
  });

  it('cierra anillos y quita el vértice de cierre repetido', () => {
    const result = normalizeDraftGeometry({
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
    });

    expect(result.ok && result.geometry).toEqual({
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
    });

    const unclosed = normalizeDraftGeometry({
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [2, 0],
          [2, 2],
        ],
      ],
    });

    expect(unclosed.ok && unclosed.geometry).toEqual({
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [2, 0],
          [2, 2],
          [0, 0],
        ],
      ],
    });
  });

  it('acepta agujeros y conserva el orden y el cierre de cada anillo', () => {
    const result = normalizeDraftGeometry({
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [4, 0],
          [4, 4],
          [0, 4],
        ],
        [
          [1, 1],
          [2, 1],
          [2, 2],
          [1, 2],
          [1, 1],
        ],
      ],
    });

    expect(result.ok && result.geometry).toEqual({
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
    });
  });

  it('rechaza un agujero degenerado y un exterior vacío', () => {
    expect(
      normalizeDraftGeometry({
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 0],
          ],
          [
            [1, 1],
            [2, 1],
            [1, 1],
          ],
        ],
      }),
    ).toEqual({ ok: false, error: { code: 'degenerate' } });

    expect(
      normalizeDraftGeometry({
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [0, 0],
          ],
        ],
      }),
    ).toEqual({ ok: false, error: { code: 'degenerate' } });

    expect(
      normalizeDraftGeometry({ type: 'Polygon', coordinates: [] }),
    ).toEqual({ ok: false, error: { code: 'invalid-geometry' } });
  });

  it('clasifica un polígono con agujeros como solo lectura', () => {
    const simple = {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [4, 0],
          [4, 4],
          [0, 4],
          [0, 0],
        ],
      ],
    } as const;
    const holed = {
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
          [1, 1],
        ],
      ],
    } as const;

    expect(hasMapGeometryHoles(simple)).toBe(false);
    expect(isReadOnlyGeometry(simple)).toBe(false);
    expect(hasMapGeometryHoles(holed)).toBe(true);
    expect(isReadOnlyGeometry(holed)).toBe(true);
    expect(
      isReadOnlyGeometry({ type: 'Point', coordinates: [0, 0] }),
    ).toBe(false);
  });

  it('rechaza tipos no admitidos y entradas que no son objetos', () => {
    expect(
      normalizeDraftGeometry({ type: 'MultiPolygon', coordinates: [] }),
    ).toEqual({ ok: false, error: { code: 'invalid-geometry' } });
    expect(normalizeDraftGeometry(null)).toEqual({
      ok: false,
      error: { code: 'invalid-geometry' },
    });
  });

  it('cuenta el cierre del anillo para el límite de vértices', () => {
    const ring = Array.from({ length: 10_000 }, (_, index) => [
      index / 100_000,
      0,
    ]) as (readonly [number, number])[];

    expect(
      normalizeDraftGeometry({ type: 'Polygon', coordinates: [ring] }),
    ).toEqual({ ok: false, error: { code: 'limit-vertices' } });
  });
});

describe('clasificación y medidas', () => {
  it('clasifica geometrías y familias de capa', () => {
    expect(geometryKindOf({ type: 'Point', coordinates: [0, 0] })).toBe(
      'Point',
    );
    expect(layerKindForGeometry('Point')).toBe('point');
    expect(layerKindForGeometry('LineString')).toBe('path');
    expect(layerKindForGeometry('Polygon')).toBe('region');
    expect(isGeometryAllowedInLayer('Polygon', 'region')).toBe(true);
    expect(isGeometryAllowedInLayer('Polygon', 'path')).toBe(false);
    expect(isGeometryAllowedInLayer('LineString', 'path')).toBe(true);
    expect(isGeometryAllowedInLayer('Point', 'point')).toBe(true);
    expect(isGeometryAllowedInLayer('Point', 'region')).toBe(false);
  });

  it('cuenta vértices sin repetir el cierre del anillo', () => {
    expect(countVertices({ type: 'Point', coordinates: [0, 0] })).toBe(1);
    expect(
      countVertices({
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
          [2, 2],
        ],
      }),
    ).toBe(3);
    expect(
      countVertices({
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
    ).toBe(4);
  });

  it('desplaza la geometría sin mutar la original', () => {
    const original = {
      type: 'Point',
      coordinates: [10, 20],
    } as const;
    const shifted = offsetGeometry(original, [1.5, -2]);

    expect(shifted).toEqual({ type: 'Point', coordinates: [11.5, 18] });
    expect(original.coordinates).toEqual([10, 20]);
  });

  it('proyecta una geometría completa con la función inyectada', () => {
    expect(
      projectMapGeometry(
        {
          type: 'LineString',
          coordinates: [
            [1, 2],
            [3, 4],
          ],
        },
        identity,
      ),
    ).toEqual({
      type: 'LineString',
      coordinates: [
        { x: 100, y: 200 },
        { x: 300, y: 400 },
      ],
    });
  });
});

describe('hitTest', () => {
  it('prefiere la capa superior y después la feature superior', () => {
    const bottom = candidate('bottom', 0, 0, {
      type: 'Polygon',
      coordinates: [
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
          { x: 0, y: 0 },
        ],
      ],
    });
    const topLayer = candidate('top-layer', 1, 0, {
      type: 'Point',
      coordinates: { x: 50, y: 50 },
    });
    const topFeature = candidate('top-feature', 1, 1, {
      type: 'Point',
      coordinates: { x: 50, y: 50 },
    });

    expect(
      hitTest([bottom, topLayer, topFeature], { x: 50, y: 50 })?.featureId,
    ).toBe('top-feature');
    expect(
      hitTest([bottom, topFeature, topLayer], { x: 50, y: 50 })?.featureId,
    ).toBe('top-feature');
  });

  it('descarta capas ocultas y conserva las bloqueadas', () => {
    const hidden = candidate(
      'hidden',
      2,
      0,
      { type: 'Point', coordinates: { x: 10, y: 10 } },
      true,
    );
    const locked = candidate('locked', 1, 0, {
      type: 'Point',
      coordinates: { x: 10, y: 10 },
    });

    expect(hitTest([hidden, locked], { x: 10, y: 10 })?.featureId).toBe(
      'locked',
    );
    expect(hitTest([hidden], { x: 10, y: 10 })).toBeNull();
  });

  it('usa una tolerancia de 6 px para puntos y líneas', () => {
    const point = candidate('point', 0, 0, {
      type: 'Point',
      coordinates: { x: 100, y: 100 },
    });
    const line = candidate('line', 0, 1, {
      type: 'LineString',
      coordinates: [
        { x: 0, y: 20 },
        { x: 200, y: 20 },
      ],
    });

    expect(hitTest([point], { x: 105, y: 100 })?.featureId).toBe('point');
    expect(hitTest([point], { x: 107, y: 100 })).toBeNull();
    expect(hitTest([line], { x: 50, y: 26 })?.featureId).toBe('line');
    expect(hitTest([line], { x: 50, y: 27 })).toBeNull();
  });

  it('usa punto-en-polígono para las áreas', () => {
    const polygon = candidate('polygon', 0, 0, {
      type: 'Polygon',
      coordinates: [
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
          { x: 0, y: 0 },
        ],
      ],
    });

    expect(hitTest([polygon], { x: 50, y: 50 })?.featureId).toBe('polygon');
    expect(hitTest([polygon], { x: 150, y: 50 })).toBeNull();
  });

  it('no selecciona dentro del agujero de un polígono (evenodd)', () => {
    const holed = candidate('holed', 0, 0, {
      type: 'Polygon',
      coordinates: [
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
          { x: 0, y: 0 },
        ],
        [
          { x: 40, y: 40 },
          { x: 60, y: 40 },
          { x: 60, y: 60 },
          { x: 40, y: 60 },
          { x: 40, y: 40 },
        ],
      ],
    });

    expect(hitTest([holed], { x: 20, y: 20 })?.featureId).toBe('holed');
    expect(hitTest([holed], { x: 50, y: 50 })).toBeNull();
  });

  it('acepta una tolerancia inyectada y normaliza valores inválidos', () => {
    const point = candidate('point', 0, 0, {
      type: 'Point',
      coordinates: { x: 0, y: 0 },
    });

    expect(
      hitTest([point], { x: 20, y: 0 }, { tolerancePx: 20 })?.featureId,
    ).toBe('point');
    expect(
      hitTest([point], { x: 10, y: 0 }, { tolerancePx: Number.NaN }),
    ).toBeNull();
  });
});
