import { describe, expect, it, vi } from 'vitest';

import { MapInputError } from '@/main/maps/errors';
import { AssetError } from '@/main/assets/errors';
import type { MapBackgroundService } from '@/main/maps/background';
import { MapExportError, type MapExportService } from '@/main/maps/export';
import {
  MapImportError,
  type MapImportService,
} from '@/main/maps/import-geojson';
import type { MapsService } from '@/main/maps/service';
import {
  createMapsIpcHandlers,
  type MapsFileIpcDependencies,
} from '@/main/ipc/handlers/maps';
import { createIpcRouter, type IpcHandlers } from '@/main/ipc/registry';
import { IPC_CHANNELS } from '@/shared/contracts/channels';
import {
  createEmptyMapDocument,
  serializeMapDocument,
} from '@/shared/maps/document';
import { createEmptyMapDocumentV4 } from '@/shared/maps/document-v4';
import { createDefaultMapStyle } from '@/shared/maps/style';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const MAP_ID = '01900000-0000-7000-8000-000000000002';

function createService(overrides: Partial<MapsService> = {}): MapsService {
  return {
    list: () => ({ items: [], nextCursor: null, available: true }),
    get: () => null,
    create: () => ({ status: 'name-taken' }),
    update: () => ({ status: 'not-found' }),
    duplicate: () => ({ status: 'not-found' }),
    save: () => ({ status: 'not-found' }),
    setThumbnail: async () => ({ status: 'not-found' }),
    remove: () => ({ status: 'deleted' }),
    ...overrides,
  };
}

function createFiles(
  overrides: Partial<MapsFileIpcDependencies> = {},
): MapsFileIpcDependencies {
  return {
    exportService: {
      export: async () => ({ status: 'cancelled' }),
    } satisfies MapExportService,
    importService: {
      importGeoJson: async () => ({ status: 'cancelled' }),
    } satisfies MapImportService,
    backgroundService: {
      importBackground: async () => ({ status: 'cancelled' }),
      readBackground: async () => ({ status: 'not-found' }),
    } satisfies MapBackgroundService,
    ...overrides,
  };
}

function createRoute(
  service: MapsService,
  files: Partial<MapsFileIpcDependencies> = {},
) {
  return createIpcRouter(
    createMapsIpcHandlers(service, files) as unknown as IpcHandlers,
  );
}

