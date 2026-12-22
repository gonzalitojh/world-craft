/**
 * Migración 0016: catálogo de assets del editor de mapas.
 *
 * Se parte de una base con el esquema previo (hasta 0015) y se comprueba la
 * migración aditiva, las claves foráneas (cascada y set null), el índice único
 * por mundo y los CHECK del contrato, además del ciclo de rollback y
 * reaplicación sobre una copia.
 */
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { verifyBackup } from '@/main/backup/verify';
import { closeDatabase, openDatabase } from '@/main/db/connection';
import {
  initializeDatabase,
  type DatabaseStartupResult,
} from '@/main/db/startup';

import {
  createMigrationFixture,
  createTestDatabase,
  INIT_MIGRATION_SQL,
  REPOSITORY_MIGRATIONS_DIR,
  type TempDatabase,
} from '../helpers/temp-db';

/** Migraciones reales hasta 0015 (user_version 16). */
const PREVIOUS_TAGS = [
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
  '0010_maps',
  '0011_entity_custom_sections',
  '0012_writing',
  '0013_writing_books',
  '0014_writing_lore',
  '0015_writing_chapter_note',
] as const;

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const WORLD2_ID = '01900000-0000-7000-8000-000000000002';
const SOURCE_ASSET_ID = '01900000-0000-7000-8000-000000000010';
const THUMBNAIL_ASSET_ID = '01900000-0000-7000-8000-000000000011';
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const AT = 1_760_000_000_000;

type ReadyResult = Extract<DatabaseStartupResult, { status: 'ready' }>;
type Sqlite = ReturnType<typeof openDatabase>;

function expectReady(result: DatabaseStartupResult): ReadyResult {
  expect(result.status).toBe('ready');

  if (result.status !== 'ready') {
    throw new Error(`Se esperaba ready y llegó ${result.code}.`);
  }

  return result;
}

