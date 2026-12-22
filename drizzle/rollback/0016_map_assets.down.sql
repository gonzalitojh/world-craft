-- Rollback de referencia de 0016_map_assets.
--
-- No se ejecuta automáticamente: el runner solo aplica migraciones hacia
-- delante y la vía segura es restaurar la copia previa a la migración. Este
-- archivo se conserva para recuperación manual y para probar el ciclo completo
-- sobre una base temporal.
--
-- Elimina el catálogo de assets del editor de mapas. No toca los assets
-- físicos, los mapas, los mundos ni el resto de tablas.

DROP TABLE IF EXISTS `map_assets`;--> statement-breakpoint
DELETE FROM `schema_migrations` WHERE `id` = '0016_map_assets';--> statement-breakpoint
PRAGMA user_version = 16;
