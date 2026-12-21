/**
 * Handlers IPC de la sección de escritura: libros, capítulos, versiones e ideas.
 *
 * El router valida la forma con Zod; aquí se traduce `WritingInputError` a
 * `INVALID_INPUT` y se delega en el servicio. Un `bookId` que no pertenece al
 * mundo llega al servicio y este lo rechaza con `WRITING_BOOK_NOT_FOUND`, que se
 * traduce igual que el resto de entradas inválidas. Los resultados de dominio
 * (libro o capítulo inexistente, límite manual alcanzado, versión sin cambios)
 * viajan como resultado tipado. Ningún mensaje, ruta ni valor de la base sale al
 * renderer (ADR 0004).
 *
 * Si se recibe el léxico del mundo, tras leer un capítulo o cambiar el léxico se
 * vuelven a aplicar sus términos al corrector ortográfico; un fallo del
 * corrector nunca invalida la operación de escritura.
 */
import { IPC_CHANNELS } from '../../../shared/contracts/channels';
import {
  createUnavailableWritingExportService,
  isWritingExportInputError,
  type WritingExportService,
} from '../../writing/export';
import type { WorldLexicon } from '../../writing/lexicon';
import { WritingInputError, type WritingService } from '../../writing/service';
import { IpcInputError } from '../errors';
import { defineIpcHandler, type IpcHandlers } from '../registry';
import {
  bookCreatePayloadSchema,
  bookListPayloadSchema,
  bookRemovePayloadSchema,
  bookRenamePayloadSchema,
  bookReorderPayloadSchema,
  chapterCreatePayloadSchema,
  chapterGetPayloadSchema,
  chapterListPayloadSchema,
  chapterRemovePayloadSchema,
  chapterRenamePayloadSchema,
  chapterReorderPayloadSchema,
  chapterSavePayloadSchema,
  chapterSetNotePayloadSchema,
  chapterSetSeparatorsPayloadSchema,
  chapterSetStatusPayloadSchema,
  exportPayloadSchema,
  ideaCreatePayloadSchema,
  ideaListPayloadSchema,
  ideaRemovePayloadSchema,
  ideaSetStatusPayloadSchema,
  ideaUpdatePayloadSchema,
  lexiconCreatePayloadSchema,
  lexiconListPayloadSchema,
  lexiconRemovePayloadSchema,
  lexiconUpdatePayloadSchema,
  marginNoteCreatePayloadSchema,
  marginNoteListPayloadSchema,
  marginNoteRemovePayloadSchema,
  marginNoteUpdatePayloadSchema,
  versionCreatePayloadSchema,
  versionListPayloadSchema,
  versionRestorePayloadSchema,
  type BookCreatePayload,
  type BookListPayload,
  type BookRemovePayload,
  type BookRenamePayload,
  type BookReorderPayload,
  type ChapterCreatePayload,
  type ChapterGetPayload,
  type ChapterListPayload,
  type ChapterRemovePayload,
  type ChapterRenamePayload,
  type ChapterReorderPayload,
  type ChapterSavePayload,
  type ChapterSetNotePayload,
  type ChapterSetSeparatorsPayload,
  type ChapterSetStatusPayload,
  type ExportPayload,
  type IdeaCreatePayload,
  type IdeaListPayload,
  type IdeaRemovePayload,
  type IdeaSetStatusPayload,
  type IdeaUpdatePayload,
  type LexiconCreatePayload,
  type LexiconListPayload,
  type LexiconRemovePayload,
  type LexiconUpdatePayload,
  type MarginNoteCreatePayload,
  type MarginNoteListPayload,
  type MarginNoteRemovePayload,
  type MarginNoteUpdatePayload,
  type VersionCreatePayload,
  type VersionListPayload,
  type VersionRestorePayload,
} from '../schemas/writing';

