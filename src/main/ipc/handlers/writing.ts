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
 */
import { IPC_CHANNELS } from '../../../shared/contracts/channels';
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
  ideaCreatePayloadSchema,
  ideaListPayloadSchema,
  ideaRemovePayloadSchema,
  ideaSetStatusPayloadSchema,
  ideaUpdatePayloadSchema,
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
  type IdeaCreatePayload,
  type IdeaListPayload,
  type IdeaRemovePayload,
  type IdeaSetStatusPayload,
  type IdeaUpdatePayload,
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
  | typeof IPC_CHANNELS.writingVersionsList
  | typeof IPC_CHANNELS.writingVersionsCreate
  | typeof IPC_CHANNELS.writingVersionsRestore
  | typeof IPC_CHANNELS.writingIdeasList
  | typeof IPC_CHANNELS.writingIdeasCreate
  | typeof IPC_CHANNELS.writingIdeasUpdate
  | typeof IPC_CHANNELS.writingIdeasSetStatus
  | typeof IPC_CHANNELS.writingIdeasRemove
>;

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

/** Construye los handlers de los canales de la sección de escritura. */
export function createWritingIpcHandlers(
  service: WritingService,
): WritingIpcHandlers {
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
      handle: (payload) =>
        runWritingOperation(() => service.getChapter(payload)),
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
  };
}
