import { describe, expect, it } from 'vitest';

import {
  MAP_STYLE_VERSION,
  createDefaultMapStyle,
  migrateMapStyleV1,
  parseMapStyle,
  parseMapStyleJson,
  resolveMapLayerStyle,
  validateMapStyle,
  type MapStyleV1,
} from '@/shared/maps/style';

function buildV1Style(): MapStyleV1 {
  return {
    format: 'world-craft-map-style',
    version: 1,
    background: null,
    region: { color: 'danger', strokeWidth: 3, opacity: 0.4 },
    path: { color: null, strokeWidth: 2, opacity: 0.9 },
    place: { color: 'ochre', strokeWidth: 1, opacity: 0.8 },
  };
}

describe('estilo v3: migración de v1 y resolución', () => {
  it('migra v1 a v3 conservando null y mapeando color, grosor y place', () => {
    const style = migrateMapStyleV1(buildV1Style());

    expect(style.version).toBe(MAP_STYLE_VERSION);
    expect(style.region).toEqual({
      fill: 'danger',
      stroke: 'danger',
      width: 3,
      opacity: 0.4,
    });
    expect(style.path).toEqual({
      fill: null,
      stroke: null,
      width: 2,
      opacity: 0.9,
    });
    expect(style.point).toEqual({
      fill: 'ochre',
      stroke: 'ochre',
      width: 1,
      opacity: 0.8,
    });
    expect('place' in style).toBe(false);
  });

  it('lee v1 como objeto y como JSON, y escribe v3', () => {
    const v1 = buildV1Style();

    expect(parseMapStyle(v1)).toEqual({
      ok: true,
      style: migrateMapStyleV1(v1),
    });
    expect(parseMapStyleJson(JSON.stringify(v1))).toEqual({
      ok: true,
      style: migrateMapStyleV1(v1),
    });
    expect(parseMapStyle(createDefaultMapStyle())).toEqual({
      ok: true,
      style: createDefaultMapStyle(),
    });
  });

  it('rechaza v1 en escritura y v4 en lectura', () => {
    expect(validateMapStyle(buildV1Style()).ok).toBe(false);
    expect(parseMapStyle({ ...createDefaultMapStyle(), version: 4 }).ok).toBe(
      false,
    );
  });

  it('aplica los valores por defecto por campo y permite sobrescribirlos', () => {
    const style = createDefaultMapStyle();
    const layer = {
      kind: 'path' as const,
      style: { fill: null, stroke: null, width: null, opacity: null },
    };

    expect(resolveMapLayerStyle(style, layer)).toEqual({
      fill: 'ochre',
      stroke: 'ochre',
      width: 2,
      opacity: 0.9,
    });

    expect(
      resolveMapLayerStyle(style, {
        kind: 'path',
        style: { fill: 'danger', stroke: null, width: 5, opacity: null },
      }),
    ).toEqual({ fill: 'danger', stroke: 'ochre', width: 5, opacity: 0.9 });

    const custom = {
      ...style,
      region: {
        fill: 'prussian' as const,
        stroke: 'danger' as const,
        width: 4,
        opacity: 0.6,
      },
    };

    expect(
      resolveMapLayerStyle(custom, {
        kind: 'region',
        style: { fill: null, stroke: null, width: null, opacity: null },
      }),
    ).toEqual({ fill: 'prussian', stroke: 'danger', width: 4, opacity: 0.6 });
  });

  it('respeta los rangos de grosor y opacidad', () => {
    const base = createDefaultMapStyle();

    expect(
      validateMapStyle({
        ...base,
        region: { ...base.region, width: 0.1 },
      }).ok,
    ).toBe(false);
    expect(
      validateMapStyle({
        ...base,
        region: { ...base.region, width: 9 },
      }).ok,
    ).toBe(false);
    expect(
      validateMapStyle({
        ...base,
        region: { ...base.region, opacity: -0.1 },
      }).ok,
    ).toBe(false);
    expect(
      validateMapStyle({
        ...base,
        region: { ...base.region, opacity: 1.1 },
      }).ok,
    ).toBe(false);
  });
});
