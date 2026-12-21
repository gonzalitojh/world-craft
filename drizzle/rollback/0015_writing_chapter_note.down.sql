-- Rollback de referencia de 0015_writing_chapter_note.
--
-- No se ejecuta automáticamente: el runner solo aplica migraciones hacia
-- delante y la vía segura es restaurar la copia previa a la migración. Este
-- archivo se conserva para recuperación manual y para probar el ciclo completo
-- sobre una base temporal.
--
-- SQLite no puede eliminar una columna referenciada por un CHECK, así que se
-- reconstruye `writing_chapters` con su forma de 0014 y se conserva todo el
-- contenido salvo la nota única.

PRAGMA foreign_keys = OFF;--> statement-breakpoint

CREATE TABLE `writing_chapters_prev` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`book_id` text NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`order_index` integer NOT NULL,
	`document` text,
	`text` text DEFAULT '' NOT NULL,
	`word_count` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`separators` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`book_id`,`world_id`) REFERENCES `writing_books`(`id`,`world_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "writing_chapters_title_check" CHECK(length("writing_chapters_prev"."title") between 1 and 160),
	CONSTRAINT "writing_chapters_summary_check" CHECK("writing_chapters_prev"."summary" is null or length("writing_chapters_prev"."summary") <= 280),
	CONSTRAINT "writing_chapters_order_check" CHECK("writing_chapters_prev"."order_index" >= 0),
	CONSTRAINT "writing_chapters_document_check" CHECK("writing_chapters_prev"."document" is null or (json_valid("writing_chapters_prev"."document") AND json_type("writing_chapters_prev"."document") = 'object' AND length("writing_chapters_prev"."document") <= 4000000)),
	CONSTRAINT "writing_chapters_text_check" CHECK(length("writing_chapters_prev"."text") <= 1000000),
	CONSTRAINT "writing_chapters_word_count_check" CHECK("writing_chapters_prev"."word_count" >= 0),
	CONSTRAINT "writing_chapters_status_check" CHECK("writing_chapters_prev"."status" in ('draft', 'in-review', 'done')),
	CONSTRAINT "writing_chapters_separators_check" CHECK(json_valid("writing_chapters_prev"."separators") AND json_type("writing_chapters_prev"."separators") = 'array' AND json_array_length("writing_chapters_prev"."separators") <= 100 AND length("writing_chapters_prev"."separators") <= 20000),
	CONSTRAINT "writing_chapters_timestamp_check" CHECK("writing_chapters_prev"."created_at" >= 0 AND "writing_chapters_prev"."updated_at" >= 0)
);
--> statement-breakpoint
INSERT INTO `writing_chapters_prev` (
	`id`, `world_id`, `book_id`, `title`, `summary`, `order_index`, `document`,
	`text`, `word_count`, `status`, `separators`, `created_at`, `updated_at`
)
SELECT
	`id`, `world_id`, `book_id`, `title`, `summary`, `order_index`, `document`,
	`text`, `word_count`, `status`, `separators`, `created_at`, `updated_at`
FROM `writing_chapters`;
--> statement-breakpoint
DROP TABLE `writing_chapters`;--> statement-breakpoint
ALTER TABLE `writing_chapters_prev` RENAME TO `writing_chapters`;--> statement-breakpoint
CREATE UNIQUE INDEX `writing_chapters_book_order_uq` ON `writing_chapters` (`book_id`,`order_index`);--> statement-breakpoint
CREATE INDEX `writing_chapters_world_idx` ON `writing_chapters` (`world_id`);--> statement-breakpoint
DELETE FROM `schema_migrations` WHERE `id` = '0015_writing_chapter_note';--> statement-breakpoint
PRAGMA user_version = 15;--> statement-breakpoint
PRAGMA foreign_keys = ON;
