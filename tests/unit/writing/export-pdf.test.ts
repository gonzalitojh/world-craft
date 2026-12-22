import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import type {
  EntityRichTextDocument,
  EntityRichTextMark,
  EntityRichTextNode,
} from '@/shared/contracts/entities';
import {
  normalizeWritingPdfExportOptions,
  serializeWritingExportPackage,
} from '@/shared/writing/export';
import type {
  WritingExportPackage,
  WritingPdfExportOptions,
} from '@/shared/writing/export';
import {
  WritingExportError,
  assertValidWritingExportInput,
  buildWritingPdfHtml,
  createWritingExportService,
  createWritingPdfPrinter,
  type WritingPdfPrintRequest,
} from '@/main/writing/export';

/** Preferencias web que registra la ventana oculta de impresión. */
interface FakeWebPreferences {
  readonly sandbox?: boolean;
  readonly contextIsolation?: boolean;
  readonly nodeIntegration?: boolean;
  readonly webSecurity?: boolean;
  readonly javascript?: boolean;
  readonly webviewTag?: boolean;
  readonly allowRunningInsecureContent?: boolean;
  readonly preload?: string;
}

/** Opciones del constructor de la ventana oculta. */
interface FakeWindowOptions {
  readonly show?: boolean;
  readonly webPreferences?: FakeWebPreferences;
}

/** Opciones que recibe `printToPDF`, ya en pulgadas. */
interface FakePrintOptions {
  readonly pageSize?: {
    readonly width: number;
    readonly height: number;
  };
  readonly margins?: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly printBackground?: boolean;
}

/** Ventana falsa registrada por el doble de `BrowserWindow`. */
interface FakeWindowRecord {
  readonly options: FakeWindowOptions;
  readonly loadURL: Mock<(url: string) => Promise<void>>;
  readonly printToPDF: Mock<(options: FakePrintOptions) => Promise<Uint8Array>>;
  readonly destroy: Mock<() => void>;
  readonly isDestroyed: Mock<() => boolean>;
}

/** Estado compartido del doble de Electron, reiniciado antes de cada test. */
interface ElectronState {
  readonly windows: FakeWindowRecord[];
  loadError: Error | undefined;
  printError: Error | undefined;
  /** Simula una ventana ya destruida al terminar la impresión. */
  alreadyDestroyed: boolean;
  pdfBytes: Uint8Array;
}

const { electronState, FakeBrowserWindow } = vi.hoisted(() => {
  const state: ElectronState = {
    windows: [],
    loadError: undefined,
    printError: undefined,
    alreadyDestroyed: false,
    pdfBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
  };

  class FakeBrowserWindow {
    readonly loadURL: Mock<(url: string) => Promise<void>>;
    readonly webContents: {
      readonly printToPDF: Mock<
        (options: FakePrintOptions) => Promise<Uint8Array>
      >;
    };
    readonly destroy: Mock<() => void>;
    readonly isDestroyed: Mock<() => boolean>;

    constructor(options: FakeWindowOptions) {
      const loadURL = vi.fn<(url: string) => Promise<void>>(async () => {
        if (state.loadError !== undefined) {
          throw state.loadError;
        }
      });
      const printToPDF = vi.fn<
        (options: FakePrintOptions) => Promise<Uint8Array>
      >(async () => {
        if (state.printError !== undefined) {
          throw state.printError;
        }

        return state.pdfBytes;
      });

      // El estado de destrucción es por ventana: destruir una no debe hacer
      // que las siguientes parezcan ya cerradas.
      let destroyed = state.alreadyDestroyed;

      this.loadURL = loadURL;
      this.webContents = { printToPDF };
      this.destroy = vi.fn((): void => {
        destroyed = true;
      });
      this.isDestroyed = vi.fn((): boolean => destroyed);

      state.windows.push({
        options,
        loadURL,
        printToPDF,
        destroy: this.destroy,
        isDestroyed: this.isDestroyed,
      });
    }
  }

  return { electronState: state, FakeBrowserWindow };
});

vi.mock('electron', () => ({
  BrowserWindow: FakeBrowserWindow,
  dialog: { showSaveDialog: vi.fn() },
  app: { getPath: () => 'C:\\datos\\Documents' },
  nativeTheme: { themeSource: 'system' },
}));

