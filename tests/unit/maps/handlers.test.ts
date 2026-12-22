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
import {
  mapConvertPayloadSchema,
  mapCreatePayloadSchema,
  mapSavePayloadSchema,
} from '@/main/ipc/schemas/maps';
import { createIpcRouter, type IpcHandlers } from '@/main/ipc/registry';
import { IPC_CHANNELS } from '@/shared/contracts/channels';
import { MAP_NAME_MAX_LENGTH } from '@/shared/contracts/maps';
import {
  createEmptyMapDocument,
  serializeMapDocument,
} from '@/shared/maps/document';
import {
  MAP_DOCUMENT_V4_CANVAS_LIMITS,
  createEmptyMapDocumentV4,
  type MapV4Operation,
  type MapV4Point,
} from '@/shared/maps/document-v4';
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
    convert: () => ({ status: 'not-found' }),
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

/**
 * Operaciones que suman `totalPoints` puntos sin materializarlos.
 *
 * El preflight del IPC cuenta los puntos de cualquier operación que declare
 * `points`; el esquema completo rechaza el campo extra de un sello sin recorrer
 * el array. Así se prueba el borde de 599.186 puntos con coste mínimo.
 */
function boundaryOperations(totalPoints: number): readonly MapV4Operation[] {
  const operations: MapV4Operation[] = [];
  let remaining = totalPoints;

  while (remaining > 0) {
    const points = Math.min(remaining, 4_096);
    remaining -= points;

    operations.push({
      kind: 'stamp',
      id: `stamp-${operations.length}`,
      layerId: 'vegetation',
      seed: 1,
      stamp: 'forest',
      x: 10,
      y: 10,
      size: 120,
      rotation: 0,
      variant: 0,
      points: new Array(points),
    } as unknown as MapV4Operation);
  }

  return operations;
}

