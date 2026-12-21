-- Migración 0015: nota única del capítulo.
--
-- Amplía `writing_chapters` con su nota única. Es aditivo: la columna admite
-- `NULL`, así que las filas existentes quedan sin nota sin reescribir la tabla
-- y sin tocar las notas al margen de `writing_margin_notes`. El límite replica
-- `WRITING_CHAPTER_NOTE_MAX_LENGTH` del contrato compartido.
--
-- Las claves foráneas se desactivan desde el runner, fuera de la transacción,
-- y se comprueban con `PRAGMA foreign_key_check` antes del commit. Este archivo
-- no contiene ningún `PRAGMA foreign_keys`.

ALTER TABLE `writing_chapters` ADD `author_note` text CONSTRAINT "writing_chapters_author_note_check" CHECK("writing_chapters"."author_note" is null or length("writing_chapters"."author_note") <= 2000);
