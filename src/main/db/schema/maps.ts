/**
 * Esquema Drizzle de los mapas vectoriales.
 *
 * Un mapa pertenece a un mundo y guarda tres JSON validados por la aplicación:
 * `document` (capas y features, formato `world-craft-map`), `style` (formato
 * `world-craft-map-style`) y `bounds` (viewport del visor). `revision` es la
 * base de la concurrencia optimista y `feature_count` un recuento
 * denormalizado para listados; el servicio lo recalcula al guardar.
 *
 * El borrado es lógico (`deleted_at`) y la miniatura es un asset del mismo
 * mundo. `map_entity_links` se difiere a #82.
 */
import { desc, sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

import { assets } from './assets';
import { worlds } from './worlds';

/** Mapas vectoriales por mundo. */
export const maps = sqliteTable(
  'maps',
  {
    id: text('id').primaryKey().notNull(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    document: text('document').notNull(),
    style: text('style').notNull(),
    bounds: text('bounds'),
    thumbnailAssetId: text('thumbnail_asset_id').references(() => assets.id, {
      onDelete: 'set null',
    }),
    revision: integer('revision').notNull().default(1),
    featureCount: integer('feature_count').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('maps_world_idx').on(table.worldId, table.deletedAt),
    index('maps_world_updated_idx').on(
      table.worldId,
      desc(table.updatedAt),
      desc(table.id),
    ),
    index('maps_deleted_idx').on(desc(table.deletedAt), desc(table.updatedAt)),
    index('maps_thumbnail_asset_idx').on(table.thumbnailAssetId),
    check('maps_name_check', sql`length(${table.name}) between 1 and 120`),
    check(
      'maps_document_check',
      sql`json_valid(${table.document}) AND json_type(${table.document}) = 'object'`,
    ),
    check(
      'maps_style_check',
      sql`json_valid(${table.style}) AND json_type(${table.style}) = 'object'`,
    ),
    check(
      'maps_bounds_check',
      sql`${table.bounds} is null OR (json_valid(${table.bounds}) AND json_type(${table.bounds}) = 'object')`,
    ),
    check('maps_revision_check', sql`${table.revision} >= 1`),
    check('maps_feature_count_check', sql`${table.featureCount} >= 0`),
    check(
      'maps_timestamp_check',
      sql`${table.createdAt} >= 0 AND ${table.updatedAt} >= 0`,
    ),
    check(
      'maps_deleted_check',
      sql`${table.deletedAt} is null OR ${table.deletedAt} >= 0`,
    ),
  ],
);
