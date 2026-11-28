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

describe('estilo de mapa v1', () => {
  it('usa roles nulos por defecto y resuelve los tokens por tipo', () => {
    expect(DEFAULT_MAP_STYLE.background).toBeNull();
    expect(DEFAULT_MAP_STYLE.region.color).toBeNull();
    expect(resolveMapColorRole(DEFAULT_MAP_STYLE, 'region')).toBe('moss');
    expect(resolveMapColorRole(DEFAULT_MAP_STYLE, 'path')).toBe('ochre');
    expect(resolveMapColorRole(DEFAULT_MAP_STYLE, 'place')).toBe('prussian');
    expect(resolveMapColorToken(DEFAULT_MAP_STYLE, 'path')).toBe(
      MAP_COLOR_TOKENS.ochre,
    );
  });

  it('acepta un rol explícito y no hex libres', () => {
    const style = {
      ...createDefaultMapStyle(),
      region: { color: 'danger' as const, strokeWidth: 2, opacity: 0.5 },
    };

    expect(validateMapStyle(style)).toEqual({ ok: true, style });

    const hex = {
      ...style,
      region: { color: '#ff0000', strokeWidth: 2, opacity: 0.5 },
    };
    expect(validateMapStyle(hex).ok).toBe(false);
  });

  it('rechaza un fondo guardado, versiones y campos extra', () => {
    for (const value of [
      { ...createDefaultMapStyle(), background: 'white' },
      { ...createDefaultMapStyle(), version: 2 },
      { ...createDefaultMapStyle(), extra: true },
      { ...createDefaultMapStyle(), region: { color: null } },
    ]) {
      expect(validateMapStyle(value).ok).toBe(false);
    }
  });

  it('serializa y vuelve a leer el estilo', () => {
    const style = createDefaultMapStyle();
    const text = serializeMapStyle(style);

    expect(text.endsWith('\n')).toBe(true);
    expect(parseMapStyleJson(text)).toEqual({ ok: true, style });
    expect(parseMapStyleJson('{')).toEqual({ ok: false });
  });
});
