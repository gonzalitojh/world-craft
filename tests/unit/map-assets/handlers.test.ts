/**
 * Handlers IPC de assets cartográficos.
 *
 * Dobles del servicio y del selector nativo: se comprueba que cada payload
 * válido llega tal cual al método correcto, que los esquemas estrictos cortan
 * campos extra, pivots fuera de rango y categorías desconocidas antes de tocar
 * el servicio, y que los errores se traducen sin filtrar detalles internos.
 */
import { describe, expect, it, vi } from 'vitest';

import { createMapAssetsIpcHandlers } from '@/main/ipc/handlers/map-assets';
import { createIpcRouter, type IpcHandlers } from '@/main/ipc/registry';
import {
  MapAssetInputError,
  type MapAssetImportOutcome,
  type MapAssetsService,
} from '@/main/map-assets/service';
import { IPC_CHANNELS } from '@/shared/contracts/channels';
import {
  MAP_ASSET_NAME_MAX_LENGTH,
  type MapAssetSummary,
} from '@/shared/contracts/map-assets';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const ASSET_ID = '01900000-0000-7000-8000-000000000002';
const OTHER_ASSET_ID = '01900000-0000-7000-8000-000000000003';
/** UUID v4 válido de forma pero fuera del patrón v7 del contrato. */
const UUID_V4 = '550e8400-e29b-41d4-a716-446655440000';

function makeSummary(
  overrides: Partial<MapAssetSummary> = {},
): MapAssetSummary {
  return {
    id: ASSET_ID,
    worldId: WORLD_ID,
    name: 'Faro costero',
    category: 'stamp',
    pivot: { x: 0.5, y: 0.5 },
    thumbnailAssetId: null,
    image: {
      width: 64,
      height: 48,
      mimeType: 'image/webp',
      byteSize: 1024,
    },
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_001,
    ...overrides,
  };
}

function createService(
  overrides: Partial<MapAssetsService> = {},
): MapAssetsService {
  return {
    list: () => [],
    importFiles: async () => [],
    update: () => ({ status: 'not-found' }),
    remove: () => ({ status: 'not-found' }),
    ...overrides,
  };
}

function createRoute(
  service: MapAssetsService,
  pickFiles: () => Promise<readonly string[]> = async () => [],
) {
  return createIpcRouter(
    createMapAssetsIpcHandlers({
      service,
      pickFiles,
    }) as unknown as IpcHandlers,
  );
}

const IMPORTED = (asset: MapAssetSummary): MapAssetImportOutcome => ({
  status: 'imported',
  fileName: 'faro.png',
  asset,
});

const DUPLICATE = (asset: MapAssetSummary): MapAssetImportOutcome => ({
  status: 'duplicate',
  fileName: 'faro.png',
  asset,
});

const FAILED: MapAssetImportOutcome = {
  status: 'failed',
  fileName: 'roto.png',
  code: 'invalid-png',
};

const INVALID_INPUT = { ok: false, error: { code: 'INVALID_INPUT' } };