/** Canales que atiende este módulo. */
export type WritingIpcHandlers = Pick<
  IpcHandlers,
  | typeof IPC_CHANNELS.writingBooksList
  | typeof IPC_CHANNELS.writingBooksCreate
  | typeof IPC_CHANNELS.writingBooksRename
  | typeof IPC_CHANNELS.writingBooksReorder
  | typeof IPC_CHANNELS.writingBooksRemove
  | typeof IPC_CHANNELS.writingChaptersList
  | typeof IPC_CHANNELS.writingChaptersGet
  | typeof IPC_CHANNELS.writingChaptersCreate
  | typeof IPC_CHANNELS.writingChaptersRename
  | typeof IPC_CHANNELS.writingChaptersReorder
  | typeof IPC_CHANNELS.writingChaptersRemove
  | typeof IPC_CHANNELS.writingChaptersSave
  | typeof IPC_CHANNELS.writingChaptersSetStatus
  | typeof IPC_CHANNELS.writingChaptersSetSeparators
  | typeof IPC_CHANNELS.writingChaptersSetNote
  | typeof IPC_CHANNELS.writingVersionsList
  | typeof IPC_CHANNELS.writingVersionsCreate
  | typeof IPC_CHANNELS.writingVersionsRestore
  | typeof IPC_CHANNELS.writingIdeasList
  | typeof IPC_CHANNELS.writingIdeasCreate
  | typeof IPC_CHANNELS.writingIdeasUpdate
  | typeof IPC_CHANNELS.writingIdeasSetStatus
  | typeof IPC_CHANNELS.writingIdeasRemove
  | typeof IPC_CHANNELS.writingMarginNotesList
  | typeof IPC_CHANNELS.writingMarginNotesCreate
  | typeof IPC_CHANNELS.writingMarginNotesUpdate
  | typeof IPC_CHANNELS.writingMarginNotesRemove
  | typeof IPC_CHANNELS.writingLexiconList
  | typeof IPC_CHANNELS.writingLexiconCreate
  | typeof IPC_CHANNELS.writingLexiconUpdate
  | typeof IPC_CHANNELS.writingLexiconRemove
  | typeof IPC_CHANNELS.writingExport
>;

/** Dependencias de archivos; si faltan, se usa un servicio inerte. */
export interface WritingFileIpcDependencies {
  readonly exportService: WritingExportService;
}

function runWritingOperation<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof WritingInputError) {
      throw new IpcInputError();
    }

    throw error;
  }
}

async function runWritingExport<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isWritingExportInputError(error)) {
      throw new IpcInputError();
    }

    throw error;
  }
}

