import { describe, expect, it } from 'vitest';

import { mapBrushDabs } from '@/shared/maps/deterministic';
import type {
  MapV4BrushOperation,
  MapV4LabelOperation,
  MapV4Operation,
  MapV4PathOperation,
  MapV4StampOperation,
} from '@/shared/maps/document-v4';
import {
  expandBoundsV4,
  operationBoundsV4,
  operationsBoundsV4,
  pointsBoundsV4,
  rotatedSquareBoundsV4,
  unionBoundsV4,
} from '@/shared/maps/geometry-v4';

const TOLERANCE = 1e-9;

function brushOperation(
  overrides: Partial<MapV4BrushOperation> = {},
): MapV4BrushOperation {
  return {
    kind: 'brush',
    id: 'brush-1',
    layerId: 'terrain',
    seed: 42,
    points: [{ x: 100, y: 100 }],
    size: 40,
    opacity: 0.8,
    roughness: 0,
    density: 0.6,
    color: '#aabbcc',
    variant: 2,
    ...overrides,
  };
}

function stampOperation(
  overrides: Partial<MapV4StampOperation> = {},
): MapV4StampOperation {
  return {
    kind: 'stamp',
    id: 'stamp-1',
    layerId: 'vegetation',
    seed: 7,
    stamp: 'forest',
    x: 500,
    y: 400,
    size: 100,
    rotation: 0,
    variant: 1,
    ...overrides,
  };
}

function pathOperation(
  overrides: Partial<MapV4PathOperation> = {},
): MapV4PathOperation {
  return {
    kind: 'path',
    id: 'path-1',
    layerId: 'routes',
    seed: 11,
    points: [
      { x: 100, y: 100 },
      { x: 300, y: 200 },
    ],
    width: 10,
    color: '#8c6d2f',
    rank: 'primary',
    ...overrides,
  };
}

function labelOperation(
  overrides: Partial<MapV4LabelOperation> = {},
): MapV4LabelOperation {
  return {
    kind: 'label',
    id: 'label-1',
    layerId: 'annotations',
    seed: 13,
    text: 'Puerto',
    x: 400,
    y: 300,
    size: 20,
    color: '#222723',
    role: 'label',
    halo: null,
    ...overrides,
  };
}

describe('geometría v4: rectángulos y uniones', () => {
  it('devuelve null para una lista de puntos vacía', () => {
    expect(pointsBoundsV4([])).toBeNull();
  });

  it('calcula el bbox de uno o varios puntos', () => {
    expect(pointsBoundsV4([{ x: 10, y: 20 }])).toEqual({
      x: 10,
      y: 20,
      width: 0,
      height: 0,
    });
    expect(
      pointsBoundsV4([
        { x: 10, y: 20 },
        { x: -5, y: 40 },
        { x: 30, y: -10 },
      ]),
    ).toEqual({ x: -5, y: -10, width: 35, height: 50 });
  });

  it('expande un rectángulo y trata paddings no finitos o negativos', () => {
    expect(expandBoundsV4({ x: 10, y: 20, width: 30, height: 40 }, 5)).toEqual({
      x: 5,
      y: 15,
      width: 40,
      height: 50,
    });
    expect(expandBoundsV4({ x: 10, y: 20, width: 30, height: 40 }, -5)).toEqual(
      { x: 10, y: 20, width: 30, height: 40 },
    );
    expect(
      expandBoundsV4({ x: 10, y: 20, width: 30, height: 40 }, Number.NaN),
    ).toEqual({ x: 10, y: 20, width: 30, height: 40 });
  });

  it('une rectángulos y acepta null como conjunto vacío', () => {
    const first = { x: 0, y: 0, width: 10, height: 10 };
    const second = { x: 5, y: 20, width: 10, height: 5 };

    expect(unionBoundsV4(first, second)).toEqual({
      x: 0,
      y: 0,
      width: 15,
      height: 25,
    });
    expect(unionBoundsV4(null, second)).toEqual(second);
    expect(unionBoundsV4(first, null)).toEqual(first);
    expect(unionBoundsV4(null, null)).toBeNull();
  });

  it('une los bboxes de una lista de operaciones', () => {
    expect(operationsBoundsV4([])).toBeNull();

    const stamp = stampOperation({ rotation: 0 });
    const label = labelOperation();
    const operations: readonly MapV4Operation[] = [stamp, label];
    const expected = unionBoundsV4(
      operationBoundsV4(stamp),
      operationBoundsV4(label),
    );

    expect(operationsBoundsV4(operations)).toEqual(expected);
  });
});

