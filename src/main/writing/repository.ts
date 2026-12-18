/**
 * Repositorio Drizzle de la sección de escritura.
 *
 * Es la única capa que habla con SQL de las cuatro tablas: libros, capítulos,
 * versiones e ideas. Los libros se listan por mundo y orden, y los capítulos se
 * filtran siempre por libro: toda lectura de capítulo comprueba que libro,
 * capítulo y mundo coinciden antes de devolver la fila. Las mutaciones devuelven
 * un booleano cuando el servicio necesita distinguir una fila inexistente. El
 * servicio decide validación, orden contiguo, transacciones y errores de
 * dominio.
 *
 * La lectura es tolerante con datos heredados: un origen de versión o un estado
 * de idea desconocido se normaliza a un valor seguro en lugar de lanzar. El
 * documento JSON se guarda y se devuelve tal cual; su validación corresponde al
 * servicio.
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';

import type { WorldCraftDatabase } from '../db/client';
import {
  writingBooks,
  writingChapters,
  writingChapterVersions,
  writingIdeas,
} from '../db/schema/writing';
import { worlds } from '../db/schema/worlds';
import {
  isWritingIdeaStatus,
  isWritingVersionOrigin,
  type WritingIdeaStatus,
  type WritingVersionOrigin,
} from '../../shared/contracts/writing';

/** Estado mínimo de un mundo para comprobar que sigue vivo. */
export interface WorldStateRecord {
  readonly deletedAt: number | null;
}

/** Fila de `writing_books` tal como la consume el dominio. */
export interface BookRecord {
  readonly id: string;
  readonly worldId: string;
  readonly title: string;
  readonly description: string;
  readonly orderIndex: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Libro con los recuentos derivados de sus capítulos. */
export interface BookSummaryRecord extends BookRecord {
  readonly chapterCount: number;
  readonly wordCount: number;
}

/** Fila de `writing_chapters` tal como la consume el dominio. */
export interface ChapterRecord {
  readonly id: string;
  readonly worldId: string;
  readonly bookId: string;
  readonly title: string;
  readonly summary: string | null;
  readonly orderIndex: number;
  readonly document: string | null;
  readonly text: string;
  readonly wordCount: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Fila de `writing_chapter_versions` tal como la consume el dominio. */
export interface ChapterVersionRecord {
  readonly id: string;
  readonly chapterId: string;
  readonly document: string | null;
  readonly text: string;
  readonly textPreview: string;
  readonly origin: WritingVersionOrigin;
  readonly label: string | null;
  readonly createdAt: number;
}

/** Fila de `writing_ideas` tal como la consume el dominio. */
export interface IdeaRecord {
  readonly id: string;
  readonly worldId: string;
  readonly text: string;
  readonly status: WritingIdeaStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Operaciones que necesita el servicio de escritura. */
export interface WritingRepository {
  worldState(worldId: string): WorldStateRecord | null;

  listBooks(worldId: string): readonly BookSummaryRecord[];
  findBook(worldId: string, bookId: string): BookSummaryRecord | null;
  countBooks(worldId: string): number;
  /** Mayor posición ocupada o `null` si el mundo no tiene libros. */
  maxBookOrder(worldId: string): number | null;
  insertBook(record: BookRecord): void;
  /** Actualiza el título, la descripción y la marca de tiempo del libro. */
  updateBook(record: BookRecord): void;
  updateBookOrder(worldId: string, bookId: string, orderIndex: number): void;
  deleteBook(worldId: string, bookId: string): boolean;

  listChapters(bookId: string): readonly ChapterRecord[];
  /** Capítulo del mundo, sin exigir libro: lo usan las versiones. */
  findChapter(worldId: string, chapterId: string): ChapterRecord | null;
  /** Capítulo que además pertenece al libro indicado. */
  findBookChapter(
    worldId: string,
    bookId: string,
    chapterId: string,
  ): ChapterRecord | null;
  countChapters(worldId: string): number;
  /** Mayor posición ocupada del libro o `null` si no tiene capítulos. */
  maxChapterOrder(bookId: string): number | null;
  insertChapter(record: ChapterRecord): void;
  /** Actualiza el título y la marca de tiempo del capítulo. */
  updateChapter(record: ChapterRecord): void;
  updateChapterOrder(
    bookId: string,
    chapterId: string,
    orderIndex: number,
  ): void;
  /**
   * Actualiza el contenido del capítulo. El resumen es opcional: omitirlo
   * conserva el guardado (`undefined`), mientras que `null` lo borra.
   */
  updateChapterContent(
    worldId: string,
    chapterId: string,
    document: string | null,
    text: string,
    wordCount: number,
    updatedAt: number,
    summary?: string | null,
  ): boolean;
  deleteChapter(worldId: string, bookId: string, chapterId: string): boolean;

