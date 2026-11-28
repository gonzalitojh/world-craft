/**
 * Repositorio Drizzle de mapas.
 *
 * Es la única capa que habla con SQL del dominio. Todas las consultas de un
 * mundo filtran por `world_id`; el listado no carga el documento completo, solo
 * `json_array_length` para el recuento de capas y `feature_count` para el de
 * features. El servicio decide validación, revisión y transacciones.
 */
import { and, desc, eq, isNull, lt, ne, or, sql } from 'drizzle-orm';

import type { WorldCraftDatabase } from '../db/client';
import { maps } from '../db/schema/maps';
import { worlds } from '../db/schema/worlds';

/** Fila completa de `maps`. */
export interface MapRecord {
  readonly id: string;
  readonly worldId: string;
  readonly name: string;
  readonly description: string | null;
  readonly document: string;
  readonly style: string;
  readonly bounds: string | null;
  readonly thumbnailAssetId: string | null;
  readonly revision: number;
  readonly featureCount: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly deletedAt: number | null;
}

/** Fila resumida para listados y papelera. */
export interface MapSummaryRecord {
  readonly id: string;
  readonly worldId: string;
  readonly name: string;
  readonly description: string | null;
  readonly layerCount: number;
  readonly featureCount: number;
  readonly thumbnailAssetId: string | null;
  readonly revision: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Fila de la papelera con su mundo resuelto. */
export interface DeletedMapRecord {
  readonly id: string;
  readonly name: string;
  readonly worldId: string;
  readonly worldName: string;
  readonly worldDeletedAt: number | null;
  readonly deletedAt: number;
}

/** Estado mínimo de un mundo para validar pertenencia. */
export interface MapWorldState {
  readonly deletedAt: number | null;
}

/** Datos completos para insertar un mapa. */
export interface NewMapRecord {
  readonly id: string;
  readonly worldId: string;
  readonly name: string;
  readonly description: string | null;
  readonly document: string;
  readonly style: string;
  readonly bounds: string | null;
  readonly revision: number;
  readonly featureCount: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Datos para guardar el documento con revisión. */
export interface SaveMapRecord {
  readonly document: string;
  readonly style: string;
  readonly bounds: string | null;
  readonly baseRevision: number;
  readonly featureCount: number;
  readonly updatedAt: number;
}

/** Operaciones que necesita el servicio de mapas. */
export interface MapRepository {
  worldState(worldId: string): MapWorldState | null;
  listByWorld(
    worldId: string,
    cursor: { readonly updatedAt: number; readonly id: string } | null,
    limit: number,
  ): readonly MapSummaryRecord[];
  findById(worldId: string, id: string): MapRecord | null;
  findByName(
    worldId: string,
    name: string,
    excludeId?: string,
  ): { readonly id: string } | null;
  insert(record: NewMapRecord): void;
  saveDocument(
    worldId: string,
    id: string,
    record: SaveMapRecord,
  ): boolean;
  updateMetadata(
    worldId: string,
    id: string,
    name: string,
    description: string | null,
    updatedAt: number,
  ): boolean;
  setThumbnail(
    worldId: string,
    id: string,
    assetId: string,
    updatedAt: number,
  ): boolean;
  softDelete(worldId: string, id: string, deletedAt: number): boolean;
  listDeleted(
    cursor: { readonly deletedAt: number; readonly id: string } | null,
    limit: number,
  ): readonly DeletedMapRecord[];
  findDeletedById(id: string): {
    readonly id: string;
    readonly worldId: string;
    readonly deletedAt: number | null;
  } | null;
  restore(id: string, updatedAt: number): boolean;
  purge(id: string): void;
  listDeletedIds(): readonly string[];
}

const summaryColumns = {
  id: maps.id,
  worldId: maps.worldId,
  name: maps.name,
  description: maps.description,
  layerCount: sql<number>`coalesce(json_array_length(json_extract(${maps.document}, '$.layers')), 0)`,
  featureCount: maps.featureCount,
  thumbnailAssetId: maps.thumbnailAssetId,
  revision: maps.revision,
  createdAt: maps.createdAt,
  updatedAt: maps.updatedAt,
};

/** Crea el repositorio sobre la conexión compartida. */
export function createMapRepository(
  database: WorldCraftDatabase,
): MapRepository {
  return {
    worldState(worldId) {
      const row = database
        .select({ deletedAt: worlds.deletedAt })
        .from(worlds)
        .where(eq(worlds.id, worldId))
        .get();

      return row ?? null;
    },

    listByWorld(worldId, cursor, limit) {
      const conditions = [
        eq(maps.worldId, worldId),
        isNull(maps.deletedAt),
      ];

      if (cursor !== null) {
        conditions.push(
          or(
            lt(maps.updatedAt, cursor.updatedAt),
            and(
              eq(maps.updatedAt, cursor.updatedAt),
              lt(maps.id, cursor.id),
            ),
          )!,
        );
      }

      return database
        .select(summaryColumns)
        .from(maps)
        .where(and(...conditions))
        .orderBy(desc(maps.updatedAt), desc(maps.id))
        .limit(limit)
        .all()
        .map((row) => ({ ...row, layerCount: Number(row.layerCount) }));
    },

    findById(worldId, id) {
      const row = database
        .select()
        .from(maps)
        .where(
          and(
            eq(maps.worldId, worldId),
            eq(maps.id, id),
            isNull(maps.deletedAt),
          ),
        )
        .get();

      return row ?? null;
    },

    findByName(worldId, name, excludeId) {
      const conditions = [
        eq(maps.worldId, worldId),
        eq(maps.name, name),
        isNull(maps.deletedAt),
      ];

      if (excludeId !== undefined) {
        conditions.push(ne(maps.id, excludeId));
      }

      const row = database
        .select({ id: maps.id })
        .from(maps)
        .where(and(...conditions))
        .get();

      return row ?? null;
    },

    insert(record) {
      database
        .insert(maps)
        .values({
          id: record.id,
          worldId: record.worldId,
          name: record.name,
          description: record.description,
          document: record.document,
          style: record.style,
          bounds: record.bounds,
          thumbnailAssetId: null,
          revision: record.revision,
          featureCount: record.featureCount,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
          deletedAt: null,
        })
        .run();
    },

    saveDocument(worldId, id, record) {
      const result = database
        .update(maps)
        .set({
          document: record.document,
          style: record.style,
          bounds: record.bounds,
          revision: record.baseRevision + 1,
          featureCount: record.featureCount,
          updatedAt: record.updatedAt,
        })
        .where(
          and(
            eq(maps.worldId, worldId),
            eq(maps.id, id),
            eq(maps.revision, record.baseRevision),
            isNull(maps.deletedAt),
          ),
        )
        .run();

      return result.changes > 0;
    },

    updateMetadata(worldId, id, name, description, updatedAt) {
      const result = database
        .update(maps)
        .set({ name, description, updatedAt })
        .where(
          and(
            eq(maps.worldId, worldId),
            eq(maps.id, id),
            isNull(maps.deletedAt),
          ),
        )
        .run();

      return result.changes > 0;
    },

    setThumbnail(worldId, id, assetId, updatedAt) {
      const result = database
        .update(maps)
        .set({ thumbnailAssetId: assetId, updatedAt })
        .where(
          and(
            eq(maps.worldId, worldId),
            eq(maps.id, id),
            isNull(maps.deletedAt),
          ),
        )
        .run();

      return result.changes > 0;
    },

    softDelete(worldId, id, deletedAt) {
      const result = database
        .update(maps)
        .set({ deletedAt, updatedAt: deletedAt })
        .where(
          and(
            eq(maps.worldId, worldId),
            eq(maps.id, id),
            isNull(maps.deletedAt),
          ),
        )
        .run();

      return result.changes > 0;
    },

    listDeleted(cursor, limit) {
      const conditions = [sql`${maps.deletedAt} is not null`];

      if (cursor !== null) {
        conditions.push(
          or(
            lt(maps.deletedAt, cursor.deletedAt),
            and(eq(maps.deletedAt, cursor.deletedAt), lt(maps.id, cursor.id)),
          )!,
        );
      }

      return database
        .select({
          id: maps.id,
          name: maps.name,
          worldId: maps.worldId,
          worldName: worlds.name,
          worldDeletedAt: worlds.deletedAt,
          deletedAt: maps.deletedAt,
        })
        .from(maps)
        .innerJoin(worlds, eq(maps.worldId, worlds.id))
        .where(and(...conditions))
        .orderBy(desc(maps.deletedAt), desc(maps.id))
        .limit(limit)
        .all()
        .flatMap((row) =>
          row.deletedAt === null
            ? []
            : [
                {
                  id: row.id,
                  name: row.name,
                  worldId: row.worldId,
                  worldName: row.worldName,
                  worldDeletedAt: row.worldDeletedAt,
                  deletedAt: row.deletedAt,
                },
              ],
        );
    },

    findDeletedById(id) {
      const row = database
        .select({
          id: maps.id,
          worldId: maps.worldId,
          deletedAt: maps.deletedAt,
        })
        .from(maps)
        .where(eq(maps.id, id))
        .get();

      return row ?? null;
    },

    restore(id, updatedAt) {
      const result = database
        .update(maps)
        .set({ deletedAt: null, updatedAt })
        .where(and(eq(maps.id, id), sql`${maps.deletedAt} is not null`))
        .run();

      return result.changes > 0;
    },

    purge(id) {
      database.delete(maps).where(eq(maps.id, id)).run();
    },

    listDeletedIds() {
      return database
        .select({ id: maps.id })
        .from(maps)
        .where(sql`${maps.deletedAt} is not null`)
        .all()
        .map((row) => row.id);
    },
  };
}
