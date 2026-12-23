import { describe, expect, it } from 'vitest';

import {
  MAP_V4_BRUSH_MAX_DABS,
  createMapRandom,
  hashMapString,
  mapBrushDabs,
  mapBrushDabsV4,
} from '@/shared/maps/deterministic';
import {
  MAP_DOCUMENT_V4_LIMITS,
  type MapV4BrushOperation,
} from '@/shared/maps/document-v4';

/** Primeros valores de Mulberry32 con semilla 1234 (vector dorado). */
const GOLDEN_SEED_1234 = [
  0.07329497812315822, 0.7034119898453355, 0.9028560190927237,
  0.9705493662040681, 0.04096397617831826, 0.11776310740970075,
  0.1617849813774228, 0.8027570187114179,
] as const;

const LONG_POINTS = [
  { x: 100, y: 100 },
  { x: 400, y: 220 },
  { x: 800, y: 600 },
  { x: 1_400, y: 900 },
] as const;

function brushOperation(
  overrides: Partial<MapV4BrushOperation> = {},
): MapV4BrushOperation {
  return {
    kind: 'brush',
    id: 'brush-1',
    layerId: 'terrain',
    seed: 42,
    points: LONG_POINTS,
    size: 60,
    opacity: 0.8,
    roughness: 0.7,
    density: 0.6,
    color: '#aabbcc',
    variant: 2,
    ...overrides,
  };
}

describe('PRNG determinista de mapas', () => {
  it('reproduce el vector dorado de Mulberry32 con semilla 1234', () => {
    const random = createMapRandom(1_234);

    for (const expected of GOLDEN_SEED_1234) {
      expect(random.next()).toBe(expected);
    }
  });

  it('produce la misma secuencia con la misma semilla', () => {
    const first = createMapRandom(99);
    const second = createMapRandom(99);

    for (let index = 0; index < 16; index += 1) {
      expect(first.next()).toBe(second.next());
    }
  });

  it('produce secuencias distintas con semillas distintas', () => {
    const first = createMapRandom(1);
    const second = createMapRandom(2);

    expect(first.next()).not.toBe(second.next());
  });

  it('no se contamina al intercalar dos generadores', () => {
    const first = createMapRandom(7);
    const second = createMapRandom(7_001);
    const firstAlone = createMapRandom(7);
    const secondAlone = createMapRandom(7_001);

    for (let index = 0; index < 12; index += 1) {
      expect(first.next()).toBe(firstAlone.next());
      expect(second.next()).toBe(secondAlone.next());
    }
  });

  it('acota float, int, pick y chance al contrato', () => {
    const random = createMapRandom(3);

    for (let index = 0; index < 100; index += 1) {
      const value = random.float(-2, 5);
      const integer = random.int(2, 4);

      expect(value).toBeGreaterThanOrEqual(-2);
      expect(value).toBeLessThan(5);
      expect(Number.isInteger(integer)).toBe(true);
      expect(integer).toBeGreaterThanOrEqual(2);
      expect(integer).toBeLessThanOrEqual(4);
      expect(['a', 'b', 'c']).toContain(random.pick(['a', 'b', 'c']));
    }

    expect(random.chance(0)).toBe(false);
    expect(random.chance(1)).toBe(true);
  });

  it('lanza al elegir de una lista vacía (error de programación)', () => {
    const random = createMapRandom(1);

    expect(() => random.pick([])).toThrow();
  });
});

describe('hash de cadenas de mapas', () => {
  it('reproduce los vectores FNV-1a de 32 bits', () => {
    expect(hashMapString('')).toBe(2_166_136_261);
    expect(hashMapString('a')).toBe(3_826_002_220);
    expect(hashMapString('world-craft')).toBe(2_221_218_804);
  });

  it('es estable y devuelve un entero sin signo', () => {
    for (const value of ['terrain', 'faro', 'área', '']) {
      const first = hashMapString(value);

      expect(first).toBe(hashMapString(value));
      expect(Number.isInteger(first)).toBe(true);
      expect(first).toBeGreaterThanOrEqual(0);
      expect(first).toBeLessThanOrEqual(0xffff_ffff);
    }

    expect(hashMapString('terrain')).not.toBe(hashMapString('water'));
  });
});

