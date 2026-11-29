import { describe, expect, it } from 'vitest';

import type { MapDocument } from '@/shared/maps/document';
import { createDefaultMapStyle } from '@/shared/maps/style';
import { MAP_PALETTE_FALLBACK, type MapPalette } from '@/renderer/maps/palette';
import {
  MAP_SVG_MAX_BYTES,
  buildMapSvg,
  type MapSvgExportInput,
} from '@/renderer/maps/editor/svg';
import { sampleDocument, testFeature, testLayer } from './editor-fixtures';

const viewport = {
  center: [0, 0] as const,
  zoom: 4,
  width: 400,
  height: 200,
};

function input(overrides: Partial<MapSvgExportInput> = {}): MapSvgExportInput {
  return {
    document: sampleDocument(),
    visibleLayerIds: ['regions', 'paths', 'places'],
    style: createDefaultMapStyle(),
    palette: MAP_PALETTE_FALLBACK,
    viewport,
    ...overrides,
  };
}

function svgOf(overrides: Partial<MapSvgExportInput> = {}): string {
  const result = buildMapSvg(input(overrides));

  expect(result.ok).toBe(true);

  return result.ok ? result.svg : '';
}

describe('exportación SVG', () => {
  it('es determinista para el mismo documento, estilo y viewport', () => {
    const first = svgOf();
    const second = svgOf();

    expect(first).toBe(second);
    expect(first.indexOf('<?xml')).toBe(0);
    expect(first).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  it('usa dimensiones enteras, viewBox y sin DOCTYPE ni texto', () => {
    const svg = svgOf();

    expect(svg).toContain('width="400" height="200" viewBox="0 0 400 200"');
    expect(svg).not.toContain('DOCTYPE');
    expect(svg).not.toContain('<text');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('Infinity');
    expect(svg).not.toMatch(/\.\d{3,}/);
  });

  it('respeta el orden de capas y features del documento', () => {
    const svg = svgOf();
    const regions = svg.indexOf('<g data-layer-id="regions">');
    const paths = svg.indexOf('<g data-layer-id="paths">');
    const places = svg.indexOf('<g data-layer-id="places">');

    expect(regions).toBeGreaterThan(-1);
    expect(paths).toBeGreaterThan(regions);
    expect(places).toBeGreaterThan(paths);
  });

  it('pinta círculo, línea y polígono con las reglas del documento', () => {
    const svg = svgOf();

    expect(svg).toContain('<circle ');
    expect(svg).toContain('fill-rule="evenodd"');
    expect(svg).toContain('fill="none"');
    expect(svg).not.toContain('marker');
  });

  it('excluye las capas no visibles y cuenta solo lo exportado', () => {
    const result = buildMapSvg(
      input({ visibleLayerIds: ['regions', 'places'] }),
    );

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.svg).not.toContain('data-layer-id="paths"');
    expect(result.featureCount).toBe(2);
    expect(result.viewBox).toBe('0 0 400 200');
  });

  it('no exporta la selección ni propiedades del usuario', () => {
    const document: MapDocument = {
      ...sampleDocument(),
      features: [
        testFeature(
          'secret-feature',
          'places',
          { type: 'Point', coordinates: [0, 0] },
          { notaPrivada: 'no debe salir' },
        ),
      ],
    };
    const plain = svgOf({ document, visibleLayerIds: ['places'] });
    const selected = svgOf({
      document,
      visibleLayerIds: ['places'],
      selectedIds: ['secret-feature'],
    });

    expect(plain).toBe(selected);
    expect(plain).not.toContain('no debe salir');
    expect(plain).not.toContain('secret-feature');
    expect(plain).not.toContain('selection');
  });

  it('escapa el XML de los colores y omite el fondo si se pide', () => {
    const palette: MapPalette = {
      ...MAP_PALETTE_FALLBACK,
      background: 'red<&"',
      colors: {
        ...MAP_PALETTE_FALLBACK.colors,
        moss: 'rgb(1, 2, 3)',
      },
    };
    const svg = svgOf({ palette });

    expect(svg).toContain('fill="red&lt;&amp;&quot;"');

    const withoutBackground = svgOf({ includeBackground: false });

    expect(withoutBackground).not.toContain('<rect');
  });

  it('rechaza un viewport inválido', () => {
    expect(buildMapSvg(input({ viewport: { ...viewport, width: 0 } }))).toEqual(
      { ok: false, error: { code: 'invalid-viewport' } },
    );
    expect(
      buildMapSvg(input({ viewport: { ...viewport, zoom: Number.NaN } })),
    ).toEqual({ ok: false, error: { code: 'invalid-viewport' } });
  });

  it('devuelve un error tipado cuando supera el límite de bytes', () => {
    expect(buildMapSvg(input({ maxBytes: 50 }))).toEqual({
      ok: false,
      error: { code: 'too-large' },
    });
    expect(MAP_SVG_MAX_BYTES).toBe(16 * 1024 * 1024);
  });

  it('no emite capas vacías con contenido ni IDs aleatorios', () => {
    const document: MapDocument = {
      ...sampleDocument(),
      layers: [...sampleDocument().layers, testLayer('empty', 'path')],
    };
    const first = svgOf({ document });
    const second = svgOf({ document });

    expect(first).not.toContain('data-layer-id="empty">\n<path');
    expect(first).toBe(second);
  });
});
