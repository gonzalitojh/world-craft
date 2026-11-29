import { describe, expect, it } from 'vitest';

import { createDefaultMapStyle } from '@/shared/maps/style';
import { MAP_PALETTE_FALLBACK } from '@/renderer/maps/palette';
import {
  MAP_EXPORT_FALLBACK_NAME,
  MAP_EXPORT_NAME_MAX_LENGTH,
  MAP_PNG_MAX_HEIGHT,
  MAP_PNG_MAX_WIDTH,
  MAP_PNG_MIN_WIDTH,
  buildGeoJsonExport,
  buildPngPlan,
  buildSvgExport,
  sanitizeMapExportName,
  suggestMapExportName,
} from '@/renderer/maps/editor/export-plan';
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
