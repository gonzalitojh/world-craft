import { describe, expect, it, vi } from 'vitest';

import { AssetError } from '@/main/assets/errors';
import type { AssetsService } from '@/main/assets/service';
import {
  createMapBackgroundService,
  createUnavailableMapBackgroundService,
  type MapBackgroundServiceOptions,
} from '@/main/maps/background';
import type { MapsService } from '@/main/maps/service';
import type { AssetSummary } from '@/shared/contracts/assets';
import type { MapDetail } from '@/shared/contracts/maps';
import { createEmptyMapDocument } from '@/shared/maps/document';
import { createDefaultMapStyle, type MapBackground } from '@/shared/maps/style';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const MAP_ID = '01900000-0000-7000-8000-000000000010';
const BACKGROUND_ASSET = '01900000-0000-7000-8000-000000000020';
const OTHER_ASSET = '01900000-0000-7000-8000-000000000021';
const SOURCE_PATH = 'C:\\imagenes\\fondo.png';

const BACKGROUND: MapBackground = {
  assetId: BACKGROUND_ASSET,
  bounds: { west: -10, south: 35, east: 10, north: 44 },
  opacity: 0.8,
};

const ASSET_SUMMARY: AssetSummary = {
  id: BACKGROUND_ASSET,
  worldId: WORLD_ID,
  width: 1024,
  height: 768,
  alt: null,
  createdAt: 1_760_000_000_000,
};

function makeDetail(background: MapBackground | null = null): MapDetail {
  return {
    id: MAP_ID,
    worldId: WORLD_ID,
    name: 'Costa norte',
    description: null,
    layerCount: 3,
    featureCount: 0,
    thumbnailAssetId: null,
    revision: 1,
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_001,
    document: createEmptyMapDocument(),
    documentError: null,
    style: { ...createDefaultMapStyle(), background },
    bounds: null,
  };
}

function createMaps(get: MapsService['get']): Pick<MapsService, 'get'> {
  return { get };
}

function createAssets(
  overrides: Partial<
    Pick<
      AssetsService,
      'assertAvailable' | 'importMapBackground' | 'readMapBackground'
    >
  > = {},
): MapBackgroundServiceOptions['assets'] {
  return {
    assertAvailable: vi.fn(),
    importMapBackground: vi.fn(async () => ASSET_SUMMARY),
    readMapBackground: vi.fn(async () => ({
      content: new Uint8Array([1, 2, 3]),
      mime: 'image/webp' as const,
    })),
    ...overrides,
  };
}

function createFixture(options?: {
  readonly detail?: MapDetail | null;
  readonly assets?: MapBackgroundServiceOptions['assets'];
  readonly pick?: () => Promise<string | null>;
}) {
  const detail = options?.detail === undefined ? makeDetail() : options.detail;
  const assets = options?.assets ?? createAssets();
  const pickBackgroundFile = vi.fn(options?.pick ?? (async () => SOURCE_PATH));

  return {
    assets,
    pickBackgroundFile,
    service: createMapBackgroundService({
      maps: createMaps(() => detail),
      assets,
      pickBackgroundFile,
    }),
  };
}

