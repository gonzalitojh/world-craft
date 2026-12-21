/**
 * Servicio de dominio de la sección de escritura.
 *
 * Orquesta libros, capítulos, versiones, ideas, estado, separadores de escena,
 * nota única, notas al margen y léxico sobre el repositorio: normaliza títulos,
 * descripciones, resúmenes, textos, términos y etiquetas, aplica los límites del
 * contrato, mantiene el orden contiguo desde cero dentro de cada mundo o libro
 * y serializa el documento enriquecido con su texto plano y recuento de
 * palabras. Cada mundo conserva al menos un libro: abrir su lista crea el
 * inicial si no existe, y ningún capítulo se escribe fuera de un libro del
 * mismo mundo. Las notas exigen pertenencia al capítulo y el léxico al mundo, y
 * un término repetido nunca llega a dos filas.
 * No conoce Electron ni IPC: recibe la base compartida, la carpeta opcional de
 * respaldos, el reloj y el generador de IDs, y agrupa cada mutación en una
 * transacción de SQLite. Tras confirmar el guardado escribe la copia espejo en
 * archivo (la del hito manual se encola fuera de la respuesta); un fallo de esa
 * copia no deshace el contenido ya guardado.
 *
 * Política de errores:
 * - Entrada inválida (título, descripción, resumen, documento, texto, estado de
 *   idea o de capítulo, separadores, nota, término de léxico, etiqueta de
 *   versión, y mundo ausente o borrado en las escrituras): `WritingInputError`,
 *   que el handler traduce a `INVALID_INPUT`.
 * - Resultados de dominio (libro, capítulo, idea o entrada de léxico
 *   inexistentes): `null`, lista vacía o `{ deleted: false }` /
 *   `{ removed: false }`, sin lanzar.
 * - Las lecturas de un mundo inexistente o borrado devuelven lista vacía o
 *   `null`, y un documento o una lista de separadores heredados corruptos se
 *   leen como `document: null` o `separators: []` conservando el texto plano y
 *   el recuento guardados.
 */
import type { EntityRichTextDocument } from '../../shared/contracts/entities';
import {
  isWritingChapterStatus,
  isWritingIdeaStatus,
  isWritingLexiconCategory,
  isWritingSceneSeparatorList,
  WRITING_BOOKS_MAX_PER_WORLD,
  WRITING_BOOK_DESCRIPTION_MAX_LENGTH,
  WRITING_BOOK_TITLE_MAX_LENGTH,
  WRITING_CHAPTERS_MAX_PER_WORLD,
  WRITING_CHAPTER_JSON_MAX_LENGTH,
  WRITING_CHAPTER_NOTE_MAX_LENGTH,
  WRITING_CHAPTER_PREVIEW_MAX_LENGTH,
  WRITING_CHAPTER_SUMMARY_MAX_LENGTH,
  WRITING_CHAPTER_TEXT_MAX_LENGTH,
  WRITING_CHAPTER_TITLE_MAX_LENGTH,
  WRITING_IDEAS_MAX_PER_WORLD,
  WRITING_IDEA_TEXT_MAX_LENGTH,
  WRITING_LEXICON_CATEGORY_DEFAULT,
  WRITING_LEXICON_TERM_MAX_LENGTH,
  WRITING_LEXICON_TERMS_MAX_PER_WORLD,
  WRITING_MARGIN_NOTES_MAX_PER_CHAPTER,
  WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH,
  type WritingBackupState,
  type WritingBookCreateInput,
  type WritingBookDeleteResult,
  type WritingBookDetail,
  type WritingBookListInput,
  type WritingBookRemoveInput,
  type WritingBookRenameInput,
  type WritingBookReorderInput,
  type WritingBookSummary,
  type WritingChapterCreateInput,
  type WritingChapterDeleteResult,
  type WritingChapterDetail,
  type WritingChapterGetInput,
  type WritingChapterListInput,
  type WritingChapterNoteInput,
  type WritingChapterRemoveInput,
  type WritingChapterRenameInput,
  type WritingChapterReorderInput,
  type WritingChapterSaveInput,
  type WritingChapterSetSeparatorsInput,
  type WritingChapterSetStatusInput,
  type WritingChapterStatus,
  type WritingChapterSummary,
  type WritingChapterVersionSummary,
  type WritingIdea,
  type WritingIdeaCreateInput,
  type WritingIdeaListInput,
  type WritingIdeaRemoveInput,
  type WritingIdeaRemoveResult,
  type WritingIdeaSetStatusInput,
  type WritingIdeaStatus,
  type WritingIdeaUpdateInput,
  type WritingLexiconCategory,
  type WritingLexiconCreateInput,
  type WritingLexiconEntry,
  type WritingLexiconListInput,
  type WritingLexiconRemoveInput,
  type WritingLexiconRemoveResult,
  type WritingLexiconUpdateInput,
  type WritingMarginNote,
  type WritingMarginNoteCreateInput,
  type WritingMarginNoteListInput,
  type WritingMarginNoteRemoveInput,
  type WritingMarginNoteRemoveResult,
  type WritingMarginNoteUpdateInput,
  type WritingSceneSeparator,
  type WritingVersionCreateInput,
  type WritingVersionCreateResult,
  type WritingVersionListInput,
  type WritingVersionRestoreInput,
  type WritingVersionRestoreResult,
} from '../../shared/contracts/writing';
import {
  entityDescriptionDocumentSchema,
  extractEntityDescriptionText,
} from '../../shared/entities/description';
import type { WorldCraftDatabase } from '../db/client';
import type { SqliteDatabase } from '../db/connection';
import { generateUuidv7 } from '../db/ids';
import {
  createWritingBackup,
  type WritingBackup,
  type WritingChapterMirrorSource,
} from './backup';
import {
  createWritingRepository,
  type BookRecord,
  type BookSummaryRecord,
  type ChapterRecord,
  type IdeaRecord,
  type LexiconRecord,
  type MarginNoteRecord,
} from './repository';
import { countWords, truncateText } from './text';
import { createWritingVersions, normalizeVersionLabel } from './versions';

