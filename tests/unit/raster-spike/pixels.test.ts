import { describe, expect, it } from 'vitest';

import {
  flipRgbaRows,
  unpremultiplyRgba,
} from '@/renderer/raster-spike/pixels';

describe('volcado de píxeles', () => {
  it('invierte las filas RGBA', () => {
    const source = new Uint8Array([
      1, 1, 1, 255, 2, 2, 2, 255, 3, 3, 3, 255, 4, 4, 4, 255,
    ]);
    const flipped = flipRgbaRows(source, 2, 2);

    expect(Array.from(flipped)).toEqual([
      3, 3, 3, 255, 4, 4, 4, 255, 1, 1, 1, 255, 2, 2, 2, 255,
    ]);
  });

  it('devuelve un buffer vacío con dimensiones o datos inválidos', () => {
    expect(flipRgbaRows(new Uint8Array(4), 0, 1)).toHaveLength(0);
    expect(flipRgbaRows(new Uint8Array(4), 2, 2)).toHaveLength(0);
  });

  it('deshace la premultiplicación', () => {
    const source = new Uint8Array([
      64, 32, 16, 128, 255, 0, 0, 255, 0, 0, 0, 0,
    ]);
    const result = unpremultiplyRgba(source, 3, 1);

    expect(Array.from(result)).toEqual([
      128, 64, 32, 128, 255, 0, 0, 255, 0, 0, 0, 0,
    ]);
  });

  it('no desborda con canales premultiplicados incoherentes', () => {
    const result = unpremultiplyRgba(new Uint8Array([200, 200, 200, 10]), 1, 1);

    expect(result[0]).toBe(255);
    expect(result[3]).toBe(10);
  });
});
