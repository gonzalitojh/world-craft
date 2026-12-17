import { readdir, readFile } from 'node:fs/promises';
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
  REPOSITORY_MIGRATIONS_DIR,
} from '../helpers/temp-db';

const WRITING_MIGRATION = '0012_writing';
const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const CHAPTER_ID = '01900000-0000-7000-8000-000000000002';
const CHAPTER2_ID = '01900000-0000-7000-8000-000000000003';
const VERSION_ID = '01900000-0000-7000-8000-000000000004';
const VERSION2_ID = '01900000-0000-7000-8000-000000000005';
const IDEA_ID = '01900000-0000-7000-8000-000000000006';
const AT = 1_760_000_000_000;

type ReadyResult = Extract<DatabaseStartupResult, { status: 'ready' }>;

function expectReady(result: DatabaseStartupResult): ReadyResult {
  expect(result.status).toBe('ready');

  if (result.status !== 'ready') {
    throw new Error(`Se esperaba ready y llegó ${result.code}.`);
  }

  return result;
}

/**
 * Fixture con todas las migraciones reales salvo la de escritura.
 *
 * Deja la base en la versión previa (user_version 12) con el mismo SQL que se
 * habría aplicado en una instalación existente.
 */
async function createPreviousFixture(
  test: Awaited<ReturnType<typeof createTestDatabase>>,
): Promise<string> {
  const migrationsDir = join(test.rootDir, 'migrations-v12');
  const files = (await readdir(REPOSITORY_MIGRATIONS_DIR))
    .filter(
      (name) => name.endsWith('.sql') && name !== `${WRITING_MIGRATION}.sql`,
    )
    .sort();
  const migrations = await Promise.all(
    files.map(async (name) => ({
      tag: name.slice(0, -'.sql'.length),
      sql: await readFile(join(REPOSITORY_MIGRATIONS_DIR, name), 'utf8'),
    })),
  );

  await createMigrationFixture(migrationsDir, migrations);

  return migrationsDir;
}

function insertWorld(sqlite: ReturnType<typeof openDatabase>): void {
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
      AT,
      AT,
    );
}

