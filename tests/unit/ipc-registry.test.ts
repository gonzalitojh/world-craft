import type { IpcMain } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { createUnavailableAssetsService } from '@/main/assets/service';
import { createUnavailableDataService } from '@/main/data/unavailable';
import { createUnavailableTrashService } from '@/main/trash/service';
import { createUnavailableVersionsService } from '@/main/versions/service';
import { createUnavailableEntitiesService } from '@/main/entities/service';
import { createUnavailableEntityTypesService } from '@/main/entity-types/service';
import { createIpcHandlers } from '@/main/ipc/handlers';
import { createUnavailableTransferCoordinator } from '@/main/transfer/unavailable-coordinator';
import {
  createIpcRouter,
  defineIpcHandler,
  registerIpcHandlers,
} from '@/main/ipc/registry';
import { createUnavailablePreferencesService } from '@/main/preferences/service';
import { createUnavailableRelationsService } from '@/main/relations/service';
import { createUnavailableSearchService } from '@/main/search/service';
import { createUnavailableUpdatesService } from '@/main/updates/service';
import { createUnavailableWorldsService } from '@/main/worlds/service';
import {
  IPC_CHANNELS,
  IPC_CHANNEL_LIST,
  type IpcChannel,
} from '@/shared/contracts/channels';

/**
 * Canales de estado, notas y léxico ya declarados en la allowlist cuyos
 * handlers IPC llegan en #390. Al implementarlos se retira esta exclusión y
 * la comparación vuelve a hacerse contra IPC_CHANNEL_LIST completo.
 */
const PENDING_WRITING_LORE_HANDLER_CHANNELS: readonly IpcChannel[] = [
  IPC_CHANNELS.writingChaptersSetStatus,
  IPC_CHANNELS.writingChaptersSetSeparators,
  IPC_CHANNELS.writingMarginNotesList,
  IPC_CHANNELS.writingMarginNotesCreate,
  IPC_CHANNELS.writingMarginNotesUpdate,
  IPC_CHANNELS.writingMarginNotesRemove,
  IPC_CHANNELS.writingLexiconList,
  IPC_CHANNELS.writingLexiconCreate,
  IPC_CHANNELS.writingLexiconUpdate,
  IPC_CHANNELS.writingLexiconRemove,
];

const createHandlers = () =>
  createIpcHandlers({
    openExternal: async () => {},
    updates: createUnavailableUpdatesService({
      reason: 'not-packaged',
      currentVersion: '0.1.0',
    }),
    preferences: createUnavailablePreferencesService(),
    worlds: createUnavailableWorldsService(),
    entityTypes: createUnavailableEntityTypesService(),
    entities: createUnavailableEntitiesService(),
    relations: createUnavailableRelationsService(),
    search: createUnavailableSearchService(),
    assets: createUnavailableAssetsService(),
    trash: createUnavailableTrashService(),
    versions: createUnavailableVersionsService(),
    transfer: createUnavailableTransferCoordinator(),
    data: createUnavailableDataService(),
    pickImages: async () => [],
  });

type RegisteredListener = (
  event: { readonly senderFrame: { readonly url: string } | null },
  payload: unknown,
) => Promise<unknown>;

function createFakeIpcMain(): {
  ipcMain: IpcMain;
  listeners: Map<string, RegisteredListener>;
} {
  const listeners = new Map<string, RegisteredListener>();

  const ipcMain = {
    handle: (channel: string, listener: RegisteredListener) => {
      listeners.set(channel, listener);
    },
  } as unknown as IpcMain;

  return { ipcMain, listeners };
}

const trustedEvent = {
  senderFrame: { url: 'file:///C:/app/out/renderer/index.html' },
};

