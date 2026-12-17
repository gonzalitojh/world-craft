CREATE TABLE `writing_chapter_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`chapter_id` text NOT NULL,
	`document` text,
	`text` text DEFAULT '' NOT NULL,
	`text_preview` text DEFAULT '' NOT NULL,
	`origin` text DEFAULT 'auto' NOT NULL,
	`label` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`chapter_id`) REFERENCES `writing_chapters`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "writing_chapter_versions_origin_check" CHECK("writing_chapter_versions"."origin" in ('auto', 'manual', 'restore')),
	CONSTRAINT "writing_chapter_versions_label_check" CHECK("writing_chapter_versions"."label" is null or length("writing_chapter_versions"."label") between 1 and 120),
	CONSTRAINT "writing_chapter_versions_document_check" CHECK("writing_chapter_versions"."document" is null or (json_valid("writing_chapter_versions"."document") AND json_type("writing_chapter_versions"."document") = 'object' AND length("writing_chapter_versions"."document") <= 4000000)),
	CONSTRAINT "writing_chapter_versions_text_check" CHECK(length("writing_chapter_versions"."text") <= 1000000),
	CONSTRAINT "writing_chapter_versions_preview_check" CHECK(length("writing_chapter_versions"."text_preview") <= 2000),
	CONSTRAINT "writing_chapter_versions_created_check" CHECK("writing_chapter_versions"."created_at" >= 0)
);
--> statement-breakpoint
CREATE INDEX `writing_chapter_versions_chapter_created_idx` ON `writing_chapter_versions` (`chapter_id`,"created_at" desc,"id" desc);--> statement-breakpoint
CREATE TABLE `writing_chapters` (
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
	CONSTRAINT "writing_chapters_title_check" CHECK(length("writing_chapters"."title") between 1 and 160),
	CONSTRAINT "writing_chapters_order_check" CHECK("writing_chapters"."order_index" >= 0),
	CONSTRAINT "writing_chapters_document_check" CHECK("writing_chapters"."document" is null or (json_valid("writing_chapters"."document") AND json_type("writing_chapters"."document") = 'object' AND length("writing_chapters"."document") <= 4000000)),
	CONSTRAINT "writing_chapters_text_check" CHECK(length("writing_chapters"."text") <= 1000000),
	CONSTRAINT "writing_chapters_word_count_check" CHECK("writing_chapters"."word_count" >= 0),
	CONSTRAINT "writing_chapters_timestamp_check" CHECK("writing_chapters"."created_at" >= 0 AND "writing_chapters"."updated_at" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `writing_chapters_world_order_uq` ON `writing_chapters` (`world_id`,`order_index`);--> statement-breakpoint
CREATE TABLE `writing_ideas` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`text` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "writing_ideas_status_check" CHECK("writing_ideas"."status" in ('open', 'resolved', 'archived')),
	CONSTRAINT "writing_ideas_text_check" CHECK(length("writing_ideas"."text") between 1 and 2000),
	CONSTRAINT "writing_ideas_timestamp_check" CHECK("writing_ideas"."created_at" >= 0 AND "writing_ideas"."updated_at" >= 0)
);
--> statement-breakpoint
CREATE INDEX `writing_ideas_world_status_updated_idx` ON `writing_ideas` (`world_id`,`status`,"updated_at" desc);