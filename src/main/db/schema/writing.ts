/**
 * Esquema Drizzle de la sección de escritura: libros, capítulos, versiones e
 * ideas.
 *
 * Un libro pertenece a un mundo y agrupa sus capítulos con una posición de
 * orden contigua que empieza en cero. Un capítulo pertenece a un libro y al
 * mismo mundo que él: la clave foránea compuesta lo garantiza. Guarda su
 * documento enriquecido opcional (JSON de ProseMirror) junto al texto plano
 * derivado, el recuento de palabras, un resumen breve opcional, la nota única
 * del capítulo y su posición de orden contigua dentro del libro. El borrado es
 * físico en esta fase: al eliminar un libro sus capítulos caen por cascada y
 * con ellos sus versiones.
 *
 * `writing_chapter_versions` conserva el estado **saliente** del capítulo antes
 * de reemplazarlo: el origen distingue las versiones automáticas, las manuales
 * etiquetadas y las creadas antes de restaurar. `text_preview` evita releer el
 * texto completo en el historial.
 *
 * `writing_ideas` son notas sueltas del mundo: `open` mientras están
 * pendientes, `resolved` cuando se cumplen y `archived` cuando se retiran sin
 * borrarlas. Los límites replican el contrato compartido de escritura.
 *
 * Un capítulo guarda además su estado (`draft`, `in-review` o `done`) y sus
 * separadores de escena como JSON acotado. `writing_margin_notes` cuelga del
 * capítulo y `writing_lexicon` del mundo: ambos caen por cascada con su padre y
 * el término del léxico es único dentro de su mundo.
 */