describe('createIpcRouter', () => {
  const route = createIpcRouter(createHandlers());

  it('ejecuta el handler con una entrada válida y la envuelve en un resultado', async () => {
    const result = await route(IPC_CHANNELS.shellOpenExternal, {
      url: 'https://example.com',
    });

    expect(result).toEqual({ ok: true, data: { opened: true } });
  });

  it('rechaza una entrada inválida sin devolver el valor recibido', async () => {
    const result = await route(IPC_CHANNELS.shellOpenExternal, {
      url: 424242,
      secreto: 'no debe aparecer',
    });

    expect(result).toEqual({ ok: false, error: { code: 'INVALID_INPUT' } });
    expect(JSON.stringify(result)).not.toContain('424242');
    expect(JSON.stringify(result)).not.toContain('secreto');
  });

  it('rechaza también payloads que no son objetos', async () => {
    for (const payload of [undefined, null, 'https://example.com', 7, []]) {
      const result = await route(IPC_CHANNELS.shellOpenExternal, payload);

      expect(result).toEqual({
        ok: false,
        error: { code: 'INVALID_INPUT' },
      });
      expect(JSON.stringify(result)).not.toContain('https://example.com');
    }
  });

  it('responde UNKNOWN_CHANNEL a un canal fuera de la allowlist', async () => {
    for (const channel of [
      'shell:unknown',
      'shell:openExternal ',
      '',
      undefined,
      null,
      42,
      { channel: 'shell:openExternal' },
    ]) {
      expect(await route(channel, { url: 'https://example.com' })).toEqual({
        ok: false,
        error: { code: 'UNKNOWN_CHANNEL' },
      });
    }
  });

  it('convierte una excepción del handler en INTERNAL_ERROR sin filtrar detalles', async () => {
    const router = createIpcRouter({
      ...createHandlers(),
      [IPC_CHANNELS.shellOpenExternal]: defineIpcHandler({
        schema: z.strictObject({ url: z.string() }),
        handle: () => {
          throw new Error(
            'fallo en C:\\datos\\usuario\\datos.db con clave abc1234',
          );
        },
      }),
    });

    const result = await router(IPC_CHANNELS.shellOpenExternal, {
      url: 'https://example.com',
    });

    expect(result).toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
    expect(JSON.stringify(result)).not.toContain('datos.db');
    expect(JSON.stringify(result)).not.toContain('abc1234');
  });

  it('convierte un rechazo asíncrono en INTERNAL_ERROR', async () => {
    const router = createIpcRouter({
      ...createHandlers(),
      [IPC_CHANNELS.shellOpenExternal]: defineIpcHandler({
        schema: z.strictObject({ url: z.string() }),
        handle: () => Promise.reject(new Error('boom')),
      }),
    });

    expect(
      await router(IPC_CHANNELS.shellOpenExternal, { url: 'https://a.test' }),
    ).toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });
  });

  it('responde INVALID_INPUT cuando una regla de dominio rechaza la entrada', async () => {
    const result = await route(IPC_CHANNELS.shellOpenExternal, {
      url: 'http://example.com',
    });

    expect(result).toEqual({ ok: false, error: { code: 'INVALID_INPUT' } });
  });
});