/** Códigos estables de entrada rechazada. */
export type WritingInputErrorCode =
  | 'WRITING_WORLD_NOT_FOUND'
  | 'WRITING_BOOK_NOT_FOUND'
  | 'WRITING_CHAPTER_NOT_FOUND'
  | 'WRITING_BOOK_TITLE_INVALID'
  | 'WRITING_BOOK_DESCRIPTION_INVALID'
  | 'WRITING_BOOK_LIMIT_REACHED'
  | 'WRITING_CHAPTER_TITLE_INVALID'
  | 'WRITING_CHAPTER_SUMMARY_INVALID'
  | 'WRITING_CHAPTER_LIMIT_REACHED'
  | 'WRITING_CHAPTER_STATUS_INVALID'
  | 'WRITING_CHAPTER_SEPARATORS_INVALID'
  | 'WRITING_CHAPTER_NOTE_INVALID'
  | 'WRITING_DOCUMENT_INVALID'
  | 'WRITING_IDEA_TEXT_INVALID'
  | 'WRITING_IDEA_LIMIT_REACHED'
  | 'WRITING_IDEA_STATUS_INVALID'
  | 'WRITING_MARGIN_NOTE_TEXT_INVALID'
  | 'WRITING_MARGIN_NOTE_RESOLVED_INVALID'
  | 'WRITING_MARGIN_NOTE_UPDATE_EMPTY'
  | 'WRITING_MARGIN_NOTE_LIMIT_REACHED'
  | 'WRITING_LEXICON_TERM_INVALID'
  | 'WRITING_LEXICON_CATEGORY_INVALID'
  | 'WRITING_LEXICON_TERM_DUPLICATED'
  | 'WRITING_LEXICON_LIMIT_REACHED'
  | 'WRITING_LEXICON_UPDATE_EMPTY'
  | 'WRITING_VERSION_LABEL_INVALID';

/**
 * Entrada de escritura rechazada por una regla de dominio.
 *
 * El handler IPC la traduce a `INVALID_INPUT`; los resultados de dominio
 * (capítulo o idea inexistente) viajan como `null` o listas vacías y no como
 * excepciones. El mensaje nunca incluye el contenido del documento.
 */
export class WritingInputError extends Error {
  readonly code: WritingInputErrorCode;

  constructor(code: WritingInputErrorCode) {
    super(`Entrada de escritura rechazada: ${code}`);
    this.name = 'WritingInputError';
    this.code = code;
  }
}

/** Servicio público de escritura. */
export interface WritingService {
  listBooks(input: WritingBookListInput): readonly WritingBookSummary[];
  createBook(input: WritingBookCreateInput): WritingBookDetail;
  renameBook(input: WritingBookRenameInput): WritingBookDetail | null;
  reorderBook(input: WritingBookReorderInput): readonly WritingBookSummary[];
  removeBook(input: WritingBookRemoveInput): WritingBookDeleteResult;
  listChapters(
    input: WritingChapterListInput,
  ): readonly WritingChapterSummary[];
  getChapter(input: WritingChapterGetInput): WritingChapterDetail | null;
  createChapter(input: WritingChapterCreateInput): WritingChapterDetail;
  renameChapter(input: WritingChapterRenameInput): WritingChapterDetail | null;
  reorderChapter(
    input: WritingChapterReorderInput,
  ): readonly WritingChapterSummary[];
  removeChapter(input: WritingChapterRemoveInput): WritingChapterDeleteResult;
  saveChapter(input: WritingChapterSaveInput): WritingChapterDetail | null;
  setChapterStatus(
    input: WritingChapterSetStatusInput,
  ): WritingChapterDetail | null;
  setChapterSeparators(
    input: WritingChapterSetSeparatorsInput,
  ): WritingChapterDetail | null;
  setChapterNote(input: WritingChapterNoteInput): WritingChapterDetail | null;
  listVersions(
    input: WritingVersionListInput,
  ): readonly WritingChapterVersionSummary[];
  createVersion(input: WritingVersionCreateInput): WritingVersionCreateResult;
  restoreVersion(
    input: WritingVersionRestoreInput,
  ): WritingVersionRestoreResult;
  listMarginNotes(
    input: WritingMarginNoteListInput,
  ): readonly WritingMarginNote[];
  createMarginNote(input: WritingMarginNoteCreateInput): WritingMarginNote;
  updateMarginNote(
    input: WritingMarginNoteUpdateInput,
  ): WritingMarginNote | null;
  removeMarginNote(
    input: WritingMarginNoteRemoveInput,
  ): WritingMarginNoteRemoveResult;
  listIdeas(input: WritingIdeaListInput): readonly WritingIdea[];
  createIdea(input: WritingIdeaCreateInput): WritingIdea;
  updateIdea(input: WritingIdeaUpdateInput): WritingIdea | null;
  setIdeaStatus(input: WritingIdeaSetStatusInput): WritingIdea | null;
  removeIdea(input: WritingIdeaRemoveInput): WritingIdeaRemoveResult;
  listLexicon(input: WritingLexiconListInput): readonly WritingLexiconEntry[];
  createLexiconEntry(input: WritingLexiconCreateInput): WritingLexiconEntry;
  updateLexiconEntry(
    input: WritingLexiconUpdateInput,
  ): WritingLexiconEntry | null;
  removeLexiconEntry(
    input: WritingLexiconRemoveInput,
  ): WritingLexiconRemoveResult;
}

/** Opciones del servicio; todas las dependencias externas se inyectan. */
export interface WritingServiceOptions {
  readonly database: WorldCraftDatabase;
  /** Conexión subyacente para agrupar cada mutación. */
  readonly sqlite: SqliteDatabase;
  /** Carpeta de la copia espejo en archivo; sin ella no se copia. */
  readonly backupsDir?: string | undefined;
  /** Copias fechadas por capítulo; por defecto, la retención del módulo. */
  readonly backupRetentionMax?: number | undefined;
  readonly now?: () => number;
  readonly generateId?: () => string;
  /**
   * Encola trabajo detrás de la respuesta IPC; por defecto, un macrotask que
   * no mantiene vivo el proceso. Las pruebas pueden inyectar una cola.
   */
  readonly defer?: ((task: () => void) => void) | undefined;
  /**
   * Recibe el estado de las copias espejo diferidas al terminar, sin bloquear
   * la respuesta ni invalidar la versión ya guardada.
   */
  readonly onBackupState?: ((state: WritingBackupState) => void) | undefined;
}

