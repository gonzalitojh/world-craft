import { describe, expect, it } from 'vitest';

import type { MapDocument } from '@/shared/maps/document';
import { createDefaultMapStyle, type MapStyle } from '@/shared/maps/style';
import {
  computeExportBounds,
  computeExportViewport,
  exportExtentPadding,
  MAP_EXPORT_EXTENT_MIN_PADDING_PX,
  resolveExportViewport,
} from '@/renderer/maps/editor/export-extent';
import { projectToViewport } from '@/renderer/maps/editor/projection';
import { sampleDocument, testDocument, testLayer } from './editor-fixtures';

const viewport = {
  center: [0, 0] as const,
  zoom: 4,
  width: 400,
  height: 200,
};

function styleWithBackground(
  bounds = { west: -10, south: -5, east: 8, north: 10 },
  opacity = 0.6,
): MapStyle {
  return {
    ...createDefaultMapStyle(),
    background: {
      assetId: '0190a5c4-0000-7000-8000-000000000000',
      bounds,
      opacity,
    },
  };
}

describe('extensión de exportación', () => {
  it('une el bbox de las features visibles con los bounds del raster visible', () => {
    const document = sampleDocument();

    expect(
      computeExportBounds(
        document,
        ['regions', 'paths', 'places'],
        styleWithBackground(),
      ),
    ).toEqual({ west: -10, south: -5, east: 8, north: 10, zoom: null });

    expect(
      computeExportBounds(document, ['regions'], createDefaultMapStyle()),
    ).toEqual({ west: 0, south: 0, east: 4, north: 4, zoom: null });
  });

  it('ignora el raster a opacidad 0 y devuelve null sin contenido', () => {
    expect(
      computeExportBounds(
        sampleDocument(),
        [],
        styleWithBackground({ west: -10, south: -5, east: 8, north: 10 }, 0),
      ),
    ).toBeNull();

    const empty: MapDocument = testDocument([testLayer('places', 'point')], []);

    expect(
      computeExportBounds(empty, ['places'], createDefaultMapStyle()),
    ).toBeNull();
    expect(
      computeExportViewport(
        empty,
        ['places'],
        createDefaultMapStyle(),
        viewport.width,
        viewport.height,
      ),
    ).toBeNull();
  });

  it('calcula un padding del 8 % del lado menor con mínimo 16 px', () => {
    expect(exportExtentPadding(400, 200)).toBe(
      MAP_EXPORT_EXTENT_MIN_PADDING_PX,
    );
    expect(exportExtentPadding(1000, 1000)).toBe(80);
    expect(exportExtentPadding(Number.NaN, 0)).toBe(
      MAP_EXPORT_EXTENT_MIN_PADDING_PX,
    );
  });

  it('encaja la unión con padding y mantiene ancho y alto', () => {
    const document = sampleDocument();
    const style = styleWithBackground();
    const result = computeExportViewport(
      document,
      ['regions', 'paths', 'places'],
      style,
      viewport.width,
      viewport.height,
    );

    expect(result).not.toBeNull();

    if (result === null) {
      return;
    }

    expect(result.width).toBe(viewport.width);
    expect(result.height).toBe(viewport.height);

    const padding = exportExtentPadding(viewport.width, viewport.height);
    const corners = [
      projectToViewport([-10, 10], result),
      projectToViewport([8, -5], result),
    ];

    for (const corner of corners) {
      expect(corner.x).toBeGreaterThanOrEqual(padding - 0.5);
      expect(corner.x).toBeLessThanOrEqual(viewport.width - padding + 0.5);
      expect(corner.y).toBeGreaterThanOrEqual(padding - 0.5);
      expect(corner.y).toBeLessThanOrEqual(viewport.height - padding + 0.5);
    }
  });

  it('resuelve la extensión actual o la completa y cae a la actual sin contenido', () => {
    expect(
      resolveExportViewport(
        sampleDocument(),
        ['regions', 'paths', 'places'],
        createDefaultMapStyle(),
        viewport,
        'current',
      ),
    ).toBe(viewport);

    const full = resolveExportViewport(
      sampleDocument(),
      ['regions', 'paths', 'places'],
      createDefaultMapStyle(),
      viewport,
      'full',
    );

    expect(full).not.toBe(viewport);
    expect(full.width).toBe(viewport.width);
    expect(full.center).not.toEqual(viewport.center);

    const empty: MapDocument = testDocument([testLayer('places', 'point')], []);

    expect(
      resolveExportViewport(
        empty,
        ['places'],
        createDefaultMapStyle(),
        viewport,
        'full',
      ),
    ).toBe(viewport);
  });
});
