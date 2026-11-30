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

  it('pinta etiquetas escapadas con halo, tamaño y color de rol', () => {
    const document: MapDocument = {
      ...sampleDocument(),
      features: [
        {
          ...sampleDocument().features[2]!,
          label: {
            text: 'A < B & "C"',
            size: 18,
            color: 'ochre',
            halo: true,
          },
        },
      ],
    };
    const result = buildMapSvg(
      input({ document, visibleLayerIds: ['places'] }),
    );

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.labelCount).toBe(1);
    expect(result.svg).toContain('<g data-layer="labels">');
    expect(result.svg).toContain('>A &lt; B &amp; &quot;C&quot;</text>');
    expect(result.svg).not.toContain('>A < B');
    expect(result.svg).toContain('font-size="18"');
    expect(result.svg).toContain(`fill="${MAP_PALETTE_FALLBACK.labelColors.ochre}"`);
    expect(result.svg).toContain('paint-order="stroke fill"');
    expect(result.svg).toContain(
      `stroke="${MAP_PALETTE_FALLBACK.raised}"`,
    );
  });

  it('no pinta etiquetas de capas ocultas ni si se desactivan', () => {
    const document: MapDocument = {
      ...sampleDocument(),
      features: [
        {
          ...sampleDocument().features[2]!,
          label: {
            text: 'Puerto',
            size: 14,
            color: null,
            halo: false,
          },
        },
      ],
    };

    expect(
      buildMapSvg(
        input({ document, visibleLayerIds: ['regions', 'paths'] }),
      ).ok,
    ).toBe(true);
    expect(
      svgOf({ document, visibleLayerIds: ['regions', 'paths'] }),
    ).not.toContain('Puerto');
    expect(svgOf({ document, includeLabels: false })).not.toContain('Puerto');
    expect(svgOf({ document })).toContain('Puerto');
  });

  it('pinta escala y leyenda después de las etiquetas y sin truncar filas', () => {
    const svg = svgOf({
      scaleBar: { label: '20 km', widthPx: 96 },
      legend: {
        title: 'Leyenda',
        rows: Array.from({ length: 10 }, (_, index) => ({
          label: `Capa ${index + 1} · Musgo`,
          count: index + 1,
          fill: '#2e5b45',
          stroke: '#7d847c',
        })),
      },
    });

    expect(svg).toContain('data-layer="scale-bar"');
    expect(svg).toContain('>20 km</text>');
    expect(svg).toContain('data-layer="legend"');
    expect(svg).toContain('>Leyenda</text>');
    expect(svg).toContain('>Capa 10 · Musgo</text>');
    expect(svg).toContain('>10</text>');
    expect(svg.indexOf('data-layer="scale-bar"')).toBeGreaterThan(
      svg.indexOf('data-layer="labels"') === -1
        ? svg.indexOf('<g data-layer-id="places">')
        : svg.indexOf('data-layer="labels"'),
    );
  });

  it('incrusta el raster bajo los vectores y valida la data URL', () => {
    const style = createDefaultMapStyle();
    const bounds = { west: 0, south: 0, east: 2, north: 2 };
    const svg = svgOf({
      background: {
        dataUrl: 'data:image/webp;base64,AAAA',
        bounds,
        opacity: 0.5,
      },
    });

    expect(svg).toContain('<image ');
    expect(svg).toContain('href="data:image/webp;base64,AAAA"');
    expect(svg).toContain('opacity="0.5"');
    expect(svg.indexOf('<image ')).toBeLessThan(
      svg.indexOf('<g data-layer-id="regions">'),
    );

    const rejected = svgOf({
      background: {
        dataUrl: 'javascript:alert(1)',
        bounds,
        opacity: 0.5,
      },
    });

    expect(rejected).not.toContain('javascript:alert');
    expect(rejected).not.toContain('<image ');
    expect(style.background).toBeNull();
  });

  it('el modo overlay solo pinta etiquetas, escala y leyenda', () => {
    const document: MapDocument = {
      ...sampleDocument(),
      features: [
        {
          ...sampleDocument().features[2]!,
          label: {
            text: 'Puerto',
            size: 14,
            color: null,
            halo: true,
          },
        },
      ],
    };
    const overlay = svgOf({
      document,
      overlayOnly: true,
      scaleBar: { label: '20 km', widthPx: 96 },
      legend: {
        title: 'Leyenda',
        rows: [
          {
            label: 'Lugares · Pizarra',
            count: 1,
            fill: '#4c6672',
            stroke: '#7d847c',
          },
        ],
      },
    });

    expect(overlay).toContain('data-layer="labels"');
    expect(overlay).toContain('>Puerto</text>');
    expect(overlay).toContain('data-layer="scale-bar"');
    expect(overlay).toContain('data-layer="legend"');
    expect(overlay).not.toContain('data-layer-id="regions"');
    expect(overlay).not.toContain('<circle ');
    expect(overlay).not.toContain('<rect x="0" y="0"');
  });

  it('la extensión completa conserva las dimensiones y recalcula la proyección', () => {
    const current = buildMapSvg(input());
    const full = buildMapSvg(input({ extent: 'full' }));
    const fullAgain = buildMapSvg(input({ extent: 'full' }));

    expect(current.ok && full.ok).toBe(true);

    if (!current.ok || !full.ok || !fullAgain.ok) {
      return;
    }

    expect(full.viewBox).toBe(current.viewBox);
    expect(full.svg).not.toBe(current.svg);
    expect(full.svg).toBe(fullAgain.svg);
  });
});
