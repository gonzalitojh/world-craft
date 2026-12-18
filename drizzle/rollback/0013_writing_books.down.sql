-- Rollback de referencia de 0013_writing_books.
--
-- No se ejecuta automáticamente: el runner solo aplica migraciones hacia
-- delante y la vía segura es restaurar la copia previa a la migración. Este
-- archivo se conserva para recuperación manual y para probar el ciclo completo
-- sobre una base temporal.
--
-- Deshace `writing_books` y devuelve a `writing_chapters` su forma de 0012.
-- Los capítulos de todos los libros de un mundo se conservan y se renumeran
-- por mundo: se pierde el agrupamiento por libro y el resumen del capítulo.
-- Versiones e ideas no se tocan.

PRAGMA foreign_keys = OFF;--> statement-breakpoint

CREATE TABLE `writing_chapters_prev` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`title` text NOT NULL,
	`order_index` integer NOT NULL,
	`document` text,
	`text` text DEFAULT '' NOT NULL,
	`word_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "writing_chapters_title_check" CHECK(length("writing_chapters_prev"."title") between 1 and 160),
	CONSTRAINT "writing_chapters_order_check" CHECK("writing_chapters_prev"."order_index" >= 0),
	CONSTRAINT "writing_chapters_document_check" CHECK("writing_chapters_prev"."document" is null or (json_valid("writing_chapters_prev"."document") AND json_type("writing_chapters_prev"."document") = 'object' and length("writing_chapters_prev"."document") <= 4000000)),
	CONSTRAINT "writing_chapters_text_check" CHECK(length("writing_chapters_prev"."text") <= 1000000),
	CONSTRAINT "writing_chapters_word_count_check" CHECK("writing_chapters_prev"."word_count" >= 0),
	CONSTRAINT "writing_chapters_timestamp_check" CHECK("writing_chapters_prev"."created_at" >= 0 AND "writing_chapters_prev"."updated_at" >= 0)
);
--> statement-breakpoint
INSERT INTO `writing_chapters_prev` (
	`id`, `world_id`, `title`, `order_index`, `document`, `text`, `word_count`,
	`created_at`, `updated_at`
)
SELECT
	`id`, `world_id`, `title`,
	ROW_NUMBER() OVER (
		PARTITION BY `world_id` ORDER BY `order_index`, `id`
	) - 1,
	`document`, `text`, `word_count`, `created_at`, `updated_at`
FROM `writing_chapters`;
--> statement-breakpoint
DROP TABLE `writing_chapters`;--> statement-breakpoint
ALTER TABLE `writing_chapters_prev` RENAME TO `writing_chapters`;--> statement-breakpoint
CREATE UNIQUE INDEX `writing_chapters_world_order_uq` ON `writing_chapters` (`world_id`,`order_index`);--> statement-breakpoint
DROP TABLE `writing_books`;--> statement-breakpoint
DELETE FROM `schema_migrations` WHERE `id` = '0013_writing_books';--> statement-breakpoint
PRAGMA user_version = 13;--> statement-breakpoint
PRAGMA foreign_keys = ON;