beforeEach(() => {
  electronState.windows.length = 0;
  electronState.loadError = undefined;
  electronState.printError = undefined;
  electronState.alreadyDestroyed = false;
});

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function text(
  value: string,
  marks?: readonly EntityRichTextMark[],
): EntityRichTextNode {
  return marks === undefined
    ? { type: 'text', text: value }
    : { type: 'text', text: value, marks };
}

function paragraph(...content: EntityRichTextNode[]): EntityRichTextNode {
  return { type: 'paragraph', content };
}

const richDocument: EntityRichTextDocument = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [text('Título uno')] },
    { type: 'heading', attrs: { level: 2 }, content: [text('Título dos')] },
    paragraph(
      text('Texto '),
      text('fuerte', [{ type: 'bold' }]),
      text(' y '),
      text('cursiva', [{ type: 'italic' }]),
    ),
    { type: 'blockquote', content: [paragraph(text('Cita'))] },
    {
      type: 'bulletList',
      content: [{ type: 'listItem', content: [paragraph(text('Elemento'))] }],
    },
    { type: 'horizontalRule' },
    paragraph(text('Antes'), { type: 'hardBreak' }, text('Después')),
  ],
};

function pdfManifest(
  overrides: Partial<WritingExportPackage> = {},
): WritingExportPackage {
  return {
    title: 'Las Mareas Grises',
    description: 'Cartas del archipiélago.',
    chapters: [
      {
        title: 'La partida',
        summary: 'Primer movimiento.',
        document: richDocument,
      },
      { title: 'El regreso', document: null },
    ],
    ...overrides,
  };
}

function countOccurrences(value: string, fragment: string): number {
  return value.split(fragment).length - 1;
}

