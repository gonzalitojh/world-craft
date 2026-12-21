import { readdirSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import type { WorldCraftDatabase } from '@/main/db/client';
import { closeDatabase, type SqliteDatabase } from '@/main/db/connection';
import { initializeDatabase } from '@/main/db/startup';
import {
  createWritingBackup,
  WRITING_BACKUP_RETENTION_MAX,
} from '@/main/writing/backup';
import {
  createWritingService,
  WritingInputError,
  type WritingInputErrorCode,
  type WritingService,
} from '@/main/writing/service';
import { createWorldsService, type WorldsService } from '@/main/worlds/service';
import type {
  EntityRichTextDocument,
  EntityRichTextNode,
} from '@/shared/contracts/entities';
import {
  WRITING_CHAPTER_NOTE_MAX_LENGTH,
  WRITING_LEXICON_TERMS_MAX_PER_WORLD,
  WRITING_LEXICON_TERM_MAX_LENGTH,
  WRITING_MARGIN_NOTES_MAX_PER_CHAPTER,
  WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH,
  type WritingBackupState,
  type WritingChapterStatus,
  type WritingIdeaStatus,
  type WritingLexiconCategory,
} from '@/shared/contracts/writing';
import {
  AUTO_VERSION_MAX,
  AUTO_VERSION_RETENTION_MS,
  MANUAL_VERSION_MAX,
  VERSION_COALESCE_WINDOW_MS,
} from '@/shared/contracts/versions';
import { createTestDatabase, type TempDatabase } from '../helpers/temp-db';

const BASE_TIME = 1_760_000_000_000;
const MISSING_WORLD_ID = '01900000-0000-7000-8000-0000000009ff';
const MISSING_BOOK_ID = '01900000-0000-7000-8000-0000000009fa';
const MISSING_CHAPTER_ID = '01900000-0000-7000-8000-0000000009fe';
const MISSING_IDEA_ID = '01900000-0000-7000-8000-0000000009fd';

interface WritingFixture {
  readonly test: TempDatabase;
  readonly sqlite: SqliteDatabase;
  readonly database: WorldCraftDatabase;
  readonly worlds: WorldsService;
  readonly service: WritingService;
  readonly backupsDir: string;
  /**
   * Libro inicial del mundo, creado al pedirlo la primera vez. Los casos de
   * capítulos heredados no repiten el id en cada llamada; los casos de libros
   * usan el servicio directamente.
   */
  bookId(worldId: string): string;
  /** Estados que la copia espejo diferida ha ido informando. */
  readonly backupStates: WritingBackupState[];
  /** Avanza el reloj inyectado para cruzar ventanas de agrupación. */
  readonly advance: (milliseconds: number) => void;
  /** Deja correr las copias espejo encoladas antes de mirar el disco. */
  flush(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Prepara una base real con las migraciones del repositorio y los servicios de
 * mundos y escritura con reloj e IDs deterministas. Cada llamada que muta
 * avanza un segundo, de modo que `updatedAt` siempre crece.
 */
async function createWritingFixture(): Promise<WritingFixture> {
  const test = await createTestDatabase();
  const startup = await initializeDatabase({
    userDataDir: test.userDataDir,
    migrationsDir: test.migrationsDir,
  });

  if (startup.status !== 'ready') {
    await test.cleanup();
    throw new Error(`La base de prueba no arrancó: ${startup.code}.`);
  }

  let tick = 0;
  let offset = 0;
  let idCounter = 0;
  const now = (): number => BASE_TIME + offset + (tick += 1) * 1_000;
  const generateId = (): string => {
    idCounter += 1;
    return `01900000-0000-7000-8000-${String(idCounter).padStart(12, '0')}`;
  };
  const sqlite = startup.client.sqlite;
  const database = startup.client.orm;
  const backupsDir = join(test.userDataDir, 'writing-backups');
  const backupStates: WritingBackupState[] = [];
  // La copia diferida por defecto corre en un macrotask: esperar otro deja que
  // las tareas encoladas antes se ejecuten en orden.
  const flush = (): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

  const service = createWritingService({
    database,
    sqlite,
    now,
    generateId,
    backupsDir,
    onBackupState: (state) => {
      backupStates.push(state);
    },
  });
  const initialBooks = new Map<string, string>();

  return {
    test,
    sqlite,
    database,
    backupsDir,
    backupStates,
    worlds: createWorldsService({ database, sqlite, now, generateId }),
    service,
    bookId(worldId) {
      const cached = initialBooks.get(worldId);

      if (cached !== undefined) {
        return cached;
      }

      const [book] = service.listBooks({ worldId });

      if (book === undefined) {
        return MISSING_BOOK_ID;
      }

      initialBooks.set(worldId, book.id);

      return book.id;
    },
    advance(milliseconds) {
      offset += milliseconds;
    },
    flush,
    async close() {
      // Ninguna copia pendiente debe escribir en la carpeta ya limpiada.
      await flush();
      closeDatabase(sqlite);
      await test.cleanup();
    },
  };
}

let currentFixture: WritingFixture | null = null;

async function setup(): Promise<WritingFixture> {
  currentFixture = await createWritingFixture();

  return currentFixture;
}

afterEach(async () => {
  const fixture = currentFixture;

  currentFixture = null;

  if (fixture !== null) {
    await fixture.close();
  }
});

function createWorld(
  fixture: WritingFixture,
  name = 'Mundo de prueba',
): string {
  return fixture.worlds.create({ name }).id;
}

function paragraphNode(text: string): EntityRichTextNode {
  return text.length === 0
    ? { type: 'paragraph' }
    : { type: 'paragraph', content: [{ type: 'text', text }] };
}

function documentWith(
  ...paragraphs: readonly string[]
): EntityRichTextDocument {
  return {
    type: 'doc',
    content: paragraphs.map((text) => paragraphNode(text)),
  };
}

/** Ejecuta la operación y devuelve el `WritingInputError` que lanza. */
function writingError(operation: () => unknown): WritingInputError {
  try {
    operation();
  } catch (error) {
    if (error instanceof WritingInputError) {
      return error;
    }

    throw error;
  }

  throw new Error('Se esperaba un WritingInputError.');
}

function expectWritingError(
  operation: () => unknown,
  code: WritingInputErrorCode,
): void {
  expect(writingError(operation).code).toBe(code);
}

interface TableCounts {
  readonly chapters: number;
  readonly ideas: number;
  readonly notes: number;
  readonly lexicon: number;
}

/** Cuenta las filas de escritura para comprobar que una escritura no dejó rastro. */
function tableCounts(sqlite: SqliteDatabase): TableCounts {
  const count = (
    table:
      | 'writing_chapters'
      | 'writing_ideas'
      | 'writing_margin_notes'
      | 'writing_lexicon',
  ): number => {
    const row = sqlite
      .prepare(`SELECT count(*) AS total FROM ${table}`)
      .get() as { total: number };

    return row.total;
  };

  return {
    chapters: count('writing_chapters'),
    ideas: count('writing_ideas'),
    notes: count('writing_margin_notes'),
    lexicon: count('writing_lexicon'),
  };
}

/** Comprueba que todas las mutaciones de escritura rechazan el mundo indicado. */
function expectWritesRejected(
  fixture: WritingFixture,
  worldId: string,
  chapterId = MISSING_CHAPTER_ID,
  ideaId = MISSING_IDEA_ID,
): void {
  const operations: readonly (() => unknown)[] = [
    () =>
      fixture.service.createChapter({
        worldId,
        bookId: fixture.bookId(worldId),
      }),
    () =>
      fixture.service.renameChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId,
        title: 'Título',
      }),
    () =>
      fixture.service.reorderChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId,
        direction: 'up',
      }),
    () =>
      fixture.service.removeChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId,
      }),
    () =>
      fixture.service.saveChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId,
        document: null,
      }),
    () => fixture.service.createIdea({ worldId, text: 'Idea' }),
    () => fixture.service.updateIdea({ worldId, ideaId, text: 'Idea' }),
    () =>
      fixture.service.setIdeaStatus({ worldId, ideaId, status: 'resolved' }),
    () => fixture.service.removeIdea({ worldId, ideaId }),
    () =>
      fixture.service.setChapterStatus({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId,
        status: 'done',
      }),
    () =>
      fixture.service.setChapterSeparators({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId,
        separators: [],
      }),
    () =>
      fixture.service.setChapterNote({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId,
        note: 'Nota',
      }),
    () =>
      fixture.service.createMarginNote({ worldId, chapterId, text: 'Nota' }),
    () =>
      fixture.service.updateMarginNote({
        worldId,
        chapterId,
        noteId: ideaId,
        resolved: true,
      }),
    () =>
      fixture.service.removeMarginNote({
        worldId,
        chapterId,
        noteId: ideaId,
      }),
    () => fixture.service.createLexiconEntry({ worldId, term: 'Término' }),
    () =>
      fixture.service.updateLexiconEntry({
        worldId,
        entryId: ideaId,
        category: 'place',
      }),
    () => fixture.service.removeLexiconEntry({ worldId, entryId: ideaId }),
  ];

  for (const operation of operations) {
    expectWritingError(operation, 'WRITING_WORLD_NOT_FOUND');
  }
}

