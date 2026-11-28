import { describe, expect, it, vi } from 'vitest';

import { MapInputError } from '@/main/maps/errors';
import type { MapsService } from '@/main/maps/service';
import { createMapsIpcHandlers } from '@/main/ipc/handlers/maps';
import { createIpcRouter, type IpcHandlers } from '@/main/ipc/registry';
import { IPC_CHANNELS } from '@/shared/contracts/channels';
import {
  createEmptyMapDocument,
  serializeMapDocument,
} from '@/shared/maps/document';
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

function createRoute(service: MapsService) {
  return createIpcRouter(
    createMapsIpcHandlers(service) as unknown as IpcHandlers,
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

  it('valida la forma, los límites y las propiedades extra', async () => {
    const route = createRoute(createService());

    for (const [channel, payload] of [
      [IPC_CHANNELS.mapsList, { worldId: 'no-uuid' }],
      [IPC_CHANNELS.mapsList, { worldId: WORLD_ID, extra: true }],
      [
        IPC_CHANNELS.mapsGet,
        { worldId: WORLD_ID, id: MAP_ID, extra: true },
      ],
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

  it('serializa un documento válido para el contrato de guardado', () => {
    const text = serializeMapDocument(createEmptyMapDocument());

    expect(text).toContain('world-craft-map');
  });
});
