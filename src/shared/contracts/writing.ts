/**
 * Contrato compartido de la sección de escritura: libros, capítulos, versiones
 * e ideas.
 *
 * Es un módulo puro: no importa Electron, Node, Zod ni React. El proceso
 * principal valida la entrada con Zod, calcula el texto plano y el recuento de
 * palabras, y el preload comprueba la forma de las respuestas con estas guardas;
 * el renderer consume los tipos sin duplicar firmas.
 *
 * El contrato nunca transporta rutas de archivo ni SQL: solo identificadores,
 * el documento enriquecido, el texto plano derivado y metadatos. Las copias en
 * archivo viven en el proceso principal y se piden por operación, no por ruta.
 */
import {
  isEntityRichTextDocument,
  type EntityRichTextDocument,
} from './entities';
import type { IpcResult } from './result';

/** Longitud máxima del título de un capítulo. */
export const WRITING_CHAPTER_TITLE_MAX_LENGTH = 160;

/** Longitud máxima del texto plano de un capítulo. */
export const WRITING_CHAPTER_TEXT_MAX_LENGTH = 1_000_000;

/** Longitud máxima del documento JSON serializado de un capítulo. */
export const WRITING_CHAPTER_JSON_MAX_LENGTH = 4_000_000;

/** Longitud máxima de la vista previa de un capítulo en listas. */
export const WRITING_CHAPTER_PREVIEW_MAX_LENGTH = 280;

/** Longitud máxima del resumen breve de un capítulo. */
export const WRITING_CHAPTER_SUMMARY_MAX_LENGTH = 280;

/** Máximo de capítulos por mundo. */
export const WRITING_CHAPTERS_MAX_PER_WORLD = 1_000;

/** Direcciones admitidas al reordenar un capítulo. */
export const WRITING_CHAPTER_MOVE_DIRECTIONS = ['up', 'down'] as const;

export type WritingChapterMoveDirection =
  (typeof WRITING_CHAPTER_MOVE_DIRECTIONS)[number];

/** Longitud máxima del título de un libro. */
export const WRITING_BOOK_TITLE_MAX_LENGTH = 160;

/** Longitud máxima de la descripción corta de un libro. */
export const WRITING_BOOK_DESCRIPTION_MAX_LENGTH = 280;

/** Máximo de libros por mundo. */
export const WRITING_BOOKS_MAX_PER_WORLD = 100;

/** Direcciones admitidas al reordenar un libro. */
export const WRITING_BOOK_MOVE_DIRECTIONS = ['up', 'down'] as const;

export type WritingBookMoveDirection =
  (typeof WRITING_BOOK_MOVE_DIRECTIONS)[number];

/** Orígenes de una versión de capítulo. El texto visible se traduce en la UI. */
export const WRITING_VERSION_ORIGINS = ['auto', 'manual', 'restore'] as const;

export type WritingVersionOrigin = (typeof WRITING_VERSION_ORIGINS)[number];

/** Longitud máxima de la etiqueta manual de una versión. */
export const WRITING_VERSION_LABEL_MAX_LENGTH = 120;

/** Longitud máxima de la vista previa de texto plano de una versión. */
export const WRITING_VERSION_PREVIEW_MAX_LENGTH = 2_000;

/** Límite por defecto y máximo de la lista de versiones. */
export const WRITING_VERSION_LIST_LIMIT_DEFAULT = 100;
export const WRITING_VERSION_LIST_LIMIT_MAX = 200;

/**
 * Estados de una idea.
 *
 * `open` es una idea pendiente, `resolved` la da por cumplida y `archived` la
 * retira de la lista sin borrarla: una idea archivada siempre se puede
 * recuperar.
 */
export const WRITING_IDEA_STATUSES = ['open', 'resolved', 'archived'] as const;

export type WritingIdeaStatus = (typeof WRITING_IDEA_STATUSES)[number];

/** Longitud máxima del texto de una idea. */
export const WRITING_IDEA_TEXT_MAX_LENGTH = 2_000;

/** Máximo de ideas por mundo. */
export const WRITING_IDEAS_MAX_PER_WORLD = 1_000;

/**
 * Estados de la copia espejo en archivo de un capítulo guardado.
 *
 * `failed` no invalida el guardado: el contenido ya está en SQLite y el
 * siguiente guardado vuelve a intentar la copia.
 */