describe('servicio de escritura: capítulos', () => {
  it('crea, lista y lee capítulos con orden contiguo y estado inicial vacío', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);

    const first = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });
    const second = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      title: '  El   umbral  ',
    });
    const third = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      title: 'Tercero',
    });

    expect(first.title).toBe('Capítulo 1');
    expect(second.title).toBe('El umbral');
    expect(third.title).toBe('Tercero');
    expect([first.orderIndex, second.orderIndex, third.orderIndex]).toEqual([
      0, 1, 2,
    ]);

    const list = fixture.service.listChapters({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    expect(list.map((chapter) => chapter.id)).toEqual([
      first.id,
      second.id,
      third.id,
    ]);
    expect(list.map((chapter) => chapter.orderIndex)).toEqual([0, 1, 2]);

    expect(
      fixture.service.getChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: first.id,
      }),
    ).toMatchObject({
      id: first.id,
      worldId,
      title: 'Capítulo 1',
      orderIndex: 0,
      document: null,
      text: '',
      wordCount: 0,
      textPreview: '',
      createdAt: first.createdAt,
      updatedAt: first.updatedAt,
    });
  });

  it('renombra, normaliza el título y conserva la fila si la entrada es inválida', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    const renamed = fixture.service.renameChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      title: '  Nuevo   título  ',
    });

    expect(renamed?.title).toBe('Nuevo título');
    expect(renamed?.updatedAt).toBeGreaterThan(chapter.updatedAt);

    expect(
      fixture.service.renameChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: MISSING_CHAPTER_ID,
        title: 'Fantasma',
      }),
    ).toBeNull();

    const before = fixture.service.getChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
    });

    for (const title of ['   ', 'a'.repeat(161)]) {
      expectWritingError(
        () =>
          fixture.service.renameChapter({
            worldId,
            bookId: fixture.bookId(worldId),
            chapterId: chapter.id,
            title,
          }),
        'WRITING_CHAPTER_TITLE_INVALID',
      );
    }

    const after = fixture.service.getChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
    });

    expect(after?.title).toBe(before?.title);
    expect(after?.updatedAt).toBe(before?.updatedAt);
  });

  it('reordena intercambiando posiciones y mantiene el orden contiguo', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const first = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      title: 'A',
    });
    const second = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      title: 'B',
    });
    const third = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      title: 'C',
    });
    const ids = (chapters: readonly { readonly id: string }[]): string[] =>
      chapters.map((chapter) => chapter.id);

    const movedUp = fixture.service.reorderChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: second.id,
      direction: 'up',
    });

    expect(ids(movedUp)).toEqual([second.id, first.id, third.id]);
    expect(movedUp.map((chapter) => chapter.orderIndex)).toEqual([0, 1, 2]);

    const movedDown = fixture.service.reorderChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: second.id,
      direction: 'down',
    });

    expect(ids(movedDown)).toEqual([first.id, second.id, third.id]);

    const firstUp = fixture.service.reorderChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: first.id,
      direction: 'up',
    });

    expect(ids(firstUp)).toEqual([first.id, second.id, third.id]);

    const lastDown = fixture.service.reorderChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: third.id,
      direction: 'down',
    });

    expect(ids(lastDown)).toEqual([first.id, second.id, third.id]);

    const missing = fixture.service.reorderChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: MISSING_CHAPTER_ID,
      direction: 'up',
    });

    expect(ids(missing)).toEqual([first.id, second.id, third.id]);

    const persisted = fixture.service.listChapters({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    expect(ids(persisted)).toEqual([first.id, second.id, third.id]);
    expect(persisted.map((chapter) => chapter.orderIndex)).toEqual([0, 1, 2]);
  });

  it('elimina compactando las posiciones que quedan', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const first = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      title: 'A',
    });
    const second = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      title: 'B',
    });
    const third = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      title: 'C',
    });

    expect(
      fixture.service.removeChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: second.id,
      }),
    ).toEqual({ deleted: true });

    const remaining = fixture.service.listChapters({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    expect(remaining.map((chapter) => chapter.id)).toEqual([
      first.id,
      third.id,
    ]);
    expect(remaining.map((chapter) => chapter.orderIndex)).toEqual([0, 1]);

    expect(
      fixture.service.removeChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: MISSING_CHAPTER_ID,
      }),
    ).toEqual({ deleted: false });
  });

  it('rechaza títulos que no son cadenas', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);

    expectWritingError(
      () =>
        fixture.service.createChapter({
          worldId,
          bookId: fixture.bookId(worldId),
          title: 123 as unknown as string,
        }),
      'WRITING_CHAPTER_TITLE_INVALID',
    );

    expect(
      fixture.service.listChapters({
        worldId,
        bookId: fixture.bookId(worldId),
      }),
    ).toEqual([]);
  });

  it('aísla los capítulos entre mundos', async () => {
    const fixture = await setup();
    const worldA = createWorld(fixture, 'Mundo A');
    const worldB = createWorld(fixture, 'Mundo B');
    const chapterA = fixture.service.createChapter({
      worldId: worldA,
      bookId: fixture.bookId(worldA),
      title: 'De A',
    });
    const chapterB = fixture.service.createChapter({
      worldId: worldB,
      bookId: fixture.bookId(worldB),
      title: 'De B',
    });
    const listB = fixture.service.listChapters({
      worldId: worldB,
      bookId: fixture.bookId(worldB),
    });

    expect(
      fixture.service.getChapter({
        worldId: worldB,
        bookId: fixture.bookId(worldB),
        chapterId: chapterA.id,
      }),
    ).toBeNull();
    expect(
      fixture.service.renameChapter({
        worldId: worldB,
        bookId: fixture.bookId(worldB),
        chapterId: chapterA.id,
        title: 'Robado',
      }),
    ).toBeNull();
    expect(
      fixture.service.removeChapter({
        worldId: worldB,
        bookId: fixture.bookId(worldB),
        chapterId: chapterA.id,
      }),
    ).toEqual({ deleted: false });

    const reordered = fixture.service.reorderChapter({
      worldId: worldB,
      bookId: fixture.bookId(worldB),
      chapterId: chapterA.id,
      direction: 'up',
    });

    expect(reordered.map((chapter) => chapter.id)).toEqual(
      listB.map((chapter) => chapter.id),
    );
    expect(reordered.map((chapter) => chapter.orderIndex)).toEqual([0]);

    expect(
      fixture.service.getChapter({
        worldId: worldA,
        bookId: fixture.bookId(worldA),
        chapterId: chapterA.id,
      })?.title,
    ).toBe('De A');
    expect(
      fixture.service.listChapters({
        worldId: worldA,
        bookId: fixture.bookId(worldA),
      }),
    ).toHaveLength(1);
    expect(
      fixture.service
        .listChapters({ worldId: worldB, bookId: fixture.bookId(worldB) })
        .map((chapter) => chapter.id),
    ).toEqual([chapterB.id]);
  });
});

