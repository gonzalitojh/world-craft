import yauzl, { type Entry } from 'yauzl';
import { describe, expect, it } from 'vitest';

import {
  buildWritingExportEntries,
  packageWritingExport,
  type WritingPackageEntry,
} from '@/main/writing/export';
import type { WritingExportPackage } from '@/shared/writing/export';

const FIXED_NOW = new Date('2021-02-03T04:05:06.789Z');
const FIXED_W3C = '2021-02-03T04:05:06Z';

function manifest(
  overrides: Partial<WritingExportPackage> = {},
): WritingExportPackage {
  return {
    title: 'Las Mareas Grises',
    description: 'Cartas del archipiélago.',
    chapters: [
      {
        title: 'La partida',
        summary: 'Primer movimiento.',
        document: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'La nieve cubría el paso.' }],
            },
          ],
        },
      },
      { title: 'El regreso', document: null },
    ],
    ...overrides,
  };
}

/** Documento con un único separador de escena. */
const sceneSeparatorDocument = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: '⁂' }] }],
} as const;

function entry(
  entries: readonly WritingPackageEntry[],
  path: string,
): WritingPackageEntry {
  const found = entries.find((candidate) => candidate.path === path);

  if (found === undefined) {
    throw new Error(`Falta la entrada ${path}`);
  }

  return found;
}

function docxEntries(): readonly WritingPackageEntry[] {
  return buildWritingExportEntries('docx', manifest(), { now: FIXED_NOW });
}

function epubEntries(
  value: WritingExportPackage = manifest(),
): readonly WritingPackageEntry[] {
  return buildWritingExportEntries('epub', value, { now: FIXED_NOW });
}

/** Lee los nombres y el método de compresión de un ZIP en memoria. */
async function readZipEntries(
  buffer: Buffer,
): Promise<Array<{ fileName: string; compressionMethod: number }>> {
  const zip = await yauzl.fromBufferPromise(buffer, { lazyEntries: true });

  return await new Promise((resolve, reject) => {
    const entries: Array<{ fileName: string; compressionMethod: number }> = [];

    zip.on('entry', (zipEntry: Entry) => {
      entries.push({
        fileName: zipEntry.fileName,
        compressionMethod: zipEntry.compressionMethod,
      });
      zip.readEntry();
    });
    zip.on('end', () => {
      resolve(entries);
    });
    zip.on('error', reject);
    zip.readEntry();
  });
}

describe('paquete DOCX', () => {
  it('incluye exactamente las partes OOXML esperadas', () => {
    expect(docxEntries().map((candidate) => candidate.path)).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'word/document.xml',
      'word/styles.xml',
      'word/_rels/document.xml.rels',
      'docProps/core.xml',
      'docProps/app.xml',
    ]);
  });

  it('compone el documento con el título escapado y un título por capítulo', () => {
    const entries = buildWritingExportEntries(
      'docx',
      manifest({ title: 'Mareas & grises' }),
      { now: FIXED_NOW },
    );
    const xml = entry(entries, 'word/document.xml').content;

    expect(xml).toContain('<w:pStyle w:val="Title"/>');
    expect(xml).toContain('Mareas &amp; grises');
    expect(xml).not.toContain('Mareas & grises');
    expect(xml).toContain('<w:pStyle w:val="Heading1"/>');
    expect(xml).toContain('1. La partida');
    expect(xml).toContain('2. El regreso');
    expect(xml).toContain('<w:pStyle w:val="Summary"/>');
    expect(xml).toContain(
      '<w:p><w:r><w:t xml:space="preserve">La nieve cubría el paso.</w:t></w:r></w:p>',
    );
  });

  it('genera un documento válido para un libro vacío', () => {
    const entries = buildWritingExportEntries(
      'docx',
      { title: '', chapters: [] },
      { now: FIXED_NOW },
    );
    const xml = entry(entries, 'word/document.xml').content;

    expect(xml).toContain('<w:body>');
    expect(xml).toContain('<w:sectPr>');
    expect(xml).not.toContain('<w:pStyle w:val="Title"/>');
    expect(xml).not.toContain('<w:pStyle w:val="Heading1"/>');
    expect(entry(entries, 'docProps/core.xml').content).not.toContain(
      '<dc:title>',
    );
  });

  it('escapa los metadatos del libro en las propiedades del documento', () => {
    const entries = buildWritingExportEntries(
      'docx',
      manifest({ title: '</dc:title><script>', description: '& < >' }),
      { now: FIXED_NOW },
    );
    const core = entry(entries, 'docProps/core.xml').content;

    expect(core).toContain(
      '<dc:title>&lt;/dc:title&gt;&lt;script&gt;</dc:title>',
    );
    expect(core).toContain('<dc:description>&amp; &lt; &gt;</dc:description>');
    expect(core).not.toContain('<script>');
  });

  it('serializa el separador de escena centrado, con bordes y el marcador del manifiesto', () => {
    const entries = buildWritingExportEntries(
      'docx',
      manifest({
        sceneMarker: '✳',
        chapters: [{ title: 'Uno', document: sceneSeparatorDocument }],
      }),
      { now: FIXED_NOW },
    );
    const xml = entry(entries, 'word/document.xml').content;

    expect(xml).toContain('<w:jc w:val="center"/>');
    expect(xml).toContain(
      '<w:top w:val="single" w:sz="6" w:space="1" w:color="auto"/>',
    );
    expect(xml).toContain(
      '<w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/>',
    );
    expect(xml).toContain('<w:t xml:space="preserve">✳</w:t>');
  });

  it('escribe la fecha inyectada en los metadatos del documento', () => {
    const coreXml = entry(docxEntries(), 'docProps/core.xml').content;

    expect(coreXml).toContain(
      `<dcterms:created xsi:type="dcterms:W3CDTF">${FIXED_W3C}</dcterms:created>`,
    );
    expect(coreXml).toContain(
      `<dcterms:modified xsi:type="dcterms:W3CDTF">${FIXED_W3C}</dcterms:modified>`,
    );
    expect(coreXml).toContain('<dc:title>Las Mareas Grises</dc:title>');
    expect(coreXml).toContain(
      '<dc:description>Cartas del archipiélago.</dc:description>',
    );
  });
});

