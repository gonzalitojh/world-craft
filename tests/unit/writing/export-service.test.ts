import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  WRITING_EXPORT_MAX_BYTES,
  type WritingExportInput,
} from '@/shared/contracts/writing';
import type { EntityRichTextDocument } from '@/shared/contracts/entities';
import {
  parseWritingExportPackage,
  serializeWritingExportPackage,
} from '@/shared/writing/export';
import {
  WritingExportError,
  assertValidWritingExportInput,
  buildWritingExportFileName,
  createUnavailableWritingExportService,
  createWritingExportService,
  ensureWritingExportExtension,
  isUtf8TextContent,
  packageWritingExport,
  writingExportDialogFilters,
} from '@/main/writing/export';

/**
 * Carpeta de documentos de prueba construida con `join` para que los
 * separadores sean los del sistema: el servicio usa `path.join` y `basename`,
 * así que una ruta con barras fijas de Windows no sería portable en Linux.
 */
const DOCUMENTS_DIR = join('C:', 'Users', 'demo', 'Documents');

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function createFileSystem() {
  return {
    writeFile: vi.fn<(filePath: string, content: Uint8Array) => Promise<void>>(
      async () => {},
    ),
    rename: vi.fn<(from: string, to: string) => Promise<void>>(async () => {}),
    remove: vi.fn<(filePath: string) => Promise<void>>(async () => {}),
  };
}

function createExport(
  overrides: {
    fs?: ReturnType<typeof createFileSystem>;
    filePath?: string | undefined;
    canceled?: boolean;
    content?: Uint8Array;
    format?: WritingExportInput['format'];
    suggestedName?: string;
  } = {},
) {
  const fs = overrides.fs ?? createFileSystem();
  const showSaveDialog = vi.fn(async () => ({
    canceled: overrides.canceled ?? false,
    ...(overrides.filePath === undefined
      ? { filePath: join(DOCUMENTS_DIR, 'manuscrito.md') }
      : { filePath: overrides.filePath }),
  }));
  const service = createWritingExportService({
    showSaveDialog,
    documentsDir: DOCUMENTS_DIR,
    fs,
    randomToken: () => 'token',
  });

  return { service, fs, showSaveDialog };
}

const PACKAGE_NOW = new Date('2021-02-03T04:05:06.789Z');

function manifestDocument(): EntityRichTextDocument {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'La marea sube.' }],
      },
    ],
  };
}

/** Manifiesto JSON tal y como lo envía el renderer para DOCX y EPUB. */
function manifestContent(): Uint8Array {
  return encode(
    serializeWritingExportPackage(
      { title: 'Las Mareas Grises', description: 'Cartas del archipiélago.' },
      [
        {
          title: 'Capítulo uno',
          summary: 'La marea.',
          orderIndex: 0,
          document: manifestDocument(),
        },
      ],
    ),
  );
}

/** Firma de cabecera local de un ZIP: `PK\x03\x04`. */
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04] as const;

