/**
 * Servicio de dominio de la sección de escritura.
 *
 * Orquesta capítulos, versiones e ideas sobre el repositorio: normaliza
 * títulos, textos y etiquetas, aplica los límites del contrato, mantiene el
 * orden contiguo desde cero y serializa el documento enriquecido con su texto
 * plano y recuento de palabras.
 * No conoce Electron ni IPC: recibe la base compartida, la carpeta opcional de
 * respaldos, el reloj y el generador de IDs, y agrupa cada mutación en una
 * transacción de SQLite. Tras confirmar el guardado escribe la copia espejo en
 * archivo; un fallo de esa copia no deshace el contenido ya guardado.
 *
 * Política de errores:
 * - Entrada inválida (título, documento, texto, estado de idea o etiqueta de
 *   versión, y mundo ausente o borrado en las escrituras): `WritingInputError`,
 *   que el handler traduce a `INVALID_INPUT`.
 * - Resultados de dominio (capítulo o idea inexistente): `null`, lista vacía o
 *   `{ deleted: false }` / `{ removed: false }`, sin lanzar.
 * - Las lecturas de un mundo inexistente o borrado devuelven lista vacía o
 *   `null`, y un documento heredado corrupto se lee como `document: null`
 *   conservando el texto plano y el recuento guardados.
 */
import type { EntityRichTextDocument } from '../../shared/contracts/entities';
import {
  isWritingIdeaStatus,
  WRITING_CHAPTERS_MAX_PER_WORLD,
  WRITING_CHAPTER_JSON_MAX_LENGTH,
  WRITING_CHAPTER_PREVIEW_MAX_LENGTH,
  WRITING_CHAPTER_TEXT_MAX_LENGTH,
  WRITING_CHAPTER_TITLE_MAX_LENGTH,
  WRITING_IDEAS_MAX_PER_WORLD,
  WRITING_IDEA_TEXT_MAX_LENGTH,
  WRITING_VERSION_LABEL_MAX_LENGTH,
  WRITING_VERSION_LIST_LIMIT_DEFAULT,
  WRITING_VERSION_LIST_LIMIT_MAX,
  WRITING_VERSION_PREVIEW_MAX_LENGTH,
  type WritingBackupState,
  type WritingChapterCreateInput,
  type WritingChapterDeleteResult,
  type WritingChapterDetail,
  type WritingChapterGetInput,
  type WritingChapterListInput,
  type WritingChapterRemoveInput,
  type WritingChapterRenameInput,
  type WritingChapterReorderInput,
  type WritingChapterSaveInput,
  type WritingChapterSummary,
  type WritingChapterVersionSummary,
  type WritingIdea,
  type WritingIdeaCreateInput,
  type WritingIdeaListInput,
  type WritingIdeaRemoveInput,
  type WritingIdeaRemoveResult,
  type WritingIdeaSetStatusInput,
  type WritingIdeaStatus,
  type WritingIdeaUpdateInput,
  type WritingVersionCreateInput,
  type WritingVersionCreateResult,
  type WritingVersionListInput,
  type WritingVersionRestoreInput,
  type WritingVersionRestoreResult,
} from '../../shared/contracts/writing';
import { MANUAL_VERSION_MAX } from '../../shared/contracts/versions';
import {
  entityDescriptionDocumentSchema,
  extractEntityDescriptionText,
} from '../../shared/entities/description';
import type { WorldCraftDatabase } from '../db/client';
import type { SqliteDatabase } from '../db/connection';
import { generateUuidv7 } from '../db/ids';
import {
  createWritingBackup,
  type WritingBackup,
  type WritingChapterMirrorSource,
} from './backup';
import {
  createWritingRepository,
  type ChapterRecord,
  type ChapterVersionRecord,
  type IdeaRecord,
} from './repository';

/** Códigos estables de entrada rechazada. */
export type WritingInputErrorCode =
  | 'WRITING_WORLD_NOT_FOUND'
  | 'WRITING_CHAPTER_TITLE_INVALID'
  | 'WRITING_CHAPTER_LIMIT_REACHED'
  | 'WRITING_DOCUMENT_INVALID'
  | 'WRITING_IDEA_TEXT_INVALID'
  | 'WRITING_IDEA_LIMIT_REACHED'
  | 'WRITING_IDEA_STATUS_INVALID'
  | 'WRITING_VERSION_LABEL_INVALID';

