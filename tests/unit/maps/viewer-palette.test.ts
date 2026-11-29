import { describe, expect, it } from 'vitest';

import {
  resolveMapPalette,
  MAP_PALETTE_FALLBACK,
} from '@/renderer/maps/palette';

describe('paleta del visor de mapas', () => {
  it('resuelve los roles del tema y conserva las reservas si falta un token', () => {
    const values: Record<string, string> = {
      '--wc-map-bg': '#101010',
      '--wc-map-frame': '#202020',
      '--entity-moss': '#303030',
      '--entity-ochre': '#404040',
      '--entity-prussian': '#505050',
      '--entity-danger': '#606060',
      '--surface-raised': '#707070',
      '--focus': '#808080',
      '--border-strong': '#909090',
    };
    const palette = resolveMapPalette((token) => values[token] ?? '');

    expect(palette.background).toBe('#101010');
    expect(palette.frame).toBe('#202020');
    expect(palette.raised).toBe('#707070');
    expect(palette.selection).toBe('#808080');
    expect(palette.strong).toBe('#909090');
    expect(palette.colors).toEqual({
      moss: '#303030',
      ochre: '#404040',
      prussian: '#505050',
      danger: '#606060',
    });
  });

  it('cae en las reservas con un lector vacío', () => {
    const palette = resolveMapPalette(() => '   ');

    expect(palette).toEqual(MAP_PALETTE_FALLBACK);
  });
});