describe('servicio de escritura: contenido de capítulos', () => {
  it('guarda el documento y deriva texto, recuento y vista previa', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });
    const document = documentWith('Hola', 'mundo cruel');

    const saved = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document,
    });

    expect(saved).not.toBeNull();
    expect(saved?.document).toEqual(document);
    expect(saved?.text).toBe('Hola\nmundo cruel');
    expect(saved?.wordCount).toBe(3);
    expect(saved?.textPreview).toBe('Hola\nmundo cruel');
    expect(saved?.updatedAt).toBeGreaterThan(chapter.updatedAt);

    const reread = fixture.service.getChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
    });

    expect(reread?.document).toEqual(document);
    expect(reread?.text).toBe('Hola\nmundo cruel');
    expect(reread?.wordCount).toBe(3);

    const longText = 'a'.repeat(300);
    const long = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith(longText),
    });

    expect(long?.text).toHaveLength(300);
    expect(long?.textPreview).toHaveLength(280);
    expect(long?.wordCount).toBe(1);
  });

  it('normaliza documentos vacíos y limpia con null', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    const saved = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Hola mundo'),
    });

    expect(saved?.document).not.toBeNull();

    const empty = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith(''),
    });

    expect(empty).toMatchObject({
      document: null,
      text: '',
      wordCount: 0,
      textPreview: '',
    });

    const filled = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Otra vez'),
    });

    expect(filled?.document).not.toBeNull();

    const cleared = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: null,
    });

    expect(cleared).toMatchObject({
      document: null,
      text: '',
      wordCount: 0,
      textPreview: '',
    });
  });

  it('rechaza documentos inválidos sin dejar escrituras parciales', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });
    const document = documentWith('Contenido intacto');

    const saved = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document,
    });

    expect(saved).not.toBeNull();

    const invalidNode: EntityRichTextDocument = {
      type: 'doc',
      content: [{ type: 'nodoDesconocido' }],
    };
    const invalidRoot = {
      type: 'paragraph',
      content: [{ type: 'text', text: 'sin raíz doc' }],
    } as unknown as EntityRichTextDocument;

    for (const invalid of [invalidNode, invalidRoot]) {
      expectWritingError(
        () =>
          fixture.service.saveChapter({
            worldId,
            bookId: fixture.bookId(worldId),
            chapterId: chapter.id,
            document: invalid,
          }),
        'WRITING_DOCUMENT_INVALID',
      );
    }

    const after = fixture.service.getChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
    });

    expect(after?.document).toEqual(document);
    expect(after?.text).toBe('Contenido intacto');
    expect(after?.wordCount).toBe(2);
    expect(after?.updatedAt).toBe(saved?.updatedAt);
  });

  it('no guarda un capítulo que pertenece a otro mundo', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const otherWorldId = createWorld(fixture, 'Otro mundo');
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    expect(
      fixture.service.saveChapter({
        worldId: otherWorldId,
        bookId: fixture.bookId(otherWorldId),
        chapterId: chapter.id,
        document: documentWith('Ajeno'),
      }),
    ).toBeNull();

    expect(
      fixture.service.getChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: chapter.id,
      })?.document,
    ).toBeNull();
  });

  it('devuelve null al guardar un capítulo inexistente de un mundo vivo', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);

    expect(
      fixture.service.saveChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: MISSING_CHAPTER_ID,
        document: documentWith('Fantasma'),
      }),
    ).toBeNull();
    expect(
      fixture.service.listChapters({
        worldId,
        bookId: fixture.bookId(worldId),
      }),
    ).toEqual([]);
  });

  it('cuenta palabras de listas sin contar los marcadores', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });
    const document: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'hola mundo' }],
                },
              ],
            },
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'adios' }],
                },
              ],
            },
          ],
        },
      ],
    };

    const saved = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document,
    });

    expect(saved?.text).toBe('• hola mundo\n• adios');
    expect(saved?.text).toContain('•');
    expect(saved?.wordCount).toBe(3);
  });

  it('recorta la vista previa sin partir un par sustituto', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });
    const text = `${'a'.repeat(279)}😀b`;

    const saved = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith(text),
    });

    expect(saved?.text).toBe(text);
    expect(saved?.text).toHaveLength(282);

    const preview = saved?.textPreview ?? '';
    const lastCodeUnit = preview.charCodeAt(preview.length - 1);

    expect(preview).toHaveLength(279);
    expect(text.startsWith(preview)).toBe(true);
    expect(lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff).toBe(false);
  });
});

describe('servicio de escritura: ideas', () => {
  it('crea, lista, edita, archiva y elimina sin tocar los capítulos', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Hola', 'mundo cruel'),
    });

    const first = fixture.service.createIdea({
      worldId,
      text: '  Primera idea\r\nSegunda línea  ',
    });
    const second = fixture.service.createIdea({
      worldId,
      text: 'Otra idea',
    });

    expect(first.text).toBe('Primera idea\nSegunda línea');
    expect(first.status).toBe('open');
    expect(
      fixture.service.listIdeas({ worldId }).map((idea) => idea.id),
    ).toEqual([second.id, first.id]);
    expect(fixture.service.listIdeas({ worldId, status: 'open' })).toHaveLength(
      2,
    );
    expect(fixture.service.listIdeas({ worldId, status: 'archived' })).toEqual(
      [],
    );

    const edited = fixture.service.updateIdea({
      worldId,
      ideaId: first.id,
      text: '  Idea editada\r\ncon salto  ',
    });

    expect(edited?.text).toBe('Idea editada\ncon salto');
    expect(edited?.updatedAt).toBeGreaterThan(first.updatedAt);

    const archived = fixture.service.setIdeaStatus({
      worldId,
      ideaId: first.id,
      status: 'archived',
    });

    expect(archived?.status).toBe('archived');
    expect(archived?.updatedAt).toBeGreaterThan(edited?.updatedAt ?? 0);

    expect(fixture.service.listIdeas({ worldId })).toHaveLength(2);
    expect(
      fixture.service
        .listIdeas({ worldId, status: 'archived' })
        .map((idea) => idea.id),
    ).toEqual([first.id]);
    expect(
      fixture.service
        .listIdeas({ worldId, status: 'open' })
        .map((idea) => idea.id),
    ).toEqual([second.id]);

    expect(
      fixture.service.updateIdea({
        worldId,
        ideaId: MISSING_IDEA_ID,
        text: 'Fantasma',
      }),
    ).toBeNull();
    expect(
      fixture.service.setIdeaStatus({
        worldId,
        ideaId: MISSING_IDEA_ID,
        status: 'resolved',
      }),
    ).toBeNull();

    expect(fixture.service.removeIdea({ worldId, ideaId: second.id })).toEqual({
      removed: true,
    });
    expect(fixture.service.removeIdea({ worldId, ideaId: second.id })).toEqual({
      removed: false,
    });

    expect(
      fixture.service.listChapters({
        worldId,
        bookId: fixture.bookId(worldId),
      }),
    ).toHaveLength(1);

    const kept = fixture.service.getChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
    });

    expect(kept?.text).toBe('Hola\nmundo cruel');
    expect(kept?.wordCount).toBe(3);
  });

  it('rechaza ideas con texto inválido sin crear ni modificar filas', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const existing = fixture.service.createIdea({
      worldId,
      text: 'Idea válida',
    });
    const before = fixture.service.listIdeas({ worldId });

    for (const text of ['   ', 'a'.repeat(2_001)]) {
      expectWritingError(
        () => fixture.service.createIdea({ worldId, text }),
        'WRITING_IDEA_TEXT_INVALID',
      );
    }

    expect(fixture.service.listIdeas({ worldId })).toEqual(before);

    for (const text of ['   ', 'a'.repeat(2_001)]) {
      expectWritingError(
        () =>
          fixture.service.updateIdea({
            worldId,
            ideaId: existing.id,
            text,
          }),
        'WRITING_IDEA_TEXT_INVALID',
      );
    }

    expect(fixture.service.listIdeas({ worldId })).toEqual(before);
  });

  it('rechaza estados de idea fuera del contrato sin cambiar la fila', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const idea = fixture.service.createIdea({ worldId, text: 'Idea' });
    const invalidStatus = 'deleted' as unknown as WritingIdeaStatus;

    expectWritingError(
      () =>
        fixture.service.setIdeaStatus({
          worldId,
          ideaId: idea.id,
          status: invalidStatus,
        }),
      'WRITING_IDEA_STATUS_INVALID',
    );
    expectWritingError(
      () => fixture.service.listIdeas({ worldId, status: invalidStatus }),
      'WRITING_IDEA_STATUS_INVALID',
    );

    const stored = fixture.service
      .listIdeas({ worldId })
      .find((item) => item.id === idea.id);

    expect(stored?.status).toBe('open');
    expect(stored?.updatedAt).toBe(idea.updatedAt);
  });
});

