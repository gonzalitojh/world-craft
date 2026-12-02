import { describe, expect, it } from 'vitest';

import {
  PATH_MITER_LIMIT,
  UNIT_QUAD_POSITIONS,
  triangulatePath,
} from '@/renderer/raster-spike/triangulate';

describe('triangulación de caminos', () => {
  it('genera una tira para una línea horizontal', () => {
    const result = triangulatePath(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      10,
    );

    expect(result.vertexCount).toBe(4);
    expect(result.triangleCount).toBe(2);
    expect(Array.from(result.positions)).toEqual([
      0, 5, 0, -5, 100, 5, 100, -5,
    ]);
    expect(Array.from(result.indices)).toEqual([0, 1, 2, 1, 3, 2]);
  });

  it('conserva el ancho en las esquinas con inglete limitado', () => {
    const result = triangulatePath(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
      20,
    );

    expect(result.vertexCount).toBe(6);
    expect(result.triangleCount).toBe(4);
    expect(result.positions.every((value) => Number.isFinite(value))).toBe(
      true,
    );

    const jointX = result.positions[4] ?? 0;
    const jointY = result.positions[5] ?? 0;
    expect(Math.hypot(jointX - 100, jointY - 0)).toBeLessThanOrEqual(
      10 * PATH_MITER_LIMIT + 1e-6,
    );
  });

  it('descarta puntos duplicados y no finitos', () => {
    const result = triangulatePath(
      [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: Number.NaN, y: 10 },
        { x: 50, y: 0 },
      ],
      8,
    );

    expect(result.vertexCount).toBe(4);
    expect(result.triangleCount).toBe(2);
  });

  it('devuelve una malla vacía sin recorrido o con ancho inválido', () => {
    expect(triangulatePath([{ x: 0, y: 0 }], 10)).toMatchObject({
      vertexCount: 0,
      triangleCount: 0,
    });
    expect(
      triangulatePath(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        0,
      ),
    ).toMatchObject({ vertexCount: 0, triangleCount: 0 });
  });

  it('es determinista', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 30, y: 10 },
      { x: 60, y: -5 },
      { x: 100, y: 40 },
    ];
    const first = triangulatePath(points, 12);
    const second = triangulatePath(points, 12);

    expect(Array.from(first.positions)).toEqual(Array.from(second.positions));
    expect(Array.from(first.indices)).toEqual(Array.from(second.indices));
  });

  it('expone el cuadrado unitario para instancing', () => {
    expect(UNIT_QUAD_POSITIONS).toHaveLength(8);
    expect(Array.from(UNIT_QUAD_POSITIONS)).toEqual([
      -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5,
    ]);
  });
});
