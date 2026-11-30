import { describe, expect, it } from 'vitest';

import {
  chooseScaleBar,
  metersPerPixel,
  MAP_MERCATOR_EARTH_CIRCUMFERENCE_METERS,
} from '@/renderer/maps/editor/scale-bar';
import { MAP_MAX_MERCATOR_LATITUDE } from '@/renderer/maps/editor/projection';

describe('metersPerPixel', () => {
  it('resuelve la escala Web Mercator al zoom 0 en el ecuador', () => {
    expect(metersPerPixel(0, 0)).toBeCloseTo(
      MAP_MERCATOR_EARTH_CIRCUMFERENCE_METERS / 512,
      1,
    );
  });

  it('duplica la resolución por cada nivel de zoom', () => {
    expect(metersPerPixel(10, 0)).toBeCloseTo(metersPerPixel(0, 0) / 1024, 6);
  });

  it('reduce la escala con la latitud', () => {
    expect(metersPerPixel(0, 60)).toBeCloseTo(metersPerPixel(0, 0) / 2, 6);
  });

  it('acota la latitud al límite de Mercator', () => {
    expect(metersPerPixel(4, 90)).toBe(
      metersPerPixel(4, MAP_MAX_MERCATOR_LATITUDE),
    );
  });
});

describe('chooseScaleBar', () => {
  it('elige un paso 1-2-5 con un ancho cercano al objetivo', () => {
    const bar = chooseScaleBar(100);

    expect(bar).not.toBeNull();
    expect(bar?.meters).toBe(10_000);
    expect(bar?.widthPx).toBeCloseTo(100, 6);
  });

  it('mantiene el ancho dentro del rango admitido', () => {
    for (const mpp of [20, 38.22, 75, 150, 640]) {
      const bar = chooseScaleBar(mpp);

      expect(bar).not.toBeNull();
      expect(bar?.widthPx).toBeGreaterThanOrEqual(64);
      expect(bar?.widthPx).toBeLessThanOrEqual(144);
      expect(bar?.widthPx).toBeCloseTo((bar?.meters ?? 0) / mpp, 6);
      expect(isOneTwoFive(bar?.meters ?? 0)).toBe(true);
    }
  });

  it('devuelve null para valores no finitos o no positivos', () => {
    expect(chooseScaleBar(Number.NaN)).toBeNull();
    expect(chooseScaleBar(Number.POSITIVE_INFINITY)).toBeNull();
    expect(chooseScaleBar(0)).toBeNull();
    expect(chooseScaleBar(-4)).toBeNull();
  });
});

/** Indica si un número es de la forma `1·10ⁿ`, `2·10ⁿ` o `5·10ⁿ`. */
function isOneTwoFive(value: number): boolean {
  const exponent = Math.floor(Math.log10(value));
  const mantissa = Math.round(value / 10 ** exponent);

  return value > 0 && [1, 2, 5].includes(mantissa);
}