export const WRITING_BACKUP_STATES = ['saved', 'failed'] as const;

export type WritingBackupState = (typeof WRITING_BACKUP_STATES)[number];

/**
 * Resumen de un libro para listas y paneles.
 *
 * Los recuentos de capítulos y palabras se derivan de los capítulos del libro:
 * nunca los envía el cliente.
 */
export interface WritingBookSummary {
  readonly id: string;
  readonly worldId: string;
  readonly title: string;
  /** Descripción corta del libro; puede estar vacía. */
  readonly description: string;
  /** Posición contigua dentro del mundo; empieza en cero. */
  readonly orderIndex: number;
  readonly chapterCount: number;
  readonly wordCount: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/**
 * Libro completo para la cabecera de la vista de libro.
 *
 * Hoy comparte forma con el resumen: los capítulos se piden aparte con
 * `listChapters` para no duplicarlos en cada respuesta del libro.
 */
export type WritingBookDetail = WritingBookSummary;

/** Datos para listar los libros de un mundo. */
export interface WritingBookListInput {
  readonly worldId: string;
}

/**
 * Datos para crear un libro.
 *
 * Sin título, el servicio asigna uno por defecto; el libro nace vacío y al
 * final de la lista.
 */
export interface WritingBookCreateInput {
  readonly worldId: string;
  readonly title?: string | undefined;
  readonly description?: string | undefined;
}

/** Datos para renombrar un libro y, si se envía, cambiar su descripción. */
export interface WritingBookRenameInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly title: string;
  readonly description?: string | undefined;
}

/** Datos para subir o bajar un libro una posición. */
export interface WritingBookReorderInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly direction: WritingBookMoveDirection;
}

/** Datos para eliminar un libro; sus capítulos y versiones caen con él. */
export interface WritingBookRemoveInput {
  readonly worldId: string;
  readonly bookId: string;
}

/** Resultado de eliminar un libro. */
export interface WritingBookDeleteResult {
  readonly deleted: boolean;
}

/** Resumen de un capítulo para listas y paneles. */
export interface WritingChapterSummary {
  readonly id: string;
  readonly worldId: string;
  /** Libro al que pertenece el capítulo. */
  readonly bookId: string;
  readonly title: string;
  /** Resumen breve opcional; se normaliza en el proceso principal. */
  readonly summary?: string | undefined;
  /** Posición contigua dentro del libro; empieza en cero. */
  readonly orderIndex: number;
  readonly wordCount: number;
  /** Texto plano recortado; nunca el documento completo. */
  readonly textPreview: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Capítulo completo para el editor. */
export interface WritingChapterDetail extends WritingChapterSummary {
  readonly document: EntityRichTextDocument | null;
  /** Texto plano completo derivado del documento. */
  readonly text: string;
  /**
   * Estado de la copia espejo escrita al guardar; ausente en las lecturas o
   * cuando no hay carpeta de respaldos configurada.
   */
  readonly backup?: WritingBackupState | undefined;
}

/** Datos para listar los capítulos de un libro. */
export interface WritingChapterListInput {
  readonly worldId: string;
  readonly bookId: string;
}

/** Datos para leer un capítulo. */
export interface WritingChapterGetInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
}

/**
 * Datos para crear un capítulo.
 *
 * Sin título, el servicio asigna uno por defecto; el capítulo nace vacío y al
 * final de la lista del libro.
 */
export interface WritingChapterCreateInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly title?: string | undefined;
}

/** Datos para renombrar un capítulo. */
export interface WritingChapterRenameInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
  readonly title: string;
}

/** Datos para subir o bajar un capítulo una posición dentro de su libro. */
export interface WritingChapterReorderInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
  readonly direction: WritingChapterMoveDirection;
}

/** Datos para eliminar un capítulo; sus versiones caen con él. */
export interface WritingChapterRemoveInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
}

/**
 * Datos para guardar el contenido de un capítulo.
 *
 * El renderer envía el documento y el proceso principal deriva el texto plano,
 * el recuento y la vista previa: nunca se confía en el texto del cliente.
 */
export interface WritingChapterSaveInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
  readonly document: EntityRichTextDocument | null;
  /** Resumen breve opcional; se normaliza en el proceso principal. */
  readonly summary?: string | undefined;
}

