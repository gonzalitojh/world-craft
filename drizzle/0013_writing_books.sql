-- Migración 0013: libros de escritura y resumen de capítulo.
--
-- Crea `writing_books` y reconstruye `writing_chapters` para colgarlos de un
-- libro del mismo mundo (`book_id` obligatorio) y admitir un resumen breve
-- opcional. Por cada mundo existente se crea un libro inicial y se le asignan
-- todos sus capítulos actuales: documento, texto y recuento se copian tal cual.
-- `writing_chapter_versions` y `writing_ideas` no se tocan.
--
-- Los identificadores de los libros iniciales salen del `rowid` del mundo con
-- un prefijo reservado y forma UUIDv7 válida, de modo que la migración sea
-- determinista y no dependa de un generador del proceso.
--
-- Las claves foráneas se desactivan desde el runner, fuera de la transacción,
-- y se comprueban con `PRAGMA foreign_key_check` antes del commit. Este archivo
-- no contiene ningún `PRAGMA foreign_keys`.

CREATE TABLE `writing_books` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`order_index` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "writing_books_title_check" CHECK(length("writing_books"."title") between 1 and 160),
	CONSTRAINT "writing_books_description_check" CHECK(length("writing_books"."description") <= 280),
	CONSTRAINT "writing_books_order_check" CHECK("writing_books"."order_index" >= 0),
	CONSTRAINT "writing_books_timestamp_check" CHECK("writing_books"."created_at" >= 0 AND "writing_books"."updated_at" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `writing_books_world_order_uq` ON `writing_books` (`world_id`,`order_index`);--> statement-breakpoint
CREATE UNIQUE INDEX `writing_books_id_world_uq` ON `writing_books` (`id`,`world_id`);--> statement-breakpoint

-- Un libro inicial por mundo, al principio de su lista. También lo reciben los
-- mundos sin capítulos: cada mundo queda con al menos un libro.
INSERT INTO `writing_books` (
	`id`, `world_id`, `title`, `description`, `order_index`, `created_at`,
	`updated_at`
)
SELECT
	printf('018f0000-0000-7000-8000-b%011x', `w`.`rowid`),
	`w`.`id`,
	'Manuscrito',
	'',
	0,
	CAST(strftime('%s', 'now') AS INTEGER) * 1000,
	CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM `worlds` `w`;--> statement-breakpoint

CREATE TABLE `writing_chapters_new` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`book_id` text NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`order_index` integer NOT NULL,
	`document` text,
	`text` text DEFAULT '' NOT NULL,
	`word_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`book_id`,`world_id`) REFERENCES `writing_books`(`id`,`world_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "writing_chapters_title_check" CHECK(length("writing_chapters_new"."title") between 1 and 160),
	CONSTRAINT "writing_chapters_summary_check" CHECK("writing_chapters_new"."summary" is null or length("writing_chapters_new"."summary") <= 280),
	CONSTRAINT "writing_chapters_order_check" CHECK("writing_chapters_new"."order_index" >= 0),
	CONSTRAINT "writing_chapters_document_check" CHECK("writing_chapters_new"."document" is null or (json_valid("writing_chapters_new"."document") AND json_type("writing_chapters_new"."document") = 'object' AND length("writing_chapters_new"."document") <= 4000000)),
	CONSTRAINT "writing_chapters_text_check" CHECK(length("writing_chapters_new"."text") <= 1000000),
	CONSTRAINT "writing_chapters_word_count_check" CHECK("writing_chapters_new"."word_count" >= 0),
	CONSTRAINT "writing_chapters_timestamp_check" CHECK("writing_chapters_new"."created_at" >= 0 AND "writing_chapters_new"."updated_at" >= 0)
);
--> statement-breakpoint

-- Todos los capítulos de un mundo pasan a su libro inicial. El orden por mundo
-- ya era único, así que el nuevo orden por libro no choca. La subconsulta
-- escalar hace que un capítulo huérfano aborte la migración por `NOT NULL` en
-- lugar de perderse silenciosamente en un JOIN.
INSERT INTO `writing_chapters_new` (
	`id`, `world_id`, `book_id`, `title`, `summary`, `order_index`, `document`,
	`text`, `word_count`, `created_at`, `updated_at`
)
SELECT
	`c`.`id`,
	`c`.`world_id`,
	(
		SELECT `b`.`id`
		FROM `writing_books` `b`
		WHERE `b`.`world_id` = `c`.`world_id`
	),
	`c`.`title`,
	NULL,
	`c`.`order_index`,
	`c`.`document`,
	`c`.`text`,
	`c`.`word_count`,
	`c`.`created_at`,
	`c`.`updated_at`
FROM `writing_chapters` `c`;--> statement-breakpoint

DROP TABLE `writing_chapters`;--> statement-breakpoint
ALTER TABLE `writing_chapters_new` RENAME TO `writing_chapters`;--> statement-breakpoint
CREATE UNIQUE INDEX `writing_chapters_book_order_uq` ON `writing_chapters` (`book_id`,`order_index`);--> statement-breakpoint
CREATE INDEX `writing_chapters_world_idx` ON `writing_chapters` (`world_id`);
