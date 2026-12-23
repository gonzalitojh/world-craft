import { describe, expect, it } from 'vitest';

import {
  MAP_V4_SCATTER_MAX_STAMPS,
  MAP_V4_SCATTER_VARIANT_MAX,
  scatterMapV4Stamps,
  type MapV4ScatteredStamp,
  type MapV4ScatterOptions,
} from '@/shared/maps/scatter-v4';

/** Tolerancia al comparar distancias, en píxeles. */
const TOLERANCE = 1e-9;

const EMPTY_RESULT = { stamps: [], requested: 0, dropped: 0 } as const;

const SAMPLE_AREA = { x: 0, y: 0, width: 400, height: 300 } as const;

function scatterOptions(
  overrides: Partial<MapV4ScatterOptions> = {},
): MapV4ScatterOptions {
  return {
    area: SAMPLE_AREA,
    stamp: 'forest',
    density: 2,
    radius: 8,
    minScale: 0.8,
    maxScale: 1.4,
    minSeparation: 20,
    seed: 123,
    ...overrides,
  };
}

/** Comprueba por pares que ningún sello rompe la separación mínima. */
function assertMinSeparation(
  stamps: readonly MapV4ScatteredStamp[],
  minSeparation: number,
): void {
  for (let first = 0; first < stamps.length; first += 1) {
    for (let second = first + 1; second < stamps.length; second += 1) {
      const a = stamps[first];
      const b = stamps[second];

      if (a === undefined || b === undefined) {
        throw new Error('sello inesperado fuera de rango');
      }

      const distance = Math.hypot(b.x - a.x, b.y - a.y);

      expect(distance).toBeGreaterThanOrEqual(minSeparation - TOLERANCE);
    }
  }
}

describe('reparto determinista de sellos v4', () => {
  it('reproduce el mismo resultado con las mismas opciones', () => {
    const options = scatterOptions();

    expect(scatterMapV4Stamps(options)).toEqual(scatterMapV4Stamps(options));
  });

  it('cambia la disposición al cambiar la semilla', () => {
    const first = scatterMapV4Stamps(scatterOptions({ seed: 123 }));
    const second = scatterMapV4Stamps(scatterOptions({ seed: 124 }));

    expect(first.stamps.length).toBeGreaterThan(1);
    expect(second.stamps).not.toEqual(first.stamps);
  });
});

describe('separación mínima entre sellos', () => {
  it('mantiene la separación centro-centro entre todos los sellos', () => {
    const options = scatterOptions({
      area: { x: 10, y: 20, width: 400, height: 300 },
      density: 2,
      radius: 8,
      minSeparation: 20,
      minScale: 0.8,
      maxScale: 1.4,
      seed: 123,
    });
    const result = scatterMapV4Stamps(options);

    expect(result.stamps.length).toBeGreaterThan(1);
    assertMinSeparation(result.stamps, options.minSeparation);
  });

  it('coloca como mucho un sello si la separación supera el área', () => {
    const result = scatterMapV4Stamps(scatterOptions({ minSeparation: 600 }));

    expect(result.requested).toBeGreaterThan(0);
    expect(result.stamps).toHaveLength(1);
    expect(result.dropped).toBe(result.requested - 1);
  });
});

describe('densidad de sellos', () => {
  it('no pide sellos con densidad cero', () => {
    expect(scatterMapV4Stamps(scatterOptions({ density: 0 }))).toEqual(
      EMPTY_RESULT,
    );
  });

  it('coloca al menos tantos sellos al aumentar la densidad', () => {
    const sparse = scatterMapV4Stamps(scatterOptions({ density: 1 }));
    const dense = scatterMapV4Stamps(scatterOptions({ density: 2 }));

    expect(dense.stamps.length).toBeGreaterThanOrEqual(sparse.stamps.length);
  });

  it('coloca estrictamente más sellos con más densidad si no hay tope', () => {
    const base = {
      area: { x: 0, y: 0, width: 1_000, height: 1_000 },
      radius: 4,
      minScale: 1,
      maxScale: 1,
      minSeparation: 5,
    } as const;
    const sparse = scatterMapV4Stamps(scatterOptions({ ...base, density: 0.1 }));
    const dense = scatterMapV4Stamps(scatterOptions({ ...base, density: 0.5 }));

    expect(sparse.requested).toBe(100);
    expect(dense.requested).toBe(500);
    expect(sparse.dropped).toBe(0);
    expect(dense.dropped).toBe(0);
    expect(dense.stamps.length).toBeGreaterThan(sparse.stamps.length);
  });

  it('acota la petición al máximo de sellos v4', () => {
    const result = scatterMapV4Stamps(
      scatterOptions({
        area: { x: 0, y: 0, width: 1_000, height: 1_000 },
        density: 20,
        minSeparation: 0,
      }),
    );

    expect(result.requested).toBe(MAP_V4_SCATTER_MAX_STAMPS);
    expect(result.stamps.length).toBeLessThanOrEqual(result.requested);
    expect(result.stamps.length).toBe(MAP_V4_SCATTER_MAX_STAMPS);
  });
});