describe('createIpcHandlers', () => {
  it('registra exactamente los canales con handler', () => {
    const handlers = createHandlers();

    const expectedChannels = IPC_CHANNEL_LIST.filter(
      (channel) => !PENDING_WRITING_LORE_HANDLER_CHANNELS.includes(channel),
    );

    expect(Object.keys(handlers).sort()).toEqual([...expectedChannels].sort());
  });

  it('enruta los canales de libros y valida sus payloads', async () => {
    const route = createIpcRouter(createHandlers());
    const worldId = '018f1000-0000-7000-8000-000000000001';
    const bookId = '018f1000-0000-7000-8000-000000000002';

    // El servicio de escritura no está disponible en este mapa: un payload
    // válido llega al handler y se responde INTERNAL_ERROR sin detalles.
    await expect(
      route(IPC_CHANNELS.writingBooksList, { worldId }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });

    for (const [channel, payload] of [
      [IPC_CHANNELS.writingBooksList, { worldId: 'no-uuid' }],
      [IPC_CHANNELS.writingBooksCreate, { worldId, extra: true }],
      [IPC_CHANNELS.writingBooksRename, { worldId, bookId, title: '   ' }],
      [IPC_CHANNELS.writingBooksReorder, { worldId, bookId, direction: 'top' }],
      [IPC_CHANNELS.writingBooksRemove, { worldId }],
    ] as const) {
      await expect(route(channel, payload)).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INPUT' },
      });
    }
  });

  it('valida el parche de preferencias y no persiste en modo seguro', async () => {
    const route = createIpcRouter(createHandlers());

    await expect(route(IPC_CHANNELS.preferencesGet, {})).resolves.toEqual({
      ok: true,
      data: {
        theme: 'light',
        density: 'comfortable',
        fontScale: 'normal',
        railCollapsed: false,
        entityView: {
          propertiesOpen: true,
          propertiesWidth: 320,
          sections: {
            description: true,
            attributes: false,
            relations: false,
            resources: false,
          },
        },
        lastView: 'home',
        recentLocation: null,
        worldTabs: null,
      },
    });

    for (const payload of [
      {},
      { theme: 'sepia' },
      { entityView: { propertiesWidth: 361 } },
      { lastView: 'samples' },
      { theme: 'dark', extra: true },
    ]) {
      await expect(
        route(IPC_CHANNELS.preferencesUpdate, payload),
      ).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INPUT' },
      });
    }

    // Un parche válido no puede escribir en modo seguro: el servicio
    // unavailable lanza y el router devuelve INTERNAL_ERROR sin detalles.
    await expect(
      route(IPC_CHANNELS.preferencesUpdate, { theme: 'dark' }),
    ).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });

    await expect(
      route(IPC_CHANNELS.preferencesGet, { extra: true }),
    ).resolves.toEqual({ ok: false, error: { code: 'INVALID_INPUT' } });
  });

  it('atiende transferencia y devuelve dominio en modo seguro', async () => {
    const route = createIpcRouter(createHandlers());
    const worldId = '018f1000-0000-7000-8000-000000000001';

    await expect(
      route(IPC_CHANNELS.transferExportWorld, { worldId }),
    ).resolves.toEqual({
      ok: true,
      data: { status: 'failed', code: 'TRANSFER_UNAVAILABLE' },
    });
    await expect(route(IPC_CHANNELS.transferImportWorld, {})).resolves.toEqual({
      ok: true,
      data: { status: 'failed', code: 'TRANSFER_UNAVAILABLE' },
    });
    await expect(route(IPC_CHANNELS.transferCancel, {})).resolves.toEqual({
      ok: true,
      data: { cancelled: false },
    });
    await expect(
      route(IPC_CHANNELS.transferExportWorld, { worldId: 'no-uuid' }),
    ).resolves.toEqual({ ok: false, error: { code: 'INVALID_INPUT' } });
  });

  it('atiende los canales de datos y valida tokens y payloads', async () => {
    const route = createIpcRouter(createHandlers());

    await expect(route(IPC_CHANNELS.dataGetSummary, {})).resolves.toEqual({
      ok: true,
      data: { status: 'failed', code: 'DATA_UNAVAILABLE' },
    });
    await expect(
      route(IPC_CHANNELS.dataOpenFolder, { folder: 'logs' }),
    ).resolves.toEqual({
      ok: true,
      data: { status: 'failed', code: 'DATA_UNAVAILABLE' },
    });
    await expect(route(IPC_CHANNELS.dataExportAll, {})).resolves.toEqual({
      ok: true,
      data: { status: 'failed', code: 'DATA_UNAVAILABLE' },
    });
    await expect(
      route(IPC_CHANNELS.dataDeleteAll, {
        confirmation: 'delete-all-data',
        keepBackups: false,
      }),
    ).resolves.toMatchObject({
      ok: true,
      data: { status: 'failed', code: 'DATA_UNAVAILABLE' },
    });
    await expect(
      route(IPC_CHANNELS.dataPurgeOrphans, {
        confirmation: 'purge-orphans',
      }),
    ).resolves.toEqual({
      ok: true,
      data: { status: 'failed', code: 'DATA_UNAVAILABLE' },
    });

    for (const [channel, payload] of [
      [IPC_CHANNELS.dataGetSummary, { extra: true }],
      [IPC_CHANNELS.dataOpenFolder, { folder: 'otra' }],
      [
        IPC_CHANNELS.dataDeleteAll,
        {
          confirmation: 'otro',
          keepBackups: true,
        },
      ],
      [IPC_CHANNELS.dataPurgeOrphans, { confirmation: 'otro' }],
      [
        IPC_CHANNELS.dataDeleteAll,
        {
          confirmation: 'delete-all-data',
          keepBackups: true,
          extra: true,
        },
      ],
    ] as const) {
      await expect(route(channel, payload)).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INPUT' },
      });
    }
  });

  it('atiende las órdenes de actualizaciones con un objeto vacío estricto', async () => {
    const route = createIpcRouter(createHandlers());

    for (const channel of [
      IPC_CHANNELS.updatesGetState,
      IPC_CHANNELS.updatesCheck,
      IPC_CHANNELS.updatesCancel,
      IPC_CHANNELS.updatesDownload,
      IPC_CHANNELS.updatesInstall,
    ]) {
      const result = await route(channel, {});

      expect(result).toMatchObject({
        ok: true,
        data: { phase: 'unavailable', unavailableReason: 'not-packaged' },
      });
    }

    await expect(
      route(IPC_CHANNELS.updatesCheck, { version: '9.9.9' }),
    ).resolves.toEqual({
      ok: false,
      error: { code: 'INVALID_INPUT' },
    });
  });
});

