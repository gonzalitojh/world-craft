import { describe, expect, it } from 'vitest';

import type { MapDocument } from '@/shared/maps/document';
import { createDefaultMapStyle } from '@/shared/maps/style';
import { MAP_PALETTE_FALLBACK } from '@/renderer/maps/palette';
import {
  DEFAULT_MAP_EXPORT_OPTIONS,
  MAP_EXPORT_FALLBACK_NAME,
  MAP_EXPORT_NAME_MAX_LENGTH,
  MAP_PNG_MAX_HEIGHT,
  MAP_PNG_MAX_WIDTH,
  MAP_PNG_MIN_WIDTH,
  MAP_SVG_BACKGROUND_MAX_BYTES,
  backgroundDataUrlFits,
  buildGeoJsonExport,
  buildPngPlan,
  buildSvgExport,
  resolveMapExportOptions,
  sanitizeMapExportName,
  suggestMapExportName,
} from '@/renderer/maps/editor/export-plan';
import { computeExportViewport } from '@/renderer/maps/editor/export-extent';
import { sampleDocument } from './editor-fixtures';

const viewport = {
  center: [0, 0] as const,
  zoom: 4,
  width: 400,
  height: 200,
};

const camera = {
  center: [0, 0] as const,
  zoom: 4,
  bearing: 0 as const,
  pitch: 0 as const,
};

