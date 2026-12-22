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
const WRITING_BOOKS_MIGRATION = '0013_writing_books';
const WRITING_LORE_MIGRATION = '0014_writing_lore';
const WRITING_CHAPTER_NOTE_MIGRATION = '0015_writing_chapter_note';
const MAP_ASSETS_MIGRATION = '0016_map_assets';
const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const CHAPTER_ID = '01900000-0000-7000-8000-000000000002';
const CHAPTER2_ID = '01900000-0000-7000-8000-000000000003';
const VERSION_ID = '01900000-0000-7000-8000-000000000004';
const VERSION2_ID = '01900000-0000-7000-8000-000000000005';
const IDEA_ID = '01900000-0000-7000-8000-000000000006';
const WORLD2_ID = '01900000-0000-7000-8000-000000000020';
const BOOK2_ID = '01900000-0000-7000-8000-000000000021';
const CHAPTER3_ID = '01900000-0000-7000-8000-000000000022';
const CHAPTER4_ID = '01900000-0000-7000-8000-000000000023';
const NOTE_ID = '01900000-0000-7000-8000-000000000030';
const NOTE2_ID = '01900000-0000-7000-8000-000000000033';
const LEXICON_ID = '01900000-0000-7000-8000-000000000031';
const BOOK_ID = '01900000-0000-7000-8000-000000000040';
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
 * Fixture con todas las migraciones reales salvo las indicadas.
 *
 * Deja la base en la versión previa con el mismo SQL que se habría aplicado en
 * una instalación existente.
 */
