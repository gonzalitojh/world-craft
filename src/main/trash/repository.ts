/**
 * Repositorio Drizzle de la papelera y del borrado físico ordenado.
 *
 * Es la única capa que habla con SQL de la papelera. Las consultas de listado
 * incluyen el mundo de origen aunque esté en papelera para que la interfaz
 * pueda avisar del orden de restauración. El borrado definitivo respeta las
 * claves foráneas existentes: `activity_log` primero al purgar un mundo y los
 * metadatos de los assets no usados se mueven a `assets_quarantine` antes de
 * borrar el mundo. Los archivos de assets nunca se borran desde la papelera.
 */
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';

import type { WorldCraftDatabase } from '../db/client';
import type { SqliteDatabase } from '../db/connection';
import { quarantineWorldAssets } from '../assets/quarantine';
import { assets } from '../db/schema/assets';
import {
  entities,
  entityGallery,
  entityTags,
  tags,
} from '../db/schema/entities';
import { entityTypes } from '../db/schema/entity-types';
import { maps } from '../db/schema/maps';
import { relations } from '../db/schema/relations';
import { entityVersions } from '../db/schema/versions';
import { activityLog, worlds } from '../db/schema/worlds';

import { countExternalAssetReferences } from './asset-references';
import type { TrashCursor } from './validation';

/** Mundo en papelera para el listado. */
export interface TrashWorldRow {
  readonly id: string;
  readonly name: string;
  readonly deletedAt: number;
}

/** Ficha en papelera con su mundo y tipo de origen. */
export interface TrashEntityRow {
  readonly id: string;
  readonly name: string;
  readonly worldId: string;
  readonly worldName: string;
  readonly typeName: string;
  readonly worldDeletedAt: number | null;
  readonly deletedAt: number;
}

/** Tipo personalizado en papelera con su mundo de origen. */
export interface TrashEntityTypeRow {
  readonly id: string;
  readonly name: string;
  readonly worldId: string;
  readonly worldName: string;
  readonly key: string;
  readonly worldDeletedAt: number | null;
  readonly deletedAt: number;
}

/** Mapa en papelera con su mundo de origen. */
export interface TrashMapRow {
  readonly id: string;
  readonly name: string;
  readonly worldId: string;
  readonly worldName: string;
  readonly worldDeletedAt: number | null;
  readonly deletedAt: number;
}

/** Objetivo mínimo para restaurar o purgar un mundo. */
export interface TrashWorldTarget {
  readonly id: string;
  readonly deletedAt: number | null;
}

/** Objetivo mínimo para restaurar o purgar una ficha. */
export interface TrashEntityTarget {
  readonly id: string;
  readonly worldId: string;
  readonly typeId: string;
  readonly deletedAt: number | null;
}

/** Objetivo mínimo para restaurar o purgar un tipo. */
export interface TrashEntityTypeTarget {
  readonly id: string;
  readonly worldId: string | null;
  readonly isSystem: boolean;
  readonly deletedAt: number | null;
}

/** Objetivo mínimo para restaurar o purgar un mapa. */
export interface TrashMapTarget {
  readonly id: string;
  readonly name: string;
  readonly worldId: string;
  readonly deletedAt: number | null;
}

/** Operaciones que necesita el servicio de papelera. */
export interface TrashRepository {
  listWorlds(
    cursor: TrashCursor | null,
    limit: number,
  ): readonly TrashWorldRow[];
  listEntities(
    cursor: TrashCursor | null,
    limit: number,
  ): readonly TrashEntityRow[];
  listEntityTypes(
    cursor: TrashCursor | null,
    limit: number,
  ): readonly TrashEntityTypeRow[];
  listMaps(cursor: TrashCursor | null, limit: number): readonly TrashMapRow[];
  listDeletedWorldIds(): readonly string[];
  listDeletedEntityIds(): readonly string[];
  listDeletedEntityTypeIds(): readonly string[];
  listDeletedMapIds(): readonly string[];
  findWorld(id: string): TrashWorldTarget | null;
  findEntity(id: string): TrashEntityTarget | null;
  findEntityType(id: string): TrashEntityTypeTarget | null;
  findMap(id: string): TrashMapTarget | null;
  /** Busca un mapa vivo con el mismo nombre en el mundo; excluye borrados. */
  findLiveMapByName(
    worldId: string,
    name: string,
  ): { readonly id: string } | null;
  countEntitiesByType(typeId: string): number;
  restoreWorld(id: string, updatedAt: number): boolean;
  restoreEntity(id: string, updatedAt: number): boolean;
  restoreEntityType(id: string, updatedAt: number): boolean;
  restoreMap(id: string, updatedAt: number): boolean;
  purgeEntity(id: string): void;
  purgeEntityType(id: string): void;
  purgeMap(id: string): void;
  clearWorldCover(id: string): void;
  purgeWorld(
    id: string,
    at: number,
    allowedWorldIds?: ReadonlySet<string>,
  ): boolean;
}

