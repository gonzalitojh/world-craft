import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { MAP_GEOJSON_MAX_BYTES } from '@/shared/maps/geojson';
import {
  MapImportError,
  createMapImportService,
  readLimitedFile,
  sanitizeImportedFileName,
} from '@/main/maps/import-geojson';

function encode(value: unknown): string {
  return JSON.stringify(value);
}

function collection(features: readonly unknown[]): string {
  return encode({ type: 'FeatureCollection', features });
}

function feature(geometry: unknown, properties: unknown = {}): unknown {
  return { type: 'Feature', geometry, properties };
}

/**
 * Rutas de fixture construidas con `join`: el servicio sanea el nombre con
 * `path.basename`, que en Linux no reconoce la barra invertida de Windows.
 */
const DOCUMENTS_DIR = join('C:', 'Users', 'demo', 'Documents');
const DEFAULT_FILE_PATH = join(DOCUMENTS_DIR, 'costa.geojson');
const DATOS_DIR = join('C:', 'datos');

function createImport(
  options: {
    filePath?: string | undefined;
    canceled?: boolean;
    text?: string;
    size?: number;
    isFile?: boolean;
    isSymbolicLink?: boolean;
    statError?: Error;
    readError?: Error;
    readResult?: { readonly ok: false; readonly reason: 'too-large' };
  } = {},
) {
  const showOpenDialog = vi.fn(async () => ({
    canceled: options.canceled ?? false,
    filePaths:
      options.filePath === undefined
        ? [DEFAULT_FILE_PATH]
        : options.filePath === ''
          ? []
          : [options.filePath],
  }));
  const readLimited = vi.fn(async () => {
    if (options.readError !== undefined) {
      throw options.readError;
    }

    if (options.readResult !== undefined) {
      return options.readResult;
    }

    return {
      ok: true as const,
      bytes: new TextEncoder().encode(options.text ?? collection([])),
    };
  });
  const fs = {
    stat: vi.fn(async () => {
      if (options.statError !== undefined) {
        throw options.statError;
      }

      return {
        size: options.size ?? 100,
        isFile: options.isFile ?? true,
        isSymbolicLink: options.isSymbolicLink ?? false,
      };
    }),
    readLimited,
  };
  let counter = 0;
  const service = createMapImportService({
    showOpenDialog,
    fs,
    generateId: () => `new-${(counter += 1)}`,
  });

  return { service, showOpenDialog, fs, readLimited };
}