describe('exportación de escritura: saneado de nombres', () => {
  it('compone el nombre con la extensión canónica del formato', () => {
    expect(buildWritingExportFileName('markdown', 'El umbral')).toBe(
      'El umbral.md',
    );
    expect(buildWritingExportFileName('text', 'El umbral')).toBe(
      'El umbral.txt',
    );
  });

  it('descarta una extensión final conocida y normaliza caracteres', () => {
    expect(buildWritingExportFileName('markdown', 'El umbral.md')).toBe(
      'El umbral.md',
    );
    expect(buildWritingExportFileName('text', 'El umbral.markdown')).toBe(
      'El umbral.txt',
    );
    expect(buildWritingExportFileName('markdown', 'e\u0301lite')).toBe(
      'élite.md',
    );
    expect(buildWritingExportFileName('markdown', 'a<b>:c"d/e\\f|g?h*i')).toBe(
      'a-b--c-d-e-f-g-h-i.md',
    );
    expect(buildWritingExportFileName('text', 'a\u0001b')).toBe('a-b.txt');
  });

  it('usa el nombre de reserva y evita nombres reservados de Windows', () => {
    expect(buildWritingExportFileName('markdown', '')).toBe('manuscrito.md');
    expect(buildWritingExportFileName('text', '   ')).toBe('manuscrito.txt');
    expect(buildWritingExportFileName('markdown', 'CON')).toBe('_CON.md');
  });

  it('usa .docx y .epub y descarta la extensión del nombre sugerido', () => {
    expect(buildWritingExportFileName('docx', 'El umbral')).toBe(
      'El umbral.docx',
    );
    expect(buildWritingExportFileName('epub', 'El umbral')).toBe(
      'El umbral.epub',
    );
    expect(buildWritingExportFileName('docx', 'El umbral.docx')).toBe(
      'El umbral.docx',
    );
    expect(buildWritingExportFileName('epub', 'El umbral.DOCX')).toBe(
      'El umbral.epub',
    );
    expect(buildWritingExportFileName('docx', '')).toBe('manuscrito.docx');
    expect(buildWritingExportFileName('epub', '   ')).toBe('manuscrito.epub');
    expect(buildWritingExportFileName('pdf', 'El umbral')).toBe(
      'El umbral.pdf',
    );
    expect(buildWritingExportFileName('pdf', 'El umbral.PDF')).toBe(
      'El umbral.pdf',
    );
    expect(buildWritingExportFileName('pdf', '')).toBe('manuscrito.pdf');
  });

  it('añade la extensión del formato si la ruta elegida no la lleva', () => {
    expect(ensureWritingExportExtension('markdown', 'libro')).toBe('libro.md');
    expect(ensureWritingExportExtension('markdown', 'libro.MD')).toBe(
      'libro.MD',
    );
    expect(ensureWritingExportExtension('text', 'libro.txt')).toBe('libro.txt');
    expect(ensureWritingExportExtension('text', 'libro.md')).toBe(
      'libro.md.txt',
    );
    expect(ensureWritingExportExtension('docx', 'libro')).toBe('libro.docx');
    expect(ensureWritingExportExtension('epub', 'libro')).toBe('libro.epub');
    expect(ensureWritingExportExtension('epub', 'libro.docx')).toBe(
      'libro.docx.epub',
    );
    expect(ensureWritingExportExtension('pdf', 'libro')).toBe('libro.pdf');
  });

  it('ofrece un filtro de diálogo por formato de paquete', () => {
    expect(writingExportDialogFilters('docx')).toEqual([
      { name: 'Documento Word', extensions: ['docx'] },
    ]);
    expect(writingExportDialogFilters('epub')).toEqual([
      { name: 'Libro electrónico', extensions: ['epub'] },
    ]);
    expect(writingExportDialogFilters('pdf')).toEqual([
      { name: 'Documento PDF', extensions: ['pdf'] },
    ]);
  });
});