describe('paquete EPUB', () => {
  it('empieza por mimetype sin comprimir y sigue con el contenedor', () => {
    const entries = epubEntries();

    expect(entries[0]).toEqual({
      path: 'mimetype',
      content: 'application/epub+zip',
      compress: false,
    });
    expect(entries[1]?.path).toBe('META-INF/container.xml');
    expect(entry(entries, 'META-INF/container.xml').content).toContain(
      'OEBPS/content.opf',
    );
  });

  it('genera un OPF 3 con metadatos, fecha inyectada e identificador estable', () => {
    const opf = entry(epubEntries(), 'OEBPS/content.opf').content;

    expect(opf).toContain('version="3.0"');
    expect(opf).toContain('<dc:title>Las Mareas Grises</dc:title>');
    expect(opf).toContain('<dc:language>es</dc:language>');
    expect(opf).toContain(
      `<meta property="dcterms:modified">${FIXED_W3C}</meta>`,
    );

    const identifier =
      /<dc:identifier id="publication-id">([^<]+)<\/dc:identifier>/.exec(
        opf,
      )?.[1];

    expect(identifier).toMatch(/^urn:world-craft:[0-9a-f]{8}$/);
    // Dos builds del mismo manifiesto comparten identificador; otro contenido
    // cambia.
    expect(entry(epubEntries(), 'OEBPS/content.opf').content).toContain(
      identifier ?? '',
    );
    expect(
      entry(epubEntries(manifest({ title: 'Otro' })), 'OEBPS/content.opf')
        .content,
    ).not.toContain(identifier ?? '');
  });

  it('enlaza cada capítulo desde el índice', () => {
    const nav = entry(epubEntries(), 'OEBPS/nav.xhtml').content;

    expect(nav).toContain('<a href="chapter-1.xhtml">1. La partida</a>');
    expect(nav).toContain('<a href="chapter-2.xhtml">2. El regreso</a>');
  });

  it('genera un capítulo de reserva si el libro no tiene capítulos', () => {
    const fallback = epubEntries(
      manifest({ title: 'Libro vacío', chapters: [] }),
    );

    expect(fallback.map((candidate) => candidate.path)).toContain(
      'OEBPS/chapter-1.xhtml',
    );
    expect(entry(fallback, 'OEBPS/chapter-1.xhtml').content).toContain(
      '<h1 class="chapter-title">1. Libro vacío</h1>',
    );
  });

  it('compone el XHTML del capítulo con título, resumen y contenido escapado', () => {
    const chapter = entry(epubEntries(), 'OEBPS/chapter-1.xhtml').content;

    expect(chapter).toContain('<h1 class="chapter-title">1. La partida</h1>');
    expect(chapter).toContain('<p class="summary">Primer movimiento.</p>');
    expect(chapter).toContain('<p>La nieve cubría el paso.</p>');

    const dangerous = epubEntries(
      manifest({
        chapters: [
          {
            title: '<script>alert("x")</script>',
            document: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', text: '<script>alert("x")</script>' },
                  ],
                },
              ],
            },
          },
        ],
      }),
    );

    for (const candidate of dangerous) {
      expect(candidate.content).not.toContain('<script>');
    }

    expect(entry(dangerous, 'OEBPS/chapter-1.xhtml').content).toContain(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
  });

  it('compone el separador de escena como div con rol, marcador escapado y CSS sin flex', () => {
    const entries = epubEntries(
      manifest({
        sceneMarker: 'a&b',
        chapters: [{ title: 'Uno', document: sceneSeparatorDocument }],
      }),
    );
    const chapter = entry(entries, 'OEBPS/chapter-1.xhtml').content;
    const css = entry(entries, 'OEBPS/style.css').content;

    expect(chapter).toContain(
      '<div role="separator" aria-label="Separador de escena" class="scene-separator"><span class="scene-separator-line" aria-hidden="true"></span><span class="scene-separator-marker">a&amp;b</span><span class="scene-separator-line" aria-hidden="true"></span></div>',
    );
    expect(css).toContain('.scene-separator {');
    expect(css).toContain('.scene-separator-line {');
    expect(css).toContain('.scene-separator-marker {');
    expect(css).toContain('border-top: 1px solid #999999;');
    expect(css).toContain('break-inside: avoid;');
    expect(css).toContain('display: inline-block;');
    expect(css).toContain('vertical-align: middle;');
    expect(css).toContain('width: 25%;');
    expect(css).toContain('padding: 0 1em;');
    expect(css).not.toContain('.scene-separator::before');
    expect(css).not.toContain('.scene-separator::after');
    expect(css).not.toContain('display: flex;');
  });

  it('usa el marcador por defecto cuando el manifiesto no lo trae', () => {
    const chapter = entry(
      epubEntries(
        manifest({
          chapters: [{ title: 'Uno', document: sceneSeparatorDocument }],
        }),
      ),
      'OEBPS/chapter-1.xhtml',
    ).content;

    expect(chapter).toContain(
      '<div role="separator" aria-label="Separador de escena" class="scene-separator"><span class="scene-separator-line" aria-hidden="true"></span><span class="scene-separator-marker">⁂</span><span class="scene-separator-line" aria-hidden="true"></span></div>',
    );
  });

  it('numera un XHTML por capítulo', () => {
    const many = epubEntries(
      manifest({
        chapters: Array.from({ length: 3 }, (_, index) => ({
          title: `Capítulo ${index + 1}`,
          document: null,
        })),
      }),
    );

    expect(
      many
        .map((candidate) => candidate.path)
        .filter((path) => path.startsWith('OEBPS/chapter-')),
    ).toEqual([
      'OEBPS/chapter-1.xhtml',
      'OEBPS/chapter-2.xhtml',
      'OEBPS/chapter-3.xhtml',
    ]);
  });
});

