/**
 * Contrato compartido de la sección de escritura: libros, capítulos, versiones,
 * ideas, notas al margen y léxico.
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

/** Longitud máxima de la nota de autor de un capítulo. */
export const WRITING_CHAPTER_NOTE_MAX_LENGTH = 2_000;

/** Máximo de capítulos por mundo. */
export const WRITING_CHAPTERS_MAX_PER_WORLD = 1_000;

/** Direcciones admitidas al reordenar un capítulo. */
export const WRITING_CHAPTER_MOVE_DIRECTIONS = ['up', 'down'] as const;

export type WritingChapterMoveDirection =
  (typeof WRITING_CHAPTER_MOVE_DIRECTIONS)[number];

/** Estados de un capítulo. El texto visible se traduce en la interfaz. */
export const WRITING_CHAPTER_STATUSES = ['draft', 'in-review', 'done'] as const;

export type WritingChapterStatus = (typeof WRITING_CHAPTER_STATUSES)[number];

/** Estado inicial de un capítulo nuevo. */
export const WRITING_CHAPTER_STATUS_DEFAULT: WritingChapterStatus = 'draft';

/** Máximo de separadores de escena por capítulo. */
export const WRITING_SEPARATORS_MAX_PER_CHAPTER = 100;

/** Longitud máxima del texto de una nota al margen. */
export const WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH = 2_000;

/** Máximo de notas al margen por capítulo. */
export const WRITING_MARGIN_NOTES_MAX_PER_CHAPTER = 200;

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

/** Categorías del léxico. El texto visible se traduce en la UI. */
export const WRITING_LEXICON_CATEGORIES = [
  'proper-noun',
  'place',
  'term',
  'other',
] as const;

export type WritingLexiconCategory =
  (typeof WRITING_LEXICON_CATEGORIES)[number];

/** Categoría por defecto de una entrada de léxico. */
export const WRITING_LEXICON_CATEGORY_DEFAULT: WritingLexiconCategory = 'other';

/** Longitud máxima del término de una entrada de léxico. */
export const WRITING_LEXICON_TERM_MAX_LENGTH = 120;

/** Máximo de entradas de léxico por mundo. */
export const WRITING_LEXICON_TERMS_MAX_PER_WORLD = 5_000;

/**
 * Formatos de exportación admitidos. El texto visible se traduce en la UI.
 *
 * `markdown` y `text` viajan como el manuscrito ya serializado; `docx`, `epub` y
 * `pdf` viajan como un manifiesto JSON UTF-8 del libro que el proceso principal
 * valida. Solo `docx` y `epub` se empaquetan en un ZIP: el PDF se genera en el
 * proceso principal a partir del HTML/XHTML serializado.
 */
export const WRITING_EXPORT_FORMATS = [
  'markdown',
  'text',
  'docx',
  'epub',
  'pdf',
] as const;

export type WritingExportFormat = (typeof WRITING_EXPORT_FORMATS)[number];

/** Longitud máxima del nombre sugerido de una exportación, sin extensión. */
export const WRITING_EXPORT_FILE_NAME_MAX_LENGTH = 120;

/**
 * Tamaño máximo del contenido exportado: 8 MiB.
 *
 * En `markdown` y `text` son bytes de texto UTF-8; en `docx`, `epub` y `pdf` son
 * los bytes UTF-8 del manifiesto JSON del libro antes de empaquetarse o
 * imprimirse.
 */
export const WRITING_EXPORT_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Entrada del canal `writing:export`.
 *
 * El renderer aporta el formato, un nombre sugerido **sin extensión ni rutas**
 * y los bytes ya serializados. El proceso principal abre el diálogo nativo,
 * sanea el nombre, valida el contenido, escribe y devuelve solo el basename.
 */
export interface WritingExportInput {
  readonly format: WritingExportFormat;
  /** Nombre visible sin extensión ni separadores; el main lo sanea. */
  readonly suggestedName: string;
  readonly content: Uint8Array;
}

/** Resultado de exportar el manuscrito a un archivo local. */
export type WritingExportResult =
  | { readonly status: 'saved'; readonly fileName: string }
  | { readonly status: 'cancelled' };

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
  /** Estado del capítulo; ausente equivale a borrador. */
  readonly status?: WritingChapterStatus | undefined;
  /** Separadores de escena anclados a bloques del documento. */
  readonly separators?: readonly WritingSceneSeparator[] | undefined;
  /** Notas al margen del capítulo. */
  readonly marginNotes?: readonly WritingMarginNote[] | undefined;
  /**
   * Nota de autor única del capítulo; `null` o ausente equivale a sin nota.
   * No comparte datos con las notas al margen.
   */
  readonly authorNote?: string | null | undefined;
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

/**
 * Separador de escena anclado a un bloque del documento.
 *
 * `blockIndex` es el índice del bloque dentro del documento (entero mayor o
 * igual que cero). Es solo metadato del capítulo: no altera el texto guardado.
 */