describe('servicio de fondo raster', () => {
  it('importa una imagen como asset kind map y no devuelve rutas', async () => {
    const fixture = createFixture();

    const result = await fixture.service.importBackground({
      worldId: WORLD_ID,
      mapId: MAP_ID,
    });

    expect(result).toEqual({ status: 'imported', asset: ASSET_SUMMARY });
    expect(fixture.assets.assertAvailable).toHaveBeenCalledWith(WORLD_ID);
    expect(fixture.pickBackgroundFile).toHaveBeenCalledTimes(1);
    expect(fixture.assets.importMapBackground).toHaveBeenCalledWith(
      WORLD_ID,
      SOURCE_PATH,
    );
    expect(JSON.stringify(result)).not.toContain(SOURCE_PATH);
  });

  it('devuelve cancelled si el diálogo nativo se cancela', async () => {
    const fixture = createFixture({ pick: async () => null });

    await expect(
      fixture.service.importBackground({ worldId: WORLD_ID, mapId: MAP_ID }),
    ).resolves.toEqual({ status: 'cancelled' });
    expect(fixture.assets.importMapBackground).not.toHaveBeenCalled();
  });

  it('no abre el diálogo si el mapa no existe o está borrado', async () => {
    const fixture = createFixture({ detail: null });

    await expect(
      fixture.service.importBackground({ worldId: WORLD_ID, mapId: MAP_ID }),
    ).resolves.toEqual({ status: 'not-found' });
    expect(fixture.pickBackgroundFile).not.toHaveBeenCalled();
    expect(fixture.assets.importMapBackground).not.toHaveBeenCalled();
  });

  it('devuelve invalid si el servicio de assets no está disponible', async () => {
    const fixture = createFixture({
      assets: createAssets({
        assertAvailable: vi.fn(() => {
          throw new AssetError('ASSET_INPUT_INVALID');
        }),
      }),
    });

    await expect(
      fixture.service.importBackground({ worldId: WORLD_ID, mapId: MAP_ID }),
    ).resolves.toEqual({ status: 'invalid' });
    expect(fixture.pickBackgroundFile).not.toHaveBeenCalled();
  });

  it('devuelve invalid si la importación del archivo falla', async () => {
    const fixture = createFixture({
      assets: createAssets({
        importMapBackground: vi.fn(async () => {
          throw new AssetError('ASSET_IMAGE_INVALID');
        }),
      }),
    });

    await expect(
      fixture.service.importBackground({ worldId: WORLD_ID, mapId: MAP_ID }),
    ).resolves.toEqual({ status: 'invalid' });
  });

  it('propaga un fallo interno de la importación sin convertirlo en invalid', async () => {
    const fixture = createFixture({
      assets: createAssets({
        importMapBackground: vi.fn(async () => {
          throw new Error('fallo interno');
        }),
      }),
    });

    await expect(
      fixture.service.importBackground({ worldId: WORLD_ID, mapId: MAP_ID }),
    ).rejects.toThrow('fallo interno');
  });

  it('lee el asset solo si el estilo del mapa lo referencia', async () => {
    const fixture = createFixture({ detail: makeDetail(BACKGROUND) });

    await expect(
      fixture.service.readBackground({
        worldId: WORLD_ID,
        mapId: MAP_ID,
        assetId: BACKGROUND_ASSET,
      }),
    ).resolves.toEqual({
      status: 'ok',
      content: new Uint8Array([1, 2, 3]),
      mime: 'image/webp',
    });
    expect(fixture.assets.readMapBackground).toHaveBeenCalledWith(
      WORLD_ID,
      BACKGROUND_ASSET,
    );
  });

  it('no sirve un asset que el mapa no referencia', async () => {
    const fixture = createFixture({ detail: makeDetail(BACKGROUND) });

    await expect(
      fixture.service.readBackground({
        worldId: WORLD_ID,
        mapId: MAP_ID,
        assetId: OTHER_ASSET,
      }),
    ).resolves.toEqual({ status: 'not-found' });
    expect(fixture.assets.readMapBackground).not.toHaveBeenCalled();
  });

  it('no sirve nada si el mapa no tiene fondo', async () => {
    const fixture = createFixture({ detail: makeDetail(null) });

    await expect(
      fixture.service.readBackground({
        worldId: WORLD_ID,
        mapId: MAP_ID,
        assetId: BACKGROUND_ASSET,
      }),
    ).resolves.toEqual({ status: 'not-found' });
    expect(fixture.assets.readMapBackground).not.toHaveBeenCalled();
  });

  it('devuelve not-found si el mapa no existe', async () => {
    const fixture = createFixture({ detail: null });

    await expect(
      fixture.service.readBackground({
        worldId: WORLD_ID,
        mapId: MAP_ID,
        assetId: BACKGROUND_ASSET,
      }),
    ).resolves.toEqual({ status: 'not-found' });
    expect(fixture.assets.readMapBackground).not.toHaveBeenCalled();
  });

  it('degrada a not-found un asset ausente, ajeno o de otro kind', async () => {
    const fixture = createFixture({
      detail: makeDetail(BACKGROUND),
      assets: createAssets({
        readMapBackground: vi.fn(async () => null),
      }),
    });

    await expect(
      fixture.service.readBackground({
        worldId: WORLD_ID,
        mapId: MAP_ID,
        assetId: BACKGROUND_ASSET,
      }),
    ).resolves.toEqual({ status: 'not-found' });
    expect(fixture.assets.readMapBackground).toHaveBeenCalledWith(
      WORLD_ID,
      BACKGROUND_ASSET,
    );
  });

  it('degrada a not-found un fallo de assets al leer', async () => {
    const fixture = createFixture({
      detail: makeDetail(BACKGROUND),
      assets: createAssets({
        readMapBackground: vi.fn(async () => {
          throw new AssetError('ASSET_PATH_INVALID');
        }),
      }),
    });

    await expect(
      fixture.service.readBackground({
        worldId: WORLD_ID,
        mapId: MAP_ID,
        assetId: BACKGROUND_ASSET,
      }),
    ).resolves.toEqual({ status: 'not-found' });
  });

  it('el servicio inerte no abre diálogo ni sirve bytes', async () => {
    const service = createUnavailableMapBackgroundService();

    await expect(
      service.importBackground({ worldId: WORLD_ID, mapId: MAP_ID }),
    ).resolves.toEqual({ status: 'invalid' });
    await expect(
      service.readBackground({
        worldId: WORLD_ID,
        mapId: MAP_ID,
        assetId: BACKGROUND_ASSET,
      }),
    ).resolves.toEqual({ status: 'not-found' });
  });
});