describe('handlers IPC de mapas', () => {
  it('atiende list, get, create, update, duplicate, convert, save, miniatura y borrado', async () => {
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
      route(IPC_CHANNELS.mapsConvert, {
        worldId: WORLD_ID,
        id: MAP_ID,
        name: 'Convertido',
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

  it('acepta documentVersion 3 o 4 al crear y rechaza otras versiones', async () => {
    const create = vi.fn((): ReturnType<MapsService['create']> => ({
      status: 'name-taken',
    }));
    const route = createRoute(createService({ create }));

    expect(
      mapCreatePayloadSchema.safeParse({ worldId: WORLD_ID, name: 'Mapa' })
        .success,
    ).toBe(true);
    expect(
      mapCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        name: 'Mapa',
        documentVersion: 3,
      }).success,
    ).toBe(true);
    expect(
      mapCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        name: 'Mapa',
        documentVersion: 4,
      }).success,
    ).toBe(true);
    expect(
      mapCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        name: 'Mapa',
        documentVersion: 5,
      }).success,
    ).toBe(false);
    expect(
      mapCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        name: 'Mapa',
        documentVersion: 2,
      }).success,
    ).toBe(false);

    await expect(
      route(IPC_CHANNELS.mapsCreate, {
        worldId: WORLD_ID,
        name: 'Mapa v4',
        documentVersion: 4,
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'name-taken' } });
    expect(create).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      name: 'Mapa v4',
      documentVersion: 4,
    });

    await expect(
      route(IPC_CHANNELS.mapsCreate, {
        worldId: WORLD_ID,
        name: 'Mapa v5',
        documentVersion: 5,
      }),
    ).resolves.toEqual({ ok: false, error: { code: 'INVALID_INPUT' } });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('acepta canvas por preset o dimensiones y base inicial al crear', async () => {
    const create = vi.fn((): ReturnType<MapsService['create']> => ({
      status: 'name-taken',
    }));
    const route = createRoute(createService({ create }));

    const accepted = [
      { canvas: { preset: '1024x576' } },
      { canvas: { width: 640, height: 480 }, base: 'sea' },
      {
        canvas: {
          width: MAP_DOCUMENT_V4_CANVAS_LIMITS.minWidth,
          height: MAP_DOCUMENT_V4_CANVAS_LIMITS.maxHeight,
        },
      },
    ];

    for (const extra of accepted) {
      expect(
        mapCreatePayloadSchema.safeParse({
          worldId: WORLD_ID,
          name: 'Mapa',
          ...extra,
        }).success,
      ).toBe(true);
    }

    const rejected = [
      { canvas: { preset: '9999x9999' } },
      {
        canvas: {
          width: MAP_DOCUMENT_V4_CANVAS_LIMITS.minWidth - 1,
          height: 480,
        },
      },
      {
        canvas: {
          width: 640,
          height: MAP_DOCUMENT_V4_CANVAS_LIMITS.maxHeight + 1,
        },
      },
      { canvas: { width: 640.5, height: 480 } },
      { canvas: { width: 640 } },
      { canvas: { preset: '1024x576', width: 640, height: 480 } },
      { base: 'mountain' },
    ];

    for (const extra of rejected) {
      expect(
        mapCreatePayloadSchema.safeParse({
          worldId: WORLD_ID,
          name: 'Mapa',
          ...extra,
        }).success,
      ).toBe(false);
    }

    await expect(
      route(IPC_CHANNELS.mapsCreate, {
        worldId: WORLD_ID,
        name: 'Mapa v4',
        documentVersion: 4,
        canvas: { preset: '1024x576' },
        base: 'sea',
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'name-taken' } });
    expect(create).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      name: 'Mapa v4',
      documentVersion: 4,
      canvas: { preset: '1024x576' },
      base: 'sea',
    });
  });

  it('valida el esquema del payload de conversión directamente', () => {
    expect(
      mapConvertPayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: MAP_ID,
        name: 'Convertido',
      }).success,
    ).toBe(true);
    expect(
      mapConvertPayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: MAP_ID,
        name: 'Convertido',
        title: 'extra',
      }).success,
    ).toBe(false);
    expect(
      mapConvertPayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: MAP_ID,
        name: '  ',
      }).success,
    ).toBe(false);
    expect(
      mapConvertPayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: MAP_ID,
        name: 'x'.repeat(MAP_NAME_MAX_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      mapConvertPayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: MAP_ID,
        name: 'x'.repeat(MAP_NAME_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
  });

  it('aplica el preflight v4 antes de Zod y no llama al servicio si hay excesos', async () => {
    const save = vi.fn((): ReturnType<MapsService['save']> => ({
      status: 'not-found',
    }));
    const route = createRoute(createService({ save }));
    const style = createDefaultMapStyle();
    const payload = (document: unknown) => ({
      worldId: WORLD_ID,
      id: MAP_ID,
      document,
      style,
      bounds: null,
      baseRevision: 1,
    });

    const tooManyOperations = createEmptyMapDocumentV4({
      operations: new Array(20_001) as unknown as readonly MapV4Operation[],
    });
    const tooManyStrokes = createEmptyMapDocumentV4({
      operations: Array.from({ length: 5_001 }, (_, index): MapV4Operation => ({
        kind: 'brush',
        id: `brush-${index}`,
        layerId: 'terrain',
        seed: 1,
        points: [{ x: 0, y: 0 }],
        size: 24,
        opacity: 0.8,
        roughness: 0.3,
        density: 0.5,
        color: '#aabbcc',
        variant: 0,
      })),
    });
    const tooManyPoints = createEmptyMapDocumentV4({
      operations: Array.from({ length: 147 }, (_, index): MapV4Operation => ({
        kind: 'brush',
        id: `brush-${index}`,
        layerId: 'terrain',
        seed: 1,
        // 147 × 4.096 = 602.112 > 599.186 (mínimo serializado de 8 MiB).
        points: new Array(4_096) as unknown as readonly MapV4Point[],
        size: 24,
        opacity: 0.8,
        roughness: 0.3,
        density: 0.5,
        color: '#aabbcc',
        variant: 0,
      })),
    });
    const tooManyStamps = createEmptyMapDocumentV4({
      operations: Array.from(
        { length: 10_001 },
        (_, index): MapV4Operation => ({
          kind: 'stamp',
          id: `stamp-${index}`,
          layerId: 'vegetation',
          seed: 1,
          stamp: 'forest',
          x: 10,
          y: 10,
          size: 120,
          rotation: 0,
          variant: 0,
        }),
      ),
    });
    const tooManyPointsPerOperation = createEmptyMapDocumentV4({
      operations: [
        {
          kind: 'brush',
          id: 'brush-1',
          layerId: 'terrain',
          seed: 1,
          points: new Array(4_097) as unknown as readonly MapV4Point[],
          size: 24,
          opacity: 0.8,
          roughness: 0.3,
          density: 0.5,
          color: '#aabbcc',
          variant: 0,
        },
      ],
    });

    for (const document of [
      tooManyOperations,
      tooManyStrokes,
      tooManyPoints,
      tooManyStamps,
      tooManyPointsPerOperation,
    ]) {
      await expect(
        route(IPC_CHANNELS.mapsSave, payload(document)),
      ).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INPUT' },
      });
    }

    expect(save).not.toHaveBeenCalled();

    // Control: un v4 dentro de los límites sigue llegando al servicio.
    await expect(
      route(IPC_CHANNELS.mapsSave, payload(createEmptyMapDocumentV4())),
    ).resolves.toEqual({ ok: true, data: { status: 'not-found' } });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('distingue el borde de 599.186 puntos del preflight y del esquema completo', () => {
    const payload = (document: unknown) => ({
      worldId: WORLD_ID,
      id: MAP_ID,
      document,
      style: createDefaultMapStyle(),
      bounds: null,
      baseRevision: 1,
    });

    const atLimit = mapSavePayloadSchema.safeParse(
      payload(
        createEmptyMapDocumentV4({ operations: boundaryOperations(599_186) }),
      ),
    );

    expect(atLimit.success).toBe(false);

    if (!atLimit.success) {
      // El preflight solo emite la ruta ['document', 'operations']; una ruta
      // con índices numéricos demuestra que el borde pasó el preflight y lo
      // rechazó después el esquema completo de v4.
      expect(
        atLimit.error.issues[0]?.path.some(
          (segment) => typeof segment === 'number',
        ),
      ).toBe(true);
    }

    const overLimit = mapSavePayloadSchema.safeParse(
      payload(
        createEmptyMapDocumentV4({ operations: boundaryOperations(599_187) }),
      ),
    );

    expect(overLimit.success).toBe(false);

    if (!overLimit.success) {
      expect(overLimit.error.issues[0]?.path).toEqual([
        'document',
        'operations',
      ]);
    }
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

  it('entrega el payload de conversión al servicio y devuelve el mapa creado', async () => {
    const detail = {
      id: '01900000-0000-7000-8000-000000000003',
      worldId: WORLD_ID,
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
    const created: ReturnType<MapsService['convert']> = {
      status: 'created',
      map: detail,
    };
    const convert = vi.fn((): ReturnType<MapsService['convert']> => created);
    const route = createRoute(createService({ convert }));
    const payload = { worldId: WORLD_ID, id: MAP_ID, name: 'Costa v4' };

    await expect(route(IPC_CHANNELS.mapsConvert, payload)).resolves.toEqual({
      ok: true,
      data: created,
    });
    expect(convert).toHaveBeenCalledTimes(1);
    expect(convert).toHaveBeenCalledWith(payload);
  });

  it('propaga document-invalid como éxito tipado en la conversión', async () => {
    const convert = vi.fn((): ReturnType<MapsService['convert']> => ({
      status: 'document-invalid',
    }));
    const route = createRoute(createService({ convert }));

    await expect(
      route(IPC_CHANNELS.mapsConvert, {
        worldId: WORLD_ID,
        id: MAP_ID,
        name: 'Mapa',
      }),
    ).resolves.toEqual({ ok: true, data: { status: 'document-invalid' } });
    expect(convert).toHaveBeenCalledTimes(1);
  });

  it('rechaza payloads de conversión inválidos sin llamar al servicio', async () => {
    const convert = vi.fn((): ReturnType<MapsService['convert']> => ({
      status: 'not-found',
    }));
    const route = createRoute(createService({ convert }));

    for (const payload of [
      { worldId: WORLD_ID, id: MAP_ID, name: 'Mapa', description: 'extra' },
      { worldId: WORLD_ID, id: MAP_ID, name: 'Mapa', title: 'extra' },
      { worldId: 'no-uuid', id: MAP_ID, name: 'Mapa' },
      {
        worldId: '550e8400-e29b-41d4-a716-446655440000',
        id: MAP_ID,
        name: 'Mapa',
      },
      { worldId: WORLD_ID, id: 'no-uuid', name: 'Mapa' },
      {
        worldId: WORLD_ID,
        id: '550e8400-e29b-41d4-a716-446655440000',
        name: 'Mapa',
      },
      { worldId: WORLD_ID, id: MAP_ID, name: '' },
      { worldId: WORLD_ID, id: MAP_ID, name: '   ' },
      { worldId: WORLD_ID, id: MAP_ID, name: 'x'.repeat(121) },
      { worldId: WORLD_ID, id: MAP_ID, name: 'Mapa\u0000' },
      { worldId: WORLD_ID, id: MAP_ID },
      null,
    ] as const) {
      await expect(route(IPC_CHANNELS.mapsConvert, payload)).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INPUT' },
      });
    }

    expect(convert).not.toHaveBeenCalled();
  });

  it('traduce MapInputError de convert a INVALID_INPUT sin filtrar el mensaje', async () => {
    const route = createRoute(
      createService({
        convert: () => {
          throw new MapInputError('MAP_WORLD_NOT_FOUND');
        },
      }),
    );

    const result = await route(IPC_CHANNELS.mapsConvert, {
      worldId: WORLD_ID,
      id: MAP_ID,
      name: 'Mapa',
    });

    expect(result).toEqual({ ok: false, error: { code: 'INVALID_INPUT' } });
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