describe('servicio de escritura: mundos ausentes', () => {
  it('lee vacío y rechaza escrituras en un mundo inexistente', async () => {
    const fixture = await setup();

    expect(
      fixture.service.listChapters({
        worldId: MISSING_WORLD_ID,
        bookId: fixture.bookId(MISSING_WORLD_ID),
      }),
    ).toEqual([]);
    expect(fixture.service.listIdeas({ worldId: MISSING_WORLD_ID })).toEqual(
      [],
    );
    expect(
      fixture.service.getChapter({
        worldId: MISSING_WORLD_ID,
        bookId: fixture.bookId(MISSING_WORLD_ID),
        chapterId: MISSING_CHAPTER_ID,
      }),
    ).toBeNull();

    const before = tableCounts(fixture.sqlite);

    expectWritesRejected(fixture, MISSING_WORLD_ID);

    expect(tableCounts(fixture.sqlite)).toEqual(before);
  });

  it('lee vacío y rechaza escrituras en un mundo borrado (soft delete)', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Sobrevive al borrado'),
    });

    const idea = fixture.service.createIdea({
      worldId,
      text: 'Idea viva',
    });

    expect(fixture.worlds.remove(worldId)).toBe(true);

    expect(
      fixture.service.listChapters({
        worldId,
        bookId: fixture.bookId(worldId),
      }),
    ).toEqual([]);
    expect(fixture.service.listIdeas({ worldId })).toEqual([]);
    expect(
      fixture.service.getChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: chapter.id,
      }),
    ).toBeNull();

    const before = tableCounts(fixture.sqlite);

    expectWritesRejected(fixture, worldId, chapter.id, idea.id);

    expect(tableCounts(fixture.sqlite)).toEqual(before);
  });
});

describe('servicio de escritura: versiones de capítulo', () => {
  it('lista vacío para un mundo o un capítulo inexistente y rechaza crear en un mundo ausente', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);

    expect(
      fixture.service.listVersions({
        worldId: MISSING_WORLD_ID,
        chapterId: MISSING_CHAPTER_ID,
      }),
    ).toEqual([]);
    expect(
      fixture.service.listVersions({ worldId, chapterId: MISSING_CHAPTER_ID }),
    ).toEqual([]);

    expectWritingError(
      () =>
        fixture.service.createVersion({
          worldId: MISSING_WORLD_ID,
          chapterId: MISSING_CHAPTER_ID,
          label: 'Hito',
        }),
      'WRITING_WORLD_NOT_FOUND',
    );

    expect(
      fixture.service.createVersion({
        worldId,
        chapterId: MISSING_CHAPTER_ID,
        label: 'Hito',
      }),
    ).toEqual({ created: false, reason: 'not-found' });
  });

  it('aplica el tope exacto de versiones manuales por capítulo', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });
    const insert = fixture.sqlite.prepare(
      `INSERT INTO writing_chapter_versions
         (id, chapter_id, document, text, text_preview, origin, label, created_at)
       VALUES (?, ?, NULL, '', '', 'manual', ?, ?)`,
    );

    // Se siembra una menos que el tope: la siguiente manual entra justo en el
    // límite y la posterior se rechaza.
    for (let index = 0; index < MANUAL_VERSION_MAX - 1; index += 1) {
      insert.run(
        `seed-version-${String(index).padStart(4, '0')}`,
        chapter.id,
        `Semilla ${index}`,
        BASE_TIME + index,
      );
    }

    expect(
      fixture.service.createVersion({
        worldId,
        chapterId: chapter.id,
        label: 'La última',
      }),
    ).toMatchObject({ created: true });

    expect(
      fixture.service.createVersion({
        worldId,
        chapterId: chapter.id,
        label: 'De más',
      }),
    ).toEqual({ created: false, reason: 'manual-limit' });
    expect(
      fixture.service
        .listVersions({ worldId, chapterId: chapter.id, limit: 200 })
        .filter((version) => version.origin === 'manual'),
    ).toHaveLength(MANUAL_VERSION_MAX);
  });

  it('crea una versión manual con metadatos y la devuelve en el historial', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Hola mundo'),
    });

    const created = fixture.service.createVersion({
      worldId,
      chapterId: chapter.id,
      label: '  Hito del faro  ',
    });

    expect(created.created).toBe(true);

    if (!created.created) {
      throw new Error('Se esperaba una versión creada.');
    }

    expect(created.version).toMatchObject({
      chapterId: chapter.id,
      origin: 'manual',
      label: 'Hito del faro',
      textPreview: 'Hola mundo',
    });
    expect(created.version.createdAt).toBeGreaterThan(chapter.updatedAt);

    const history = fixture.service.listVersions({
      worldId,
      chapterId: chapter.id,
    });

    expect(history.map((version) => version.id)).toContain(created.version.id);
  });

  it('rechaza una etiqueta vacía sin crear la versión', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    expectWritingError(
      () =>
        fixture.service.createVersion({
          worldId,
          chapterId: chapter.id,
          label: '   ',
        }),
      'WRITING_VERSION_LABEL_INVALID',
    );
    expect(
      fixture.service.listVersions({ worldId, chapterId: chapter.id }),
    ).toEqual([]);
  });

  it('restaura una versión, registra el estado saliente y evita repetir', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Original'),
    });

    const created = fixture.service.createVersion({
      worldId,
      chapterId: chapter.id,
      label: 'Antes de reescribir',
    });

    if (!created.created) {
      throw new Error('Se esperaba una versión creada.');
    }

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Modificado'),
    });

    expect(
      fixture.service.restoreVersion({
        worldId,
        chapterId: chapter.id,
        versionId: created.version.id,
      }),
    ).toEqual({ restored: true });

    const restored = fixture.service.getChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
    });

    expect(restored?.text).toBe('Original');
    expect(restored?.wordCount).toBe(1);

    const history = fixture.service.listVersions({
      worldId,
      chapterId: chapter.id,
    });

    expect(history.some((version) => version.origin === 'restore')).toBe(true);

    expect(
      fixture.service.restoreVersion({
        worldId,
        chapterId: chapter.id,
        versionId: created.version.id,
      }),
    ).toEqual({ restored: false, reason: 'unchanged' });

    expect(
      fixture.service.restoreVersion({
        worldId,
        chapterId: chapter.id,
        versionId: MISSING_CHAPTER_ID,
      }),
    ).toEqual({ restored: false, reason: 'not-found' });
  });

  it('agrupa ráfagas automáticas y solo versiona cambios reales', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });
    const save = (text: string): void => {
      fixture.service.saveChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: chapter.id,
        document: documentWith(text),
      });
    };
    const history = (): ReturnType<WritingService['listVersions']> =>
      fixture.service.listVersions({ worldId, chapterId: chapter.id });

    // El primer guardado no deja versión: el estado saliente está vacío.
    save('A');
    expect(history()).toEqual([]);

    save('B');
    save('C');
    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({
      origin: 'auto',
      label: null,
      textPreview: 'A',
    });

    // Guardar el mismo contenido no abre otra versión.
    fixture.advance(VERSION_COALESCE_WINDOW_MS + 1_000);
    save('C');
    expect(history()).toHaveLength(1);

    // Pasada la ventana, la siguiente edición abre otra ráfaga.
    fixture.advance(VERSION_COALESCE_WINDOW_MS + 1_000);
    save('D');
    expect(history()).toHaveLength(2);
    expect(history()[0]?.textPreview).toBe('C');
  });

  it('poda automáticas por máximo y retención sin tocar manuales', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });
    const save = (text: string): void => {
      fixture.service.saveChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: chapter.id,
        document: documentWith(text),
      });
    };
    const history = () =>
      fixture.service.listVersions({
        worldId,
        chapterId: chapter.id,
        limit: 200,
      });

    save('v0');

    for (let index = 1; index <= AUTO_VERSION_MAX + 5; index += 1) {
      fixture.advance(VERSION_COALESCE_WINDOW_MS + 1_000);
      save(`v${index}`);
    }

    expect(
      history().filter((version) => version.origin === 'auto'),
    ).toHaveLength(AUTO_VERSION_MAX);

    const manual = fixture.service.createVersion({
      worldId,
      chapterId: chapter.id,
      label: 'Conservar',
    });

    expect(manual.created).toBe(true);

    // Pasada la retención solo sobrevive la automática más reciente; la
    // manual nunca se poda.
    fixture.advance(AUTO_VERSION_RETENTION_MS + 24 * 60 * 60 * 1000);
    save('después de la retención');

    const after = history();

    expect(after.filter((version) => version.origin === 'auto')).toHaveLength(
      1,
    );
    expect(after.filter((version) => version.origin === 'manual')).toHaveLength(
      1,
    );
  });

  it('restaura conservando el saliente y rechaza un capítulo eliminado', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Original'),
    });

    const manual = fixture.service.createVersion({
      worldId,
      chapterId: chapter.id,
      label: 'Hito',
    });

    if (!manual.created) {
      throw new Error('Se esperaba una versión manual.');
    }

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Modificado'),
    });

    expect(
      fixture.service.restoreVersion({
        worldId,
        chapterId: chapter.id,
        versionId: manual.version.id,
      }),
    ).toEqual({ restored: true });
    expect(
      fixture.service.getChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: chapter.id,
      })?.text,
    ).toBe('Original');

    const history = fixture.service.listVersions({
      worldId,
      chapterId: chapter.id,
    });

    expect(
      history.find((version) => version.origin === 'restore')?.textPreview,
    ).toBe('Modificado');

    expect(
      fixture.service.restoreVersion({
        worldId,
        chapterId: chapter.id,
        versionId: manual.version.id,
      }),
    ).toEqual({ restored: false, reason: 'unchanged' });

    expect(
      fixture.service.removeChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: chapter.id,
      }),
    ).toEqual({ deleted: true });
    expect(
      fixture.service.restoreVersion({
        worldId,
        chapterId: chapter.id,
        versionId: manual.version.id,
      }),
    ).toEqual({ restored: false, reason: 'not-found' });
  });
});

