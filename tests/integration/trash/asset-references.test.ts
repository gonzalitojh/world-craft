import { describe, expect, it } from 'vitest';

import { closeDatabase, type SqliteDatabase } from '@/main/db/connection';
import { initializeDatabase } from '@/main/db/startup';
import {
  countExternalAssetReferences,
  resolvePurgeableWorlds,
} from '@/main/trash/asset-references';
import { createTrashService } from '@/main/trash/service';

import { createTestDatabase } from '../helpers/temp-db';

interface ForeignKeyRow {
  readonly table: string;
  readonly from: string;
}

const BASE_TIME = 1_760_000_000_000;
const W1 = '01900000-0000-7000-8000-000000000101';
const W2 = '01900000-0000-7000-8000-000000000102';
const W3 = '01900000-0000-7000-8000-000000000103';
const A1 = '01900000-0000-7000-8000-000000000201';
const A2 = '01900000-0000-7000-8000-000000000202';
const A3 = '01900000-0000-7000-8000-000000000203';
const M1 = '01900000-0000-7000-8000-000000000301';
const M2 = '01900000-0000-7000-8000-000000000302';
const M3 = '01900000-0000-7000-8000-000000000303';
const M4 = '01900000-0000-7000-8000-000000000304';
const MA1 = '01900000-0000-7000-8000-000000000401';
const MA2 = '01900000-0000-7000-8000-000000000402';

function insertWorldRow(
  sqlite: SqliteDatabase,
  id: string,
  name: string,
  slug: string,
  deletedAt: number | null,
): void {
  sqlite
    .prepare(
      `INSERT INTO worlds (id, name, slug, genres, status, language, settings, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, '[]', 'active', 'es', '{}', ?, ?, ?)`,
    )
    .run(id, name, slug, BASE_TIME, BASE_TIME, deletedAt);
}

function insertAssetRow(
  sqlite: SqliteDatabase,
  id: string,
  worldId: string,
  kind: 'image' | 'map',
): void {
  sqlite
    .prepare(
      `INSERT INTO assets (id, world_id, kind, relative_path, mime, size, hash, created_at)
       VALUES (?, ?, ?, ?, 'image/webp', 10, ?, ?)`,
    )
    .run(
      id,
      worldId,
      kind,
      `worlds/${worldId}/${id}.webp`,
      id.replace(/-/g, '').padEnd(64, '0').slice(0, 64),
      BASE_TIME,
    );
}

function insertMapRow(
  sqlite: SqliteDatabase,
  id: string,
  worldId: string,
  name: string,
  backgroundAssetId: string | null,
  deletedAt: number | null,
): void {
  const style = JSON.stringify({
    format: 'world-craft-map-style',
    version: 3,
    background:
      backgroundAssetId === null
        ? null
        : {
            assetId: backgroundAssetId,
            bounds: { west: -1, south: -1, east: 1, north: 1 },
            opacity: 0.5,
          },
    region: { fill: null, stroke: null, width: 1.5, opacity: 1 },
    path: { fill: null, stroke: null, width: 2, opacity: 1 },
    point: { fill: null, stroke: null, width: 2, opacity: 1 },
  });
  const document = JSON.stringify({
    format: 'world-craft-map',
    version: 3,
    layers: [],
    features: [],
  });

  sqlite
    .prepare(
      `INSERT INTO maps (
         id, world_id, name, description, document, style, bounds,
         thumbnail_asset_id, revision, feature_count, created_at, updated_at,
         deleted_at
       ) VALUES (?, ?, ?, null, ?, ?, null, null, 1, 0, ?, ?, ?)`,
    )
    .run(id, worldId, name, document, style, BASE_TIME, BASE_TIME, deletedAt);
}