/** Crea el servicio sobre la base compartida del proceso principal. */
export function createWritingService(
  options: WritingServiceOptions,
): WritingService {
  const repository = createWritingRepository(options.database);
  const now = options.now ?? Date.now;
  const generateId = options.generateId ?? generateUuidv7;
  // Trabajo pesado fuera del camino crítico: la respuesta IPC ya viajó cuando
  // corre el macrotask, y `unref` evita retener el cierre de la aplicación.
  const defer =
    options.defer ??
    ((task: () => void): void => {
      const timer = setTimeout(task, 0);

      timer.unref?.();
    });
  const versions = createWritingVersions({ repository, generateId });
  // Drizzle usa la misma conexión de better-sqlite3: una transacción nativa
  // agrupa las lecturas de recuento y las escrituras de orden sin otra capa.
  const write = <T>(operation: () => T): T =>
    options.sqlite.transaction(operation)();

  // La copia espejo es independiente de la base: si falla, el guardado ya
  // confirmado se mantiene y solo se informa del estado de la copia.
  const backups: WritingBackup | null =
    options.backupsDir === undefined
      ? null
      : createWritingBackup({
          backupsDir: options.backupsDir,
          retentionMax: options.backupRetentionMax,
        });

  const mirrorSource = (
    chapter: WritingChapterDetail,
    savedAt = chapter.updatedAt,
  ): WritingChapterMirrorSource => ({
    id: chapter.id,
    worldId: chapter.worldId,
    title: chapter.title,
    document: chapter.document,
    text: chapter.text,
    savedAt,
  });

  const mirrorChapter = (
    chapter: WritingChapterDetail,
    milestone: boolean,
    savedAt?: number,
  ): WritingBackupState | undefined => {
    if (backups === null) {
      return undefined;
    }

    const source = mirrorSource(chapter, savedAt);

    return milestone
      ? backups.writeMilestone(source)
      : backups.writeLatest(source);
  };

  const worldAlive = (worldId: string): boolean => {
    const state = repository.worldState(worldId);

    return state !== null && state.deletedAt === null;
  };

  /**
   * Exige un mundo vivo antes de escribir.
   *
   * Las lecturas de un mundo borrado devuelven vacío, pero una mutación sobre
   * él es una entrada inválida: el usuario no puede crear capítulos en un mundo
   * que ya no ve.
   */
  const requireWorldAlive = (worldId: string): void => {
    if (!worldAlive(worldId)) {
      throw new WritingInputError('WRITING_WORLD_NOT_FOUND');
    }
  };

  /**
   * Garantiza el libro inicial al abrir la lista de un mundo.
   *
   * Un mundo recién creado no tiene libros: la primera lectura de la lista
   * crea «Manuscrito», el mismo título que usa la migración, para que la vista
   * siempre tenga dónde crear capítulos.
   */
  const ensureInitialBook = (worldId: string): void => {
    if (repository.countBooks(worldId) > 0) {
      return;
    }

    const at = now();

    repository.insertBook({
      id: generateId(),
      worldId,
      title: INITIAL_BOOK_TITLE,
      description: '',
      orderIndex: 0,
      createdAt: at,
      updatedAt: at,
    });
  };

  return {
    listBooks(input) {
      return write(() => {
        if (!worldAlive(input.worldId)) {
          return [];
        }

        ensureInitialBook(input.worldId);

        return repository.listBooks(input.worldId).map(toBookSummary);
      });
    },

    createBook(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        if (
          repository.countBooks(input.worldId) >= WRITING_BOOKS_MAX_PER_WORLD
        ) {
          throw new WritingInputError('WRITING_BOOK_LIMIT_REACHED');
        }

        const orderIndex = (repository.maxBookOrder(input.worldId) ?? -1) + 1;
        const title =
          input.title === undefined
            ? `Libro ${orderIndex + 1}`
            : normalizeBookTitle(input.title);
        const description =
          input.description === undefined
            ? ''
            : normalizeBookDescription(input.description);
        const record: BookRecord = {
          id: generateId(),
          worldId: input.worldId,
          title,
          description,
          orderIndex,
          createdAt: at,
          updatedAt: at,
        };

        repository.insertBook(record);

        return toBookDetail(record);
      });
    },

    renameBook(input) {
      const at = now();

      return write((): WritingBookDetail | null => {
        requireWorldAlive(input.worldId);

        const existing = repository.findBook(input.worldId, input.bookId);

        if (existing === null) {
          return null;
        }

        const title = normalizeBookTitle(input.title);
        const description =
          input.description === undefined
            ? existing.description
            : normalizeBookDescription(input.description);

        repository.updateBook({
          ...existing,
          title,
          description,
          updatedAt: at,
        });

        const updated = repository.findBook(input.worldId, input.bookId);

        return updated === null ? null : toBookSummary(updated);
      });
    },

    reorderBook(input) {
      return write(() => {
        requireWorldAlive(input.worldId);

        const books = repository.listBooks(input.worldId);

        // Una dirección desconocida o un libro ausente no rompen la lista:
        // se devuelve el orden actual sin tocar la base.
        if (input.direction !== 'up' && input.direction !== 'down') {
          return books.map(toBookSummary);
        }

        const index = books.findIndex((book) => book.id === input.bookId);
        const targetIndex = input.direction === 'up' ? index - 1 : index + 1;
        const book = books[index];
        const neighbor = books[targetIndex];

        if (book === undefined || neighbor === undefined) {
          return books.map(toBookSummary);
        }

        // Igual que en los capítulos: el índice único (world_id, order_index)
        // obliga a pasar por una posición temporal libre antes de intercambiar.
        const temporary = (repository.maxBookOrder(input.worldId) ?? -1) + 1;

        repository.updateBookOrder(input.worldId, book.id, temporary);
        repository.updateBookOrder(input.worldId, neighbor.id, book.orderIndex);
        repository.updateBookOrder(input.worldId, book.id, neighbor.orderIndex);

        return repository.listBooks(input.worldId).map(toBookSummary);
      });
    },

    removeBook(input) {
      return write(() => {
        requireWorldAlive(input.worldId);

        const existing = repository.findBook(input.worldId, input.bookId);

        // El último libro no se elimina: el mundo siempre conserva uno.
        if (existing === null || repository.countBooks(input.worldId) <= 1) {
          return { deleted: false };
        }

        if (!repository.deleteBook(input.worldId, input.bookId)) {
          return { deleted: false };
        }

        // Renumera en ascendente por posición, como al borrar un capítulo:
        // corrige el hueco y cualquier hueco heredado sin chocar con el único.
        repository.listBooks(input.worldId).forEach((book, index) => {
          if (book.orderIndex !== index) {
            repository.updateBookOrder(input.worldId, book.id, index);
          }
        });

        return { deleted: true };
      });
    },

    listChapters(input) {
      if (!worldAlive(input.worldId)) {
        return [];
      }

      if (repository.findBook(input.worldId, input.bookId) === null) {
        return [];
      }

      return repository.listChapters(input.bookId).map(toChapterSummary);
    },

    getChapter(input) {
      if (!worldAlive(input.worldId)) {
        return null;
      }

      const record = repository.findBookChapter(
        input.worldId,
        input.bookId,
        input.chapterId,
      );

      if (record === null) {
        return null;
      }

      // El detalle reúne estado, separadores y notas: es la lectura completa
      // del capítulo para el editor.
      return {
        ...toChapterDetail(record),
        marginNotes: repository.listMarginNotes(record.id).map(toMarginNote),
      };
    },

    createChapter(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        if (repository.findBook(input.worldId, input.bookId) === null) {
          throw new WritingInputError('WRITING_BOOK_NOT_FOUND');
        }

        if (
          repository.countChapters(input.worldId) >=
          WRITING_CHAPTERS_MAX_PER_WORLD
        ) {
          throw new WritingInputError('WRITING_CHAPTER_LIMIT_REACHED');
        }

        // El capítulo nace al final de su libro: orden contiguo desde cero.
        const orderIndex = (repository.maxChapterOrder(input.bookId) ?? -1) + 1;
        const title =
          input.title === undefined
            ? `Capítulo ${orderIndex + 1}`
            : normalizeChapterTitle(input.title);
        const record: ChapterRecord = {
          id: generateId(),
          worldId: input.worldId,
          bookId: input.bookId,
          title,
          summary: null,
          authorNote: null,
          orderIndex,
          document: null,
          text: '',
          wordCount: 0,
          status: 'draft',
          separators: '[]',
          createdAt: at,
          updatedAt: at,
        };

        repository.insertChapter(record);

        return toChapterDetail(record);
      });
    },

    renameChapter(input) {
      const at = now();

      const renamed = write((): WritingChapterDetail | null => {
        requireWorldAlive(input.worldId);

        const existing = repository.findBookChapter(
          input.worldId,
          input.bookId,
          input.chapterId,
        );

        if (existing === null) {
          return null;
        }

        const updated: ChapterRecord = {
          ...existing,
          title: normalizeChapterTitle(input.title),
          updatedAt: at,
        };

        repository.updateChapter(updated);

        return toChapterDetail(updated);
      });

      if (renamed !== null) {
        // El espejo guarda también el título: se refresca al renombrar.
        mirrorChapter(renamed, false);
      }

      return renamed;
    },

    reorderChapter(input) {
      return write(() => {
        requireWorldAlive(input.worldId);

        if (repository.findBook(input.worldId, input.bookId) === null) {
          return [];
        }

        const chapters = repository.listChapters(input.bookId);

        // Una dirección desconocida o un capítulo ausente no rompen la lista:
        // se devuelve el orden actual sin tocar la base.
        if (input.direction !== 'up' && input.direction !== 'down') {
          return chapters.map(toChapterSummary);
        }

        const index = chapters.findIndex(
          (chapter) => chapter.id === input.chapterId,
        );
        const targetIndex = input.direction === 'up' ? index - 1 : index + 1;
        const chapter = chapters[index];
        const neighbor = chapters[targetIndex];

        if (chapter === undefined || neighbor === undefined) {
          return chapters.map(toChapterSummary);
        }

        // El índice único (book_id, order_index) no permite dos filas en la
        // misma posición: el capítulo pasa por una posición temporal libre
        // (máximo + 1) antes de intercambiarse con su vecino.
        const temporary = (repository.maxChapterOrder(input.bookId) ?? -1) + 1;

        repository.updateChapterOrder(input.bookId, chapter.id, temporary);
        repository.updateChapterOrder(
          input.bookId,
          neighbor.id,
          chapter.orderIndex,
        );
        repository.updateChapterOrder(
          input.bookId,
          chapter.id,
          neighbor.orderIndex,
        );

        return repository.listChapters(input.bookId).map(toChapterSummary);
      });
    },

    removeChapter(input) {
      return write(() => {
        requireWorldAlive(input.worldId);

        const existing = repository.findBookChapter(
          input.worldId,
          input.bookId,
          input.chapterId,
        );

        if (
          existing === null ||
          !repository.deleteChapter(
            input.worldId,
            input.bookId,
            input.chapterId,
          )
        ) {
          return { deleted: false };
        }

        // Renumera en ASCENDENTE por posición (0..n-1): además del hueco del
        // capítulo borrado, corrige cualquier hueco heredado. Como cada destino
        // es menor o igual que la posición actual y el hueco previo ya está
        // libre, nunca choca con el índice único (book_id, order_index).
        repository.listChapters(input.bookId).forEach((chapter, index) => {
          if (chapter.orderIndex !== index) {
            repository.updateChapterOrder(input.bookId, chapter.id, index);
          }
        });

        return { deleted: true };
      });
    },

    saveChapter(input) {
      const at = now();

      const saved = write((): WritingChapterDetail | null => {
        requireWorldAlive(input.worldId);

        const existing = repository.findBookChapter(
          input.worldId,
          input.bookId,
          input.chapterId,
        );

        if (existing === null) {
          return null;
        }

        const content = normalizeChapterContent(input.document);
        const summary = normalizeChapterSummary(
          input.summary,
          existing.summary,
        );

        if (
          !repository.updateChapterContent(
            input.worldId,
            input.chapterId,
            content.document,
            content.text,
            content.wordCount,
            at,
            summary,
          )
        ) {
          return null;
        }

        // Solo un cambio real abre una ráfaga: guardar el mismo contenido no
        // llena el historial con versiones idénticas. La versión guarda el
        // estado saliente dentro de la misma transacción que el guardado.
        if (
          existing.document !== content.document ||
          existing.text !== content.text
        ) {
          versions.recordAuto(existing, at);
        }

        const updated = repository.findBookChapter(
          input.worldId,
          input.bookId,
          input.chapterId,
        );

        return updated === null ? null : toChapterDetail(updated);
      });

      if (saved === null) {
        return null;
      }

      // La copia se escribe después de confirmar la transacción: si falla, el
      // capítulo sigue guardado y el estado `failed` lo informa.
      const backup = mirrorChapter(saved, false);

      return backup === undefined ? saved : { ...saved, backup };
    },

    setChapterStatus(input) {
      const at = now();

      return write((): WritingChapterDetail | null => {
        requireWorldAlive(input.worldId);

        const existing = repository.findBookChapter(
          input.worldId,
          input.bookId,
          input.chapterId,
        );

        if (existing === null) {
          return null;
        }

        const status = normalizeChapterStatus(input.status);

        // Solo cambian estado y marca de tiempo: el contenido queda intacto.
        if (
          !repository.updateChapterStatus(
            input.worldId,
            input.chapterId,
            status,
            at,
          )
        ) {
          return null;
        }

        return toChapterDetail({ ...existing, status, updatedAt: at });
      });
    },

    setChapterSeparators(input) {
      const at = now();

      return write((): WritingChapterDetail | null => {
        requireWorldAlive(input.worldId);

        const existing = repository.findBookChapter(
          input.worldId,
          input.bookId,
          input.chapterId,
        );

        if (existing === null) {
          return null;
        }

        const separators = normalizeChapterSeparators(input.separators);

        // Igual que el estado: separadores y marca de tiempo, nada más.
        if (
          !repository.updateChapterSeparators(
            input.worldId,
            input.chapterId,
            separators,
            at,
          )
        ) {
          return null;
        }

        return toChapterDetail({ ...existing, separators, updatedAt: at });
      });
    },

    setChapterNote(input) {
      const at = now();

      return write((): WritingChapterDetail | null => {
        requireWorldAlive(input.worldId);

        const existing = repository.findBookChapter(
          input.worldId,
          input.bookId,
          input.chapterId,
        );

        if (existing === null) {
          return null;
        }

        const authorNote = normalizeChapterNote(input.note);

        // Solo cambian la nota y la marca de tiempo: el documento y el texto
        // del autoguardado quedan intactos.
        if (
          !repository.updateChapterNote(
            input.worldId,
            input.chapterId,
            authorNote,
            at,
          )
        ) {
          return null;
        }

        return toChapterDetail({ ...existing, authorNote, updatedAt: at });
      });
    },

    listVersions(input) {
      if (!worldAlive(input.worldId)) {
        return [];
      }

      const chapter = repository.findChapter(input.worldId, input.chapterId);

      if (chapter === null) {
        return [];
      }

      return versions.list(input.chapterId, input.limit);
    },

    createVersion(input) {
      const at = now();

      const { result, mirror } = write(
        (): {
          readonly result: WritingVersionCreateResult;
          readonly mirror: ChapterRecord | null;
        } => {
          requireWorldAlive(input.worldId);

          const chapter = repository.findChapter(
            input.worldId,
            input.chapterId,
          );

          if (chapter === null) {
            return {
              result: { created: false, reason: 'not-found' },
              mirror: null,
            };
          }

          const label = normalizeVersionLabel(input.label);

          if (label === null) {
            throw new WritingInputError('WRITING_VERSION_LABEL_INVALID');
          }

          const created = versions.createManual(chapter, label, at);

          // Hito manual: además del último espejo se conserva una copia fechada
          // con retención. La copia serializa el documento completo, así que se
          // hace fuera de la transacción y después de responder al IPC; solo se
          // captura el estado ya versionado.
          return {
            result: created,
            mirror: created.created && backups !== null ? chapter : null,
          };
        },
      );

      if (mirror !== null) {
        defer(() => {
          const state = mirrorChapter(toChapterDetail(mirror), true, at);

          if (state === undefined) {
            return;
          }

          try {
            options.onBackupState?.(state);
          } catch {
            // Informar del estado nunca puede romper el proceso principal.
          }
        });
      }

      return result;
    },

    restoreVersion(input) {
      const at = now();

      const result = write((): WritingVersionRestoreResult => {
        requireWorldAlive(input.worldId);

        const chapter = repository.findChapter(input.worldId, input.chapterId);

        if (chapter === null) {
          return { restored: false, reason: 'not-found' };
        }

        return versions.restore(chapter, input.versionId, at);
      });

      if (result.restored) {
        // El contenido restaurado es el nuevo estado: el espejo se refresca.
        const updated = repository.findChapter(input.worldId, input.chapterId);

        if (updated !== null) {
          mirrorChapter(toChapterDetail(updated), false);
        }
      }

      return result;
    },

    listMarginNotes(input) {
      if (!worldAlive(input.worldId)) {
        return [];
      }

      if (repository.findChapter(input.worldId, input.chapterId) === null) {
        return [];
      }

      return repository.listMarginNotes(input.chapterId).map(toMarginNote);
    },

    createMarginNote(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        if (repository.findChapter(input.worldId, input.chapterId) === null) {
          throw new WritingInputError('WRITING_CHAPTER_NOT_FOUND');
        }

        const text = normalizeMarginNoteText(input.text);

        if (
          repository.countMarginNotes(input.chapterId) >=
          WRITING_MARGIN_NOTES_MAX_PER_CHAPTER
        ) {
          throw new WritingInputError('WRITING_MARGIN_NOTE_LIMIT_REACHED');
        }

        const record: MarginNoteRecord = {
          id: generateId(),
          chapterId: input.chapterId,
          text,
          resolved: false,
          createdAt: at,
          updatedAt: at,
        };

        repository.insertMarginNote(record);

        return toMarginNote(record);
      });
    },

    updateMarginNote(input) {
      const at = now();

      return write((): WritingMarginNote | null => {
        requireWorldAlive(input.worldId);

        if (repository.findChapter(input.worldId, input.chapterId) === null) {
          return null;
        }

        const existing = repository.findMarginNote(
          input.chapterId,
          input.noteId,
        );

        if (existing === null) {
          return null;
        }

        // Una actualización sin texto ni estado no es un cambio: se rechaza
        // antes de tocar la fila, igual que en el léxico.
        if (input.text === undefined && input.resolved === undefined) {
          throw new WritingInputError('WRITING_MARGIN_NOTE_UPDATE_EMPTY');
        }

        const text =
          input.text === undefined
            ? existing.text
            : normalizeMarginNoteText(input.text);
        const resolved =
          input.resolved === undefined
            ? existing.resolved
            : normalizeMarginNoteResolved(input.resolved);

        if (
          !repository.updateMarginNote(
            input.chapterId,
            input.noteId,
            text,
            resolved,
            at,
          )
        ) {
          return null;
        }

        return toMarginNote({ ...existing, text, resolved, updatedAt: at });
      });
    },

    removeMarginNote(input) {
      return write(() => {
        requireWorldAlive(input.worldId);

        if (repository.findChapter(input.worldId, input.chapterId) === null) {
          return { removed: false };
        }

        return {
          removed: repository.deleteMarginNote(input.chapterId, input.noteId),
        };
      });
    },

    listIdeas(input) {
      if (!worldAlive(input.worldId)) {
        return [];
      }

      // El estado llega del renderer: se comprueba igual que al cambiarlo para
      // no devolver una lista vacía silenciosa ante un valor desconocido.
      const status =
        input.status === undefined
          ? undefined
          : normalizeIdeaStatus(input.status);

      return repository.listIdeas(input.worldId, status).map(toIdea);
    },

    createIdea(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        const text = normalizeIdeaText(input.text);

        if (
          repository.countIdeas(input.worldId) >= WRITING_IDEAS_MAX_PER_WORLD
        ) {
          throw new WritingInputError('WRITING_IDEA_LIMIT_REACHED');
        }

        const record: IdeaRecord = {
          id: generateId(),
          worldId: input.worldId,
          text,
          status: 'open',
          createdAt: at,
          updatedAt: at,
        };

        repository.insertIdea(record);

        return toIdea(record);
      });
    },

    updateIdea(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        const existing = repository.findIdea(input.worldId, input.ideaId);

        if (existing === null) {
          return null;
        }

        const text = normalizeIdeaText(input.text);

        if (!repository.updateIdea(input.worldId, input.ideaId, text, at)) {
          return null;
        }

        return toIdea({ ...existing, text, updatedAt: at });
      });
    },

    setIdeaStatus(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        const existing = repository.findIdea(input.worldId, input.ideaId);

        if (existing === null) {
          return null;
        }

        const status = normalizeIdeaStatus(input.status);

        if (
          !repository.updateIdeaStatus(input.worldId, input.ideaId, status, at)
        ) {
          return null;
        }

        return toIdea({ ...existing, status, updatedAt: at });
      });
    },

    removeIdea(input) {
      return write(() => {
        requireWorldAlive(input.worldId);

        return { removed: repository.deleteIdea(input.worldId, input.ideaId) };
      });
    },

    listLexicon(input) {
      if (!worldAlive(input.worldId)) {
        return [];
      }

      const category =
        input.category === undefined
          ? undefined
          : normalizeLexiconCategory(input.category);

      return repository
        .listLexicon(input.worldId, category)
        .map(toLexiconEntry);
    },

    createLexiconEntry(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        const term = normalizeLexiconTerm(input.term);
        const category =
          input.category === undefined
            ? WRITING_LEXICON_CATEGORY_DEFAULT
            : normalizeLexiconCategory(input.category);

        // El índice único (world_id, term) no admite dos filas: el duplicado
        // se detecta antes de insertar y viaja como error de entrada.
        if (repository.findLexiconTerm(input.worldId, term) !== null) {
          throw new WritingInputError('WRITING_LEXICON_TERM_DUPLICATED');
        }

        if (
          repository.countLexicon(input.worldId) >=
          WRITING_LEXICON_TERMS_MAX_PER_WORLD
        ) {
          throw new WritingInputError('WRITING_LEXICON_LIMIT_REACHED');
        }

        const record: LexiconRecord = {
          id: generateId(),
          worldId: input.worldId,
          term,
          category,
          createdAt: at,
          updatedAt: at,
        };

        repository.insertLexiconEntry(record);

        return toLexiconEntry(record);
      });
    },

    updateLexiconEntry(input) {
      const at = now();

      return write((): WritingLexiconEntry | null => {
        requireWorldAlive(input.worldId);

        const existing = repository.findLexiconEntry(
          input.worldId,
          input.entryId,
        );

        if (existing === null) {
          return null;
        }

        if (input.term === undefined && input.category === undefined) {
          throw new WritingInputError('WRITING_LEXICON_UPDATE_EMPTY');
        }

        const term =
          input.term === undefined
            ? existing.term
            : normalizeLexiconTerm(input.term);
        const category =
          input.category === undefined
            ? existing.category
            : normalizeLexiconCategory(input.category);

        // Renombrar a un término ya existente tampoco puede crear dos filas.
        if (term !== existing.term) {
          const duplicate = repository.findLexiconTerm(input.worldId, term);

          if (duplicate !== null && duplicate.id !== existing.id) {
            throw new WritingInputError('WRITING_LEXICON_TERM_DUPLICATED');
          }
        }

        if (
          !repository.updateLexiconEntry(
            input.worldId,
            input.entryId,
            term,
            category,
            at,
          )
        ) {
          return null;
        }

        return toLexiconEntry({ ...existing, term, category, updatedAt: at });
      });
    },

    removeLexiconEntry(input) {
      return write(() => {
        requireWorldAlive(input.worldId);

        return {
          removed: repository.deleteLexiconEntry(input.worldId, input.entryId),
        };
      });
    },
  };
}