/** Resultado de eliminar un capítulo. */
export interface WritingChapterDeleteResult {
  readonly deleted: boolean;
}

/** Metadatos de una versión de capítulo para el historial. */
export interface WritingChapterVersionSummary {
  readonly id: string;
  readonly chapterId: string;
  readonly origin: WritingVersionOrigin;
  readonly label: string | null;
  /** Texto plano recortado; nunca el documento completo. */
  readonly textPreview: string;
  readonly createdAt: number;
}

/** Datos para listar el historial de un capítulo. */
export interface WritingVersionListInput {
  readonly worldId: string;
  readonly chapterId: string;
  readonly limit?: number | undefined;
}

/** Datos para guardar una versión manual. */
export interface WritingVersionCreateInput {
  readonly worldId: string;
  readonly chapterId: string;
  readonly label: string;
}

/** Resultado de guardar una versión manual. */
export type WritingVersionCreateResult =
  | {
      readonly created: true;
      readonly version: WritingChapterVersionSummary;
    }
  | {
      readonly created: false;
      readonly reason: 'not-found' | 'manual-limit';
    };

/** Datos para restaurar una versión concreta. */
export interface WritingVersionRestoreInput {
  readonly worldId: string;
  readonly chapterId: string;
  readonly versionId: string;
}

/** Resultado de restaurar una versión. */
export type WritingVersionRestoreResult =
  | { readonly restored: true }
  | { readonly restored: false; readonly reason: 'not-found' | 'unchanged' };

