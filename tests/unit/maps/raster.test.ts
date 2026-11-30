import { describe, expect, it } from 'vitest';

import {
  MAP_RASTER_MAX_DIMENSION,
  bytesToBase64,
  mapRasterCanvasSize,
  mapRasterCoordinates,
  mapRasterDataUrl,
} from '@/renderer/maps/raster';

describe('raster del mapa', () => {
  it('ordena las esquinas como noroeste, noreste, sureste y suroeste', () => {
    expect(
      mapRasterCoordinates({ west: -10.5, south: 35, east: 5.5, north: 44 }),
    ).toEqual([
      [-10.5, 44],
      [5.5, 44],
      [5.5, 35],
      [-10.5, 35],
    ]);
  });

  it('acota el canvas a 4096 px manteniendo la proporción', () => {
    expect(mapRasterCanvasSize(8_192, 4_096)).toEqual({
      width: 4_096,
      height: 2_048,
    });
    expect(mapRasterCanvasSize(2_048, 8_192)).toEqual({
      width: 1_024,
      height: 4_096,
    });
    expect(mapRasterCanvasSize(100, 50)).toEqual({ width: 100, height: 50 });
    expect(MAP_RASTER_MAX_DIMENSION).toBe(4_096);
  });

  it('cae a 1×1 con dimensiones no finitas o no positivas', () => {
    expect(mapRasterCanvasSize(Number.NaN, 0)).toEqual({ width: 1, height: 1 });
    expect(mapRasterCanvasSize(-20, Number.POSITIVE_INFINITY)).toEqual({
      width: 1,
      height: 1,
    });
  });

  it('codifica bytes a base64 sin btoa y con relleno correcto', () => {
    expect(bytesToBase64(new Uint8Array([]))).toBe('');
    expect(bytesToBase64(new Uint8Array([0, 1, 2]))).toBe('AAEC');
    expect(bytesToBase64(new Uint8Array([255]))).toBe('/w==');
    expect(bytesToBase64(new Uint8Array([0, 0]))).toBe('AAA=');
  });

  it('construye una data URL local con el MIME del asset', () => {
    expect(mapRasterDataUrl(new Uint8Array([0, 1, 2]))).toBe(
      'data:image/webp;base64,AAEC',
    );
    expect(mapRasterDataUrl(new Uint8Array([1]), 'image/png')).toBe(
      'data:image/png;base64,AQ==',
    );
  });
});