/**
 * Servicio de sustitución cuando la base no está disponible (modo seguro).
 *
 * Cualquier llamada lanza y el router la convierte en `INTERNAL_ERROR`; la
 * interfaz muestra un estado de error en lugar de datos inventados.
 */
export function createUnavailableWritingService(): WritingService {
  const unavailable = (): never => {
    throw new Error('La escritura no está disponible en modo seguro.');
  };

  return {
    listBooks: unavailable,
    createBook: unavailable,
    renameBook: unavailable,
    reorderBook: unavailable,
    removeBook: unavailable,
    listChapters: unavailable,
    getChapter: unavailable,
    createChapter: unavailable,
    renameChapter: unavailable,
    reorderChapter: unavailable,
    removeChapter: unavailable,
    saveChapter: unavailable,
    setChapterStatus: unavailable,
    setChapterSeparators: unavailable,
    setChapterNote: unavailable,
    listVersions: unavailable,
    createVersion: unavailable,
    restoreVersion: unavailable,
    listMarginNotes: unavailable,
    createMarginNote: unavailable,
    updateMarginNote: unavailable,
    removeMarginNote: unavailable,
    listIdeas: unavailable,
    createIdea: unavailable,
    updateIdea: unavailable,
    setIdeaStatus: unavailable,
    removeIdea: unavailable,
    listLexicon: unavailable,
    createLexiconEntry: unavailable,
    updateLexiconEntry: unavailable,
    removeLexiconEntry: unavailable,
  };
}