describe('handlers IPC de mapas', () => {
  it('atiende list, get, create, update, duplicate, save, miniatura y borrado', async () => {
    const save = vi.fn((): ReturnType<MapsService['save']> => ({
      status: 'conflict',
      revision: 3,
    }));
    const route = createRoute(createService({ save }));

    await expect(
      route(IPC_CHANNELS.mapsList, { worldId: WORLD_ID }),
    ).resolves.toEqual({
      ok: true,
      data: { items: [], nextCursor: null, available: true },
    });
    await expect(
      route(IPC_CHANNELS.mapsGet, { worldId: WORLD_ID, id: MAP_ID }),
    ).resolves.toEqual({ ok: true, data: null });
    await expect(
      route(IPC_CHANNELS.mapsCreate, { worldId: WORLD_ID, name: 'Mapa' }),
    ).resolves.toEqual({ ok: true, data: { status: 'name-taken' } });
    await expect(
      route(IPC_CHANNELS.mapsUpdate, {
        worldId: WORLD_ID,
        id: MAP_ID,
        name: 'Mapa',
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'not-found' } });
    await expect(
      route(IPC_CHANNELS.mapsDuplicate, {
        worldId: WORLD_ID,
        id: MAP_ID,
        name: 'Copia',
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'not-found' } });
    await expect(
      route(IPC_CHANNELS.mapsSave, {
        worldId: WORLD_ID,
        id: MAP_ID,
        document: createEmptyMapDocument(),
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      }),
    ).resolves.toEqual({
      ok: true,
      data: { status: 'conflict', revision: 3 },
    });
    await expect(
      route(IPC_CHANNELS.mapsSetThumbnail, {
        worldId: WORLD_ID,
        id: MAP_ID,
        content: new Uint8Array([1]),
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'not-found' } });
    await expect(
      route(IPC_CHANNELS.mapsRemove, { worldId: WORLD_ID, id: MAP_ID }),
    ).resolves.toEqual({ ok: true, data: { status: 'deleted' } });
  });

  it('acepta un documento v4 válido y lo entrega al servicio', async () => {
    const save = vi.fn((): ReturnType<MapsService['save']> => ({
      status: 'not-found',
    }));
    const route = createRoute(createService({ save }));
    const document = createEmptyMapDocumentV4({
      operations: [
        {
          kind: 'brush',
          id: 'brush-1',
          layerId: 'terrain',
          seed: 42,
          points: [{ x: 100, y: 100 }],
          size: 24,
          opacity: 0.8,
          roughness: 0.3,
          density: 0.5,
          color: '#aabbcc',
          variant: 2,
        },
      ],
    });
    const payload = {
      worldId: WORLD_ID,
      id: MAP_ID,
      document,
      style: createDefaultMapStyle(),
      bounds: null,
      baseRevision: 1,
    };

    await expect(route(IPC_CHANNELS.mapsSave, payload)).resolves.toEqual({
      ok: true,
      data: { status: 'not-found' },
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ document }));

    // v3 sigue llegando al servicio con la misma forma.
    await expect(
      route(IPC_CHANNELS.mapsSave, {
        ...payload,
        document: createEmptyMapDocument(),
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'not-found' } });
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('rechaza un v4 inválido sin llamar al servicio', async () => {
    const save = vi.fn((): ReturnType<MapsService['save']> => ({
      status: 'not-found',
    }));
    const route = createRoute(createService({ save }));
    const document = createEmptyMapDocumentV4();

    await expect(
      route(IPC_CHANNELS.mapsSave, {
        worldId: WORLD_ID,
        id: MAP_ID,
        document: {
          ...document,
          canvas: { ...document.canvas, width: 4_096 },
        },
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INVALID_INPUT' } });
    expect(save).not.toHaveBeenCalled();
  });

  it('valida la forma, los límites y las propiedades extra', async () => {
    const save = vi.fn((): ReturnType<MapsService['save']> => ({
      status: 'not-found',
    }));
    const route = createRoute(createService({ save }));

    for (const [channel, payload] of [
      [IPC_CHANNELS.mapsList, { worldId: 'no-uuid' }],
      [IPC_CHANNELS.mapsList, { worldId: WORLD_ID, extra: true }],
      [IPC_CHANNELS.mapsGet, { worldId: WORLD_ID, id: MAP_ID, extra: true }],
      [IPC_CHANNELS.mapsCreate, { worldId: WORLD_ID, name: '' }],
      [IPC_CHANNELS.mapsCreate, { worldId: WORLD_ID, name: 'x'.repeat(121) }],
      [
        IPC_CHANNELS.mapsSave,
        {
          worldId: WORLD_ID,
          id: MAP_ID,
          document: { format: 'otro' },
          style: createDefaultMapStyle(),
          bounds: null,
          baseRevision: 1,
        },
      ],
      [
        IPC_CHANNELS.mapsSave,
        {
          worldId: WORLD_ID,
          id: MAP_ID,
          document: { ...createEmptyMapDocumentV4(), version: 5 },
          style: createDefaultMapStyle(),
          bounds: null,
          baseRevision: 1,
        },
      ],
      [
        IPC_CHANNELS.mapsSave,
        {
          worldId: WORLD_ID,
          id: MAP_ID,
          document: createEmptyMapDocument(),
          style: createDefaultMapStyle(),
          bounds: null,
          baseRevision: 0,
        },
      ],
      [
        IPC_CHANNELS.mapsSetThumbnail,
        { worldId: WORLD_ID, id: MAP_ID, content: new Uint8Array() },
      ],
      [
        IPC_CHANNELS.mapsSetThumbnail,
        { worldId: WORLD_ID, id: MAP_ID, content: 'png' },
      ],
    ] as const) {
      await expect(route(channel, payload)).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INPUT' },
      });
    }

    // Ningún payload inválido de `maps:save` (incluido v5) llegó al servicio.
    expect(save).not.toHaveBeenCalled();

    // Control: un documento v3 válido sí se entrega al servicio.
    await expect(
      route(IPC_CHANNELS.mapsSave, {
        worldId: WORLD_ID,
        id: MAP_ID,
        document: createEmptyMapDocument(),
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'not-found' } });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('traduce MapInputError a INVALID_INPUT sin filtrar el mensaje', async () => {
    const route = createRoute(
      createService({
        create: () => {
          throw new MapInputError('MAP_WORLD_NOT_FOUND');
        },
      }),
    );

    const result = await route(IPC_CHANNELS.mapsCreate, {
      worldId: WORLD_ID,
      name: 'Mapa',
    });

    expect(result).toEqual({
      ok: false,
      error: { code: 'INVALID_INPUT' },
    });
    expect(JSON.stringify(result)).not.toContain('MAP_WORLD_NOT_FOUND');
  });

  it('atiende exportación e importación GeoJSON por sus canales', async () => {
    const exportMap = vi.fn(async () => ({
      status: 'saved' as const,
      fileName: 'costa-norte.svg',
    }));
    const importGeoJson = vi.fn(async () => ({
      status: 'imported' as const,
      fileName: 'costa.geojson',
      layerId: 'places',
      flattened: 0,
      features: [
        {
          id: 'f1',
          layerId: 'places',
          geometry: { type: 'Point' as const, coordinates: [0, 0] as const },
          properties: {},
        },
      ],
    }));
    const route = createRoute(
      createService(),
      createFiles({
        exportService: { export: exportMap },
        importService: { importGeoJson },
      }),
    );

    await expect(
      route(IPC_CHANNELS.mapsExport, {
        format: 'svg',
        suggestedName: 'Costa norte',
        content: new Uint8Array([1, 2, 3]),
      }),
    ).resolves.toEqual({
      ok: true,
      data: { status: 'saved', fileName: 'costa-norte.svg' },
    });
    expect(exportMap).toHaveBeenCalledWith({
      format: 'svg',
      suggestedName: 'Costa norte',
      content: new Uint8Array([1, 2, 3]),
    });

    await expect(
      route(IPC_CHANNELS.mapsImportGeoJson, { layerId: 'places' }),
    ).resolves.toMatchObject({
      ok: true,
      data: { status: 'imported', fileName: 'costa.geojson' },
    });
    expect(importGeoJson).toHaveBeenCalledWith({ layerId: 'places' });
  });

  it('atiende la importación y la lectura del fondo raster', async () => {
    const asset = {
      id: '01900000-0000-7000-8000-000000000020',
      worldId: WORLD_ID,
      width: 1024,
      height: 768,
      alt: null,
      createdAt: 1_760_000_000_000,
    };
    const importBackground = vi.fn(async () => ({
      status: 'imported' as const,
      asset,
    }));
    const readBackground = vi.fn(async () => ({
      status: 'ok' as const,
      content: new Uint8Array([1, 2, 3]),
      mime: 'image/webp' as const,
    }));
    const route = createRoute(
      createService(),
      createFiles({
        backgroundService: { importBackground, readBackground },
      }),
    );

    await expect(
      route(IPC_CHANNELS.mapsImportBackground, {
        worldId: WORLD_ID,
        mapId: MAP_ID,
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'imported', asset } });
    expect(importBackground).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      mapId: MAP_ID,
    });

    await expect(
      route(IPC_CHANNELS.mapsReadBackground, {
        worldId: WORLD_ID,
        mapId: MAP_ID,
        assetId: asset.id,
      }),
    ).resolves.toEqual({
      ok: true,
      data: {
        status: 'ok',
        content: new Uint8Array([1, 2, 3]),
        mime: 'image/webp',
      },
    });
    expect(readBackground).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      mapId: MAP_ID,
      assetId: asset.id,
    });
  });

  it('devuelve not-found en los canales de fondo si el mapa no existe', async () => {
    const route = createRoute(
      createService(),
      createFiles({
        backgroundService: {
          importBackground: async () => ({ status: 'not-found' }),
          readBackground: async () => ({ status: 'not-found' }),
        },
      }),
    );

    await expect(
      route(IPC_CHANNELS.mapsImportBackground, {
        worldId: WORLD_ID,
        mapId: MAP_ID,
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'not-found' } });
    await expect(
      route(IPC_CHANNELS.mapsReadBackground, {
        worldId: WORLD_ID,
        mapId: MAP_ID,
        assetId: MAP_ID,
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'not-found' } });
  });

  it('valida el payload de importación y lectura del fondo raster', async () => {
    const route = createRoute(createService(), createFiles());

    for (const [channel, payload] of [
      [IPC_CHANNELS.mapsImportBackground, { worldId: WORLD_ID }],
      [
        IPC_CHANNELS.mapsImportBackground,
        { worldId: 'no-uuid', mapId: MAP_ID },
      ],
      [
        IPC_CHANNELS.mapsImportBackground,
        { worldId: WORLD_ID, mapId: MAP_ID, extra: true },
      ],
      [IPC_CHANNELS.mapsReadBackground, { worldId: WORLD_ID, mapId: MAP_ID }],
      [
        IPC_CHANNELS.mapsReadBackground,
        { worldId: WORLD_ID, mapId: MAP_ID, assetId: 'no-uuid' },
      ],
      [
        IPC_CHANNELS.mapsReadBackground,
        { worldId: WORLD_ID, mapId: MAP_ID, assetId: MAP_ID, extra: true },
      ],
    ] as const) {
      await expect(route(channel, payload)).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INPUT' },
      });
    }
  });

  it('valida el payload de exportación e importación', async () => {
    const route = createRoute(createService(), createFiles());

    for (const [channel, payload] of [
      [
        IPC_CHANNELS.mapsExport,
        { format: 'pdf', suggestedName: 'Mapa', content: new Uint8Array([1]) },
      ],
      [
        IPC_CHANNELS.mapsExport,
        { format: 'png', suggestedName: '', content: new Uint8Array([1]) },
      ],
      [
        IPC_CHANNELS.mapsExport,
        {
          format: 'png',
          suggestedName: 'Mapa',
          content: new Uint8Array(),
        },
      ],
      [
        IPC_CHANNELS.mapsExport,
        {
          format: 'svg',
          suggestedName: 'Mapa',
          content: 'texto',
        },
      ],
      [IPC_CHANNELS.mapsImportGeoJson, { layerId: '../places' }],
      [IPC_CHANNELS.mapsImportGeoJson, { layerId: 'places', extra: true }],
    ] as const) {
      await expect(route(channel, payload)).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INPUT' },
      });
    }
  });

  it('traduce errores de entrada de archivos y oculta los de escritura', async () => {
    const invalidExport = createRoute(
      createService(),
      createFiles({
        exportService: {
          export: async () => {
            throw new MapExportError('MAP_EXPORT_INVALID_INPUT');
          },
        },
      }),
    );

    await expect(
      invalidExport(IPC_CHANNELS.mapsExport, {
        format: 'png',
        suggestedName: 'Mapa',
        content: new Uint8Array([1]),
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INVALID_INPUT' } });

    const brokenExport = createRoute(
      createService(),
      createFiles({
        exportService: {
          export: async () => {
            throw new Error('C:\\rutas\\internas');
          },
        },
      }),
    );

    await expect(
      brokenExport(IPC_CHANNELS.mapsExport, {
        format: 'png',
        suggestedName: 'Mapa',
        content: new Uint8Array([1]),
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });

    const invalidImport = createRoute(
      createService(),
      createFiles({
        importService: {
          importGeoJson: async () => {
            throw new MapImportError('MAP_IMPORT_INVALID_INPUT');
          },
        },
      }),
    );

    await expect(
      invalidImport(IPC_CHANNELS.mapsImportGeoJson, { layerId: 'places' }),
    ).resolves.toEqual({ ok: false, error: { code: 'INVALID_INPUT' } });

    const invalidBackground = createRoute(
      createService(),
      createFiles({
        backgroundService: {
          importBackground: async () => {
            throw new AssetError('ASSET_INPUT_INVALID');
          },
          readBackground: async () => {
            throw new AssetError('ASSET_INPUT_INVALID');
          },
        },
      }),
    );

    await expect(
      invalidBackground(IPC_CHANNELS.mapsImportBackground, {
        worldId: WORLD_ID,
        mapId: MAP_ID,
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INVALID_INPUT' } });

    const brokenBackground = createRoute(
      createService(),
      createFiles({
        backgroundService: {
          importBackground: async () => {
            throw new Error('C:\\rutas\\internas');
          },
          readBackground: async () => ({ status: 'not-found' }),
        },
      }),
    );

    await expect(
      brokenBackground(IPC_CHANNELS.mapsImportBackground, {
        worldId: WORLD_ID,
        mapId: MAP_ID,
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });
  });

  it('serializa un documento válido para el contrato de guardado', () => {
    const text = serializeMapDocument(createEmptyMapDocument());

    expect(text).toContain('world-craft-map');
  });
});
