import { describe, expect, it } from 'vitest';

import {
  MAP_V4_BRUSH_MAX_DABS,
  createMapRandom,
  hashMapString,
  mapBrushDabs,
  mapBrushDabsV4,
} from '@/shared/maps/deterministic';
import type { MapV4BrushOperation } from '@/shared/maps/document-v4';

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
  it('expone el tope de 512 dabs y un alias equivalente', () => {
    expect(MAP_V4_BRUSH_MAX_DABS).toBe(512);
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

  it('acota un trazo largo al tope de 512 dabs', () => {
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

    expect(dabs.length).toBeGreaterThan(0);
    expect(dabs.length).toBeLessThanOrEqual(MAP_V4_BRUSH_MAX_DABS);
    expect(dabs.at(-1)).toMatchObject({ x: 2_048, y: 0 });
  });
});