/** Contenido del capítulo ya validado y listo para la fila. */
interface NormalizedChapterContent {
  readonly document: string | null;
  readonly text: string;
  readonly wordCount: number;
}

/** Título del libro inicial de un mundo sin libros; coincide con la migración. */
const INITIAL_BOOK_TITLE = 'Manuscrito';

/**
 * Tamaño máximo de los separadores serializados.
 *
 * Replica la restricción de la columna: el contrato acota la forma y el número
 * de separadores, pero el JSON también debe caber en el límite de la base.
 */
const SEPARATORS_JSON_MAX_LENGTH = 20_000;

/**
 * Normaliza el título de un libro: recorta, colapsa espacios y exige 1..máximo.
 */
function normalizeBookTitle(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_BOOK_TITLE_INVALID');
  }

  const title = raw.trim().replace(/\s+/g, ' ');

  if (title.length === 0 || title.length > WRITING_BOOK_TITLE_MAX_LENGTH) {
    throw new WritingInputError('WRITING_BOOK_TITLE_INVALID');
  }

  return title;
}

/** Normaliza la descripción del libro: recorta, colapsa y admite vacío. */
function normalizeBookDescription(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_BOOK_DESCRIPTION_INVALID');
  }

  const description = raw.trim().replace(/\s+/g, ' ');

  if (description.length > WRITING_BOOK_DESCRIPTION_MAX_LENGTH) {
    throw new WritingInputError('WRITING_BOOK_DESCRIPTION_INVALID');
  }

  return description;
}