/** Fixture con las migraciones reales hasta 0015 (user_version 16). */
async function createPreviousFixture(test: TempDatabase): Promise<string> {
  const migrationsDir = join(test.rootDir, 'migrations-0015');
  const migrations = await Promise.all(
    PREVIOUS_TAGS.map(async (tag, index) => ({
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

/** Siembra dos mundos y dos assets con la forma del esquema previo. */
function seedPrevious(sqlite: Sqlite): void {
  const insertWorld = sqlite.prepare(
    `INSERT INTO worlds (id, name, slug, genres, status, language, settings, created_at, updated_at)
     VALUES (?, ?, ?, '[]', 'active', 'es', '{}', ?, ?)`,
  );

  insertWorld.run(WORLD_ID, 'Las Mareas Grises', 'las-mareas-grises', AT, AT);
  insertWorld.run(WORLD2_ID, 'El Faro Seco', 'el-faro-seco', AT, AT);

  const insertAsset = sqlite.prepare(
    `INSERT INTO assets (id, world_id, kind, relative_path, mime, size, hash, created_at)
     VALUES (?, ?, 'image', ?, 'image/webp', 128, ?, ?)`,
  );

  insertAsset.run(
    SOURCE_ASSET_ID,
    WORLD_ID,
    `worlds/${WORLD_ID}/${SOURCE_ASSET_ID}.webp`,
    HASH_A,
    AT,
  );
  insertAsset.run(
    THUMBNAIL_ASSET_ID,
    WORLD_ID,
    `worlds/${WORLD_ID}/${THUMBNAIL_ASSET_ID}.webp`,
    HASH_B,
    AT,
  );
}

interface MigratedFixture {
  readonly test: TempDatabase;
  readonly startup: ReadyResult;
  readonly sqlite: Sqlite;
  close(): void;
  cleanup(): Promise<void>;
}

/** Base con las migraciones hasta 0015 y datos, migrada al journal actual. */
async function createMigratedFixture(): Promise<MigratedFixture> {
  const test = await createTestDatabase();

  try {
    const fixtureDir = await createPreviousFixture(test);
    const previous = expectReady(
      await initializeDatabase({
        userDataDir: test.userDataDir,
        migrationsDir: fixtureDir,
      }),
    );
    const previousVersion = previous.schemaVersion;

    seedPrevious(previous.client.sqlite);
    closeDatabase(previous.client.sqlite);
    expect(previousVersion).toBe(16);

    const startup = expectReady(
      await initializeDatabase({
        userDataDir: test.userDataDir,
        migrationsDir: test.migrationsDir,
      }),
    );

    return {
      test,
      startup,
      sqlite: startup.client.sqlite,
      close: () => closeDatabase(startup.client.sqlite),
      cleanup: () => test.cleanup(),
    };
  } catch (error) {
    await test.cleanup();
    throw error;
  }
}

interface MapAssetRow {
  readonly id?: string;
  readonly worldId?: string;
  readonly name?: string;
  readonly category?: string;
  readonly mime?: string;
  readonly width?: number;
  readonly height?: number;
  readonly pivotX?: number;
  readonly pivotY?: number;
  readonly contentHash?: string;
  readonly sourceAssetId?: string | null;
  readonly thumbnailAssetId?: string | null;
  readonly createdAt?: number;
  readonly updatedAt?: number;
}

let nextMapAssetId = 1;

/** Inserta un asset de mapa válido salvo por los campos indicados. */
function insertMapAsset(sqlite: Sqlite, row: MapAssetRow = {}): string {
  const id =
    row.id ??
    `01900000-0000-7000-8000-0000000001${String(nextMapAssetId++).padStart(2, '0')}`;

  sqlite
    .prepare(
      `INSERT INTO map_assets (id, world_id, name, category, mime, width, height, pivot_x, pivot_y, content_hash, source_asset_id, thumbnail_asset_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      row.worldId ?? WORLD_ID,
      row.name ?? 'Sello de puerto',
      row.category ?? 'stamp',
      row.mime ?? 'image/webp',
      row.width ?? 64,
      row.height ?? 64,
      row.pivotX ?? 0.5,
      row.pivotY ?? 0.5,
      row.contentHash ?? HASH_A,
      row.sourceAssetId ?? null,
      row.thumbnailAssetId ?? null,
      row.createdAt ?? AT,
      row.updatedAt ?? AT,
    );

  return id;
}

function tableNames(sqlite: Sqlite): string[] {
  return (
    sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { readonly name: string }[]
  ).map((row) => row.name);
}

describe('migración 0016_map_assets', () => {
  it('aplica sobre una base 0015 y deja versión 17 con integridad limpia', async () => {
    const fixture = await createMigratedFixture();

    try {
      expect(fixture.startup.schemaVersion).toBe(17);
      expect(fixture.startup.appliedMigrations).toBe(1);
      expect(fixture.startup.backup).not.toBeNull();

      if (fixture.startup.backup !== null) {
        await expect(
          verifyBackup(fixture.startup.backup.directory),
        ).resolves.toMatchObject({ schemaVersion: 16, integrity: 'ok' });
      }

      expect(fixture.sqlite.pragma('user_version', { simple: true })).toBe(17);
      expect(fixture.sqlite.pragma('foreign_key_check')).toEqual([]);
      expect(fixture.sqlite.pragma('integrity_check', { simple: true })).toBe(
        'ok',
      );
      expect(tableNames(fixture.sqlite)).toContain('map_assets');
      expect(
        (
          fixture.sqlite.pragma('table_info(map_assets)') as {
            readonly name: string;
          }[]
        ).map((column) => column.name),
      ).toEqual([
        'id',
        'world_id',
        'name',
        'category',
        'mime',
        'width',
        'height',
        'pivot_x',
        'pivot_y',
        'content_hash',
        'source_asset_id',
        'thumbnail_asset_id',
        'created_at',
        'updated_at',
      ]);
      expect(
        (
          fixture.sqlite
            .prepare(
              "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'map_assets' AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name",
            )
            .all() as { readonly name: string }[]
        ).map((row) => row.name),
      ).toEqual([
        'map_assets_source_asset_idx',
        'map_assets_thumbnail_asset_idx',
        'map_assets_world_category_idx',
        'map_assets_world_hash_uq',
      ]);
      expect(
        fixture.sqlite
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'map_assets_world_hash_uq'",
          )
          .get(),
      ).toEqual({ name: 'map_assets_world_hash_uq' });
    } finally {
      fixture.close();
      await fixture.cleanup();
    }
  });

  it('borra en cascada los assets del mapa al borrar el mundo', async () => {
    const fixture = await createMigratedFixture();

    try {
      insertMapAsset(fixture.sqlite, { contentHash: HASH_A });
      insertMapAsset(fixture.sqlite, {
        worldId: WORLD2_ID,
        contentHash: HASH_B,
      });
      expect(
        fixture.sqlite
          .prepare('SELECT count(*) AS total FROM map_assets')
          .get(),
      ).toEqual({ total: 2 });

      // `assets.world_id` no cascadea desde el mundo, así que se vacía primero.
      fixture.sqlite
        .prepare('DELETE FROM assets WHERE world_id = ?')
        .run(WORLD_ID);
      fixture.sqlite.prepare('DELETE FROM worlds WHERE id = ?').run(WORLD_ID);

      expect(
        fixture.sqlite
          .prepare('SELECT world_id FROM map_assets ORDER BY world_id')
          .all(),
      ).toEqual([{ world_id: WORLD2_ID }]);
    } finally {
      fixture.close();
      await fixture.cleanup();
    }
  });

  it('el índice único evita duplicados en el mundo y permite el mismo hash en otro', async () => {
    const fixture = await createMigratedFixture();

    try {
      insertMapAsset(fixture.sqlite, { contentHash: HASH_A });

      expect(() =>
        insertMapAsset(fixture.sqlite, { contentHash: HASH_A }),
      ).toThrow();

      insertMapAsset(fixture.sqlite, {
        worldId: WORLD2_ID,
        contentHash: HASH_A,
      });

      expect(
        fixture.sqlite
          .prepare(
            'SELECT world_id, content_hash FROM map_assets ORDER BY world_id',
          )
          .all(),
      ).toEqual([
        { world_id: WORLD_ID, content_hash: HASH_A },
        { world_id: WORLD2_ID, content_hash: HASH_A },
      ]);
    } finally {
      fixture.close();
      await fixture.cleanup();
    }
  });

  it('aplica los CHECK de categoría, pivote, tamaño, hash y timestamps', async () => {
    const fixture = await createMigratedFixture();

    try {
      const invalid: readonly [string, MapAssetRow][] = [
        ['categoría desconocida', { category: 'icon' }],
        ['pivote X negativo', { pivotX: -0.1 }],
        ['pivote X mayor que 1', { pivotX: 1.1 }],
        ['pivote Y negativo', { pivotY: -0.5 }],
        ['pivote Y mayor que 1', { pivotY: 2 }],
        ['ancho cero', { width: 0 }],
        ['alto cero', { height: 0 }],
        ['alto negativo', { height: -1 }],
        ['hash corto', { contentHash: 'a'.repeat(63) }],
        ['hash largo', { contentHash: 'a'.repeat(65) }],
        ['hash no hexadecimal', { contentHash: `${'a'.repeat(63)}z` }],
        ['created_at negativo', { createdAt: -1 }],
        ['updated_at negativo', { updatedAt: -1 }],
      ];

      for (const [label, row] of invalid) {
        expect(() => insertMapAsset(fixture.sqlite, row), label).toThrow();
      }

      expect(
        fixture.sqlite
          .prepare('SELECT count(*) AS total FROM map_assets')
          .get(),
      ).toEqual({ total: 0 });

      // Los límites son inclusivos para el pivote y el hash mínimo válido.
      insertMapAsset(fixture.sqlite, {
        pivotX: 0,
        pivotY: 1,
        width: 1,
        height: 1,
        createdAt: 0,
        updatedAt: 0,
      });
      expect(
        fixture.sqlite
          .prepare('SELECT count(*) AS total FROM map_assets')
          .get(),
      ).toEqual({ total: 1 });
    } finally {
      fixture.close();
      await fixture.cleanup();
    }
  });

  it('admite assets opcionales NULL y los deja en NULL al borrar el asset', async () => {
    const fixture = await createMigratedFixture();

    try {
      insertMapAsset(fixture.sqlite, {
        contentHash: HASH_A,
        sourceAssetId: null,
        thumbnailAssetId: null,
      });
      insertMapAsset(fixture.sqlite, {
        contentHash: HASH_B,
        sourceAssetId: SOURCE_ASSET_ID,
        thumbnailAssetId: THUMBNAIL_ASSET_ID,
      });

      expect(() =>
        insertMapAsset(fixture.sqlite, {
          contentHash: 'c'.repeat(64),
          sourceAssetId: '01900000-0000-7000-8000-0000000000ff',
        }),
      ).toThrow();

      fixture.sqlite
        .prepare('DELETE FROM assets WHERE id IN (?, ?)')
        .run(SOURCE_ASSET_ID, THUMBNAIL_ASSET_ID);

      expect(
        fixture.sqlite
          .prepare(
            'SELECT source_asset_id, thumbnail_asset_id FROM map_assets ORDER BY content_hash',
          )
          .all(),
      ).toEqual([
        { source_asset_id: null, thumbnail_asset_id: null },
        { source_asset_id: null, thumbnail_asset_id: null },
      ]);
      expect(fixture.sqlite.pragma('foreign_key_check')).toEqual([]);
    } finally {
      fixture.close();
      await fixture.cleanup();
    }
  });

  it('el rollback de referencia elimina map_assets y la migración se reaplica sobre una copia', async () => {
    const fixture = await createMigratedFixture();
    const copyDir = join(fixture.test.rootDir, 'copia');
    const copyPath = join(copyDir, 'world-craft.sqlite');

    try {
      insertMapAsset(fixture.sqlite, { contentHash: HASH_A });
      fixture.close();

      await mkdir(copyDir, { recursive: true });
      await copyFile(fixture.test.paths.databaseFile, copyPath);

      const rollbackSql = await readFile(
        join(REPOSITORY_MIGRATIONS_DIR, 'rollback', '0016_map_assets.down.sql'),
        'utf8',
      );
      const database = openDatabase({ file: copyPath });

      try {
        database.exec(rollbackSql);

        expect(database.pragma('user_version', { simple: true })).toBe(16);
        expect(tableNames(database)).not.toContain('map_assets');
        expect(
          database
            .prepare('SELECT count(*) AS total FROM schema_migrations')
            .get(),
        ).toEqual({ total: 16 });
        expect(
          database
            .prepare(
              "SELECT count(*) AS total FROM schema_migrations WHERE id = '0016_map_assets'",
            )
            .get(),
        ).toEqual({ total: 0 });
        expect(database.pragma('foreign_key_check')).toEqual([]);
      } finally {
        closeDatabase(database);
      }

      // Se reaplica en un userData nuevo que contiene la copia con rollback.
      const replica = await createTestDatabase();

      try {
        await mkdir(replica.paths.dataDir, { recursive: true });
        await copyFile(copyPath, replica.paths.databaseFile);

        const reapplied = expectReady(
          await initializeDatabase({
            userDataDir: replica.userDataDir,
            migrationsDir: replica.migrationsDir,
          }),
        );

        try {
          expect(reapplied.schemaVersion).toBe(17);
          expect(reapplied.appliedMigrations).toBe(1);
          expect(reapplied.backup).not.toBeNull();
          expect(tableNames(reapplied.client.sqlite)).toContain('map_assets');
          // El rollback elimina la tabla con sus filas; reaplicar la crea vacía.
          expect(
            reapplied.client.sqlite
              .prepare('SELECT count(*) AS total FROM map_assets')
              .get(),
          ).toEqual({ total: 0 });
          expect(reapplied.client.sqlite.pragma('foreign_key_check')).toEqual(
            [],
          );
        } finally {
          closeDatabase(reapplied.client.sqlite);
        }
      } finally {
        await replica.cleanup();
      }
    } finally {
      await fixture.cleanup();
    }
  });
});
