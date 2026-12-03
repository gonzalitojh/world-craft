import { describe, expect, it } from 'vitest';

import {
  moveRasterLayer,
  normalizeRasterScale,
  setRasterLayerLocked,
  setRasterLayerOpacity,
  setRasterLayerVisible,
  setRasterMetersPerPixel,
} from '@/renderer/raster/layers';
import {
  createEmptyMapDocumentV4,
  type MapDocumentV4,
} from '@/shared/maps/document-v4';

function documentWithScale(
  metersPerPixel = 1,
  overrides: Partial<MapDocumentV4> = {},
): MapDocumentV4 {
  return {
    ...createEmptyMapDocumentV4({ canvas: { metersPerPixel } }),
    ...overrides,
  };
}

function layerIds(document: MapDocumentV4): readonly string[] {
  return document.layers.map((layer) => layer.id);
}

describe('capas raster: orden', () => {
  it('sube una capa hacia el frente y baja hacia el fondo', () => {
    const document = createEmptyMapDocumentV4();
    const up = moveRasterLayer(document, 'terrain', 'up');
    const down = moveRasterLayer(document, 'annotations', 'down');

    expect(layerIds(up)).toEqual([
      'water',
      'terrain',
      'relief',
      'vegetation',
      'routes',
      'annotations',
    ]);
    expect(layerIds(down)).toEqual([
      'terrain',
      'water',
      'relief',
      'vegetation',
      'annotations',
      'routes',
    ]);
    // El documento original no se muta.
    expect(layerIds(document)).toEqual([
      'terrain',
      'water',
      'relief',
      'vegetation',
      'routes',
      'annotations',
    ]);
  });

  it('devuelve el mismo documento en los extremos o con una capa desconocida', () => {
    const document = createEmptyMapDocumentV4();

    expect(moveRasterLayer(document, 'annotations', 'up')).toBe(document);
    expect(moveRasterLayer(document, 'terrain', 'down')).toBe(document);
    expect(moveRasterLayer(document, 'buildings' as never, 'up')).toBe(
      document,
    );
  });

  it('conserva las operaciones y el resto de capas al reordenar', () => {
    const document = documentWithScale(1, {
      operations: [
        {
          kind: 'path',
          id: 'path-1',
          layerId: 'routes',
          seed: 1,
          points: [{ x: 10, y: 10 }],
          width: 6,
          color: '#8c6d2f',
          rank: 'primary',
        },
      ],
    });
    const moved = moveRasterLayer(document, 'routes', 'up');

    expect(moved.operations).toBe(document.operations);
    expect(moved.canvas).toBe(document.canvas);
    expect(moved.layers).toHaveLength(6);
  });
});

describe('capas raster: visibilidad y bloqueo', () => {
  it('oculta y vuelve a mostrar una capa sin mutar el documento', () => {
    const document = createEmptyMapDocumentV4();
    const hidden = setRasterLayerVisible(document, 'water', false);

    expect(hidden).not.toBe(document);
    expect(hidden.layers.find((layer) => layer.id === 'water')?.visible).toBe(
      false,
    );
    expect(document.layers.find((layer) => layer.id === 'water')?.visible).toBe(
      true,
    );

    const shown = setRasterLayerVisible(hidden, 'water', true);

    expect(shown.layers.find((layer) => layer.id === 'water')?.visible).toBe(
      true,
    );
  });

  it('bloquea y desbloquea una capa', () => {
    const document = createEmptyMapDocumentV4();
    const locked = setRasterLayerLocked(document, 'relief', true);

    expect(locked.layers.find((layer) => layer.id === 'relief')?.locked).toBe(
      true,
    );
    expect(setRasterLayerLocked(locked, 'relief', true)).toBe(locked);
    expect(setRasterLayerLocked(document, 'relief', 'yes' as never)).toBe(
      document,
    );
  });

  it('devuelve el mismo documento sin cambios y con una capa inexistente', () => {
    const document = createEmptyMapDocumentV4();

    expect(setRasterLayerVisible(document, 'terrain', true)).toBe(document);
    expect(setRasterLayerVisible(document, 'missing' as never, false)).toBe(
      document,
    );
  });
});

describe('capas raster: opacidad', () => {
  it('normaliza la opacidad a tres decimales y la acota a 0–1', () => {
    const document = createEmptyMapDocumentV4();
    const opacity = setRasterLayerOpacity(document, 'vegetation', 0.33333);

    expect(
      opacity.layers.find((layer) => layer.id === 'vegetation')?.opacity,
    ).toBe(0.333);

    expect(
      setRasterLayerOpacity(document, 'vegetation', -2).layers.find(
        (layer) => layer.id === 'vegetation',
      )?.opacity,
    ).toBe(0);
    expect(
      setRasterLayerOpacity(document, 'vegetation', 9).layers.find(
        (layer) => layer.id === 'vegetation',
      )?.opacity,
    ).toBe(1);
  });

  it('ignora una opacidad no finita o sin cambios', () => {
    const document = createEmptyMapDocumentV4();

    expect(setRasterLayerOpacity(document, 'terrain', 1)).toBe(document);
    expect(setRasterLayerOpacity(document, 'terrain', Number.NaN)).toBe(
      document,
    );
    expect(
      setRasterLayerOpacity(document, 'terrain', Number.POSITIVE_INFINITY),
    ).toBe(document);
  });
});

describe('capas raster: escala del lienzo', () => {
  it('normaliza y valida la escala a seis decimales', () => {
    expect(normalizeRasterScale(2)).toBe(2);
    expect(normalizeRasterScale(2.1234567)).toBe(2.123457);
    expect(normalizeRasterScale(1e-9)).toBeNull();
    expect(normalizeRasterScale(0)).toBeNull();
    expect(normalizeRasterScale(-1)).toBeNull();
    expect(normalizeRasterScale(Number.NaN)).toBeNull();
    expect(normalizeRasterScale(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('normaliza la escala a seis decimales y devuelve el mismo documento igual', () => {
    const document = createEmptyMapDocumentV4();
    const scaled = setRasterMetersPerPixel(document, 2.1234567);

    expect(scaled).not.toBe(document);
    expect(scaled.canvas.metersPerPixel).toBe(2.123457);
    expect(scaled.canvas.width).toBe(document.canvas.width);
    expect(setRasterMetersPerPixel(scaled, 2.1234567)).toBe(scaled);
  });

  it('rechaza escalas no finitas, no positivas o que redondean a cero', () => {
    const document = createEmptyMapDocumentV4();

    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1e-9]) {
      expect(setRasterMetersPerPixel(document, value)).toBe(document);
    }
  });
});
