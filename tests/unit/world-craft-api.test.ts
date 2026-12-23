import { describe, expect, it, vi } from 'vitest';

import {
  createWorldCraftApi,
  WORLD_CRAFT_API_KEY,
  type WorldCraftApi,
} from '@/shared/contracts/world-craft-api';
import { APP_VERSION } from '@/shared/app-info';
import { IPC_CHANNELS, isIpcChannel } from '@/shared/contracts/channels';
import {
  createIdleUpdateSnapshot,
  UPDATE_STATE_CHANGED_CHANNEL,
} from '@/shared/contracts/updates';
import type { EntityTypeSummary } from '@/shared/contracts/entity-types';
import type { EntityDetail } from '@/shared/contracts/entities';
import type { MapAssetSummary } from '@/shared/contracts/map-assets';
import type { UiPreferences } from '@/shared/contracts/preferences';
import type { WritingBookSummary } from '@/shared/contracts/writing';
import type {
  WorldActivityEntry,
  WorldDetail,
} from '@/shared/contracts/worlds';
import { plainTextToRichTextDocument } from '@/shared/entities/description';
import { createEmptyMapDocumentV4 } from '@/shared/maps/document-v4';
import { createDefaultMapStyle } from '@/shared/maps/style';

const snapshot = createIdleUpdateSnapshot(APP_VERSION);

const world: WorldDetail = {
  id: '01900000-0000-7000-8000-000000000001',
  name: 'Las Mareas Grises',
  slug: 'las-mareas-grises',
  summary: 'Una historia de mareas.',
  description: plainTextToRichTextDocument('Descripción.'),
  genres: ['Fantasía'],
  language: 'es',
  status: 'active',
  coverAssetId: null,
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_001_000,
  archivedAt: null,
};

const entityType: EntityTypeSummary = {
  id: '01900000-0000-7000-8000-000000000010',
  worldId: world.id,
  key: 'orden-del-alba',
  name: 'Orden del Alba',
  icon: 'crown',
  color: 'ochre',
  isSystem: false,
  fields: [
    {
      key: 'leader',
      label: 'Líder',
      type: 'text',
      required: true,
      maxLength: 80,
    },
  ],
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_001_000,
};

const activity: WorldActivityEntry = {
  id: '01900000-0000-7000-8000-000000000099',
  worldId: world.id,
  worldName: world.name,
  action: 'world.created',
  entityType: 'world',
  entityId: world.id,
  createdAt: 1_760_000_001_000,
};

const duplicatedEntity: EntityDetail = {
  id: '01900000-0000-7000-8000-000000000042',
  worldId: world.id,
  typeId: entityType.id,
  typeKey: entityType.key,
  typeName: entityType.name,
  typeIcon: entityType.icon,
  typeColor: entityType.color,
  name: 'Copia de Mara',
  slug: 'copia-de-mara',
  aliases: [],
  summary: null,
  imageAssetId: null,
  isFavorite: false,
  status: 'active',
  tags: [],
  createdAt: 1_760_000_001_000,
  updatedAt: 1_760_000_001_000,
  description: null,
  attributes: {},
  gallery: [],
};

const writingBook: WritingBookSummary = {
  id: '01900000-0000-7000-8000-000000000021',
  worldId: world.id,
  title: 'Trilogía del umbral',
  description: 'La guerra del norte contada desde dentro.',
  orderIndex: 0,
  chapterCount: 12,
  wordCount: 48_000,
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_100_000,
};

function createPreferences(theme: 'light' | 'dark'): UiPreferences {
  return {
    theme,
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
  };
}

