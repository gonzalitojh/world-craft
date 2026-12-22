import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import { createAssetRepository } from '@/main/assets/store';
import { closeDatabase } from '@/main/db/connection';
import { generateUuidv7 } from '@/main/db/ids';
import { initializeDatabase } from '@/main/db/startup';
import { MapInputError } from '@/main/maps/errors';
import {
  createMapsService,
  createUnavailableMapsService,
} from '@/main/maps/service';
import { createMapThumbnailImporter } from '@/main/maps/thumbnail';
import {
  createEmptyMapDocument,
  serializeMapDocument,
  type MapDocument,
} from '@/shared/maps/document';
import {
  MAP_DOCUMENT_V4_BASE_BACKGROUNDS,
  MAP_DOCUMENT_V4_CANVAS_LIMITS,
  MAP_DOCUMENT_V4_LIMITS,
  MAP_DOCUMENT_V4_LAYER_IDS,
  byteLength,
  createEmptyMapDocumentV4,
  serializeMapDocumentV4Compact,
  type MapDocumentV4,
  type MapV4BaseKind,
  type MapV4CanvasPresetId,
  type MapV4Operation,
} from '@/shared/maps/document-v4';
import { createDefaultMapStyle, serializeMapStyle } from '@/shared/maps/style';
import { serializeMapBounds } from '@/shared/maps/bounds';
import { remapMapDocumentV4 } from '@/shared/maps/remap-v4';
import type { MapDetail } from '@/shared/contracts/maps';
import { createTestDatabase, type TempDatabase } from '../helpers/temp-db';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const DELETED_WORLD_ID = '01900000-0000-7000-8000-000000000002';

/**
 * Recorta el detalle al documento v3.
 *
 * El contrato admite v3 y v4; esta suite verifica por separado el flujo v3 y
 * el v4.
 */
function v3Document(detail: MapDetail | null): MapDocument | null {
  const document = detail?.document ?? null;

  return document !== null && document.version === 3 ? document : null;
}

/** Recorta el detalle al documento v4. */
function v4Document(detail: MapDetail | null): MapDocumentV4 | null {
  const document = detail?.document ?? null;

  return document !== null && document.version === 4 ? document : null;
}

/** Comprueba el código de un `MapInputError` lanzado por el servicio. */
function expectMapInputError(operation: () => unknown, code: string): void {
  try {
    operation();
  } catch (error) {
    expect(error).toBeInstanceOf(MapInputError);
    expect(error).toMatchObject({ code });

    return;
  }

  throw new Error(`Se esperaba MapInputError ${code}.`);
}

interface StoredMapRow {
  readonly document: string;
  readonly style: string;
  readonly bounds: string | null;
  readonly revision: number;
  readonly feature_count: number;
  readonly updated_at: number;
  readonly thumbnail_asset_id: string | null;
}

function readStoredMap(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  id: string,
): StoredMapRow | undefined {
  if (fixture.database.status !== 'ready') {
    return undefined;
  }

  return fixture.database.client.sqlite
    .prepare(
      'SELECT document, style, bounds, revision, feature_count, updated_at, thumbnail_asset_id FROM maps WHERE id = ?',
    )
    .get(id) as StoredMapRow | undefined;
}

const V4_OPERATIONS: readonly MapV4Operation[] = [
  {
    kind: 'brush',
    id: 'brush-1',
    layerId: 'water',
    seed: 42,
    points: [
      { x: 10, y: 20 },
      { x: 11, y: 21 },
    ],
    size: 24,
    opacity: 0.8,
    roughness: 0.3,
    density: 0.5,
    color: '#aabbcc',
    variant: 2,
  },
  {
    kind: 'stamp',
    id: 'stamp-1',
    layerId: 'vegetation',
    seed: 7,
    stamp: 'forest',
    x: 300,
    y: 200,
    size: 120,
    rotation: 0.25,
    variant: 3,
  },
  {
    kind: 'path',
    id: 'path-1',
    layerId: 'routes',
    seed: 11,
    points: [
      { x: 100, y: 100 },
      { x: 120, y: 130 },
    ],
    width: 6,
    color: '#8c6d2f',
    rank: 'primary',
  },
  {
    kind: 'label',
    id: 'label-1',
    layerId: 'annotations',
    seed: 13,
    text: 'Puerto Viejo',
    x: 400,
    y: 300,
    size: 20,
    color: '#222723',
    role: 'label',
    halo: '#fbfaf7',
  },
];

interface FixtureOptions {
  readonly generateId?: () => string;
}

async function createFixture(options: FixtureOptions = {}): Promise<{
  test: TempDatabase;
  service: ReturnType<typeof createMapsService>;
  database: Awaited<ReturnType<typeof initializeDatabase>>;
  close(): Promise<void>;
}> {
  const test = await createTestDatabase();
  const startup = await initializeDatabase({
    userDataDir: test.userDataDir,
    migrationsDir: test.migrationsDir,
  });

  if (startup.status !== 'ready') {
    throw new Error(`No se pudo preparar la base: ${startup.status}`);
  }

  const sqlite = startup.client.sqlite;

  sqlite
    .prepare(
      `INSERT INTO worlds (id, name, slug, genres, status, language, settings, created_at, updated_at)
       VALUES (?, ?, ?, '[]', 'active', 'es', '{}', ?, ?)`,
    )
    .run(WORLD_ID, 'Las Mareas Grises', 'las-mareas-grises', 1, 1);
  sqlite
    .prepare(
      `INSERT INTO worlds (id, name, slug, genres, status, language, settings, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, '[]', 'active', 'es', '{}', ?, ?, ?)`,
    )
    .run(DELETED_WORLD_ID, 'Mundo en papelera', 'mundo-en-papelera', 1, 1, 1);

  let clock = 1_760_000_000_000;
  const now = (): number => (clock += 1_000);

  const service = createMapsService({
    database: startup.client.orm,
    sqlite,
    now,
    ...(options.generateId === undefined
      ? {}
      : { generateId: options.generateId }),
    thumbnailImporter: {
      import: async () => ({ id: 'fake-asset', width: 960, height: 540 }),
    },
  });

  return {
    test,
    service,
    database: startup,
    close: async () => {
      closeDatabase(sqlite);
      await test.cleanup();
    },
  };
}

function featureDocument() {
  return {
    ...createEmptyMapDocument(),
    features: [
      {
        id: 'feature-1',
        layerId: 'places',
        geometry: {
          type: 'Point' as const,
          coordinates: [3, 4] as const,
        },
        properties: { nombre: 'Faro' },
      },
    ],
  };
}

