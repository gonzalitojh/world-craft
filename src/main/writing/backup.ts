/**
 * Copia espejo en archivo de los capítulos de escritura.
 *
 * Es una segunda copia independiente de SQLite: por cada capítulo se mantiene
 * un JSON recuperable con el contenido guardado y su hash SHA-256, más copias
 * con marca de tiempo en hitos manuales. La escritura es atómica (archivo
 * temporal en la misma carpeta y rename) para que un fallo nunca destruya la
 * copia anterior, y la retención acota las copias fechadas.
 *
 * No conoce Electron ni la base: recibe la carpeta ya resuelta y solo toca el
 * sistema de archivos. Un fallo de escritura se devuelve como estado `failed`;
 * el llamador decide cómo informarlo sin perder el contenido de SQLite.
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import {
  isEntityRichTextDocument,
  type EntityRichTextDocument,
} from '../../shared/contracts/entities';
import type { WritingBackupState } from '../../shared/contracts/writing';

/** Copias con marca de tiempo conservadas por capítulo. */
export const WRITING_BACKUP_RETENTION_MAX = 5;

/** Extensión de los espejos; el temporal usa otra para no confundirse. */
const MIRROR_EXTENSION = '.json';
const TEMP_EXTENSION = '.tmp';

/**
 * Identificadores que se usan tal cual como nombre de archivo.
 *
 * Solo los UUID del dominio se usan literalmente; cualquier otro valor se
 * reduce a su hash para que un id heredado o manipulado no pueda salir de la
 * carpeta de respaldos ni chocar con un nombre reservado del sistema.
 */
const SAFE_FILE_STEM =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Contenido de un capítulo que se copia al espejo. */
export interface WritingChapterMirrorSource {
  readonly id: string;
  readonly worldId: string;
  readonly title: string;
  readonly document: EntityRichTextDocument | null;
  readonly text: string;
  /** Momento del guardado que representa la copia. */
  readonly savedAt: number;
}

/** Espejo en archivo: el contenido del capítulo con su hash de integridad. */
export interface WritingChapterMirror extends WritingChapterMirrorSource {
  /** SHA-256 hexadecimal del contenido. */
  readonly hash: string;
}

/** API de la copia espejo de escritura. */
export interface WritingBackup {
  /** Escribe o reemplaza el último espejo del capítulo. */
  writeLatest(source: WritingChapterMirrorSource): WritingBackupState;
  /** Escribe una copia con marca de tiempo y aplica la retención. */
  writeMilestone(source: WritingChapterMirrorSource): WritingBackupState;
  /** Lee el último espejo; `null` si falta, no parsea o el hash no coincide. */
  readLatest(chapterId: string): WritingChapterMirror | null;
}

/** Opciones de la copia espejo; la carpeta llega ya validada. */
export interface WritingBackupOptions {
  readonly backupsDir: string;
  /** Copias fechadas por capítulo; se acota a un mínimo de una. */
  readonly retentionMax?: number | undefined;
}

/** Crea la copia espejo sobre la carpeta dedicada del usuario. */
export function createWritingBackup(
  options: WritingBackupOptions,
): WritingBackup {
  const backupsDir = options.backupsDir;
  const retentionMax = Math.max(
    1,
    Math.trunc(options.retentionMax ?? WRITING_BACKUP_RETENTION_MAX),
  );

  const write = (
    source: WritingChapterMirrorSource,
    milestone: boolean,
  ): WritingBackupState => {
    try {
      mkdirSync(backupsDir, { recursive: true });

      const mirror = toMirror(source);
      const content = serializeMirror(mirror);
      const stem = chapterFileStem(source.id);

      writeFileAtomic(join(backupsDir, `${stem}${MIRROR_EXTENSION}`), content);

      if (milestone) {
        writeFileAtomic(
          join(backupsDir, `${stem}.${source.savedAt}${MIRROR_EXTENSION}`),
          content,
        );
        pruneMilestones(backupsDir, stem, retentionMax);
      }

      return 'saved';
    } catch {
      // El contenido de SQLite ya está a salvo; el estado avisa del fallo y el
      // siguiente guardado vuelve a intentarlo.
      return 'failed';
    }
  };

  return {
    writeLatest: (source) => write(source, false),
    writeMilestone: (source) => write(source, true),
    readLatest: (chapterId) => readLatestMirror(backupsDir, chapterId),
  };
}

