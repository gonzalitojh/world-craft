import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  MAP_EXPORT_MAX_BYTES,
  type MapExportInput,
} from '@/shared/contracts/maps';
import {
  MapExportError,
  assertValidMapExportInput,
  createMapExportService,
  hasPngSignature,
  hasValidPngHeader,
  isGeoJsonFeatureCollection,
  isSafeSvgContent,
} from '@/main/maps/export';
import {
  buildMapExportFileName,
  ensureMapExportExtension,
  sanitizeMapFileName,
} from '@/main/maps/dialogs';

const PNG_SIGNATURE_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/**
 * Carpeta de documentos de prueba construida con `join` para que los
 * separadores sean los del sistema: el servicio usa `path.join` y `basename`,
 * así que una ruta con barras fijas de Windows no sería portable en Linux.
 */
const DOCUMENTS_DIR = join('C:', 'Users', 'demo', 'Documents');

/**
 * Cabecera PNG sintética de 33 bytes: firma, longitud 13, `IHDR`, ancho,
 * alto, bit depth, tipo de color, compresión, filtro, entrelazado y CRC.
 * Es suficiente para la validación y para los flujos que solo escriben bytes.
 */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  const view = new DataView(bytes.buffer);

  bytes.set(PNG_SIGNATURE_BYTES, 0);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([8, 6, 0, 0, 0], 24);
  view.setUint32(29, 0);

  return bytes;
}

const PNG = pngHeader(1, 1);

/** PNG real de 1×1 (transparente) codificado en base64. */
const REAL_PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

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
    format?: MapExportInput['format'];
    suggestedName?: string;
  } = {},
) {
  const fs = overrides.fs ?? createFileSystem();
  const showSaveDialog = vi.fn(async () => ({
    canceled: overrides.canceled ?? false,
    ...(overrides.filePath === undefined
      ? { filePath: join(DOCUMENTS_DIR, 'mapa.png') }
      : overrides.filePath === ''
        ? {}
        : { filePath: overrides.filePath }),
  }));
  const service = createMapExportService({
    showSaveDialog,
    documentsDir: DOCUMENTS_DIR,
    fs,
    randomToken: () => 'token',
  });

  return { service, fs, showSaveDialog };
}

describe('exportación de mapas: saneado de nombres', () => {
  it('normaliza, elimina caracteres inválidos y controles y limita a 80', () => {
    expect(sanitizeMapFileName('Costa norte')).toBe('Costa norte');
    expect(sanitizeMapFileName('e\u0301lite')).toBe('élite');
    expect(sanitizeMapFileName('a<b>c:d"e/f\\g|h?i*j')).toBe(
      'a-b-c-d-e-f-g-h-i-j',
    );
    expect(sanitizeMapFileName('a\u0001b')).toBe('a-b');
    expect(sanitizeMapFileName('  nombre...  ')).toBe('nombre');
    expect(sanitizeMapFileName('x'.repeat(120))).toBe('x'.repeat(80));
    expect(sanitizeMapFileName('')).toBe('mapa');
    expect(sanitizeMapFileName('   ')).toBe('mapa');
  });

  it('evita nombres reservados de Windows', () => {
    expect(sanitizeMapFileName('CON')).toBe('_CON');
    expect(sanitizeMapFileName('nul')).toBe('_nul');
    expect(sanitizeMapFileName('COM1')).toBe('_COM1');
  });

  it('compone la extensión por formato y la respeta si ya existe', () => {
    expect(buildMapExportFileName('geojson', 'Costa norte')).toBe(
      'Costa norte.geojson',
    );
    expect(buildMapExportFileName('svg', 'Costa norte')).toBe(
      'Costa norte.svg',
    );
    expect(ensureMapExportExtension('png', 'C:\\mapas\\costa')).toBe(
      'C:\\mapas\\costa.png',
    );
    expect(ensureMapExportExtension('png', 'C:\\mapas\\costa.PNG')).toBe(
      'C:\\mapas\\costa.PNG',
    );
  });
});