describe('servicio de escritura: copia espejo en archivo', () => {
  it('deja un espejo válido tras cada guardado y reemplaza el anterior', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      title: 'Espejo del faro',
    });
    const backup = createWritingBackup({ backupsDir: fixture.backupsDir });
    const document = documentWith('Hola', 'mundo cruel');

    const saved = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document,
    });

    expect(saved?.backup).toBe('saved');
    expect(backup.readLatest(chapter.id)).toMatchObject({
      id: chapter.id,
      worldId,
      title: 'Espejo del faro',
      document,
      text: 'Hola\nmundo cruel',
      savedAt: saved?.updatedAt,
    });

    const second = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Otro texto'),
    });

    expect(backup.readLatest(chapter.id)?.text).toBe('Otro texto');
    expect(backup.readLatest(chapter.id)?.savedAt).toBe(second?.updatedAt);
    expect(await readdir(fixture.backupsDir)).toEqual([`${chapter.id}.json`]);
  });

  it('un fallo de la copia no pierde el contenido guardado en la base', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    // La carpeta de respaldos está ocupada por un archivo: la copia falla,
    // pero el capítulo ya está confirmado en SQLite.
    await rm(fixture.backupsDir, { recursive: true, force: true });
    await writeFile(fixture.backupsDir, 'no soy una carpeta');

    const saved = fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Sigue a salvo'),
    });

    expect(saved?.backup).toBe('failed');
    expect(saved?.text).toBe('Sigue a salvo');
    expect(
      fixture.service.getChapter({
        worldId,
        bookId: fixture.bookId(worldId),
        chapterId: chapter.id,
      })?.text,
    ).toBe('Sigue a salvo');
  });

  it('conserva copias fechadas de los hitos de versión con retención', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Contenido'),
    });

    for (let index = 0; index < WRITING_BACKUP_RETENTION_MAX + 2; index += 1) {
      expect(
        fixture.service.createVersion({
          worldId,
          chapterId: chapter.id,
          label: `Hito ${index}`,
        }).created,
      ).toBe(true);
    }

    await fixture.flush();

    const files = await readdir(fixture.backupsDir);
    const milestones = files.filter((name) => name !== `${chapter.id}.json`);

    expect(milestones).toHaveLength(WRITING_BACKUP_RETENTION_MAX);
    expect(files).toContain(`${chapter.id}.json`);
  });

  it('responde antes de escribir el hito del espejo e informa su estado después', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Contenido del hito'),
    });

    const created = fixture.service.createVersion({
      worldId,
      chapterId: chapter.id,
      label: 'Hito diferido',
    });

    expect(created.created).toBe(true);
    // La respuesta ya salió: solo existe el último espejo del guardado. La
    // lectura es síncrona para no ceder el turno a la tarea encolada.
    expect(readdirSync(fixture.backupsDir)).toEqual([`${chapter.id}.json`]);
    expect(fixture.backupStates).toEqual([]);

    await fixture.flush();

    const files = await readdir(fixture.backupsDir);

    expect(files).toHaveLength(2);
    expect(files).toContain(`${chapter.id}.json`);
    expect(fixture.backupStates).toEqual(['saved']);
  });

  it('un fallo del hito diferido se informa sin perder la versión', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Contenido a salvo'),
    });

    // La carpeta de respaldos está ocupada por un archivo: el hito falla.
    await rm(fixture.backupsDir, { recursive: true, force: true });
    await writeFile(fixture.backupsDir, 'no soy una carpeta');

    const created = fixture.service.createVersion({
      worldId,
      chapterId: chapter.id,
      label: 'Hito con espejo roto',
    });

    expect(created.created).toBe(true);
    await fixture.flush();
    expect(fixture.backupStates).toEqual(['failed']);

    if (!created.created) {
      throw new Error('Se esperaba una versión creada.');
    }

    expect(
      fixture.service
        .listVersions({ worldId, chapterId: chapter.id })
        .map((version) => version.id),
    ).toContain(created.version.id);
  });

  it('refresca el espejo al restaurar una versión', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: fixture.bookId(worldId),
    });
    const backup = createWritingBackup({ backupsDir: fixture.backupsDir });

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Original'),
    });

    const created = fixture.service.createVersion({
      worldId,
      chapterId: chapter.id,
      label: 'Antes de reescribir',
    });

    if (!created.created) {
      throw new Error('Se esperaba una versión creada.');
    }

    fixture.service.saveChapter({
      worldId,
      bookId: fixture.bookId(worldId),
      chapterId: chapter.id,
      document: documentWith('Modificado'),
    });

    expect(
      fixture.service.restoreVersion({
        worldId,
        chapterId: chapter.id,
        versionId: created.version.id,
      }),
    ).toEqual({ restored: true });
    expect(backup.readLatest(chapter.id)?.text).toBe('Original');
  });
});