export interface WritingSceneSeparator {
  readonly id: string;
  readonly blockIndex: number;
}

/** Datos para cambiar el estado de un capítulo. */
export interface WritingChapterSetStatusInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
  readonly status: WritingChapterStatus;
}

/** Datos para guardar los separadores de escena de un capítulo. */
export interface WritingChapterSetSeparatorsInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
  readonly separators: readonly WritingSceneSeparator[];
}

/**
 * Datos para guardar la nota de autor única de un capítulo.
 *
 * El proceso principal normaliza los saltos de línea, recorta extremos y
 * guarda la cadena vacía como `null`: una nota vacía borra la anterior.
 */
export interface WritingChapterNoteInput {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
  /** Nota del capítulo; acotada por `WRITING_CHAPTER_NOTE_MAX_LENGTH`. */
  readonly note: string | null;
}

/** Resultado de eliminar un capítulo. */
export interface WritingChapterDeleteResult {
  readonly deleted: boolean;
}

/**
 * Nota al margen de un capítulo.
 *
 * No repite `chapterId`: el capítulo viaja en los inputs de cada operación.
 */
export interface WritingMarginNote {
  readonly id: string;
  readonly text: string;
  readonly resolved: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Datos para listar las notas al margen de un capítulo. */
export interface WritingMarginNoteListInput {
  readonly worldId: string;
  readonly chapterId: string;
}

/** Datos para crear una nota al margen. */
export interface WritingMarginNoteCreateInput {
  readonly worldId: string;
  readonly chapterId: string;
  readonly text: string;
}

/**
 * Datos para editar el texto o resolver una nota al margen.
 *
 * Sin `text` ni `resolved` no hay cambios: el servicio rechaza la
 * actualización vacía.
 */
export interface WritingMarginNoteUpdateInput {
  readonly worldId: string;
  readonly chapterId: string;
  readonly noteId: string;
  readonly text?: string | undefined;
  readonly resolved?: boolean | undefined;
}

/** Datos para eliminar una nota al margen. */
export interface WritingMarginNoteRemoveInput {
  readonly worldId: string;
  readonly chapterId: string;
  readonly noteId: string;
}

/** Resultado de eliminar una nota al margen. */
export interface WritingMarginNoteRemoveResult {
  readonly removed: boolean;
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
 * Entrada del léxico del mundo: nombres propios, lugares y términos.
 *
 * No repite `worldId`: el mundo viaja en los inputs de cada operación.
 */
export interface WritingLexiconEntry {
  readonly id: string;
  readonly term: string;
  readonly category: WritingLexiconCategory;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Datos para listar el léxico; sin categoría se devuelven todas. */
export interface WritingLexiconListInput {
  readonly worldId: string;
  readonly category?: WritingLexiconCategory | undefined;
}

/** Datos para crear una entrada de léxico. */
export interface WritingLexiconCreateInput {
  readonly worldId: string;
  readonly term: string;
  readonly category?: WritingLexiconCategory | undefined;
}

/**
 * Datos para editar el término o la categoría de una entrada de léxico.
 *
 * Sin `term` ni `category` no hay cambios: el servicio rechaza la
 * actualización vacía.
 */
export interface WritingLexiconUpdateInput {
  readonly worldId: string;
  readonly entryId: string;
  readonly term?: string | undefined;
  readonly category?: WritingLexiconCategory | undefined;
}

/** Datos para eliminar una entrada de léxico. */
export interface WritingLexiconRemoveInput {
  readonly worldId: string;
  readonly entryId: string;
}

/** Resultado de eliminar una entrada de léxico. */
export interface WritingLexiconRemoveResult {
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
  readonly setChapterStatus: (
    input: WritingChapterSetStatusInput,
  ) => Promise<IpcResult<WritingChapterDetail | null>>;
  readonly setChapterSeparators: (
    input: WritingChapterSetSeparatorsInput,
  ) => Promise<IpcResult<WritingChapterDetail | null>>;
  readonly setChapterNote: (
    input: WritingChapterNoteInput,
  ) => Promise<IpcResult<WritingChapterDetail | null>>;
  readonly listMarginNotes: (
    input: WritingMarginNoteListInput,
  ) => Promise<IpcResult<readonly WritingMarginNote[]>>;
  readonly createMarginNote: (
    input: WritingMarginNoteCreateInput,
  ) => Promise<IpcResult<WritingMarginNote>>;
  readonly updateMarginNote: (
    input: WritingMarginNoteUpdateInput,
  ) => Promise<IpcResult<WritingMarginNote | null>>;
  readonly removeMarginNote: (
    input: WritingMarginNoteRemoveInput,
  ) => Promise<IpcResult<WritingMarginNoteRemoveResult>>;
  readonly listLexicon: (
    input: WritingLexiconListInput,
  ) => Promise<IpcResult<readonly WritingLexiconEntry[]>>;
  readonly createLexiconEntry: (
    input: WritingLexiconCreateInput,
  ) => Promise<IpcResult<WritingLexiconEntry>>;
  readonly updateLexiconEntry: (
    input: WritingLexiconUpdateInput,
  ) => Promise<IpcResult<WritingLexiconEntry | null>>;
  readonly removeLexiconEntry: (
    input: WritingLexiconRemoveInput,
  ) => Promise<IpcResult<WritingLexiconRemoveResult>>;
  readonly export: (
    input: WritingExportInput,
  ) => Promise<IpcResult<WritingExportResult>>;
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

/** Indica si un valor es un estado de capítulo admitido. */
export function isWritingChapterStatus(
  value: unknown,
): value is WritingChapterStatus {
  return (
    typeof value === 'string' &&
    (WRITING_CHAPTER_STATUSES as readonly string[]).includes(value)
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
    (candidate.backup === undefined ||
      isWritingBackupState(candidate.backup)) &&
    (candidate.status === undefined ||
      isWritingChapterStatus(candidate.status)) &&
    (candidate.separators === undefined ||
      isWritingSceneSeparatorList(candidate.separators)) &&
    (candidate.marginNotes === undefined ||
      isWritingMarginNoteList(candidate.marginNotes)) &&
    (candidate.authorNote === undefined ||
      candidate.authorNote === null ||
      (typeof candidate.authorNote === 'string' &&
        candidate.authorNote.length <= WRITING_CHAPTER_NOTE_MAX_LENGTH))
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

/** Comprueba la forma de un separador de escena. */
export function isWritingSceneSeparator(
  value: unknown,
): value is WritingSceneSeparator {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonNegativeInteger(value.blockIndex)
  );
}

/** Comprueba la forma de la lista de separadores de un capítulo. */
export function isWritingSceneSeparatorList(
  value: unknown,
): value is readonly WritingSceneSeparator[] {
  return (
    Array.isArray(value) &&
    value.length <= WRITING_SEPARATORS_MAX_PER_CHAPTER &&
    value.every(isWritingSceneSeparator)
  );
}

/** Comprueba la forma de una nota al margen. */
export function isWritingMarginNote(
  value: unknown,
): value is WritingMarginNote {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.text) &&
    value.text.length <= WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH &&
    typeof value.resolved === 'boolean' &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

/** Comprueba la forma de la lista de notas al margen de un capítulo. */
export function isWritingMarginNoteList(
  value: unknown,
): value is readonly WritingMarginNote[] {
  return (
    Array.isArray(value) &&
    value.length <= WRITING_MARGIN_NOTES_MAX_PER_CHAPTER &&
    value.every(isWritingMarginNote)
  );
}

/** Comprueba la forma del resultado de eliminar una nota al margen. */
export function isWritingMarginNoteRemoveResult(
  value: unknown,
): value is WritingMarginNoteRemoveResult {
  return isRecord(value) && typeof value.removed === 'boolean';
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

/** Indica si un valor es una categoría de léxico admitida. */
export function isWritingLexiconCategory(
  value: unknown,
): value is WritingLexiconCategory {
  return (
    typeof value === 'string' &&
    (WRITING_LEXICON_CATEGORIES as readonly string[]).includes(value)
  );
}

/** Comprueba la forma de una entrada de léxico. */
export function isWritingLexiconEntry(
  value: unknown,
): value is WritingLexiconEntry {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.term) &&
    value.term.length <= WRITING_LEXICON_TERM_MAX_LENGTH &&
    isWritingLexiconCategory(value.category) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

/** Comprueba la forma de la lista de léxico. */
export function isWritingLexiconEntryList(
  value: unknown,
): value is readonly WritingLexiconEntry[] {
  return (
    Array.isArray(value) &&
    value.length <= WRITING_LEXICON_TERMS_MAX_PER_WORLD &&
    value.every(isWritingLexiconEntry)
  );
}

/** Comprueba la forma del resultado de eliminar una entrada de léxico. */
export function isWritingLexiconRemoveResult(
  value: unknown,
): value is WritingLexiconRemoveResult {
  return isRecord(value) && typeof value.removed === 'boolean';
}

/** Indica si un valor es un formato de exportación admitido. */
export function isWritingExportFormat(
  value: unknown,
): value is WritingExportFormat {
  return (
    typeof value === 'string' &&
    (WRITING_EXPORT_FORMATS as readonly string[]).includes(value)
  );
}

/**
 * Comprueba el resultado de exportación.
 *
 * Un nombre guardado debe ser un basename corto, nunca una ruta: si llega una
 * respuesta manipulada o de otra versión, se descarta en lugar de propagarse
 * como éxito.
 */
export function isWritingExportResult(
  value: unknown,
): value is WritingExportResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status === 'saved') {
    return (
      typeof value.fileName === 'string' &&
      value.fileName.length > 0 &&
      value.fileName.length <= 255 &&
      !value.fileName.includes('/') &&
      !value.fileName.includes('\\')
    );
  }

  return value.status === 'cancelled';
}
