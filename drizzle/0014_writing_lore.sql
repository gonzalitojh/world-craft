-- Migración 0014: estado de capítulo, notas al margen y léxico.
--
-- Amplía `writing_chapters` con su estado y sus separadores de escena y crea
-- las tablas de notas al margen y de léxico por mundo. Todo es aditivo: las
-- columnas nuevas llevan valor por defecto, así que las filas existentes quedan
-- como borrador y sin separadores sin reescribir la tabla.
--
-- Las notas cuelgan del capítulo y el léxico del mundo, ambas con borrado en
-- cascada. El término del léxico es único dentro de su mundo.
--
-- Las claves foráneas se desactivan desde el runner, fuera de la transacción,
-- y se comprueban con `PRAGMA foreign_key_check` antes del commit. Este archivo
-- no contiene ningún `PRAGMA foreign_keys`.

ALTER TABLE `writing_chapters` ADD `status` text DEFAULT 'draft' NOT NULL CONSTRAINT "writing_chapters_status_check" CHECK("writing_chapters"."status" in ('draft', 'in-review', 'done'));--> statement-breakpoint
ALTER TABLE `writing_chapters` ADD `separators` text DEFAULT '[]' NOT NULL CONSTRAINT "writing_chapters_separators_check" CHECK(json_valid("writing_chapters"."separators") AND json_type("writing_chapters"."separators") = 'array' AND json_array_length("writing_chapters"."separators") <= 100 AND length("writing_chapters"."separators") <= 20000);--> statement-breakpoint
CREATE TABLE `writing_margin_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`chapter_id` text NOT NULL,
	`text` text NOT NULL,
	`resolved` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`chapter_id`) REFERENCES `writing_chapters`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "writing_margin_notes_text_check" CHECK(length("writing_margin_notes"."text") between 1 and 2000),
	CONSTRAINT "writing_margin_notes_resolved_check" CHECK("writing_margin_notes"."resolved" in (0, 1)),
	CONSTRAINT "writing_margin_notes_timestamp_check" CHECK("writing_margin_notes"."created_at" >= 0 AND "writing_margin_notes"."updated_at" >= 0)
);
--> statement-breakpoint
CREATE INDEX `writing_margin_notes_chapter_resolved_created_idx` ON `writing_margin_notes` (`chapter_id`,`resolved`,"created_at" desc);--> statement-breakpoint
CREATE TABLE `writing_lexicon` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`term` text NOT NULL,
	`category` text DEFAULT 'other' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "writing_lexicon_term_check" CHECK(length("writing_lexicon"."term") between 1 and 120),
	CONSTRAINT "writing_lexicon_category_check" CHECK("writing_lexicon"."category" in ('proper-noun', 'place', 'term', 'other')),
	CONSTRAINT "writing_lexicon_timestamp_check" CHECK("writing_lexicon"."created_at" >= 0 AND "writing_lexicon"."updated_at" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `writing_lexicon_world_term_uq` ON `writing_lexicon` (`world_id`,`term`);--> statement-breakpoint
CREATE INDEX `writing_lexicon_world_category_idx` ON `writing_lexicon` (`world_id`,`category`);