describe('exportación de escritura: validación de entrada', () => {
  const valid: WritingExportInput = {
    format: 'markdown',
    suggestedName: 'El umbral del norte',
    content: encode('# El umbral\n\nLa nieve cubría el paso.'),
  };

  it('acepta Markdown y texto UTF-8 no vacíos', () => {
    expect(() => assertValidWritingExportInput(valid)).not.toThrow();
    expect(() =>
      assertValidWritingExportInput({
        ...valid,
        format: 'text',
        content: encode('La nieve cubría el paso.'),
      }),
    ).not.toThrow();
  });

  it('rechaza formatos desconocidos y entradas que no son objeto', () => {
    for (const input of [
      null,
      undefined,
      'texto',
      42,
      [],
      { ...valid, format: 'odt' },
    ]) {
      expect(() => assertValidWritingExportInput(input)).toThrow(
        WritingExportError,
      );
    }
  });

  it('rechaza nombres vacíos, con rutas o con caracteres de control', () => {
    for (const suggestedName of [
      '',
      '   ',
      'carpeta/libro',
      'C:\\libro',
      'libro\u0000',
      'x'.repeat(121),
    ]) {
      expect(() =>
        assertValidWritingExportInput({ ...valid, suggestedName }),
      ).toThrow(WritingExportError);
    }
  });

  it('acepta el límite exacto de bytes', () => {
    expect(() =>
      assertValidWritingExportInput({
        ...valid,
        content: new Uint8Array(WRITING_EXPORT_MAX_BYTES),
      }),
    ).not.toThrow();
  });

  it('rechaza contenido vacío, demasiado grande o que no es UTF-8', () => {
    expect(() =>
      assertValidWritingExportInput({
        ...valid,
        content: new Uint8Array(),
      }),
    ).toThrow(WritingExportError);
    expect(() =>
      assertValidWritingExportInput({
        ...valid,
        content: new Uint8Array(WRITING_EXPORT_MAX_BYTES + 1),
      }),
    ).toThrow(WritingExportError);
    expect(() =>
      assertValidWritingExportInput({
        ...valid,
        content: new Uint8Array([0xc3]),
      }),
    ).toThrow(WritingExportError);
    expect(() =>
      assertValidWritingExportInput({ ...valid, content: 'texto' }),
    ).toThrow(WritingExportError);
  });

  it('distingue texto UTF-8 válido de bytes truncados o binarios', () => {
    expect(isUtf8TextContent(encode('Álfheim'))).toBe(true);
    expect(isUtf8TextContent(new Uint8Array([0xc3]))).toBe(false);
    expect(isUtf8TextContent(new Uint8Array([0xff, 0xfe]))).toBe(false);
  });

  it('acepta el manifiesto UTF-8 en docx y epub', () => {
    for (const format of ['docx', 'epub'] as const) {
      expect(() =>
        assertValidWritingExportInput({
          format,
          suggestedName: 'El umbral',
          content: manifestContent(),
        }),
      ).not.toThrow();
    }
  });

  it('rechaza un manifiesto inválido en docx y epub', () => {
    const invalidContents = [
      encode('{'),
      encode('[]'),
      encode('{"title":1,"chapters":[]}'),
      encode('{"title":"Libro","chapters":[{"title":"Uno"}]}'),
      new Uint8Array([0xff, 0xfe]),
    ];

    for (const format of ['docx', 'epub'] as const) {
      for (const content of invalidContents) {
        expect(() =>
          assertValidWritingExportInput({
            format,
            suggestedName: 'El umbral',
            content,
          }),
        ).toThrow(WritingExportError);
      }
    }
  });

  it('sigue aceptando texto UTF-8 arbitrario en markdown y texto', () => {
    for (const format of ['markdown', 'text'] as const) {
      expect(() =>
        assertValidWritingExportInput({
          format,
          suggestedName: 'El umbral',
          content: encode('{"title":1}'),
        }),
      ).not.toThrow();
    }
  });
});