describe('buildWritingPdfHtml', () => {
  it('escapa el texto del usuario en metadatos, capítulos y cuerpo', () => {
    const dangerous = '<script>alert("x")</script>';
    const html = buildWritingPdfHtml(
      pdfManifest({
        title: dangerous,
        description: dangerous,
        chapters: [
          {
            title: dangerous,
            summary: dangerous,
            document: { type: 'doc', content: [paragraph(text(dangerous))] },
          },
        ],
      }),
    );

    expect(html).not.toContain('<script>');
    expect(html).not.toContain(dangerous);
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  });

  it('compone un documento HTML completo con la estructura esperada', () => {
    const html = buildWritingPdfHtml(pdfManifest());

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="es">');
    expect(html).toContain('<meta charset="utf-8"/>');
    expect(html).toContain('<title>Las Mareas Grises</title>');
    expect(html).toContain('<h1 class="book-title">Las Mareas Grises</h1>');
    expect(html).toContain(
      '<p class="book-description">Cartas del archipiélago.</p>',
    );
    expect(html.trimEnd().endsWith('</html>')).toBe(true);
  });

  it('usa Manuscrito como título de la pestaña si el libro no tiene título', () => {
    const html = buildWritingPdfHtml({ title: '', chapters: [] });

    expect(html).toContain('<title>Manuscrito</title>');
    expect(html).not.toContain('<h1 class="book-title">');
  });

  it('compone una sección por capítulo con etiqueta numerada, resumen y cuerpo', () => {
    const html = buildWritingPdfHtml(pdfManifest());

    expect(countOccurrences(html, '<section class="chapter">')).toBe(2);
    expect(html).toContain('<h2 class="chapter-title">1. La partida</h2>');
    expect(html).toContain('<h2 class="chapter-title">2. El regreso</h2>');
    expect(html).toContain('<p class="chapter-summary">Primer movimiento.</p>');
    expect(html).toContain('<h1>Título uno</h1>');
    expect(html).toContain('<h2>Título dos</h2>');
    expect(html).toContain(
      '<p>Texto <strong>fuerte</strong> y <em>cursiva</em></p>',
    );
    expect(html).toContain('<blockquote><p>Cita</p></blockquote>');
    expect(html).toContain('<ul>\n<li><p>Elemento</p></li>\n</ul>');
    expect(html).toContain('<hr/>');
    expect(html).toContain('<p>Antes<br/>Después</p>');
  });

  it('numera un capítulo sin título solo con su posición', () => {
    const html = buildWritingPdfHtml({
      title: '',
      chapters: [{ title: '   ', document: null }],
    });

    expect(html).toContain('<h2 class="chapter-title">1</h2>');
  });

  it('omite los títulos de capítulo con includeChapterTitles en false', () => {
    const withTitles = buildWritingPdfHtml(pdfManifest());
    const withoutTitles = buildWritingPdfHtml(pdfManifest(), {
      includeChapterTitles: false,
    });

    expect(withTitles).toContain(
      '<h2 class="chapter-title">1. La partida</h2>',
    );
    expect(withoutTitles).not.toContain('<h2 class="chapter-title">');
    expect(withoutTitles).not.toContain('1. La partida');
    expect(withoutTitles).toContain(
      '<p class="chapter-summary">Primer movimiento.</p>',
    );
  });

  it('añade el salto de página entre capítulos por defecto y lo omite al desactivarlo', () => {
    const withBreak = buildWritingPdfHtml(pdfManifest());
    const withoutBreak = buildWritingPdfHtml(pdfManifest(), {
      pageBreakBetweenChapters: false,
    });

    expect(withBreak).toContain('.chapter + .chapter {');
    expect(withBreak).toContain('break-before: page;');
    expect(withoutBreak).not.toContain('.chapter + .chapter');
    expect(withoutBreak).not.toContain('break-before: page');
  });

  it('estiliza el separador con líneas simétricas sin flex y conserva el salto de página', () => {
    const html = buildWritingPdfHtml(pdfManifest());

    expect(html).toContain('.scene-separator {');
    expect(html).toContain('.scene-separator-line {');
    expect(html).toContain('.scene-separator-marker {');
    expect(html).toContain('border-top: 1px solid #999999;');
    expect(html).toContain('break-inside: avoid;');
    expect(html).toContain('display: inline-block;');
    expect(html).toContain('vertical-align: middle;');
    expect(html).toContain('width: 25%;');
    expect(html).toContain('padding: 0 1em;');
    expect(html).not.toContain('.scene-separator::before');
    expect(html).not.toContain('.scene-separator::after');
    expect(html).not.toContain('display: flex;');
    expect(html).toContain('.chapter + .chapter {');
  });

  it('usa el marcador del manifiesto en el separador', () => {
    const html = buildWritingPdfHtml(
      pdfManifest({
        sceneMarker: '✳',
        chapters: [
          {
            title: 'Uno',
            document: { type: 'doc', content: [paragraph(text('⁂'))] },
          },
        ],
      }),
    );

    expect(html).toContain(
      '<div role="separator" aria-label="Separador de escena" class="scene-separator"><span class="scene-separator-line" aria-hidden="true"></span><span class="scene-separator-marker">✳</span><span class="scene-separator-line" aria-hidden="true"></span></div>',
    );
  });

  it('genera un documento válido para un libro vacío', () => {
    const html = buildWritingPdfHtml({ title: '', chapters: [] });

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="es">');
    expect(html).toContain('<title>Manuscrito</title>');
    expect(html).not.toContain('<section class="chapter">');
    expect(html.trimEnd().endsWith('</html>')).toBe(true);
  });

  it('incluye todos los capítulos en orden', () => {
    const html = buildWritingPdfHtml({
      title: 'Libro largo',
      chapters: Array.from({ length: 50 }, (_, index) => ({
        title: `Capítulo ${index + 1}`,
        document: null,
      })),
    });
    const labels = Array.from(
      html.matchAll(/<h2 class="chapter-title">([^<]+)<\/h2>/g),
      (match) => match[1] ?? '',
    );

    expect(labels).toHaveLength(50);
    expect(labels).toEqual(
      Array.from(
        { length: 50 },
        (_, index) => `${index + 1}. Capítulo ${index + 1}`,
      ),
    );
  });

  it('normaliza opciones inválidas sin lanzar', () => {
    const invalidOptions = {
      paperSize: 'a3',
      marginsMm: { topMm: -10, rightMm: 999, bottomMm: Number.NaN },
      includeChapterTitles: 'sí',
      pageBreakBetweenChapters: 1,
    } as unknown as WritingPdfExportOptions;

    expect(() =>
      buildWritingPdfHtml(pdfManifest(), invalidOptions),
    ).not.toThrow();
    expect(typeof buildWritingPdfHtml(pdfManifest(), invalidOptions)).toBe(
      'string',
    );
    expect(typeof buildWritingPdfHtml(pdfManifest(), null)).toBe('string');
  });
});

