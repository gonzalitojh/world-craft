import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { closeDatabase, openDatabase } from '@/main/db/connection';
import { verifyBackup } from '@/main/backup/verify';
import {
  initializeDatabase,
  type DatabaseStartupResult,
} from '@/main/db/startup';
import {
  createMigrationFixture,
  createTestDatabase,
  INIT_MIGRATION_SQL,
  REPOSITORY_MIGRATIONS_DIR,
} from '../helpers/temp-db';

const V10_TAGS = [
  '0000_init',
  '0001_assets',
  '0002_worlds',
  '0003_entity_types',
  '0004_entities',
  '0005_relations',
  '0006_search',
  '0007_trash_versions',
  '0008_world_description',
  '0009_assets_world_fk',
] as const;

function expectReady(
  result: DatabaseStartupResult,
): Extract<DatabaseStartupResult, { status: 'ready' }> {
  expect(result.status).toBe('ready');

  if (result.status !== 'ready') {
    throw new Error(`Se esperaba ready y llegó ${result.code}.`);
  }

  return result;
}

async function createV10Fixture(
  test: Awaited<ReturnType<typeof createTestDatabase>>,
): Promise<string> {
  const migrationsDir = join(test.rootDir, 'migrations-v10');
  const migrations = await Promise.all(
    V10_TAGS.map(async (tag, index) => ({
      tag,
      sql:
        index === 0
          ? INIT_MIGRATION_SQL
          : await readFile(
              join(REPOSITORY_MIGRATIONS_DIR, `${tag}.sql`),
              'utf8',
            ),
    })),
  );

  await createMigrationFixture(migrationsDir, migrations);
  return migrationsDir;
}

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const ENTITY_ID = '01900000-0000-7000-8000-000000000003';
const ENTITY2_ID = '01900000-0000-7000-8000-000000000004';
const TAG_ID = '01900000-0000-7000-8000-000000000005';
const ASSET_ID = '01900000-0000-7000-8000-000000000010';
const RELATION_ID = '01900000-0000-7000-8000-000000000006';

