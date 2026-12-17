import { describe, expect, it } from 'vitest';

import {
  SETTINGS_HASH,
  isPersistedView,
  resolveAppView,
} from '@/renderer/shell/routes';

describe('rutas por hash del shell', () => {
  it('exporta el hash documentado de Ajustes', () => {
    expect(SETTINGS_HASH).toBe('#/settings');
  });

  it('resuelve Ajustes y Muestras', () => {
    expect(resolveAppView(SETTINGS_HASH)).toBe('settings');
    expect(resolveAppView('#/internal/samples')).toBe('samples');
  });

  it('tolera mayúsculas y espacios sobrantes', () => {
    expect(resolveAppView(' #/Settings ')).toBe('settings');
    expect(resolveAppView('#/INTERNAL/SAMPLES\n')).toBe('samples');
  });

  it('no trata Grafo como vista global del shell', () => {
    // `graph` es una sección del mundo, ya registrada en el rail y en
    // WORLD_SECTIONS: no tiene hash propio ni se recuerda como última vista.
    expect(resolveAppView('#/graph')).toBeNull();
    expect(isPersistedView('graph')).toBe(false);
  });

  it('no trata Escritura como vista global del shell', () => {
    // `writing` es una sección del mundo, no un destino del rail: no tiene
    // hash propio ni se recuerda como última vista.
    expect(resolveAppView('#/writing')).toBeNull();
    expect(isPersistedView('writing')).toBe(false);
  });

  it('nunca persiste las vistas internas en lastView', () => {
    expect(isPersistedView('samples')).toBe(false);
    expect(isPersistedView('worlds')).toBe(true);
    expect(isPersistedView('settings')).toBe(true);
    expect(isPersistedView('maps')).toBe(true);
    expect(isPersistedView('map')).toBe(true);
  });

  it('devuelve null para hashes vacíos o desconocidos', () => {
    for (const hash of [
      '',
      '   ',
      '#',
      '#/',
      '#/settings/extra',
      '#/ajustes',
      '#/internal',
      '#/samples',
      '#/maps',
      '#/map',
      '/settings',
      'settings',
    ]) {
      expect(resolveAppView(hash), hash).toBeNull();
    }
  });
});