function lastWindow(): FakeWindowRecord {
  const window = electronState.windows.at(-1);

  if (window === undefined) {
    throw new Error('No se creó ninguna ventana oculta.');
  }

  return window;
}

async function printHiddenWindow(
  printer: ReturnType<typeof createWritingPdfPrinter>,
  options?: WritingPdfExportOptions,
): Promise<Uint8Array> {
  return printer.print({
    html: '<p>Hola</p>',
    settings: normalizeWritingPdfExportOptions(options),
  });
}

describe('createWritingPdfPrinter', () => {
  it('crea la ventana oculta con preferencias seguras y sin preload', async () => {
    await printHiddenWindow(createWritingPdfPrinter());

    const window = lastWindow();

    expect(window.options.show).toBe(false);
    expect(window.options.webPreferences).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      javascript: false,
    });
    expect(window.options.webPreferences).not.toHaveProperty('preload');
  });

  it('carga el HTML como data URL base64 en memoria', async () => {
    const html =
      '<!DOCTYPE html>\n<html lang="es"><body><p>Añoranza</p></body></html>';
    const printer = createWritingPdfPrinter();
    const prefix = 'data:text/html;charset=utf-8;base64,';

    await printer.print({
      html,
      settings: normalizeWritingPdfExportOptions(),
    });

    const url = lastWindow().loadURL.mock.calls[0]?.[0];

    expect(url?.startsWith(prefix)).toBe(true);
    expect(
      Buffer.from((url ?? '').slice(prefix.length), 'base64').toString('utf8'),
    ).toBe(html);
  });

  it('imprime con el tamaño de papel, los márgenes en pulgadas y el fondo', async () => {
    const printer = createWritingPdfPrinter();
    const marginsMm = { topMm: 10, rightMm: 15, bottomMm: 25, leftMm: 30 };
    const papers = [
      { paperSize: 'a4', widthMm: 210, heightMm: 297 },
      { paperSize: 'a5', widthMm: 148, heightMm: 210 },
      { paperSize: 'letter', widthMm: 215.9, heightMm: 279.4 },
    ] as const;

    for (const paper of papers) {
      await printHiddenWindow(printer, {
        paperSize: paper.paperSize,
        marginsMm,
      });

      const options = lastWindow().printToPDF.mock.calls[0]?.[0];

      expect(options?.pageSize?.width).toBeCloseTo(paper.widthMm / 25.4, 10);
      expect(options?.pageSize?.height).toBeCloseTo(paper.heightMm / 25.4, 10);
      expect(options?.margins).toEqual({
        top: 10 / 25.4,
        right: 15 / 25.4,
        bottom: 25 / 25.4,
        left: 30 / 25.4,
      });
      expect(options?.printBackground).toBe(true);
    }
  });

  it('devuelve los bytes resueltos por printToPDF como Uint8Array', async () => {
    const result = await printHiddenWindow(createWritingPdfPrinter());

    expect(result).toBeInstanceOf(Uint8Array);
    expect(Array.from(result)).toEqual(Array.from(electronState.pdfBytes));
  });

  it('rechaza y destruye la ventana si falla la impresión', async () => {
    electronState.printError = new Error('sin impresora');

    await expect(printHiddenWindow(createWritingPdfPrinter())).rejects.toThrow(
      'sin impresora',
    );

    const window = lastWindow();

    expect(window.printToPDF).toHaveBeenCalledTimes(1);
    expect(window.destroy).toHaveBeenCalledTimes(1);
  });

  it('rechaza y destruye la ventana si falla la carga', async () => {
    electronState.loadError = new Error('carga fallida');

    await expect(printHiddenWindow(createWritingPdfPrinter())).rejects.toThrow(
      'carga fallida',
    );

    const window = lastWindow();

    expect(window.printToPDF).not.toHaveBeenCalled();
    expect(window.destroy).toHaveBeenCalledTimes(1);
  });

  it('no destruye una ventana que ya estaba destruida', async () => {
    electronState.alreadyDestroyed = true;

    await expect(
      printHiddenWindow(createWritingPdfPrinter()),
    ).resolves.toBeInstanceOf(Uint8Array);
    expect(lastWindow().destroy).not.toHaveBeenCalled();
  });

  it('destruye la ventana exactamente una vez al terminar', async () => {
    await printHiddenWindow(createWritingPdfPrinter());

    const window = lastWindow();

    expect(window.isDestroyed).toHaveBeenCalled();
    expect(window.destroy).toHaveBeenCalledTimes(1);
  });
});