/**
 * Entrada de escritura rechazada por una regla de dominio.
 *
 * El handler IPC la traduce a `INVALID_INPUT`; los resultados de dominio
 * (capítulo o idea inexistente) viajan como `null` o listas vacías y no como
 * excepciones. El mensaje nunca incluye el contenido del documento.
 */
export class WritingInputError extends Error {
  readonly code: WritingInputErrorCode;

  constructor(code: WritingInputErrorCode) {
    super(`Entrada de escritura rechazada: ${code}`);
    this.name = 'WritingInputError';
    this.code = code;
  }
}

/** Servicio público de escritura. */
export interface WritingService {
  listChapters(
    input: WritingChapterListInput,
  ): readonly WritingChapterSummary[];
  getChapter(input: WritingChapterGetInput): WritingChapterDetail | null;
  createChapter(input: WritingChapterCreateInput): WritingChapterDetail;
  renameChapter(input: WritingChapterRenameInput): WritingChapterDetail | null;
  reorderChapter(
    input: WritingChapterReorderInput,
  ): readonly WritingChapterSummary[];
  removeChapter(input: WritingChapterRemoveInput): WritingChapterDeleteResult;
  saveChapter(input: WritingChapterSaveInput): WritingChapterDetail | null;
  listVersions(
    input: WritingVersionListInput,
  ): readonly WritingChapterVersionSummary[];
  createVersion(input: WritingVersionCreateInput): WritingVersionCreateResult;
  restoreVersion(
    input: WritingVersionRestoreInput,
  ): WritingVersionRestoreResult;
  listIdeas(input: WritingIdeaListInput): readonly WritingIdea[];
  createIdea(input: WritingIdeaCreateInput): WritingIdea;
  updateIdea(input: WritingIdeaUpdateInput): WritingIdea | null;
  setIdeaStatus(input: WritingIdeaSetStatusInput): WritingIdea | null;
  removeIdea(input: WritingIdeaRemoveInput): WritingIdeaRemoveResult;
}

/** Opciones del servicio; todas las dependencias externas se inyectan. */
export interface WritingServiceOptions {
  readonly database: WorldCraftDatabase;
  /** Conexión subyacente para agrupar cada mutación. */
  readonly sqlite: SqliteDatabase;
  /** Carpeta de la copia espejo en archivo; sin ella no se copia. */
  readonly backupsDir?: string | undefined;
  /** Copias fechadas por capítulo; por defecto, la retención del módulo. */
  readonly backupRetentionMax?: number | undefined;
  readonly now?: () => number;
  readonly generateId?: () => string;
}

