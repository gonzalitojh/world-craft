import { describe, expect, it } from 'vitest';

import {
  buildAlignmentGuides,
  snapAngleTo90,
} from '@/renderer/maps/editor/alignment';

describe('buildAlignmentGuides', () => {
  it('crea una guía vertical hacia un objetivo alineado en x', () => {
    const guides = buildAlignmentGuides({ x: 100, y: 100 }, [
      { x: 100, y: 150 },
    ]);

    expect(guides).toEqual([
      {
        orientation: 'vertical',
        from: { x: 100, y: 100 },
        to: { x: 100, y: 150 },
      },
    ]);
  });

  it('crea una guía horizontal hacia un objetivo alineado en y', () => {
    const guides = buildAlignmentGuides({ x: 100, y: 100 }, [
      { x: 150, y: 100 },
    ]);

    expect(guides).toEqual([
      {
        orientation: 'horizontal',
        from: { x: 100, y: 100 },
        to: { x: 150, y: 100 },
      },
    ]);
  });

  it('respeta la tolerancia y descarta objetivos lejanos', () => {
    expect(
      buildAlignmentGuides({ x: 100, y: 100 }, [{ x: 104, y: 300 }], 6),
    ).toHaveLength(1);
    expect(
      buildAlignmentGuides({ x: 100, y: 100 }, [{ x: 107, y: 300 }], 6),
    ).toHaveLength(0);
  });

  it('devuelve como máximo dos guías, una por orientación', () => {
    const guides = buildAlignmentGuides({ x: 100, y: 100 }, [
      { x: 100, y: 150 },
      { x: 150, y: 100 },
      { x: 102, y: 400 },
    ]);

    expect(guides).toHaveLength(2);
    expect(new Set(guides.map((guide) => guide.orientation))).toEqual(
      new Set(['horizontal', 'vertical']),
    );
  });

  it('recorta las guías a 200 px desde el punto móvil', () => {
    const guides = buildAlignmentGuides({ x: 100, y: 100 }, [
      { x: 100, y: 500 },
    ]);

    expect(guides).toHaveLength(1);
    expect(guides[0]?.to).toEqual({ x: 100, y: 300 });
  });

  it('no crea guías con objetivos no finitos', () => {
    expect(
      buildAlignmentGuides({ x: 100, y: 100 }, [{ x: Number.NaN, y: 100 }]),
    ).toEqual([]);
  });
});

describe('snapAngleTo90', () => {
  it('alinea un segmento casi horizontal a 0°', () => {
    const end = snapAngleTo90({ x: 0, y: 0 }, { x: 100, y: 2 });

    expect(end.x).toBeCloseTo(Math.hypot(100, 2), 6);
    expect(end.y).toBeCloseTo(0, 10);
  });

  it('alinea un segmento casi vertical a 90°', () => {
    const end = snapAngleTo90({ x: 0, y: 0 }, { x: 2, y: 100 });

    expect(end.x).toBeCloseTo(0, 10);
    expect(end.y).toBeCloseTo(Math.hypot(2, 100), 6);
  });

  it('deja intacto un segmento fuera de la tolerancia', () => {
    expect(snapAngleTo90({ x: 0, y: 0 }, { x: 100, y: 100 })).toEqual({
      x: 100,
      y: 100,
    });
  });

  it('no toca un segmento de longitud cero', () => {
    expect(snapAngleTo90({ x: 4, y: 4 }, { x: 4, y: 4 })).toEqual({
      x: 4,
      y: 4,
    });
  });
});