describe('importación GeoJSON: diálogo, tamaño y atomicidad', () => {
  it('cancela sin leer ni devolver rutas', async () => {
    const { service, fs } = createImport({ canceled: true });

    await expect(service.importGeoJson({ layerId: 'places' })).resolves.toEqual(
      { status: 'cancelled' },
    );
    expect(fs.stat).not.toHaveBeenCalled();
    expect(fs.readLimited).not.toHaveBeenCalled();
  });

  it('comprueba el tamaño con stat antes de leer', async () => {
    const { service, fs } = createImport({
      size: MAP_GEOJSON_MAX_BYTES + 1,
    });

    await expect(service.importGeoJson({ layerId: 'places' })).resolves.toEqual(
      {
        status: 'invalid',
        reason: 'MAP_GEOJSON_TOO_LARGE',
      },
    );
    expect(fs.readLimited).not.toHaveBeenCalled();
  });

  it('rechaza enlaces simbólicos y archivos que no son regulares', async () => {
    for (const overrides of [{ isSymbolicLink: true }, { isFile: false }]) {
      const { service, fs } = createImport(overrides);

      await expect(
        service.importGeoJson({ layerId: 'places' }),
      ).rejects.toMatchObject({ code: 'MAP_IMPORT_READ_FAILED' });
      expect(fs.readLimited).not.toHaveBeenCalled();
    }
  });

  it('devuelve features con IDs nuevos, capa destino y basename', async () => {
    const text = collection([
      feature({ type: 'Point', coordinates: [10, 20] }, { nombre: 'Faro' }),
      feature({
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      }),
    ]);
    const { service } = createImport({ text });
    const result = await service.importGeoJson({ layerId: 'places' });

    expect(result).toMatchObject({
      status: 'imported',
      fileName: 'costa.geojson',
      layerId: 'places',
    });

    if (result.status !== 'imported') {
      return;
    }

    expect(result.features.map((item) => item.id)).toEqual(['new-1', 'new-2']);
    expect(result.features.every((item) => item.layerId === 'places')).toBe(
      true,
    );
    expect(JSON.stringify(result)).not.toContain('C:');
  });

  it('es atómica: una feature inválida invalida todo el lote', async () => {
    const text = collection([
      feature({ type: 'Point', coordinates: [0, 0] }),
      feature({ type: 'MultiPoint', coordinates: [[0, 0]] }),
    ]);
    const { service } = createImport({ text });

    await expect(service.importGeoJson({ layerId: 'places' })).resolves.toEqual(
      {
        status: 'invalid',
        reason: 'MAP_GEOJSON_MULTI_GEOMETRY',
      },
    );
  });

  it('traduce JSON roto, agujeros y capa incoherente a códigos estables', async () => {
    const cases: { readonly text: string; readonly reason: string }[] = [
      { text: '{', reason: 'MAP_GEOJSON_INVALID_JSON' },
      {
        text: collection([
          feature({
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [4, 0],
                [4, 4],
                [0, 0],
              ],
              [
                [1, 1],
                [2, 1],
                [2, 2],
                [1, 1],
              ],
            ],
          }),
        ]),
        reason: 'MAP_GEOJSON_POLYGON_HOLES',
      },
      {
        text: collection([
          feature(
            { type: 'Point', coordinates: [0, 0] },
            { worldCraftLayerId: 'paths' },
          ),
        ]),
        reason: 'MAP_GEOJSON_LAYER_MISMATCH',
      },
    ];

    for (const { text, reason } of cases) {
      const { service } = createImport({ text });

      await expect(
        service.importGeoJson({ layerId: 'places' }),
      ).resolves.toEqual({ status: 'invalid', reason });
    }
  });

  it('rechaza una capa destino inválida antes de abrir el diálogo', async () => {
    const { service, showOpenDialog } = createImport();

    await expect(
      service.importGeoJson({ layerId: '../places' }),
    ).rejects.toMatchObject({ code: 'MAP_IMPORT_INVALID_INPUT' });
    expect(showOpenDialog).not.toHaveBeenCalled();
  });

  it('convierte un fallo de lectura en error controlado', async () => {
    const { service } = createImport({
      readError: new Error('sin permisos'),
    });

    await expect(
      service.importGeoJson({ layerId: 'places' }),
    ).rejects.toMatchObject({ code: 'MAP_IMPORT_READ_FAILED' });
  });

  it('convierte un fallo de stat en error controlado', async () => {
    const { service } = createImport({
      statError: new Error('no existe'),
    });

    await expect(
      service.importGeoJson({ layerId: 'places' }),
    ).rejects.toBeInstanceOf(MapImportError);
  });

  it('trata un archivo que crece tras lstat como demasiado grande', async () => {
    const { service, fs } = createImport({
      readResult: { ok: false, reason: 'too-large' },
    });

    await expect(service.importGeoJson({ layerId: 'places' })).resolves.toEqual(
      {
        status: 'invalid',
        reason: 'MAP_GEOJSON_TOO_LARGE',
      },
    );
    expect(fs.readLimited).toHaveBeenCalledWith(
      DEFAULT_FILE_PATH,
      MAP_GEOJSON_MAX_BYTES,
    );
  });

  it('devuelve un nombre sin caracteres de formato ni bidi', async () => {
    const { service } = createImport({
      filePath: join(DOCUMENTS_DIR, 'costa\u202Egeojson.geojson'),
    });

    await expect(
      service.importGeoJson({ layerId: 'places' }),
    ).resolves.toMatchObject({
      status: 'imported',
      fileName: 'costageojson.geojson',
    });
  });
});