describe('handlers IPC de assets cartográficos', () => {
  it('atiende list, import, update y remove con payloads válidos', async () => {
    const summary = makeSummary();
    const list = vi.fn((): readonly MapAssetSummary[] => [summary]);
    const importFiles = vi.fn(
      async (): Promise<readonly MapAssetImportOutcome[]> => [
        IMPORTED(summary),
      ],
    );
    const update = vi.fn((): ReturnType<MapAssetsService['update']> => ({
      status: 'updated',
      asset: summary,
    }));
    const remove = vi.fn((): ReturnType<MapAssetsService['remove']> => ({
      status: 'deleted',
    }));
    const pickFiles = vi.fn(async () => [
      'C:\\tmp\\faro.png',
      'C:\\tmp\\ola.svg',
    ]);
    const route = createRoute(
      createService({ list, importFiles, update, remove }),
      pickFiles,
    );

    await expect(
      route(IPC_CHANNELS.mapAssetsList, { worldId: WORLD_ID }),
    ).resolves.toEqual({ ok: true, data: [summary] });
    expect(list).toHaveBeenCalledWith(WORLD_ID);

    const imported = await route(IPC_CHANNELS.mapAssetsImport, {
      worldId: WORLD_ID,
      category: 'stamp',
    });

    expect(imported).toEqual({
      ok: true,
      data: { status: 'imported', asset: summary },
    });
    expect(importFiles).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      category: 'stamp',
      paths: ['C:\\tmp\\faro.png', 'C:\\tmp\\ola.svg'],
    });
    // Las rutas del sistema se quedan en el proceso principal.
    expect(JSON.stringify(imported)).not.toContain('C:');
    expect(JSON.stringify(imported)).not.toContain('.png');

    const updatePayload = {
      worldId: WORLD_ID,
      id: ASSET_ID,
      name: 'Faro norte',
      category: 'symbol' as const,
      pivot: { x: 0, y: 1 },
    };

    await expect(
      route(IPC_CHANNELS.mapAssetsUpdate, updatePayload),
    ).resolves.toEqual({
      ok: true,
      data: { status: 'updated', asset: summary },
    });
    expect(update).toHaveBeenCalledWith(updatePayload);

    await expect(
      route(IPC_CHANNELS.mapAssetsRemove, { worldId: WORLD_ID, id: ASSET_ID }),
    ).resolves.toEqual({ ok: true, data: { status: 'deleted' } });
    expect(remove).toHaveBeenCalledWith({ worldId: WORLD_ID, id: ASSET_ID });
  });

  it('cancela la importación si el selector no devuelve archivos', async () => {
    const importFiles = vi.fn(
      async (): Promise<readonly MapAssetImportOutcome[]> => [],
    );
    const route = createRoute(createService({ importFiles }));

    await expect(
      route(IPC_CHANNELS.mapAssetsImport, {
        worldId: WORLD_ID,
        category: 'texture',
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'cancelled' } });
    expect(importFiles).not.toHaveBeenCalled();
  });

  it('devuelve el primer asset importado y recurre al duplicado si no hay nuevos', async () => {
    const imported = makeSummary({ id: OTHER_ASSET_ID, category: 'symbol' });
    const duplicate = makeSummary();

    const mixed = createRoute(
      createService({
        importFiles: async () => [
          FAILED,
          DUPLICATE(duplicate),
          IMPORTED(imported),
        ],
      }),
      async () => ['a.png', 'b.png', 'c.png'],
    );

    await expect(
      mixed(IPC_CHANNELS.mapAssetsImport, {
        worldId: WORLD_ID,
        category: 'stamp',
      }),
    ).resolves.toEqual({
      ok: true,
      data: { status: 'imported', asset: imported },
    });

    const onlyDuplicate = createRoute(
      createService({
        importFiles: async () => [FAILED, DUPLICATE(duplicate)],
      }),
      async () => ['a.png', 'b.png'],
    );

    await expect(
      onlyDuplicate(IPC_CHANNELS.mapAssetsImport, {
        worldId: WORLD_ID,
        category: 'stamp',
      }),
    ).resolves.toEqual({
      ok: true,
      data: { status: 'imported', asset: duplicate },
    });
  });

  it('rechaza la selección completa como INVALID_INPUT si ningún archivo se importa', async () => {
    const route = createRoute(
      createService({ importFiles: async () => [FAILED] }),
      async () => ['roto.png'],
    );

    await expect(
      route(IPC_CHANNELS.mapAssetsImport, {
        worldId: WORLD_ID,
        category: 'stamp',
      }),
    ).resolves.toEqual(INVALID_INPUT);
  });

  it('valida la forma, los límites y las propiedades extra de cada payload', async () => {
    const list = vi.fn((): readonly MapAssetSummary[] => []);
    const importFiles = vi.fn(
      async (): Promise<readonly MapAssetImportOutcome[]> => [],
    );
    const update = vi.fn((): ReturnType<MapAssetsService['update']> => ({
      status: 'not-found',
    }));
    const remove = vi.fn((): ReturnType<MapAssetsService['remove']> => ({
      status: 'not-found',
    }));
    const route = createRoute(
      createService({ list, importFiles, update, remove }),
      async () => ['a.png'],
    );

    const invalidPayloads = [
      [IPC_CHANNELS.mapAssetsList, {}],
      [IPC_CHANNELS.mapAssetsList, { worldId: 'no-uuid' }],
      [IPC_CHANNELS.mapAssetsList, { worldId: UUID_V4 }],
      [IPC_CHANNELS.mapAssetsList, { worldId: WORLD_ID, extra: true }],
      [IPC_CHANNELS.mapAssetsImport, { worldId: WORLD_ID }],
      [IPC_CHANNELS.mapAssetsImport, { worldId: WORLD_ID, category: 'icon' }],
      [
        IPC_CHANNELS.mapAssetsImport,
        { worldId: WORLD_ID, category: 'stamp', paths: ['C:\\tmp\\a.png'] },
      ],
      [IPC_CHANNELS.mapAssetsUpdate, { worldId: WORLD_ID }],
      [IPC_CHANNELS.mapAssetsUpdate, { worldId: WORLD_ID, id: 'no-uuid' }],
      [IPC_CHANNELS.mapAssetsUpdate, { worldId: WORLD_ID, id: UUID_V4 }],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        { worldId: WORLD_ID, id: ASSET_ID, category: 'icon' },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        { worldId: WORLD_ID, id: ASSET_ID, name: '' },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        { worldId: WORLD_ID, id: ASSET_ID, name: '   ' },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        {
          worldId: WORLD_ID,
          id: ASSET_ID,
          name: 'x'.repeat(MAP_ASSET_NAME_MAX_LENGTH + 1),
        },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        { worldId: WORLD_ID, id: ASSET_ID, pivot: { x: -0.01, y: 0.5 } },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        { worldId: WORLD_ID, id: ASSET_ID, pivot: { x: 0.5, y: 1.01 } },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        { worldId: WORLD_ID, id: ASSET_ID, pivot: { x: 0.5, y: Number.NaN } },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        {
          worldId: WORLD_ID,
          id: ASSET_ID,
          pivot: { x: 0.5, y: Number.POSITIVE_INFINITY },
        },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        { worldId: WORLD_ID, id: ASSET_ID, pivot: { x: '0.5', y: 0.5 } },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        { worldId: WORLD_ID, id: ASSET_ID, pivot: { x: 0.5 } },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        { worldId: WORLD_ID, id: ASSET_ID, pivot: { x: 0.5, y: 0.5, z: 0 } },
      ],
      [
        IPC_CHANNELS.mapAssetsUpdate,
        { worldId: WORLD_ID, id: ASSET_ID, extra: true },
      ],
      [IPC_CHANNELS.mapAssetsRemove, { worldId: WORLD_ID }],
      [IPC_CHANNELS.mapAssetsRemove, { worldId: WORLD_ID, id: 'no-uuid' }],
      [
        IPC_CHANNELS.mapAssetsRemove,
        { worldId: WORLD_ID, id: ASSET_ID, extra: 1 },
      ],
    ] as const;

    for (const [channel, payload] of invalidPayloads) {
      await expect(route(channel, payload)).resolves.toEqual(INVALID_INPUT);
    }

    for (const payload of [undefined, null, 'texto', 7, []]) {
      await expect(
        route(IPC_CHANNELS.mapAssetsUpdate, payload),
      ).resolves.toEqual(INVALID_INPUT);
    }

    expect(list).not.toHaveBeenCalled();
    expect(importFiles).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('acepta los bordes del pivot y el nombre en el límite del contrato', async () => {
    const update = vi.fn((): ReturnType<MapAssetsService['update']> => ({
      status: 'not-found',
    }));
    const route = createRoute(createService({ update }));

    for (const pivot of [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: 0.25, y: 0.75 },
    ]) {
      await expect(
        route(IPC_CHANNELS.mapAssetsUpdate, {
          worldId: WORLD_ID,
          id: ASSET_ID,
          pivot,
        }),
      ).resolves.toEqual({ ok: true, data: { status: 'not-found' } });
    }

    await expect(
      route(IPC_CHANNELS.mapAssetsUpdate, {
        worldId: WORLD_ID,
        id: ASSET_ID,
        name: 'x'.repeat(MAP_ASSET_NAME_MAX_LENGTH),
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'not-found' } });

    expect(update).toHaveBeenCalledTimes(5);
  });

  it('traduce MapAssetInputError a INVALID_INPUT sin filtrar el código', async () => {
    const updateRoute = createRoute(
      createService({
        update: () => {
          throw new MapAssetInputError('MAP_ASSET_PIVOT_INVALID');
        },
      }),
    );

    const updateResult = await updateRoute(IPC_CHANNELS.mapAssetsUpdate, {
      worldId: WORLD_ID,
      id: ASSET_ID,
      pivot: { x: 0.5, y: 0.5 },
    });

    expect(updateResult).toEqual(INVALID_INPUT);
    expect(JSON.stringify(updateResult)).not.toContain(
      'MAP_ASSET_PIVOT_INVALID',
    );

    const importRoute = createRoute(
      createService({
        importFiles: async () => {
          throw new MapAssetInputError('MAP_ASSET_WORLD_NOT_FOUND');
        },
      }),
      async () => ['a.png'],
    );

    const importResult = await importRoute(IPC_CHANNELS.mapAssetsImport, {
      worldId: WORLD_ID,
      category: 'stamp',
    });

    expect(importResult).toEqual(INVALID_INPUT);
    expect(JSON.stringify(importResult)).not.toContain(
      'MAP_ASSET_WORLD_NOT_FOUND',
    );
  });

  it('oculta los fallos internos como INTERNAL_ERROR', async () => {
    const updateRoute = createRoute(
      createService({
        update: () => {
          throw new Error('C:\\rutas\\internas');
        },
      }),
    );

    const updateResult = await updateRoute(IPC_CHANNELS.mapAssetsUpdate, {
      worldId: WORLD_ID,
      id: ASSET_ID,
    });

    expect(updateResult).toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
    expect(JSON.stringify(updateResult)).not.toContain('rutas');

    const importRoute = createRoute(
      createService({
        importFiles: async () => {
          throw new Error('boom');
        },
      }),
      async () => ['a.png'],
    );

    await expect(
      importRoute(IPC_CHANNELS.mapAssetsImport, {
        worldId: WORLD_ID,
        category: 'stamp',
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });
  });
});