  listIdeas(worldId: string, status?: WritingIdeaStatus): readonly IdeaRecord[];
  findIdea(worldId: string, ideaId: string): IdeaRecord | null;
  countIdeas(worldId: string): number;
  insertIdea(record: IdeaRecord): void;
  updateIdea(
    worldId: string,
    ideaId: string,
    text: string,
    updatedAt: number,
  ): boolean;
  updateIdeaStatus(
    worldId: string,
    ideaId: string,
    status: WritingIdeaStatus,
    updatedAt: number,
  ): boolean;
  deleteIdea(worldId: string, ideaId: string): boolean;

  listVersions(
    chapterId: string,
    limit: number,
  ): readonly ChapterVersionRecord[];
  /** Todas las versiones del capítulo, de la más reciente a la más antigua. */
  listAllVersions(chapterId: string): readonly ChapterVersionRecord[];
  /** Versión más reciente o `null` si el capítulo no tiene historial. */
  findLatestVersion(chapterId: string): ChapterVersionRecord | null;
  findVersion(
    chapterId: string,
    versionId: string,
  ): ChapterVersionRecord | null;
  insertVersion(record: ChapterVersionRecord): void;
  /** Borra las versiones indicadas; la poda decide cuáles. */
  deleteVersions(ids: readonly string[]): void;
}

interface BookSummaryRow {
  readonly id: string;
  readonly worldId: string;
  readonly title: string;
  readonly description: string;
  readonly orderIndex: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly chapterCount: number;
  readonly wordCount: number;
}

interface ChapterRow {
  readonly id: string;
  readonly worldId: string;
  readonly bookId: string;
  readonly title: string;
  readonly summary: string | null;
  readonly orderIndex: number;
  readonly document: string | null;
  readonly text: string;
  readonly wordCount: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

interface ChapterVersionRow {
  readonly id: string;
  readonly chapterId: string;
  readonly document: string | null;
  readonly text: string;
  readonly textPreview: string;
  readonly origin: string;
  readonly label: string | null;
  readonly createdAt: number;
}

interface IdeaRow {
  readonly id: string;
  readonly worldId: string;
  readonly text: string;
  readonly status: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Columnas del libro con los recuentos derivados de sus capítulos. */
const bookSummaryColumns = {
  id: writingBooks.id,
  worldId: writingBooks.worldId,
  title: writingBooks.title,
  description: writingBooks.description,
  orderIndex: writingBooks.orderIndex,
  createdAt: writingBooks.createdAt,
  updatedAt: writingBooks.updatedAt,
  chapterCount: sql<number>`count(${writingChapters.id})`,
  wordCount: sql<number>`coalesce(sum(${writingChapters.wordCount}), 0)`,
};

/** Crea el repositorio sobre la conexión compartida del proceso principal. */
export function createWritingRepository(
  database: WorldCraftDatabase,
): WritingRepository {
  /** Libros con su agregado de capítulos, listos para filtrar y agrupar. */
  const bookSummaries = () =>
    database
      .select(bookSummaryColumns)
      .from(writingBooks)
      .leftJoin(writingChapters, eq(writingChapters.bookId, writingBooks.id));

  return {
    worldState(worldId) {
      const row = database
        .select({ deletedAt: worlds.deletedAt })
        .from(worlds)
        .where(eq(worlds.id, worldId))
        .get();

      return row ?? null;
    },

    listBooks(worldId) {
      return bookSummaries()
        .where(eq(writingBooks.worldId, worldId))
        .groupBy(writingBooks.id)
        .orderBy(asc(writingBooks.orderIndex))
        .all()
        .map(toBookSummaryRecord);
    },

    findBook(worldId, bookId) {
      const row = bookSummaries()
        .where(
          and(eq(writingBooks.worldId, worldId), eq(writingBooks.id, bookId)),
        )
        .groupBy(writingBooks.id)
        .get();

      return row === undefined ? null : toBookSummaryRecord(row);
    },

    countBooks(worldId) {
      const row = database
        .select({ total: sql<number>`count(*)` })
        .from(writingBooks)
        .where(eq(writingBooks.worldId, worldId))
        .get();

      return row?.total ?? 0;
    },

    maxBookOrder(worldId) {
      const row = database
        .select({ value: sql<number | null>`max(${writingBooks.orderIndex})` })
        .from(writingBooks)
        .where(eq(writingBooks.worldId, worldId))
        .get();

      return row?.value ?? null;
    },

    insertBook(record) {
      database
        .insert(writingBooks)
        .values({
          id: record.id,
          worldId: record.worldId,
          title: record.title,
          description: record.description,
          orderIndex: record.orderIndex,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        })
        .run();
    },

    updateBook(record) {
      database
        .update(writingBooks)
        .set({
          title: record.title,
          description: record.description,
          updatedAt: record.updatedAt,
        })
        .where(
          and(
            eq(writingBooks.worldId, record.worldId),
            eq(writingBooks.id, record.id),
          ),
        )
        .run();
    },

    updateBookOrder(worldId, bookId, orderIndex) {
      database
        .update(writingBooks)
        .set({ orderIndex })
        .where(
          and(eq(writingBooks.worldId, worldId), eq(writingBooks.id, bookId)),
        )
        .run();
    },

    deleteBook(worldId, bookId) {
      const result = database
        .delete(writingBooks)
        .where(
          and(eq(writingBooks.worldId, worldId), eq(writingBooks.id, bookId)),
        )
        .run();

      return result.changes > 0;
    },

    listChapters(bookId) {
      return database
        .select()
        .from(writingChapters)
        .where(eq(writingChapters.bookId, bookId))
        .orderBy(asc(writingChapters.orderIndex))
        .all()
        .map(toChapterRecord);
    },

    findChapter(worldId, chapterId) {
      const row = database
        .select()
        .from(writingChapters)
        .where(
          and(
            eq(writingChapters.worldId, worldId),
            eq(writingChapters.id, chapterId),
          ),
        )
        .get();

      return row === undefined ? null : toChapterRecord(row);
    },

    findBookChapter(worldId, bookId, chapterId) {
      const row = database
        .select()
        .from(writingChapters)
        .where(
          and(
            eq(writingChapters.worldId, worldId),
            eq(writingChapters.bookId, bookId),
            eq(writingChapters.id, chapterId),
          ),
        )
        .get();

      return row === undefined ? null : toChapterRecord(row);
    },

    countChapters(worldId) {
      const row = database
        .select({ total: sql<number>`count(*)` })
        .from(writingChapters)
        .where(eq(writingChapters.worldId, worldId))
        .get();

      return row?.total ?? 0;
    },

    maxChapterOrder(bookId) {
      const row = database
        .select({
          value: sql<number | null>`max(${writingChapters.orderIndex})`,
        })
        .from(writingChapters)
        .where(eq(writingChapters.bookId, bookId))
        .get();

      return row?.value ?? null;
    },

    insertChapter(record) {
      database
        .insert(writingChapters)
        .values({
          id: record.id,
          worldId: record.worldId,
          bookId: record.bookId,
          title: record.title,
          summary: record.summary,
          orderIndex: record.orderIndex,
          document: record.document,
          text: record.text,
          wordCount: record.wordCount,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        })
        .run();
    },

    updateChapter(record) {
      database
        .update(writingChapters)
        .set({ title: record.title, updatedAt: record.updatedAt })
        .where(
          and(
            eq(writingChapters.worldId, record.worldId),
            eq(writingChapters.bookId, record.bookId),
            eq(writingChapters.id, record.id),
          ),
        )
        .run();
    },

    updateChapterOrder(bookId, chapterId, orderIndex) {
      database
        .update(writingChapters)
        .set({ orderIndex })
        .where(
          and(
            eq(writingChapters.bookId, bookId),
            eq(writingChapters.id, chapterId),
          ),
        )
        .run();
    },

    updateChapterContent(
      worldId,
      chapterId,
      document,
      text,
      wordCount,
      updatedAt,
      summary,
    ) {
      const result = database
        .update(writingChapters)
        .set({
          document,
          text,
          wordCount,
          updatedAt,
          ...(summary === undefined ? {} : { summary }),
        })
        .where(
          and(
            eq(writingChapters.worldId, worldId),
            eq(writingChapters.id, chapterId),
          ),
        )
        .run();

      return result.changes > 0;
    },

    deleteChapter(worldId, bookId, chapterId) {
      const result = database
        .delete(writingChapters)
        .where(
          and(
            eq(writingChapters.worldId, worldId),
            eq(writingChapters.bookId, bookId),
            eq(writingChapters.id, chapterId),
          ),
        )
        .run();

      return result.changes > 0;
    },

    listIdeas(worldId, status) {
      const conditions = [eq(writingIdeas.worldId, worldId)];

      if (status !== undefined) {
        conditions.push(eq(writingIdeas.status, status));
      }

      return database
        .select()
        .from(writingIdeas)
        .where(and(...conditions))
        .orderBy(desc(writingIdeas.updatedAt), asc(writingIdeas.id))
        .all()
        .map(toIdeaRecord);
    },

    findIdea(worldId, ideaId) {
      const row = database
        .select()
        .from(writingIdeas)
        .where(
          and(eq(writingIdeas.worldId, worldId), eq(writingIdeas.id, ideaId)),
        )
        .get();

      return row === undefined ? null : toIdeaRecord(row);
    },

    countIdeas(worldId) {
      const row = database
        .select({ total: sql<number>`count(*)` })
        .from(writingIdeas)
        .where(eq(writingIdeas.worldId, worldId))
        .get();

      return row?.total ?? 0;
    },

    insertIdea(record) {
      database
        .insert(writingIdeas)
        .values({
          id: record.id,
          worldId: record.worldId,
          text: record.text,
          status: record.status,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        })
        .run();
    },

    updateIdea(worldId, ideaId, text, updatedAt) {
      const result = database
        .update(writingIdeas)
        .set({ text, updatedAt })
        .where(
          and(eq(writingIdeas.worldId, worldId), eq(writingIdeas.id, ideaId)),
        )
        .run();

      return result.changes > 0;
    },

    updateIdeaStatus(worldId, ideaId, status, updatedAt) {
      const result = database
        .update(writingIdeas)
        .set({ status, updatedAt })
        .where(
          and(eq(writingIdeas.worldId, worldId), eq(writingIdeas.id, ideaId)),
        )
        .run();

      return result.changes > 0;
    },

    deleteIdea(worldId, ideaId) {
      const result = database
        .delete(writingIdeas)
        .where(
          and(eq(writingIdeas.worldId, worldId), eq(writingIdeas.id, ideaId)),
        )
        .run();

      return result.changes > 0;
    },

    listVersions(chapterId, limit) {
      return database
        .select()
        .from(writingChapterVersions)
        .where(eq(writingChapterVersions.chapterId, chapterId))
        .orderBy(
          desc(writingChapterVersions.createdAt),
          desc(writingChapterVersions.id),
        )
        .limit(limit)
        .all()
        .map(toChapterVersionRecord);
    },

    listAllVersions(chapterId) {
      return database
        .select()
        .from(writingChapterVersions)
        .where(eq(writingChapterVersions.chapterId, chapterId))
        .orderBy(
          desc(writingChapterVersions.createdAt),
          desc(writingChapterVersions.id),
        )
        .all()
        .map(toChapterVersionRecord);
    },

    findLatestVersion(chapterId) {
      const row = database
        .select()
        .from(writingChapterVersions)
        .where(eq(writingChapterVersions.chapterId, chapterId))
        .orderBy(
          desc(writingChapterVersions.createdAt),
          desc(writingChapterVersions.id),
        )
        .limit(1)
        .get();

      return row === undefined ? null : toChapterVersionRecord(row);
    },

    findVersion(chapterId, versionId) {
      const row = database
        .select()
        .from(writingChapterVersions)
        .where(
          and(
            eq(writingChapterVersions.chapterId, chapterId),
            eq(writingChapterVersions.id, versionId),
          ),
        )
        .get();

      return row === undefined ? null : toChapterVersionRecord(row);
    },

    insertVersion(record) {
      database
        .insert(writingChapterVersions)
        .values({
          id: record.id,
          chapterId: record.chapterId,
          document: record.document,
          text: record.text,
          textPreview: record.textPreview,
          origin: record.origin,
          label: record.label,
          createdAt: record.createdAt,
        })
        .run();
    },

    deleteVersions(ids) {
      if (ids.length === 0) {
        return;
      }

      database
        .delete(writingChapterVersions)
        .where(inArray(writingChapterVersions.id, [...ids]))
        .run();
    },
  };
}

function toBookSummaryRecord(row: BookSummaryRow): BookSummaryRecord {
  return {
    id: row.id,
    worldId: row.worldId,
    title: row.title,
    description: row.description,
    orderIndex: row.orderIndex,
    chapterCount: row.chapterCount,
    wordCount: row.wordCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toChapterRecord(row: ChapterRow): ChapterRecord {
  return {
    id: row.id,
    worldId: row.worldId,
    bookId: row.bookId,
    title: row.title,
    summary: row.summary,
    orderIndex: row.orderIndex,
    document: row.document,
    text: row.text,
    wordCount: row.wordCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toChapterVersionRecord(row: ChapterVersionRow): ChapterVersionRecord {
  return {
    id: row.id,
    chapterId: row.chapterId,
    document: row.document,
    text: row.text,
    textPreview: row.textPreview,
    origin: isWritingVersionOrigin(row.origin) ? row.origin : 'auto',
    label: row.label,
    createdAt: row.createdAt,
  };
}

function toIdeaRecord(row: IdeaRow): IdeaRecord {
  return {
    id: row.id,
    worldId: row.worldId,
    text: row.text,
    status: isWritingIdeaStatus(row.status) ? row.status : 'open',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