describe('opciones inválidas', () => {
  it('devuelve un resultado vacío si la escala está invertida', () => {
    expect(
      scatterMapV4Stamps(scatterOptions({ minScale: 2, maxScale: 1 })),
    ).toEqual(EMPTY_RESULT);
  });

  it('devuelve vacío sin lanzar con opciones no finitas o fuera de rango', () => {
    const invalidOptions = [
      scatterOptions({ density: Number.NaN }),
      scatterOptions({
        area: { x: Number.NaN, y: 0, width: 400, height: 300 },
      }),
      scatterOptions({ area: { x: 0, y: 0, width: 0, height: 300 } }),
      scatterOptions({ radius: 0 }),
      scatterOptions({ minSeparation: -1 }),
      scatterOptions({ seed: Number.POSITIVE_INFINITY }),
    ];

    for (const options of invalidOptions) {
      expect(() => scatterMapV4Stamps(options)).not.toThrow();
      expect(scatterMapV4Stamps(options)).toEqual(EMPTY_RESULT);
    }
  });
});

describe('área mínima', () => {
  it('coloca como mucho un sello dentro de un área de 1×1', () => {
    const area = { x: 10, y: 20, width: 1, height: 1 };
    const result = scatterMapV4Stamps(
      scatterOptions({ area, density: 1_000, radius: 50 }),
    );

    expect(result.requested).toBe(1);
    expect(result.stamps.length).toBeLessThanOrEqual(1);

    for (const stamp of result.stamps) {
      expect(stamp.x).toBeGreaterThanOrEqual(area.x - 1e-3);
      expect(stamp.x).toBeLessThanOrEqual(area.x + area.width + 1e-3);
      expect(stamp.y).toBeGreaterThanOrEqual(area.y - 1e-3);
      expect(stamp.y).toBeLessThanOrEqual(area.y + area.height + 1e-3);
    }
  });
});

describe('propiedades de los sellos', () => {
  it('devuelve sellos dentro del área con rotación, escala y variante válidas', () => {
    const area = { x: 100, y: 50, width: 400, height: 300 };
    const options = scatterOptions({ area, density: 3, seed: 7 });
    const result = scatterMapV4Stamps(options);

    expect(result.stamps.length).toBeGreaterThan(1);

    for (const stamp of result.stamps) {
      expect(stamp.x).toBeGreaterThanOrEqual(area.x - 1e-3);
      expect(stamp.x).toBeLessThanOrEqual(area.x + area.width + 1e-3);
      expect(stamp.y).toBeGreaterThanOrEqual(area.y - 1e-3);
      expect(stamp.y).toBeLessThanOrEqual(area.y + area.height + 1e-3);
      expect(stamp.rotation).toBeGreaterThanOrEqual(0);
      expect(stamp.rotation).toBeLessThan(Math.PI * 2);
      expect(stamp.scale).toBeGreaterThanOrEqual(options.minScale);
      expect(stamp.scale).toBeLessThanOrEqual(options.maxScale);
      expect(Number.isInteger(stamp.variant)).toBe(true);
      expect(stamp.variant).toBeGreaterThanOrEqual(0);
      expect(stamp.variant).toBeLessThanOrEqual(MAP_V4_SCATTER_VARIANT_MAX);
    }
  });

  it('respeta un rango de escala estrecho tras el redondeo', () => {
    const minScale = 1.0004;
    const maxScale = 1.0006;
    const result = scatterMapV4Stamps(
      scatterOptions({ minScale, maxScale, density: 4, seed: 99 }),
    );

    expect(result.stamps.length).toBeGreaterThan(1);

    for (const stamp of result.stamps) {
      expect(stamp.scale).toBeGreaterThanOrEqual(minScale);
      expect(stamp.scale).toBeLessThanOrEqual(maxScale);
    }
  });
});

describe('invariantes del reparto', () => {
  it('mantiene sellos colocados más descartados igual a pedidos', () => {
    const configurations = [
      scatterOptions(),
      scatterOptions({ density: 0 }),
      scatterOptions({ minSeparation: 600 }),
      scatterOptions({
        area: { x: 10, y: 20, width: 1, height: 1 },
        density: 1_000,
        radius: 50,
      }),
      scatterOptions({
        area: { x: 0, y: 0, width: 1_000, height: 1_000 },
        density: 20,
        minSeparation: 0,
      }),
      scatterOptions({ density: 8, minSeparation: 10, seed: 4_294_967_295 }),
    ];

    for (const options of configurations) {
      const { stamps, requested, dropped } = scatterMapV4Stamps(options);

      expect(stamps.length + dropped).toBe(requested);
    }
  });

  it('coloca todos los sellos pedidos sin separación en un área amplia', () => {
    const area = { x: 0, y: 0, width: 500, height: 400 };
    const density = 3;
    const result = scatterMapV4Stamps(
      scatterOptions({ area, density, minSeparation: 0 }),
    );
    const requested = Math.floor((density * area.width * area.height) / 1_000);

    expect(requested).toBe(600);
    expect(result.requested).toBe(requested);
    expect(result.stamps.length).toBe(requested);
    expect(result.dropped).toBe(0);
  });
});
