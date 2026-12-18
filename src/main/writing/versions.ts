/**
 * Historial híbrido de versiones de capítulo.
 *
 * Reutiliza la política pura de `versions/policy.ts` para agrupar ráfagas de
 * autoguardado, podar automáticas por máximo y retención y limitar las
 * manuales. No abre transacciones: el servicio de escritura lo invoca dentro de
 * la suya, junto a la actualización del capítulo.
 *
 * Orígenes:
 * - `auto`: estado saliente guardado antes de un cambio real, como mucho uno
 *   por ráfaga de cinco minutos;
 * - `manual`: hito etiquetado por la persona usuaria, con tope de cincuenta;
 * - `restore`: estado saliente conservado antes de aplicar una restauración.
 *
 * La poda nunca borra manuales ni restauraciones, y protege la automática más
 * reciente aunque haya superado la retención.
 */
import {
  WRITING_VERSION_LABEL_MAX_LENGTH,
  WRITING_VERSION_LIST_LIMIT_DEFAULT,
  WRITING_VERSION_LIST_LIMIT_MAX,
  WRITING_VERSION_PREVIEW_MAX_LENGTH,
  type WritingChapterVersionSummary,
  type WritingVersionCreateResult,
  type WritingVersionOrigin,
  type WritingVersionRestoreResult,
} from '../../shared/contracts/writing';
import { generateUuidv7 } from '../db/ids';
import {
  canCreateManualVersion,
  selectExpiredVersionIds,
  shouldCreateAutoVersion,
} from '../versions/policy';
import type {
  ChapterRecord,
  ChapterVersionRecord,
  WritingRepository,
} from './repository';
import { countWords, truncateText } from './text';

/** Operaciones del repositorio que necesita el historial de versiones. */
export type WritingVersionRepository = Pick<
  WritingRepository,
  | 'listVersions'
  | 'listAllVersions'
  | 'findLatestVersion'
  | 'findVersion'
  | 'insertVersion'
  | 'deleteVersions'
  | 'updateChapterContent'
>;

/** Opciones del historial; el repositorio y el generador de IDs se inyectan. */
export interface WritingVersionsOptions {
  readonly repository: WritingVersionRepository;
  readonly generateId?: () => string;
}

/** Reglas y operaciones del historial de un capítulo. */
export interface WritingVersions {
  list(
    chapterId: string,
    limit?: number | undefined,
  ): readonly WritingChapterVersionSummary[];
  /** Guarda una manual con la etiqueta ya normalizada y exige el tope. */
  createManual(
    chapter: ChapterRecord,
    label: string,
    at: number,
  ): WritingVersionCreateResult;
  /** Guarda el estado saliente si la ráfaga lo permite; nunca para vacío. */
  recordAuto(chapter: ChapterRecord, at: number): void;
  /** Aplica una versión conservando antes el estado actual. */
  restore(
    chapter: ChapterRecord,
    versionId: string,
    at: number,
  ): WritingVersionRestoreResult;
}

/**
 * Normaliza la etiqueta manual: recorta y exige 1..máximo.
 *
 * Devuelve `null` en lugar de lanzar para que el servicio decida el error de
 * entrada (`WRITING_VERSION_LABEL_INVALID`).
 */
export function normalizeVersionLabel(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }

  const label = raw.trim();

  if (label.length === 0 || label.length > WRITING_VERSION_LABEL_MAX_LENGTH) {
    return null;
  }

  return label;
}

/** Crea el historial sobre el repositorio compartido del proceso principal. */
export function createWritingVersions(
  options: WritingVersionsOptions,
): WritingVersions {
  const repository = options.repository;
  const generateId = options.generateId ?? generateUuidv7;

  const snapshot = (
    chapter: ChapterRecord,
    origin: WritingVersionOrigin,
    label: string | null,
    at: number,
  ): ChapterVersionRecord => ({
    id: generateId(),
    chapterId: chapter.id,
    document: chapter.document,
    text: chapter.text,
    textPreview: truncateText(chapter.text, WRITING_VERSION_PREVIEW_MAX_LENGTH),
    origin,
    label,
    createdAt: at,
  });

  const prune = (chapterId: string, at: number): void => {
    const expired = selectExpiredVersionIds(
      repository.listAllVersions(chapterId),
      at,
    );

    repository.deleteVersions(expired);
  };

  return {
    list(chapterId, limit) {
      return repository
        .listVersions(chapterId, clampVersionLimit(limit))
        .map(toVersionSummary);
    },

    createManual(chapter, label, at) {
      const existing = repository.listAllVersions(chapter.id);

      if (!canCreateManualVersion(existing)) {
        return { created: false, reason: 'manual-limit' };
      }

      const record = snapshot(chapter, 'manual', label, at);

      repository.insertVersion(record);
      prune(chapter.id, at);

      return { created: true, version: toVersionSummary(record) };
    },

    recordAuto(chapter, at) {
      // Un capítulo vacío no tiene contenido que perder.
      if (chapter.document === null && chapter.text.length === 0) {
        return;
      }

      const latest = repository.findLatestVersion(chapter.id);

      if (!shouldCreateAutoVersion(latest, at)) {
        return;
      }

      repository.insertVersion(snapshot(chapter, 'auto', null, at));
      prune(chapter.id, at);
    },

    restore(chapter, versionId, at) {
      const version = repository.findVersion(chapter.id, versionId);

      if (version === null) {
        return { restored: false, reason: 'not-found' };
      }

      if (
        chapter.document === version.document &&
        chapter.text === version.text
      ) {
        return { restored: false, reason: 'unchanged' };
      }

      if (
        !repository.updateChapterContent(
          chapter.worldId,
          chapter.id,
          version.document,
          version.text,
          countWords(version.text),
          at,
        )
      ) {
        return { restored: false, reason: 'not-found' };
      }

      // El estado previo se conserva como versión de seguridad: restaurar
      // nunca destruye contenido de forma irreversible.
      repository.insertVersion(snapshot(chapter, 'restore', null, at));
      prune(chapter.id, at);

      return { restored: true };
    },
  };
}

function toVersionSummary(
  record: ChapterVersionRecord,
): WritingChapterVersionSummary {
  return {
    id: record.id,
    chapterId: record.chapterId,
    origin: record.origin,
    label: record.label,
    textPreview: record.textPreview,
    createdAt: record.createdAt,
  };
}

/** Acota el límite de la lista de versiones entre 1 y el máximo. */
function clampVersionLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return WRITING_VERSION_LIST_LIMIT_DEFAULT;
  }

  return Math.min(
    WRITING_VERSION_LIST_LIMIT_MAX,
    Math.max(1, Math.trunc(limit)),
  );
}