describe('servicio de escritura: libros', () => {
  it('crea el libro inicial al abrir un mundo sin libros y deriva sus recuentos', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);

    const first = fixture.service.listBooks({ worldId });

    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      worldId,
      title: 'Manuscrito',
      description: '',
      orderIndex: 0,
      chapterCount: 0,
      wordCount: 0,
    });

    // Abrir de nuevo no duplica el libro inicial.
    expect(fixture.service.listBooks({ worldId })).toHaveLength(1);

    const bookId = fixture.bookId(worldId);
    const chapter = fixture.service.createChapter({ worldId, bookId });

    fixture.service.saveChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
      document: documentWith('Hola', 'mundo cruel'),
    });

    const [updated] = fixture.service.listBooks({ worldId });

    expect(updated).toMatchObject({
      id: bookId,
      chapterCount: 1,
      wordCount: 3,
    });
  });

  it('crea, renombra y reordena libros con posiciones contiguas', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const initial = fixture.bookId(worldId);
    const second = fixture.service.createBook({ worldId });
    const third = fixture.service.createBook({
      worldId,
      title: '  Trilogía   del umbral ',
      description: '  La guerra  del norte ',
    });

    expect(second.title).toBe('Libro 2');
    expect(third).toMatchObject({
      title: 'Trilogía del umbral',
      description: 'La guerra del norte',
      orderIndex: 2,
      chapterCount: 0,
      wordCount: 0,
    });
    expect(
      fixture.service.listBooks({ worldId }).map((book) => book.id),
    ).toEqual([initial, second.id, third.id]);

    const renamed = fixture.service.renameBook({
      worldId,
      bookId: second.id,
      title: '  Segundo   libro ',
      description: '  Nueva  descripción ',
    });

    expect(renamed).toMatchObject({
      title: 'Segundo libro',
      description: 'Nueva descripción',
    });
    expect(
      fixture.service.renameBook({
        worldId,
        bookId: second.id,
        title: 'Otra vez',
      })?.description,
    ).toBe('Nueva descripción');

    const movedUp = fixture.service.reorderBook({
      worldId,
      bookId: third.id,
      direction: 'up',
    });

    expect(movedUp.map((book) => book.id)).toEqual([
      initial,
      third.id,
      second.id,
    ]);
    expect(movedUp.map((book) => book.orderIndex)).toEqual([0, 1, 2]);

    const movedDown = fixture.service.reorderBook({
      worldId,
      bookId: third.id,
      direction: 'down',
    });

    expect(movedDown.map((book) => book.id)).toEqual([
      initial,
      second.id,
      third.id,
    ]);
    expect(
      fixture.service.listBooks({ worldId }).map((book) => book.orderIndex),
    ).toEqual([0, 1, 2]);

    // Libro ausente o dirección desconocida: lista actual sin cambios.
    expect(
      fixture.service.reorderBook({
        worldId,
        bookId: MISSING_CHAPTER_ID,
        direction: 'up',
      }),
    ).toHaveLength(3);
    expect(
      fixture.service.renameBook({
        worldId,
        bookId: MISSING_CHAPTER_ID,
        title: 'Fantasma',
      }),
    ).toBeNull();
    expect(
      fixture.service.removeBook({
        worldId,
        bookId: MISSING_CHAPTER_ID,
      }),
    ).toEqual({ deleted: false });
  });

  it('elimina libros en cascada y nunca el último', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const initial = fixture.bookId(worldId);
    const second = fixture.service.createBook({ worldId, title: 'Extra' });
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: second.id,
    });

    fixture.service.saveChapter({
      worldId,
      bookId: second.id,
      chapterId: chapter.id,
      document: documentWith('Adiós'),
    });
    fixture.service.createVersion({
      worldId,
      chapterId: chapter.id,
      label: 'Hito',
    });

    const versionCount = (): number => {
      const row = fixture.sqlite
        .prepare('SELECT count(*) AS total FROM writing_chapter_versions')
        .get() as { total: number };

      return row.total;
    };

    expect(versionCount()).toBe(1);

    expect(fixture.service.removeBook({ worldId, bookId: second.id })).toEqual({
      deleted: true,
    });
    expect(tableCounts(fixture.sqlite).chapters).toBe(0);
    expect(versionCount()).toBe(0);
    expect(
      fixture.service.listBooks({ worldId }).map((book) => book.id),
    ).toEqual([initial]);

    // El último libro se conserva.
    expect(fixture.service.removeBook({ worldId, bookId: initial })).toEqual({
      deleted: false,
    });
    expect(fixture.service.listBooks({ worldId })).toHaveLength(1);
  });

  it('no mezcla libros ni capítulos entre mundos', async () => {
    const fixture = await setup();
    const worldA = createWorld(fixture, 'Mundo A');
    const worldB = createWorld(fixture, 'Mundo B');
    const bookA = fixture.bookId(worldA);
    const bookB = fixture.bookId(worldB);
    const chapterA = fixture.service.createChapter({
      worldId: worldA,
      bookId: bookA,
    });

    expect(
      fixture.service.listChapters({ worldId: worldA, bookId: bookB }),
    ).toEqual([]);
    expect(
      fixture.service.getChapter({
        worldId: worldA,
        bookId: bookB,
        chapterId: chapterA.id,
      }),
    ).toBeNull();
    expectWritingError(
      () => fixture.service.createChapter({ worldId: worldA, bookId: bookB }),
      'WRITING_BOOK_NOT_FOUND',
    );

    // Un capítulo de A no se alcanza desde otro libro del mismo mundo.
    const secondBookA = fixture.service.createBook({
      worldId: worldA,
      title: 'Otro',
    });

    expect(
      fixture.service.getChapter({
        worldId: worldA,
        bookId: secondBookA.id,
        chapterId: chapterA.id,
      }),
    ).toBeNull();
    expect(
      fixture.service.removeChapter({
        worldId: worldA,
        bookId: secondBookA.id,
        chapterId: chapterA.id,
      }),
    ).toEqual({ deleted: false });

    expect(
      fixture.service.getChapter({
        worldId: worldA,
        bookId: bookA,
        chapterId: chapterA.id,
      })?.id,
    ).toBe(chapterA.id);
    expect(
      fixture.service.listBooks({ worldId: worldB }).map((book) => book.id),
    ).toEqual([bookB]);
  });

  it('normaliza el resumen del capítulo y lo expone en el detalle', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const bookId = fixture.bookId(worldId);
    const chapter = fixture.service.createChapter({ worldId, bookId });

    const saved = fixture.service.saveChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
      document: documentWith('Hola'),
      summary: '  Mara   duda \r\n ante el umbral  ',
    });

    expect(saved?.summary).toBe('Mara duda ante el umbral');
    expect(
      fixture.service.getChapter({ worldId, bookId, chapterId: chapter.id })
        ?.summary,
    ).toBe('Mara duda ante el umbral');
    expect(fixture.service.listChapters({ worldId, bookId })[0]?.summary).toBe(
      'Mara duda ante el umbral',
    );

    // Omitir el resumen en un guardado posterior lo conserva.
    expect(
      fixture.service.saveChapter({
        worldId,
        bookId,
        chapterId: chapter.id,
        document: documentWith('Hola'),
      })?.summary,
    ).toBe('Mara duda ante el umbral');

    // Una cadena vacía lo borra.
    expect(
      fixture.service.saveChapter({
        worldId,
        bookId,
        chapterId: chapter.id,
        document: documentWith('Hola'),
        summary: '   ',
      })?.summary,
    ).toBeUndefined();

    expectWritingError(
      () =>
        fixture.service.saveChapter({
          worldId,
          bookId,
          chapterId: chapter.id,
          document: null,
          summary: 'a'.repeat(281),
        }),
      'WRITING_CHAPTER_SUMMARY_INVALID',
    );
  });
});

describe('servicio de escritura: estado y separadores del capítulo', () => {
  it('guarda estado y separadores en el detalle sin tocar el contenido', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const bookId = fixture.bookId(worldId);
    const chapter = fixture.service.createChapter({ worldId, bookId });

    fixture.service.saveChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
      document: documentWith('Contenido intacto'),
    });

    const before = fixture.service.getChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
    });

    // El capítulo nace en borrador y sin separadores.
    expect(before?.status).toBe('draft');
    expect(before?.separators).toEqual([]);

    const withStatus = fixture.service.setChapterStatus({
      worldId,
      bookId,
      chapterId: chapter.id,
      status: 'in-review',
    });

    expect(withStatus).toMatchObject({
      id: chapter.id,
      status: 'in-review',
      text: 'Contenido intacto',
      document: documentWith('Contenido intacto'),
    });
    expect(withStatus?.updatedAt).toBeGreaterThan(before?.updatedAt ?? 0);

    const separators = [
      { id: '01900000-0000-7000-8000-000000000a01', blockIndex: 0 },
      { id: '01900000-0000-7000-8000-000000000a02', blockIndex: 2 },
    ];
    const withSeparators = fixture.service.setChapterSeparators({
      worldId,
      bookId,
      chapterId: chapter.id,
      separators,
    });

    expect(withSeparators?.separators).toEqual(separators);
    expect(withSeparators?.status).toBe('in-review');
    expect(withSeparators?.updatedAt).toBeGreaterThan(
      withStatus?.updatedAt ?? 0,
    );

    const reread = fixture.service.getChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
    });

    expect(reread).toMatchObject({ status: 'in-review', separators });
    expect(reread?.text).toBe('Contenido intacto');
    expect(reread?.wordCount).toBe(2);

    // Guardar contenido tampoco pisa estado ni separadores.
    const saved = fixture.service.saveChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
      document: documentWith('Contenido actualizado'),
    });

    expect(saved?.status).toBe('in-review');
    expect(saved?.separators).toEqual(separators);
  });

  it('rechaza estado y separadores inválidos y un capítulo ausente', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const bookId = fixture.bookId(worldId);
    const chapter = fixture.service.createChapter({ worldId, bookId });
    const before = fixture.service.getChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
    });

    expectWritingError(
      () =>
        fixture.service.setChapterStatus({
          worldId,
          bookId,
          chapterId: chapter.id,
          status: 'deleted' as unknown as WritingChapterStatus,
        }),
      'WRITING_CHAPTER_STATUS_INVALID',
    );
    expectWritingError(
      () =>
        fixture.service.setChapterSeparators({
          worldId,
          bookId,
          chapterId: chapter.id,
          separators: [{ id: '', blockIndex: 0 }],
        }),
      'WRITING_CHAPTER_SEPARATORS_INVALID',
    );
    expectWritingError(
      () =>
        fixture.service.setChapterSeparators({
          worldId,
          bookId,
          chapterId: chapter.id,
          separators: Array.from({ length: 101 }, (_, index) => ({
            id: `separator-${String(index).padStart(3, '0')}`,
            blockIndex: index,
          })),
        }),
      'WRITING_CHAPTER_SEPARATORS_INVALID',
    );

    // Ninguna entrada inválida cambia la fila.
    expect(
      fixture.service.getChapter({ worldId, bookId, chapterId: chapter.id }),
    ).toEqual(before);

    expect(
      fixture.service.setChapterStatus({
        worldId,
        bookId,
        chapterId: MISSING_CHAPTER_ID,
        status: 'done',
      }),
    ).toBeNull();
    expect(
      fixture.service.setChapterSeparators({
        worldId,
        bookId,
        chapterId: MISSING_CHAPTER_ID,
        separators: [],
      }),
    ).toBeNull();

    // Un capítulo de otro libro del mismo mundo tampoco se alcanza.
    const otherBook = fixture.service.createBook({ worldId, title: 'Otro' });

    expect(
      fixture.service.setChapterStatus({
        worldId,
        bookId: otherBook.id,
        chapterId: chapter.id,
        status: 'done',
      }),
    ).toBeNull();
  });
});

