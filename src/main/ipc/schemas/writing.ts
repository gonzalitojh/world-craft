/**
 * Esquemas Zod de los canales de la sección de escritura.
 *
 * El mundo, el libro, el capítulo, la versión y la idea se validan como UUIDv7;
 * los títulos, descripciones, textos y etiquetas se recortan y se acotan con los
 * límites del contrato compartido. Las reglas de pertenencia, orden, límite y
 * contenido viven en el servicio.
 */
import { z } from 'zod';

import {
  WRITING_BOOK_DESCRIPTION_MAX_LENGTH,
  WRITING_BOOK_MOVE_DIRECTIONS,
  WRITING_BOOK_TITLE_MAX_LENGTH,
  WRITING_CHAPTER_MOVE_DIRECTIONS,
  WRITING_CHAPTER_SUMMARY_MAX_LENGTH,
  WRITING_CHAPTER_TITLE_MAX_LENGTH,
  WRITING_IDEA_STATUSES,
  WRITING_IDEA_TEXT_MAX_LENGTH,
  WRITING_VERSION_LABEL_MAX_LENGTH,
  WRITING_VERSION_LIST_LIMIT_MAX,
} from '../../../shared/contracts/writing';
import { entityDescriptionDocumentSchema } from '../../../shared/entities/description';
import { UUID_V7_PATTERN } from '../../db/ids';

const idSchema = z.string().regex(UUID_V7_PATTERN);

const chapterTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(WRITING_CHAPTER_TITLE_MAX_LENGTH);

const bookTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(WRITING_BOOK_TITLE_MAX_LENGTH);

const bookDescriptionSchema = z
  .string()
  .trim()
  .max(WRITING_BOOK_DESCRIPTION_MAX_LENGTH);

const chapterSummarySchema = z
  .string()
  .trim()
  .max(WRITING_CHAPTER_SUMMARY_MAX_LENGTH);

const ideaTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(WRITING_IDEA_TEXT_MAX_LENGTH);

/** Payload de `writingBooks:list`. */
export const bookListPayloadSchema = z.strictObject({
  worldId: idSchema,
});

/** Payload de `writingBooks:create`. */
export const bookCreatePayloadSchema = z.strictObject({
  worldId: idSchema,
  title: bookTitleSchema.optional(),
  description: bookDescriptionSchema.optional(),
});

/** Payload de `writingBooks:rename`. */
export const bookRenamePayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  title: bookTitleSchema,
  description: bookDescriptionSchema.optional(),
});

/** Payload de `writingBooks:reorder`. */
export const bookReorderPayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  direction: z.enum(WRITING_BOOK_MOVE_DIRECTIONS),
});

/** Payload de `writingBooks:remove`. */
export const bookRemovePayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
});

/** Payload de `writingChapters:list`. */
export const chapterListPayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
});

/** Payload de `writingChapters:get`. */
export const chapterGetPayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  chapterId: idSchema,
});

/** Payload de `writingChapters:create`. */
export const chapterCreatePayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  title: chapterTitleSchema.optional(),
});

/** Payload de `writingChapters:rename`. */
export const chapterRenamePayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  chapterId: idSchema,
  title: chapterTitleSchema,
});

/** Payload de `writingChapters:reorder`. */
export const chapterReorderPayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  chapterId: idSchema,
  direction: z.enum(WRITING_CHAPTER_MOVE_DIRECTIONS),
});

/** Payload de `writingChapters:remove`. */
export const chapterRemovePayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  chapterId: idSchema,
});

/** Payload de `writingChapters:save`. */
export const chapterSavePayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  chapterId: idSchema,
  document: entityDescriptionDocumentSchema.nullable(),
  summary: chapterSummarySchema.optional(),
});

/** Payload de `writingVersions:list`. */
export const versionListPayloadSchema = z.strictObject({
  worldId: idSchema,
  chapterId: idSchema,
  limit: z.number().int().min(1).max(WRITING_VERSION_LIST_LIMIT_MAX).optional(),
});

/** Payload de `writingVersions:create`. */
export const versionCreatePayloadSchema = z.strictObject({
  worldId: idSchema,
  chapterId: idSchema,
  label: z.string().trim().min(1).max(WRITING_VERSION_LABEL_MAX_LENGTH),
});

/** Payload de `writingVersions:restore`. */
export const versionRestorePayloadSchema = z.strictObject({
  worldId: idSchema,
  chapterId: idSchema,
  versionId: idSchema,
});

/** Payload de `writingIdeas:list`. */
export const ideaListPayloadSchema = z.strictObject({
  worldId: idSchema,
  status: z.enum(WRITING_IDEA_STATUSES).optional(),
});

/** Payload de `writingIdeas:create`. */
export const ideaCreatePayloadSchema = z.strictObject({
  worldId: idSchema,
  text: ideaTextSchema,
});

/** Payload de `writingIdeas:update`. */
export const ideaUpdatePayloadSchema = z.strictObject({
  worldId: idSchema,
  ideaId: idSchema,
  text: ideaTextSchema,
});

/** Payload de `writingIdeas:setStatus`. */
export const ideaSetStatusPayloadSchema = z.strictObject({
  worldId: idSchema,
  ideaId: idSchema,
  status: z.enum(WRITING_IDEA_STATUSES),
});

/** Payload de `writingIdeas:remove`. */
export const ideaRemovePayloadSchema = z.strictObject({
  worldId: idSchema,
  ideaId: idSchema,
});

export type BookListPayload = z.infer<typeof bookListPayloadSchema>;
export type BookCreatePayload = z.infer<typeof bookCreatePayloadSchema>;
export type BookRenamePayload = z.infer<typeof bookRenamePayloadSchema>;
export type BookReorderPayload = z.infer<typeof bookReorderPayloadSchema>;
export type BookRemovePayload = z.infer<typeof bookRemovePayloadSchema>;
export type ChapterListPayload = z.infer<typeof chapterListPayloadSchema>;
export type ChapterGetPayload = z.infer<typeof chapterGetPayloadSchema>;
export type ChapterCreatePayload = z.infer<typeof chapterCreatePayloadSchema>;
export type ChapterRenamePayload = z.infer<typeof chapterRenamePayloadSchema>;
export type ChapterReorderPayload = z.infer<typeof chapterReorderPayloadSchema>;
export type ChapterRemovePayload = z.infer<typeof chapterRemovePayloadSchema>;
export type ChapterSavePayload = z.infer<typeof chapterSavePayloadSchema>;
export type VersionListPayload = z.infer<typeof versionListPayloadSchema>;
export type VersionCreatePayload = z.infer<typeof versionCreatePayloadSchema>;
export type VersionRestorePayload = z.infer<typeof versionRestorePayloadSchema>;
export type IdeaListPayload = z.infer<typeof ideaListPayloadSchema>;
export type IdeaCreatePayload = z.infer<typeof ideaCreatePayloadSchema>;
export type IdeaUpdatePayload = z.infer<typeof ideaUpdatePayloadSchema>;
export type IdeaSetStatusPayload = z.infer<typeof ideaSetStatusPayloadSchema>;
export type IdeaRemovePayload = z.infer<typeof ideaRemovePayloadSchema>;