/**
 * Carpeta de documentos de prueba construida con `join` para que los
 * separadores sean los del sistema: el servicio usa `path.join` y `basename`.
 */
const DOCUMENTS_DIR = join('C:', 'Users', 'demo', 'Documents');
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);

function createFileSystem() {
  return {
    writeFile: vi.fn<(filePath: string, content: Uint8Array) => Promise<void>>(
      async () => {},
    ),
    rename: vi.fn<(from: string, to: string) => Promise<void>>(async () => {}),
    remove: vi.fn<(filePath: string) => Promise<void>>(async () => {}),
  };
}

function createPdfPrinter(bytes: Uint8Array = PDF_BYTES) {
  return {
    print: vi.fn<(request: WritingPdfPrintRequest) => Promise<Uint8Array>>(
      async () => bytes,
    ),
  };
}

/** Manifiesto JSON válido tal y como lo envía el renderer para PDF. */
function pdfManifestContent(): Uint8Array {
  return encode(
    serializeWritingExportPackage(
      { title: 'Las Mareas Grises', description: 'Cartas del archipiélago.' },
      [
        {
          title: 'La partida',
          summary: 'Primer movimiento.',
          orderIndex: 0,
          document: {
            type: 'doc',
            content: [paragraph(text('La nieve cubría el paso.'))],
          },
        },
      ],
    ),
  );
}

interface PdfExportOverrides {
  readonly fs?: ReturnType<typeof createFileSystem>;
  readonly filePath?: string;
  readonly canceled?: boolean;
  readonly pdfOptions?: WritingPdfExportOptions;
  readonly pdfPrinter?: ReturnType<typeof createPdfPrinter>;
}

function createPdfExport(overrides: PdfExportOverrides = {}) {
  const fs = overrides.fs ?? createFileSystem();
  const pdfPrinter = overrides.pdfPrinter ?? createPdfPrinter();
  const chosenPath =
    overrides.filePath ?? join(DOCUMENTS_DIR, 'manuscrito.pdf');
  const showSaveDialog = vi.fn(async () => ({
    canceled: overrides.canceled ?? false,
    filePath: chosenPath,
  }));
  const service = createWritingExportService({
    showSaveDialog,
    documentsDir: DOCUMENTS_DIR,
    fs,
    randomToken: () => 'token',
    pdfPrinter,
    ...(overrides.pdfOptions === undefined
      ? {}
      : { pdfOptions: overrides.pdfOptions }),
  });

  return { service, fs, pdfPrinter, showSaveDialog };
}