async function createPreviousFixture(
  test: Awaited<ReturnType<typeof createTestDatabase>>,
  excluded: readonly string[],
): Promise<string> {
  const migrationsDir = join(test.rootDir, `migrations-${excluded.join('-')}`);
  const files = (await readdir(REPOSITORY_MIGRATIONS_DIR))
    .filter(
      (name) =>
        name.endsWith('.sql') &&
        !excluded.includes(name.slice(0, -'.sql'.length)),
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

function insertWorld(
  sqlite: ReturnType<typeof openDatabase>,
  world: {
    readonly id?: string;
    readonly name?: string;
    readonly slug?: string;
  } = {},
): void {
  sqlite
    .prepare(
      `INSERT INTO worlds (id, name, slug, summary, genres, status, language, settings, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      world.id ?? WORLD_ID,
      world.name ?? 'Las Mareas Grises',
      world.slug ?? 'las-mareas-grises',
      'Un archipiélago de niebla',
      '["Fantasía"]',
      'active',
      'es',
      '{}',
      AT,
      AT,
    );
}

/** Inserta un capítulo con la forma de `writing_chapters` en v13. */
function insertChapterAtV13(
  sqlite: ReturnType<typeof openDatabase>,
  chapter: {
    readonly id: string;
    readonly worldId: string;
    readonly orderIndex: number;
    readonly title?: string;
    readonly document?: string | null;
    readonly text?: string;
    readonly wordCount?: number;
  },
): void {
  sqlite
    .prepare(
      `INSERT INTO writing_chapters (id, world_id, title, order_index, document, text, word_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      chapter.id,
      chapter.worldId,
      chapter.title ?? 'Capítulo',
      chapter.orderIndex,
      chapter.document ?? null,
      chapter.text ?? '',
      chapter.wordCount ?? 0,
      AT,
      AT,
    );
}

/** Inserta un capítulo con la forma de `writing_chapters` en v14. */
function insertChapterAtV14(
  sqlite: ReturnType<typeof openDatabase>,
  chapter: {
    readonly id: string;
    readonly worldId: string;
    readonly bookId: string;
    readonly orderIndex: number;
    readonly title?: string;
    readonly summary?: string | null;
    readonly document?: string | null;
    readonly text?: string;
    readonly wordCount?: number;
  },
): void {
  sqlite
    .prepare(
      `INSERT INTO writing_chapters (id, world_id, book_id, title, summary, order_index, document, text, word_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      chapter.id,
      chapter.worldId,
      chapter.bookId,
      chapter.title ?? 'Capítulo',
      chapter.summary ?? null,
      chapter.orderIndex,
      chapter.document ?? null,
      chapter.text ?? '',
      chapter.wordCount ?? 0,
      AT,
      AT,
    );
}

/** Inserta un libro con la forma de `writing_books` en v14. */
function insertBookAtV14(
  sqlite: ReturnType<typeof openDatabase>,
  book: {
    readonly id: string;
    readonly worldId: string;
    readonly orderIndex?: number;
  },
): void {
  sqlite
    .prepare(
      `INSERT INTO writing_books (id, world_id, title, description, order_index, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(book.id, book.worldId, 'Manuscrito', '', book.orderIndex ?? 0, AT, AT);
}

/** Identificador del libro inicial de un mundo o error si no existe. */
function initialBookId(
  sqlite: ReturnType<typeof openDatabase>,
  worldId: string,
): string {
  const row = sqlite
    .prepare(
      'SELECT id FROM writing_books WHERE world_id = ? AND order_index = 0',
    )
    .get(worldId) as { readonly id: string } | undefined;

  if (row === undefined) {
    throw new Error(`El mundo ${worldId} no tiene libro inicial.`);
  }

  return row.id;
}

describe('migración 0012_writing', () => {
  it('aplica sobre una base v12 con datos y crea capítulos, versiones e ideas', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_MIGRATION,
      WRITING_BOOKS_MIGRATION,
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);
    const upgradeDir = await createPreviousFixture(test, [
      WRITING_BOOKS_MIGRATION,
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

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
          migrationsDir: upgradeDir,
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
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_MIGRATION,
      WRITING_BOOKS_MIGRATION,
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);
    const upgradeDir = await createPreviousFixture(test, [
      WRITING_BOOKS_MIGRATION,
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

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
          migrationsDir: upgradeDir,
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
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_MIGRATION,
      WRITING_BOOKS_MIGRATION,
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);
    const upgradeDir = await createPreviousFixture(test, [
      WRITING_BOOKS_MIGRATION,
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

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
          migrationsDir: upgradeDir,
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
          migrationsDir: upgradeDir,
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

describe('migración 0013_writing_books', () => {
  it('crea un libro inicial por mundo y conserva capítulos, versiones e ideas', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_BOOKS_MIGRATION,
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      expect(previous.schemaVersion).toBe(13);

      const sqlite = previous.client.sqlite;
      const document = JSON.stringify({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Marea' }] },
        ],
      });

      insertWorld(sqlite);
      insertWorld(sqlite, {
        id: WORLD2_ID,
        name: 'El Faro Seco',
        slug: 'el-faro-seco',
      });
      insertChapterAtV13(sqlite, {
        id: CHAPTER_ID,
        worldId: WORLD_ID,
        orderIndex: 0,
        document,
        text: 'Marea',
        wordCount: 1,
      });
      insertChapterAtV13(sqlite, {
        id: CHAPTER2_ID,
        worldId: WORLD_ID,
        orderIndex: 1,
      });
      insertChapterAtV13(sqlite, {
        id: CHAPTER3_ID,
        worldId: WORLD2_ID,
        orderIndex: 0,
        title: 'Faro',
        text: 'Faro',
        wordCount: 1,
      });
      sqlite
        .prepare(
          `INSERT INTO writing_chapter_versions (id, chapter_id, document, text, text_preview, origin, label, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          VERSION_ID,
          CHAPTER_ID,
          document,
          'Marea',
          'Marea',
          'auto',
          null,
          AT,
        );
      sqlite
        .prepare(
          `INSERT INTO writing_ideas (id, world_id, text, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(IDEA_ID, WORLD_ID, 'Una tormenta de sal', 'open', AT, AT);

      closeDatabase(sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        expect(upgraded.schemaVersion).toBe(17);
        expect(upgraded.appliedMigrations).toBe(4);
        expect(upgraded.backup).not.toBeNull();

        if (upgraded.backup !== null) {
          await expect(
            verifyBackup(upgraded.backup.directory),
          ).resolves.toMatchObject({ schemaVersion: 13, integrity: 'ok' });
        }

        const migrated = upgraded.client.sqlite;

        expect(migrated.pragma('user_version', { simple: true })).toBe(17);
        expect(migrated.pragma('integrity_check', { simple: true })).toBe('ok');
        expect(migrated.pragma('foreign_key_check')).toEqual([]);

        expect(
          migrated
            .prepare(
              `SELECT world_id, title, description, order_index
               FROM writing_books ORDER BY world_id`,
            )
            .all(),
        ).toEqual([
          {
            world_id: WORLD_ID,
            title: 'Manuscrito',
            description: '',
            order_index: 0,
          },
          {
            world_id: WORLD2_ID,
            title: 'Manuscrito',
            description: '',
            order_index: 0,
          },
        ]);

        const bookId = initialBookId(migrated, WORLD_ID);
        const otherWorldBookId = initialBookId(migrated, WORLD2_ID);

        expect(
          migrated
            .prepare(
              `SELECT id, world_id, book_id, title, summary, order_index, document, text, word_count, created_at, updated_at
               FROM writing_chapters ORDER BY world_id, order_index`,
            )
            .all(),
        ).toEqual([
          {
            id: CHAPTER_ID,
            world_id: WORLD_ID,
            book_id: bookId,
            title: 'Capítulo',
            summary: null,
            order_index: 0,
            document,
            text: 'Marea',
            word_count: 1,
            created_at: AT,
            updated_at: AT,
          },
          {
            id: CHAPTER2_ID,
            world_id: WORLD_ID,
            book_id: bookId,
            title: 'Capítulo',
            summary: null,
            order_index: 1,
            document: null,
            text: '',
            word_count: 0,
            created_at: AT,
            updated_at: AT,
          },
          {
            id: CHAPTER3_ID,
            world_id: WORLD2_ID,
            book_id: otherWorldBookId,
            title: 'Faro',
            summary: null,
            order_index: 0,
            document: null,
            text: 'Faro',
            word_count: 1,
            created_at: AT,
            updated_at: AT,
          },
        ]);

        expect(
          migrated
            .prepare(
              'SELECT id, chapter_id, origin FROM writing_chapter_versions',
            )
            .all(),
        ).toEqual([{ id: VERSION_ID, chapter_id: CHAPTER_ID, origin: 'auto' }]);
        expect(
          migrated.prepare('SELECT id, status FROM writing_ideas').all(),
        ).toEqual([{ id: IDEA_ID, status: 'open' }]);
      } finally {
        closeDatabase(upgraded.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('exige un libro del mismo mundo, ordena por libro y limita el resumen', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_BOOKS_MIGRATION,
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      insertWorld(previous.client.sqlite);
      insertWorld(previous.client.sqlite, {
        id: WORLD2_ID,
        name: 'El Faro Seco',
        slug: 'el-faro-seco',
      });
      insertChapterAtV13(previous.client.sqlite, {
        id: CHAPTER_ID,
        worldId: WORLD_ID,
        orderIndex: 0,
      });
      closeDatabase(previous.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        const sqlite = upgraded.client.sqlite;
        const bookId = initialBookId(sqlite, WORLD_ID);
        const otherWorldBookId = initialBookId(sqlite, WORLD2_ID);

        sqlite
          .prepare(
            `INSERT INTO writing_books (id, world_id, title, description, order_index, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(BOOK2_ID, WORLD_ID, 'Segundo libro', 'Otra línea', 1, AT, AT);

        // El mismo orden puede repetirse en libros distintos.
        insertChapterAtV14(sqlite, {
          id: CHAPTER2_ID,
          worldId: WORLD_ID,
          bookId: BOOK2_ID,
          orderIndex: 0,
        });
        insertChapterAtV14(sqlite, {
          id: CHAPTER3_ID,
          worldId: WORLD_ID,
          bookId,
          orderIndex: 5,
        });

        // Un libro de otro mundo no es válido para el capítulo.
        expect(() =>
          insertChapterAtV14(sqlite, {
            id: CHAPTER4_ID,
            worldId: WORLD_ID,
            bookId: otherWorldBookId,
            orderIndex: 1,
          }),
        ).toThrow();
        // Ni un capítulo sin libro.
        expect(() =>
          sqlite
            .prepare(
              `INSERT INTO writing_chapters (id, world_id, book_id, title, order_index, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(CHAPTER4_ID, WORLD_ID, null, 'Sin libro', 1, AT, AT),
        ).toThrow();
        // El orden es único dentro del libro.
        expect(() =>
          insertChapterAtV14(sqlite, {
            id: CHAPTER4_ID,
            worldId: WORLD_ID,
            bookId,
            orderIndex: 5,
          }),
        ).toThrow();

        // El resumen admite `NULL` y el límite del contrato.
        insertChapterAtV14(sqlite, {
          id: CHAPTER4_ID,
          worldId: WORLD_ID,
          bookId,
          orderIndex: 6,
          summary: 'x'.repeat(280),
        });
        expect(() =>
          insertChapterAtV14(sqlite, {
            id: '01900000-0000-7000-8000-000000000024',
            worldId: WORLD_ID,
            bookId,
            orderIndex: 7,
            summary: 'x'.repeat(281),
          }),
        ).toThrow();

        // Eliminar un libro arrastra sus capítulos y versiones.
        sqlite
          .prepare(
            `INSERT INTO writing_chapter_versions (id, chapter_id, document, text, text_preview, origin, label, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(VERSION_ID, CHAPTER2_ID, null, '', '', 'auto', null, AT);
        sqlite.prepare('DELETE FROM writing_books WHERE id = ?').run(BOOK2_ID);

        expect(
          sqlite
            .prepare(
              'SELECT count(*) AS total FROM writing_chapters WHERE book_id = ?',
            )
            .get(BOOK2_ID),
        ).toEqual({ total: 0 });
        expect(
          sqlite
            .prepare(
              'SELECT count(*) AS total FROM writing_chapter_versions WHERE chapter_id = ?',
            )
            .get(CHAPTER2_ID),
        ).toEqual({ total: 0 });
      } finally {
        closeDatabase(upgraded.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('el rollback de referencia vuelve a v13, conserva el contenido y se reaplica', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_BOOKS_MIGRATION,
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      insertWorld(previous.client.sqlite);
      insertChapterAtV13(previous.client.sqlite, {
        id: CHAPTER_ID,
        worldId: WORLD_ID,
        orderIndex: 0,
        text: 'Marea',
        wordCount: 1,
      });
      insertChapterAtV13(previous.client.sqlite, {
        id: CHAPTER2_ID,
        worldId: WORLD_ID,
        orderIndex: 1,
      });
      previous.client.sqlite
        .prepare(
          `INSERT INTO writing_chapter_versions (id, chapter_id, document, text, text_preview, origin, label, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(VERSION_ID, CHAPTER_ID, null, 'Marea', 'Marea', 'auto', null, AT);
      closeDatabase(previous.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );
      closeDatabase(upgraded.client.sqlite);

      const rollbackMapAssetsSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          `${MAP_ASSETS_MIGRATION}.down.sql`,
        ),
        'utf8',
      );
      const rollbackChapterNoteSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          `${WRITING_CHAPTER_NOTE_MIGRATION}.down.sql`,
        ),
        'utf8',
      );
      const rollbackLoreSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          `${WRITING_LORE_MIGRATION}.down.sql`,
        ),
        'utf8',
      );
      const rollbackSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          `${WRITING_BOOKS_MIGRATION}.down.sql`,
        ),
        'utf8',
      );
      const database = openDatabase({ file: test.paths.databaseFile });

      try {
        database.exec(rollbackMapAssetsSql);
        database.exec(rollbackChapterNoteSql);
        database.exec(rollbackLoreSql);
        database.exec(rollbackSql);

        expect(database.pragma('user_version', { simple: true })).toBe(13);
        expect(
          database
            .prepare(
              "SELECT count(*) AS total FROM sqlite_master WHERE name = 'writing_books'",
            )
            .get(),
        ).toEqual({ total: 0 });

        const columns = (
          database.prepare('PRAGMA table_info(writing_chapters)').all() as {
            readonly name: string;
          }[]
        ).map((column) => column.name);

        expect(columns).not.toContain('book_id');
        expect(columns).not.toContain('summary');
        expect(
          database
            .prepare(
              'SELECT id, world_id, order_index, text, word_count FROM writing_chapters ORDER BY order_index',
            )
            .all(),
        ).toEqual([
          {
            id: CHAPTER_ID,
            world_id: WORLD_ID,
            order_index: 0,
            text: 'Marea',
            word_count: 1,
          },
          {
            id: CHAPTER2_ID,
            world_id: WORLD_ID,
            order_index: 1,
            text: '',
            word_count: 0,
          },
        ]);
        expect(
          database
            .prepare('SELECT count(*) AS total FROM writing_chapter_versions')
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
        expect(reapplied.appliedMigrations).toBe(4);
        expect(reapplied.backup).not.toBeNull();
        const bookId = initialBookId(reapplied.client.sqlite, WORLD_ID);

        expect(
          reapplied.client.sqlite
            .prepare(
              'SELECT book_id FROM writing_chapters ORDER BY order_index',
            )
            .all(),
        ).toEqual([{ book_id: bookId }, { book_id: bookId }]);
      } finally {
        closeDatabase(reapplied.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });
});

describe('migración 0014_writing_lore', () => {
  it('añade estado y separadores por defecto y borra notas y léxico en cascada', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      expect(previous.schemaVersion).toBe(14);

      insertWorld(previous.client.sqlite);
      insertWorld(previous.client.sqlite, {
        id: WORLD2_ID,
        name: 'El Faro Seco',
        slug: 'el-faro-seco',
      });
      insertBookAtV14(previous.client.sqlite, {
        id: BOOK_ID,
        worldId: WORLD_ID,
      });
      insertBookAtV14(previous.client.sqlite, {
        id: BOOK2_ID,
        worldId: WORLD2_ID,
      });
      insertChapterAtV14(previous.client.sqlite, {
        id: CHAPTER_ID,
        worldId: WORLD_ID,
        bookId: initialBookId(previous.client.sqlite, WORLD_ID),
        orderIndex: 0,
        text: 'Marea',
        wordCount: 1,
      });
      insertChapterAtV14(previous.client.sqlite, {
        id: CHAPTER2_ID,
        worldId: WORLD2_ID,
        bookId: initialBookId(previous.client.sqlite, WORLD2_ID),
        orderIndex: 0,
      });
      closeDatabase(previous.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        expect(upgraded.schemaVersion).toBe(17);
        expect(upgraded.appliedMigrations).toBe(3);
        expect(upgraded.backup).not.toBeNull();

        if (upgraded.backup !== null) {
          await expect(
            verifyBackup(upgraded.backup.directory),
          ).resolves.toMatchObject({ schemaVersion: 14, integrity: 'ok' });
        }

        const sqlite = upgraded.client.sqlite;

        expect(sqlite.pragma('user_version', { simple: true })).toBe(17);
        expect(sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
        expect(sqlite.pragma('foreign_key_check')).toEqual([]);

        // Las filas existentes conservan su contenido y reciben los valores
        // por defecto de las columnas nuevas.
        expect(
          sqlite
            .prepare(
              'SELECT id, status, separators, text, word_count FROM writing_chapters ORDER BY id',
            )
            .all(),
        ).toEqual([
          {
            id: CHAPTER_ID,
            status: 'draft',
            separators: '[]',
            text: 'Marea',
            word_count: 1,
          },
          {
            id: CHAPTER2_ID,
            status: 'draft',
            separators: '[]',
            text: '',
            word_count: 0,
          },
        ]);

        sqlite
          .prepare(
            `INSERT INTO writing_margin_notes (id, chapter_id, text, resolved, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(NOTE_ID, CHAPTER_ID, 'Revisar la marea', 0, AT, AT);
        sqlite
          .prepare(
            `INSERT INTO writing_lexicon (id, world_id, term, category, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(LEXICON_ID, WORLD_ID, 'Marea', 'term', AT, AT);

        // Borrar el capítulo se lleva sus notas.
        sqlite
          .prepare('DELETE FROM writing_chapters WHERE id = ?')
          .run(CHAPTER_ID);
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM writing_margin_notes')
            .get(),
        ).toEqual({ total: 0 });

        // Una nota viva cae al borrar el mundo de su capítulo, aunque el
        // capítulo no se borre antes.
        sqlite
          .prepare(
            `INSERT INTO writing_margin_notes (id, chapter_id, text, resolved, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(NOTE2_ID, CHAPTER2_ID, 'Otra nota', 0, AT, AT);
        sqlite.prepare('DELETE FROM worlds WHERE id = ?').run(WORLD2_ID);
        expect(
          sqlite
            .prepare('SELECT count(*) AS total FROM writing_margin_notes')
            .get(),
        ).toEqual({ total: 0 });
        expect(
          sqlite
            .prepare(
              'SELECT count(*) AS total FROM writing_chapters WHERE world_id = ?',
            )
            .get(WORLD2_ID),
        ).toEqual({ total: 0 });

        // Borrar el mundo se lleva su léxico y sus capítulos.
        sqlite.prepare('DELETE FROM worlds WHERE id = ?').run(WORLD_ID);
        expect(
          sqlite.prepare('SELECT count(*) AS total FROM writing_lexicon').get(),
        ).toEqual({ total: 0 });
        expect(
          sqlite
            .prepare(
              'SELECT count(*) AS total FROM writing_chapters WHERE world_id = ?',
            )
            .get(WORLD_ID),
        ).toEqual({ total: 0 });
      } finally {
        closeDatabase(upgraded.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('aplica los CHECK del contrato y exige término único por mundo', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      insertWorld(previous.client.sqlite);
      insertWorld(previous.client.sqlite, {
        id: WORLD2_ID,
        name: 'El Faro Seco',
        slug: 'el-faro-seco',
      });
      insertBookAtV14(previous.client.sqlite, {
        id: BOOK_ID,
        worldId: WORLD_ID,
      });
      insertChapterAtV14(previous.client.sqlite, {
        id: CHAPTER_ID,
        worldId: WORLD_ID,
        bookId: initialBookId(previous.client.sqlite, WORLD_ID),
        orderIndex: 0,
      });
      closeDatabase(previous.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        const sqlite = upgraded.client.sqlite;
        const setStatus = sqlite.prepare(
          'UPDATE writing_chapters SET status = ? WHERE id = ?',
        );
        const setSeparators = sqlite.prepare(
          'UPDATE writing_chapters SET separators = ? WHERE id = ?',
        );

        // Estado y separadores del capítulo.
        expect(() => setStatus.run('hecho', CHAPTER_ID)).toThrow();
        expect(() => setSeparators.run('no-json', CHAPTER_ID)).toThrow();
        expect(() => setSeparators.run('{}', CHAPTER_ID)).toThrow();
        expect(() =>
          setSeparators.run(
            JSON.stringify(
              Array.from({ length: 101 }, (_, index) => ({
                id: `escena-${index}`,
                blockIndex: index,
              })),
            ),
            CHAPTER_ID,
          ),
        ).toThrow();
        expect(() =>
          setSeparators.run(
            JSON.stringify(
              Array.from({ length: 100 }, (_, index) => ({
                id: 'x'.repeat(300),
                blockIndex: index,
              })),
            ),
            CHAPTER_ID,
          ),
        ).toThrow();

        // Los valores válidos en el límite se aceptan.
        setSeparators.run(
          JSON.stringify([{ id: 'escena-1', blockIndex: 0 }]),
          CHAPTER_ID,
        );
        setStatus.run('done', CHAPTER_ID);

        const insertNote = sqlite.prepare(
          `INSERT INTO writing_margin_notes (id, chapter_id, text, resolved, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );

        // Texto, resuelta y timestamps de las notas.
        expect(() =>
          insertNote.run(NOTE_ID, CHAPTER_ID, '', 0, AT, AT),
        ).toThrow();
        expect(() =>
          insertNote.run(NOTE_ID, CHAPTER_ID, 'x'.repeat(2001), 0, AT, AT),
        ).toThrow();
        expect(() =>
          insertNote.run(NOTE_ID, CHAPTER_ID, 'nota', 2, AT, AT),
        ).toThrow();
        expect(() =>
          insertNote.run(NOTE_ID, CHAPTER_ID, 'nota', 0, -1, AT),
        ).toThrow();
        insertNote.run(NOTE_ID, CHAPTER_ID, 'x'.repeat(2000), 1, AT, AT);

        const insertTerm = sqlite.prepare(
          `INSERT INTO writing_lexicon (id, world_id, term, category, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );

        // Término, categoría y timestamps del léxico.
        expect(() =>
          insertTerm.run(LEXICON_ID, WORLD_ID, '', 'other', AT, AT),
        ).toThrow();
        expect(() =>
          insertTerm.run(
            LEXICON_ID,
            WORLD_ID,
            'x'.repeat(121),
            'other',
            AT,
            AT,
          ),
        ).toThrow();
        expect(() =>
          insertTerm.run(LEXICON_ID, WORLD_ID, 'Marea', 'otra', AT, AT),
        ).toThrow();
        expect(() =>
          insertTerm.run(LEXICON_ID, WORLD_ID, 'Marea', 'other', -1, AT),
        ).toThrow();

        // El término es único dentro de un mundo, aunque cambie la categoría.
        insertTerm.run(LEXICON_ID, WORLD_ID, 'Marea', 'proper-noun', AT, AT);
        expect(() =>
          insertTerm.run(
            '01900000-0000-7000-8000-000000000032',
            WORLD_ID,
            'Marea',
            'place',
            AT,
            AT,
          ),
        ).toThrow();
        // El mismo término sí puede existir en otro mundo.
        insertTerm.run(
          '01900000-0000-7000-8000-000000000032',
          WORLD2_ID,
          'Marea',
          'place',
          AT,
          AT,
        );
      } finally {
        closeDatabase(upgraded.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('el rollback de referencia vuelve a v14, conserva los capítulos y se reaplica', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_LORE_MIGRATION,
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      insertWorld(previous.client.sqlite);
      insertBookAtV14(previous.client.sqlite, {
        id: BOOK_ID,
        worldId: WORLD_ID,
      });

      insertChapterAtV14(previous.client.sqlite, {
        id: CHAPTER_ID,
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        orderIndex: 0,
        text: 'Marea',
        wordCount: 1,
      });
      closeDatabase(previous.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      upgraded.client.sqlite
        .prepare(
          `INSERT INTO writing_margin_notes (id, chapter_id, text, resolved, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(NOTE_ID, CHAPTER_ID, 'Revisar la marea', 0, AT, AT);
      upgraded.client.sqlite
        .prepare(
          `INSERT INTO writing_lexicon (id, world_id, term, category, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(LEXICON_ID, WORLD_ID, 'Marea', 'term', AT, AT);
      closeDatabase(upgraded.client.sqlite);

      const rollbackMapAssetsSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          `${MAP_ASSETS_MIGRATION}.down.sql`,
        ),
        'utf8',
      );
      const rollbackChapterNoteSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          `${WRITING_CHAPTER_NOTE_MIGRATION}.down.sql`,
        ),
        'utf8',
      );
      const rollbackSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          `${WRITING_LORE_MIGRATION}.down.sql`,
        ),
        'utf8',
      );
      const database = openDatabase({ file: test.paths.databaseFile });

      try {
        database.exec(rollbackMapAssetsSql);
        database.exec(rollbackChapterNoteSql);
        database.exec(rollbackSql);

        expect(database.pragma('user_version', { simple: true })).toBe(14);
        expect(
          database
            .prepare(
              "SELECT count(*) AS total FROM sqlite_master WHERE name IN ('writing_margin_notes', 'writing_lexicon')",
            )
            .get(),
        ).toEqual({ total: 0 });
        expect(
          database
            .prepare(
              'SELECT count(*) AS total FROM schema_migrations WHERE id = ?',
            )
            .get(WRITING_LORE_MIGRATION),
        ).toEqual({ total: 0 });

        const columns = (
          database.prepare('PRAGMA table_info(writing_chapters)').all() as {
            readonly name: string;
          }[]
        ).map((column) => column.name);

        expect(columns).not.toContain('status');
        expect(columns).not.toContain('separators');
        expect(columns).not.toContain('author_note');
        expect(
          database
            .prepare(
              'SELECT id, world_id, book_id, text, word_count FROM writing_chapters',
            )
            .all(),
        ).toEqual([
          {
            id: CHAPTER_ID,
            world_id: WORLD_ID,
            book_id: BOOK_ID,
            text: 'Marea',
            word_count: 1,
          },
        ]);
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
        expect(reapplied.appliedMigrations).toBe(3);
        expect(reapplied.backup).not.toBeNull();
        expect(
          reapplied.client.sqlite
            .prepare(
              'SELECT status, separators, author_note FROM writing_chapters',
            )
            .all(),
        ).toEqual([{ status: 'draft', separators: '[]', author_note: null }]);
      } finally {
        closeDatabase(reapplied.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });
});

describe('migración 0015_writing_chapter_note', () => {
  it('añade la nota única nullable sin tocar capítulos ni notas al margen', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      expect(previous.schemaVersion).toBe(15);

      insertWorld(previous.client.sqlite);
      insertBookAtV14(previous.client.sqlite, {
        id: BOOK_ID,
        worldId: WORLD_ID,
      });
      insertChapterAtV14(previous.client.sqlite, {
        id: CHAPTER_ID,
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        orderIndex: 0,
        text: 'Marea',
        wordCount: 1,
      });
      previous.client.sqlite
        .prepare(
          `INSERT INTO writing_margin_notes (id, chapter_id, text, resolved, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(NOTE_ID, CHAPTER_ID, 'Revisar la marea', 0, AT, AT);
      closeDatabase(previous.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      try {
        expect(upgraded.schemaVersion).toBe(17);
        expect(upgraded.appliedMigrations).toBe(2);
        expect(upgraded.backup).not.toBeNull();

        if (upgraded.backup !== null) {
          await expect(
            verifyBackup(upgraded.backup.directory),
          ).resolves.toMatchObject({ schemaVersion: 15, integrity: 'ok' });
        }

        const sqlite = upgraded.client.sqlite;

        expect(sqlite.pragma('user_version', { simple: true })).toBe(17);
        expect(sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
        expect(sqlite.pragma('foreign_key_check')).toEqual([]);

        // Las filas existentes quedan sin nota y las notas al margen intactas.
        expect(
          sqlite.prepare('SELECT id, author_note FROM writing_chapters').all(),
        ).toEqual([{ id: CHAPTER_ID, author_note: null }]);
        expect(
          sqlite
            .prepare('SELECT id, chapter_id, text FROM writing_margin_notes')
            .all(),
        ).toEqual([
          { id: NOTE_ID, chapter_id: CHAPTER_ID, text: 'Revisar la marea' },
        ]);

        // El límite del contrato acepta justo 2000 y rechaza 2001; `NULL` y
        // los saltos de línea son válidos.
        const setNote = sqlite.prepare(
          'UPDATE writing_chapters SET author_note = ? WHERE id = ?',
        );
        setNote.run('Mara duda antes de cruzar.\nEl guía lo nota.', CHAPTER_ID);
        setNote.run('x'.repeat(2000), CHAPTER_ID);
        expect(() => setNote.run('x'.repeat(2001), CHAPTER_ID)).toThrow();
        setNote.run(null, CHAPTER_ID);
      } finally {
        closeDatabase(upgraded.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });

  it('el rollback de referencia vuelve a v15, conserva el contenido y se reaplica', async () => {
    const test = await createTestDatabase();
    const fixtureDir = await createPreviousFixture(test, [
      WRITING_CHAPTER_NOTE_MIGRATION,
      MAP_ASSETS_MIGRATION,
    ]);

    try {
      const previous = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: fixtureDir,
        }),
      );

      insertWorld(previous.client.sqlite);
      insertBookAtV14(previous.client.sqlite, {
        id: BOOK_ID,
        worldId: WORLD_ID,
      });
      insertChapterAtV14(previous.client.sqlite, {
        id: CHAPTER_ID,
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        orderIndex: 0,
        text: 'Marea',
        wordCount: 1,
      });
      closeDatabase(previous.client.sqlite);

      const upgraded = expectReady(
        await initializeDatabase({
          userDataDir: test.userDataDir,
          migrationsDir: test.migrationsDir,
        }),
      );

      upgraded.client.sqlite
        .prepare('UPDATE writing_chapters SET author_note = ? WHERE id = ?')
        .run('Mara duda antes de cruzar.\nEl guía lo nota.', CHAPTER_ID);
      upgraded.client.sqlite
        .prepare(
          `INSERT INTO writing_margin_notes (id, chapter_id, text, resolved, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(NOTE_ID, CHAPTER_ID, 'Revisar la marea', 0, AT, AT);
      closeDatabase(upgraded.client.sqlite);

      const rollbackMapAssetsSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          `${MAP_ASSETS_MIGRATION}.down.sql`,
        ),
        'utf8',
      );
      const rollbackSql = await readFile(
        join(
          REPOSITORY_MIGRATIONS_DIR,
          'rollback',
          `${WRITING_CHAPTER_NOTE_MIGRATION}.down.sql`,
        ),
        'utf8',
      );
      const database = openDatabase({ file: test.paths.databaseFile });

      try {
        database.exec(rollbackMapAssetsSql);
        database.exec(rollbackSql);

        expect(database.pragma('user_version', { simple: true })).toBe(15);
        expect(
          database
            .prepare(
              'SELECT count(*) AS total FROM schema_migrations WHERE id = ?',
            )
            .get(WRITING_CHAPTER_NOTE_MIGRATION),
        ).toEqual({ total: 0 });

        const columns = (
          database.prepare('PRAGMA table_info(writing_chapters)').all() as {
            readonly name: string;
          }[]
        ).map((column) => column.name);

        expect(columns).not.toContain('author_note');
        expect(
          database
            .prepare('SELECT id, text, word_count FROM writing_chapters')
            .all(),
        ).toEqual([{ id: CHAPTER_ID, text: 'Marea', word_count: 1 }]);
        expect(
          database.prepare('SELECT id, text FROM writing_margin_notes').all(),
        ).toEqual([{ id: NOTE_ID, text: 'Revisar la marea' }]);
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
        expect(reapplied.appliedMigrations).toBe(2);
        expect(reapplied.backup).not.toBeNull();
        expect(
          reapplied.client.sqlite
            .prepare('SELECT author_note FROM writing_chapters')
            .all(),
        ).toEqual([{ author_note: null }]);
      } finally {
        closeDatabase(reapplied.client.sqlite);
      }
    } finally {
      await test.cleanup();
    }
  });
});
