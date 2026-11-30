import { describe, expect, it } from 'vitest';

import {
  MAP_BACKGROUND_DEFAULT_OPACITY,
  clampMapBackgroundOpacity,
  createMapBackground,
  isValidMapBackgroundBounds,
  withMapBackground,
  withMapBackgroundBounds,
  withMapBackgroundOpacity,
} from '@/renderer/maps/editor/background';
import { createMapAutosave } from '@/renderer/maps/editor/autosave';
import { createEmptyMapDocument } from '@/shared/maps/document';
import {
  createDefaultMapStyle,
  serializeMapStyle,
  validateMapStyle,
  parseMapStyleJson,
  type MapStyle,
} from '@/shared/maps/style';

const bounds = { west: -10, south: 35, east: 5, north: 44 };

describe('fondo raster del estilo', () => {
  it('crea la referencia con la opacidad inicial y sin mutar los bounds', () => {
    const source = { ...bounds };
    const background = createMapBackground(
      '0190a5c4-0000-7000-8000-000000000000',
      source,
    );

    expect(background.opacity).toBe(MAP_BACKGROUND_DEFAULT_OPACITY);
    expect(background.bounds).toEqual(bounds);
    expect(background.bounds).not.toBe(source);
    source.west = -20;
    expect(background.bounds.west).toBe(-10);
  });

  it('acota la opacidad y trata los valores no finitos como 0', () => {
    expect(clampMapBackgroundOpacity(-1)).toBe(0);
    expect(clampMapBackgroundOpacity(2)).toBe(1);
    expect(clampMapBackgroundOpacity(Number.NaN)).toBe(0);
    expect(clampMapBackgroundOpacity(0.25)).toBe(0.25);
  });

  it('valida bounds finitos, en rango y no invertidos', () => {
    expect(isValidMapBackgroundBounds(bounds)).toBe(true);
    expect(isValidMapBackgroundBounds({ ...bounds, west: 10, east: -10 })).toBe(
      false,
    );
    expect(
      isValidMapBackgroundBounds({ ...bounds, south: 50, north: 40 }),
    ).toBe(false);
    expect(isValidMapBackgroundBounds({ ...bounds, east: 181 })).toBe(false);
    expect(isValidMapBackgroundBounds({ ...bounds, west: Number.NaN })).toBe(
      false,
    );
  });

  it('actualiza el fondo de forma inmutable y mantiene el estilo válido', () => {
    const base = createDefaultMapStyle();
    const background = createMapBackground(
      '0190a5c4-0000-7000-8000-000000000000',
      bounds,
    );
    const withBackground = withMapBackground(base, background);

    expect(withBackground).not.toBe(base);
    expect(base.background).toBeNull();
    expect(withBackground.background).toEqual(background);
    expect(validateMapStyle(withBackground).ok).toBe(true);

    const opaque = withMapBackgroundOpacity(withBackground, 0.5);

    expect(opaque).not.toBe(withBackground);
    expect(opaque.background?.opacity).toBe(0.5);
    expect(validateMapStyle(opaque).ok).toBe(true);
    expect(withBackground.background?.opacity).toBe(
      MAP_BACKGROUND_DEFAULT_OPACITY,
    );

    const moved = withMapBackgroundBounds(opaque, {
      west: 0,
      south: 40,
      east: 1,
      north: 41,
    });

    expect(moved.background?.bounds).toEqual({
      west: 0,
      south: 40,
      east: 1,
      north: 41,
    });
    expect(validateMapStyle(moved).ok).toBe(true);
    expect(opaque.background?.bounds).toEqual(bounds);
  });

  it('no cambia nada si la opacidad o los bounds son los mismos o inválidos', () => {
    const background = createMapBackground(
      '0190a5c4-0000-7000-8000-000000000000',
      bounds,
    );
    const style = withMapBackground(createDefaultMapStyle(), background);

    expect(withMapBackgroundOpacity(style, background.opacity)).toBe(style);
    expect(withMapBackgroundBounds(style, bounds)).toBe(style);
    expect(
      withMapBackgroundBounds(style, { ...bounds, west: 10, east: -10 }),
    ).toBe(style);
    expect(withMapBackgroundOpacity(createDefaultMapStyle(), 0.4)).toEqual(
      createDefaultMapStyle(),
    );
  });

  it('serializa y vuelve a leer el estilo con el fondo intacto', () => {
    const background = createMapBackground(
      '0190a5c4-0000-7000-8000-000000000000',
      bounds,
      0.6,
    );
    const style = withMapBackground(createDefaultMapStyle(), background);
    const parsed = parseMapStyleJson(serializeMapStyle(style));

    expect(parsed.ok).toBe(true);
    expect(parsed.ok ? parsed.style.background : null).toEqual(background);
  });

  it('el autoguardado sigue guardando el documento con el estilo nuevo', async () => {
    let style: MapStyle = createDefaultMapStyle();
    const savedStyles: MapStyle[] = [];
    const autosave = createMapAutosave({
      initialRevision: 1,
      save: async (_document, baseRevision) => {
        savedStyles.push(style);

        return { status: 'saved', revision: baseRevision + 1 };
      },
    });
    const document = createEmptyMapDocument();

    autosave.schedule(document);
    await autosave.flush();

    expect(savedStyles).toHaveLength(1);
    expect(savedStyles[0]?.background).toBeNull();

    const background = createMapBackground(
      '0190a5c4-0000-7000-8000-000000000000',
      bounds,
    );

    style = withMapBackground(style, background);
    autosave.schedule(document);
    await autosave.flush();

    expect(savedStyles).toHaveLength(2);
    expect(savedStyles[1]?.background).toEqual(background);
    expect(autosave.getState().state).toBe('saved');
    autosave.dispose();
  });
});