describe('lectura acotada de importación', () => {
  /** Handle falso que simula `fstat`, lecturas por trozos y cierre. */
  function createHandle(options: {
    size?: number;
    isFile?: boolean;
    chunks?: readonly Uint8Array[];
  }) {
    const reads: {
      offset: number;
      length: number;
      position: number;
    }[] = [];
    let cursor = 0;
    const close = vi.fn(async () => {});
    const handle = {
      stat: vi.fn(async () => ({
        size: options.size ?? 0,
        isFile: () => options.isFile ?? true,
      })),
      read: vi.fn(
        async (
          buffer: Uint8Array,
          offset: number,
          length: number,
          position: number,
        ) => {
          reads.push({ offset, length, position });

          const chunk = options.chunks?.[cursor];
          cursor += 1;

          if (chunk === undefined) {
            return { bytesRead: 0 };
          }

          const bytesRead = Math.min(chunk.byteLength, length);
          buffer.set(chunk.subarray(0, bytesRead), offset);

          return { bytesRead };
        },
      ),
      close,
    };

    return { handle, close, reads };
  }

  it('lee hasta el límite exacto y cierra el handle', async () => {
    const content = new TextEncoder().encode('{"a":1}');
    const { handle, close } = createHandle({
      size: content.byteLength,
      chunks: [content],
    });

    const result = await readLimitedFile(
      join(DATOS_DIR, 'mapa.geojson'),
      8,
      () => Promise.resolve(handle),
    );

    expect(result).toEqual({ ok: true, bytes: content });
    expect(handle.stat).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('corta el archivo que crece por encima del tope y cierra el handle', async () => {
    const { handle, close, reads } = createHandle({
      size: 4,
      chunks: [new Uint8Array([1, 2, 3, 4]), new Uint8Array([5, 6, 7, 8, 9])],
    });

    const result = await readLimitedFile(
      join(DATOS_DIR, 'mapa.geojson'),
      8,
      () => Promise.resolve(handle),
    );

    expect(result).toEqual({ ok: false, reason: 'too-large' });
    expect(close).toHaveBeenCalledTimes(1);
    // Nunca se pide más de `maxBytes + 1` en una lectura ni en total.
    expect(reads.every((read) => read.length <= 9)).toBe(true);
    expect(
      reads.reduce((total, read) => total + read.length, 0),
    ).toBeLessThanOrEqual(18);
    expect(reads.at(-1)?.length).toBeGreaterThan(0);
  });

  it('rechaza un handle que no es archivo regular sin leer', async () => {
    const { handle, close } = createHandle({
      size: 10,
      isFile: false,
      chunks: [new Uint8Array([1, 2, 3])],
    });

    await expect(
      readLimitedFile(join(DATOS_DIR, 'mapa.geojson'), 8, () =>
        Promise.resolve(handle),
      ),
    ).rejects.toMatchObject({ code: 'MAP_IMPORT_READ_FAILED' });
    expect(handle.read).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('rechaza según fstat antes de leer y cierra el handle', async () => {
    const { handle, close } = createHandle({
      size: 9,
      chunks: [new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])],
    });

    await expect(
      readLimitedFile(join(DATOS_DIR, 'mapa.geojson'), 8, () =>
        Promise.resolve(handle),
      ),
    ).resolves.toEqual({ ok: false, reason: 'too-large' });
    expect(handle.read).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('cierra el handle si la lectura falla', async () => {
    const close = vi.fn(async () => {});
    const handle = {
      stat: vi.fn(async () => ({ size: 0, isFile: () => true })),
      read: vi.fn(async () => {
        throw new Error('EIO');
      }),
      close,
    };

    await expect(
      readLimitedFile(join(DATOS_DIR, 'mapa.geojson'), 8, () =>
        Promise.resolve(handle),
      ),
    ).rejects.toThrow('EIO');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('lee un archivo real con la apertura por defecto', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'world-craft-import-'));

    try {
      const filePath = join(directory, 'costa.geojson');
      const content = collection([]);
      await writeFile(filePath, content, 'utf8');

      const result = await readLimitedFile(filePath, MAP_GEOJSON_MAX_BYTES);

      expect(result.ok).toBe(true);

      if (result.ok) {
        expect(new TextDecoder('utf-8').decode(result.bytes)).toBe(content);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('sanea el nombre importado y aplica el fallback', () => {
    expect(sanitizeImportedFileName(join(DATOS_DIR, 'costa.geojson'))).toBe(
      'costa.geojson',
    );
    expect(
      sanitizeImportedFileName(join(DATOS_DIR, 'costa\u202E.geojson')),
    ).toBe('costa.geojson');
    expect(sanitizeImportedFileName(join(DATOS_DIR, '\u202E\u202E'))).toBe(
      'archivo',
    );
    expect(sanitizeImportedFileName(join(DATOS_DIR, 'a\u0001b.geojson'))).toBe(
      'ab.geojson',
    );
  });
});
