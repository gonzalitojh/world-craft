import { describe, expect, it } from 'vitest';

import {
  RASTER_BRUSH_MAX_DABS,
  brushDabs,
  clampAtlasVariant,
  hexToRgb,
} from '@/renderer/raster-spike/paint';
import { brushOperation } from './fixtures';

describe('planificación de pintado', () => {
  it('genera dabs deterministas para la misma operación', () => {
    const operation = brushOperation({ seed: 99 });
    expect(brushDabs(operation)).toEqual(brushDabs(operation));
  });

  it('cambia los dabs al cambiar la semilla o la rugosidad', () => {
    const base = brushOperation({ seed: 1 });
    const otherSeed = brushOperation({ seed: 2 });
    const smooth = brushOperation({ seed: 1, roughness: 0 });

    expect(brushDabs(base)).not.toEqual(brushDabs(otherSeed));
    expect(brushDabs(smooth)).not.toEqual(brushDabs(base));
    expect(brushDabs(smooth)).toHaveLength(brushDabs(base).length);
  });

  it('respeta el tope de dabs y conserva los extremos', () => {
    const points = Array.from({ length: 200 }, (_, index) => ({
      x: index * 8,
      y: Math.sin(index) * 30,
    }));
    const operation = brushOperation({ points, size: 2, roughness: 1 });
    const dabs = brushDabs(operation);

    expect(dabs.length).toBeLessThanOrEqual(RASTER_BRUSH_MAX_DABS);
    expect(dabs[0]).toMatchObject({ x: points[0]?.x, y: points[0]?.y });
    expect(dabs[dabs.length - 1]).toMatchObject({
      x: points[points.length - 1]?.x,
      y: points[points.length - 1]?.y,
    });
  });

  it('un trazo de un solo punto produce un solo dab', () => {
    const dabs = brushDabs(
      brushOperation({ points: [{ x: 12, y: 34 }], size: 20 }),
    );

    expect(dabs).toEqual([{ x: 12, y: 34, radius: 10, alpha: 1 }]);
  });

  it('no genera dabs sin puntos', () => {
    expect(brushDabs(brushOperation({ points: [] }))).toEqual([]);
  });

  it('acota la variante del atlas', () => {
    expect(clampAtlasVariant(-3, 3)).toBe(0);
    expect(clampAtlasVariant(2.9, 3)).toBe(2);
    expect(clampAtlasVariant(8, 3)).toBe(2);
    expect(clampAtlasVariant(Number.NaN, 3)).toBe(0);
  });

  it('convierte hex a componentes normalizados', () => {
    expect(hexToRgb('#ff8000')).toEqual({ r: 1, g: 128 / 255, b: 0 });
    expect(hexToRgb('#000000')).toEqual({ r: 0, g: 0, b: 0 });
    expect(hexToRgb('rojo')).toBeNull();
    expect(hexToRgb('#fff')).toBeNull();
  });
});