describe('empaquetado ZIP', () => {
  it('devuelve un ZIP en memoria con firma PK', async () => {
    const bytes = await packageWritingExport('epub', manifest(), {
      now: FIXED_NOW,
    });

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it('escribe el EPUB con mimetype como primera entrada sin comprimir', async () => {
    const bytes = await packageWritingExport('epub', manifest(), {
      now: FIXED_NOW,
    });
    const buffer = Buffer.from(bytes);

    // Cabecera local de la primera entrada: el nombre empieza en el offset 30
    // y el método de compresión está en el offset 8 (0 = sin comprimir).
    expect(buffer.subarray(30, 38).toString('utf8')).toBe('mimetype');
    expect(buffer.readUInt16LE(8)).toBe(0);

    const entries = await readZipEntries(buffer);

    expect(entries[0]).toEqual({
      fileName: 'mimetype',
      compressionMethod: 0,
    });
    expect(entries.map((candidate) => candidate.fileName)).toEqual([
      'mimetype',
      'META-INF/container.xml',
      'OEBPS/content.opf',
      'OEBPS/nav.xhtml',
      'OEBPS/style.css',
      'OEBPS/chapter-1.xhtml',
      'OEBPS/chapter-2.xhtml',
    ]);
  });

  it('empaqueta el DOCX con las mismas entradas que compone', async () => {
    const bytes = await packageWritingExport('docx', manifest(), {
      now: FIXED_NOW,
    });
    const entries = await readZipEntries(Buffer.from(bytes));

    expect(entries.map((candidate) => candidate.fileName)).toEqual(
      docxEntries().map((candidate) => candidate.path),
    );
  });
});
