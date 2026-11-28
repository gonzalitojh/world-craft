-- Rollback de referencia de 0010_maps.
--
-- No se ejecuta automáticamente: el runner solo aplica migraciones hacia
-- delante y la vía segura es restaurar la copia previa a la migración. Este
-- archivo se conserva para recuperación manual y para probar el ciclo completo
-- sobre una base temporal.
--
-- Deshace la tabla `maps`, la vista y los triggers FTS de mapas, y restaura el
-- trigger `worlds_search_deleted_au` de 0006. No toca mundos, fichas,
-- relaciones, assets ni ajustes.

DELETE FROM `search_documents` WHERE `kind` = 'map';--> statement-breakpoint

DROP TRIGGER IF EXISTS `maps_search_ad`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `maps_search_au`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `maps_search_ai`;--> statement-breakpoint
DROP VIEW IF EXISTS `search_map_documents`;--> statement-breakpoint

DROP TABLE IF EXISTS `maps`;--> statement-breakpoint

DROP TRIGGER IF EXISTS `worlds_search_deleted_au`;--> statement-breakpoint

CREATE TRIGGER `worlds_search_deleted_au` AFTER UPDATE OF `deleted_at` ON `worlds`
WHEN old.`deleted_at` IS NOT new.`deleted_at`
BEGIN
	DELETE FROM `search_documents` WHERE `world_id` = new.`id`;
	INSERT OR REPLACE INTO `search_documents` (`id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`)
	SELECT `id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`
	FROM `search_world_documents` WHERE `source_id` = new.`id`;
	INSERT OR REPLACE INTO `search_documents` (`id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`)
	SELECT `id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`
	FROM `search_entity_documents` WHERE `world_id` = new.`id`;
	INSERT OR REPLACE INTO `search_documents` (`id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`)
	SELECT `id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`
	FROM `search_relation_documents` WHERE `world_id` = new.`id`;
END;--> statement-breakpoint

DELETE FROM `schema_migrations` WHERE `id` = '0010_maps';--> statement-breakpoint
PRAGMA user_version = 10;--> statement-breakpoint