import { desc, sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import { worlds } from './worlds';

/** Libros de escritura por mundo, ordenados de forma contigua. */
export const writingBooks = sqliteTable(
  'writing_books',
  {
    id: text('id').primaryKey().notNull(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** Descripción corta del libro; puede estar vacía. */
    description: text('description').notNull().default(''),
    /** Posición contigua dentro del mundo; empieza en cero. */
    orderIndex: integer('order_index').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('writing_books_world_order_uq').on(
      table.worldId,
      table.orderIndex,
    ),
    // Clave padre de la FK compuesta de capítulos: un capítulo solo puede
    // apuntar a un libro de su mismo mundo.
    uniqueIndex('writing_books_id_world_uq').on(table.id, table.worldId),
    check(
      'writing_books_title_check',
      sql`length(${table.title}) between 1 and 160`,
    ),
    check(
      'writing_books_description_check',
      sql`length(${table.description}) <= 280`,
    ),
    check('writing_books_order_check', sql`${table.orderIndex} >= 0`),
    check(
      'writing_books_timestamp_check',
      sql`${table.createdAt} >= 0 AND ${table.updatedAt} >= 0`,
    ),
  ],
);

/** Capítulos de escritura por libro, ordenados de forma contigua. */
export const writingChapters = sqliteTable(
  'writing_chapters',
  {
    id: text('id').primaryKey().notNull(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    bookId: text('book_id').notNull(),
    title: text('title').notNull(),
    /** Resumen breve opcional; `NULL` = sin resumen. */
    summary: text('summary'),
    /** Nota única del capítulo; `NULL` = sin nota. */
    authorNote: text('author_note'),
    /** Posición contigua dentro del libro; empieza en cero. */
    orderIndex: integer('order_index').notNull(),
    /** Documento enriquecido validado; `NULL` = capítulo vacío. */
    document: text('document'),
    /** Texto plano derivado de `document`. */
    text: text('text').notNull().default(''),
    /** Recuento de palabras del texto plano. */
    wordCount: integer('word_count').notNull().default(0),
    /** `draft`, `in-review` o `done`; nunca texto localizado. */
    status: text('status').notNull().default('draft'),
    /** Separadores de escena (JSON) acotados; `[]` = sin separadores. */
    separators: text('separators').notNull().default('[]'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    // El capítulo y su libro comparten mundo; eliminar el libro arrastra el
    // capítulo y sus versiones.
    foreignKey({
      columns: [table.bookId, table.worldId],
      foreignColumns: [writingBooks.id, writingBooks.worldId],
      name: 'writing_chapters_book_world_fk',
    }).onDelete('cascade'),
    uniqueIndex('writing_chapters_book_order_uq').on(
      table.bookId,
      table.orderIndex,
    ),
    index('writing_chapters_world_idx').on(table.worldId),
    check(
      'writing_chapters_title_check',
      sql`length(${table.title}) between 1 and 160`,
    ),
    check(
      'writing_chapters_summary_check',
      sql`${table.summary} is null or length(${table.summary}) <= 280`,
    ),
    // Límite de `WRITING_CHAPTER_NOTE_MAX_LENGTH` del contrato compartido.
    check(
      'writing_chapters_author_note_check',
      sql`${table.authorNote} is null or length(${table.authorNote}) <= 2000`,
    ),
    check('writing_chapters_order_check', sql`${table.orderIndex} >= 0`),
    check(
      'writing_chapters_document_check',
      sql`${table.document} is null or (json_valid(${table.document}) AND json_type(${table.document}) = 'object' AND length(${table.document}) <= 4000000)`,
    ),
    check('writing_chapters_text_check', sql`length(${table.text}) <= 1000000`),
    check('writing_chapters_word_count_check', sql`${table.wordCount} >= 0`),
    check(
      'writing_chapters_status_check',
      sql`${table.status} in ('draft', 'in-review', 'done')`,
    ),
    // La base comprueba tipo, número de elementos y tamaño serializado; la
    // forma de cada separador la valida el contrato compartido.
    check(
      'writing_chapters_separators_check',
      sql`json_valid(${table.separators}) AND json_type(${table.separators}) = 'array' AND json_array_length(${table.separators}) <= 100 AND length(${table.separators}) <= 20000`,
    ),
    check(
      'writing_chapters_timestamp_check',
      sql`${table.createdAt} >= 0 AND ${table.updatedAt} >= 0`,
    ),
  ],
);

/** Historial de versiones de un capítulo. */
export const writingChapterVersions = sqliteTable(
  'writing_chapter_versions',
  {
    id: text('id').primaryKey().notNull(),
    chapterId: text('chapter_id')
      .notNull()
      .references(() => writingChapters.id, { onDelete: 'cascade' }),
    /** Documento enriquecido saliente; `NULL` = capítulo vacío. */
    document: text('document'),
    /** Texto plano saliente derivado del documento. */
    text: text('text').notNull().default(''),
    /** Texto plano recortado para el historial. */
    textPreview: text('text_preview').notNull().default(''),
    /** `auto`, `manual` o `restore`; nunca texto localizado. */
    origin: text('origin').notNull().default('auto'),
    /** Etiqueta manual; solo las versiones manuales la llevan. */
    label: text('label'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('writing_chapter_versions_chapter_created_idx').on(
      table.chapterId,
      desc(table.createdAt),
      desc(table.id),
    ),
    check(
      'writing_chapter_versions_origin_check',
      sql`${table.origin} in ('auto', 'manual', 'restore')`,
    ),
    check(
      'writing_chapter_versions_label_check',
      sql`${table.label} is null or length(${table.label}) between 1 and 120`,
    ),
    check(
      'writing_chapter_versions_document_check',
      sql`${table.document} is null or (json_valid(${table.document}) AND json_type(${table.document}) = 'object' AND length(${table.document}) <= 4000000)`,
    ),
    check(
      'writing_chapter_versions_text_check',
      sql`length(${table.text}) <= 1000000`,
    ),
    check(
      'writing_chapter_versions_preview_check',
      sql`length(${table.textPreview}) <= 2000`,
    ),
    check(
      'writing_chapter_versions_created_check',
      sql`${table.createdAt} >= 0`,
    ),
  ],
);

/** Ideas sueltas capturadas durante la escritura. */
export const writingIdeas = sqliteTable(
  'writing_ideas',
  {
    id: text('id').primaryKey().notNull(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    /** `open`, `resolved` o `archived`; nunca texto localizado. */
    status: text('status').notNull().default('open'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('writing_ideas_world_status_updated_idx').on(
      table.worldId,
      table.status,
      desc(table.updatedAt),
    ),
    check(
      'writing_ideas_status_check',
      sql`${table.status} in ('open', 'resolved', 'archived')`,
    ),
    check(
      'writing_ideas_text_check',
      sql`length(${table.text}) between 1 and 2000`,
    ),
    check(
      'writing_ideas_timestamp_check',
      sql`${table.createdAt} >= 0 AND ${table.updatedAt} >= 0`,
    ),
  ],
);

/** Notas al margen de un capítulo; caen con él por cascada. */
export const writingMarginNotes = sqliteTable(
  'writing_margin_notes',
  {
    id: text('id').primaryKey().notNull(),
    chapterId: text('chapter_id')
      .notNull()
      .references(() => writingChapters.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    /** `0` = pendiente, `1` = resuelta. */
    resolved: integer('resolved').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('writing_margin_notes_chapter_resolved_created_idx').on(
      table.chapterId,
      table.resolved,
      desc(table.createdAt),
    ),
    check(
      'writing_margin_notes_text_check',
      sql`length(${table.text}) between 1 and 2000`,
    ),
    check(
      'writing_margin_notes_resolved_check',
      sql`${table.resolved} in (0, 1)`,
    ),
    check(
      'writing_margin_notes_timestamp_check',
      sql`${table.createdAt} >= 0 AND ${table.updatedAt} >= 0`,
    ),
  ],
);

/** Léxico de un mundo: nombres propios, lugares y términos únicos. */
export const writingLexicon = sqliteTable(
  'writing_lexicon',
  {
    id: text('id').primaryKey().notNull(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    term: text('term').notNull(),
    /** `proper-noun`, `place`, `term` u `other`; nunca texto localizado. */
    category: text('category').notNull().default('other'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('writing_lexicon_world_term_uq').on(table.worldId, table.term),
    index('writing_lexicon_world_category_idx').on(
      table.worldId,
      table.category,
    ),
    check(
      'writing_lexicon_term_check',
      sql`length(${table.term}) between 1 and 120`,
    ),
    check(
      'writing_lexicon_category_check',
      sql`${table.category} in ('proper-noun', 'place', 'term', 'other')`,
    ),
    check(
      'writing_lexicon_timestamp_check',
      sql`${table.createdAt} >= 0 AND ${table.updatedAt} >= 0`,
    ),
  ],
);