/**
 * Normaliza el resumen breve de un capítulo.
 *
 * `undefined` conserva el resumen guardado (un autoguardado del documento no
 * debe borrarlo); una cadena vacía lo elimina y el resto se recorta y colapsa.
 */
function normalizeChapterSummary(
  raw: unknown,
  current: string | null,
): string | null {
  if (raw === undefined) {
    return current;
  }

  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_CHAPTER_SUMMARY_INVALID');
  }

  const summary = raw.trim().replace(/\s+/g, ' ');

  if (summary.length === 0) {
    return null;
  }

  if (summary.length > WRITING_CHAPTER_SUMMARY_MAX_LENGTH) {
    throw new WritingInputError('WRITING_CHAPTER_SUMMARY_INVALID');
  }

  return summary;
}

/**
 * Normaliza el título: recorta, colapsa espacios y exige 1..máximo.
 *
 * El mismo criterio vale al crear y al renombrar; solo la creación sin título
 * usa el valor por defecto.
 */
function normalizeChapterTitle(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_CHAPTER_TITLE_INVALID');
  }

  const title = raw.trim().replace(/\s+/g, ' ');

  if (title.length === 0 || title.length > WRITING_CHAPTER_TITLE_MAX_LENGTH) {
    throw new WritingInputError('WRITING_CHAPTER_TITLE_INVALID');
  }

  return title;
}

