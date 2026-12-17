-- Rollback de referencia de 0012_writing.
--
-- No se ejecuta automáticamente: el runner solo aplica migraciones hacia
-- delante y la vía segura es restaurar la copia previa a la migración. Este
-- archivo se conserva para recuperación manual y para probar el ciclo completo
-- sobre una base temporal.
--
-- Deshace las tres tablas de escritura y su registro en `schema_migrations`.
-- Los mundos no se tocan. Capítulos, versiones e ideas se pierden si se ejecuta
-- sobre datos reales; la copia previa los conserva.

DROP TABLE IF EXISTS `writing_chapter_versions`;--> statement-breakpoint
DROP TABLE IF EXISTS `writing_chapters`;--> statement-breakpoint
DROP TABLE IF EXISTS `writing_ideas`;--> statement-breakpoint
DELETE FROM `schema_migrations` WHERE `id` = '0012_writing';--> statement-breakpoint
PRAGMA user_version = 12;--> statement-breakpoint