describe('plan de exportación', () => {
  it('exporta solo las features de las capas visibles a GeoJSON', () => {
    const result = buildGeoJsonExport(sampleDocument(), ['regions', 'places']);

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    const collection = JSON.parse(result.text) as {
      type: string;
      features: readonly { properties: Record<string, unknown> }[];
    };

    expect(result.featureCount).toBe(2);
    expect(collection.type).toBe('FeatureCollection');
    expect(collection.features).toHaveLength(2);
    expect(
      collection.features.map(
        (feature) => feature.properties.worldCraftLayerId,
      ),
    ).toEqual(['regions', 'places']);
    expect(result.bytes).toBe(result.content.byteLength);
    expect(new TextDecoder().decode(result.content)).toBe(result.text);
  });

  it('es determinista y respeta el orden del documento', () => {
    const first = buildGeoJsonExport(sampleDocument(), [
      'regions',
      'paths',
      'places',
    ]);
    const second = buildGeoJsonExport(sampleDocument(), [
      'regions',
      'paths',
      'places',
    ]);

    expect(first.ok && first.text).toBe(second.ok ? second.text : '');
  });

  it('devuelve el SVG del viewport a través del plan', () => {
    const result = buildSvgExport(
      sampleDocument(),
      ['regions'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      viewport,
    );

    expect(result.ok).toBe(true);
    expect(result.ok && result.featureCount).toBe(1);
    expect(result.ok && result.svg).toContain('data-layer-id="regions"');
  });

  it('calcula un PNG de al menos 1920 px y como mucho 4096×2304', () => {
    const small = buildPngPlan(
      sampleDocument(),
      ['regions', 'paths', 'places'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      camera,
      480,
      370,
    );

    expect(small.width).toBe(MAP_PNG_MIN_WIDTH);
    expect(small.height).toBe(1_480);

    const large = buildPngPlan(
      sampleDocument(),
      ['regions'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      camera,
      3_000,
      2_000,
    );

    expect(large.width).toBe(MAP_PNG_MAX_WIDTH);
    expect(large.height).toBe(MAP_PNG_MAX_HEIGHT);

    const tall = buildPngPlan(
      sampleDocument(),
      ['regions'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      camera,
      500,
      700,
    );

    expect(tall.width).toBe(MAP_PNG_MIN_WIDTH);
    expect(tall.height).toBe(MAP_PNG_MAX_HEIGHT);
  });

  it('compone escala y leyenda en el SVG y calcula la escala con Intl', () => {
    const result = buildSvgExport(
      sampleDocument(),
      ['regions', 'paths', 'places'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      viewport,
      {
        includeScaleBar: true,
        includeLegend: true,
        locale: 'es',
      },
    );

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.svg).toContain('data-layer="scale-bar"');
    expect(result.svg).toContain('>500 km</text>');
    expect(result.svg).toContain('data-layer="legend"');
    expect(result.svg).toContain('>Leyenda</text>');
    expect(result.svg).toContain('>places · Pizarra</text>');
    expect(result.svg).toContain('>paths · Ocre</text>');
    expect(result.svg).toContain('>regions · Musgo</text>');
  });

  it('acepta escala y leyenda ya formateadas y no las pinta sin opciones', () => {
    const plain = buildSvgExport(
      sampleDocument(),
      ['regions', 'paths', 'places'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      viewport,
    );

    expect(plain.ok && plain.svg).not.toContain('data-layer="scale-bar"');
    expect(plain.ok && plain.svg).not.toContain('data-layer="legend"');

    const prepared = buildSvgExport(
      sampleDocument(),
      ['regions', 'paths', 'places'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      viewport,
      {
        includeScaleBar: true,
        includeLegend: true,
        scaleBarText: '10 km',
        legendTitle: 'Signos',
        legendRoleLabels: {
          moss: 'Bosque',
          ochre: 'Camino',
          prussian: 'Lugar',
          danger: 'Riesgo',
        },
      },
    );

    expect(prepared.ok && prepared.svg).toContain('>10 km</text>');
    expect(prepared.ok && prepared.svg).toContain('>Signos</text>');
    expect(prepared.ok && prepared.svg).toContain('>regions · Bosque</text>');
  });

  it('la extensión completa recalcula la proyección del SVG', () => {
    const current = buildSvgExport(
      sampleDocument(),
      ['regions', 'paths', 'places'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      viewport,
    );
    const full = buildSvgExport(
      sampleDocument(),
      ['regions', 'paths', 'places'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      viewport,
      { extent: 'full' },
    );

    expect(current.ok && full.ok).toBe(true);
    expect(full.ok ? full.svg : '').not.toBe(current.ok ? current.svg : '');
    expect(full.ok ? full.viewBox : '').toBe(current.ok ? current.viewBox : '');
  });

  it('la cámara del PNG de extensión completa sale del contenido visible', () => {
    const style = createDefaultMapStyle();
    const plan = buildPngPlan(
      sampleDocument(),
      ['regions', 'paths', 'places'],
      style,
      MAP_PALETTE_FALLBACK,
      camera,
      480,
      370,
      'full',
    );
    const expected = computeExportViewport(
      sampleDocument(),
      ['regions', 'paths', 'places'],
      style,
      plan.width,
      plan.height,
    );

    expect(plan.width).toBe(MAP_PNG_MIN_WIDTH);
    expect(plan.height).toBe(1_480);
    expect(expected).not.toBeNull();
    expect(plan.camera.center).toEqual(expected?.center);
    expect(plan.camera.zoom).toBe(expected?.zoom);
  });

  it('resuelve las opciones de exportación con los valores por defecto', () => {
    expect(resolveMapExportOptions()).toEqual(DEFAULT_MAP_EXPORT_OPTIONS);
    expect(DEFAULT_MAP_EXPORT_OPTIONS).toEqual({
      extent: 'current',
      includeLabels: true,
      includeScaleBar: false,
      includeLegend: false,
    });
    expect(
      resolveMapExportOptions({
        extent: 'full',
        includeLabels: false,
        includeScaleBar: true,
        includeLegend: true,
      }),
    ).toEqual({
      extent: 'full',
      includeLabels: false,
      includeScaleBar: true,
      includeLegend: true,
    });
    expect(resolveMapExportOptions({ extent: 'current' }).extent).toBe(
      'current',
    );
  });

  it('omite el fondo del SVG cuando la data URL supera 1,5 MiB', () => {
    const small = 'data:image/webp;base64,AAAA';
    const large = `data:image/webp;base64,${'A'.repeat(
      MAP_SVG_BACKGROUND_MAX_BYTES + 1,
    )}`;
    const bounds = { west: 0, south: 0, east: 2, north: 2 };

    expect(backgroundDataUrlFits(small)).toBe(true);
    expect(backgroundDataUrlFits(large)).toBe(false);

    const fitted = buildSvgExport(
      sampleDocument(),
      ['regions'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      viewport,
      {
        backgroundDataUrl: small,
        background: { bounds, opacity: 0.5 },
      },
    );
    const omitted = buildSvgExport(
      sampleDocument(),
      ['regions'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      viewport,
      {
        backgroundDataUrl: large,
        background: { bounds, opacity: 0.5 },
      },
    );

    expect(fitted.ok && fitted.backgroundOmitted).toBe(false);
    expect(fitted.ok && fitted.svg).toContain('<image ');
    expect(omitted.ok && omitted.backgroundOmitted).toBe(true);
    expect(omitted.ok && omitted.svg).not.toContain('<image ');
    expect(omitted.ok && omitted.svg).toContain('data-layer-id="regions"');
  });

  it('compone un overlay sin geometría ni fondo para el PNG', () => {
    const document: MapDocument = {
      ...sampleDocument(),
      features: sampleDocument().features.map((feature) =>
        feature.id === 'place-1'
          ? {
              ...feature,
              label: {
                text: 'Puerto',
                size: 14,
                color: null,
                halo: true,
              },
            }
          : feature,
      ),
    };
    const overlay = buildSvgExport(
      document,
      ['regions', 'paths', 'places'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      viewport,
      {
        overlayOnly: true,
        includeScaleBar: true,
        includeLegend: true,
        locale: 'es',
      },
    );

    expect(overlay.ok).toBe(true);

    if (!overlay.ok) {
      return;
    }

    expect(overlay.svg).toContain('data-layer="labels"');
    expect(overlay.svg).toContain('>Puerto</text>');
    expect(overlay.svg).toContain('data-layer="scale-bar"');
    expect(overlay.svg).toContain('data-layer="legend"');
    expect(overlay.svg).not.toContain('data-layer-id="regions"');
    expect(overlay.svg).not.toContain('<circle ');
    expect(overlay.svg).not.toContain('<image ');
    expect(overlay.featureCount).toBe(0);
  });

  it('acepta un fondo opcional en el plan PNG y lo normaliza', () => {
    const bounds = { west: -1, south: -1, east: 3, north: 3 };
    const plan = buildPngPlan(
      sampleDocument(),
      ['regions', 'paths', 'places'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      camera,
      480,
      370,
      'full',
      {
        dataUrl: 'data:image/webp;base64,AAAA',
        bounds,
        opacity: 0.6,
      },
    );

    expect(plan.background).toEqual({
      dataUrl: 'data:image/webp;base64,AAAA',
      bounds,
      opacity: 0.6,
    });

    const hidden = buildPngPlan(
      sampleDocument(),
      ['regions'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      camera,
      480,
      370,
      'current',
      {
        dataUrl: 'data:image/webp;base64,AAAA',
        bounds,
        opacity: 0,
      },
    );

    expect(hidden.background).toBeNull();
  });

  it('el GeoJSON no incluye etiquetas', () => {
    const document: MapDocument = {
      ...sampleDocument(),
      features: sampleDocument().features.map((feature) =>
        feature.id === 'place-1'
          ? {
              ...feature,
              label: {
                text: 'Puerto',
                size: 14,
                color: null,
                halo: true,
              },
            }
          : feature,
      ),
    };
    const result = buildGeoJsonExport(document, ['places']);

    expect(result.ok).toBe(true);
    expect(result.ok ? result.text : '').not.toContain('Puerto');
    expect(result.ok ? result.text : '').not.toContain('label');
  });

  it('normaliza la cámara y las capas del plan PNG', () => {
    const plan = buildPngPlan(
      sampleDocument(),
      ['regions', 'regions', 'missing'],
      createDefaultMapStyle(),
      MAP_PALETTE_FALLBACK,
      {
        center: [Number.NaN, 4],
        zoom: Number.POSITIVE_INFINITY,
        bearing: 0,
        pitch: 0,
      },
      480,
      370,
    );

    expect(plan.visibleLayerIds).toEqual(['regions']);
    expect(plan.camera.center).toEqual([0, 4]);
    expect(plan.camera.zoom).toBe(1.2);
    expect(plan.preserveDrawingBuffer).toBe(true);
    expect(plan.interactive).toBe(false);
  });

  it('sanea el nombre del archivo sin rutas ni extensión', () => {
    expect(sanitizeMapExportName('Costa norte')).toBe('Costa norte');
    expect(sanitizeMapExportName('C:\\mapas\\costa norte.geojson')).toBe(
      'C mapas costa norte',
    );
    expect(sanitizeMapExportName('mapa.svg')).toBe('mapa');
    expect(sanitizeMapExportName('  ...mapa...  ')).toBe('mapa');
    expect(sanitizeMapExportName('')).toBe(MAP_EXPORT_FALLBACK_NAME);
    expect(sanitizeMapExportName('...')).toBe(MAP_EXPORT_FALLBACK_NAME);
    expect(sanitizeMapExportName('Isla de Año Nuevo')).toBe(
      'Isla de Año Nuevo',
    );
    expect(sanitizeMapExportName('a<b>c:d"e|f?g*h')).toBe('a b c d e f g h');
    expect(sanitizeMapExportName('control\u0007aquí')).toBe('control aquí');
    expect(sanitizeMapExportName('x'.repeat(300))).toHaveLength(
      MAP_EXPORT_NAME_MAX_LENGTH,
    );
  });

  it('sugiere el nombre del mapa con el mismo saneado', () => {
    expect(suggestMapExportName('Costa/norte')).toBe('Costa norte');
  });
});