/** Construye los handlers de los canales de la sección de escritura. */
export function createWritingIpcHandlers(
  service: WritingService,
  lexicon?: WorldLexicon,
  files: Partial<WritingFileIpcDependencies> = {},
): WritingIpcHandlers {
  const exportService =
    files.exportService ?? createUnavailableWritingExportService();
  /**
   * Sincroniza el léxico del mundo con el corrector tras una operación de
   * escritura. Un fallo aquí no invalida la operación: se registra y se sigue.
   */
  function syncWorldLexicon(worldId: string): void {
    if (lexicon === undefined) {
      return;
    }

    try {
      const entries = service.listLexicon({ worldId });

      lexicon.apply(
        worldId,
        entries.map((entry) => entry.term),
      );
    } catch {
      console.error('No se pudo leer el léxico del mundo.');
    }
  }

  return {
    [IPC_CHANNELS.writingBooksList]: defineIpcHandler<BookListPayload>({
      schema: bookListPayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.listBooks(payload)),
    }),

    [IPC_CHANNELS.writingBooksCreate]: defineIpcHandler<BookCreatePayload>({
      schema: bookCreatePayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.createBook(payload)),
    }),

    [IPC_CHANNELS.writingBooksRename]: defineIpcHandler<BookRenamePayload>({
      schema: bookRenamePayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.renameBook(payload)),
    }),

    [IPC_CHANNELS.writingBooksReorder]: defineIpcHandler<BookReorderPayload>({
      schema: bookReorderPayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.reorderBook(payload)),
    }),

    [IPC_CHANNELS.writingBooksRemove]: defineIpcHandler<BookRemovePayload>({
      schema: bookRemovePayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.removeBook(payload)),
    }),

    [IPC_CHANNELS.writingChaptersList]: defineIpcHandler<ChapterListPayload>({
      schema: chapterListPayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.listChapters(payload)),
    }),

    [IPC_CHANNELS.writingChaptersGet]: defineIpcHandler<ChapterGetPayload>({
      schema: chapterGetPayloadSchema,
      handle: (payload) => {
        const chapter = runWritingOperation(() => service.getChapter(payload));

        // Un fallo del corrector no invalida la lectura del capítulo.
        if (chapter !== null) {
          syncWorldLexicon(payload.worldId);
        }

        return chapter;
      },
    }),

    [IPC_CHANNELS.writingChaptersCreate]:
      defineIpcHandler<ChapterCreatePayload>({
        schema: chapterCreatePayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.createChapter(payload)),
      }),

    [IPC_CHANNELS.writingChaptersRename]:
      defineIpcHandler<ChapterRenamePayload>({
        schema: chapterRenamePayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.renameChapter(payload)),
      }),

    [IPC_CHANNELS.writingChaptersReorder]:
      defineIpcHandler<ChapterReorderPayload>({
        schema: chapterReorderPayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.reorderChapter(payload)),
      }),

    [IPC_CHANNELS.writingChaptersRemove]:
      defineIpcHandler<ChapterRemovePayload>({
        schema: chapterRemovePayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.removeChapter(payload)),
      }),

    [IPC_CHANNELS.writingChaptersSave]: defineIpcHandler<ChapterSavePayload>({
      schema: chapterSavePayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.saveChapter(payload)),
    }),

    [IPC_CHANNELS.writingChaptersSetStatus]:
      defineIpcHandler<ChapterSetStatusPayload>({
        schema: chapterSetStatusPayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.setChapterStatus(payload)),
      }),

    [IPC_CHANNELS.writingChaptersSetSeparators]:
      defineIpcHandler<ChapterSetSeparatorsPayload>({
        schema: chapterSetSeparatorsPayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.setChapterSeparators(payload)),
      }),

    [IPC_CHANNELS.writingChaptersSetNote]:
      defineIpcHandler<ChapterSetNotePayload>({
        schema: chapterSetNotePayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.setChapterNote(payload)),
      }),

    [IPC_CHANNELS.writingVersionsList]: defineIpcHandler<VersionListPayload>({
      schema: versionListPayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.listVersions(payload)),
    }),

    [IPC_CHANNELS.writingVersionsCreate]:
      defineIpcHandler<VersionCreatePayload>({
        schema: versionCreatePayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.createVersion(payload)),
      }),

    [IPC_CHANNELS.writingVersionsRestore]:
      defineIpcHandler<VersionRestorePayload>({
        schema: versionRestorePayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.restoreVersion(payload)),
      }),

    [IPC_CHANNELS.writingIdeasList]: defineIpcHandler<IdeaListPayload>({
      schema: ideaListPayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.listIdeas(payload)),
    }),

    [IPC_CHANNELS.writingIdeasCreate]: defineIpcHandler<IdeaCreatePayload>({
      schema: ideaCreatePayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.createIdea(payload)),
    }),

    [IPC_CHANNELS.writingIdeasUpdate]: defineIpcHandler<IdeaUpdatePayload>({
      schema: ideaUpdatePayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.updateIdea(payload)),
    }),

    [IPC_CHANNELS.writingIdeasSetStatus]:
      defineIpcHandler<IdeaSetStatusPayload>({
        schema: ideaSetStatusPayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.setIdeaStatus(payload)),
      }),

    [IPC_CHANNELS.writingIdeasRemove]: defineIpcHandler<IdeaRemovePayload>({
      schema: ideaRemovePayloadSchema,
      handle: (payload) =>
        runWritingOperation(() => service.removeIdea(payload)),
    }),

    [IPC_CHANNELS.writingMarginNotesList]:
      defineIpcHandler<MarginNoteListPayload>({
        schema: marginNoteListPayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.listMarginNotes(payload)),
      }),

    [IPC_CHANNELS.writingMarginNotesCreate]:
      defineIpcHandler<MarginNoteCreatePayload>({
        schema: marginNoteCreatePayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.createMarginNote(payload)),
      }),

    [IPC_CHANNELS.writingMarginNotesUpdate]:
      defineIpcHandler<MarginNoteUpdatePayload>({
        schema: marginNoteUpdatePayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.updateMarginNote(payload)),
      }),

    [IPC_CHANNELS.writingMarginNotesRemove]:
      defineIpcHandler<MarginNoteRemovePayload>({
        schema: marginNoteRemovePayloadSchema,
        handle: (payload) =>
          runWritingOperation(() => service.removeMarginNote(payload)),
      }),

    [IPC_CHANNELS.writingLexiconList]: defineIpcHandler<LexiconListPayload>({
      schema: lexiconListPayloadSchema,
      handle: (payload) => {
        const entries = runWritingOperation(() => service.listLexicon(payload));

        syncWorldLexicon(payload.worldId);

        return entries;
      },
    }),

    [IPC_CHANNELS.writingLexiconCreate]: defineIpcHandler<LexiconCreatePayload>(
      {
        schema: lexiconCreatePayloadSchema,
        handle: (payload) => {
          const entry = runWritingOperation(() =>
            service.createLexiconEntry(payload),
          );

          syncWorldLexicon(payload.worldId);

          return entry;
        },
      },
    ),

    [IPC_CHANNELS.writingLexiconUpdate]: defineIpcHandler<LexiconUpdatePayload>(
      {
        schema: lexiconUpdatePayloadSchema,
        handle: (payload) => {
          const entry = runWritingOperation(() =>
            service.updateLexiconEntry(payload),
          );

          syncWorldLexicon(payload.worldId);

          return entry;
        },
      },
    ),

    [IPC_CHANNELS.writingLexiconRemove]: defineIpcHandler<LexiconRemovePayload>(
      {
        schema: lexiconRemovePayloadSchema,
        handle: (payload) => {
          const result = runWritingOperation(() =>
            service.removeLexiconEntry(payload),
          );

          syncWorldLexicon(payload.worldId);

          return result;
        },
      },
    ),

    [IPC_CHANNELS.writingExport]: defineIpcHandler<ExportPayload>({
      schema: exportPayloadSchema,
      handle: (payload) =>
        runWritingExport(() => exportService.export(payload)),
    }),
  };
}