/** Idea suelta capturada durante la escritura. */
export interface WritingIdea {
  readonly id: string;
  readonly worldId: string;
  readonly text: string;
  readonly status: WritingIdeaStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Datos para listar ideas; sin estado se devuelven todas. */
export interface WritingIdeaListInput {
  readonly worldId: string;
  readonly status?: WritingIdeaStatus | undefined;
}

/** Datos para crear una idea. */
export interface WritingIdeaCreateInput {
  readonly worldId: string;
  readonly text: string;
}

/** Datos para editar el texto de una idea. */
export interface WritingIdeaUpdateInput {
  readonly worldId: string;
  readonly ideaId: string;
  readonly text: string;
}

/** Datos para marcar el estado de una idea. */
export interface WritingIdeaSetStatusInput {
  readonly worldId: string;
  readonly ideaId: string;
  readonly status: WritingIdeaStatus;
}

/** Datos para eliminar una idea. */
export interface WritingIdeaRemoveInput {
  readonly worldId: string;
  readonly ideaId: string;
}

/** Resultado de eliminar una idea. */
export interface WritingIdeaRemoveResult {
  readonly removed: boolean;
}

/**
 * API tipada de escritura expuesta por el preload.
 *
 * Declara todas las operaciones para que preload y renderer compartan las
 * mismas firmas: nunca se abre un `invoke` genérico (ADR 0004).
 */
export interface WorldCraftWritingApi {
  readonly listBooks: (
    input: WritingBookListInput,
  ) => Promise<IpcResult<readonly WritingBookSummary[]>>;
  readonly createBook: (
    input: WritingBookCreateInput,
  ) => Promise<IpcResult<WritingBookDetail>>;
  readonly renameBook: (
    input: WritingBookRenameInput,
  ) => Promise<IpcResult<WritingBookDetail | null>>;
  readonly reorderBook: (
    input: WritingBookReorderInput,
  ) => Promise<IpcResult<readonly WritingBookSummary[]>>;
  readonly removeBook: (
    input: WritingBookRemoveInput,
  ) => Promise<IpcResult<WritingBookDeleteResult>>;
  readonly listChapters: (
    input: WritingChapterListInput,
  ) => Promise<IpcResult<readonly WritingChapterSummary[]>>;
  readonly getChapter: (
    input: WritingChapterGetInput,
  ) => Promise<IpcResult<WritingChapterDetail | null>>;
  readonly createChapter: (
    input: WritingChapterCreateInput,
  ) => Promise<IpcResult<WritingChapterDetail>>;
  readonly renameChapter: (
    input: WritingChapterRenameInput,
  ) => Promise<IpcResult<WritingChapterDetail | null>>;
  readonly reorderChapter: (
    input: WritingChapterReorderInput,
  ) => Promise<IpcResult<readonly WritingChapterSummary[]>>;
  readonly removeChapter: (
    input: WritingChapterRemoveInput,
  ) => Promise<IpcResult<WritingChapterDeleteResult>>;
  readonly saveChapter: (
    input: WritingChapterSaveInput,
  ) => Promise<IpcResult<WritingChapterDetail | null>>;
  readonly listVersions: (
    input: WritingVersionListInput,
  ) => Promise<IpcResult<readonly WritingChapterVersionSummary[]>>;
  readonly createVersion: (
    input: WritingVersionCreateInput,
  ) => Promise<IpcResult<WritingVersionCreateResult>>;
  readonly restoreVersion: (
    input: WritingVersionRestoreInput,
  ) => Promise<IpcResult<WritingVersionRestoreResult>>;
  readonly listIdeas: (
    input: WritingIdeaListInput,
  ) => Promise<IpcResult<readonly WritingIdea[]>>;
  readonly createIdea: (
    input: WritingIdeaCreateInput,
  ) => Promise<IpcResult<WritingIdea>>;
  readonly updateIdea: (
    input: WritingIdeaUpdateInput,
  ) => Promise<IpcResult<WritingIdea | null>>;
  readonly setIdeaStatus: (
    input: WritingIdeaSetStatusInput,
  ) => Promise<IpcResult<WritingIdea | null>>;
  readonly removeIdea: (
    input: WritingIdeaRemoveInput,
  ) => Promise<IpcResult<WritingIdeaRemoveResult>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Indica si un valor es una dirección de reordenación admitida. */
export function isWritingChapterMoveDirection(
  value: unknown,
): value is WritingChapterMoveDirection {
  return (
    typeof value === 'string' &&
    (WRITING_CHAPTER_MOVE_DIRECTIONS as readonly string[]).includes(value)
  );
}

/** Indica si un valor es una dirección de reordenación de libro admitida. */
export function isWritingBookMoveDirection(
  value: unknown,
): value is WritingBookMoveDirection {
  return (
    typeof value === 'string' &&
    (WRITING_BOOK_MOVE_DIRECTIONS as readonly string[]).includes(value)
  );
}

/** Indica si un valor es un estado de la copia espejo admitido. */
export function isWritingBackupState(
  value: unknown,
): value is WritingBackupState {
  return (
    typeof value === 'string' &&
    (WRITING_BACKUP_STATES as readonly string[]).includes(value)
  );
}

/** Comprueba la forma de un resumen de libro. */
export function isWritingBookSummary(
  value: unknown,
): value is WritingBookSummary {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.worldId) &&
    typeof value.title === 'string' &&
    value.title.length <= WRITING_BOOK_TITLE_MAX_LENGTH &&
    typeof value.description === 'string' &&
    value.description.length <= WRITING_BOOK_DESCRIPTION_MAX_LENGTH &&
    isNonNegativeInteger(value.orderIndex) &&
    isNonNegativeInteger(value.chapterCount) &&
    isNonNegativeInteger(value.wordCount) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

/** Comprueba la forma de un libro completo. */
export function isWritingBookDetail(
  value: unknown,
): value is WritingBookDetail {
  return isWritingBookSummary(value);
}

/** Comprueba la forma de una lista de libros. */
export function isWritingBookList(
  value: unknown,
): value is readonly WritingBookSummary[] {
  return Array.isArray(value) && value.every(isWritingBookSummary);
}

/** Comprueba la forma del resultado de eliminar un libro. */
export function isWritingBookDeleteResult(
  value: unknown,
): value is WritingBookDeleteResult {
  return isRecord(value) && typeof value.deleted === 'boolean';
}

/** Comprueba la forma de un resumen de capítulo. */
export function isWritingChapterSummary(
  value: unknown,
): value is WritingChapterSummary {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.worldId) &&
    isNonEmptyString(value.bookId) &&
    typeof value.title === 'string' &&
    value.title.length <= WRITING_CHAPTER_TITLE_MAX_LENGTH &&
    (value.summary === undefined ||
      (typeof value.summary === 'string' &&
        value.summary.length <= WRITING_CHAPTER_SUMMARY_MAX_LENGTH)) &&
    isNonNegativeInteger(value.orderIndex) &&
    isNonNegativeInteger(value.wordCount) &&
    typeof value.textPreview === 'string' &&
    value.textPreview.length <= WRITING_CHAPTER_PREVIEW_MAX_LENGTH &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

/** Comprueba la forma de un capítulo completo. */
export function isWritingChapterDetail(
  value: unknown,
): value is WritingChapterDetail {
  if (!isWritingChapterSummary(value)) {
    return false;
  }

  const candidate = value as unknown as Record<string, unknown>;

  return (
    (candidate.document === null ||
      isEntityRichTextDocument(candidate.document)) &&
    typeof candidate.text === 'string' &&
    candidate.text.length <= WRITING_CHAPTER_TEXT_MAX_LENGTH &&
    (candidate.backup === undefined || isWritingBackupState(candidate.backup))
  );
}

/** Comprueba la forma de una lista de capítulos. */
export function isWritingChapterList(
  value: unknown,
): value is readonly WritingChapterSummary[] {
  return Array.isArray(value) && value.every(isWritingChapterSummary);
}

/** Comprueba la forma del resultado de eliminar un capítulo. */
export function isWritingChapterDeleteResult(
  value: unknown,
): value is WritingChapterDeleteResult {
  return isRecord(value) && typeof value.deleted === 'boolean';
}

/** Indica si un valor es un origen de versión admitido. */
export function isWritingVersionOrigin(
  value: unknown,
): value is WritingVersionOrigin {
  return (
    typeof value === 'string' &&
    (WRITING_VERSION_ORIGINS as readonly string[]).includes(value)
  );
}

/** Comprueba la forma de los metadatos de una versión. */
export function isWritingChapterVersionSummary(
  value: unknown,
): value is WritingChapterVersionSummary {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.chapterId) &&
    isWritingVersionOrigin(value.origin) &&
    (value.label === null ||
      (typeof value.label === 'string' &&
        value.label.length <= WRITING_VERSION_LABEL_MAX_LENGTH)) &&
    typeof value.textPreview === 'string' &&
    value.textPreview.length <= WRITING_VERSION_PREVIEW_MAX_LENGTH &&
    isTimestamp(value.createdAt)
  );
}