/** Comprueba en tiempo de ejecución un estado de capítulo recibido por IPC. */
function normalizeChapterStatus(raw: unknown): WritingChapterStatus {
  if (!isWritingChapterStatus(raw)) {
    throw new WritingInputError('WRITING_CHAPTER_STATUS_INVALID');
  }

  return raw;
}

/**
 * Valida los separadores de escena y los serializa para la columna JSON.
 *
 * El contrato acota la forma y el número; la base también limita el tamaño
 * serializado, así que se comprueba aquí para no chocar con su restricción.
 */
function normalizeChapterSeparators(raw: unknown): string {
  if (!isWritingSceneSeparatorList(raw)) {
    throw new WritingInputError('WRITING_CHAPTER_SEPARATORS_INVALID');
  }

  const json = JSON.stringify(raw);

  if (json.length > SEPARATORS_JSON_MAX_LENGTH) {
    throw new WritingInputError('WRITING_CHAPTER_SEPARATORS_INVALID');
  }

  return json;
}

/**
 * Normaliza la nota de autor única de un capítulo.
 *
 * Unifica saltos CRLF/CR a LF, recorta extremos y guarda la cadena vacía como
 * `null` (borra la nota). El máximo lo impone el contrato y lo replica la
 * columna, así que se valida aquí antes de escribir.
 */
function normalizeChapterNote(raw: unknown): string | null {
  if (raw === null) {
    return null;
  }

  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_CHAPTER_NOTE_INVALID');
  }

  const note = raw.replace(/\r\n?/g, '\n').trim();

  if (note.length === 0) {
    return null;
  }

  if (note.length > WRITING_CHAPTER_NOTE_MAX_LENGTH) {
    throw new WritingInputError('WRITING_CHAPTER_NOTE_INVALID');
  }

  return note;
}

/** Normaliza una idea: saltos CRLF/CR a LF y recorta extremos. */
function normalizeIdeaText(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_IDEA_TEXT_INVALID');
  }

  const text = raw.replace(/\r\n?/g, '\n').trim();

  if (text.length === 0 || text.length > WRITING_IDEA_TEXT_MAX_LENGTH) {
    throw new WritingInputError('WRITING_IDEA_TEXT_INVALID');
  }

  return text;
}

/** Comprueba en tiempo de ejecución un estado de idea recibido por IPC. */
function normalizeIdeaStatus(raw: unknown): WritingIdeaStatus {
  if (!isWritingIdeaStatus(raw)) {
    throw new WritingInputError('WRITING_IDEA_STATUS_INVALID');
  }

  return raw;
}