describe('registerIpcHandlers', () => {
  it('registra en ipcMain solo los canales de la allowlist', () => {
    const { ipcMain, listeners } = createFakeIpcMain();

    registerIpcHandlers(ipcMain, createHandlers());

    // `registerIpcHandlers` recorre la allowlist completa: también registra
    // los canales pendientes de handler (#390), que responden UNKNOWN_CHANNEL
    // hasta entonces.
    expect([...listeners.keys()].sort()).toEqual([...IPC_CHANNEL_LIST].sort());
  });

  it('delega en el router y devuelve el resultado tipado', async () => {
    const { ipcMain, listeners } = createFakeIpcMain();
    const openExternal = vi.fn(async () => {});

    registerIpcHandlers(
      ipcMain,
      createIpcHandlers({
        openExternal,
        updates: createUnavailableUpdatesService({
          reason: 'not-packaged',
          currentVersion: '0.1.0',
        }),
        preferences: createUnavailablePreferencesService(),
        worlds: createUnavailableWorldsService(),
        entityTypes: createUnavailableEntityTypesService(),
        entities: createUnavailableEntitiesService(),
        relations: createUnavailableRelationsService(),
        search: createUnavailableSearchService(),
        assets: createUnavailableAssetsService(),
        trash: createUnavailableTrashService(),
        versions: createUnavailableVersionsService(),
        transfer: createUnavailableTransferCoordinator(),
        data: createUnavailableDataService(),
        pickImages: async () => [],
      }),
    );

    const listener = listeners.get(IPC_CHANNELS.shellOpenExternal);
    expect(listener).toBeDefined();

    await expect(
      listener?.(trustedEvent, { url: 'https://example.com/docs' }),
    ).resolves.toEqual({ ok: true, data: { opened: true } });
    expect(openExternal).toHaveBeenCalledWith('https://example.com/docs');
  });

  it('rechaza un remitente que no es la ventana de la aplicación', async () => {
    const { ipcMain, listeners } = createFakeIpcMain();

    registerIpcHandlers(ipcMain, createHandlers());

    const listener = listeners.get(IPC_CHANNELS.shellOpenExternal);

    for (const event of [
      { senderFrame: { url: 'https://evil.example.com/' } },
      { senderFrame: { url: '' } },
      { senderFrame: null },
    ]) {
      await expect(
        listener?.(event, { url: 'https://example.com' }),
      ).resolves.toEqual({
        ok: false,
        error: { code: 'UNTRUSTED_SENDER' },
      });
    }
  });

  it('acepta el renderer empaquetado y el servidor de desarrollo en loopback', async () => {
    const { ipcMain, listeners } = createFakeIpcMain();

    registerIpcHandlers(ipcMain, createHandlers());

    const listener = listeners.get(IPC_CHANNELS.shellOpenExternal);

    for (const event of [
      trustedEvent,
      { senderFrame: { url: 'http://localhost:5173/' } },
    ]) {
      await expect(
        listener?.(event, { url: 'https://example.com' }),
      ).resolves.toEqual({ ok: true, data: { opened: true } });
    }
  });
});