/** Crea el servicio sobre la base compartida del proceso principal. */
export function createWritingService(
  options: WritingServiceOptions,
): WritingService {
  const repository = createWritingRepository(options.database);
  const now = options.now ?? Date.now;
  const generateId = options.generateId ?? generateUuidv7;
  // Drizzle usa la misma conexión de better-sqlite3: una transacción nativa
  // agrupa las lecturas de recuento y las escrituras de orden sin otra capa.
  const write = <T>(operation: () => T): T =>
    options.sqlite.transaction(operation)();

  // La copia espejo es independiente de la base: si falla, el guardado ya
  // confirmado se mantiene y solo se informa del estado de la copia.
  const backups: WritingBackup | null =
    options.backupsDir === undefined
      ? null
      : createWritingBackup({
          backupsDir: options.backupsDir,
          retentionMax: options.backupRetentionMax,
        });

  const mirrorSource = (
    chapter: WritingChapterDetail,
    savedAt = chapter.updatedAt,
  ): WritingChapterMirrorSource => ({
    id: chapter.id,
    worldId: chapter.worldId,
    title: chapter.title,
    document: chapter.document,
    text: chapter.text,
    savedAt,
  });

  const mirrorChapter = (
    chapter: WritingChapterDetail,
    milestone: boolean,
    savedAt?: number,
  ): WritingBackupState | undefined => {
    if (backups === null) {
      return undefined;
    }

    const source = mirrorSource(chapter, savedAt);

    return milestone
      ? backups.writeMilestone(source)
      : backups.writeLatest(source);
  };

  const worldAlive = (worldId: string): boolean => {
    const state = repository.worldState(worldId);

    return state !== null && state.deletedAt === null;
  };

  /**
   * Exige un mundo vivo antes de escribir.
   *
   * Las lecturas de un mundo borrado devuelven vacío, pero una mutación sobre
   * él es una entrada inválida: el usuario no puede crear capítulos en un mundo
   * que ya no ve.
   */
  const requireWorldAlive = (worldId: string): void => {
    if (!worldAlive(worldId)) {
      throw new WritingInputError('WRITING_WORLD_NOT_FOUND');
    }
  };

  return {
    listChapters(input) {
      if (!worldAlive(input.worldId)) {
        return [];
      }

      return repository.listChapters(input.worldId).map(toChapterSummary);
    },

    getChapter(input) {
      if (!worldAlive(input.worldId)) {
        return null;
      }

      const record = repository.findChapter(input.worldId, input.chapterId);

      return record === null ? null : toChapterDetail(record);
    },

    createChapter(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        if (
          repository.countChapters(input.worldId) >=
          WRITING_CHAPTERS_MAX_PER_WORLD
        ) {
          throw new WritingInputError('WRITING_CHAPTER_LIMIT_REACHED');
        }

        // El capítulo nace al final: el orden siempre es contiguo desde cero.
        const orderIndex =
          (repository.maxChapterOrder(input.worldId) ?? -1) + 1;
        const title =
          input.title === undefined
            ? `Capítulo ${orderIndex + 1}`
            : normalizeChapterTitle(input.title);
        const record: ChapterRecord = {
          id: generateId(),
          worldId: input.worldId,
          title,
          orderIndex,
          document: null,
          text: '',
          wordCount: 0,
          createdAt: at,
          updatedAt: at,
        };

        repository.insertChapter(record);

        return toChapterDetail(record);
      });
    },

    renameChapter(input) {
      const at = now();

      const renamed = write((): WritingChapterDetail | null => {
        requireWorldAlive(input.worldId);

        const existing = repository.findChapter(input.worldId, input.chapterId);

        if (existing === null) {
          return null;
        }

        const updated: ChapterRecord = {
          ...existing,
          title: normalizeChapterTitle(input.title),
          updatedAt: at,
        };

        repository.updateChapter(updated);

        return toChapterDetail(updated);
      });

      if (renamed !== null) {
        // El espejo guarda también el título: se refresca al renombrar.
        mirrorChapter(renamed, false);
      }

      return renamed;
    },

    reorderChapter(input) {
      return write(() => {
        requireWorldAlive(input.worldId);

        const chapters = repository.listChapters(input.worldId);

        // Una dirección desconocida o un capítulo ausente no rompen la lista:
        // se devuelve el orden actual sin tocar la base.
        if (input.direction !== 'up' && input.direction !== 'down') {
          return chapters.map(toChapterSummary);
        }

        const index = chapters.findIndex(
          (chapter) => chapter.id === input.chapterId,
        );
        const targetIndex = input.direction === 'up' ? index - 1 : index + 1;
        const chapter = chapters[index];
        const neighbor = chapters[targetIndex];

        if (chapter === undefined || neighbor === undefined) {
          return chapters.map(toChapterSummary);
        }

        // El índice único (world_id, order_index) no permite dos filas en la
        // misma posición: el capítulo pasa por una posición temporal libre
        // (máximo + 1) antes de intercambiarse con su vecino.
        const temporary = (repository.maxChapterOrder(input.worldId) ?? -1) + 1;

        repository.updateChapterOrder(input.worldId, chapter.id, temporary);
        repository.updateChapterOrder(
          input.worldId,
          neighbor.id,
          chapter.orderIndex,
        );
        repository.updateChapterOrder(
          input.worldId,
          chapter.id,
          neighbor.orderIndex,
        );

        return repository.listChapters(input.worldId).map(toChapterSummary);
      });
    },

    removeChapter(input) {
      return write(() => {
        requireWorldAlive(input.worldId);

        const existing = repository.findChapter(input.worldId, input.chapterId);

        if (
          existing === null ||
          !repository.deleteChapter(input.worldId, input.chapterId)
        ) {
          return { deleted: false };
        }

        // Renumera en ASCENDENTE por posición (0..n-1): además del hueco del
        // capítulo borrado, corrige cualquier hueco heredado. Como cada destino
        // es menor o igual que la posición actual y el hueco previo ya está
        // libre, nunca choca con el índice único (world_id, order_index).
        repository.listChapters(input.worldId).forEach((chapter, index) => {
          if (chapter.orderIndex !== index) {
            repository.updateChapterOrder(input.worldId, chapter.id, index);
          }
        });

        return { deleted: true };
      });
    },

    saveChapter(input) {
      const at = now();

      const saved = write((): WritingChapterDetail | null => {
        requireWorldAlive(input.worldId);

        const existing = repository.findChapter(input.worldId, input.chapterId);

        if (existing === null) {
          return null;
        }

        const content = normalizeChapterContent(input.document);

        if (
          !repository.updateChapterContent(
            input.worldId,
            input.chapterId,
            content.document,
            content.text,
            content.wordCount,
            at,
          )
        ) {
          return null;
        }

        const updated = repository.findChapter(input.worldId, input.chapterId);

        return updated === null ? null : toChapterDetail(updated);
      });

      if (saved === null) {
        return null;
      }

      // La copia se escribe después de confirmar la transacción: si falla, el
      // capítulo sigue guardado y el estado `failed` lo informa.
      const backup = mirrorChapter(saved, false);

      return backup === undefined ? saved : { ...saved, backup };
    },

    listVersions(input) {
      if (!worldAlive(input.worldId)) {
        return [];
      }

      const chapter = repository.findChapter(input.worldId, input.chapterId);

      if (chapter === null) {
        return [];
      }

      return repository
        .listVersions(input.chapterId, clampVersionLimit(input.limit))
        .map(toVersionSummary);
    },

    createVersion(input) {
      const at = now();

      const result = write((): WritingVersionCreateResult => {
        requireWorldAlive(input.worldId);

        const chapter = repository.findChapter(input.worldId, input.chapterId);

        if (chapter === null) {
          return { created: false, reason: 'not-found' };
        }

        if (
          repository.countManualVersions(input.chapterId) >= MANUAL_VERSION_MAX
        ) {
          return { created: false, reason: 'manual-limit' };
        }

        const record: ChapterVersionRecord = {
          id: generateId(),
          chapterId: input.chapterId,
          document: chapter.document,
          text: chapter.text,
          textPreview: truncateText(
            chapter.text,
            WRITING_VERSION_PREVIEW_MAX_LENGTH,
          ),
          origin: 'manual',
          label: normalizeVersionLabel(input.label),
          createdAt: at,
        };

        repository.insertVersion(record);

        return { created: true, version: toVersionSummary(record) };
      });

      if (result.created && backups !== null) {
        // Hito manual: además del último espejo se conserva una copia fechada
        // con retención. Un fallo no invalida la versión ya guardada.
        const chapter = repository.findChapter(input.worldId, input.chapterId);

        if (chapter !== null) {
          mirrorChapter(toChapterDetail(chapter), true, at);
        }
      }

      return result;
    },

    restoreVersion(input) {
      const at = now();

      const result = write((): WritingVersionRestoreResult => {
        requireWorldAlive(input.worldId);

        const chapter = repository.findChapter(input.worldId, input.chapterId);

        if (chapter === null) {
          return { restored: false, reason: 'not-found' };
        }

        const version = repository.findVersion(
          input.chapterId,
          input.versionId,
        );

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
            input.worldId,
            input.chapterId,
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
        repository.insertVersion({
          id: generateId(),
          chapterId: input.chapterId,
          document: chapter.document,
          text: chapter.text,
          textPreview: truncateText(
            chapter.text,
            WRITING_VERSION_PREVIEW_MAX_LENGTH,
          ),
          origin: 'restore',
          label: null,
          createdAt: at,
        });

        return { restored: true };
      });

      if (result.restored) {
        // El contenido restaurado es el nuevo estado: el espejo se refresca.
        const updated = repository.findChapter(input.worldId, input.chapterId);

        if (updated !== null) {
          mirrorChapter(toChapterDetail(updated), false);
        }
      }

      return result;
    },

    listIdeas(input) {
      if (!worldAlive(input.worldId)) {
        return [];
      }

      // El estado llega del renderer: se comprueba igual que al cambiarlo para
      // no devolver una lista vacía silenciosa ante un valor desconocido.
      const status =
        input.status === undefined
          ? undefined
          : normalizeIdeaStatus(input.status);

      return repository.listIdeas(input.worldId, status).map(toIdea);
    },

    createIdea(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        const text = normalizeIdeaText(input.text);

        if (
          repository.countIdeas(input.worldId) >= WRITING_IDEAS_MAX_PER_WORLD
        ) {
          throw new WritingInputError('WRITING_IDEA_LIMIT_REACHED');
        }

        const record: IdeaRecord = {
          id: generateId(),
          worldId: input.worldId,
          text,
          status: 'open',
          createdAt: at,
          updatedAt: at,
        };

        repository.insertIdea(record);

        return toIdea(record);
      });
    },

    updateIdea(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        const existing = repository.findIdea(input.worldId, input.ideaId);

        if (existing === null) {
          return null;
        }

        const text = normalizeIdeaText(input.text);

        if (!repository.updateIdea(input.worldId, input.ideaId, text, at)) {
          return null;
        }

        return toIdea({ ...existing, text, updatedAt: at });
      });
    },

    setIdeaStatus(input) {
      const at = now();

      return write(() => {
        requireWorldAlive(input.worldId);

        const existing = repository.findIdea(input.worldId, input.ideaId);

        if (existing === null) {
          return null;
        }

        const status = normalizeIdeaStatus(input.status);

        if (
          !repository.updateIdeaStatus(input.worldId, input.ideaId, status, at)
        ) {
          return null;
        }

        return toIdea({ ...existing, status, updatedAt: at });
      });
    },

    removeIdea(input) {
      return write(() => {
        requireWorldAlive(input.worldId);

        return { removed: repository.deleteIdea(input.worldId, input.ideaId) };
      });
    },
  };
}