/** SHA-256 hexadecimal del contenido, estable ante el orden de claves. */
export function computeMirrorHash(source: WritingChapterMirrorSource): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        source.id,
        source.worldId,
        source.title,
        source.document,
        source.text,
        source.savedAt,
      ]),
      'utf8',
    )
    .digest('hex');
}

function toMirror(source: WritingChapterMirrorSource): WritingChapterMirror {
  return { ...source, hash: computeMirrorHash(source) };
}

function serializeMirror(mirror: WritingChapterMirror): string {
  return `${JSON.stringify(mirror, null, 2)}\n`;
}

/**
 * Escribe el archivo pasando por un temporal y un rename.
 *
 * El rename es la única operación que sustituye el destino: si algo falla
 * antes, el espejo anterior sigue intacto y el temporal se borra.
 */
function writeFileAtomic(file: string, content: string): void {
  const tempFile = `${file}.${randomUUID()}${TEMP_EXTENSION}`;
  let descriptor: number | null = null;

  try {
    descriptor = openSync(tempFile, 'wx');
    writeFileSync(descriptor, content, 'utf8');
    // El contenido debe estar en disco antes de que el rename retire el
    // espejo anterior.
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = null;
    renameSync(tempFile, file);
  } catch (error) {
    if (descriptor !== null) {
      try {
        closeSync(descriptor);
      } catch {
        // El error original es el que importa.
      }
    }

    try {
      rmSync(tempFile, { force: true });
    } catch {
      // Un temporal que no se puede borrar no oculta el fallo original.
    }

    throw error;
  }
}

function readLatestMirror(
  backupsDir: string,
  chapterId: string,
): WritingChapterMirror | null {
  let raw: string;

  try {
    raw = readFileSync(
      join(backupsDir, `${chapterFileStem(chapterId)}${MIRROR_EXTENSION}`),
      'utf8',
    );
  } catch {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }

  if (!isMirror(parsed)) {
    return null;
  }

  const { hash, ...source } = parsed;

  return computeMirrorHash(source) === hash ? parsed : null;
}

/** Comprueba la forma mínima de un espejo leído del disco. */
function isMirror(value: unknown): value is WritingChapterMirror {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const candidate = value as Record<string, unknown>;

  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.worldId === 'string' &&
    candidate.worldId.length > 0 &&
    typeof candidate.title === 'string' &&
    (candidate.document === null ||
      isEntityRichTextDocument(candidate.document)) &&
    typeof candidate.text === 'string' &&
    typeof candidate.savedAt === 'number' &&
    Number.isFinite(candidate.savedAt) &&
    candidate.savedAt >= 0 &&
    typeof candidate.hash === 'string' &&
    /^[0-9a-f]{64}$/.test(candidate.hash)
  );
}

/** Nombre de archivo seguro: el id admitido tal cual o su hash. */
function chapterFileStem(chapterId: string): string {
  return SAFE_FILE_STEM.test(chapterId)
    ? chapterId
    : createHash('sha256').update(chapterId, 'utf8').digest('hex');
}

/**
 * Elimina las copias fechadas más antiguas por encima de la retención.
 *
 * Es limpieza best-effort: un fallo al borrar no invalida la copia recién
 * escrita ni el espejo último, que nunca se toca aquí.
 */
function pruneMilestones(
  backupsDir: string,
  stem: string,
  retentionMax: number,
): void {
  try {
    const prefix = `${stem}.`;
    const milestones = readdirSync(backupsDir)
      .filter(
        (name) => name.startsWith(prefix) && name.endsWith(MIRROR_EXTENSION),
      )
      .map((name) => ({
        name,
        stamp: name.slice(prefix.length, -MIRROR_EXTENSION.length),
      }))
      .filter((entry) => /^\d+$/.test(entry.stamp))
      .map((entry) => ({ name: entry.name, timestamp: Number(entry.stamp) }))
      .sort((left, right) => right.timestamp - left.timestamp);

    for (const entry of milestones.slice(retentionMax)) {
      rmSync(join(backupsDir, entry.name), { force: true });
    }
  } catch {
    // La retención es limpieza: quedarse con copias de más no rompe nada.
  }
}
