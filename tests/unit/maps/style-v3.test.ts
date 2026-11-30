import { describe, expect, it } from 'vitest';

import {
  MAP_ASSET_ID_PATTERN,
  MAP_STYLE_VERSION,
  createDefaultMapStyle,
  hasMapBackground,
  migrateMapStyleV1,
  parseMapStyle,
  parseMapStyleJson,
  resolveMapBackground,
  serializeMapStyle,
  validateMapStyle,
  type MapBackground,
  type MapStyle,
  type MapStyleV1,
  type MapStyleV2,
} from '@/shared/maps/style';

const ASSET_ID = '0190a5c4-0000-7000-8000-000000000000';

function makeBackground(overrides: Partial<MapBackground> = {}): MapBackground {
  return {
    assetId: ASSET_ID,
    bounds: { west: -10.5, south: 35, east: 5.5, north: 44 },
    opacity: 0.8,
    ...overrides,
  };
}

function withBackground(background: MapBackground | null): MapStyle {
  return { ...createDefaultMapStyle(), background };
}

describe('estilo v3: fondo raster local', () => {
  it('usa la versión 3 y un fondo nulo por defecto', () => {
    expect(MAP_STYLE_VERSION).toBe(3);
    expect(createDefaultMapStyle().version).toBe(3);
    expect(createDefaultMapStyle().background).toBeNull();
    expect(MAP_ASSET_ID_PATTERN.test(ASSET_ID)).toBe(true);
  });

  it('acepta un fondo con UUID v7, bounds WGS84 ordenados y opacidad entre 0 y 1', () => {
    const style = withBackground(makeBackground());

    expect(validateMapStyle(style)).toEqual({ ok: true, style });
    expect(hasMapBackground(style)).toBe(true);
    expect(resolveMapBackground(style)).toEqual(makeBackground());

    // Los extremos exactos de WGS84 son válidos.
    expect(
      validateMapStyle(
        withBackground(
          makeBackground({
            bounds: { west: -180, south: -90, east: 180, north: 90 },
          }),
        ),
      ).ok,
    ).toBe(true);
  });

  it('rechaza fondos con assetId, bounds u opacidad inválidos', () => {
    const invalid: unknown[] = [
      withBackground(makeBackground({ assetId: 'no-es-uuid' })),
      withBackground(makeBackground({ assetId: ASSET_ID.toUpperCase() })),
      withBackground(
        makeBackground({
          assetId: '0190a5c4-0000-4000-8000-000000000000',
        }),
      ),
      withBackground(
        makeBackground({
          bounds: { west: 10, south: 35, east: -10, north: 44 },
        }),
      ),
      withBackground(
        makeBackground({
          bounds: { west: -10, south: 44, east: 10, north: 35 },
        }),
      ),
      withBackground(
        makeBackground({
          bounds: {
            west: Number.NaN,
            south: 35,
            east: 10,
            north: 44,
          },
        }),
      ),
      // Fuera del rango WGS84: longitud, latitud y ambos extremos.
      withBackground(
        makeBackground({
          bounds: { west: -181, south: 35, east: 10, north: 44 },
        }),
      ),
      withBackground(
        makeBackground({
          bounds: { west: -10, south: 35, east: 181, north: 44 },
        }),
      ),
      withBackground(
        makeBackground({
          bounds: { west: -10, south: -91, east: 10, north: 44 },
        }),
      ),
      withBackground(
        makeBackground({
          bounds: { west: -10, south: 35, east: 10, north: 91 },
        }),
      ),
      withBackground(makeBackground({ opacity: -0.1 })),
      withBackground(makeBackground({ opacity: 1.1 })),
      withBackground({
        ...makeBackground(),
        // El raster no guarda zoom; un campo extra invalida el fondo.
        bounds: { west: -10, south: 35, east: 10, north: 44, zoom: 3 },
      } as unknown as MapBackground),
      { ...createDefaultMapStyle(), background: '#fff' },
    ];

    for (const style of invalid) {
      expect(validateMapStyle(style).ok).toBe(false);
    }
  });

  it('lee v1 y v2 y devuelve v3 con fondo nulo', () => {
    const v1: MapStyleV1 = {
      format: 'world-craft-map-style',
      version: 1,
      background: null,
      region: { color: 'danger', strokeWidth: 3, opacity: 0.4 },
      path: { color: null, strokeWidth: 2, opacity: 0.9 },
      place: { color: 'ochre', strokeWidth: 1, opacity: 0.8 },
    };
    const migratedV1 = parseMapStyle(v1);

    expect(migratedV1.ok).toBe(true);

    if (migratedV1.ok) {
      expect(migratedV1.style.version).toBe(3);
      expect(migratedV1.style.background).toBeNull();
      expect(migratedV1.style.point).toEqual(migrateMapStyleV1(v1).point);
    }

    const v2: MapStyleV2 = {
      format: 'world-craft-map-style',
      version: 2,
      background: null,
      region: { fill: 'danger', stroke: null, width: 3, opacity: 0.4 },
      path: { fill: null, stroke: null, width: 2, opacity: 0.9 },
      point: { fill: 'ochre', stroke: 'ochre', width: 1, opacity: 0.8 },
    };
    const migratedV2 = parseMapStyle(v2);

    expect(migratedV2.ok).toBe(true);

    if (migratedV2.ok) {
      expect(migratedV2.style).toEqual({
        ...v2,
        version: 3,
      });
    }
  });

  it('rechaza v2 y v4 en la puerta de escritura', () => {
    expect(
      validateMapStyle({ ...createDefaultMapStyle(), version: 2 }).ok,
    ).toBe(false);
    expect(
      validateMapStyle({ ...createDefaultMapStyle(), version: 4 }).ok,
    ).toBe(false);
  });

  it('hace round-trip estable de un estilo v3 con fondo', () => {
    const style = withBackground(makeBackground());
    const text = serializeMapStyle(style);

    expect(text.endsWith('\n')).toBe(true);
    expect(parseMapStyleJson(text)).toEqual({ ok: true, style });
    expect(parseMapStyleJson('{')).toEqual({ ok: false });
  });

  it('resuelve el fondo solo cuando existe', () => {
    const empty = createDefaultMapStyle();

    expect(hasMapBackground(empty)).toBe(false);
    expect(resolveMapBackground(empty)).toBeNull();
  });
});
