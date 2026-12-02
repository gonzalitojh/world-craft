import { describe, expect, it } from 'vitest';

import {
  buildSvg,
  documentByteLength,
  escapeXml,
  isPngDataUrl,
  isRasterDataUrl,
  isWebpDataUrl,
  parseRasterDocument,
  renderDocumentSvg,
  serializeDocument,
  serializeDocumentText,
  svgByteLength,
} from '@/renderer/raster-spike/serialize';
import { generateScene } from '@/renderer/raster-spike/dataset';
import { RASTER_BACKGROUND_COLOR } from '@/renderer/raster-spike/paint';
import type { RasterOperation } from '@/renderer/raster-spike/contracts';
import { brushOperation, labelOperation, minimalDocument } from './fixtures';

function rawDocument(): Record<string, unknown> {
  return JSON.parse(serializeDocumentText(minimalDocument())) as Record<
    string,
    unknown
  >;
}

function firstOperation(raw: Record<string, unknown>): Record<string, unknown> {
  const operations = raw['operations'];
  expect(Array.isArray(operations)).toBe(true);

  if (!Array.isArray(operations)) {
    throw new Error('Sin operaciones.');
  }

  const first = operations[0];
  expect(typeof first).toBe('object');

  if (typeof first !== 'object' || first === null) {
    throw new Error('Primera operación inválida.');
  }

  return first as Record<string, unknown>;
}

describe('serialización del documento', () => {
  it('serializa JSON compacto y lo vuelve a leer sin pérdida', () => {
    const document = minimalDocument();
    const text = serializeDocumentText(document);
    const bytes = serializeDocument(document);
    const result = parseRasterDocument(bytes);

    expect(text).not.toContain('\n');
    expect(text).not.toContain(': ');
    expect(bytes).toEqual(new TextEncoder().encode(text));
    expect(documentByteLength(document)).toBe(bytes.byteLength);
    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.document).toEqual(document);
    }
  });

  it('mide bytes UTF-8 reales con acentos y símbolos', () => {
    const document = minimalDocument([
      labelOperation({ text: 'Río Ñandú ☕', size: 20 }),
    ]);
    const text = serializeDocumentText(document);
    const bytes = serializeDocument(document);

    expect(bytes.byteLength).toBe(new TextEncoder().encode(text).byteLength);
    expect(bytes.byteLength).toBeGreaterThan(text.length);
  });

  it('acepta las escenas generadas y conserva el orden de capas', () => {
    const result = parseRasterDocument(
      serializeDocument(generateScene('strokes-1k')),
    );

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.document.operations).toHaveLength(1_000);
      expect(result.document.layers.map((layer) => layer.id)).toEqual([
        'terrain',
        'water',
        'relief',
        'vegetation',
        'routes',
        'annotations',
      ]);
    }
  });

  it('acepta la escena de 10.000 sellos', () => {
    const result = parseRasterDocument(
      serializeDocument(generateScene('stamps-10k')),
    );

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.document.operations).toHaveLength(10_080);
    }
  });

  it('mantiene el documento de 2.000 trazos por debajo de 8 MiB', () => {
    const bytes = documentByteLength(generateScene('strokes-2k'));

    expect(bytes).toBeLessThan(8 * 1_024 * 1_024);
  });

  it('rechaza JSON y UTF-8 inválidos', () => {
    expect(parseRasterDocument('{')).toMatchObject({ ok: false });
    expect(parseRasterDocument(new Uint8Array([0xff, 0xfe]))).toMatchObject({
      ok: false,
    });
  });

  it('rechaza esquema, versión y tamaño desconocidos', () => {
    const raw = rawDocument();
    raw['schema'] = 'otro/esquema';

    expect(parseRasterDocument(JSON.stringify(raw))).toMatchObject({
      ok: false,
    });

    const version = rawDocument();
    version['version'] = 99;
    expect(parseRasterDocument(JSON.stringify(version))).toMatchObject({
      ok: false,
    });

    const size = rawDocument();
    size['width'] = 3_072;
    expect(parseRasterDocument(JSON.stringify(size))).toMatchObject({
      ok: false,
    });
  });

  it('rechaza capas incompletas o desordenadas', () => {
    const raw = rawDocument();
    const layers = raw['layers'];

    if (!Array.isArray(layers)) {
      throw new Error('Sin capas.');
    }

    layers.reverse();
    expect(parseRasterDocument(JSON.stringify(raw))).toMatchObject({
      ok: false,
    });
  });

  it('rechaza un bbox serializado y cualquier campo desconocido', () => {
    const raw = rawDocument();
    firstOperation(raw)['bounds'] = {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    };
    const result = parseRasterDocument(JSON.stringify(raw));

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(
        result.issues.some((issue) => issue.path.endsWith('.bounds')),
      ).toBe(true);
    }
  });

  it('rechaza identificadores duplicados', () => {
    const raw = rawDocument();
    const operations = raw['operations'];

    if (!Array.isArray(operations)) {
      throw new Error('Sin operaciones.');
    }

    for (const operation of operations) {
      if (typeof operation === 'object' && operation !== null) {
        (operation as Record<string, unknown>)['id'] = 'duplicate';
      }
    }

    expect(parseRasterDocument(JSON.stringify(raw))).toMatchObject({
      ok: false,
    });
  });

  it('rechaza operaciones en capas incompatibles', () => {
    const raw = rawDocument();
    firstOperation(raw)['layerId'] = 'routes';

    expect(parseRasterDocument(JSON.stringify(raw))).toMatchObject({
      ok: false,
    });
  });

  it('rechaza puntos fuera del documento y colores inválidos', () => {
    const point = rawDocument();
    firstOperation(point)['points'] = [{ x: -1, y: 0 }];
    expect(parseRasterDocument(JSON.stringify(point))).toMatchObject({
      ok: false,
    });

    const color = rawDocument();
    firstOperation(color)['biomeColor'] = 'verde';
    expect(parseRasterDocument(JSON.stringify(color))).toMatchObject({
      ok: false,
    });
  });

  it('rechaza texto con caracteres de control', () => {
    const raw = rawDocument();
    const operations = raw['operations'];

    if (!Array.isArray(operations)) {
      throw new Error('Sin operaciones.');
    }

    const label = operations.find(
      (operation) =>
        typeof operation === 'object' &&
        operation !== null &&
        (operation as Record<string, unknown>)['kind'] === 'label',
    ) as Record<string, unknown> | undefined;

    expect(label).toBeDefined();

    if (label !== undefined) {
      label['text'] = 'línea\nrota';
    }

    expect(parseRasterDocument(JSON.stringify(raw))).toMatchObject({
      ok: false,
    });
  });

  it('rechaza operaciones que no cumplen el rango de semilla', () => {
    const raw = rawDocument();
    firstOperation(raw)['seed'] = -1;

    expect(parseRasterDocument(JSON.stringify(raw))).toMatchObject({
      ok: false,
    });
  });
});

