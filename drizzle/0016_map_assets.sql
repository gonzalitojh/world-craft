-- Migración 0016: catálogo de assets del editor de mapas.
--
-- Crea `map_assets`, el catálogo de sellos, texturas y símbolos de cada mundo.
-- Los metadatos (nombre, categoría, MIME, tamaño, punto de anclaje y hash del
-- contenido) viven aquí; las imágenes original y miniatura son filas de
-- `assets` y quedan a `NULL` si el asset se borra. La tabla cuelga del mundo con
-- borrado en cascada y el par (`world_id`, `content_hash`) es único para no
-- duplicar el mismo contenido dentro de un mundo. Todo es aditivo: no toca
-- tablas existentes.
--
-- Las claves foráneas se desactivan desde el runner, fuera de la transacción,
-- y se comprueban con `PRAGMA foreign_key_check` antes del commit. Este archivo
-- no contiene ningún `PRAGMA foreign_keys`.

CREATE TABLE `map_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`mime` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`pivot_x` real NOT NULL,
	`pivot_y` real NOT NULL,
	`content_hash` text NOT NULL,
	`source_asset_id` text,
	`thumbnail_asset_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`thumbnail_asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "map_assets_name_check" CHECK(length("map_assets"."name") between 1 and 120),
	CONSTRAINT "map_assets_category_check" CHECK("map_assets"."category" in ('stamp', 'texture', 'symbol')),
	CONSTRAINT "map_assets_size_check" CHECK("map_assets"."width" > 0 AND "map_assets"."height" > 0),
	CONSTRAINT "map_assets_pivot_check" CHECK("map_assets"."pivot_x" between 0 and 1 AND "map_assets"."pivot_y" between 0 and 1),
	CONSTRAINT "map_assets_content_hash_check" CHECK(length("map_assets"."content_hash") = 64 AND "map_assets"."content_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "map_assets_timestamp_check" CHECK("map_assets"."created_at" >= 0 AND "map_assets"."updated_at" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `map_assets_world_hash_uq` ON `map_assets` (`world_id`,`content_hash`);--> statement-breakpoint
CREATE INDEX `map_assets_world_category_idx` ON `map_assets` (`world_id`,`category`);--> statement-breakpoint
CREATE INDEX `map_assets_source_asset_idx` ON `map_assets` (`source_asset_id`);--> statement-breakpoint
CREATE INDEX `map_assets_thumbnail_asset_idx` ON `map_assets` (`thumbnail_asset_id`);
