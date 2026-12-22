/**
 * Esquema Drizzle de los mapas vectoriales y de su catálogo de assets.
 *
 * Un mapa pertenece a un mundo y guarda tres JSON validados por la aplicación:
 * `document` (capas y features, formato `world-craft-map`), `style` (formato
 * `world-craft-map-style`) y `bounds` (viewport del visor). `revision` es la
 * base de la concurrencia optimista y `feature_count` un recuento
 * denormalizado para listados; el servicio lo recalcula al guardar.
 *
 * El borrado es lógico (`deleted_at`) y la miniatura es un asset del mismo
 * mundo. `map_entity_links` se difiere a #82.
 *
 * `map_assets` es el catálogo de sellos, texturas y símbolos del editor: los
 * metadatos viven aquí y las imágenes en `assets`. El documento del mapa solo
 * guarda sus IDs y el par (`world_id`, `content_hash`) evita duplicados.
 */
import { desc, sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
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

/** Assets del editor de mapas: sellos, texturas y símbolos por mundo. */
export const mapAssets = sqliteTable(
  'map_assets',
  {
    id: text('id').primaryKey().notNull(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    category: text('category').notNull(),
    mime: text('mime').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    pivotX: real('pivot_x').notNull(),
    pivotY: real('pivot_y').notNull(),
    contentHash: text('content_hash').notNull(),
    sourceAssetId: text('source_asset_id').references(() => assets.id, {
      onDelete: 'set null',
    }),
    thumbnailAssetId: text('thumbnail_asset_id').references(() => assets.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('map_assets_world_hash_uq').on(
      table.worldId,
      table.contentHash,
    ),
    index('map_assets_world_category_idx').on(table.worldId, table.category),
    index('map_assets_source_asset_idx').on(table.sourceAssetId),
    index('map_assets_thumbnail_asset_idx').on(table.thumbnailAssetId),
    check(
      'map_assets_name_check',
      sql`length(${table.name}) between 1 and 120`,
    ),
    check(
      'map_assets_category_check',
      sql`${table.category} in ('stamp', 'texture', 'symbol')`,
    ),
    check(
      'map_assets_size_check',
      sql`${table.width} > 0 AND ${table.height} > 0`,
    ),
    check(
      'map_assets_pivot_check',
      sql`${table.pivotX} between 0 and 1 AND ${table.pivotY} between 0 and 1`,
    ),
    check(
      'map_assets_content_hash_check',
      sql`length(${table.contentHash}) = 64 AND ${table.contentHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check(
      'map_assets_timestamp_check',
      sql`${table.createdAt} >= 0 AND ${table.updatedAt} >= 0`,
    ),
  ],
);