describe('exportación de escritura: servicio', () => {
  it('abre el diálogo con el nombre saneado y guarda de forma atómica', async () => {
    const { service, fs, showSaveDialog } = createExport();
    const content = encode('# El umbral');

    await expect(
      service.export({
        format: 'markdown',
        suggestedName: 'El umbral',
        content,
      }),
    ).resolves.toEqual({ status: 'saved', fileName: 'manuscrito.md' });

    expect(showSaveDialog).toHaveBeenCalledTimes(1);
    expect(showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: join(DOCUMENTS_DIR, 'El umbral.md'),
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      }),
    );
    expect(fs.writeFile).toHaveBeenCalledWith(
      `${join(DOCUMENTS_DIR, 'manuscrito.md')}.token.tmp`,
      content,
    );
    expect(fs.rename).toHaveBeenCalledWith(
      `${join(DOCUMENTS_DIR, 'manuscrito.md')}.token.tmp`,
      join(DOCUMENTS_DIR, 'manuscrito.md'),
    );
    expect(fs.remove).not.toHaveBeenCalled();
  });

  it('añade la extensión del formato a la ruta elegida y devuelve el basename', async () => {
    const chosen = join(DOCUMENTS_DIR, 'carpeta', 'Mi libro');
    const { service, fs } = createExport({ filePath: chosen });

    await expect(
      service.export({
        format: 'text',
        suggestedName: 'Mi libro',
        content: encode('Texto'),
      }),
    ).resolves.toEqual({ status: 'saved', fileName: 'Mi libro.txt' });
    expect(fs.rename).toHaveBeenCalledWith(
      `${chosen}.txt.token.tmp`,
      `${chosen}.txt`,
    );
  });

  it('no duplica la extensión si la ruta elegida ya la lleva', async () => {
    const chosen = join(DOCUMENTS_DIR, 'Mi libro.md');
    const { service, fs } = createExport({ filePath: chosen });

    await expect(
      service.export({
        format: 'markdown',
        suggestedName: 'Mi libro',
        content: encode('#'),
      }),
    ).resolves.toEqual({ status: 'saved', fileName: 'Mi libro.md' });
    expect(fs.rename).toHaveBeenCalledWith(`${chosen}.token.tmp`, chosen);
  });

  it('empaqueta el manifiesto en un ZIP antes de escribirlo', async () => {
    const chosen = join(DOCUMENTS_DIR, 'Mi libro.docx');
    const { fs, showSaveDialog } = createExport({ filePath: chosen });
    const content = manifestContent();
    const manifest = parseWritingExportPackage(content);

    if (manifest === null) {
      throw new Error('El manifiesto de prueba debería ser válido.');
    }

    const serviceWithClock = createWritingExportService({
      showSaveDialog,
      documentsDir: DOCUMENTS_DIR,
      fs,
      randomToken: () => 'token',
      now: () => PACKAGE_NOW,
    });

    await expect(
      serviceWithClock.export({
        format: 'docx',
        suggestedName: 'Mi libro',
        content,
      }),
    ).resolves.toEqual({ status: 'saved', fileName: 'Mi libro.docx' });

    expect(showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: chosen,
        filters: [{ name: 'Documento Word', extensions: ['docx'] }],
      }),
    );

    const written = fs.writeFile.mock.calls[0]?.[1];

    if (written === undefined) {
      throw new Error('No se escribió contenido.');
    }

    // Se escribe el ZIP generado, no el manifiesto crudo.
    expect(Array.from(written.slice(0, 4))).toEqual([...ZIP_SIGNATURE]);
    expect(written).not.toEqual(content);
    // La fecha inyectada hace el paquete determinista.
    await expect(
      packageWritingExport('docx', manifest, { now: PACKAGE_NOW }),
    ).resolves.toEqual(written);
  });

  it('empaqueta un EPUB con su filtro de diálogo', async () => {
    const chosen = join(DOCUMENTS_DIR, 'Mi libro.epub');
    const { service, fs, showSaveDialog } = createExport({ filePath: chosen });

    await expect(
      service.export({
        format: 'epub',
        suggestedName: 'Mi libro',
        content: manifestContent(),
      }),
    ).resolves.toEqual({ status: 'saved', fileName: 'Mi libro.epub' });

    expect(showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [{ name: 'Libro electrónico', extensions: ['epub'] }],
      }),
    );

    const written = fs.writeFile.mock.calls[0]?.[1];

    expect(written).toBeInstanceOf(Uint8Array);
    expect(Array.from(written?.slice(0, 4) ?? [])).toEqual([...ZIP_SIGNATURE]);
  });

  it('no empaqueta si el diálogo se cancela en un formato de paquete', async () => {
    const { service, fs } = createExport({ canceled: true });

    await expect(
      service.export({
        format: 'epub',
        suggestedName: 'El umbral',
        content: manifestContent(),
      }),
    ).resolves.toEqual({ status: 'cancelled' });
    expect(fs.writeFile).not.toHaveBeenCalled();
  });

  it('traduce y limpia el fallo de escritura también en docx', async () => {
    const chosen = join(DOCUMENTS_DIR, 'manuscrito.docx');
    const fs = createFileSystem();

    fs.writeFile.mockRejectedValueOnce(new Error('disco lleno'));

    const { service } = createExport({ fs, filePath: chosen });

    await expect(
      service.export({
        format: 'docx',
        suggestedName: 'El umbral',
        content: manifestContent(),
      }),
    ).rejects.toMatchObject({ code: 'WRITING_EXPORT_WRITE_FAILED' });
    expect(fs.remove).toHaveBeenCalledWith(`${chosen}.token.tmp`);
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('devuelve cancelled sin escribir si se cancela o no hay ruta', async () => {
    for (const overrides of [
      { canceled: true },
      { filePath: '' },
      { filePath: '   ' },
    ]) {
      const { service, fs, showSaveDialog } = createExport(overrides);

      await expect(
        service.export({
          format: 'markdown',
          suggestedName: 'El umbral',
          content: encode('#'),
        }),
      ).resolves.toEqual({ status: 'cancelled' });
      expect(showSaveDialog).toHaveBeenCalledTimes(1);
      expect(fs.writeFile).not.toHaveBeenCalled();
    }
  });

  it('valida antes del diálogo y no lo abre con contenido vacío', async () => {
    const { service, showSaveDialog } = createExport();

    await expect(
      service.export({
        format: 'markdown',
        suggestedName: 'El umbral',
        content: new Uint8Array(),
      }),
    ).rejects.toMatchObject({ code: 'WRITING_EXPORT_INVALID_INPUT' });
    expect(showSaveDialog).not.toHaveBeenCalled();
  });

  it('limpia el temporal si falla la escritura antes del renombrado', async () => {
    const fs = createFileSystem();

    fs.writeFile.mockRejectedValueOnce(new Error('permiso denegado'));

    const { service } = createExport({ fs });

    await expect(
      service.export({
        format: 'text',
        suggestedName: 'El umbral',
        content: encode('La nieve'),
      }),
    ).rejects.toMatchObject({ code: 'WRITING_EXPORT_WRITE_FAILED' });
    expect(fs.remove).toHaveBeenCalledWith(
      `${join(DOCUMENTS_DIR, 'manuscrito.md')}.txt.token.tmp`,
    );
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('traduce un fallo de escritura y limpia el temporal', async () => {
    const fs = createFileSystem();

    fs.rename.mockRejectedValueOnce(new Error('disco lleno'));

    const { service } = createExport({ fs });

    await expect(
      service.export({
        format: 'markdown',
        suggestedName: 'El umbral',
        content: encode('#'),
      }),
    ).rejects.toMatchObject({ code: 'WRITING_EXPORT_WRITE_FAILED' });
    expect(fs.remove).toHaveBeenCalledWith(
      `${join(DOCUMENTS_DIR, 'manuscrito.md')}.token.tmp`,
    );
  });

  it('queda inerte si la carpeta de documentos no es utilizable', () => {
    expect(() =>
      createWritingExportService({
        showSaveDialog: vi.fn(),
        documentsDir: '   ',
      }),
    ).toThrow(WritingExportError);
  });

  it('el servicio inerte rechaza la exportación con un código estable', async () => {
    await expect(
      createUnavailableWritingExportService().export({
        format: 'markdown',
        suggestedName: 'El umbral',
        content: encode('#'),
      }),
    ).rejects.toMatchObject({ code: 'WRITING_EXPORT_UNAVAILABLE' });
  });
});