describe('SVG del spike', () => {
  const png = 'data:image/png;base64,AAAA';

  it('escapa texto y atributos XML', () => {
    expect(escapeXml(`<A & "B" 'C'>`)).toBe(
      '&lt;A &amp; &quot;B&quot; &#39;C&#39;&gt;',
    );
  });

  it('construye un SVG con imágenes data URL y texto escapado', () => {
    const label = labelOperation({
      text: '<Bosque & "Ceniza">',
      halo: '#f7f1e3',
    });
    const svg = buildSvg({
      width: 100,
      height: 50,
      images: [{ layerId: 'terrain', dataUrl: png, opacity: 0.8 }],
      labels: [label],
      title: 'Mapa <1>',
      background: RASTER_BACKGROUND_COLOR,
    });

    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('<title>Mapa &lt;1&gt;</title>');
    expect(svg).toContain('<image href="data:image/png;base64,AAAA"');
    expect(svg).toContain('<g opacity="0.8">');
    expect(svg).toContain('&lt;Bosque &amp; &quot;Ceniza&quot;&gt;');
    expect(svg).toContain('paint-order="stroke"');
    expect(svg).not.toContain('<!DOCTYPE');
    expect(svg).not.toContain('<html');
    expect(svg).not.toContain('href="http');
    expect(svg).not.toContain('xlink:href');
    expect(svgByteLength(svg)).toBe(new TextEncoder().encode(svg).byteLength);
  });

  it('rechaza imágenes remotas o que no son PNG locales', () => {
    expect(isPngDataUrl(png)).toBe(true);
    expect(isWebpDataUrl('data:image/webp;base64,AAAA')).toBe(true);
    expect(isRasterDataUrl('data:image/webp;base64,AAAA')).toBe(true);
    expect(isRasterDataUrl(png)).toBe(true);
    expect(isPngDataUrl('data:image/webp;base64,AAAA')).toBe(false);
    expect(isWebpDataUrl(png)).toBe(false);
    expect(isRasterDataUrl('https://example.com/a.png')).toBe(false);
    expect(isRasterDataUrl('data:image/svg+xml;base64,AAAA')).toBe(false);

    expect(() =>
      buildSvg({
        width: 10,
        height: 10,
        images: [{ layerId: 'terrain', dataUrl: 'https://example.com/a.png' }],
        labels: [],
        title: null,
        background: null,
      }),
    ).toThrow();
  });

  it('emite raster WebP embebido con las etiquetas como texto', () => {
    const webp = 'data:image/webp;base64,AAAA';
    const svg = buildSvg({
      width: 100,
      height: 50,
      images: [{ layerId: 'terrain', dataUrl: webp }],
      labels: [labelOperation({ text: 'Vado & <puente>', halo: '#f7f1e3' })],
      title: null,
      background: null,
    });

    expect(svg).toContain('href="data:image/webp;base64,AAAA"');
    expect(svg).toContain('Vado &amp; &lt;puente&gt;');
    expect(svg).not.toContain('data:image/png');
  });

  it('rasteriza solo las capas no anotadas y deja las etiquetas como texto', () => {
    const document = minimalDocument([
      brushOperation(),
      labelOperation({ text: 'Aurelia & Cía' }),
    ]);
    const images = [
      { layerId: 'terrain' as const, dataUrl: png },
      { layerId: 'water' as const, dataUrl: png },
      { layerId: 'relief' as const, dataUrl: png },
      { layerId: 'vegetation' as const, dataUrl: png },
      { layerId: 'routes' as const, dataUrl: png },
    ];
    const svg = renderDocumentSvg(document, images);

    expect(svg.match(/<image /g)).toHaveLength(5);
    expect(svg).toContain('<text ');
    expect(svg).toContain('Aurelia &amp; Cía');
    expect(svg).toContain(`fill="${RASTER_BACKGROUND_COLOR}"`);
  });

  it('falla si falta la imagen de una capa visible', () => {
    const document = minimalDocument([
      labelOperation({ text: 'Aurelia' }),
    ] as RasterOperation[]);

    expect(() => renderDocumentSvg(document, [])).toThrow();
  });
});