/**
 * Servicio de sustitución cuando la base no está disponible (modo seguro).
 *
 * Cualquier llamada lanza y el router la convierte en `INTERNAL_ERROR`; la
 * interfaz muestra un estado de error en lugar de datos inventados.
 */
export function createUnavailableWritingService(): WritingService {
  const unavailable = (): never => {
    throw new Error('La escritura no está disponible en modo seguro.');
  };

  return {
    listChapters: unavailable,
    getChapter: unavailable,
    createChapter: unavailable,
    renameChapter: unavailable,
    reorderChapter: unavailable,
    removeChapter: unavailable,
    saveChapter: unavailable,
    listVersions: unavailable,
    createVersion: unavailable,
    restoreVersion: unavailable,
    listIdeas: unavailable,
    createIdea: unavailable,
    updateIdea: unavailable,
    setIdeaStatus: unavailable,
    removeIdea: unavailable,
  };
}

/** Contenido del capítulo ya validado y listo para la fila. */
interface NormalizedChapterContent {
  readonly document: string | null;
  readonly text: string;
  readonly wordCount: number;
}

/**
 * Normaliza el título: recorta, colapsa espacios y exige 1..máximo.
 *
 * El mismo criterio vale al crear y al renombrar; solo la creación sin título
 * usa el valor por defecto.
 */