describe('servicio de mapas', () => {
  it('crea, lista con cursor, lee y edita metadatos', async () => {
    const fixture = await createFixture();

    try {
      const first = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Costa norte',
        description: 'La costa',
      });
      const second = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Costa sur',
      });
      const third = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Interior',
      });

      expect(first.status).toBe('created');
      expect(second.status).toBe('created');
      expect(third.status).toBe('created');

      if (
        first.status !== 'created' ||
        second.status !== 'created' ||
        third.status !== 'created'
      ) {
        return;
      }

      expect(first.map.document?.layers.map((layer) => layer.id)).toEqual([
        'regions',
        'paths',
        'places',
      ]);
      expect(first.map.revision).toBe(1);
      expect(first.map.featureCount).toBe(0);

      const page1 = fixture.service.list({ worldId: WORLD_ID, limit: 2 });

      expect(page1.available).toBe(true);
      expect(page1.items.map((item) => item.name)).toEqual([
        'Interior',
        'Costa sur',
      ]);
      expect(page1.nextCursor).not.toBeNull();

      const page2 = fixture.service.list({
        worldId: WORLD_ID,
        limit: 2,
        cursor: page1.nextCursor ?? undefined,
      });

      expect(page2.items.map((item) => item.name)).toEqual(['Costa norte']);
      expect(page2.nextCursor).toBeNull();

      const detail = fixture.service.get({
        worldId: WORLD_ID,
        id: first.map.id,
      });

      expect(detail?.name).toBe('Costa norte');
      expect(detail?.layerCount).toBe(3);
      expect(detail?.documentError).toBeNull();
      expect(detail?.style).toEqual(createDefaultMapStyle());
      expect(detail?.bounds).toBeNull();

      const renamed = fixture.service.update({
        worldId: WORLD_ID,
        id: first.map.id,
        name: 'Costa norte',
        description: 'Nueva descripción',
      });

      expect(renamed.status).toBe('updated');

      if (renamed.status === 'updated') {
        expect(renamed.map.description).toBe('Nueva descripción');
        expect(renamed.map.revision).toBe(1);
      }

      expect(
        fixture.service.update({
          worldId: WORLD_ID,
          id: first.map.id,
          name: 'Costa sur',
        }),
      ).toEqual({ status: 'name-taken' });
    } finally {
      await fixture.close();
    }
  });

  it('rechaza duplicar un mapa con el mismo nombre del origen', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Costa',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      expect(
        fixture.service.duplicate({
          worldId: WORLD_ID,
          id: created.map.id,
          name: 'Costa',
        }),
      ).toEqual({ status: 'name-taken' });

      expect(
        fixture.database.client.sqlite
          .prepare('SELECT count(*) AS total FROM maps WHERE world_id = ?')
          .get(WORLD_ID),
      ).toEqual({ total: 1 });
    } finally {
      await fixture.close();
    }
  });

  it('duplica con IDs nuevos y guarda con conflicto de revisión sin sobrescribir', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa original',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      const document = featureDocument();
      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document,
        style: createDefaultMapStyle(),
        bounds: {
          west: -1,
          south: -1,
          east: 1,
          north: 1,
          zoom: 3,
        },
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');

      if (saved.status !== 'saved') {
        return;
      }

      expect(saved.map.revision).toBe(2);
      expect(saved.map.featureCount).toBe(1);
      expect(saved.map.bounds).toEqual({
        west: -1,
        south: -1,
        east: 1,
        north: 1,
        zoom: 3,
      });

      const stale = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document: createEmptyMapDocument(),
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(stale).toEqual({ status: 'conflict', revision: 2 });

      const after = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      expect(after?.featureCount).toBe(1);
      expect(v3Document(after)?.features[0]?.id).toBe('feature-1');

      const duplicated = fixture.service.duplicate({
        worldId: WORLD_ID,
        id: created.map.id,
        name: 'Copia',
      });

      expect(duplicated.status).toBe('duplicated');

      if (duplicated.status !== 'duplicated') {
        return;
      }

      expect(duplicated.map.revision).toBe(1);
      expect(duplicated.map.featureCount).toBe(1);
      expect(duplicated.map.thumbnailAssetId).toBeNull();
      expect(duplicated.map.document?.layers[0]?.id).not.toBe('regions');
      expect(v3Document(duplicated.map)?.features[0]?.id).not.toBe('feature-1');
      expect(v3Document(duplicated.map)?.features[0]?.geometry).toEqual(
        document.features[0]?.geometry,
      );

      expect(
        fixture.service.remove({ worldId: WORLD_ID, id: duplicated.map.id }),
      ).toEqual({ status: 'deleted' });
      expect(
        fixture.service.get({ worldId: WORLD_ID, id: duplicated.map.id }),
      ).toBeNull();
      expect(
        fixture.service.get({ worldId: WORLD_ID, id: created.map.id })?.name,
      ).toBe('Mapa original');
    } finally {
      await fixture.close();
    }
  });

  it('no rompe la lectura con un documento inválido y respeta mundos en papelera', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa corrupto',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      if (fixture.database.status === 'ready') {
        fixture.database.client.sqlite
          .prepare('UPDATE maps SET document = ? WHERE id = ?')
          .run('{"format":"otro"}', created.map.id);
      }

      const detail = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      expect(detail?.document).toBeNull();
      expect(detail?.documentError).toBe('MAP_DOCUMENT_INVALID');
      expect(detail?.style).toEqual(createDefaultMapStyle());

      expect(fixture.service.list({ worldId: DELETED_WORLD_ID })).toEqual({
        items: [],
        nextCursor: null,
        available: true,
      });
      expect(
        fixture.service.create({
          worldId: DELETED_WORLD_ID,
          name: 'No debe crearse',
        }),
      ).toEqual({ status: 'not-found' });
    } finally {
      await fixture.close();
    }
  });

  it('lee un documento v1 como v3, guarda v3 y conserva locked y style al duplicar', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa heredado',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      const v1Document = JSON.stringify({
        format: 'world-craft-map',
        version: 1,
        layers: [
          { id: 'regions', name: 'Regiones', kind: 'region', visible: true },
          { id: 'places', name: 'Lugares', kind: 'place', visible: true },
        ],
        features: [
          {
            id: 'faro',
            layerId: 'places',
            geometry: { type: 'Point', coordinates: [3, 4] },
            properties: { nombre: 'Faro' },
          },
        ],
      });
      const v1Style = JSON.stringify({
        format: 'world-craft-map-style',
        version: 1,
        background: null,
        region: { color: null, strokeWidth: 1.5, opacity: 0.35 },
        path: { color: null, strokeWidth: 2, opacity: 0.9 },
        place: { color: 'ochre', strokeWidth: 2, opacity: 1 },
      });

      fixture.database.client.sqlite
        .prepare('UPDATE maps SET document = ?, style = ? WHERE id = ?')
        .run(v1Document, v1Style, created.map.id);

      const read = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });
      const readV3 = v3Document(read);

      expect(readV3?.version).toBe(3);
      expect(readV3?.layers.map((layer) => layer.kind)).toEqual([
        'region',
        'point',
      ]);
      expect(readV3?.layers.every((layer) => !layer.locked)).toBe(true);
      expect(read?.style.version).toBe(3);
      expect(read?.style.point).toEqual({
        fill: 'ochre',
        stroke: 'ochre',
        width: 2,
        opacity: 1,
      });

      const stored = fixture.database.client.sqlite
        .prepare('SELECT document FROM maps WHERE id = ?')
        .get(created.map.id) as { document: string } | undefined;

      expect(JSON.parse(stored?.document ?? '{}').version).toBe(1);

      const document = {
        ...(readV3 ?? createEmptyMapDocument()),
        layers: (readV3?.layers ?? []).map((layer, index) =>
          index === 0
            ? {
                ...layer,
                locked: true,
                style: {
                  fill: 'danger' as const,
                  stroke: null,
                  width: 4,
                  opacity: null,
                },
              }
            : layer,
        ),
      };
      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document,
        style: read?.style ?? createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');

      const persisted = fixture.database.client.sqlite
        .prepare('SELECT document, style FROM maps WHERE id = ?')
        .get(created.map.id) as { document: string; style: string } | undefined;

      expect(JSON.parse(persisted?.document ?? '{}').version).toBe(3);
      expect(JSON.parse(persisted?.style ?? '{}').version).toBe(3);

      const duplicated = fixture.service.duplicate({
        worldId: WORLD_ID,
        id: created.map.id,
        name: 'Copia heredada',
      });

      expect(duplicated.status).toBe('duplicated');

      if (duplicated.status !== 'duplicated') {
        return;
      }

      const sourceLayer = (readV3?.layers ?? [])[0];
      const duplicateLayer = v3Document(duplicated.map)?.layers[0];

      expect(duplicateLayer?.locked).toBe(true);
      expect(duplicateLayer?.style).toEqual({
        fill: 'danger',
        stroke: null,
        width: 4,
        opacity: null,
      });
      expect(sourceLayer?.id).not.toBe(duplicateLayer?.id);
    } finally {
      await fixture.close();
    }
  });

  it('rechaza documentos, estilos y revisiones inválidas', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Validación',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      expect(() =>
        fixture.service.save({
          worldId: WORLD_ID,
          id: created.map.id,
          document: { format: 'otro' } as never,
          style: createDefaultMapStyle(),
          bounds: null,
          baseRevision: 1,
        }),
      ).toThrow(MapInputError);

      expect(() =>
        fixture.service.save({
          worldId: WORLD_ID,
          id: created.map.id,
          document: createEmptyMapDocument(),
          style: { ...createDefaultMapStyle(), background: 'white' } as never,
          bounds: null,
          baseRevision: 1,
        }),
      ).toThrow(MapInputError);

      expect(() =>
        fixture.service.save({
          worldId: WORLD_ID,
          id: created.map.id,
          document: createEmptyMapDocument(),
          style: createDefaultMapStyle(),
          bounds: { west: 10, south: 0, east: -10, north: 1, zoom: null },
          baseRevision: 1,
        }),
      ).toThrow(MapInputError);
    } finally {
      await fixture.close();
    }
  });

  it('crea un mapa v4 con seis capas, estilo por defecto y bounds nulo', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4',
        description: 'Lienzo v4',
        documentVersion: 4,
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      expect(created.map.document?.version).toBe(4);
      expect(created.map.layerCount).toBe(6);
      expect(created.map.featureCount).toBe(0);
      expect(created.map.revision).toBe(1);
      expect(created.map.style).toEqual(createDefaultMapStyle());
      expect(created.map.bounds).toBeNull();

      const detail = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      expect(detail?.layerCount).toBe(6);
      expect(v4Document(detail)?.layers.map((layer) => layer.id)).toEqual(
        MAP_DOCUMENT_V4_LAYER_IDS,
      );
      expect(v4Document(detail)?.operations).toEqual([]);

      const stored = readStoredMap(fixture, created.map.id);

      expect(JSON.parse(stored?.document ?? '{}').version).toBe(4);
      // v4 se guarda compacto para respetar el límite de 8 MiB.
      expect(stored?.document).toBe(
        JSON.stringify(JSON.parse(stored?.document ?? '{}')),
      );
      expect(stored?.bounds).toBeNull();
      expect(stored?.feature_count).toBe(0);

      // Los payloads sin versión siguen creando v3.
      const legacy = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v3',
      });

      expect(legacy.status).toBe('created');

      if (legacy.status === 'created') {
        expect(legacy.map.document?.version).toBe(3);
        expect(legacy.map.layerCount).toBe(3);
      }
    } finally {
      await fixture.close();
    }
  });

  it('crea un mapa v4 con canvas de preset y fondo de tierra por defecto', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 con preset',
        documentVersion: 4,
        canvas: { preset: '1024x576' },
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      const detail = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });
      const document = v4Document(detail);

      expect(document?.canvas).toEqual({
        width: 1_024,
        height: 576,
        background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.land,
        metersPerPixel: 1,
      });
      expect(document?.layers.map((layer) => layer.id)).toEqual(
        MAP_DOCUMENT_V4_LAYER_IDS,
      );
      expect(document?.operations).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('crea un mapa v4 con dimensiones de canvas personalizadas', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 a medida',
        documentVersion: 4,
        canvas: { width: 640, height: 480 },
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      const detail = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });
      const document = v4Document(detail);

      expect(document?.canvas.width).toBe(640);
      expect(document?.canvas.height).toBe(480);
      expect(document?.layers.map((layer) => layer.id)).toEqual(
        MAP_DOCUMENT_V4_LAYER_IDS,
      );
    } finally {
      await fixture.close();
    }
  });

  it('crea un mapa v4 con base marina, su fondo y el orden de capas de mar', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 marino',
        documentVersion: 4,
        base: 'sea',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      const detail = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });
      const document = v4Document(detail);

      expect(document?.canvas.background).toBe(
        MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
      );
      expect(document?.layers[0]?.id).toBe('water');
      expect(document?.layers[1]?.id).toBe('terrain');
      expect(document?.layers.map((layer) => layer.id)).toEqual([
        'water',
        'terrain',
        ...MAP_DOCUMENT_V4_LAYER_IDS.slice(2),
      ]);
      // El mar solo cambia fondo y orden: no materializa operaciones.
      expect(document?.operations).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('rechaza canvas y base inválidos al crear un v4 sin crear filas', async () => {
    const fixture = await createFixture();

    try {
      const limits = MAP_DOCUMENT_V4_CANVAS_LIMITS;
      const invalidCanvases = [
        { width: limits.minWidth - 1, height: 480 },
        { width: 640, height: limits.maxHeight + 1 },
        { width: 640.5, height: 480 },
        { preset: '9999x9999' as MapV4CanvasPresetId },
      ];

      for (const canvas of invalidCanvases) {
        expectMapInputError(
          () =>
            fixture.service.create({
              worldId: WORLD_ID,
              name: 'Canvas inválido',
              documentVersion: 4,
              canvas,
            }),
          'MAP_CANVAS_INVALID',
        );
      }

      expectMapInputError(
        () =>
          fixture.service.create({
            worldId: WORLD_ID,
            name: 'Base inválida',
            documentVersion: 4,
            base: 'mountain' as MapV4BaseKind,
          }),
        'MAP_BASE_INVALID',
      );

      expect(fixture.service.list({ worldId: WORLD_ID }).items).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('ignora canvas y base inválidos al crear un documento v3', async () => {
    const fixture = await createFixture();

    try {
      const explicitV3 = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v3 explícito',
        documentVersion: 3,
        canvas: {
          width: MAP_DOCUMENT_V4_CANVAS_LIMITS.minWidth - 1,
          height: 10,
        },
        base: 'mountain' as MapV4BaseKind,
      });
      const legacyV3 = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v3 sin versión',
        canvas: { preset: '9999x9999' as MapV4CanvasPresetId },
        base: 'mountain' as MapV4BaseKind,
      });

      expect(explicitV3.status).toBe('created');
      expect(legacyV3.status).toBe('created');

      if (explicitV3.status === 'created') {
        expect(
          v3Document(explicitV3.map)?.layers.map((layer) => layer.id),
        ).toEqual(['regions', 'paths', 'places']);
      }

      if (legacyV3.status === 'created') {
        expect(legacyV3.map.document?.version).toBe(3);
      }
    } finally {
      await fixture.close();
    }
  });

  it('editar metadatos de un v4 no altera el canvas personalizado', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 personalizado',
        documentVersion: 4,
        canvas: { width: 640, height: 480 },
        base: 'sea',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      const updated = fixture.service.update({
        worldId: WORLD_ID,
        id: created.map.id,
        name: 'Mapa v4 renombrado',
        description: 'Otro texto',
      });

      expect(updated.status).toBe('updated');

      if (updated.status !== 'updated') {
        return;
      }

      expect(v4Document(updated.map)?.canvas).toEqual(
        v4Document(created.map)?.canvas,
      );

      const reread = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      expect(reread?.name).toBe('Mapa v4 renombrado');
      expect(v4Document(reread)?.canvas).toEqual({
        width: 640,
        height: 480,
        background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
        metersPerPixel: 1,
      });
    } finally {
      await fixture.close();
    }
  });

  it('guarda un mapa v4 con operaciones, conteo de elementos y JSON compacto', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 guardado',
        documentVersion: 4,
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      const document = createEmptyMapDocumentV4({
        operations: V4_OPERATIONS,
      });
      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document,
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');

      if (saved.status !== 'saved') {
        return;
      }

      expect(saved.map.revision).toBe(2);
      expect(saved.map.featureCount).toBe(4);
      expect(saved.map.bounds).toBeNull();
      expect(v4Document(saved.map)).toEqual(document);

      const stored = readStoredMap(fixture, created.map.id);

      expect(JSON.parse(stored?.document ?? '{}').version).toBe(4);
      expect(stored?.document).toBe(
        JSON.stringify(JSON.parse(stored?.document ?? '{}')),
      );
      expect(stored?.feature_count).toBe(4);
      expect(stored?.bounds).toBeNull();

      const read = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      expect(v4Document(read)).toEqual(document);
      expect(read?.featureCount).toBe(4);
      expect(read?.layerCount).toBe(6);
    } finally {
      await fixture.close();
    }
  });

  it('guarda un mapa v4 con capas permutadas y conserva orden y revisión', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 ordenado',
        documentVersion: 4,
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      const layerIds = [
        'annotations',
        'terrain',
        'routes',
        'water',
        'vegetation',
        'relief',
      ] as const;
      const document = createEmptyMapDocumentV4({
        layers: layerIds.map((id) => ({
          id,
          visible: id !== 'water',
          locked: id === 'routes',
          opacity: id === 'relief' ? 0.5 : 1,
        })),
      });
      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document,
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');

      if (saved.status !== 'saved') {
        return;
      }

      expect(saved.map.revision).toBe(2);
      expect(v4Document(saved.map)?.layers.map((layer) => layer.id)).toEqual([
        ...layerIds,
      ]);

      // Una segunda escritura sobre la revisión anterior choca sin sobrescribir.
      const conflict = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document: createEmptyMapDocumentV4(),
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(conflict).toEqual({ status: 'conflict', revision: 2 });

      const read = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      expect(v4Document(read)?.layers.map((layer) => layer.id)).toEqual([
        ...layerIds,
      ]);
      expect(read?.revision).toBe(2);
    } finally {
      await fixture.close();
    }
  });

  it('rechaza bounds no nulo en v4 sin tocar la fila', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 sin bounds',
        documentVersion: 4,
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      const before = readStoredMap(fixture, created.map.id);

      expectMapInputError(
        () =>
          fixture.service.save({
            worldId: WORLD_ID,
            id: created.map.id,
            document: createEmptyMapDocumentV4(),
            style: createDefaultMapStyle(),
            bounds: { west: -1, south: -1, east: 1, north: 1, zoom: 2 },
            baseRevision: 1,
          }),
        'MAP_BOUNDS_INVALID',
      );

      expect(readStoredMap(fixture, created.map.id)).toEqual(before);
      expect(
        fixture.service.get({ worldId: WORLD_ID, id: created.map.id })
          ?.revision,
      ).toBe(1);
    } finally {
      await fixture.close();
    }
  });

  it('rechaza cambiar la versión del documento sin consumir revisión', async () => {
    const fixture = await createFixture();

    try {
      const legacy = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v3 almacenado',
      });
      const modern = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 almacenado',
        documentVersion: 4,
      });

      expect(legacy.status).toBe('created');
      expect(modern.status).toBe('created');

      if (legacy.status !== 'created' || modern.status !== 'created') {
        return;
      }

      const legacyBefore = readStoredMap(fixture, legacy.map.id);

      expectMapInputError(
        () =>
          fixture.service.save({
            worldId: WORLD_ID,
            id: legacy.map.id,
            document: createEmptyMapDocumentV4(),
            style: createDefaultMapStyle(),
            bounds: null,
            baseRevision: 1,
          }),
        'MAP_DOCUMENT_VERSION_MISMATCH',
      );

      expect(readStoredMap(fixture, legacy.map.id)).toEqual(legacyBefore);
      expect(
        fixture.service.get({ worldId: WORLD_ID, id: legacy.map.id })?.revision,
      ).toBe(1);
      expect(
        v3Document(
          fixture.service.get({ worldId: WORLD_ID, id: legacy.map.id }),
        )?.version,
      ).toBe(3);

      const modernBefore = readStoredMap(fixture, modern.map.id);

      expectMapInputError(
        () =>
          fixture.service.save({
            worldId: WORLD_ID,
            id: modern.map.id,
            document: createEmptyMapDocument(),
            style: createDefaultMapStyle(),
            bounds: null,
            baseRevision: 1,
          }),
        'MAP_DOCUMENT_VERSION_MISMATCH',
      );

      expect(readStoredMap(fixture, modern.map.id)).toEqual(modernBefore);
      expect(
        v4Document(
          fixture.service.get({ worldId: WORLD_ID, id: modern.map.id }),
        )?.version,
      ).toBe(4);
    } finally {
      await fixture.close();
    }
  });

  it('prioriza el conflicto de revisión sobre el cambio de versión', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa con conflicto',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      const before = readStoredMap(fixture, created.map.id);

      expect(
        fixture.service.save({
          worldId: WORLD_ID,
          id: created.map.id,
          document: createEmptyMapDocumentV4(),
          style: createDefaultMapStyle(),
          bounds: null,
          baseRevision: 2,
        }),
      ).toEqual({ status: 'conflict', revision: 1 });
      expect(readStoredMap(fixture, created.map.id)).toEqual(before);
    } finally {
      await fixture.close();
    }
  });

  it('no sobrescribe un documento almacenado ilegible', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa ilegible',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      // JSON válido que no es un documento interpretable (sin versión).
      fixture.database.client.sqlite
        .prepare('UPDATE maps SET document = ? WHERE id = ?')
        .run('{"format":"otro"}', created.map.id);

      const unknown = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      expect(unknown?.document).toBeNull();
      expect(unknown?.documentError).toBe('MAP_DOCUMENT_INVALID');

      const unknownBefore = readStoredMap(fixture, created.map.id);

      expectMapInputError(
        () =>
          fixture.service.save({
            worldId: WORLD_ID,
            id: created.map.id,
            document: createEmptyMapDocument(),
            style: createDefaultMapStyle(),
            bounds: null,
            baseRevision: 1,
          }),
        'MAP_DOCUMENT_INVALID',
      );

      expect(readStoredMap(fixture, created.map.id)).toEqual(unknownBefore);

      // Corrupción en disco que esquiva el CHECK de la base: el servicio
      // tampoco la sobrescribe.
      fixture.database.client.sqlite.pragma('ignore_check_constraints = ON');
      fixture.database.client.sqlite
        .prepare('UPDATE maps SET document = ? WHERE id = ?')
        .run('{no-json', created.map.id);
      fixture.database.client.sqlite.pragma('ignore_check_constraints = OFF');

      const broken = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      expect(broken?.document).toBeNull();
      expect(broken?.documentError).toBe('MAP_DOCUMENT_INVALID_JSON');

      const brokenBefore = readStoredMap(fixture, created.map.id);

      expectMapInputError(
        () =>
          fixture.service.save({
            worldId: WORLD_ID,
            id: created.map.id,
            document: createEmptyMapDocument(),
            style: createDefaultMapStyle(),
            bounds: null,
            baseRevision: 1,
          }),
        'MAP_DOCUMENT_INVALID',
      );

      expect(readStoredMap(fixture, created.map.id)).toEqual(brokenBefore);
    } finally {
      await fixture.close();
    }
  });

  it('lee un documento v2 como v3 y lo guarda como v3', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v2',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      fixture.database.client.sqlite
        .prepare('UPDATE maps SET document = ? WHERE id = ?')
        .run(
          JSON.stringify({ ...createEmptyMapDocument(), version: 2 }),
          created.map.id,
        );

      const read = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      expect(read?.documentError).toBeNull();
      expect(v3Document(read)?.version).toBe(3);

      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document: v3Document(read) ?? createEmptyMapDocument(),
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');
      expect(
        JSON.parse(readStoredMap(fixture, created.map.id)?.document ?? '{}')
          .version,
      ).toBe(3);
    } finally {
      await fixture.close();
    }
  });

  it('duplica un mapa v4 con IDs nuevos y sin mutar el origen', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 original',
        documentVersion: 4,
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      const document = createEmptyMapDocumentV4({
        operations: V4_OPERATIONS,
      });
      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document,
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');

      const duplicated = fixture.service.duplicate({
        worldId: WORLD_ID,
        id: created.map.id,
        name: 'Copia v4',
      });

      expect(duplicated.status).toBe('duplicated');

      if (duplicated.status !== 'duplicated') {
        return;
      }

      const source = v4Document(
        fixture.service.get({ worldId: WORLD_ID, id: created.map.id }),
      );
      const copy = v4Document(duplicated.map);

      expect(source).not.toBeNull();
      expect(copy).not.toBeNull();

      if (source === null || copy === null) {
        return;
      }

      const sourceIds = source.operations.map((operation) => operation.id);
      const copyIds = copy.operations.map((operation) => operation.id);

      expect(sourceIds).toEqual(['brush-1', 'stamp-1', 'path-1', 'label-1']);
      expect(copyIds).toHaveLength(4);
      expect(new Set(copyIds).size).toBe(4);
      expect(copyIds.some((id) => sourceIds.includes(id))).toBe(false);

      // El orden, las semillas, el canvas, las capas y los detalles se copian.
      expect(copy.canvas).toEqual(source.canvas);
      expect(copy.layers).toEqual(source.layers);
      expect(copy.operations.map((operation) => operation.seed)).toEqual(
        source.operations.map((operation) => operation.seed),
      );
      expect(copy.operations[0]).toMatchObject({
        color: '#aabbcc',
        points: [
          { x: 10, y: 20 },
          { x: 11, y: 21 },
        ],
      });
      expect(copy.operations[3]).toMatchObject({
        text: 'Puerto Viejo',
        halo: '#fbfaf7',
      });

      expect(duplicated.map.revision).toBe(1);
      expect(duplicated.map.featureCount).toBe(4);
      expect(duplicated.map.bounds).toBeNull();
      expect(
        fixture.service.get({ worldId: WORLD_ID, id: created.map.id })
          ?.revision,
      ).toBe(2);
      expect(
        v4Document(
          fixture.service.get({ worldId: WORLD_ID, id: created.map.id }),
        )?.operations.map((operation) => operation.id),
      ).toEqual(sourceIds);
    } finally {
      await fixture.close();
    }
  });

  it('duplica un mapa v4 con bounds almacenado y fuerza bounds nulo sin tocar el origen', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 con bounds',
        documentVersion: 4,
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document: createEmptyMapDocumentV4({ operations: V4_OPERATIONS }),
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');

      // El servicio nunca escribe bounds en v4; se simula una fila heredada o
      // manipulada con el patrón de SQL directo que ya usa esta suite.
      const bounds = { west: -1, south: -1, east: 1, north: 1, zoom: 3 };
      fixture.database.client.sqlite
        .prepare('UPDATE maps SET bounds = ? WHERE id = ?')
        .run(serializeMapBounds(bounds), created.map.id);

      const sourceBefore = readStoredMap(fixture, created.map.id);

      expect(sourceBefore?.bounds).toBe(serializeMapBounds(bounds));
      expect(
        fixture.service.get({ worldId: WORLD_ID, id: created.map.id })?.bounds,
      ).toEqual(bounds);

      const duplicated = fixture.service.duplicate({
        worldId: WORLD_ID,
        id: created.map.id,
        name: 'Copia v4 sin bounds',
      });

      expect(duplicated.status).toBe('duplicated');

      if (duplicated.status !== 'duplicated') {
        return;
      }

      // v4 fuerza bounds null en el duplicado y el origen queda intacto.
      expect(duplicated.map.bounds).toBeNull();
      expect(readStoredMap(fixture, duplicated.map.id)?.bounds).toBeNull();
      expect(v4Document(duplicated.map)?.operations).toHaveLength(4);
      expect(readStoredMap(fixture, created.map.id)).toEqual(sourceBefore);
    } finally {
      await fixture.close();
    }
  });

  it('rechaza duplicar un v4 que supera 8 MiB tras remapear los IDs sin crear fila', async () => {
    const fixture = await createFixture();

    try {
      // Fixture determinista y barato: 19.900 anotaciones con el texto máximo
      // y 100 trazos de 400 puntos. El compacto del origen ronda 8,10 MB
      // (válido, por debajo de 8 MiB); remapear 20.000 IDs cortos a UUIDv7 de
      // 36 caracteres añade ~0,64 MB y lo empuja por encima del límite.
      const operations: MapV4Operation[] = [
        ...Array.from({ length: 19_900 }, (_, index): MapV4Operation => ({
          kind: 'label',
          id: `l${index.toString(36)}`,
          layerId: 'annotations',
          seed: 1,
          text: 'x'.repeat(MAP_DOCUMENT_V4_LIMITS.maxTextLength),
          x: 0,
          y: 0,
          size: 1,
          color: '#000000',
          role: 'label',
          halo: null,
        })),
        ...Array.from({ length: 100 }, (_, index): MapV4Operation => ({
          kind: 'brush',
          id: `b${index.toString(36)}`,
          layerId: 'terrain',
          seed: 1,
          points: Array.from({ length: 400 }, () => ({ x: 0, y: 0 })),
          size: 24,
          opacity: 0.8,
          roughness: 0.3,
          density: 0.5,
          color: '#aabbcc',
          variant: 0,
        })),
      ];
      const document = createEmptyMapDocumentV4({ operations });
      const sourceBytes = byteLength(serializeMapDocumentV4Compact(document));
      const remappedBytes = byteLength(
        serializeMapDocumentV4Compact(
          remapMapDocumentV4(document, generateUuidv7).document,
        ),
      );

      expect(sourceBytes).toBeLessThanOrEqual(MAP_DOCUMENT_V4_LIMITS.maxBytes);
      expect(remappedBytes).toBeGreaterThan(MAP_DOCUMENT_V4_LIMITS.maxBytes);

      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4 al límite',
        documentVersion: 4,
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document,
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');

      const sqlite = fixture.database.client.sqlite;
      const countMaps = (): number => {
        const row = sqlite
          .prepare('SELECT count(*) AS total FROM maps WHERE world_id = ?')
          .get(WORLD_ID) as { total: number };

        return row.total;
      };
      const before = readStoredMap(fixture, created.map.id);
      const countBefore = countMaps();

      expectMapInputError(
        () =>
          fixture.service.duplicate({
            worldId: WORLD_ID,
            id: created.map.id,
            name: 'Copia fuera de límite',
          }),
        'MAP_DOCUMENT_INVALID',
      );

      expect(countMaps()).toBe(countBefore);
      expect(readStoredMap(fixture, created.map.id)).toEqual(before);
    } finally {
      await fixture.close();
    }
  });

  it('convierte un generador de IDs repetido en MAP_DOCUMENT_INVALID al duplicar', async () => {
    const mapId = '01900000-0000-7000-8000-0000000000aa';
    const repeatedId = '01900000-0000-7000-8000-0000000000bb';
    let calls = 0;
    const fixture = await createFixture({
      generateId: () => (calls++ === 0 ? mapId : repeatedId),
    });

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa con generador repetido',
        documentVersion: 4,
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      expect(created.map.id).toBe(mapId);

      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document: createEmptyMapDocumentV4({ operations: V4_OPERATIONS }),
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');

      const sqlite = fixture.database.client.sqlite;
      const countMaps = (): number => {
        const row = sqlite
          .prepare('SELECT count(*) AS total FROM maps WHERE world_id = ?')
          .get(WORLD_ID) as { total: number };

        return row.total;
      };
      const countBefore = countMaps();

      expectMapInputError(
        () =>
          fixture.service.duplicate({
            worldId: WORLD_ID,
            id: created.map.id,
            name: 'Copia con generador repetido',
          }),
        'MAP_DOCUMENT_INVALID',
      );

      expect(countMaps()).toBe(countBefore);
    } finally {
      await fixture.close();
    }
  });

  it('devuelve document-invalid si el conversor lanza al convertir un v3 válido', async () => {
    const mapId = '01900000-0000-7000-8000-0000000000cc';
    let calls = 0;
    const fixture = await createFixture({
      generateId: () => {
        calls += 1;
        // El primer ID es la fila del origen; el conversor pide el de la
        // primera operación y encuentra un generador roto.
        if (calls > 1) {
          throw new Error('Generador de IDs roto.');
        }

        return mapId;
      },
    });

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Origen con generador roto',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      expect(created.map.id).toBe(mapId);

      const document: MapDocument = {
        ...createEmptyMapDocument(),
        features: [
          {
            id: 'feature-1',
            layerId: 'places',
            geometry: { type: 'Point', coordinates: [3, 4] },
            properties: {},
          },
          {
            id: 'feature-2',
            layerId: 'paths',
            geometry: {
              type: 'LineString',
              coordinates: [
                [3, 4],
                [5, 6],
              ],
            },
            properties: {},
          },
        ],
      };
      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: created.map.id,
        document,
        style: createDefaultMapStyle(),
        bounds: null,
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');

      if (saved.status !== 'saved') {
        return;
      }

      const sqlite = fixture.database.client.sqlite;
      const countMaps = (): number => {
        const row = sqlite
          .prepare('SELECT count(*) AS total FROM maps WHERE world_id = ?')
          .get(WORLD_ID) as { total: number };

        return row.total;
      };
      const countBefore = countMaps();
      const sourceBefore = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });
      const sourceRowBefore = readStoredMap(fixture, created.map.id);

      expect(
        fixture.service.convert({
          worldId: WORLD_ID,
          id: created.map.id,
          name: 'Convertida con generador roto',
        }),
      ).toEqual({ status: 'document-invalid' });
      expect(calls).toBe(2);

      expect(countMaps()).toBe(countBefore);
      expect(
        fixture.service.get({ worldId: WORLD_ID, id: created.map.id }),
      ).toEqual(sourceBefore);
      expect(readStoredMap(fixture, created.map.id)).toEqual(sourceRowBefore);
    } finally {
      await fixture.close();
    }
  });

  it('convierte un mapa v3 en un v4 nuevo sin modificar el origen', async () => {
    const fixture = await createFixture();

    try {
      const original = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Costa original',
        description: 'Descripción del origen',
      });

      expect(original.status).toBe('created');

      if (original.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      const sqlite = fixture.database.client.sqlite;
      const document = featureDocument();
      const bounds = { west: 0, south: 0, east: 6, north: 8, zoom: 3 };
      const saved = fixture.service.save({
        worldId: WORLD_ID,
        id: original.map.id,
        document,
        style: createDefaultMapStyle(),
        bounds,
        baseRevision: 1,
      });

      expect(saved.status).toBe('saved');

      if (saved.status !== 'saved') {
        return;
      }

      // El fake importer del fixture devuelve este ID: hace falta una fila real
      // de asset para que la FK permita asignar la miniatura al origen.
      sqlite
        .prepare(
          `INSERT INTO assets (id, world_id, kind, relative_path, mime, size, width, height, alt, hash, created_at)
           VALUES (?, ?, 'map', ?, 'image/webp', ?, ?, ?, NULL, ?, ?)`,
        )
        .run(
          'fake-asset',
          WORLD_ID,
          'maps/miniatura.webp',
          3,
          960,
          540,
          '0'.repeat(64),
          1_760_000_000_000,
        );

      const thumbnail = await fixture.service.setThumbnail({
        worldId: WORLD_ID,
        id: original.map.id,
        content: new Uint8Array([1, 2, 3]),
      });

      expect(thumbnail.status).toBe('saved');

      const sourceBefore = fixture.service.get({
        worldId: WORLD_ID,
        id: original.map.id,
      });
      const sourceRowBefore = readStoredMap(fixture, original.map.id);
      const countBefore = sqlite
        .prepare('SELECT count(*) AS total FROM maps WHERE world_id = ?')
        .get(WORLD_ID) as { total: number };

      expect(sourceBefore?.thumbnailAssetId).toBe('fake-asset');
      expect(v3Document(sourceBefore)?.features[0]?.geometry).toEqual(
        document.features[0]?.geometry,
      );

      const converted = fixture.service.convert({
        worldId: WORLD_ID,
        id: original.map.id,
        name: 'Costa convertida',
      });

      expect(converted.status).toBe('created');

      if (converted.status !== 'created') {
        return;
      }

      const result = converted.map;
      const convertedDocument = v4Document(result);
      const layerIds = convertedDocument?.layers.map((layer) => layer.id) ?? [];
      const operations = convertedDocument?.operations ?? [];

      expect(result.id).not.toBe(original.map.id);
      expect(result.name).toBe('Costa convertida');
      expect(result.description).toBe('Descripción del origen');
      expect(result.revision).toBe(1);
      expect(result.bounds).toBeNull();
      expect(result.style).toEqual(createDefaultMapStyle());
      expect(result.documentError).toBeNull();
      expect(result.thumbnailAssetId).toBeNull();
      expect(result.document?.version).toBe(4);
      expect(layerIds).toHaveLength(6);
      expect([...layerIds].sort()).toEqual(
        [...MAP_DOCUMENT_V4_LAYER_IDS].sort(),
      );
      expect(operations).toHaveLength(1);
      expect(result.featureCount).toBe(operations.length);
      // La feature v3 se proyecta con el bounds del origen, no con el de la
      // fila nueva (que nace sin encuadre).
      expect(operations[0]).toMatchObject({
        kind: 'label',
        layerId: 'annotations',
        role: 'icon',
        x: 1_024,
        y: 576,
      });

      const stored = readStoredMap(fixture, result.id);

      expect(JSON.parse(stored?.document ?? '{}').version).toBe(4);
      expect(stored?.document).toBe(
        JSON.stringify(JSON.parse(stored?.document ?? '{}')),
      );
      expect(stored?.bounds).toBeNull();
      expect(stored?.revision).toBe(1);
      expect(stored?.feature_count).toBe(operations.length);
      expect(stored?.thumbnail_asset_id).toBeNull();
      expect(
        v4Document(fixture.service.get({ worldId: WORLD_ID, id: result.id })),
      ).toEqual(convertedDocument);

      // El origen sigue intacto: documento, revisión, miniatura y updated_at.
      expect(
        fixture.service.get({ worldId: WORLD_ID, id: original.map.id }),
      ).toEqual(sourceBefore);
      expect(readStoredMap(fixture, original.map.id)).toEqual(sourceRowBefore);
      expect(
        sqlite
          .prepare('SELECT count(*) AS total FROM maps WHERE world_id = ?')
          .get(WORLD_ID),
      ).toEqual({ total: countBefore.total + 1 });
    } finally {
      await fixture.close();
    }
  });

  it('devuelve not-found al convertir un id inexistente o un mundo en papelera', async () => {
    const fixture = await createFixture();

    try {
      expect(
        fixture.service.convert({
          worldId: WORLD_ID,
          id: '01900000-0000-7000-8000-0000000000ff',
          name: 'Inexistente',
        }),
      ).toEqual({ status: 'not-found' });

      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa del mundo vivo',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      const sqlite = fixture.database.client.sqlite;
      const countMaps = (): number => {
        const row = sqlite
          .prepare('SELECT count(*) AS total FROM maps WHERE world_id = ?')
          .get(WORLD_ID) as { total: number };

        return row.total;
      };
      const countBefore = countMaps();

      sqlite
        .prepare('UPDATE worlds SET deleted_at = ? WHERE id = ?')
        .run(Date.now(), WORLD_ID);

      expect(
        fixture.service.convert({
          worldId: WORLD_ID,
          id: created.map.id,
          name: 'No debe convertirse',
        }),
      ).toEqual({ status: 'not-found' });
      expect(countMaps()).toBe(countBefore);
    } finally {
      await fixture.close();
    }
  });

  it('rechaza convertir con un nombre ocupado sin crear filas', async () => {
    const fixture = await createFixture();

    try {
      const source = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Origen',
      });
      const other = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Ya existe',
      });

      expect(source.status).toBe('created');
      expect(other.status).toBe('created');

      if (
        source.status !== 'created' ||
        other.status !== 'created' ||
        fixture.database.status !== 'ready'
      ) {
        return;
      }

      const sqlite = fixture.database.client.sqlite;
      const countMaps = (): number => {
        const row = sqlite
          .prepare('SELECT count(*) AS total FROM maps WHERE world_id = ?')
          .get(WORLD_ID) as { total: number };

        return row.total;
      };
      const names = (): string[] =>
        fixture.service
          .list({ worldId: WORLD_ID })
          .items.map((item) => item.name);
      const countBefore = countMaps();
      const namesBefore = names();
      const sourceBefore = readStoredMap(fixture, source.map.id);

      expect(
        fixture.service.convert({
          worldId: WORLD_ID,
          id: source.map.id,
          name: 'Ya existe',
        }),
      ).toEqual({ status: 'name-taken' });
      expect(names()).toEqual(namesBefore);
      expect(countMaps()).toBe(countBefore);
      expect(readStoredMap(fixture, source.map.id)).toEqual(sourceBefore);
    } finally {
      await fixture.close();
    }
  });

  it('devuelve document-invalid sin crear filas si el origen no es un v3 válido', async () => {
    const fixture = await createFixture();

    try {
      const source = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Origen raro',
      });
      const template = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Plantilla v4',
        documentVersion: 4,
      });

      expect(source.status).toBe('created');
      expect(template.status).toBe('created');

      if (
        source.status !== 'created' ||
        template.status !== 'created' ||
        fixture.database.status !== 'ready'
      ) {
        return;
      }

      const templateDocument = v4Document(
        fixture.service.get({ worldId: WORLD_ID, id: template.map.id }),
      );

      expect(templateDocument).not.toBeNull();

      if (templateDocument === null) {
        return;
      }

      const sqlite = fixture.database.client.sqlite;
      const countMaps = (): number => {
        const row = sqlite
          .prepare('SELECT count(*) AS total FROM maps WHERE world_id = ?')
          .get(WORLD_ID) as { total: number };

        return row.total;
      };
      const names = (): string[] =>
        fixture.service
          .list({ worldId: WORLD_ID })
          .items.map((item) => item.name);
      const input = {
        worldId: WORLD_ID,
        id: source.map.id,
        name: 'Convertida',
      };
      const countBefore = countMaps();
      const namesBefore = names();

      const writeDocument = (document: string): void => {
        sqlite
          .prepare('UPDATE maps SET document = ? WHERE id = ?')
          .run(document, source.map.id);
      };
      const expectNoNewRows = (): void => {
        expect(countMaps()).toBe(countBefore);
        expect(names()).toEqual(namesBefore);
      };

      // Un v4 de origen no se convierte dos veces.
      writeDocument(serializeMapDocumentV4Compact(templateDocument));
      expect(fixture.service.convert(input)).toEqual({
        status: 'document-invalid',
      });
      expectNoNewRows();

      // JSON válido que no es un documento interpretable.
      writeDocument('{"format":"otro"}');
      expect(fixture.service.convert(input)).toEqual({
        status: 'document-invalid',
      });
      expectNoNewRows();

      // JSON corrupto: el CHECK se esquiva como en el resto de la suite. El
      // listado usa json_extract sobre la columna document, así que aquí solo
      // se comprueba el recuento en SQL.
      sqlite.pragma('ignore_check_constraints = ON');
      writeDocument('{no-json');
      sqlite.pragma('ignore_check_constraints = OFF');
      expect(fixture.service.convert(input)).toEqual({
        status: 'document-invalid',
      });
      expect(countMaps()).toBe(countBefore);
    } finally {
      await fixture.close();
    }
  });

  it('guarda la miniatura como asset map sin tocar la revisión', async () => {
    const test = await createTestDatabase();
    const startup = await initializeDatabase({
      userDataDir: test.userDataDir,
      migrationsDir: test.migrationsDir,
    });

    if (startup.status !== 'ready') {
      throw new Error('Base no disponible.');
    }

    const sqlite = startup.client.sqlite;
    sqlite
      .prepare(
        `INSERT INTO worlds (id, name, slug, genres, status, language, settings, created_at, updated_at)
         VALUES (?, ?, ?, '[]', 'active', 'es', '{}', ?, ?)`,
      )
      .run(WORLD_ID, 'Mundo', 'mundo', 1, 1);

    let clock = 1_760_000_000_000;
    const now = (): number => (clock += 1_000);
    const importer = createMapThumbnailImporter({
      userDataDir: test.userDataDir,
      repository: createAssetRepository(startup.client.orm),
      now,
    });
    const service = createMapsService({
      database: startup.client.orm,
      sqlite,
      now,
      thumbnailImporter: importer,
    });

    try {
      const created = service.create({ worldId: WORLD_ID, name: 'Miniatura' });

      if (created.status !== 'created') {
        throw new Error('No se creó el mapa.');
      }

      const png = await sharp({
        create: {
          width: 960,
          height: 540,
          channels: 3,
          background: { r: 10, g: 20, b: 30 },
        },
      })
        .png()
        .toBuffer();

      const result = await service.setThumbnail({
        worldId: WORLD_ID,
        id: created.map.id,
        content: new Uint8Array(png),
      });

      expect(result.status).toBe('saved');

      if (result.status !== 'saved') {
        return;
      }

      expect(result.map.thumbnailAssetId).not.toBeNull();
      expect(result.map.revision).toBe(1);
      expect(result.map.updatedAt).toBeGreaterThan(created.map.updatedAt);

      const asset = sqlite
        .prepare('SELECT kind, mime, width, height FROM assets WHERE id = ?')
        .get(result.map.thumbnailAssetId);

      expect(asset).toMatchObject({
        kind: 'map',
        mime: 'image/webp',
        width: 960,
        height: 540,
      });

      await expect(
        service.setThumbnail({
          worldId: WORLD_ID,
          id: created.map.id,
          content: new Uint8Array([1, 2, 3]),
        }),
      ).rejects.toMatchObject({ code: 'MAP_THUMBNAIL_INVALID' });

      await expect(
        service.setThumbnail({
          worldId: WORLD_ID,
          id: created.map.id,
          content: new Uint8Array(2 * 1024 * 1024 + 1),
        }),
      ).rejects.toMatchObject({ code: 'MAP_THUMBNAIL_TOO_LARGE' });

      const unchanged = service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      expect(unchanged?.thumbnailAssetId).toBe(result.map.thumbnailAssetId);
      expect(unchanged?.revision).toBe(1);
    } finally {
      closeDatabase(sqlite);
      await test.cleanup();
    }
  });

  it('no lee ni borra mapas de un mundo en la papelera', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa del mundo vivo',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created' || fixture.database.status !== 'ready') {
        return;
      }

      fixture.database.client.sqlite
        .prepare('UPDATE worlds SET deleted_at = ? WHERE id = ?')
        .run(Date.now(), WORLD_ID);

      expect(
        fixture.service.get({ worldId: WORLD_ID, id: created.map.id }),
      ).toBeNull();
      expect(
        fixture.service.remove({ worldId: WORLD_ID, id: created.map.id }),
      ).toEqual({ status: 'not-found' });

      const row = fixture.database.client.sqlite
        .prepare('SELECT deleted_at FROM maps WHERE id = ?')
        .get(created.map.id) as { deleted_at: number | null } | undefined;

      expect(row?.deleted_at).toBeNull();
    } finally {
      await fixture.close();
    }
  });

  it('en modo seguro lista inerte y no escribe', () => {
    const service = createUnavailableMapsService();

    expect(service.list({ worldId: WORLD_ID })).toEqual({
      items: [],
      nextCursor: null,
      available: false,
    });
    expect(() => service.create({ worldId: WORLD_ID, name: 'Mapa' })).toThrow();
    expect(() =>
      service.convert({
        worldId: WORLD_ID,
        id: '01900000-0000-7000-8000-000000000001',
        name: 'Convertida',
      }),
    ).toThrow();
  });

  it('serializa documentos y estilos válidos con helpers compartidos', () => {
    expect(() => serializeMapDocument(createEmptyMapDocument())).not.toThrow();
    expect(() => serializeMapStyle(createDefaultMapStyle())).not.toThrow();
    expect(() =>
      serializeMapBounds({
        west: 0,
        south: 0,
        east: 1,
        north: 1,
        zoom: null,
      }),
    ).not.toThrow();
  });
});