describe('exportación de mapas: validación de contenido', () => {
  it('valida la firma PNG', () => {
    expect(hasPngSignature(PNG_SIGNATURE_BYTES)).toBe(true);
    expect(hasPngSignature(new Uint8Array([0x89, 0x50]))).toBe(false);
    expect(hasPngSignature(encode('no es png'))).toBe(false);
  });

  it('valida la cabecera PNG con IHDR y dimensiones razonables', () => {
    expect(hasValidPngHeader(PNG)).toBe(true);
    expect(hasValidPngHeader(REAL_PNG)).toBe(true);
    expect(hasValidPngHeader(pngHeader(16384, 16384))).toBe(true);

    // Dimensiones nulas o absurdas.
    expect(hasValidPngHeader(pngHeader(0, 1))).toBe(false);
    expect(hasValidPngHeader(pngHeader(1, 0))).toBe(false);
    expect(hasValidPngHeader(pngHeader(16385, 1))).toBe(false);
    expect(hasValidPngHeader(pngHeader(1, 16385))).toBe(false);
    expect(hasValidPngHeader(pngHeader(0xffffffff, 0xffffffff))).toBe(false);
  });

  it('rechaza cabeceras PNG truncadas o sin IHDR', () => {
    expect(hasValidPngHeader(PNG_SIGNATURE_BYTES)).toBe(false);
    expect(hasValidPngHeader(pngHeader(1, 1).subarray(0, 23))).toBe(false);

    const notIhdr = pngHeader(1, 1);
    notIhdr.set([0x49, 0x44, 0x41, 0x54], 12);
    expect(hasValidPngHeader(notIhdr)).toBe(false);

    // Firma correcta y resto basura: tipo de chunk inválido.
    const garbage = new Uint8Array(33);
    garbage.set(PNG_SIGNATURE_BYTES, 0);
    expect(hasValidPngHeader(garbage)).toBe(false);
  });

  it('assertValidMapExportInput exige cabecera PNG completa', () => {
    for (const content of [
      pngHeader(0, 0),
      pngHeader(1, 0),
      pngHeader(20000, 20000),
      PNG_SIGNATURE_BYTES,
    ]) {
      expect(() =>
        assertValidMapExportInput({
          format: 'png',
          suggestedName: 'Mapa',
          content,
        }),
      ).toThrow(MapExportError);
    }

    expect(() =>
      assertValidMapExportInput({
        format: 'png',
        suggestedName: 'Mapa',
        content: PNG,
      }),
    ).not.toThrow();
  });

  it('exige raíz SVG y rechaza DOCTYPE y ENTITY', () => {
    expect(isSafeSvgContent(encode('<svg xmlns="x"><path /></svg>'))).toBe(
      true,
    );
    expect(
      isSafeSvgContent(encode('\uFEFF<?xml version="1.0"?><svg></svg>')),
    ).toBe(true);
    expect(isSafeSvgContent(encode('<html></html>'))).toBe(false);
    expect(
      isSafeSvgContent(encode('<!DOCTYPE svg [<!ENTITY x "y">]><svg></svg>')),
    ).toBe(false);
    expect(isSafeSvgContent(encode('<svg><!ENTITY x "y"></svg>'))).toBe(false);
  });

  it('exige una FeatureCollection de GeoJSON', () => {
    expect(
      isGeoJsonFeatureCollection(
        encode('{"type":"FeatureCollection","features":[]}'),
      ),
    ).toBe(true);
    expect(
      isGeoJsonFeatureCollection(
        encode('{"type":"Feature","geometry":null,"properties":{}}'),
      ),
    ).toBe(false);
    expect(isGeoJsonFeatureCollection(encode('{'))).toBe(false);
  });

  it('rechaza tamaños fuera de límite antes de abrir el diálogo', async () => {
    const { service, showSaveDialog } = createExport();
    const tooLarge = new Uint8Array(MAP_EXPORT_MAX_BYTES.geojson + 1);

    await expect(
      service.export({
        format: 'geojson',
        suggestedName: 'Mapa',
        content: tooLarge,
      }),
    ).rejects.toMatchObject({ code: 'MAP_EXPORT_INVALID_INPUT' });
    expect(showSaveDialog).not.toHaveBeenCalled();
  });

  it('rechaza contenido con firma o raíz incorrectas', () => {
    expect(() =>
      assertValidMapExportInput({
        format: 'png',
        suggestedName: 'Mapa',
        content: encode('<svg></svg>'),
      }),
    ).toThrow(MapExportError);

    expect(() =>
      assertValidMapExportInput({
        format: 'svg',
        suggestedName: 'Mapa',
        content: encode('{"type":"FeatureCollection","features":[]}'),
      }),
    ).toThrow(MapExportError);

    expect(() =>
      assertValidMapExportInput({
        format: 'geojson',
        suggestedName: 'Mapa',
        content: encode('<svg></svg>'),
      }),
    ).toThrow(MapExportError);
  });
});