function normalizeChapterTitle(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_CHAPTER_TITLE_INVALID');
  }

  const title = raw.trim().replace(/\s+/g, ' ');

  if (title.length === 0 || title.length > WRITING_CHAPTER_TITLE_MAX_LENGTH) {
    throw new WritingInputError('WRITING_CHAPTER_TITLE_INVALID');
  }

  return title;
}

/** Normaliza la etiqueta manual de una versión: recorta y exige 1..máximo. */
function normalizeVersionLabel(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_VERSION_LABEL_INVALID');
  }

  const label = raw.trim();

  if (label.length === 0 || label.length > WRITING_VERSION_LABEL_MAX_LENGTH) {
    throw new WritingInputError('WRITING_VERSION_LABEL_INVALID');
  }

  return label;
}

/** Normaliza una idea: saltos CRLF/CR a LF y recorta extremos. */
function normalizeIdeaText(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new WritingInputError('WRITING_IDEA_TEXT_INVALID');
  }

  const text = raw.replace(/\r\n?/g, '\n').trim();

  if (text.length === 0 || text.length > WRITING_IDEA_TEXT_MAX_LENGTH) {
    throw new WritingInputError('WRITING_IDEA_TEXT_INVALID');
  }

  return text;
}

/** Comprueba en tiempo de ejecución un estado de idea recibido por IPC. */
function normalizeIdeaStatus(raw: unknown): WritingIdeaStatus {
  if (!isWritingIdeaStatus(raw)) {
    throw new WritingInputError('WRITING_IDEA_STATUS_INVALID');
  }

  return raw;
}