function insertMapAssetRow(
  sqlite: SqliteDatabase,
  id: string,
  worldId: string,
  sourceAssetId: string | null,
  thumbnailAssetId: string | null,
): void {
  sqlite
    .prepare(
      `INSERT INTO map_assets (id, world_id, name, category, mime, width, height, pivot_x, pivot_y, content_hash, source_asset_id, thumbnail_asset_id, created_at, updated_at)
       VALUES (?, ?, 'Sello', 'stamp', 'image/webp', 64, 64, 0.5, 0.5, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      worldId,
      id.replace(/-/g, '').padEnd(64, '0').slice(0, 64),
      sourceAssetId,
      thumbnailAssetId,
      BASE_TIME,
      BASE_TIME,
    );
}

describe('referencias a assets', () => {
  it('solo existen las FKs conocidas cuyo padre es assets', async () => {
    const test = await createTestDatabase();

    try {
      const startup = await initializeDatabase({
        userDataDir: test.userDataDir,
        migrationsDir: test.migrationsDir,
      });

      if (startup.status !== 'ready') {
        throw new Error(`La base no arrancó: ${startup.code}.`);
      }

      const sqlite = startup.client.sqlite;

      try {
        const tables = (
          sqlite
            .prepare(
              "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
            )
            .all() as { name: string }[]
        ).map((row) => row.name);
        const references: ForeignKeyRow[] = [];

        for (const table of tables) {
          const rows = sqlite
            .prepare(`PRAGMA foreign_key_list('${table}')`)
            .all() as {
            table: string;
            from: string;
          }[];

          for (const row of rows) {
            if (row.table === 'assets') {
              references.push({ table, from: row.from });
            }
          }
        }

        expect(
          references.sort((left, right) =>
            `${left.table}.${left.from}`.localeCompare(
              `${right.table}.${right.from}`,
            ),
          ),
        ).toEqual([
          { table: 'entities', from: 'image_asset_id' },
          { table: 'entity_gallery', from: 'asset_id' },
          { table: 'map_assets', from: 'source_asset_id' },
          { table: 'map_assets', from: 'thumbnail_asset_id' },
          { table: 'maps', from: 'thumbnail_asset_id' },
          { table: 'worlds', from: 'cover_asset_id' },
        ]);

        expect(
          sqlite.prepare('PRAGMA foreign_key_list(assets)').all() as {
            table: string;
            from: string;
            on_delete: string;
          }[],
        ).toEqual([
          expect.objectContaining({
            table: 'worlds',
            from: 'world_id',
            on_delete: 'RESTRICT',
          }),
        ]);
      } finally {
        closeDatabase(sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('cuenta referencias externas con varios mundos permitidos y bloquea el mundo correcto', async () => {
    const test = await createTestDatabase();

    try {
      const startup = await initializeDatabase({
        userDataDir: test.userDataDir,
        migrationsDir: test.migrationsDir,
      });

      if (startup.status !== 'ready') {
        throw new Error(`La base no arrancó: ${startup.code}.`);
      }

      const { sqlite, orm } = startup.client;

      try {
        const insertWorld = sqlite.prepare(
          `INSERT INTO worlds (id, name, slug, genres, status, language, settings, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, '[]', 'active', 'es', '{}', ?, ?, ?)`,
        );

        insertWorld.run(
          W1,
          'Mundo A',
          'mundo-a',
          BASE_TIME,
          BASE_TIME,
          BASE_TIME,
        );
        insertWorld.run(
          W2,
          'Mundo B',
          'mundo-b',
          BASE_TIME,
          BASE_TIME,
          BASE_TIME,
        );
        insertWorld.run(
          W3,
          'Mundo vivo',
          'mundo-vivo',
          BASE_TIME,
          BASE_TIME,
          null,
        );

        const insertAsset = sqlite.prepare(
          `INSERT INTO assets (id, world_id, kind, relative_path, mime, size, hash, created_at)
           VALUES (?, ?, 'image', ?, 'image/webp', 10, ?, ?)`,
        );

        insertAsset.run(
          A1,
          W1,
          `worlds/${W1}/${A1}.webp`,
          'a'.repeat(64),
          BASE_TIME,
        );
        insertAsset.run(
          A2,
          W2,
          `worlds/${W2}/${A2}.webp`,
          'b'.repeat(64),
          BASE_TIME,
        );
        sqlite
          .prepare('UPDATE worlds SET cover_asset_id = ? WHERE id = ?')
          .run(A2, W3);

        const allowed = new Set([W1, W2]);

        expect(countExternalAssetReferences(sqlite, W2, allowed)).toBe(1);
        expect(countExternalAssetReferences(sqlite, W1, allowed)).toBe(0);
        expect(resolvePurgeableWorlds(sqlite, [W1, W2])).toEqual({
          purgeable: [W1],
          blocked: [W2],
        });

        const service = createTrashService({
          database: orm,
          sqlite,
          now: () => BASE_TIME + 1_000,
          createSafetyCopy: async () => true,
        });
        const result = await service.empty({ confirm: 'empty-trash' });

        expect(result.purged.worlds).toBe(1);
        expect(result.skipped).toBe(1);
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM worlds WHERE id = ?')
            .get(W1),
        ).toEqual({ total: 0 });
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM worlds WHERE id = ?')
            .get(W2),
        ).toEqual({ total: 1 });
        expect(
          sqlite
            .prepare('SELECT cover_asset_id FROM worlds WHERE id = ?')
            .get(W3),
        ).toEqual({ cover_asset_id: A2 });
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM assets WHERE id = ?')
            .get(A2),
        ).toEqual({ total: 1 });
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM assets_quarantine')
            .get(),
        ).toEqual({ total: 1 });
        expect(sqlite.pragma('foreign_key_check')).toEqual([]);
      } finally {
        closeDatabase(sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('bloquea la purga si el fondo lo referencia un mapa de otro mundo', async () => {
    const test = await createTestDatabase();

    try {
      const startup = await initializeDatabase({
        userDataDir: test.userDataDir,
        migrationsDir: test.migrationsDir,
      });

      if (startup.status !== 'ready') {
        throw new Error(`La base no arrancó: ${startup.code}.`);
      }

      const { sqlite, orm } = startup.client;

      try {
        insertWorldRow(sqlite, W1, 'Mundo A', 'mundo-a', BASE_TIME);
        insertWorldRow(sqlite, W2, 'Mundo B', 'mundo-b', null);
        insertAssetRow(sqlite, A1, W1, 'map');
        insertMapRow(sqlite, M2, W2, 'Mapa B', A1, null);

        const allowed = new Set([W1]);

        expect(countExternalAssetReferences(sqlite, W1, allowed)).toBe(1);
        expect(resolvePurgeableWorlds(sqlite, [W1])).toEqual({
          purgeable: [],
          blocked: [W1],
        });

        const service = createTrashService({
          database: orm,
          sqlite,
          now: () => BASE_TIME + 1_000,
          createSafetyCopy: async () => true,
        });

        await expect(
          service.purge({
            kind: 'world',
            id: W1,
            confirm: 'delete-forever',
          }),
        ).resolves.toEqual({ purged: false, reason: 'assets-in-use' });
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM worlds WHERE id = ?')
            .get(W1),
        ).toEqual({ total: 1 });
      } finally {
        closeDatabase(sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('no bloquea la purga por el fondo del propio mundo', async () => {
    const test = await createTestDatabase();

    try {
      const startup = await initializeDatabase({
        userDataDir: test.userDataDir,
        migrationsDir: test.migrationsDir,
      });

      if (startup.status !== 'ready') {
        throw new Error(`La base no arrancó: ${startup.code}.`);
      }

      const { sqlite, orm } = startup.client;

      try {
        insertWorldRow(sqlite, W1, 'Mundo A', 'mundo-a', BASE_TIME);
        insertAssetRow(sqlite, A1, W1, 'map');
        insertMapRow(sqlite, M1, W1, 'Mapa A', A1, null);

        const allowed = new Set([W1]);

        expect(countExternalAssetReferences(sqlite, W1, allowed)).toBe(0);
        expect(resolvePurgeableWorlds(sqlite, [W1])).toEqual({
          purgeable: [W1],
          blocked: [],
        });

        const service = createTrashService({
          database: orm,
          sqlite,
          now: () => BASE_TIME + 1_000,
          createSafetyCopy: async () => true,
        });

        await expect(
          service.purge({
            kind: 'world',
            id: W1,
            confirm: 'delete-forever',
          }),
        ).resolves.toEqual({ purged: true });
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM assets WHERE id = ?')
            .get(A1),
        ).toEqual({ total: 0 });
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM assets_quarantine')
            .get(),
        ).toEqual({ total: 1 });
        expect(sqlite.pragma('foreign_key_check')).toEqual([]);
      } finally {
        closeDatabase(sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('un mapa purgado libera su fondo pero conserva el que otro mapa vivo usa', async () => {
    const test = await createTestDatabase();

    try {
      const startup = await initializeDatabase({
        userDataDir: test.userDataDir,
        migrationsDir: test.migrationsDir,
      });

      if (startup.status !== 'ready') {
        throw new Error(`La base no arrancó: ${startup.code}.`);
      }

      const { sqlite, orm } = startup.client;

      try {
        insertWorldRow(sqlite, W2, 'Mundo B', 'mundo-b', null);
        insertAssetRow(sqlite, A2, W2, 'map');
        insertAssetRow(sqlite, A3, W2, 'map');
        insertMapRow(sqlite, M2, W2, 'Mapa borrado', A2, BASE_TIME + 10);
        insertMapRow(sqlite, M3, W2, 'Mapa vivo', A2, null);
        insertMapRow(sqlite, M4, W2, 'Mapa huérfano', A3, BASE_TIME + 20);

        const service = createTrashService({
          database: orm,
          sqlite,
          now: () => BASE_TIME + 1_000,
          createSafetyCopy: async () => true,
        });

        await expect(
          service.purge({
            kind: 'map',
            id: M2,
            confirm: 'delete-forever',
          }),
        ).resolves.toEqual({ purged: true });
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM assets WHERE id = ?')
            .get(A2),
        ).toEqual({ total: 1 });

        await expect(
          service.purge({
            kind: 'map',
            id: M4,
            confirm: 'delete-forever',
          }),
        ).resolves.toEqual({ purged: true });
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM assets WHERE id = ?')
            .get(A3),
        ).toEqual({ total: 0 });

        expect(countExternalAssetReferences(sqlite, W2, new Set([W2]))).toBe(0);

        sqlite
          .prepare('UPDATE worlds SET deleted_at = ? WHERE id = ?')
          .run(BASE_TIME + 30, W2);

        await expect(
          service.purge({
            kind: 'world',
            id: W2,
            confirm: 'delete-forever',
          }),
        ).resolves.toEqual({ purged: true });
        expect(sqlite.pragma('foreign_key_check')).toEqual([]);
      } finally {
        closeDatabase(sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('bloquea la purga si un map_asset superviviente referencia un asset del mundo', async () => {
    const test = await createTestDatabase();

    try {
      const startup = await initializeDatabase({
        userDataDir: test.userDataDir,
        migrationsDir: test.migrationsDir,
      });

      if (startup.status !== 'ready') {
        throw new Error(`La base no arrancó: ${startup.code}.`);
      }

      const { sqlite, orm } = startup.client;

      try {
        insertWorldRow(sqlite, W1, 'Mundo A', 'mundo-a', BASE_TIME);
        insertWorldRow(sqlite, W2, 'Mundo B', 'mundo-b', null);
        insertAssetRow(sqlite, A1, W1, 'image');
        insertAssetRow(sqlite, A2, W1, 'image');
        insertMapAssetRow(sqlite, MA1, W2, A1, null);
        insertMapAssetRow(sqlite, MA2, W2, null, A2);

        expect(countExternalAssetReferences(sqlite, W1)).toBe(2);
        expect(resolvePurgeableWorlds(sqlite, [W1])).toEqual({
          purgeable: [],
          blocked: [W1],
        });

        const service = createTrashService({
          database: orm,
          sqlite,
          now: () => BASE_TIME + 1_000,
          createSafetyCopy: async () => true,
        });

        await expect(
          service.purge({
            kind: 'world',
            id: W1,
            confirm: 'delete-forever',
          }),
        ).resolves.toEqual({ purged: false, reason: 'assets-in-use' });
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM worlds WHERE id = ?')
            .get(W1),
        ).toEqual({ total: 1 });
        expect(
          sqlite.prepare('SELECT count(*) AS total FROM map_assets').get(),
        ).toEqual({ total: 2 });
      } finally {
        closeDatabase(sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('no bloquea si los dos mundos que se referencian se purgan juntos', async () => {
    const test = await createTestDatabase();

    try {
      const startup = await initializeDatabase({
        userDataDir: test.userDataDir,
        migrationsDir: test.migrationsDir,
      });

      if (startup.status !== 'ready') {
        throw new Error(`La base no arrancó: ${startup.code}.`);
      }

      const { sqlite, orm } = startup.client;

      try {
        insertWorldRow(sqlite, W1, 'Mundo A', 'mundo-a', BASE_TIME);
        insertWorldRow(sqlite, W2, 'Mundo B', 'mundo-b', BASE_TIME);
        insertAssetRow(sqlite, A1, W1, 'image');
        insertMapAssetRow(sqlite, MA1, W2, A1, null);

        expect(countExternalAssetReferences(sqlite, W1)).toBe(1);
        expect(
          countExternalAssetReferences(sqlite, W1, new Set([W1, W2])),
        ).toBe(0);
        expect(resolvePurgeableWorlds(sqlite, [W1, W2])).toEqual({
          purgeable: [W1, W2],
          blocked: [],
        });

        const service = createTrashService({
          database: orm,
          sqlite,
          now: () => BASE_TIME + 1_000,
          createSafetyCopy: async () => true,
        });
        const result = await service.empty({ confirm: 'empty-trash' });

        expect(result.purged.worlds).toBe(2);
        expect(result.skipped).toBe(0);
        expect(sqlite.pragma('foreign_key_check')).toEqual([]);
      } finally {
        closeDatabase(sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });
});