/**
 * Normaliza el texto de una nota al margen: saltos CRLF/CR a LF y recorte.
 *
 * Igual que una idea: se exige al menos un carácter y el máximo del contrato.
 */
function normalizeMarginNoteText(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_MARGIN_NOTE_TEXT_INVALID');
  }

  const text = raw.replace(/\r\n?/g, '\n').trim();

  if (text.length === 0 || text.length > WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH) {
    throw new WritingInputError('WRITING_MARGIN_NOTE_TEXT_INVALID');
  }

  return text;
}

/** Comprueba el estado de resolución de una nota recibido por IPC. */
function normalizeMarginNoteResolved(raw: unknown): boolean {
  if (typeof raw !== 'boolean') {
    throw new WritingInputError('WRITING_MARGIN_NOTE_RESOLVED_INVALID');
  }

  return raw;
}

/**
 * Normaliza un término de léxico: colapsa espacios, recorta y unifica Unicode.
 *
 * La forma NFC evita que dos acentos escritos de distinto modo convivan como
 * términos distintos; el índice único compara la cadena ya normalizada.
 */
function normalizeLexiconTerm(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_LEXICON_TERM_INVALID');
  }

  const term = raw.normalize('NFC').replace(/\s+/g, ' ').trim();

  if (term.length === 0 || term.length > WRITING_LEXICON_TERM_MAX_LENGTH) {
    throw new WritingInputError('WRITING_LEXICON_TERM_INVALID');
  }

  return term;
}

/** Comprueba en tiempo de ejecución una categoría de léxico por IPC. */
function normalizeLexiconCategory(raw: unknown): WritingLexiconCategory {
  if (!isWritingLexiconCategory(raw)) {
    throw new WritingInputError('WRITING_LEXICON_CATEGORY_INVALID');
  }

  return raw;
}

/**
 * Valida el documento de un capítulo y deriva texto plano y recuento.
 *
 * Usa el esquema de documento de descripción, no la validación de ficha: los
 * límites de escritura (1 MB de texto, 4 MB de JSON) son más amplios que los de
 * una descripción. Un documento vacío se guarda como `NULL` para no conservar
 * párrafos sin texto visible.
 *
 * Nota: el esquema compartido conserva cotas internas de la ficha (cada nodo de
 * texto hasta 50 000 caracteres y 2 000 bloques). Son más estrictas que el
 * límite de 1 MB del capítulo y se aceptan aquí: un párrafo único de ese tamaño
 * no es un caso de uso real del editor, y relajar el esquema afectaría también
 * a las descripciones de fichas.
 */
function normalizeChapterContent(
  raw: EntityRichTextDocument | null,
): NormalizedChapterContent {
  if (raw === null) {
    return { document: null, text: '', wordCount: 0 };
  }

  const parsed = entityDescriptionDocumentSchema.safeParse(raw);

  if (!parsed.success) {
    throw new WritingInputError('WRITING_DOCUMENT_INVALID');
  }

  const document = parsed.data;
  const json = JSON.stringify(document);

  if (json.length > WRITING_CHAPTER_JSON_MAX_LENGTH) {
    throw new WritingInputError('WRITING_DOCUMENT_INVALID');
  }

  const text = extractEntityDescriptionText(document);

  if (text.length > WRITING_CHAPTER_TEXT_MAX_LENGTH) {
    throw new WritingInputError('WRITING_DOCUMENT_INVALID');
  }

  if (text.trim().length === 0) {
    return { document: null, text: '', wordCount: 0 };
  }

  return { document: json, text, wordCount: countWords(text) };
}

/**
 * Lee el documento guardado con tolerancia a datos heredados.
 *
 * Si el JSON no parsea o no cumple el esquema se devuelve `null`, pero el texto
 * plano y el recuento guardados siguen viajando en el detalle: nunca se lanza al
 * leer una fila antigua o corrupta.
 */
function readChapterDocument(
  raw: string | null,
): EntityRichTextDocument | null {
  if (raw === null) {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }

  const result = entityDescriptionDocumentSchema.safeParse(parsed);

  return result.success ? result.data : null;
}

/**
 * Lee los separadores guardados con tolerancia a datos heredados.
 *
 * Una fila antigua sin valor usa `[]` por la migración; un JSON corrupto o con
 * forma desconocida se lee como lista vacía en lugar de lanzar.
 */
function readChapterSeparators(raw: string): readonly WritingSceneSeparator[] {
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }

  return isWritingSceneSeparatorList(parsed) ? parsed : [];
}

function toBookSummary(record: BookSummaryRecord): WritingBookSummary {
  return {
    id: record.id,
    worldId: record.worldId,
    title: record.title,
    description: record.description,
    orderIndex: record.orderIndex,
    chapterCount: record.chapterCount,
    wordCount: record.wordCount,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/** Un libro recién creado aún no tiene capítulos ni palabras. */
function toBookDetail(record: BookRecord): WritingBookDetail {
  return { ...record, chapterCount: 0, wordCount: 0 };
}

function toChapterSummary(record: ChapterRecord): WritingChapterSummary {
  return {
    id: record.id,
    worldId: record.worldId,
    bookId: record.bookId,
    title: record.title,
    summary: record.summary ?? undefined,
    orderIndex: record.orderIndex,
    wordCount: record.wordCount,
    textPreview: truncateText(record.text, WRITING_CHAPTER_PREVIEW_MAX_LENGTH),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function toChapterDetail(record: ChapterRecord): WritingChapterDetail {
  return {
    ...toChapterSummary(record),
    document: readChapterDocument(record.document),
    text: record.text,
    status: record.status,
    separators: readChapterSeparators(record.separators),
    authorNote: record.authorNote,
  };
}

function toMarginNote(record: MarginNoteRecord): WritingMarginNote {
  return {
    id: record.id,
    text: record.text,
    resolved: record.resolved,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function toLexiconEntry(record: LexiconRecord): WritingLexiconEntry {
  return {
    id: record.id,
    term: record.term,
    category: record.category,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function toIdea(record: IdeaRecord): WritingIdea {
  return {
    id: record.id,
    worldId: record.worldId,
    text: record.text,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
