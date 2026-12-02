import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import { createAssetRepository } from '@/main/assets/store';
import { closeDatabase } from '@/main/db/connection';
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
import { createEmptyMapDocumentV4 } from '@/shared/maps/document-v4';
import { createDefaultMapStyle, serializeMapStyle } from '@/shared/maps/style';
import { serializeMapBounds } from '@/shared/maps/bounds';
import type { MapDetail } from '@/shared/contracts/maps';
import { createTestDatabase, type TempDatabase } from '../helpers/temp-db';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const DELETED_WORLD_ID = '01900000-0000-7000-8000-000000000002';

/**
 * Recorta el detalle al documento v3.
 *
 * El contrato admite v3 y v4; esta suite de servicio sigue verificando el flujo
 * v3, que es el único que `MapsService.save` acepta hasta la rebanada 2B.
 */
function v3Document(detail: MapDetail | null): MapDocument | null {
  const document = detail?.document ?? null;

  return document !== null && document.version === 3 ? document : null;
}

async function createFixture(): Promise<{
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

  it('rechaza guardar un documento v4 hasta la rebanada 2B', async () => {
    const fixture = await createFixture();

    try {
      const created = fixture.service.create({
        worldId: WORLD_ID,
        name: 'Mapa v4',
      });

      expect(created.status).toBe('created');

      if (created.status !== 'created') {
        return;
      }

      expect(() =>
        fixture.service.save({
          worldId: WORLD_ID,
          id: created.map.id,
          document: createEmptyMapDocumentV4(),
          style: createDefaultMapStyle(),
          bounds: null,
          baseRevision: 1,
        }),
      ).toThrow(MapInputError);

      const after = fixture.service.get({
        worldId: WORLD_ID,
        id: created.map.id,
      });

      // El rechazo no consume revisión ni reemplaza el documento v3 guardado.
      expect(after?.revision).toBe(1);
      expect(v3Document(after)?.version).toBe(3);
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