describe('exportación de mapas: diálogo y escritura atómica', () => {
  it('cancela sin escribir nada', async () => {
    const { service, fs, showSaveDialog } = createExport({ canceled: true });
    const result = await service.export({
      format: 'png',
      suggestedName: 'Mapa',
      content: PNG,
    });

    expect(result).toEqual({ status: 'cancelled' });
    expect(showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: join(DOCUMENTS_DIR, 'Mapa.png'),
        filters: [{ name: expect.any(String), extensions: ['png'] }],
      }),
    );
    expect(fs.writeFile).not.toHaveBeenCalled();
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('escribe en un temporal, renombra y devuelve solo el basename', async () => {
    const { service, fs } = createExport({
      filePath: join(DOCUMENTS_DIR, 'Costa norte'),
    });
    const result = await service.export({
      format: 'geojson',
      suggestedName: 'Costa norte',
      content: encode('{"type":"FeatureCollection","features":[]}'),
    });

    expect(result).toEqual({
      status: 'saved',
      fileName: 'Costa norte.geojson',
    });
    expect(JSON.stringify(result)).not.toContain('C:');
    expect(fs.writeFile).toHaveBeenCalledWith(
      join(DOCUMENTS_DIR, 'Costa norte.geojson.token.tmp'),
      expect.any(Uint8Array),
    );
    expect(fs.rename).toHaveBeenCalledWith(
      join(DOCUMENTS_DIR, 'Costa norte.geojson.token.tmp'),
      join(DOCUMENTS_DIR, 'Costa norte.geojson'),
    );
    expect(fs.remove).not.toHaveBeenCalled();
  });

  it('sanea el nombre sugerido en la ruta por defecto', async () => {
    const { service, showSaveDialog } = createExport();

    await service.export({
      format: 'svg',
      suggestedName: 'CON: mapa/uno',
      content: encode('<svg></svg>'),
    });

    expect(showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: join(DOCUMENTS_DIR, 'CON- mapa-uno.svg'),
      }),
    );
  });

  it('no devuelve saved si la escritura falla y limpia el temporal', async () => {
    const fs = createFileSystem();

    fs.writeFile.mockRejectedValueOnce(new Error('disco lleno'));

    const { service } = createExport({ fs });

    await expect(
      service.export({ format: 'png', suggestedName: 'Mapa', content: PNG }),
    ).rejects.toMatchObject({ code: 'MAP_EXPORT_WRITE_FAILED' });
    expect(fs.remove).toHaveBeenCalledWith(
      join(DOCUMENTS_DIR, 'mapa.png.token.tmp'),
    );
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('limpia el temporal si el renombrado falla', async () => {
    const fs = createFileSystem();

    fs.rename.mockRejectedValueOnce(new Error('destino bloqueado'));

    const { service } = createExport({ fs });

    await expect(
      service.export({ format: 'png', suggestedName: 'Mapa', content: PNG }),
    ).rejects.toMatchObject({ code: 'MAP_EXPORT_WRITE_FAILED' });
    expect(fs.remove).toHaveBeenCalledTimes(1);
  });
});
