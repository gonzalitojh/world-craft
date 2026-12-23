/**
 * Repositorio Drizzle del catálogo de assets del editor de mapas.
 *
 * Es la única capa que habla con SQL de `map_assets`. Todas las consultas
 * filtran por `world_id`: un asset solo existe dentro de su mundo. El servicio
 * decide validación, deduplicación por hash y transacciones; aquí solo se
 * exponen las operaciones que necesita.
 *
 * El tamaño de los archivos original y miniatura vive en `assets`, así que las
 * lecturas lo resuelven con subconsultas y el resumen puede rellenar
 * `MapAssetSummary.image.byteSize` sin consultas adicionales.
 */
import { and, desc, eq, sql } from 'drizzle-orm';

import type { MapAssetCategory } from '../../shared/contracts/map-assets';
import type { WorldCraftDatabase } from '../db/client';
import { assets } from '../db/schema/assets';
import { mapAssets } from '../db/schema/maps';
import { worlds } from '../db/schema/worlds';

/** Fila completa de `map_assets`. */
export interface MapAssetRecord {
  readonly id: string;
  readonly worldId: string;
  readonly name: string;
  readonly category: MapAssetCategory;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly contentHash: string;
  readonly sourceAssetId: string | null;
  readonly thumbnailAssetId: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Fila leída con el tamaño de sus archivos en `assets`. */
export interface MapAssetSummaryRecord extends MapAssetRecord {
  readonly sourceSize: number | null;
  readonly thumbnailSize: number | null;
}

/** Estado mínimo de un mundo para validar pertenencia. */
export interface MapAssetWorldState {
  readonly deletedAt: number | null;
}

/** Datos completos para insertar un asset de mapa. */
export interface NewMapAssetRecord {
  readonly id: string;
  readonly worldId: string;
  readonly name: string;
  readonly category: MapAssetCategory;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly contentHash: string;
  readonly sourceAssetId: string | null;
  readonly thumbnailAssetId: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Campos editables de un asset; los ausentes no se tocan. */
export interface MapAssetUpdateRecord {
  readonly name?: string;
  readonly category?: MapAssetCategory;
  readonly pivotX?: number;
  readonly pivotY?: number;
  readonly updatedAt: number;
}

/** Operaciones que necesita el servicio de assets de mapas. */
export interface MapAssetRepository {
  worldState(worldId: string): MapAssetWorldState | null;
  listByWorld(worldId: string): readonly MapAssetSummaryRecord[];
  findById(worldId: string, id: string): MapAssetSummaryRecord | null;
  findByHash(
    worldId: string,
    contentHash: string,
  ): MapAssetSummaryRecord | null;
  insert(record: NewMapAssetRecord): void;
  update(worldId: string, id: string, record: MapAssetUpdateRecord): boolean;
  delete(worldId: string, id: string): boolean;
}

/**
 * Columnas del resumen.
 *
 * Los tamaños se resuelven en la misma consulta: un asset borrado deja la FK a
 * `NULL` y la subconsulta devuelve `NULL`, que el servicio sustituye por el
 * tamaño de la miniatura.
 */
const summaryColumns = {
  id: mapAssets.id,
  worldId: mapAssets.worldId,
  name: mapAssets.name,
  category: mapAssets.category,
  mime: mapAssets.mime,
  width: mapAssets.width,
  height: mapAssets.height,
  pivotX: mapAssets.pivotX,
  pivotY: mapAssets.pivotY,
  contentHash: mapAssets.contentHash,
  sourceAssetId: mapAssets.sourceAssetId,
  thumbnailAssetId: mapAssets.thumbnailAssetId,
  createdAt: mapAssets.createdAt,
  updatedAt: mapAssets.updatedAt,
  sourceSize: sql<
    number | null
  >`(select ${assets.size} from ${assets} where ${assets.id} = ${mapAssets.sourceAssetId})`,
  thumbnailSize: sql<
    number | null
  >`(select ${assets.size} from ${assets} where ${assets.id} = ${mapAssets.thumbnailAssetId})`,
};

interface MapAssetSummaryRow {
  readonly id: string;
  readonly worldId: string;
  readonly name: string;
  readonly category: string;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly contentHash: string;
  readonly sourceAssetId: string | null;
  readonly thumbnailAssetId: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly sourceSize: number | null;
  readonly thumbnailSize: number | null;
}

/** Convierte la fila de SQLite al modelo del dominio. */
function toSummaryRecord(row: MapAssetSummaryRow): MapAssetSummaryRecord {
  return {
    id: row.id,
    worldId: row.worldId,
    name: row.name,
    // El CHECK de la tabla cierra la categoría; el cast solo estrecha el tipo.
    category: row.category as MapAssetCategory,
    mime: row.mime,
    width: row.width,
    height: row.height,
    pivotX: row.pivotX,
    pivotY: row.pivotY,
    contentHash: row.contentHash,
    sourceAssetId: row.sourceAssetId,
    thumbnailAssetId: row.thumbnailAssetId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    sourceSize: row.sourceSize === null ? null : Number(row.sourceSize),
    thumbnailSize:
      row.thumbnailSize === null ? null : Number(row.thumbnailSize),
  };
}

/** Crea el repositorio sobre la conexión compartida del proceso principal. */
export function createMapAssetRepository(
  database: WorldCraftDatabase,
): MapAssetRepository {
  return {
    worldState(worldId) {
      const row = database
        .select({ deletedAt: worlds.deletedAt })
        .from(worlds)
        .where(eq(worlds.id, worldId))
        .get();

      return row ?? null;
    },

    listByWorld(worldId) {
      return database
        .select(summaryColumns)
        .from(mapAssets)
        .where(eq(mapAssets.worldId, worldId))
        .orderBy(desc(mapAssets.createdAt), desc(mapAssets.id))
        .all()
        .map(toSummaryRecord);
    },

    findById(worldId, id) {
      const row = database
        .select(summaryColumns)
        .from(mapAssets)
        .where(and(eq(mapAssets.worldId, worldId), eq(mapAssets.id, id)))
        .get();

      return row === undefined ? null : toSummaryRecord(row);
    },

    findByHash(worldId, contentHash) {
      const row = database
        .select(summaryColumns)
        .from(mapAssets)
        .where(
          and(
            eq(mapAssets.worldId, worldId),
            eq(mapAssets.contentHash, contentHash),
          ),
        )
        .get();

      return row === undefined ? null : toSummaryRecord(row);
    },

    insert(record) {
      database
        .insert(mapAssets)
        .values({
          id: record.id,
          worldId: record.worldId,
          name: record.name,
          category: record.category,
          mime: record.mime,
          width: record.width,
          height: record.height,
          pivotX: record.pivotX,
          pivotY: record.pivotY,
          contentHash: record.contentHash,
          sourceAssetId: record.sourceAssetId,
          thumbnailAssetId: record.thumbnailAssetId,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        })
        .run();
    },

    update(worldId, id, record) {
      const result = database
        .update(mapAssets)
        .set({
          ...(record.name === undefined ? {} : { name: record.name }),
          ...(record.category === undefined
            ? {}
            : { category: record.category }),
          ...(record.pivotX === undefined ? {} : { pivotX: record.pivotX }),
          ...(record.pivotY === undefined ? {} : { pivotY: record.pivotY }),
          updatedAt: record.updatedAt,
        })
        .where(and(eq(mapAssets.worldId, worldId), eq(mapAssets.id, id)))
        .run();

      return result.changes > 0;
    },

    delete(worldId, id) {
      const result = database
        .delete(mapAssets)
        .where(and(eq(mapAssets.worldId, worldId), eq(mapAssets.id, id)))
        .run();

      return result.changes > 0;
    },
  };
}