describe('geometría v4: bbox por tipo de operación', () => {
  it('deriva el bbox del pincel con radio y margen de rugosidad', () => {
    const smooth = operationBoundsV4(
      brushOperation({ points: [{ x: 100, y: 100 }], size: 40, roughness: 0 }),
    );
    const rough = operationBoundsV4(
      brushOperation({ points: [{ x: 100, y: 100 }], size: 40, roughness: 1 }),
    );

    expect(smooth).toEqual({ x: 78, y: 78, width: 44, height: 44 });
    expect(rough).toEqual({ x: 63, y: 63, width: 74, height: 74 });
  });

  it('usa el radio mínimo del pincel para tamaños muy pequeños', () => {
    const bounds = operationBoundsV4(
      brushOperation({ points: [{ x: 0, y: 0 }], size: 0.5 }),
    );

    expect(bounds.x).toBeCloseTo(-2.5, 9);
    expect(bounds.width).toBeCloseTo(5, 9);
  });

  it('cubre un cuadrado rotado a 0° y 90° con el mismo bbox', () => {
    const atZero = operationBoundsV4(stampOperation({ rotation: 0 }));
    const atNinety = operationBoundsV4(
      stampOperation({ rotation: Math.PI / 2 }),
    );

    expect(atZero).toEqual({ x: 449, y: 349, width: 102, height: 102 });

    expect(atNinety.x).toBeCloseTo(449, 9);
    expect(atNinety.y).toBeCloseTo(349, 9);
    expect(atNinety.width).toBeCloseTo(102, 9);
    expect(atNinety.height).toBeCloseTo(102, 9);
  });

  it('cubre el cuadrado rotado a 45° con la diagonal', () => {
    const bounds = operationBoundsV4(stampOperation({ rotation: Math.PI / 4 }));
    const diagonal = 100 * Math.SQRT2 + 2;

    expect(bounds.x).toBeCloseTo(500 - diagonal / 2, 9);
    expect(bounds.y).toBeCloseTo(400 - diagonal / 2, 9);
    expect(bounds.width).toBeCloseTo(diagonal, 9);
    expect(bounds.height).toBeCloseTo(diagonal, 9);
  });

  it('calcula el bbox de un cuadrado rotado con la esquina correcta', () => {
    expect(rotatedSquareBoundsV4(100, 100, 20, 0)).toEqual({
      x: 90,
      y: 90,
      width: 20,
      height: 20,
    });
    expect(rotatedSquareBoundsV4(100, 100, 20, Math.PI / 4).width).toBeCloseTo(
      20 * Math.SQRT2,
      9,
    );
  });

  it('deriva el bbox del camino con los puntos y el ancho', () => {
    const bounds = operationBoundsV4(pathOperation({ width: 10 }));

    expect(bounds).toEqual({ x: 79, y: 79, width: 242, height: 142 });
    expect(bounds.width).toBeGreaterThan(300 - 100);
  });

  it('aproxima el bbox de una etiqueta y respeta el rol', () => {
    const label = operationBoundsV4(labelOperation({ size: 20, halo: null }));
    const icon = operationBoundsV4(
      labelOperation({ size: 20, role: 'icon', halo: null }),
    );

    // Ancho: max(size, texto * size * 0.58) + 2 de antialias.
    expect(label.width).toBeCloseTo(6 * 20 * 0.58 + 2, 9);
    expect(label.height).toBeCloseTo(20 * 1.32 + 2, 9);
    expect(icon.width).toBeCloseTo(6 * 20 + 2, 9);
    expect(icon.height).toBeCloseTo(20 * 1.1 + 2, 9);
  });

  it('amplía el bbox de la etiqueta cuando lleva halo', () => {
    const withoutHalo = operationBoundsV4(labelOperation({ halo: null }));
    const withHalo = operationBoundsV4(
      labelOperation({ halo: '#fbfaf7', size: 20 }),
    );

    expect(withHalo.width).toBeGreaterThan(withoutHalo.width);
    expect(withHalo.x).toBeLessThan(withoutHalo.x);
  });

  it('mantiene el ancla dentro del bbox de la etiqueta', () => {
    const operation = labelOperation({ x: 400, y: 300, halo: '#ffffff' });
    const bounds = operationBoundsV4(operation);

    expect(operation.x).toBeGreaterThanOrEqual(bounds.x);
    expect(operation.x).toBeLessThanOrEqual(bounds.x + bounds.width);
    expect(operation.y).toBeGreaterThanOrEqual(bounds.y);
    expect(operation.y).toBeLessThanOrEqual(bounds.y + bounds.height);
  });
});

describe('geometría v4: invariante dab contenido en el bbox', () => {
  it('contiene todos los dabs del pincel con distintos seeds y rugosidad', () => {
    for (const seed of [1, 7, 99, 4_294_967_295]) {
      for (const roughness of [0, 0.25, 0.75, 1]) {
        const operation = brushOperation({
          seed,
          roughness,
          size: 90,
          density: 0.9,
          points: [
            { x: 60, y: 80 },
            { x: 900, y: 400 },
            { x: 2_000, y: 1_100 },
          ],
        });
        const bounds = operationBoundsV4(operation);
        const dabs = mapBrushDabs(operation);

        expect(dabs.length).toBeGreaterThan(1);

        for (const dab of dabs) {
          expect(dab.x - dab.radius).toBeGreaterThanOrEqual(
            bounds.x - TOLERANCE,
          );
          expect(dab.x + dab.radius).toBeLessThanOrEqual(
            bounds.x + bounds.width + TOLERANCE,
          );
          expect(dab.y - dab.radius).toBeGreaterThanOrEqual(
            bounds.y - TOLERANCE,
          );
          expect(dab.y + dab.radius).toBeLessThanOrEqual(
            bounds.y + bounds.height + TOLERANCE,
          );
        }
      }
    }
  });
});