/** Crea el repositorio sobre la conexión compartida del proceso principal. */
export function createTrashRepository(
  database: WorldCraftDatabase,
  sqlite: SqliteDatabase,
): TrashRepository {
  return {
    listWorlds(cursor, limit) {
      const conditions = [isNotNull(worlds.deletedAt)];

      if (cursor !== null) {
        conditions.push(
          or(
            lt(worlds.deletedAt, cursor.deletedAt),
            and(
              eq(worlds.deletedAt, cursor.deletedAt),
              lt(worlds.id, cursor.id),
            ),
          )!,
        );
      }

      return database
        .select({
          id: worlds.id,
          name: worlds.name,
          deletedAt: worlds.deletedAt,
        })
        .from(worlds)
        .where(and(...conditions))
        .orderBy(desc(worlds.deletedAt), desc(worlds.id))
        .limit(limit)
        .all()
        .flatMap((row) =>
          row.deletedAt === null
            ? []
            : [{ id: row.id, name: row.name, deletedAt: row.deletedAt }],
        );
    },

    listEntities(cursor, limit) {
      const conditions = [isNotNull(entities.deletedAt)];

      if (cursor !== null) {
        conditions.push(
          or(
            lt(entities.deletedAt, cursor.deletedAt),
            and(
              eq(entities.deletedAt, cursor.deletedAt),
              lt(entities.id, cursor.id),
            ),
          )!,
        );
      }

      return database
        .select({
          id: entities.id,
          name: entities.name,
          worldId: entities.worldId,
          worldName: worlds.name,
          typeName: entityTypes.name,
          worldDeletedAt: worlds.deletedAt,
          deletedAt: entities.deletedAt,
        })
        .from(entities)
        .innerJoin(worlds, eq(entities.worldId, worlds.id))
        .innerJoin(entityTypes, eq(entities.typeId, entityTypes.id))
        .where(and(...conditions))
        .orderBy(desc(entities.deletedAt), desc(entities.id))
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
                  typeName: row.typeName,
                  worldDeletedAt: row.worldDeletedAt,
                  deletedAt: row.deletedAt,
                },
              ],
        );
    },

    listEntityTypes(cursor, limit) {
      const conditions = [
        isNotNull(entityTypes.deletedAt),
        eq(entityTypes.isSystem, 0),
      ];

      if (cursor !== null) {
        conditions.push(
          or(
            lt(entityTypes.deletedAt, cursor.deletedAt),
            and(
              eq(entityTypes.deletedAt, cursor.deletedAt),
              lt(entityTypes.id, cursor.id),
            ),
          )!,
        );
      }

      return database
        .select({
          id: entityTypes.id,
          name: entityTypes.name,
          worldId: worlds.id,
          worldName: worlds.name,
          key: entityTypes.key,
          worldDeletedAt: worlds.deletedAt,
          deletedAt: entityTypes.deletedAt,
        })
        .from(entityTypes)
        .innerJoin(worlds, eq(entityTypes.worldId, worlds.id))
        .where(and(...conditions))
        .orderBy(desc(entityTypes.deletedAt), desc(entityTypes.id))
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
                  key: row.key,
                  worldDeletedAt: row.worldDeletedAt,
                  deletedAt: row.deletedAt,
                },
              ],
        );
    },

    listMaps(cursor, limit) {
      const conditions = [isNotNull(maps.deletedAt)];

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

    listDeletedWorldIds() {
      return database
        .select({ id: worlds.id })
        .from(worlds)
        .where(isNotNull(worlds.deletedAt))
        .all()
        .map((row) => row.id);
    },

    listDeletedEntityIds() {
      return database
        .select({ id: entities.id })
        .from(entities)
        .where(isNotNull(entities.deletedAt))
        .all()
        .map((row) => row.id);
    },

    listDeletedEntityTypeIds() {
      return database
        .select({ id: entityTypes.id })
        .from(entityTypes)
        .where(
          and(isNotNull(entityTypes.deletedAt), eq(entityTypes.isSystem, 0)),
        )
        .all()
        .map((row) => row.id);
    },

    listDeletedMapIds() {
      return database
        .select({ id: maps.id })
        .from(maps)
        .where(isNotNull(maps.deletedAt))
        .all()
        .map((row) => row.id);
    },

    findWorld(id) {
      const row = database
        .select({ id: worlds.id, deletedAt: worlds.deletedAt })
        .from(worlds)
        .where(eq(worlds.id, id))
        .get();

      return row ?? null;
    },

    findEntity(id) {
      const row = database
        .select({
          id: entities.id,
          worldId: entities.worldId,
          typeId: entities.typeId,
          deletedAt: entities.deletedAt,
        })
        .from(entities)
        .where(eq(entities.id, id))
        .get();

      return row ?? null;
    },

    findEntityType(id) {
      const row = database
        .select({
          id: entityTypes.id,
          worldId: entityTypes.worldId,
          isSystem: entityTypes.isSystem,
          deletedAt: entityTypes.deletedAt,
        })
        .from(entityTypes)
        .where(eq(entityTypes.id, id))
        .get();

      if (row === undefined) {
        return null;
      }

      return {
        id: row.id,
        worldId: row.worldId,
        isSystem: row.isSystem === 1,
        deletedAt: row.deletedAt,
      };
    },

    findMap(id) {
      const row = database
        .select({
          id: maps.id,
          name: maps.name,
          worldId: maps.worldId,
          deletedAt: maps.deletedAt,
        })
        .from(maps)
        .where(eq(maps.id, id))
        .get();

      return row ?? null;
    },

    findLiveMapByName(worldId, name) {
      const row = database
        .select({ id: maps.id })
        .from(maps)
        .where(
          and(
            eq(maps.worldId, worldId),
            eq(maps.name, name),
            isNull(maps.deletedAt),
          ),
        )
        .get();

      return row ?? null;
    },

    countEntitiesByType(typeId) {
      return database
        .select({ id: entities.id })
        .from(entities)
        .where(eq(entities.typeId, typeId))
        .all().length;
    },

    restoreWorld(id, updatedAt) {
      const result = database
        .update(worlds)
        .set({ deletedAt: null, updatedAt })
        .where(and(eq(worlds.id, id), isNotNull(worlds.deletedAt)))
        .run();

      return result.changes > 0;
    },

    restoreEntity(id, updatedAt) {
      const result = database
        .update(entities)
        .set({ deletedAt: null, updatedAt })
        .where(and(eq(entities.id, id), isNotNull(entities.deletedAt)))
        .run();

      return result.changes > 0;
    },

    restoreEntityType(id, updatedAt) {
      const result = database
        .update(entityTypes)
        .set({ deletedAt: null, updatedAt })
        .where(
          and(
            eq(entityTypes.id, id),
            eq(entityTypes.isSystem, 0),
            isNotNull(entityTypes.deletedAt),
          ),
        )
        .run();

      return result.changes > 0;
    },

    restoreMap(id, updatedAt) {
      const result = database
        .update(maps)
        .set({ deletedAt: null, updatedAt })
        .where(and(eq(maps.id, id), isNotNull(maps.deletedAt)))
        .run();

      return result.changes > 0;
    },

    purgeEntity(id) {
      database
        .delete(relations)
        .where(or(eq(relations.sourceId, id), eq(relations.targetId, id)))
        .run();
      database
        .delete(entityVersions)
        .where(eq(entityVersions.entityId, id))
        .run();
      database.delete(entityTags).where(eq(entityTags.entityId, id)).run();
      database
        .delete(entityGallery)
        .where(eq(entityGallery.entityId, id))
        .run();
      database.delete(entities).where(eq(entities.id, id)).run();
    },

    purgeEntityType(id) {
      database
        .delete(entityTypes)
        .where(and(eq(entityTypes.id, id), eq(entityTypes.isSystem, 0)))
        .run();
    },

    purgeMap(id) {
      const row = database
        .select({
          thumbnailAssetId: maps.thumbnailAssetId,
          backgroundAssetId: sql<
            string | null
          >`json_extract(${maps.style}, '$.background.assetId')`,
        })
        .from(maps)
        .where(eq(maps.id, id))
        .get();

      database.delete(maps).where(eq(maps.id, id)).run();

      const candidateAssetIds = new Set<string>();

      if (row?.thumbnailAssetId != null) {
        candidateAssetIds.add(row.thumbnailAssetId);
      }

      if (typeof row?.backgroundAssetId === 'string') {
        candidateAssetIds.add(row.backgroundAssetId);
      }

      for (const assetId of candidateAssetIds) {
        // El archivo del asset no se borra desde la papelera; solo se retira
        // el metadato si ya no lo referencia ninguna fila, incluido el fondo
        // raster de cualquier mapa o el catálogo de assets de mapas. El
        // análisis de huérfanos podrá purgar el archivo con copia previa.
        database
          .delete(assets)
          .where(
            and(
              eq(assets.id, assetId),
              eq(assets.kind, 'map'),
              sql`not exists (select 1 from worlds w where w.cover_asset_id = ${assetId})`,
              sql`not exists (select 1 from entities e where e.image_asset_id = ${assetId})`,
              sql`not exists (select 1 from entity_gallery g where g.asset_id = ${assetId})`,
              sql`not exists (select 1 from maps m where m.thumbnail_asset_id = ${assetId})`,
              sql`not exists (select 1 from maps m where json_extract(m.style, '$.background.assetId') = ${assetId})`,
              sql`not exists (select 1 from map_assets ma where ma.source_asset_id = ${assetId})`,
              sql`not exists (select 1 from map_assets ma where ma.thumbnail_asset_id = ${assetId})`,
            ),
          )
          .run();
      }
    },

    clearWorldCover(id) {
      database
        .update(worlds)
        .set({ coverAssetId: null })
        .where(eq(worlds.id, id))
        .run();
    },

    purgeWorld(id, at, allowedWorldIds) {
      // Un asset está en uso si una fila que sobrevive a la purga lo
      // referencia. El propio mundo y los demás mundos que se purgan en el
      // mismo vaciado no bloquean.
      if (countExternalAssetReferences(sqlite, id, allowedWorldIds) > 0) {
        return false;
      }

      // La portada del mundo se retira antes de borrar sus assets: la FK
      // `RESTRICT` impediría la purga y la referencia no debe sobrevivir.
      database
        .update(worlds)
        .set({ coverAssetId: null })
        .where(eq(worlds.id, id))
        .run();

      // `activity_log` no tiene cascada y bloquearía el resto del borrado.
      database.delete(activityLog).where(eq(activityLog.worldId, id)).run();
      database.delete(relations).where(eq(relations.worldId, id)).run();

      const entityIds = database
        .select({ id: entities.id })
        .from(entities)
        .where(eq(entities.worldId, id))
        .all()
        .map((row) => row.id);

      if (entityIds.length > 0) {
        database
          .delete(entityGallery)
          .where(inArray(entityGallery.entityId, entityIds))
          .run();
        database
          .delete(entityTags)
          .where(inArray(entityTags.entityId, entityIds))
          .run();
        database
          .delete(entityVersions)
          .where(inArray(entityVersions.entityId, entityIds))
          .run();
      }

      database.delete(entities).where(eq(entities.worldId, id)).run();
      database
        .delete(entityTypes)
        .where(and(eq(entityTypes.worldId, id), eq(entityTypes.isSystem, 0)))
        .run();
      database.delete(tags).where(eq(tags.worldId, id)).run();

      // Los metadatos del asset se conservan en cuarentena; los archivos del
      // equipo nunca se borran desde la papelera.
      quarantineWorldAssets(sqlite, id, at);

      database.delete(worlds).where(eq(worlds.id, id)).run();

      return true;
    },
  };
}