function seedV10(sqlite: ReturnType<typeof openDatabase>): void {
  sqlite
    .prepare(
      `INSERT INTO worlds (id, name, slug, summary, genres, status, language, settings, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      WORLD_ID,
      'Las Mareas Grises',
      'las-mareas-grises',
      'Un archipiélago de niebla',
      '["Fantasía"]',
      'active',
      'es',
      '{}',
      1_760_000_000_000,
      1_760_000_000_000,
    );
  sqlite
    .prepare(
      `INSERT INTO assets (id, world_id, kind, relative_path, mime, size, width, height, hash, created_at)
       VALUES (?, ?, 'image', ?, 'image/webp', 100, 320, 180, ?, ?)`,
    )
    .run(
      ASSET_ID,
      WORLD_ID,
      `worlds/${WORLD_ID}/${ASSET_ID}.webp`,
      'a'.repeat(64),
      1_760_000_000_000,
    );
  sqlite
    .prepare(
      `INSERT INTO entities (id, world_id, type_id, name, slug, aliases, summary, description_text, attributes, status, is_favorite, image_asset_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      ENTITY_ID,
      WORLD_ID,
      '018f0000-0000-7000-8000-000000000003',
      'Puerto Sal',
      'puerto-sal',
      '[]',
      'Puerto ballenero',
      'Un puerto de sal y goletas.',
      '{}',
      'active',
      0,
      ASSET_ID,
      1_760_000_000_000,
      1_760_000_000_000,
    );
  sqlite
    .prepare(
      `INSERT INTO entities (id, world_id, type_id, name, slug, aliases, summary, description_text, attributes, status, is_favorite, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      ENTITY2_ID,
      WORLD_ID,
      '018f0000-0000-7000-8000-000000000002',
      'Mara Viento',
      'mara-viento',
      '[]',
      'Cartógrafa',
      'Recorre las islas del norte.',
      '{}',
      'active',
      1,
      1_760_000_000_000,
      1_760_000_000_000,
    );
  sqlite
    .prepare(
      'INSERT INTO tags (id, world_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(TAG_ID, WORLD_ID, 'Istari', 'moss', 1_760_000_000_000);
  sqlite
    .prepare('INSERT INTO entity_tags (entity_id, tag_id) VALUES (?, ?)')
    .run(ENTITY_ID, TAG_ID);
  sqlite
    .prepare(
      `INSERT INTO relations (id, world_id, source_id, target_id, type_id, notes, strength, metadata, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      RELATION_ID,
      WORLD_ID,
      ENTITY_ID,
      ENTITY2_ID,
      '018f0000-0000-7000-8000-000000000109',
      'Relación de prueba',
      3,
      '{}',
      1_760_000_000_000,
      1_760_000_000_000,
    );
  sqlite
    .prepare(
      'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
    )
    .run('locale', '"es-ES"', 1_760_000_000_000);
}

function captureRows(sqlite: ReturnType<typeof openDatabase>): unknown {
  return {
    worlds: sqlite.prepare('SELECT * FROM worlds ORDER BY id').all(),
    // Columnas de `entities` en v10: las que añaden migraciones posteriores
    // se comprueban aparte para que esta comparación siga siendo de 0010.
    entities: sqlite
      .prepare(
        `SELECT id, world_id, type_id, name, slug, aliases, summary,
                description, description_text, image_asset_id, attributes,
                status, is_favorite, created_at, updated_at, deleted_at
         FROM entities ORDER BY id`,
      )
      .all(),
    tags: sqlite.prepare('SELECT * FROM tags ORDER BY id').all(),
    entityTags: sqlite
      .prepare('SELECT * FROM entity_tags ORDER BY entity_id, tag_id')
      .all(),
    relations: sqlite.prepare('SELECT * FROM relations ORDER BY id').all(),
    assets: sqlite.prepare('SELECT * FROM assets ORDER BY id').all(),
    settings: sqlite.prepare('SELECT * FROM app_settings ORDER BY key').all(),
  };
}

describe('migración 0010_maps', () => {
  it('migra de v10 con datos, preserva columnas y crea maps, índices, vista y triggers', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createV10Fixture(test);

    try {
      const v10 = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      expect(v10.schemaVersion).toBe(10);
      seedV10(v10.client.sqlite);
      const before = captureRows(v10.client.sqlite);
      closeDatabase(v10.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        expect(upgraded.schemaVersion).toBe(17);
        expect(upgraded.appliedMigrations).toBe(7);
        expect(upgraded.backup).not.toBeNull();

        if (upgraded.backup !== null) {
          await expect(
            verifyBackup(upgraded.backup.directory),
          ).resolves.toMatchObject({ schemaVersion: 10, integrity: 'ok' });
        }

        const sqlite = upgraded.client.sqlite;

        expect(sqlite.pragma('user_version', { simple: true })).toBe(17);
        expect(sqlite.pragma('foreign_key_check')).toEqual([]);
        expect(sqlite.pragma('integrity_check', { simple: true })).toBe('ok');

        expect(captureRows(sqlite)).toEqual(before);
        expect(
          sqlite
            .prepare(
              'SELECT DISTINCT custom_fields, custom_sections FROM entities',
            )
            .all(),
        ).toEqual([{ custom_fields: '[]', custom_sections: '[]' }]);

        const objects = sqlite
          .prepare(
            'SELECT type, name FROM sqlite_master WHERE name IN (?, ?, ?, ?, ?, ?, ?)',
          )
          .all(
            'maps',
            'maps_world_idx',
            'maps_world_updated_idx',
            'maps_deleted_idx',
            'maps_thumbnail_asset_idx',
            'search_map_documents',
            'maps_search_ai',
          ) as { readonly type: string; readonly name: string }[];

        expect(objects).toEqual(
          expect.arrayContaining([
            { type: 'table', name: 'maps' },
            { type: 'index', name: 'maps_world_idx' },
            { type: 'index', name: 'maps_world_updated_idx' },
            { type: 'index', name: 'maps_deleted_idx' },
            { type: 'index', name: 'maps_thumbnail_asset_idx' },
            { type: 'view', name: 'search_map_documents' },
            { type: 'trigger', name: 'maps_search_ai' },
          ]),
        );
        expect(
          sqlite
            .prepare(
              "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name IN ('maps_search_au', 'maps_search_ad', 'worlds_search_deleted_au') ORDER BY name",
            )
            .all(),
        ).toEqual([
          { name: 'maps_search_ad' },
          { name: 'maps_search_au' },
          { name: 'worlds_search_deleted_au' },
        ]);
      } finally {
        closeDatabase(upgraded.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('mantiene el índice de mapas sincronizado al crear, editar, borrar y restaurar', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createV10Fixture(test);

    try {
      const v10 = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );
      seedV10(v10.client.sqlite);
      closeDatabase(v10.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        const sqlite = upgraded.client.sqlite;
        const mapId = '01900000-0000-7000-8000-000000000020';
        const document = JSON.stringify({
          format: 'world-craft-map',
          version: 1,
          layers: [
            { id: 'regions', name: 'Regiones', kind: 'region', visible: true },
          ],
          features: [],
        });
        const style = JSON.stringify({
          format: 'world-craft-map-style',
          version: 1,
          background: null,
          region: { color: null, strokeWidth: 1.5, opacity: 0.35 },
          path: { color: null, strokeWidth: 2, opacity: 0.9 },
          place: { color: null, strokeWidth: 2, opacity: 1 },
        });

        sqlite
          .prepare(
            `INSERT INTO maps (id, world_id, name, description, document, style, revision, feature_count, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
          )
          .run(
            mapId,
            WORLD_ID,
            'Costa norte',
            'Mapa de la costa',
            document,
            style,
            1_760_000_001_000,
            1_760_000_001_000,
          );

        expect(
          sqlite
            .prepare(
              "SELECT title FROM search_documents WHERE kind = 'map' AND source_id = ?",
            )
            .get(mapId),
        ).toEqual({ title: 'Costa norte' });
        expect(
          sqlite
            .prepare(
              "SELECT d.kind FROM search_fts JOIN search_documents d ON d.rowid = search_fts.rowid WHERE search_fts MATCH 'costa'",
            )
            .all(),
        ).toEqual([{ kind: 'map' }]);

        sqlite
          .prepare('UPDATE maps SET name = ?, updated_at = ? WHERE id = ?')
          .run('Costa sur', 1_760_000_002_000, mapId);
        expect(
          sqlite
            .prepare(
              "SELECT title FROM search_documents WHERE kind = 'map' AND source_id = ?",
            )
            .get(mapId),
        ).toEqual({ title: 'Costa sur' });
        expect(
          sqlite
            .prepare(
              "SELECT count(*) AS total FROM search_documents WHERE kind = 'map' AND title = 'Costa norte'",
            )
            .get(),
        ).toEqual({ total: 0 });

        sqlite
          .prepare('UPDATE maps SET deleted_at = ? WHERE id = ?')
          .run(1_760_000_003_000, mapId);
        expect(
          sqlite
            .prepare(
              "SELECT count(*) AS total FROM search_documents WHERE kind = 'map' AND source_id = ?",
            )
            .get(mapId),
        ).toEqual({ total: 0 });

        sqlite
          .prepare('UPDATE maps SET deleted_at = NULL WHERE id = ?')
          .run(mapId);
        expect(
          sqlite
            .prepare(
              "SELECT title FROM search_documents WHERE kind = 'map' AND source_id = ?",
            )
            .get(mapId),
        ).toEqual({ title: 'Costa sur' });

        // Borrar el mundo oculta también sus mapas; restaurarlo los devuelve.
        sqlite
          .prepare('UPDATE worlds SET deleted_at = ? WHERE id = ?')
          .run(1_760_000_004_000, WORLD_ID);
        expect(
          sqlite
            .prepare(
              "SELECT count(*) AS total FROM search_documents WHERE kind = 'map' AND source_id = ?",
            )
            .get(mapId),
        ).toEqual({ total: 0 });
        sqlite
          .prepare('UPDATE worlds SET deleted_at = NULL WHERE id = ?')
          .run(WORLD_ID);
        expect(
          sqlite
            .prepare(
              "SELECT title FROM search_documents WHERE kind = 'map' AND source_id = ?",
            )
            .get(mapId),
        ).toEqual({ title: 'Costa sur' });

        sqlite.prepare('DELETE FROM maps WHERE id = ?').run(mapId);
        expect(
          sqlite
            .prepare(
              "SELECT count(*) AS total FROM search_documents WHERE kind = 'map' AND source_id = ?",
            )
            .get(mapId),
        ).toEqual({ total: 0 });
      } finally {
        closeDatabase(upgraded.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('aplica CHECK de JSON, nombre, revisión y feature_count', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createV10Fixture(test);

    try {
      const v10 = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );
      seedV10(v10.client.sqlite);
      closeDatabase(v10.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        const sqlite = upgraded.client.sqlite;
        const insert = sqlite.prepare(
          `INSERT INTO maps (id, world_id, name, document, style, revision, feature_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)`,
        );

        expect(() =>
          insert.run(
            '01900000-0000-7000-8000-000000000021',
            WORLD_ID,
            '',
            '{}',
            '{}',
            1,
            0,
          ),
        ).toThrow();
        expect(() =>
          insert.run(
            '01900000-0000-7000-8000-000000000022',
            WORLD_ID,
            'Mapa',
            'no-json',
            '{}',
            1,
            0,
          ),
        ).toThrow();
        expect(() =>
          insert.run(
            '01900000-0000-7000-8000-000000000023',
            WORLD_ID,
            'Mapa',
            '{}',
            '[]',
            1,
            0,
          ),
        ).toThrow();
        expect(() =>
          insert.run(
            '01900000-0000-7000-8000-000000000024',
            WORLD_ID,
            'Mapa',
            '{}',
            '{}',
            0,
            0,
          ),
        ).toThrow();
        expect(() =>
          insert.run(
            '01900000-0000-7000-8000-000000000025',
            WORLD_ID,
            'Mapa',
            '{}',
            '{}',
            1,
            -1,
          ),
        ).toThrow();
      } finally {
        closeDatabase(upgraded.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('el rollback de referencia deja v10 sin mapas y la migración se puede reaplicar', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createV10Fixture(test);

    try {
      const v10 = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );
      seedV10(v10.client.sqlite);
      closeDatabase(v10.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );
      closeDatabase(upgraded.client.sqlite);

      const rollbackMapAssetsSql = await readFile(
        join(REPOSITORY_MIGRATIONS_DIR, 'rollback', '0016_map_assets.down.sql'),
        'utf8',
      );
      const rollbackWritingChapterNoteSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          '0015_writing_chapter_note.down.sql',
        ),
        'utf8',
      );
      const rollbackWritingLoreSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          '0014_writing_lore.down.sql',
        ),
        'utf8',
      );
      const rollbackWritingBooksSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          '0013_writing_books.down.sql',
        ),
        'utf8',
      );
      const rollbackWritingSql = await readFile(
        join(REPOSITORY_MIGRATIONS_DIR, 'rollback', '0012_writing.down.sql'),
        'utf8',
      );
      const rollbackCustomSectionsSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          '0011_entity_custom_sections.down.sql',
        ),
        'utf8',
      );
      const rollbackSql = await readFile(
        join(REPOSITORY_MIGRATIONS_DIR, 'rollback', '0010_maps.down.sql'),
        'utf8',
      );
      const database = openDatabase({ file: test.paths.databaseFile });

      try {
        database.exec(rollbackMapAssetsSql);
        database.exec(rollbackWritingChapterNoteSql);
        database.exec(rollbackWritingLoreSql);
        database.exec(rollbackWritingBooksSql);
        database.exec(rollbackWritingSql);
        database.exec(rollbackCustomSectionsSql);
        database.exec(rollbackSql);

        expect(database.pragma('user_version', { simple: true })).toBe(10);
        expect(
          database
            .prepare(
              "SELECT count(*) AS total FROM sqlite_master WHERE name IN ('maps', 'search_map_documents', 'maps_search_ai', 'maps_search_au', 'maps_search_ad')",
            )
            .get(),
        ).toEqual({ total: 0 });
        expect(
          database
            .prepare(
              "SELECT count(*) AS total FROM search_documents WHERE kind = 'map'",
            )
            .get(),
        ).toEqual({ total: 0 });
        // El trigger de mundos vuelve a existir y sigue ocultando fichas.
        expect(
          database
            .prepare(
              "SELECT count(*) AS total FROM sqlite_master WHERE type = 'trigger' AND name = 'worlds_search_deleted_au'",
            )
            .get(),
        ).toEqual({ total: 1 });
      } finally {
        closeDatabase(database);
      }

      const reapplied = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        expect(reapplied.schemaVersion).toBe(17);
        expect(reapplied.appliedMigrations).toBe(7);
        expect(reapplied.backup).not.toBeNull();
        expect(
          reapplied.client.sqlite
            .prepare(
              "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'maps'",
            )
            .get(),
        ).toEqual({ name: 'maps' });
      } finally {
        closeDatabase(reapplied.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });
});
