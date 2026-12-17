/**
 * Esquema Drizzle de la sección de escritura: capítulos, versiones e ideas.
 *
 * Un capítulo pertenece a un mundo y guarda su documento enriquecido opcional
 * (JSON de ProseMirror) junto al texto plano derivado, el recuento de palabras
 * y una posición de orden contigua que empieza en cero. El borrado es físico en
 * esta fase: al eliminar un capítulo sus versiones caen por cascada.
 *
 * `writing_chapter_versions` conserva el estado **saliente** del capítulo antes
 * de reemplazarlo: el origen distingue las versiones automáticas, las manuales
 * etiquetadas y las creadas antes de restaurar. `text_preview` evita releer el
 * texto completo en el historial.
 *
 * `writing_ideas` son notas sueltas del mundo: `open` mientras están
 * pendientes, `resolved` cuando se cumplen y `archived` cuando se retiran sin
 * borrarlas. Los límites replican el contrato compartido de escritura.
 */
import { desc, sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import { worlds } from './worlds';

/** Capítulos de escritura por mundo, ordenados de forma contigua. */
export const writingChapters = sqliteTable(
  'writing_chapters',
  {
    id: text('id').primaryKey().notNull(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** Posición contigua dentro del mundo; empieza en cero. */
    orderIndex: integer('order_index').notNull(),
    /** Documento enriquecido validado; `NULL` = capítulo vacío. */
    document: text('document'),
    /** Texto plano derivado de `document`. */
    text: text('text').notNull().default(''),
    /** Recuento de palabras del texto plano. */
    wordCount: integer('word_count').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('writing_chapters_world_order_uq').on(
      table.worldId,
      table.orderIndex,
    ),
    check(
      'writing_chapters_title_check',
      sql`length(${table.title}) between 1 and 160`,
    ),
    check('writing_chapters_order_check', sql`${table.orderIndex} >= 0`),
    check(
      'writing_chapters_document_check',
      sql`${table.document} is null or (json_valid(${table.document}) AND json_type(${table.document}) = 'object' AND length(${table.document}) <= 4000000)`,
    ),
    check('writing_chapters_text_check', sql`length(${table.text}) <= 1000000`),
    check('writing_chapters_word_count_check', sql`${table.wordCount} >= 0`),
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