describe('exportación PDF del servicio de escritura', () => {
  it('imprime el libro y guarda el PDF de forma atómica', async () => {
    const chosen = join(DOCUMENTS_DIR, 'Mi libro.pdf');
    const { service, fs, pdfPrinter } = createPdfExport({ filePath: chosen });

    await expect(
      service.export({
        format: 'pdf',
        suggestedName: 'Mi libro',
        content: pdfManifestContent(),
      }),
    ).resolves.toEqual({ status: 'saved', fileName: 'Mi libro.pdf' });

    expect(pdfPrinter.print).toHaveBeenCalledTimes(1);

    const request = pdfPrinter.print.mock.calls[0]?.[0];

    expect(request?.settings).toEqual(normalizeWritingPdfExportOptions());
    expect(request?.html).toContain('<section class="chapter">');
    expect(request?.html).toContain(
      '<h2 class="chapter-title">1. La partida</h2>',
    );
    expect(request?.html).toContain('<p>La nieve cubría el paso.</p>');
    expect(fs.writeFile).toHaveBeenCalledWith(`${chosen}.token.tmp`, PDF_BYTES);
    expect(fs.rename).toHaveBeenCalledWith(`${chosen}.token.tmp`, chosen);
    expect(fs.remove).not.toHaveBeenCalled();
  });

  it('entrega al printer las opciones PDF normalizadas', async () => {
    const { service, pdfPrinter } = createPdfExport({
      pdfOptions: {
        paperSize: 'a5',
        marginsMm: { topMm: 10, rightMm: 15, bottomMm: 25, leftMm: 30 },
        includeChapterTitles: false,
        pageBreakBetweenChapters: false,
      },
    });

    await service.export({
      format: 'pdf',
      suggestedName: 'El umbral',
      content: pdfManifestContent(),
    });

    const request = pdfPrinter.print.mock.calls[0]?.[0];

    expect(request?.settings).toEqual({
      paperSize: 'a5',
      marginsMm: { topMm: 10, rightMm: 15, bottomMm: 25, leftMm: 30 },
      includeChapterTitles: false,
      pageBreakBetweenChapters: false,
    });
    expect(request?.html).not.toContain('<h2 class="chapter-title">');
  });

  it('recorta los márgenes fuera de rango antes de imprimir', async () => {
    const { service, pdfPrinter } = createPdfExport({
      pdfOptions: { marginsMm: { topMm: -5, rightMm: 999 } },
    });

    await service.export({
      format: 'pdf',
      suggestedName: 'El umbral',
      content: pdfManifestContent(),
    });

    expect(pdfPrinter.print.mock.calls[0]?.[0]?.settings.marginsMm).toEqual({
      topMm: 0,
      rightMm: 50,
      bottomMm: 20,
      leftMm: 20,
    });
  });

  it('traduce el fallo de impresión, no escribe y limpia el temporal', async () => {
    const chosen = join(DOCUMENTS_DIR, 'Mi libro.pdf');
    const pdfPrinter = createPdfPrinter();

    pdfPrinter.print.mockRejectedValueOnce(new Error('sin impresora'));

    const { service, fs } = createPdfExport({ filePath: chosen, pdfPrinter });

    await expect(
      service.export({
        format: 'pdf',
        suggestedName: 'Mi libro',
        content: pdfManifestContent(),
      }),
    ).rejects.toMatchObject({ code: 'WRITING_EXPORT_PDF_FAILED' });

    expect(fs.writeFile).not.toHaveBeenCalled();
    expect(fs.rename).not.toHaveBeenCalled();
    expect(fs.remove).toHaveBeenCalledWith(`${chosen}.token.tmp`);
  });

  it('rechaza un PDF vacío del printer sin escribir nada', async () => {
    const pdfPrinter = createPdfPrinter(new Uint8Array());
    const { service, fs } = createPdfExport({ pdfPrinter });

    await expect(
      service.export({
        format: 'pdf',
        suggestedName: 'El umbral',
        content: pdfManifestContent(),
      }),
    ).rejects.toMatchObject({ code: 'WRITING_EXPORT_PDF_FAILED' });

    expect(fs.writeFile).not.toHaveBeenCalled();
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('no imprime si el diálogo se cancela', async () => {
    const { service, fs, pdfPrinter } = createPdfExport({ canceled: true });

    await expect(
      service.export({
        format: 'pdf',
        suggestedName: 'El umbral',
        content: pdfManifestContent(),
      }),
    ).resolves.toEqual({ status: 'cancelled' });

    expect(pdfPrinter.print).not.toHaveBeenCalled();
    expect(fs.writeFile).not.toHaveBeenCalled();
  });

  it('rechaza un manifiesto PDF inválido antes de abrir el diálogo', async () => {
    const { service, showSaveDialog, pdfPrinter } = createPdfExport();

    await expect(
      service.export({
        format: 'pdf',
        suggestedName: 'El umbral',
        content: encode('{'),
      }),
    ).rejects.toMatchObject({ code: 'WRITING_EXPORT_INVALID_INPUT' });

    expect(showSaveDialog).not.toHaveBeenCalled();
    expect(pdfPrinter.print).not.toHaveBeenCalled();
  });

  it('valida el manifiesto PDF en assertValidWritingExportInput', () => {
    expect(() =>
      assertValidWritingExportInput({
        format: 'pdf',
        suggestedName: 'El umbral',
        content: pdfManifestContent(),
      }),
    ).not.toThrow();

    const invalidContents = [
      encode('{'),
      encode('[]'),
      encode('{"title":1,"chapters":[]}'),
      new Uint8Array([0xff, 0xfe]),
    ];

    for (const content of invalidContents) {
      expect(() =>
        assertValidWritingExportInput({
          format: 'pdf',
          suggestedName: 'El umbral',
          content,
        }),
      ).toThrow(WritingExportError);
    }
  });
});
