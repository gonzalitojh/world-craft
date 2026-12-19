import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  WRITING_EXPORT_MAX_BYTES,
  type WritingExportInput,
} from '@/shared/contracts/writing';
import {
  WritingExportError,
  assertValidWritingExportInput,
  buildWritingExportFileName,
  createUnavailableWritingExportService,
  createWritingExportService,
  ensureWritingExportExtension,
  isUtf8TextContent,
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
    writeFile: vi.fn(async () => {}),
    rename: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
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

  it('añade la extensión del formato si la ruta elegida no la lleva', () => {
    expect(ensureWritingExportExtension('markdown', 'libro')).toBe('libro.md');
    expect(ensureWritingExportExtension('markdown', 'libro.MD')).toBe(
      'libro.MD',
    );
    expect(ensureWritingExportExtension('text', 'libro.txt')).toBe('libro.txt');
    expect(ensureWritingExportExtension('text', 'libro.md')).toBe(
      'libro.md.txt',
    );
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
      { ...valid, format: 'pdf' },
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