/** Comprueba la forma de la lista de versiones. */
export function isWritingChapterVersionList(
  value: unknown,
): value is readonly WritingChapterVersionSummary[] {
  return Array.isArray(value) && value.every(isWritingChapterVersionSummary);
}

/** Comprueba la forma del resultado de guardar una versión. */
export function isWritingVersionCreateResult(
  value: unknown,
): value is WritingVersionCreateResult {
  if (!isRecord(value) || typeof value.created !== 'boolean') {
    return false;
  }

  if (value.created) {
    return isWritingChapterVersionSummary(value.version);
  }

  return value.reason === 'not-found' || value.reason === 'manual-limit';
}

/** Comprueba la forma del resultado de restaurar una versión. */
export function isWritingVersionRestoreResult(
  value: unknown,
): value is WritingVersionRestoreResult {
  if (!isRecord(value) || typeof value.restored !== 'boolean') {
    return false;
  }

  if (value.restored) {
    return true;
  }

  return value.reason === 'not-found' || value.reason === 'unchanged';
}

/** Indica si un valor es un estado de idea admitido. */
export function isWritingIdeaStatus(
  value: unknown,
): value is WritingIdeaStatus {
  return (
    typeof value === 'string' &&
    (WRITING_IDEA_STATUSES as readonly string[]).includes(value)
  );
}

/** Comprueba la forma de una idea. */
export function isWritingIdea(value: unknown): value is WritingIdea {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.worldId) &&
    typeof value.text === 'string' &&
    value.text.length <= WRITING_IDEA_TEXT_MAX_LENGTH &&
    isWritingIdeaStatus(value.status) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

/** Comprueba la forma de una lista de ideas. */
export function isWritingIdeaList(
  value: unknown,
): value is readonly WritingIdea[] {
  return Array.isArray(value) && value.every(isWritingIdea);
}

/** Comprueba la forma del resultado de eliminar una idea. */
export function isWritingIdeaRemoveResult(
  value: unknown,
): value is WritingIdeaRemoveResult {
  return isRecord(value) && typeof value.removed === 'boolean';
}