describe('world-craft-api', () => {
  it('expone la identidad, el puente de shell, actualizaciones, mundos y tipos', () => {
    const api = createWorldCraftApi({ invoke: async () => ({ ok: true }) });

    expect(WORLD_CRAFT_API_KEY).toBe('worldCraft');
    expect(Object.keys(api)).toEqual([
      'appInfo',
      'shell',
      'updates',
      'preferences',
      'worlds',
      'entityTypes',
      'entities',
      'tags',
      'relationTypes',
      'relations',
      'maps',
      'search',
      'assets',
      'mapAssets',
      'trash',
      'versions',
      'writing',
      'transfer',
      'data',
    ]);
    expect(Object.keys(api.shell)).toEqual(['openExternal']);
    expect(Object.keys(api.updates)).toEqual([
      'getState',
      'check',
      'cancel',
      'download',
      'install',
      'onStateChanged',
    ]);
    expect(Object.keys(api.trash)).toEqual([
      'list',
      'restore',
      'purge',
      'empty',
    ]);
    expect(Object.keys(api.versions)).toEqual(['list', 'create', 'restore']);
    expect(Object.keys(api.data)).toEqual([
      'getSummary',
      'getUsage',
      'openFolder',
      'exportAll',
      'deleteAll',
      'planOrphans',
      'purgeOrphans',
    ]);
    expect(Object.keys(api.worlds)).toEqual([
      'list',
      'get',
      'create',
      'update',
      'duplicate',
      'setArchived',
      'setCover',
      'remove',
      'listActivity',
    ]);
    expect(api.appInfo).toEqual({ name: 'World Craft', version: APP_VERSION });
  });

  it('congela la API, su información, el puente de shell y las actualizaciones', () => {
    const api = createWorldCraftApi({ invoke: async () => ({ ok: true }) });

    expect(Object.isFrozen(api)).toBe(true);
    expect(Object.isFrozen(api.appInfo)).toBe(true);
    expect(Object.isFrozen(api.shell)).toBe(true);
    expect(Object.isFrozen(api.updates)).toBe(true);
    expect(Object.isFrozen(api.preferences)).toBe(true);
    expect(Object.isFrozen(api.worlds)).toBe(true);
    expect(Object.isFrozen(api.entityTypes)).toBe(true);
    expect(Object.isFrozen(api.entities)).toBe(true);
    expect(Object.isFrozen(api.tags)).toBe(true);
    expect(Object.isFrozen(api.relationTypes)).toBe(true);
    expect(Object.isFrozen(api.relations)).toBe(true);
    expect(Object.isFrozen(api.maps)).toBe(true);
    expect(Object.isFrozen(api.search)).toBe(true);
    expect(Object.isFrozen(api.assets)).toBe(true);
    expect(Object.isFrozen(api.mapAssets)).toBe(true);
    expect(Object.isFrozen(api.writing)).toBe(true);
    expect(Object.isFrozen(api.transfer)).toBe(true);
    expect(Object.isFrozen(api.data)).toBe(true);

    expect(() => {
      (api.appInfo as { version: string }).version = '9.9.9';
    }).toThrow(TypeError);
  });

  it('valida la respuesta de búsqueda y degrada una forma inesperada', async () => {
    const response = {
      items: [
        {
          id: 'entity:01900000-0000-7000-8000-000000000099',
          kind: 'entity',
          sourceId: '01900000-0000-7000-8000-000000000099',
          contextId: null,
          worldId: world.id,
          worldName: world.name,
          title: 'Gandalf',
          titleHighlight: '\u0001Gandalf\u0002',
          snippet: 'Mago',
          status: 'active',
          isFavorite: false,
          updatedAt: 1_760_000_000_000,
        },
      ],
      total: 1,
      tookMs: 4,
      fuzzyTerms: ['gandalf'],
    };
    const invoke = vi.fn(async (channel: string) => {
      if (channel === IPC_CHANNELS.searchSuggestions) {
        return { ok: true, data: { recent: [], favorites: [] } };
      }

      if (channel === IPC_CHANNELS.searchRebuild) {
        return { ok: true, data: { documents: 1, tookMs: 2 } };
      }

      return { ok: true, data: response };
    });
    const api = createWorldCraftApi({ invoke });

    await expect(
      api.search.query({ query: 'gand', filters: { worldId: world.id } }),
    ).resolves.toEqual({ ok: true, data: response });
    await expect(api.search.suggestions()).resolves.toEqual({
      ok: true,
      data: { recent: [], favorites: [] },
    });
    await expect(api.search.rebuild()).resolves.toEqual({
      ok: true,
      data: { documents: 1, tookMs: 2 },
    });
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.searchSuggestions, {});
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.searchRebuild, {});

    const broken = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: {
          ...response,
          items: [{ ...response.items[0], kind: 'manuscript' }],
        },
      }),
    });

    await expect(broken.search.query({ query: 'gand' })).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
  });

  it('valida la página de mapas y degrada una forma inesperada', async () => {
    const page = {
      items: [
        {
          id: '01900000-0000-7000-8000-000000000010',
          worldId: world.id,
          name: 'Costa norte',
          description: null,
          layerCount: 3,
          featureCount: 2,
          thumbnailAssetId: null,
          revision: 1,
          createdAt: 1_760_000_000_000,
          updatedAt: 1_760_000_000_001,
        },
      ],
      nextCursor: null,
      available: true,
    };
    const api = createWorldCraftApi({
      invoke: async (channel) => {
        if (channel === IPC_CHANNELS.mapsList) {
          return { ok: true, data: page };
        }

        return {
          ok: true,
          data: { ...page, items: [{ ...page.items[0], revision: 0 }] },
        };
      },
    });

    await expect(api.maps.list({ worldId: world.id })).resolves.toEqual({
      ok: true,
      data: page,
    });
    await expect(
      api.maps.get({ worldId: world.id, id: page.items[0]?.id ?? '' }),
    ).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
  });

  it('acepta un detalle de mapa v4 y rechaza una versión futura', async () => {
    const detail = {
      id: '01900000-0000-7000-8000-000000000010',
      worldId: world.id,
      name: 'Costa v4',
      description: null,
      layerCount: 6,
      featureCount: 0,
      thumbnailAssetId: null,
      revision: 1,
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_000_001,
      document: createEmptyMapDocumentV4(),
      documentError: null,
      style: createDefaultMapStyle(),
      bounds: null,
    };
    const api = createWorldCraftApi({
      invoke: async () => ({ ok: true, data: detail }),
    });

    await expect(
      api.maps.get({ worldId: world.id, id: detail.id }),
    ).resolves.toEqual({ ok: true, data: detail });

    const future = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: {
          ...detail,
          document: { ...createEmptyMapDocumentV4(), version: 5 },
        },
      }),
    });

    await expect(
      future.maps.get({ worldId: world.id, id: detail.id }),
    ).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
  });

  it('envía la conversión de mapas y valida la guarda de conversión', async () => {
    const detail = {
      id: '01900000-0000-7000-8000-000000000010',
      worldId: world.id,
      name: 'Costa ilustrada',
      description: null,
      layerCount: 6,
      featureCount: 0,
      thumbnailAssetId: null,
      revision: 1,
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_000_001,
      document: createEmptyMapDocumentV4(),
      documentError: null,
      style: createDefaultMapStyle(),
      bounds: null,
    };
    const converted = { status: 'created' as const, map: detail };
    const input = { worldId: world.id, id: detail.id, name: 'Costa ilustrada' };
    const invoke = vi.fn(async (channel: string) => {
      if (channel === IPC_CHANNELS.mapsConvert) {
        return { ok: true, data: converted };
      }

      return { ok: true, data: { status: 'converted' } };
    });
    const api = createWorldCraftApi({ invoke });

    await expect(api.maps.convert(input)).resolves.toEqual({
      ok: true,
      data: converted,
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.mapsConvert, input);

    // `document-invalid` es un estado tipado, no un fallo del transporte.
    const invalidSource = createWorldCraftApi({
      invoke: async () => ({ ok: true, data: { status: 'document-invalid' } }),
    });

    await expect(invalidSource.maps.convert(input)).resolves.toEqual({
      ok: true,
      data: { status: 'document-invalid' },
    });

    for (const data of [
      { status: 'created', map: { ...detail, revision: 0 } },
      { status: 'converted' },
    ]) {
      const broken = createWorldCraftApi({
        invoke: async () => ({ ok: true, data }),
      });

      await expect(broken.maps.convert(input)).resolves.toEqual({
        ok: false,
        error: { code: 'INTERNAL_ERROR' },
      });
    }
  });

  it('envía exportación e importación de mapas y valida la forma', async () => {
    const importedFeature = {
      id: 'f1',
      layerId: 'places',
      geometry: { type: 'Point' as const, coordinates: [0, 0] as const },
      properties: {},
    };
    const invoke = vi.fn(async (channel: string) => {
      if (channel === IPC_CHANNELS.mapsImportGeoJson) {
        return {
          ok: true,
          data: {
            status: 'imported',
            fileName: 'costa.geojson',
            layerId: 'places',
            flattened: 0,
            features: [importedFeature],
          },
        };
      }

      return {
        ok: true,
        data: { status: 'saved', fileName: 'costa-norte.geojson' },
      };
    });
    const api = createWorldCraftApi({ invoke });
    const content = new Uint8Array([1, 2, 3]);

    await expect(
      api.maps.export({
        format: 'geojson',
        suggestedName: 'Costa norte',
        content,
      }),
    ).resolves.toEqual({
      ok: true,
      data: { status: 'saved', fileName: 'costa-norte.geojson' },
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.mapsExport, {
      format: 'geojson',
      suggestedName: 'Costa norte',
      content,
    });

    await expect(
      api.maps.importGeoJson({ layerId: 'places' }),
    ).resolves.toEqual({
      ok: true,
      data: {
        status: 'imported',
        fileName: 'costa.geojson',
        layerId: 'places',
        flattened: 0,
        features: [importedFeature],
      },
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.mapsImportGeoJson, {
      layerId: 'places',
    });

    const broken = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: { status: 'saved', fileName: 'C:\\mapas\\costa.geojson' },
      }),
    });

    await expect(
      broken.maps.export({
        format: 'geojson',
        suggestedName: 'Costa',
        content,
      }),
    ).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
  });

  it('envía el fondo del mapa por sus canales y valida la forma', async () => {
    const mapId = '01900000-0000-7000-8000-000000000010';
    const assetId = '01900000-0000-7000-8000-000000000020';
    const asset = {
      id: assetId,
      worldId: world.id,
      width: 1024,
      height: 768,
      alt: null,
      createdAt: 1_760_000_000_000,
    };
    const content = new Uint8Array([1, 2, 3]);
    const invoke = vi.fn(async (channel: string) => {
      if (channel === IPC_CHANNELS.mapsImportBackground) {
        return { ok: true, data: { status: 'imported', asset } };
      }

      return {
        ok: true,
        data: { status: 'ok', content, mime: 'image/webp' },
      };
    });
    const api = createWorldCraftApi({ invoke });

    await expect(
      api.maps.importBackground({ worldId: world.id, mapId }),
    ).resolves.toEqual({ ok: true, data: { status: 'imported', asset } });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.mapsImportBackground, {
      worldId: world.id,
      mapId,
    });

    await expect(
      api.maps.readBackground({ worldId: world.id, mapId, assetId }),
    ).resolves.toEqual({
      ok: true,
      data: { status: 'ok', content, mime: 'image/webp' },
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.mapsReadBackground, {
      worldId: world.id,
      mapId,
      assetId,
    });

    const broken = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: { status: 'ok', content: [1, 2, 3], mime: 'image/webp' },
      }),
    });

    await expect(
      broken.maps.readBackground({ worldId: world.id, mapId, assetId }),
    ).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
  });

  it('envía los canales de assets cartográficos y valida la forma', async () => {
    const mapAsset: MapAssetSummary = {
      id: '01900000-0000-7000-8000-000000000050',
      worldId: world.id,
      name: 'Faro costero',
      category: 'stamp',
      pivot: { x: 0.5, y: 0.5 },
      thumbnailAssetId: '01900000-0000-7000-8000-000000000051',
      image: { width: 512, height: 256, mimeType: 'image/png', byteSize: 2048 },
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_001_000,
    };
    const invoke = vi.fn(async (channel: string) => {
      if (channel === IPC_CHANNELS.mapAssetsList) {
        return { ok: true, data: [] };
      }

      if (channel === IPC_CHANNELS.mapAssetsImport) {
        return { ok: true, data: { status: 'imported', asset: mapAsset } };
      }

      if (channel === IPC_CHANNELS.mapAssetsUpdate) {
        return { ok: true, data: { status: 'updated', asset: mapAsset } };
      }

      return { ok: true, data: { status: 'deleted' } };
    });
    const api = createWorldCraftApi({ invoke });

    expect(Object.keys(api.mapAssets)).toEqual([
      'list',
      'import',
      'update',
      'delete',
    ]);

    for (const channel of [
      IPC_CHANNELS.mapAssetsList,
      IPC_CHANNELS.mapAssetsImport,
      IPC_CHANNELS.mapAssetsUpdate,
      IPC_CHANNELS.mapAssetsRemove,
    ]) {
      expect(isIpcChannel(channel)).toBe(true);
    }

    expect(isIpcChannel('mapAssets:desconocido')).toBe(false);

    await expect(api.mapAssets.list(world.id)).resolves.toEqual({
      ok: true,
      data: [],
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.mapAssetsList, {
      worldId: world.id,
    });

    const importInput = { worldId: world.id, category: 'stamp' as const };

    await expect(api.mapAssets.import(importInput)).resolves.toEqual({
      ok: true,
      data: { status: 'imported', asset: mapAsset },
    });
    expect(invoke).toHaveBeenLastCalledWith(
      IPC_CHANNELS.mapAssetsImport,
      importInput,
    );

    const updateInput = {
      worldId: world.id,
      id: mapAsset.id,
      name: 'Faro norte',
      pivot: { x: 0, y: 1 },
    };

    await expect(api.mapAssets.update(updateInput)).resolves.toEqual({
      ok: true,
      data: { status: 'updated', asset: mapAsset },
    });
    expect(invoke).toHaveBeenLastCalledWith(
      IPC_CHANNELS.mapAssetsUpdate,
      updateInput,
    );

    const deleteInput = { worldId: world.id, id: mapAsset.id };

    await expect(api.mapAssets.delete(deleteInput)).resolves.toEqual({
      ok: true,
      data: { status: 'deleted' },
    });
    expect(invoke).toHaveBeenLastCalledWith(
      IPC_CHANNELS.mapAssetsRemove,
      deleteInput,
    );
  });

  it('degrada a INTERNAL_ERROR las respuestas de assets cartográficos incoherentes', async () => {
    const assetId = '01900000-0000-7000-8000-000000000050';
    interface MapAssetGuardCase {
      readonly data: unknown;
      readonly call: (api: WorldCraftApi) => Promise<unknown>;
    }
    const cases: readonly MapAssetGuardCase[] = [
      {
        data: [{ category: 'other' }],
        call: (api) => api.mapAssets.list(world.id),
      },
      {
        data: { status: 'inventado' },
        call: (api) =>
          api.mapAssets.import({ worldId: world.id, category: 'stamp' }),
      },
      {
        data: { status: 'updated' },
        call: (api) => api.mapAssets.update({ worldId: world.id, id: assetId }),
      },
      {
        data: { status: 'otro' },
        call: (api) => api.mapAssets.delete({ worldId: world.id, id: assetId }),
      },
    ];

    for (const { data, call } of cases) {
      const api = createWorldCraftApi({
        invoke: async () => ({ ok: true, data }),
      });

      await expect(call(api)).resolves.toEqual({
        ok: false,
        error: { code: 'INTERNAL_ERROR' },
      });
    }
  });

  it('envía preferencias por sus canales y valida la forma', async () => {
    const preferences = {
      theme: 'dark',
      density: 'compact',
      fontScale: 'large',
      railCollapsed: true,
      entityView: {
        propertiesOpen: false,
        propertiesWidth: 360,
        sections: {
          description: false,
          attributes: true,
          relations: true,
          resources: false,
        },
      },
      lastView: 'entity',
      recentLocation: {
        kind: 'entity',
        worldId: world.id,
        entityId: '01900000-0000-7000-8000-000000000077',
        entityName: 'Mara Viento',
      },
      worldTabs: null,
    } as const;
    const invoke = vi.fn(async (): Promise<unknown> => ({
      ok: true,
      data: preferences,
    }));
    const api = createWorldCraftApi({ invoke });

    await expect(api.preferences.get()).resolves.toEqual({
      ok: true,
      data: preferences,
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.preferencesGet, {});

    await expect(
      api.preferences.update({ theme: 'dark', railCollapsed: true }),
    ).resolves.toEqual({ ok: true, data: preferences });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.preferencesUpdate, {
      theme: 'dark',
      railCollapsed: true,
    });

    await expect(api.preferences.reset()).resolves.toEqual({
      ok: true,
      data: preferences,
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.preferencesReset, {});
  });

  it('degrada a INTERNAL_ERROR un snapshot de preferencias incoherente', async () => {
    for (const data of [
      null,
      { ...createPreferences('light'), theme: 'sepia' },
      { ...createPreferences('light'), railCollapsed: 'yes' },
      {
        ...createPreferences('light'),
        entityView: {
          ...createPreferences('light').entityView,
          propertiesWidth: 999,
        },
      },
      { ...createPreferences('light'), lastView: 'samples' },
      {
        ...createPreferences('light'),
        recentLocation: { kind: 'entity', worldId: world.id },
      },
      {
        ...createPreferences('light'),
        worldTabs: { currentWorldId: 'world-1', entries: {} },
      },
      { ...createPreferences('light'), extra: true },
    ]) {
      const api = createWorldCraftApi({
        invoke: async () => ({ ok: true, data }),
      });

      await expect(api.preferences.get()).resolves.toEqual({
        ok: false,
        error: { code: 'INTERNAL_ERROR' },
      });
    }
  });

  it('no expone un invoke genérico', () => {
    const api = createWorldCraftApi({ invoke: async () => ({ ok: true }) });

    expect('invoke' in api).toBe(false);
    expect(Object.keys(api)).not.toContain('ipcRenderer');
  });

  it('envía el canal y el payload esperados y devuelve el resultado del proceso principal', async () => {
    const invoke = vi.fn(async () => ({ ok: true, data: { opened: true } }));
    const api = createWorldCraftApi({ invoke });

    await expect(
      api.shell.openExternal('https://example.com'),
    ).resolves.toEqual({ ok: true, data: { opened: true } });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.shellOpenExternal, {
      url: 'https://example.com',
    });
  });

  it('propaga el error tipado del proceso principal', async () => {
    const api = createWorldCraftApi({
      invoke: async () => ({ ok: false, error: { code: 'INVALID_INPUT' } }),
    });

    await expect(api.shell.openExternal('http://example.com')).resolves.toEqual(
      { ok: false, error: { code: 'INVALID_INPUT' } },
    );
  });

  it('convierte una excepción del transporte en INTERNAL_ERROR', async () => {
    const api = createWorldCraftApi({
      invoke: async () => {
        throw new Error('Error invoking remote method pila interna');
      },
    });

    const result = await api.shell.openExternal('https://example.com');

    expect(result).toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });
    expect(JSON.stringify(result)).not.toContain('pila interna');
  });

  it('no confía en una respuesta con forma inesperada', async () => {
    for (const response of [
      undefined,
      null,
      'ok',
      { ok: true },
      { ok: true, data: { opened: false } },
      { ok: false },
      { ok: false, error: { code: 'OTRO' } },
    ]) {
      const api = createWorldCraftApi({ invoke: async () => response });

      await expect(
        api.shell.openExternal('https://example.com'),
      ).resolves.toEqual({
        ok: false,
        error: { code: 'INTERNAL_ERROR' },
      });
    }
  });

  it('envía las órdenes de actualizaciones por sus canales con un payload vacío', async () => {
    const invoke = vi.fn(async () => ({ ok: true, data: snapshot }));
    const api = createWorldCraftApi({ invoke });

    await api.updates.getState();
    await api.updates.check();
    await api.updates.cancel();
    await api.updates.download();
    await api.updates.install();

    expect(invoke.mock.calls).toEqual([
      [IPC_CHANNELS.updatesGetState, {}],
      [IPC_CHANNELS.updatesCheck, {}],
      [IPC_CHANNELS.updatesCancel, {}],
      [IPC_CHANNELS.updatesDownload, {}],
      [IPC_CHANNELS.updatesInstall, {}],
    ]);
  });

  it('descarta snapshots de actualizaciones incoherentes', async () => {
    for (const data of [
      null,
      { ...snapshot, phase: 'inventada' },
      { ...snapshot, progressPercent: 120 },
      { ...snapshot, phase: 'downloading', progressPercent: null },
      { ...snapshot, phase: 'unavailable', unavailableReason: null },
      { ...snapshot, phase: 'error', errorCode: null },
    ]) {
      const api = createWorldCraftApi({
        invoke: async () => ({ ok: true, data }),
      });

      await expect(api.updates.getState()).resolves.toEqual({
        ok: false,
        error: { code: 'INTERNAL_ERROR' },
      });
    }
  });

  it('solo entrega cambios de estado válidos y permite desuscribirse', () => {
    const events: { emit: ((payload: unknown) => void) | null } = {
      emit: null,
    };
    const unsubscribe = vi.fn();
    const subscribe = vi.fn(
      (channel: string, listener: (payload: unknown) => void) => {
        expect(channel).toBe(UPDATE_STATE_CHANGED_CHANNEL);
        events.emit = listener;

        return unsubscribe;
      },
    );
    const api = createWorldCraftApi({
      invoke: async () => ({ ok: true }),
      subscribe,
    });
    const listener = vi.fn();

    const stop = api.updates.onStateChanged(listener);

    events.emit?.({ ...snapshot, phase: 'inventada' });
    expect(listener).not.toHaveBeenCalled();

    events.emit?.(snapshot);
    expect(listener).toHaveBeenCalledWith(snapshot);

    stop();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('envía los canales y payloads de mundos y valida la forma', async () => {
    const invoke = vi.fn(async (): Promise<unknown> => ({
      ok: true,
      data: [world],
    }));
    const api = createWorldCraftApi({ invoke });

    await expect(api.worlds.list()).resolves.toEqual({
      ok: true,
      data: [world],
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.worldsList, {});

    invoke.mockResolvedValueOnce({ ok: true, data: world });
    await expect(api.worlds.get(world.id)).resolves.toEqual({
      ok: true,
      data: world,
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.worldsGet, {
      id: world.id,
    });

    invoke.mockResolvedValueOnce({ ok: true, data: world });
    await api.worlds.create({ name: 'Nuevo mundo' });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.worldsCreate, {
      name: 'Nuevo mundo',
    });

    invoke.mockResolvedValueOnce({ ok: true, data: null });
    await expect(
      api.worlds.update({ id: world.id, name: world.name }),
    ).resolves.toEqual({
      ok: true,
      data: null,
    });

    invoke.mockResolvedValueOnce({ ok: true, data: world });
    await expect(
      api.worlds.setCover({ worldId: world.id, assetId: null }),
    ).resolves.toEqual({ ok: true, data: world });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.worldsSetCover, {
      worldId: world.id,
      assetId: null,
    });

    invoke.mockResolvedValueOnce({ ok: true, data: { deleted: true } });
    await expect(api.worlds.remove(world.id)).resolves.toEqual({
      ok: true,
      data: { deleted: true },
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.worldsRemove, {
      id: world.id,
    });

    invoke.mockResolvedValueOnce({ ok: true, data: [activity] });
    await expect(
      api.worlds.listActivity({ worldId: world.id, limit: 5 }),
    ).resolves.toEqual({ ok: true, data: [activity] });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.worldsListActivity, {
      worldId: world.id,
      limit: 5,
    });
  });

  it('degrada a INTERNAL_ERROR las respuestas de mundos incoherentes', async () => {
    const api = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: [{ ...world, status: 'inventado' }],
      }),
    });

    await expect(api.worlds.list()).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });

    const detailApi = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: { ...world, genres: 'no-es-un-array' },
      }),
    });

    await expect(detailApi.worlds.get(world.id)).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });

    await expect(
      detailApi.worlds.create({ name: world.name }),
    ).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
  });

  it('envía los canales y payloads de tipos de entidad y valida la forma', async () => {
    const invoke = vi.fn(async (): Promise<unknown> => ({
      ok: true,
      data: [entityType],
    }));
    const api = createWorldCraftApi({ invoke });

    await expect(api.entityTypes.list(world.id)).resolves.toEqual({
      ok: true,
      data: [entityType],
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.entityTypesList, {
      worldId: world.id,
    });

    invoke.mockResolvedValueOnce({ ok: true, data: entityType });
    await expect(
      api.entityTypes.create({
        worldId: world.id,
        name: entityType.name,
        icon: entityType.icon,
        color: entityType.color,
        fields: entityType.fields,
      }),
    ).resolves.toEqual({ ok: true, data: entityType });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.entityTypesCreate, {
      worldId: world.id,
      name: entityType.name,
      icon: entityType.icon,
      color: entityType.color,
      fields: entityType.fields,
    });

    invoke.mockResolvedValueOnce({ ok: true, data: null });
    await expect(
      api.entityTypes.update({
        worldId: world.id,
        id: entityType.id,
        name: entityType.name,
        icon: entityType.icon,
        color: entityType.color,
        fields: entityType.fields,
      }),
    ).resolves.toEqual({ ok: true, data: null });

    invoke.mockResolvedValueOnce({ ok: true, data: entityType });
    await expect(
      api.entityTypes.duplicate({
        worldId: world.id,
        id: entityType.id,
        name: 'Copia',
      }),
    ).resolves.toEqual({ ok: true, data: entityType });

    invoke.mockResolvedValueOnce({ ok: true, data: { deleted: true } });
    await expect(
      api.entityTypes.remove({ worldId: world.id, id: entityType.id }),
    ).resolves.toEqual({ ok: true, data: { deleted: true } });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.entityTypesRemove, {
      worldId: world.id,
      id: entityType.id,
    });
  });

  it('degrada a INTERNAL_ERROR las respuestas de tipos incoherentes', async () => {
    const api = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: [{ ...entityType, icon: 'icono-inventado' }],
      }),
    });

    await expect(api.entityTypes.list(world.id)).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });

    const fieldsApi = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: {
          ...entityType,
          fields: [
            { key: 'x', label: 'X', type: 'desconocido', required: false },
          ],
        },
      }),
    });

    await expect(fieldsApi.entityTypes.list(world.id)).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
  });

  it('envía duplicar una ficha por su canal con el payload exacto', async () => {
    const input = {
      worldId: world.id,
      id: '01900000-0000-7000-8000-000000000077',
      name: 'Copia de Mara',
    };
    const invoke = vi.fn(async () => ({ ok: true, data: duplicatedEntity }));
    const api = createWorldCraftApi({ invoke });

    expect(IPC_CHANNELS.entitiesDuplicate).toBe('entities:duplicate');
    expect(isIpcChannel(IPC_CHANNELS.entitiesDuplicate)).toBe(true);
    expect(isIpcChannel('entities:duplicate')).toBe(true);

    await expect(api.entities.duplicate(input)).resolves.toEqual({
      ok: true,
      data: duplicatedEntity,
    });
    expect(invoke.mock.calls).toEqual([
      [IPC_CHANNELS.entitiesDuplicate, input],
    ]);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('entities:duplicate', input);
  });

  it('devuelve null al duplicar una ficha inexistente', async () => {
    const input = {
      worldId: world.id,
      id: '01900000-0000-7000-8000-000000000077',
    };
    const invoke = vi.fn(async () => ({ ok: true, data: null }));
    const api = createWorldCraftApi({ invoke });

    await expect(api.entities.duplicate(input)).resolves.toEqual({
      ok: true,
      data: null,
    });
    expect(invoke.mock.calls).toEqual([
      [IPC_CHANNELS.entitiesDuplicate, input],
    ]);
  });

  it('degrada a INTERNAL_ERROR un detalle de ficha duplicada incoherente', async () => {
    const input = {
      worldId: world.id,
      id: '01900000-0000-7000-8000-000000000077',
      name: 'Copia de Mara',
    };
    const api = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: { ...duplicatedEntity, status: 'inventado' },
      }),
    });

    const result = await api.entities.duplicate(input);

    expect(result).toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
    expect(JSON.stringify(result)).not.toContain('inventado');
    expect(JSON.stringify(result)).not.toContain(duplicatedEntity.id);
  });

  it('expone papelera y versiones con guardas y objetos congelados', async () => {
    const invoke = vi.fn(async () => ({
      ok: true,
      data: { items: [], nextCursor: null },
    }));
    const api = createWorldCraftApi({ invoke });

    expect(Object.isFrozen(api.trash)).toBe(true);
    expect(Object.isFrozen(api.versions)).toBe(true);

    await expect(api.trash.list({ group: 'worlds' })).resolves.toEqual({
      ok: true,
      data: { items: [], nextCursor: null },
    });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.trashList, {
      group: 'worlds',
    });

    await expect(
      api.trash.restore({ kind: 'world', id: world.id }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });

    await expect(
      api.versions.list({ worldId: world.id, entityId: entityType.id }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });

    const malformed = createWorldCraftApi({
      invoke: async () => ({ ok: true, data: { items: [{}] } }),
    });

    await expect(malformed.trash.list({ group: 'worlds' })).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
  });

  it('expone escritura con guardas y objetos congelados', async () => {
    const bookId = '01900000-0000-7000-8000-000000000021';
    const chapter = {
      id: '01900000-0000-7000-8000-000000000020',
      worldId: world.id,
      bookId,
      title: 'El umbral',
      orderIndex: 0,
      wordCount: 3,
      textPreview: 'Hola mundo cruel',
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_001_000,
    };
    const detail = {
      ...chapter,
      document: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Hola mundo cruel' }],
          },
        ],
      },
      text: 'Hola mundo cruel',
    };
    const invoke = vi.fn(async (channel: string) => {
      if (channel === IPC_CHANNELS.writingChaptersList) {
        return { ok: true, data: [chapter] };
      }

      if (channel === IPC_CHANNELS.writingChaptersGet) {
        return { ok: true, data: null };
      }

      if (channel === IPC_CHANNELS.writingChaptersCreate) {
        return { ok: true, data: detail };
      }

      if (channel === IPC_CHANNELS.writingChaptersSave) {
        return { ok: true, data: { ...detail, wordCount: -1 } };
      }

      return { ok: true, data: { created: false, reason: 'manual-limit' } };
    });
    const api = createWorldCraftApi({ invoke });

    expect(Object.keys(api.writing)).toEqual([
      'listBooks',
      'createBook',
      'renameBook',
      'reorderBook',
      'removeBook',
      'listChapters',
      'getChapter',
      'createChapter',
      'renameChapter',
      'reorderChapter',
      'removeChapter',
      'saveChapter',
      'listVersions',
      'createVersion',
      'restoreVersion',
      'listIdeas',
      'createIdea',
      'updateIdea',
      'setIdeaStatus',
      'removeIdea',
      'setChapterStatus',
      'setChapterSeparators',
      'setChapterNote',
      'listMarginNotes',
      'createMarginNote',
      'updateMarginNote',
      'removeMarginNote',
      'listLexicon',
      'createLexiconEntry',
      'updateLexiconEntry',
      'removeLexiconEntry',
      'export',
    ]);
    expect(Object.isFrozen(api.writing)).toBe(true);

    await expect(
      api.writing.listChapters({ worldId: world.id, bookId }),
    ).resolves.toEqual({ ok: true, data: [chapter] });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.writingChaptersList, {
      worldId: world.id,
      bookId,
    });

    await expect(
      api.writing.getChapter({
        worldId: world.id,
        bookId,
        chapterId: chapter.id,
      }),
    ).resolves.toEqual({ ok: true, data: null });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.writingChaptersGet, {
      worldId: world.id,
      bookId,
      chapterId: chapter.id,
    });

    const createInput = {
      worldId: world.id,
      bookId,
      title: chapter.title,
    };

    await expect(api.writing.createChapter(createInput)).resolves.toEqual({
      ok: true,
      data: detail,
    });
    expect(invoke).toHaveBeenLastCalledWith(
      IPC_CHANNELS.writingChaptersCreate,
      createInput,
    );

    await expect(
      api.writing.saveChapter({
        worldId: world.id,
        bookId,
        chapterId: chapter.id,
        document: null,
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });
    expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNELS.writingChaptersSave, {
      worldId: world.id,
      bookId,
      chapterId: chapter.id,
      document: null,
    });

    const versionInput = {
      worldId: world.id,
      chapterId: chapter.id,
      label: 'Hito',
    };

    await expect(api.writing.createVersion(versionInput)).resolves.toEqual({
      ok: true,
      data: { created: false, reason: 'manual-limit' },
    });
    expect(invoke).toHaveBeenLastCalledWith(
      IPC_CHANNELS.writingVersionsCreate,
      versionInput,
    );
  });

  it('envía los canales y payloads de libros y valida la forma', async () => {
    const invoke = vi.fn(async (): Promise<unknown> => ({
      ok: true,
      data: [writingBook],
    }));
    const api = createWorldCraftApi({ invoke });

    const listInput = { worldId: world.id };

    await expect(api.writing.listBooks(listInput)).resolves.toEqual({
      ok: true,
      data: [writingBook],
    });
    expect(invoke).toHaveBeenLastCalledWith(
      IPC_CHANNELS.writingBooksList,
      listInput,
    );

    const createInput = { worldId: world.id, title: writingBook.title };

    invoke.mockResolvedValueOnce({ ok: true, data: writingBook });
    await expect(api.writing.createBook(createInput)).resolves.toEqual({
      ok: true,
      data: writingBook,
    });
    expect(invoke).toHaveBeenLastCalledWith(
      IPC_CHANNELS.writingBooksCreate,
      createInput,
    );

    const renameInput = {
      worldId: world.id,
      bookId: writingBook.id,
      title: 'Trilogía revisada',
    };

    invoke.mockResolvedValueOnce({ ok: true, data: writingBook });
    await expect(api.writing.renameBook(renameInput)).resolves.toEqual({
      ok: true,
      data: writingBook,
    });
    expect(invoke).toHaveBeenLastCalledWith(
      IPC_CHANNELS.writingBooksRename,
      renameInput,
    );

    invoke.mockResolvedValueOnce({ ok: true, data: null });
    await expect(api.writing.renameBook(renameInput)).resolves.toEqual({
      ok: true,
      data: null,
    });

    const reorderInput = {
      worldId: world.id,
      bookId: writingBook.id,
      direction: 'down' as const,
    };

    invoke.mockResolvedValueOnce({ ok: true, data: [writingBook] });
    await expect(api.writing.reorderBook(reorderInput)).resolves.toEqual({
      ok: true,
      data: [writingBook],
    });
    expect(invoke).toHaveBeenLastCalledWith(
      IPC_CHANNELS.writingBooksReorder,
      reorderInput,
    );

    const removeInput = { worldId: world.id, bookId: writingBook.id };

    invoke.mockResolvedValueOnce({ ok: true, data: { deleted: true } });
    await expect(api.writing.removeBook(removeInput)).resolves.toEqual({
      ok: true,
      data: { deleted: true },
    });
    expect(invoke).toHaveBeenLastCalledWith(
      IPC_CHANNELS.writingBooksRemove,
      removeInput,
    );
  });

  it('degrada a INTERNAL_ERROR las respuestas de libros incoherentes', async () => {
    const malformed = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: [{ ...writingBook, wordCount: 'muchas' }],
      }),
    });

    await expect(
      malformed.writing.listBooks({ worldId: world.id }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });

    const brokenRename = createWorldCraftApi({
      invoke: async () => ({ ok: true, data: { ...writingBook, title: 7 } }),
    });

    await expect(
      brokenRename.writing.renameBook({
        worldId: world.id,
        bookId: writingBook.id,
        title: 'Trilogía revisada',
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });

    const rejected = createWorldCraftApi({
      invoke: async () => {
        throw new Error('transporte roto');
      },
    });

    await expect(
      rejected.writing.removeBook({
        worldId: world.id,
        bookId: writingBook.id,
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });

    const brokenCreate = createWorldCraftApi({
      invoke: async () => ({
        ok: true,
        data: { ...writingBook, chapterCount: 'muchos' },
      }),
    });

    await expect(
      brokenCreate.writing.createBook({ worldId: world.id }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });

    const brokenReorder = createWorldCraftApi({
      invoke: async () => ({ ok: true, data: [null] }),
    });

    await expect(
      brokenReorder.writing.reorderBook({
        worldId: world.id,
        bookId: writingBook.id,
        direction: 'up',
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });

    const brokenRemove = createWorldCraftApi({
      invoke: async () => ({ ok: true, data: { deleted: 'sí' } }),
    });

    await expect(
      brokenRemove.writing.removeBook({
        worldId: world.id,
        bookId: writingBook.id,
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INTERNAL_ERROR' } });
  });

  it('acepta null y degrada una idea malformada en las guardas de ideas', async () => {
    const ideaId = '01900000-0000-7000-8000-000000000030';
    interface IdeaGuardCase {
      readonly channel: string;
      readonly input: Record<string, unknown>;
      readonly call: (api: WorldCraftApi) => Promise<unknown>;
    }
    const cases: readonly IdeaGuardCase[] = [
      {
        channel: IPC_CHANNELS.writingIdeasUpdate,
        input: { worldId: world.id, ideaId, text: 'Idea editada' },
        call: (api) =>
          api.writing.updateIdea({
            worldId: world.id,
            ideaId,
            text: 'Idea editada',
          }),
      },
      {
        channel: IPC_CHANNELS.writingIdeasSetStatus,
        input: { worldId: world.id, ideaId, status: 'resolved' },
        call: (api) =>
          api.writing.setIdeaStatus({
            worldId: world.id,
            ideaId,
            status: 'resolved',
          }),
      },
    ];

    for (const { channel, input, call } of cases) {
      const invoke = vi.fn(async () => ({ ok: true, data: null }));
      const api = createWorldCraftApi({ invoke });

      await expect(call(api)).resolves.toEqual({ ok: true, data: null });
      expect(invoke.mock.calls).toEqual([[channel, input]]);

      const brokenInvoke = vi.fn(async () => ({ ok: true, data: { id: 1 } }));
      const brokenApi = createWorldCraftApi({ invoke: brokenInvoke });

      await expect(call(brokenApi)).resolves.toEqual({
        ok: false,
        error: { code: 'INTERNAL_ERROR' },
      });
      expect(brokenInvoke.mock.calls).toEqual([[channel, input]]);
    }
  });

  it('acepta null y listas vacías y degrada respuestas malformadas en estado, notas y léxico', async () => {
    const bookId = writingBook.id;
    const chapterId = '01900000-0000-7000-8000-000000000020';
    const noteId = '01900000-0000-7000-8000-000000000030';
    const entryId = '01900000-0000-7000-8000-000000000031';
    const separator = {
      id: '01900000-0000-7000-8000-000000000032',
      blockIndex: 2,
    };
    const chapterDetail = {
      id: chapterId,
      worldId: world.id,
      bookId,
      title: 'El umbral',
      summary: 'Mara cruza el paso.',
      orderIndex: 0,
      wordCount: 3,
      textPreview: 'Hola mundo cruel',
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_001_000,
      document: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Hola mundo cruel' }],
          },
        ],
      },
      text: 'Hola mundo cruel',
    };
    const marginNote = {
      id: noteId,
      text: 'Revisar el nombre de Álfheim.',
      resolved: false,
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_001_000,
    };
    const lexiconEntry = {
      id: entryId,
      term: 'Álfheim',
      category: 'place',
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_001_000,
    };
    const exportContent = new TextEncoder().encode('# El umbral');
    interface WritingGuardCase {
      readonly channel: string;
      readonly input: Record<string, unknown>;
      readonly call: (api: WorldCraftApi) => Promise<unknown>;
      readonly validResponses: readonly unknown[];
    }
    const cases: readonly WritingGuardCase[] = [
      {
        channel: IPC_CHANNELS.writingChaptersSetStatus,
        input: { worldId: world.id, bookId, chapterId, status: 'in-review' },
        call: (api) =>
          api.writing.setChapterStatus({
            worldId: world.id,
            bookId,
            chapterId,
            status: 'in-review',
          }),
        validResponses: [chapterDetail, null],
      },
      {
        channel: IPC_CHANNELS.writingChaptersSetSeparators,
        input: {
          worldId: world.id,
          bookId,
          chapterId,
          separators: [separator],
        },
        call: (api) =>
          api.writing.setChapterSeparators({
            worldId: world.id,
            bookId,
            chapterId,
            separators: [separator],
          }),
        validResponses: [{ ...chapterDetail, separators: [separator] }, null],
      },
      {
        channel: IPC_CHANNELS.writingChaptersSetNote,
        input: {
          worldId: world.id,
          bookId,
          chapterId,
          note: 'Revisar el arco de Mara.',
        },
        call: (api) =>
          api.writing.setChapterNote({
            worldId: world.id,
            bookId,
            chapterId,
            note: 'Revisar el arco de Mara.',
          }),
        validResponses: [
          { ...chapterDetail, authorNote: 'Revisar el arco de Mara.' },
          null,
        ],
      },
      {
        channel: IPC_CHANNELS.writingChaptersSetNote,
        input: { worldId: world.id, bookId, chapterId, note: null },
        call: (api) =>
          api.writing.setChapterNote({
            worldId: world.id,
            bookId,
            chapterId,
            note: null,
          }),
        validResponses: [{ ...chapterDetail, authorNote: null }, null],
      },
      {
        channel: IPC_CHANNELS.writingMarginNotesList,
        input: { worldId: world.id, chapterId },
        call: (api) =>
          api.writing.listMarginNotes({ worldId: world.id, chapterId }),
        validResponses: [[], [marginNote]],
      },
      {
        channel: IPC_CHANNELS.writingMarginNotesCreate,
        input: { worldId: world.id, chapterId, text: marginNote.text },
        call: (api) =>
          api.writing.createMarginNote({
            worldId: world.id,
            chapterId,
            text: marginNote.text,
          }),
        validResponses: [marginNote],
      },
      {
        channel: IPC_CHANNELS.writingMarginNotesUpdate,
        input: { worldId: world.id, chapterId, noteId, resolved: true },
        call: (api) =>
          api.writing.updateMarginNote({
            worldId: world.id,
            chapterId,
            noteId,
            resolved: true,
          }),
        validResponses: [{ ...marginNote, resolved: true }, null],
      },
      {
        channel: IPC_CHANNELS.writingMarginNotesRemove,
        input: { worldId: world.id, chapterId, noteId },
        call: (api) =>
          api.writing.removeMarginNote({
            worldId: world.id,
            chapterId,
            noteId,
          }),
        validResponses: [{ removed: true }],
      },
      {
        channel: IPC_CHANNELS.writingLexiconList,
        input: { worldId: world.id },
        call: (api) => api.writing.listLexicon({ worldId: world.id }),
        validResponses: [[], [lexiconEntry]],
      },
      {
        channel: IPC_CHANNELS.writingLexiconCreate,
        input: {
          worldId: world.id,
          term: lexiconEntry.term,
          category: 'place',
        },
        call: (api) =>
          api.writing.createLexiconEntry({
            worldId: world.id,
            term: lexiconEntry.term,
            category: 'place',
          }),
        validResponses: [lexiconEntry],
      },
      {
        channel: IPC_CHANNELS.writingLexiconUpdate,
        input: { worldId: world.id, entryId, category: 'proper-noun' },
        call: (api) =>
          api.writing.updateLexiconEntry({
            worldId: world.id,
            entryId,
            category: 'proper-noun',
          }),
        validResponses: [{ ...lexiconEntry, category: 'proper-noun' }, null],
      },
      {
        channel: IPC_CHANNELS.writingLexiconRemove,
        input: { worldId: world.id, entryId },
        call: (api) =>
          api.writing.removeLexiconEntry({ worldId: world.id, entryId }),
        validResponses: [{ removed: false }],
      },
      {
        channel: IPC_CHANNELS.writingExport,
        input: {
          format: 'markdown',
          suggestedName: 'El umbral',
          content: exportContent,
        },
        call: (api) =>
          api.writing.export({
            format: 'markdown',
            suggestedName: 'El umbral',
            content: exportContent,
          }),
        validResponses: [
          { status: 'cancelled' },
          { status: 'saved', fileName: 'El umbral.md' },
        ],
      },
    ];

    for (const { channel, input, call, validResponses } of cases) {
      for (const response of validResponses) {
        const invoke = vi.fn(async () => ({ ok: true, data: response }));
        const api = createWorldCraftApi({ invoke });

        await expect(call(api)).resolves.toEqual({ ok: true, data: response });
        expect(invoke.mock.calls).toEqual([[channel, input]]);
      }

      const brokenInvoke = vi.fn(async () => ({ ok: true, data: { id: 1 } }));
      const brokenApi = createWorldCraftApi({ invoke: brokenInvoke });

      await expect(call(brokenApi)).resolves.toEqual({
        ok: false,
        error: { code: 'INTERNAL_ERROR' },
      });
      expect(brokenInvoke.mock.calls).toEqual([[channel, input]]);
    }
  });
});
