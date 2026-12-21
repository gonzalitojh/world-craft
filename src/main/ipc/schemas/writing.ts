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
  WRITING_CHAPTER_NOTE_MAX_LENGTH,
  WRITING_CHAPTER_STATUSES,
  WRITING_CHAPTER_SUMMARY_MAX_LENGTH,
  WRITING_CHAPTER_TITLE_MAX_LENGTH,
  WRITING_EXPORT_FILE_NAME_MAX_LENGTH,
  WRITING_EXPORT_FORMATS,
  WRITING_EXPORT_MAX_BYTES,
  WRITING_IDEA_STATUSES,
  WRITING_IDEA_TEXT_MAX_LENGTH,
  WRITING_LEXICON_CATEGORIES,
  WRITING_LEXICON_TERM_MAX_LENGTH,
  WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH,
  WRITING_SEPARATORS_MAX_PER_CHAPTER,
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

/**
 * Separador de escena anclado a un bloque del documento.
 *
 * El `id` lo genera el proceso principal y el contrato solo exige que no esté
 * vacío; `blockIndex` es un entero no negativo.
 */
const sceneSeparatorSchema = z.strictObject({
  id: z.string().trim().min(1),
  blockIndex: z.number().int().min(0),
});

const separatorsSchema = z
  .array(sceneSeparatorSchema)
  .max(WRITING_SEPARATORS_MAX_PER_CHAPTER);

const marginNoteTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH);

const lexiconTermSchema = z
  .string()
  .trim()
  .min(1)
  .max(WRITING_LEXICON_TERM_MAX_LENGTH);

/**
 * Payload de `writing:export`.
 *
 * El nombre va sin extensión ni rutas; el main lo sanea. El contenido debe ser
 * texto no vacío dentro del tope del contrato: el servicio lo valida como UTF-8
 * antes de abrir el diálogo nativo.
 */
export const exportPayloadSchema = z.strictObject({
  format: z.enum(WRITING_EXPORT_FORMATS),
  suggestedName: z
    .string()
    .trim()
    .min(1)
    .max(WRITING_EXPORT_FILE_NAME_MAX_LENGTH)
    .refine((name) => !/[\p{Cc}]/u.test(name))
    .refine((name) => !name.includes('/') && !name.includes('\\')),
  content: z
    .instanceof(Uint8Array)
    .refine(
      (content) =>
        content.byteLength > 0 &&
        content.byteLength <= WRITING_EXPORT_MAX_BYTES,
      { message: 'El contenido exportado no tiene un tamaño admitido.' },
    ),
});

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

/** Payload de `writingChapters:setStatus`. */
export const chapterSetStatusPayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  chapterId: idSchema,
  status: z.enum(WRITING_CHAPTER_STATUSES),
});

/** Payload de `writingChapters:setSeparators`. */
export const chapterSetSeparatorsPayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  chapterId: idSchema,
  separators: separatorsSchema,
});

/**
 * Payload de `writingChapters:setNote`.
 *
 * La nota admite `null` para borrarla; el servicio normaliza los saltos de
 * línea, recorta extremos y vuelve a comprobar el límite del contrato.
 */
export const chapterSetNotePayloadSchema = z.strictObject({
  worldId: idSchema,
  bookId: idSchema,
  chapterId: idSchema,
  note: z.string().max(WRITING_CHAPTER_NOTE_MAX_LENGTH).nullable(),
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

/** Payload de `writingMarginNotes:list`. */
export const marginNoteListPayloadSchema = z.strictObject({
  worldId: idSchema,
  chapterId: idSchema,
});

/** Payload de `writingMarginNotes:create`. */
export const marginNoteCreatePayloadSchema = z.strictObject({
  worldId: idSchema,
  chapterId: idSchema,
  text: marginNoteTextSchema,
});

/** Payload de `writingMarginNotes:update`. */
export const marginNoteUpdatePayloadSchema = z.strictObject({
  worldId: idSchema,
  chapterId: idSchema,
  noteId: idSchema,
  text: marginNoteTextSchema.optional(),
  resolved: z.boolean().optional(),
});

/** Payload de `writingMarginNotes:remove`. */
export const marginNoteRemovePayloadSchema = z.strictObject({
  worldId: idSchema,
  chapterId: idSchema,
  noteId: idSchema,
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

/** Payload de `writingLexicon:list`. */
export const lexiconListPayloadSchema = z.strictObject({
  worldId: idSchema,
  category: z.enum(WRITING_LEXICON_CATEGORIES).optional(),
});

/** Payload de `writingLexicon:create`. */
export const lexiconCreatePayloadSchema = z.strictObject({
  worldId: idSchema,
  term: lexiconTermSchema,
  category: z.enum(WRITING_LEXICON_CATEGORIES).optional(),
});

/** Payload de `writingLexicon:update`. */
export const lexiconUpdatePayloadSchema = z.strictObject({
  worldId: idSchema,
  entryId: idSchema,
  term: lexiconTermSchema.optional(),
  category: z.enum(WRITING_LEXICON_CATEGORIES).optional(),
});

/** Payload de `writingLexicon:remove`. */
export const lexiconRemovePayloadSchema = z.strictObject({
  worldId: idSchema,
  entryId: idSchema,
});

export type ExportPayload = z.infer<typeof exportPayloadSchema>;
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
export type ChapterSetStatusPayload = z.infer<
  typeof chapterSetStatusPayloadSchema
>;
export type ChapterSetSeparatorsPayload = z.infer<
  typeof chapterSetSeparatorsPayloadSchema
>;
export type ChapterSetNotePayload = z.infer<typeof chapterSetNotePayloadSchema>;
export type VersionListPayload = z.infer<typeof versionListPayloadSchema>;
export type VersionCreatePayload = z.infer<typeof versionCreatePayloadSchema>;
export type VersionRestorePayload = z.infer<typeof versionRestorePayloadSchema>;
export type MarginNoteListPayload = z.infer<typeof marginNoteListPayloadSchema>;
export type MarginNoteCreatePayload = z.infer<
  typeof marginNoteCreatePayloadSchema
>;
export type MarginNoteUpdatePayload = z.infer<
  typeof marginNoteUpdatePayloadSchema
>;
export type MarginNoteRemovePayload = z.infer<
  typeof marginNoteRemovePayloadSchema
>;
export type IdeaListPayload = z.infer<typeof ideaListPayloadSchema>;
export type IdeaCreatePayload = z.infer<typeof ideaCreatePayloadSchema>;
export type IdeaUpdatePayload = z.infer<typeof ideaUpdatePayloadSchema>;
export type IdeaSetStatusPayload = z.infer<typeof ideaSetStatusPayloadSchema>;
export type IdeaRemovePayload = z.infer<typeof ideaRemovePayloadSchema>;
export type LexiconListPayload = z.infer<typeof lexiconListPayloadSchema>;
export type LexiconCreatePayload = z.infer<typeof lexiconCreatePayloadSchema>;
export type LexiconUpdatePayload = z.infer<typeof lexiconUpdatePayloadSchema>;
export type LexiconRemovePayload = z.infer<typeof lexiconRemovePayloadSchema>;
