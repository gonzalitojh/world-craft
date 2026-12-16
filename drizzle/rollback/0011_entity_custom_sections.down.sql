-- Rollback de referencia de 0011_entity_custom_sections.
--
-- No se ejecuta automáticamente: el runner solo aplica migraciones hacia
-- delante y la vía segura es restaurar la copia previa a la migración. Este
-- archivo se conserva para recuperación manual y para probar el ciclo completo
-- sobre una base temporal.
--
-- Deshace solo las dos columnas propias de la ficha; no toca filas ni el resto
-- del esquema de `entities`.

ALTER TABLE `entities` DROP COLUMN `custom_fields`;--> statement-breakpoint
ALTER TABLE `entities` DROP COLUMN `custom_sections`;--> statement-breakpoint
DELETE FROM `schema_migrations` WHERE `id` = '0011_entity_custom_sections';--> statement-breakpoint
PRAGMA user_version = 11;--> statement-breakpoint