describe('migración 0012_writing', () => {
  it('aplica sobre una base v12 con datos y crea capítulos, versiones e ideas', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      expect(previous.schemaVersion).toBe(12);
      insertWorld(previous.client.sqlite);
      previous.client.sqlite
        .prepare(
          'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
        )
        .run('locale', '"es-ES"', AT);
      closeDatabase(previous.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        expect(upgraded.schemaVersion).toBe(13);
        expect(upgraded.appliedMigrations).toBe(1);
        expect(upgraded.backup).not.toBeNull();

        if (upgraded.backup !== null) {
          await expect(
            verifyBackup(upgraded.backup.directory),
          ).resolves.toMatchObject({ schemaVersion: 12, integrity: 'ok' });
        }

        const sqlite = upgraded.client.sqlite;

        expect(sqlite.pragma('user_version', { simple: true })).toBe(13);
        expect(sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
        expect(sqlite.pragma('foreign_key_check')).toEqual([]);
        expect(
          sqlite.prepare('SELECT name FROM worlds WHERE id = ?').get(WORLD_ID),
        ).toEqual({ name: 'Las Mareas Grises' });
        expect(
          sqlite
            .prepare('SELECT value FROM app_settings WHERE key = ?')
            .get('locale'),
        ).toEqual({ value: '"es-ES"' });

        const objects = sqlite
          .prepare(
            'SELECT type, name FROM sqlite_master WHERE name IN (?, ?, ?, ?, ?)',
          )
          .all(
            'writing_chapters',
            'writing_chapter_versions',
            'writing_ideas',
            'writing_chapters_world_order_uq',
            'writing_chapter_versions_chapter_created_idx',
          ) as { readonly type: string; readonly name: string }[];

        expect(objects).toEqual(
          expect.arrayContaining([
            { type: 'table', name: 'writing_chapters' },
            { type: 'table', name: 'writing_chapter_versions' },
            { type: 'table', name: 'writing_ideas' },
            { type: 'index', name: 'writing_chapters_world_order_uq' },
            {
              type: 'index',
              name: 'writing_chapter_versions_chapter_created_idx',
            },
          ]),
        );
      } finally {
        closeDatabase(upgraded.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('aplica los CHECK del contrato y borra en cascada versiones e ideas', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      insertWorld(previous.client.sqlite);
      closeDatabase(previous.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        const sqlite = upgraded.client.sqlite;
        const document = JSON.stringify({
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Marea' }] },
          ],
        });
        const insertChapter = sqlite.prepare(
          `INSERT INTO writing_chapters (id, world_id, title, order_index, document, text, word_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        const insertVersion = sqlite.prepare(
          `INSERT INTO writing_chapter_versions (id, chapter_id, document, text, text_preview, origin, label, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        const insertIdea = sqlite.prepare(
          `INSERT INTO writing_ideas (id, world_id, text, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );

        insertChapter.run(
          CHAPTER_ID,
          WORLD_ID,
          'Capítulo uno',
          0,
          document,
          'Marea',
          1,
          AT,
          AT,
        );
        insertChapter.run(
          CHAPTER2_ID,
          WORLD_ID,
          'Capítulo dos',
          1,
          null,
          '',
          0,
          AT,
          AT,
        );
        insertVersion.run(
          VERSION_ID,
          CHAPTER_ID,
          document,
          'Marea',
          'Marea',
          'auto',
          null,
          AT,
        );
        insertVersion.run(
          VERSION2_ID,
          CHAPTER2_ID,
          null,
          '',
          '',
          'manual',
          'Antes de vaciar',
          AT,
        );
        insertIdea.run(
          IDEA_ID,
          WORLD_ID,
          'Una tormenta de sal',
          'open',
          AT,
          AT,
        );

        // Orden único por mundo y CHECK de título, documento, texto y recuento.
        expect(() =>
          insertChapter.run(
            '01900000-0000-7000-8000-000000000007',
            WORLD_ID,
            'Duplicado',
            0,
            null,
            '',
            0,
            AT,
            AT,
          ),
        ).toThrow();
        expect(() =>
          insertChapter.run(
            '01900000-0000-7000-8000-000000000008',
            WORLD_ID,
            '',
            2,
            null,
            '',
            0,
            AT,
            AT,
          ),
        ).toThrow();
        expect(() =>
          insertChapter.run(
            '01900000-0000-7000-8000-000000000009',
            WORLD_ID,
            'JSON roto',
            2,
            'no-json',
            '',
            0,
            AT,
            AT,
          ),
        ).toThrow();
        expect(() =>
          insertChapter.run(
            '01900000-0000-7000-8000-000000000010',
            WORLD_ID,
            'JSON array',
            2,
            '[]',
            '',
            0,
            AT,
            AT,
          ),
        ).toThrow();
        expect(() =>
          insertChapter.run(
            '01900000-0000-7000-8000-000000000011',
            WORLD_ID,
            'Recuento negativo',
            2,
            null,
            '',
            -1,
            AT,
            AT,
          ),
        ).toThrow();

        // Origen, etiqueta y preview de las versiones.
        expect(() =>
          insertVersion.run(
            '01900000-0000-7000-8000-000000000012',
            CHAPTER_ID,
            null,
            '',
            '',
            'otro',
            null,
            AT,
          ),
        ).toThrow();
        expect(() =>
          insertVersion.run(
            '01900000-0000-7000-8000-000000000013',
            CHAPTER_ID,
            null,
            '',
            '',
            'manual',
            'x'.repeat(121),
            AT,
          ),
        ).toThrow();
        expect(() =>
          insertVersion.run(
            '01900000-0000-7000-8000-000000000014',
            CHAPTER_ID,
            null,
            '',
            'x'.repeat(2_001),
            'auto',
            null,
            AT,
          ),
        ).toThrow();

        // Estado y texto de las ideas.
        expect(() =>
          insertIdea.run(
            '01900000-0000-7000-8000-000000000015',
            WORLD_ID,
            'Idea',
            'hecha',
            AT,
            AT,
          ),
        ).toThrow();
        expect(() =>
          insertIdea.run(
            '01900000-0000-7000-8000-000000000016',
            WORLD_ID,
            '',
            'open',
            AT,
            AT,
          ),
        ).toThrow();

        // Eliminar un capítulo se lleva sus versiones, no las del otro.
        sqlite
          .prepare('DELETE FROM writing_chapters WHERE id = ?')
          .run(CHAPTER_ID);
        expect(
          sqlite
            .prepare(
              'SELECT count(*) AS total FROM writing_chapter_versions WHERE chapter_id = ?',
            )
            .get(CHAPTER_ID),
        ).toEqual({ total: 0 });
        expect(
          sqlite
            .prepare(
              'SELECT count(*) AS total FROM writing_chapter_versions WHERE id = ?',
            )
            .get(VERSION2_ID),
        ).toEqual({ total: 1 });

        // Eliminar el mundo se lleva capítulos, versiones e ideas.
        sqlite.prepare('DELETE FROM worlds WHERE id = ?').run(WORLD_ID);

        for (const table of [
          'writing_chapters',
          'writing_chapter_versions',
          'writing_ideas',
        ] as const) {
          expect(
            sqlite.prepare(`SELECT count(*) AS total FROM ${table}`).get(),
          ).toEqual({ total: 0 });
        }
      } finally {
        closeDatabase(upgraded.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('el rollback de referencia deja v12 sin tablas de escritura y se reaplica', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );
      insertWorld(previous.client.sqlite);
      closeDatabase(previous.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );
      closeDatabase(upgraded.client.sqlite);

      const rollbackSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          `${WRITING_MIGRATION}.down.sql`,
        ),
        'utf8',
      );
      const database = openDatabase({ file: test.paths.databaseFile });

      try {
        database.exec(rollbackSql);

        expect(database.pragma('user_version', { simple: true })).toBe(12);
        expect(
          database
            .prepare(
              "SELECT count(*) AS total FROM sqlite_master WHERE name IN ('writing_chapters', 'writing_chapter_versions', 'writing_ideas')",
            )
            .get(),
        ).toEqual({ total: 0 });
        expect(
          database
            .prepare('SELECT name FROM worlds WHERE id = ?')
            .get(WORLD_ID),
        ).toEqual({ name: 'Las Mareas Grises' });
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
        expect(reapplied.schemaVersion).toBe(13);
        expect(reapplied.appliedMigrations).toBe(1);
        expect(reapplied.backup).not.toBeNull();
        expect(
          reapplied.client.sqlite
            .prepare(
              "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'writing_chapters'",
            )
            .get(),
        ).toEqual({ name: 'writing_chapters' });
      } finally {
        closeDatabase(reapplied.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });
});