/**
 * Valida el documento de un capítulo y deriva texto plano y recuento.
 *
 * Usa el esquema de documento de descripción, no la validación de ficha: los
 * límites de escritura (1 MB de texto, 4 MB de JSON) son más amplios que los de
 * una descripción. Un documento vacío se guarda como `NULL` para no conservar
 * párrafos sin texto visible.
 *
 * Nota: el esquema compartido conserva cotas internas de la ficha (cada nodo de
 * texto hasta 50 000 caracteres y 2 000 bloques). Son más estrictas que el
 * límite de 1 MB del capítulo y se aceptan aquí: un párrafo único de ese tamaño
 * no es un caso de uso real del editor, y relajar el esquema afectaría también
 * a las descripciones de fichas.
 */
function normalizeChapterContent(
  raw: EntityRichTextDocument | null,
): NormalizedChapterContent {
  if (raw === null) {
    return { document: null, text: '', wordCount: 0 };
  }

  const parsed = entityDescriptionDocumentSchema.safeParse(raw);

  if (!parsed.success) {
    throw new WritingInputError('WRITING_DOCUMENT_INVALID');
  }

  const document = parsed.data;
  const json = JSON.stringify(document);

  if (json.length > WRITING_CHAPTER_JSON_MAX_LENGTH) {
    throw new WritingInputError('WRITING_DOCUMENT_INVALID');
  }

  const text = extractEntityDescriptionText(document);

  if (text.length > WRITING_CHAPTER_TEXT_MAX_LENGTH) {
    throw new WritingInputError('WRITING_DOCUMENT_INVALID');
  }

  if (text.trim().length === 0) {
    return { document: null, text: '', wordCount: 0 };
  }

  return { document: json, text, wordCount: countWords(text) };
}

/**
 * Palabras separadas por espacios en blanco; texto vacío cuenta cero.
 *
 * El texto plano de las listas incluye el marcador del ítem (`•` o `1.`), que
 * no es una palabra del autor y se descarta al contar.
 */
function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0 && !isListMarker(token)).length;
}

function isListMarker(token: string): boolean {
  return token === '•' || /^\d+\.$/.test(token);
}

/**
 * Lee el documento guardado con tolerancia a datos heredados.
 *
 * Si el JSON no parsea o no cumple el esquema se devuelve `null`, pero el texto
 * plano y el recuento guardados siguen viajando en el detalle: nunca se lanza al
 * leer una fila antigua o corrupta.
 */
function readChapterDocument(
  raw: string | null,
): EntityRichTextDocument | null {
  if (raw === null) {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }

  const result = entityDescriptionDocumentSchema.safeParse(parsed);

  return result.success ? result.data : null;
}

function toChapterSummary(record: ChapterRecord): WritingChapterSummary {
  return {
    id: record.id,
    worldId: record.worldId,
    title: record.title,
    orderIndex: record.orderIndex,
    wordCount: record.wordCount,
    textPreview: truncateText(record.text, WRITING_CHAPTER_PREVIEW_MAX_LENGTH),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/** Recorta un texto sin partir un par sustituto (emoji). */
function truncateText(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }

  const last = text.charCodeAt(max - 1);
  const isHighSurrogate = last >= 0xd800 && last <= 0xdbff;

  return text.slice(0, isHighSurrogate ? max - 1 : max);
}

function toChapterDetail(record: ChapterRecord): WritingChapterDetail {
  return {
    ...toChapterSummary(record),
    document: readChapterDocument(record.document),
    text: record.text,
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

function toIdea(record: IdeaRecord): WritingIdea {
  return {
    id: record.id,
    worldId: record.worldId,
    text: record.text,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