describe('servicio de escritura: nota única del capítulo', () => {
  it('normaliza y guarda la nota sin tocar el contenido del capítulo', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const bookId = fixture.bookId(worldId);
    const chapter = fixture.service.createChapter({ worldId, bookId });

    fixture.service.saveChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
      document: documentWith('Contenido intacto'),
    });

    const before = fixture.service.getChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
    });

    // El capítulo nace sin nota.
    expect(before?.authorNote).toBeNull();

    const saved = fixture.service.setChapterNote({
      worldId,
      bookId,
      chapterId: chapter.id,
      note: '  Mara duda.\r\nEl guía lo nota.\r  ',
    });

    // CRLF y CR se unifican a LF y se recortan los extremos.
    expect(saved?.authorNote).toBe('Mara duda.\nEl guía lo nota.');
    expect(saved?.text).toBe('Contenido intacto');
    expect(saved?.document).toEqual(documentWith('Contenido intacto'));
    expect(saved?.updatedAt).toBeGreaterThan(before?.updatedAt ?? 0);

    const reread = fixture.service.getChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
    });

    expect(reread?.authorNote).toBe('Mara duda.\nEl guía lo nota.');
    expect(reread?.text).toBe('Contenido intacto');

    // El autoguardado del texto conserva la nota.
    const resaved = fixture.service.saveChapter({
      worldId,
      bookId,
      chapterId: chapter.id,
      document: documentWith('Contenido nuevo'),
    });

    expect(resaved?.authorNote).toBe('Mara duda.\nEl guía lo nota.');

    // Una nota vacía o solo con espacios borra la anterior.
    const cleared = fixture.service.setChapterNote({
      worldId,
      bookId,
      chapterId: chapter.id,
      note: '  \r\n  ',
    });

    expect(cleared?.authorNote).toBeNull();
    expect(
      fixture.service.getChapter({ worldId, bookId, chapterId: chapter.id })
        ?.authorNote,
    ).toBeNull();
  });

  it('acepta el máximo y rechaza notas inválidas o capítulos ausentes', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const bookId = fixture.bookId(worldId);
    const chapter = fixture.service.createChapter({ worldId, bookId });
    const maxNote = 'x'.repeat(WRITING_CHAPTER_NOTE_MAX_LENGTH);

    expect(
      fixture.service.setChapterNote({
        worldId,
        bookId,
        chapterId: chapter.id,
        note: maxNote,
      })?.authorNote,
    ).toBe(maxNote);

    expectWritingError(
      () =>
        fixture.service.setChapterNote({
          worldId,
          bookId,
          chapterId: chapter.id,
          note: `${maxNote}x`,
        }),
      'WRITING_CHAPTER_NOTE_INVALID',
    );
    expectWritingError(
      () =>
        fixture.service.setChapterNote({
          worldId,
          bookId,
          chapterId: chapter.id,
          note: 7 as unknown as string,
        }),
      'WRITING_CHAPTER_NOTE_INVALID',
    );

    // Un capítulo ausente no escribe y devuelve null.
    expect(
      fixture.service.setChapterNote({
        worldId,
        bookId,
        chapterId: MISSING_CHAPTER_ID,
        note: 'Nota',
      }),
    ).toBeNull();

    // Un capítulo de otro libro del mismo mundo tampoco se alcanza.
    const otherBook = fixture.service.createBook({ worldId, title: 'Otro' });

    expect(
      fixture.service.setChapterNote({
        worldId,
        bookId: otherBook.id,
        chapterId: chapter.id,
        note: 'Nota',
      }),
    ).toBeNull();

    // Ningún rechazo cambió la nota guardada.
    expect(
      fixture.service.getChapter({ worldId, bookId, chapterId: chapter.id })
        ?.authorNote,
    ).toBe(maxNote);
  });
});

describe('servicio de escritura: notas al margen', () => {
  it('crea, lista, edita, resuelve y elimina notas por capítulo', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const bookId = fixture.bookId(worldId);
    const chapter = fixture.service.createChapter({ worldId, bookId });
    const other = fixture.service.createChapter({ worldId, bookId });

    const first = fixture.service.createMarginNote({
      worldId,
      chapterId: chapter.id,
      text: '  Primera nota\r\nsegunda línea  ',
    });

    expect(first).toMatchObject({
      text: 'Primera nota\nsegunda línea',
      resolved: false,
    });

    const second = fixture.service.createMarginNote({
      worldId,
      chapterId: chapter.id,
      text: 'Otra nota',
    });

    expect(
      fixture.service
        .listMarginNotes({ worldId, chapterId: chapter.id })
        .map((note) => note.id),
    ).toEqual([second.id, first.id]);
    expect(
      fixture.service.listMarginNotes({ worldId, chapterId: other.id }),
    ).toEqual([]);

    const edited = fixture.service.updateMarginNote({
      worldId,
      chapterId: chapter.id,
      noteId: first.id,
      text: '  Editada  ',
    });

    expect(edited?.text).toBe('Editada');
    expect(edited?.updatedAt).toBeGreaterThan(first.updatedAt);

    const resolved = fixture.service.updateMarginNote({
      worldId,
      chapterId: chapter.id,
      noteId: first.id,
      resolved: true,
    });

    expect(resolved).toMatchObject({ text: 'Editada', resolved: true });

    // Las pendientes se listan antes que las resueltas.
    expect(
      fixture.service
        .listMarginNotes({ worldId, chapterId: chapter.id })
        .map((note) => note.id),
    ).toEqual([second.id, first.id]);

    // El detalle del capítulo reúne las notas.
    expect(
      fixture.service
        .getChapter({ worldId, bookId, chapterId: chapter.id })
        ?.marginNotes?.map((note) => note.id),
    ).toEqual([second.id, first.id]);

    expect(
      fixture.service.removeMarginNote({
        worldId,
        chapterId: chapter.id,
        noteId: second.id,
      }),
    ).toEqual({ removed: true });
    expect(
      fixture.service.removeMarginNote({
        worldId,
        chapterId: chapter.id,
        noteId: second.id,
      }),
    ).toEqual({ removed: false });
    expect(
      fixture.service.listMarginNotes({ worldId, chapterId: chapter.id }),
    ).toHaveLength(1);
  });

  it('rechaza notas inválidas y actualizaciones vacías sin escribir', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const bookId = fixture.bookId(worldId);
    const chapter = fixture.service.createChapter({ worldId, bookId });
    const note = fixture.service.createMarginNote({
      worldId,
      chapterId: chapter.id,
      text: 'Válida',
    });
    const before = fixture.service.listMarginNotes({
      worldId,
      chapterId: chapter.id,
    });

    for (const text of [
      '   ',
      'a'.repeat(WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH + 1),
    ]) {
      expectWritingError(
        () =>
          fixture.service.createMarginNote({
            worldId,
            chapterId: chapter.id,
            text,
          }),
        'WRITING_MARGIN_NOTE_TEXT_INVALID',
      );
    }

    expectWritingError(
      () =>
        fixture.service.updateMarginNote({
          worldId,
          chapterId: chapter.id,
          noteId: note.id,
        }),
      'WRITING_MARGIN_NOTE_UPDATE_EMPTY',
    );
    expectWritingError(
      () =>
        fixture.service.updateMarginNote({
          worldId,
          chapterId: chapter.id,
          noteId: note.id,
          resolved: 'yes' as unknown as boolean,
        }),
      'WRITING_MARGIN_NOTE_RESOLVED_INVALID',
    );

    expect(
      fixture.service.listMarginNotes({ worldId, chapterId: chapter.id }),
    ).toEqual(before);
  });

  it('exige un capítulo vivo del mundo y cae en cascada con él', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const otherWorldId = createWorld(fixture, 'Otro mundo');
    const bookId = fixture.bookId(worldId);
    const chapter = fixture.service.createChapter({ worldId, bookId });

    fixture.service.createMarginNote({
      worldId,
      chapterId: chapter.id,
      text: 'Con el capítulo',
    });

    // Un capítulo de otro mundo no se alcanza desde fuera.
    expectWritingError(
      () =>
        fixture.service.createMarginNote({
          worldId: otherWorldId,
          chapterId: chapter.id,
          text: 'Ajena',
        }),
      'WRITING_CHAPTER_NOT_FOUND',
    );
    expect(
      fixture.service.updateMarginNote({
        worldId: otherWorldId,
        chapterId: chapter.id,
        noteId: MISSING_IDEA_ID,
        resolved: true,
      }),
    ).toBeNull();
    expect(
      fixture.service.removeMarginNote({
        worldId: otherWorldId,
        chapterId: chapter.id,
        noteId: MISSING_IDEA_ID,
      }),
    ).toEqual({ removed: false });
    expect(
      fixture.service.listMarginNotes({
        worldId: otherWorldId,
        chapterId: chapter.id,
      }),
    ).toEqual([]);
    expect(tableCounts(fixture.sqlite).notes).toBe(1);

    // Eliminar el capítulo arrastra sus notas.
    expect(
      fixture.service.removeChapter({ worldId, bookId, chapterId: chapter.id }),
    ).toEqual({ deleted: true });

    expect(tableCounts(fixture.sqlite).notes).toBe(0);
    expect(
      fixture.service.listMarginNotes({ worldId, chapterId: chapter.id }),
    ).toEqual([]);
    expectWritingError(
      () =>
        fixture.service.createMarginNote({
          worldId,
          chapterId: chapter.id,
          text: 'Sin capítulo',
        }),
      'WRITING_CHAPTER_NOT_FOUND',
    );
  });

  it('aplica el tope de notas por capítulo', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const bookId = fixture.bookId(worldId);
    const chapter = fixture.service.createChapter({ worldId, bookId });
    const insert = fixture.sqlite.prepare(
      `INSERT INTO writing_margin_notes
         (id, chapter_id, text, resolved, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?)`,
    );

    fixture.sqlite.transaction(() => {
      for (
        let index = 0;
        index < WRITING_MARGIN_NOTES_MAX_PER_CHAPTER;
        index += 1
      ) {
        insert.run(
          `seed-note-${String(index).padStart(4, '0')}`,
          chapter.id,
          `Nota ${index}`,
          BASE_TIME + index,
          BASE_TIME + index,
        );
      }
    })();

    expectWritingError(
      () =>
        fixture.service.createMarginNote({
          worldId,
          chapterId: chapter.id,
          text: 'De más',
        }),
      'WRITING_MARGIN_NOTE_LIMIT_REACHED',
    );
  });
});

