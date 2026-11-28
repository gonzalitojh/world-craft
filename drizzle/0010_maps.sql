CREATE TABLE `maps` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`document` text NOT NULL,
	`style` text NOT NULL,
	`bounds` text,
	`thumbnail_asset_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`feature_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`thumbnail_asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "maps_name_check" CHECK(length("maps"."name") between 1 and 120),
	CONSTRAINT "maps_document_check" CHECK(json_valid("maps"."document") AND json_type("maps"."document") = 'object'),
	CONSTRAINT "maps_style_check" CHECK(json_valid("maps"."style") AND json_type("maps"."style") = 'object'),
	CONSTRAINT "maps_bounds_check" CHECK("maps"."bounds" is null OR (json_valid("maps"."bounds") AND json_type("maps"."bounds") = 'object')),
	CONSTRAINT "maps_revision_check" CHECK("maps"."revision" >= 1),
	CONSTRAINT "maps_feature_count_check" CHECK("maps"."feature_count" >= 0),
	CONSTRAINT "maps_timestamp_check" CHECK("maps"."created_at" >= 0 AND "maps"."updated_at" >= 0),
	CONSTRAINT "maps_deleted_check" CHECK("maps"."deleted_at" is null OR "maps"."deleted_at" >= 0)
);
--> statement-breakpoint
CREATE INDEX `maps_world_idx` ON `maps` (`world_id`,`deleted_at`);--> statement-breakpoint
CREATE INDEX `maps_world_updated_idx` ON `maps` (`world_id`,"updated_at" desc,"id" desc);--> statement-breakpoint
CREATE INDEX `maps_deleted_idx` ON `maps` ("deleted_at" desc,"updated_at" desc);--> statement-breakpoint
CREATE INDEX `maps_thumbnail_asset_idx` ON `maps` (`thumbnail_asset_id`);--> statement-breakpoint

-- Vista y triggers FTS de los mapas. La vista solo expone mapas vivos de mundos
-- vivos; el trigger de borrado/restauración de un mundo la vuelve a recorrer.
CREATE VIEW `search_map_documents` AS
SELECT
	'map:' || `m`.`id` AS `id`,
	'map' AS `kind`,
	`m`.`id` AS `source_id`,
	NULL AS `context_id`,
	NULL AS `related_id`,
	`m`.`world_id` AS `world_id`,
	`m`.`name` AS `title`,
	coalesce(`m`.`description`, '') AS `body`,
	'' AS `keywords`,
	NULL AS `entity_type_id`,
	'active' AS `status`,
	0 AS `is_favorite`,
	`m`.`created_at` AS `created_at`,
	`m`.`updated_at` AS `updated_at`
FROM `maps` `m`
JOIN `worlds` `w` ON `w`.`id` = `m`.`world_id`
WHERE `m`.`deleted_at` IS NULL AND `w`.`deleted_at` IS NULL;--> statement-breakpoint
CREATE TRIGGER `maps_search_ai` AFTER INSERT ON `maps` BEGIN
	DELETE FROM `search_documents` WHERE `kind` = 'map' AND `source_id` = new.`id`;
	INSERT OR REPLACE INTO `search_documents` (`id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`)
	SELECT `id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`
	FROM `search_map_documents` WHERE `source_id` = new.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `maps_search_au` AFTER UPDATE ON `maps` BEGIN
	DELETE FROM `search_documents` WHERE `kind` = 'map' AND `source_id` = new.`id`;
	INSERT OR REPLACE INTO `search_documents` (`id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`)
	SELECT `id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`
	FROM `search_map_documents` WHERE `source_id` = new.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `maps_search_ad` AFTER DELETE ON `maps` BEGIN
	DELETE FROM `search_documents` WHERE `kind` = 'map' AND `source_id` = old.`id`;
END;--> statement-breakpoint

-- El borrado/restauración de un mundo debe refrescar también sus mapas. Se
-- reemplaza el trigger de 0006 sin tocar el resto de documentos.
DROP TRIGGER `worlds_search_deleted_au`;--> statement-breakpoint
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
	INSERT OR REPLACE INTO `search_documents` (`id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`)
	SELECT `id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`
	FROM `search_map_documents` WHERE `world_id` = new.`id`;
END;--> statement-breakpoint

-- La tabla acaba de crearse: el recorrido deja el índice preparado para futuras
-- restauraciones y para el rebuild explícito.
INSERT OR REPLACE INTO `search_documents` (`id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`)
SELECT `id`, `kind`, `source_id`, `context_id`, `related_id`, `world_id`, `title`, `body`, `keywords`, `entity_type_id`, `status`, `is_favorite`, `created_at`, `updated_at`
FROM `search_map_documents`;