describe('dabs deterministas del pincel', () => {
  it('expone el tope de dabs derivado de los límites del documento', () => {
    expect(MAP_V4_BRUSH_MAX_DABS).toBe(
      MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation,
    );
    expect(MAP_V4_BRUSH_MAX_DABS).toBe(4_096);
    expect(mapBrushDabsV4).toBe(mapBrushDabs);
  });

  it('devuelve un solo dab en el punto cuando no hay más', () => {
    const dabs = mapBrushDabs(
      brushOperation({
        points: [{ x: 120, y: 80 }],
        size: 40,
        roughness: 1,
        seed: 9,
      }),
    );

    expect(dabs).toEqual([{ x: 120, y: 80, radius: 20, alpha: 1 }]);
  });

  it('garantiza un radio mínimo de 0,5 aunque el tamaño sea mínimo', () => {
    const dabs = mapBrushDabs(
      brushOperation({ points: [{ x: 0, y: 0 }], size: 0.5 }),
    );

    expect(dabs[0]?.radius).toBe(0.5);
  });

  it('produce el mismo array con los mismos parámetros y semilla', () => {
    const operation = brushOperation();
    const first = mapBrushDabs(operation);
    const second = mapBrushDabs({ ...operation, points: [...LONG_POINTS] });

    expect(first.length).toBeGreaterThan(1);
    expect(second).toEqual(first);
  });

  it('produce dabs distintos con otra semilla si hay rugosidad', () => {
    expect(mapBrushDabs(brushOperation({ seed: 42 }))).not.toEqual(
      mapBrushDabs(brushOperation({ seed: 43 })),
    );
  });

  it('no usa la semilla cuando la rugosidad es cero', () => {
    expect(mapBrushDabs(brushOperation({ seed: 1, roughness: 0 }))).toEqual(
      mapBrushDabs(brushOperation({ seed: 2, roughness: 0 })),
    );
  });

  it('calcula dabs con coordenadas finitas, radio y alfa admitidos', () => {
    for (const dab of mapBrushDabs(brushOperation())) {
      expect(Number.isFinite(dab.x)).toBe(true);
      expect(Number.isFinite(dab.y)).toBe(true);
      expect(dab.radius).toBeGreaterThanOrEqual(0.5);
      expect(dab.alpha).toBeGreaterThan(0);
      expect(dab.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('reduce el espaciado al aumentar la densidad', () => {
    const sparse = mapBrushDabs(
      brushOperation({
        points: [
          { x: 100, y: 100 },
          { x: 1_900, y: 100 },
        ],
        density: 0.2,
        size: 40,
      }),
    );
    const dense = mapBrushDabs(
      brushOperation({
        points: [
          { x: 100, y: 100 },
          { x: 1_900, y: 100 },
        ],
        density: 1,
        size: 40,
      }),
    );

    expect(dense.length).toBeGreaterThan(sparse.length);
  });

  it('acota un trazo largo al tope de 4096 dabs', () => {
    const dabs = mapBrushDabs(
      brushOperation({
        points: [
          { x: 0, y: 0 },
          { x: 2_048, y: 0 },
        ],
        size: 1,
        density: 1,
        roughness: 1,
      }),
    );

    // desiredSpacing = 0,5 → ceil(2048 / 0,5) = 4096 intervalos, topados a 4095.
    expect(dabs).toHaveLength(MAP_V4_BRUSH_MAX_DABS);
    expect(dabs.at(-1)).toMatchObject({ x: 2_048, y: 0 });
  });

  it('no deja huecos visibles en un trazo largo realista', () => {
    const totalLength = 15_798;
    const segments = 505;
    const baseRadius = 12;

    const points = Array.from({ length: segments + 1 }, (_, index) => ({
      x: (totalLength * index) / segments,
      y: 0,
    }));

    const dabs = mapBrushDabs(
      brushOperation({
        points,
        size: 24,
        density: 0.5,
        roughness: 0,
        seed: 17,
      }),
    );

    // desiredSpacing = min(12 * 0.2 / 0.5, 12 * 0.5) = 4.8.
    const intervals = Math.ceil(totalLength / 4.8);
    const expectedSpacing = totalLength / intervals;

    // El tope antiguo de 512 dejaba huecos de ~30,9 px (> diámetro 24).
    expect(dabs.length).toBeGreaterThan(512);
    expect(dabs).toHaveLength(intervals + 1);
    expect(dabs[0]).toEqual({ x: 0, y: 0, radius: baseRadius, alpha: 1 });
    expect(dabs.at(-1)).toEqual({
      x: totalLength,
      y: 0,
      radius: baseRadius,
      alpha: 1,
    });

    for (let index = 1; index < dabs.length; index += 1) {
      const previous = dabs[index - 1];
      const current = dabs[index];

      if (previous === undefined || current === undefined) {
        throw new Error('dab inesperado fuera de rango');
      }

      const gap = Math.hypot(current.x - previous.x, current.y - previous.y);

      // Huecos uniformes y menores que el diámetro: sin separación visible.
      expect(Math.abs(gap - expectedSpacing)).toBeLessThanOrEqual(1e-6);
      expect(gap).toBeLessThanOrEqual(2 * baseRadius);
    }
  });

  it('reparte dabs uniformes en una recta sin duplicar el inicio', () => {
    const dabs = mapBrushDabs(
      brushOperation({
        points: [
          { x: 0, y: 0 },
          { x: 1_000, y: 0 },
        ],
        size: 20,
        density: 1,
        roughness: 0,
        seed: 7,
      }),
    );

    // radio = 20 / 2 = 10; espaciado = min(10 * 0.2 / 1, 10 * 0.5) = 2.
    const baseRadius = 10;
    const desiredSpacing = 2;
    const intervals = Math.ceil(1_000 / desiredSpacing);

    expect(dabs).toHaveLength(intervals + 1);
    expect(dabs[0]).toEqual({ x: 0, y: 0, radius: baseRadius, alpha: 1 });
    expect(dabs.at(-1)).toEqual({
      x: 1_000,
      y: 0,
      radius: baseRadius,
      alpha: 1,
    });

    // El espaciado real es la longitud total dividida entre los intervalos.
    const spacing = 1_000 / intervals;

    for (let index = 1; index < dabs.length; index += 1) {
      const previous = dabs[index - 1];
      const current = dabs[index];

      if (previous === undefined || current === undefined) {
        throw new Error('dab inesperado fuera de rango');
      }

      const gap = Math.hypot(current.x - previous.x, current.y - previous.y);

      expect(Math.abs(gap - spacing)).toBeLessThanOrEqual(1e-9);
    }

    // El primer punto aparece una sola vez: no se duplica el dab inicial.
    const atOrigin = dabs.filter((dab) => dab.x === 0 && dab.y === 0);
    expect(atOrigin).toHaveLength(1);
    expect(dabs[1]).not.toEqual(dabs[0]);
  });

  it('mantiene la continuidad en una polilínea con vértice', () => {
    const dabs = mapBrushDabs(
      brushOperation({
        points: [
          { x: 0, y: 0 },
          { x: 500, y: 0 },
          { x: 500, y: 500 },
        ],
        size: 60,
        density: 1,
        roughness: 0,
      }),
    );

    // radio = 30; espaciado = min(30 * 0.2 / 1, 30 * 0.5) = 6.
    const baseRadius = 30;
    const desiredSpacing = 6;

    expect(dabs[0]).toEqual({ x: 0, y: 0, radius: baseRadius, alpha: 1 });
    expect(dabs.at(-1)).toEqual({
      x: 500,
      y: 500,
      radius: baseRadius,
      alpha: 1,
    });

    for (let index = 1; index < dabs.length; index += 1) {
      const previous = dabs[index - 1];
      const current = dabs[index];

      if (previous === undefined || current === undefined) {
        throw new Error('dab inesperado fuera de rango');
      }

      const gap = Math.hypot(current.x - previous.x, current.y - previous.y);

      expect(gap).toBeLessThanOrEqual(desiredSpacing + 1e-9);
    }

    // El origen aparece una sola vez: el muestreo antiguo duplicaba el inicio.
    const atOrigin = dabs.filter((dab) => dab.x === 0 && dab.y === 0);
    expect(atOrigin).toHaveLength(1);
  });

  it('no añade dabs extra en un punto duplicado interior', () => {
    const dabs = mapBrushDabs(
      brushOperation({
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 0 },
          { x: 200, y: 0 },
        ],
        size: 20,
        density: 1,
        roughness: 0,
        seed: 11,
      }),
    );

    // radio = 10; espaciado deseado = 2; total = 200 → 100 intervalos.
    const baseRadius = 10;
    const intervals = Math.ceil(200 / 2);
    const spacing = 200 / intervals;

    expect(intervals).toBe(100);
    expect(dabs).toHaveLength(intervals + 1);
    expect(dabs[0]).toEqual({ x: 0, y: 0, radius: baseRadius, alpha: 1 });
    expect(dabs.at(-1)).toEqual({
      x: 200,
      y: 0,
      radius: baseRadius,
      alpha: 1,
    });

    for (let index = 1; index < dabs.length; index += 1) {
      const previous = dabs[index - 1];
      const current = dabs[index];

      if (previous === undefined || current === undefined) {
        throw new Error('dab inesperado fuera de rango');
      }

      expect(current.x).toBeGreaterThanOrEqual(previous.x);
      expect(Math.abs(current.y)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(current.x - previous.x - spacing)).toBeLessThanOrEqual(
        1e-9,
      );
    }
  });

  it('acota el espaciado incluso con densidad mínima', () => {
    const dabs = mapBrushDabs(
      brushOperation({
        points: [
          { x: 0, y: 0 },
          { x: 1_000, y: 0 },
        ],
        size: 20,
        density: 0.1,
        roughness: 0,
      }),
    );

    // radio = 10; espaciado = min(10 * 0.2 / 0.1, 10 * 0.5) = 5.
    const baseRadius = 10;
    const desiredSpacing = 5;
    const intervals = Math.ceil(1_000 / desiredSpacing);

    expect(intervals).toBe(200);
    expect(dabs).toHaveLength(intervals + 1);
    expect(dabs[0]).toEqual({ x: 0, y: 0, radius: baseRadius, alpha: 1 });
    expect(dabs.at(-1)).toEqual({
      x: 1_000,
      y: 0,
      radius: baseRadius,
      alpha: 1,
    });

    const spacing = 1_000 / intervals;

    for (let index = 1; index < dabs.length; index += 1) {
      const previous = dabs[index - 1];
      const current = dabs[index];

      if (previous === undefined || current === undefined) {
        throw new Error('dab inesperado fuera de rango');
      }

      const gap = Math.hypot(current.x - previous.x, current.y - previous.y);

      expect(Math.abs(gap - spacing)).toBeLessThanOrEqual(1e-9);
    }
  });

  it('aplica un jitter geométrico sutil con rugosidad máxima', () => {
    const baseRadius = 10;

    const dabs = mapBrushDabs(
      brushOperation({
        points: [
          { x: 0, y: 0 },
          { x: 1_000, y: 0 },
        ],
        size: 20,
        density: 0.5,
        roughness: 1,
        seed: 13,
      }),
    );

    expect(dabs.length).toBeGreaterThan(2);

    const maxJitter = baseRadius * 0.1;

    for (const dab of dabs.slice(1, -1)) {
      // jitter = 0.1 * radio base = 1; radio = 10 * (1 ± 0.1) = [9, 11].
      expect(Math.abs(dab.y)).toBeLessThanOrEqual(maxJitter + 1e-9);
      expect(dab.radius).toBeGreaterThanOrEqual(baseRadius * 0.9);
      expect(dab.radius).toBeLessThanOrEqual(baseRadius * 1.1);
      expect(dab.alpha).toBeGreaterThan(0);
      expect(dab.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('acota al tope sin truncar el tramo central y cubre la recta completa', () => {
    const points = Array.from({ length: 4_096 }, (_, index) => ({
      x: index,
      y: 0,
    }));

    const dabs = mapBrushDabs(
      brushOperation({
        points,
        size: 1,
        density: 1,
        roughness: 0,
      }),
    );

    expect(dabs).toHaveLength(MAP_V4_BRUSH_MAX_DABS);
    expect(dabs[0]).toEqual({ x: 0, y: 0, radius: 0.5, alpha: 1 });
    expect(dabs.at(-1)).toEqual({ x: 4_095, y: 0, radius: 0.5, alpha: 1 });

    // Cobertura uniforme completa: ningún hueco supera el espaciado ampliado.
    const maxGap = 4_095 / (MAP_V4_BRUSH_MAX_DABS - 1);

    for (let index = 1; index < dabs.length; index += 1) {
      const previous = dabs[index - 1];
      const current = dabs[index];

      if (previous === undefined || current === undefined) {
        throw new Error('dab inesperado fuera de rango');
      }

      expect(current.x).toBeGreaterThanOrEqual(previous.x);
      expect(Math.abs(current.y)).toBeLessThanOrEqual(1e-9);
      expect(current.x - previous.x).toBeLessThanOrEqual(maxGap + 1e-6);
    }
  });

  it('reconcilia el tope de dabs con el máximo de puntos por operación', () => {
    expect(MAP_V4_BRUSH_MAX_DABS).toBe(
      MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation,
    );
  });

  it('devuelve un único dab para puntos duplicados de longitud cero', () => {
    const dabs = mapBrushDabs(
      brushOperation({
        points: [
          { x: 10, y: 10 },
          { x: 10, y: 10 },
          { x: 10, y: 10 },
        ],
        size: 40,
        roughness: 1,
      }),
    );

    expect(dabs).toEqual([{ x: 10, y: 10, radius: 20, alpha: 1 }]);
  });

  it('mantiene exactos los extremos con rugosidad y acota los intermedios', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 300, y: 100 },
      { x: 700, y: 500 },
    ] as const;
    const baseRadius = 25;

    const dabs = mapBrushDabs(
      brushOperation({ points, size: 50, roughness: 1, seed: 5 }),
    );

    expect(dabs[0]).toEqual({ x: 0, y: 0, radius: baseRadius, alpha: 1 });

    const last = points[2];
    expect(dabs.at(-1)).toEqual({
      x: last.x,
      y: last.y,
      radius: baseRadius,
      alpha: 1,
    });

    expect(dabs.length).toBeGreaterThan(2);

    for (const dab of dabs.slice(1, -1)) {
      expect(dab.radius).toBeGreaterThanOrEqual(0.5);
      expect(dab.alpha).toBeGreaterThan(0);
      expect(dab.alpha).toBeLessThanOrEqual(1);
    }
  });
});

describe('variación de rotación y escala por dab', () => {
  it('calcula los mismos dabs al repetir la operación', () => {
    const operation = brushOperation({ roughness: 1 });

    expect(mapBrushDabs(operation)).toEqual(mapBrushDabs(operation));
  });

  it('varía rotación o escala al cambiar la semilla', () => {
    const first = mapBrushDabs(brushOperation({ roughness: 1, seed: 42 }));
    const second = mapBrushDabs(brushOperation({ roughness: 1, seed: 43 }));

    expect(first).toHaveLength(second.length);
    expect(
      first.some((dab, index) => {
        const other = second[index];

        return (
          other !== undefined &&
          (dab.rotation !== other.rotation || dab.scale !== other.scale)
        );
      }),
    ).toBe(true);
  });

  it('omite rotación y escala con rugosidad cero', () => {
    for (const dab of mapBrushDabs(brushOperation({ roughness: 0 }))) {
      expect(dab.rotation).toBeUndefined();
      expect(dab.scale).toBeUndefined();
    }
  });

  it('acota rotación a ±π/12 y escala a [0,85, 1,15] con rugosidad máxima', () => {
    const dabs = mapBrushDabs(brushOperation({ roughness: 1 }));
    const maxRotation = Math.PI / 12;

    expect(dabs.length).toBeGreaterThan(2);

    for (const dab of [dabs[0], dabs.at(-1)]) {
      expect(dab?.rotation).toBeUndefined();
      expect(dab?.scale).toBeUndefined();
    }

    for (const dab of dabs.slice(1, -1)) {
      expect(dab.rotation).toBeDefined();
      expect(dab.scale).toBeDefined();
      expect(Math.abs(dab.rotation ?? 0)).toBeLessThanOrEqual(maxRotation);
      expect(dab.scale ?? 0).toBeGreaterThanOrEqual(0.85);
      expect(dab.scale ?? 0).toBeLessThanOrEqual(1.15);
    }
  });

  it('mantiene finitos y acotados todos los dabs de un trazo largo', () => {
    const points = Array.from({ length: 400 }, (_, index) => ({
      x: index * 5,
      y: Math.sin(index / 12) * 80,
    }));
    const dabs = mapBrushDabs(
      brushOperation({ points, size: 40, density: 1, roughness: 1, seed: 77 }),
    );
    const maxRotation = Math.PI / 12;

    expect(dabs.length).toBeGreaterThan(100);

    for (const dab of dabs) {
      expect(Number.isFinite(dab.x)).toBe(true);
      expect(Number.isFinite(dab.y)).toBe(true);
      expect(Number.isFinite(dab.radius)).toBe(true);
      expect(Number.isFinite(dab.alpha)).toBe(true);
      expect(dab.radius).toBeGreaterThanOrEqual(0.5);
      expect(dab.alpha).toBeGreaterThan(0);
      expect(dab.alpha).toBeLessThanOrEqual(1);

      if (dab.rotation !== undefined) {
        expect(Number.isFinite(dab.rotation)).toBe(true);
        expect(Math.abs(dab.rotation)).toBeLessThanOrEqual(maxRotation);
      }

      if (dab.scale !== undefined) {
        expect(Number.isFinite(dab.scale)).toBe(true);
        expect(dab.scale).toBeGreaterThanOrEqual(0.85);
        expect(dab.scale).toBeLessThanOrEqual(1.15);
      }
    }
  });

  it('mantiene x, y, radio y alfa intactos al derivar rotación y escala', () => {
    const seed = 13;
    const baseRadius = 10;
    const intervals = Math.ceil(1_000 / 2);
    const operation = brushOperation({
      points: [
        { x: 0, y: 0 },
        { x: 1_000, y: 0 },
      ],
      size: 20,
      density: 1,
      roughness: 1,
      seed,
    });
    const dabs = mapBrushDabs(operation);

    // Réplica de la secuencia PRNG del trazo: si la variación consumiera el
    // generador, los campos base dejarían de coincidir.
    const random = createMapRandom(seed);
    const expected = [{ x: 0, y: 0, radius: baseRadius, alpha: 1 }];

    for (let index = 1; index < intervals; index += 1) {
      const target = (1_000 * index) / intervals;
      const t = target / 1_000;
      const x = 1_000 * t + random.float(-baseRadius * 0.1, baseRadius * 0.1);
      const y = random.float(-baseRadius * 0.1, baseRadius * 0.1);
      const radius = Math.max(
        0.5,
        baseRadius * (1 + random.float(-0.1, 0.1)),
      );
      const alpha = 1 - random.float(0, 0.2);

      expected.push({ x, y, radius, alpha });
    }

    expected.push({ x: 1_000, y: 0, radius: baseRadius, alpha: 1 });

    expect(dabs).toHaveLength(expected.length);

    dabs.forEach((dab, index) => {
      const reference = expected[index];

      if (reference === undefined) {
        throw new Error('dab inesperado fuera de rango');
      }

      expect(dab.x).toBeCloseTo(reference.x, 9);
      expect(dab.y).toBeCloseTo(reference.y, 9);
      expect(dab.radius).toBeCloseTo(reference.radius, 9);
      expect(dab.alpha).toBeCloseTo(reference.alpha, 9);
    });
  });
});
