import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MAP_STYLE,
  MAP_COLOR_TOKENS,
  createDefaultMapStyle,
  parseMapStyleJson,
  resolveMapColorRole,
  resolveMapColorToken,
  serializeMapStyle,
  validateMapStyle,
} from '@/shared/maps/style';

describe('estilo de mapa v3', () => {
  it('usa roles nulos por defecto y resuelve los tokens por tipo', () => {
    expect(DEFAULT_MAP_STYLE.background).toBeNull();
    expect(DEFAULT_MAP_STYLE.region.fill).toBeNull();
    expect(DEFAULT_MAP_STYLE.region.stroke).toBeNull();
    expect(DEFAULT_MAP_STYLE.region.width).toBe(1.5);
    expect(DEFAULT_MAP_STYLE.region.opacity).toBe(0.35);
    expect(resolveMapColorRole(DEFAULT_MAP_STYLE, 'region')).toBe('moss');
    expect(resolveMapColorRole(DEFAULT_MAP_STYLE, 'path')).toBe('ochre');
    expect(resolveMapColorRole(DEFAULT_MAP_STYLE, 'point')).toBe('prussian');
    expect(resolveMapColorToken(DEFAULT_MAP_STYLE, 'path')).toBe(
      MAP_COLOR_TOKENS.ochre,
    );
  });

  it('acepta un rol explícito y no hex libres', () => {
    const style = {
      ...createDefaultMapStyle(),
      region: {
        fill: 'danger' as const,
        stroke: 'moss' as const,
        width: 2,
        opacity: 0.5,
      },
    };

    expect(validateMapStyle(style)).toEqual({ ok: true, style });

    const hex = {
      ...style,
      region: { ...style.region, fill: '#ff0000' },
    };
    expect(validateMapStyle(hex).ok).toBe(false);
  });

  it('rechaza fondos con forma inválida, versiones anteriores y campos extra', () => {
    for (const value of [
      { ...createDefaultMapStyle(), background: 'white' },
      { ...createDefaultMapStyle(), version: 1 },
      { ...createDefaultMapStyle(), version: 2 },
      { ...createDefaultMapStyle(), extra: true },
      { ...createDefaultMapStyle(), region: { fill: null } },
      {
        ...createDefaultMapStyle(),
        region: { ...createDefaultMapStyle().region, width: null },
      },
    ]) {
      expect(validateMapStyle(value).ok).toBe(false);
    }
  });

  it('serializa y vuelve a leer el estilo v3', () => {
    const style = createDefaultMapStyle();
    const text = serializeMapStyle(style);

    expect(text.endsWith('\n')).toBe(true);
    expect(parseMapStyleJson(text)).toEqual({ ok: true, style });
    expect(parseMapStyleJson('{')).toEqual({ ok: false });
  });
});