describe('servicio de escritura: léxico', () => {
  it('crea, lista por categoría, edita y elimina entradas por mundo', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const otherWorldId = createWorld(fixture, 'Otro mundo');

    const mara = fixture.service.createLexiconEntry({
      worldId,
      term: '  Mara   Vex  ',
      category: 'proper-noun',
    });
    const north = fixture.service.createLexiconEntry({
      worldId,
      term: 'El Norte',
      category: 'place',
    });
    const plain = fixture.service.createLexiconEntry({
      worldId,
      term: 'Umbral',
    });

    expect(mara).toMatchObject({ term: 'Mara Vex', category: 'proper-noun' });
    expect(plain.category).toBe('other');
    expect(
      fixture.service.listLexicon({ worldId }).map((entry) => entry.id),
    ).toEqual([north.id, mara.id, plain.id]);
    expect(
      fixture.service
        .listLexicon({ worldId, category: 'proper-noun' })
        .map((entry) => entry.id),
    ).toEqual([mara.id]);
    expect(fixture.service.listLexicon({ worldId: otherWorldId })).toEqual([]);

    const edited = fixture.service.updateLexiconEntry({
      worldId,
      entryId: mara.id,
      term: 'Mara',
      category: 'place',
    });

    expect(edited).toMatchObject({ term: 'Mara', category: 'place' });
    expect(edited?.updatedAt).toBeGreaterThan(mara.updatedAt);

    expect(
      fixture.service.removeLexiconEntry({ worldId, entryId: plain.id }),
    ).toEqual({ removed: true });
    expect(
      fixture.service.removeLexiconEntry({ worldId, entryId: plain.id }),
    ).toEqual({ removed: false });
    expect(fixture.service.listLexicon({ worldId })).toHaveLength(2);
  });

  it('rechaza términos duplicados al crear y al editar', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const mara = fixture.service.createLexiconEntry({ worldId, term: 'Mara' });
    const umbral = fixture.service.createLexiconEntry({
      worldId,
      term: 'Umbral',
    });

    expectWritingError(
      () => fixture.service.createLexiconEntry({ worldId, term: '  Mara  ' }),
      'WRITING_LEXICON_TERM_DUPLICATED',
    );
    expectWritingError(
      () =>
        fixture.service.updateLexiconEntry({
          worldId,
          entryId: umbral.id,
          term: 'Mara',
        }),
      'WRITING_LEXICON_TERM_DUPLICATED',
    );

    // El mismo término sobre la propia entrada no es un duplicado.
    expect(
      fixture.service.updateLexiconEntry({
        worldId,
        entryId: mara.id,
        term: 'Mara',
        category: 'place',
      }),
    ).toMatchObject({ term: 'Mara', category: 'place' });
    expect(fixture.service.listLexicon({ worldId })).toHaveLength(2);
  });

  it('normaliza acentos y espacios sin crear filas equivalentes', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const composed = 'Magdal\u00e9 Vex';
    const decomposed = 'Magdale\u0301   Vex';

    const created = fixture.service.createLexiconEntry({
      worldId,
      term: composed,
    });

    expect(created.term).toBe(composed);
    expectWritingError(
      () => fixture.service.createLexiconEntry({ worldId, term: decomposed }),
      'WRITING_LEXICON_TERM_DUPLICATED',
    );
    expect(fixture.service.listLexicon({ worldId })).toHaveLength(1);
  });

  it('rechaza entradas inválidas y no escribe en un mundo borrado', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const entry = fixture.service.createLexiconEntry({
      worldId,
      term: 'Mara',
    });

    for (const term of [
      '   ',
      'a'.repeat(WRITING_LEXICON_TERM_MAX_LENGTH + 1),
    ]) {
      expectWritingError(
        () => fixture.service.createLexiconEntry({ worldId, term }),
        'WRITING_LEXICON_TERM_INVALID',
      );
    }

    expectWritingError(
      () =>
        fixture.service.createLexiconEntry({
          worldId,
          term: 'Otra',
          category: 'adjective' as unknown as WritingLexiconCategory,
        }),
      'WRITING_LEXICON_CATEGORY_INVALID',
    );
    expectWritingError(
      () =>
        fixture.service.listLexicon({
          worldId,
          category: 'adjective' as unknown as WritingLexiconCategory,
        }),
      'WRITING_LEXICON_CATEGORY_INVALID',
    );
    expectWritingError(
      () => fixture.service.updateLexiconEntry({ worldId, entryId: entry.id }),
      'WRITING_LEXICON_UPDATE_EMPTY',
    );
    expect(fixture.service.listLexicon({ worldId })).toHaveLength(1);

    // Mundo borrado: la lectura queda vacía y la escritura se rechaza.
    expect(fixture.worlds.remove(worldId)).toBe(true);
    expect(fixture.service.listLexicon({ worldId })).toEqual([]);
    expectWritingError(
      () => fixture.service.createLexiconEntry({ worldId, term: 'Después' }),
      'WRITING_WORLD_NOT_FOUND',
    );
    expect(tableCounts(fixture.sqlite).lexicon).toBe(1);
  });

  it('aplica el tope de términos por mundo', async () => {
    const fixture = await setup();
    const worldId = createWorld(fixture);
    const insert = fixture.sqlite.prepare(
      `INSERT INTO writing_lexicon
         (id, world_id, term, category, created_at, updated_at)
       VALUES (?, ?, ?, 'other', ?, ?)`,
    );

    fixture.sqlite.transaction(() => {
      for (
        let index = 0;
        index < WRITING_LEXICON_TERMS_MAX_PER_WORLD;
        index += 1
      ) {
        insert.run(
          `seed-term-${String(index).padStart(5, '0')}`,
          worldId,
          `Término ${index}`,
          BASE_TIME + index,
          BASE_TIME + index,
        );
      }
    })();

    expectWritingError(
      () => fixture.service.createLexiconEntry({ worldId, term: 'De más' }),
      'WRITING_LEXICON_LIMIT_REACHED',
    );
  });
});
