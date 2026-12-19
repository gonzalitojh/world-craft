/**
 * Exportación del manuscrito de escritura a un archivo local (#396).
 *
 * El renderer envía el formato (Markdown o texto), un nombre sugerido y los
 * bytes ya serializados. Este servicio valida el contenido **antes** de abrir
 * el diálogo, sanea el nombre, pide la ruta al sistema, escribe de forma
 * atómica (temporal + renombrado) y devuelve solo el basename. Las rutas
 * absolutas no salen del proceso principal.
 *
 * El contenido debe ser texto UTF-8 no vacío dentro del tope del contrato: la
 * exportación solo escribe lo que el serializador puro produce, y un documento
 * vacío o binario se rechaza antes de tocar el disco.
 */
import { randomBytes } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { dialog, type BrowserWindow, type SaveDialogOptions } from 'electron';

import {
  WRITING_EXPORT_FILE_NAME_MAX_LENGTH,
  WRITING_EXPORT_MAX_BYTES,
  isWritingExportFormat,
  type WritingExportFormat,
  type WritingExportInput,
  type WritingExportResult,
} from '../../shared/contracts/writing';
import { messages } from '../messages/es';
import { sanitizeWindowsFileName } from '../transfer/dialogs';

/** Extensiones canónicas por formato. */
export const WRITING_EXPORT_EXTENSIONS: Readonly<
  Record<WritingExportFormat, string>
> = Object.freeze({
  markdown: 'md',
  text: 'txt',
});

/** Nombre de reserva si el sugerido queda vacío tras el saneado. */
export const WRITING_FILE_NAME_FALLBACK = 'manuscrito';

/** Códigos estables de fallo de exportación. */
export type WritingExportErrorCode =
  | 'WRITING_EXPORT_INVALID_INPUT'
  | 'WRITING_EXPORT_WRITE_FAILED'
  | 'WRITING_EXPORT_UNAVAILABLE';

/** Error controlado, sin rutas ni detalles internos en el mensaje. */
export class WritingExportError extends Error {
  readonly code: WritingExportErrorCode;

  constructor(
    code: WritingExportErrorCode,
    options?: { readonly cause?: unknown },
  ) {
    super('No se pudo exportar el manuscrito.', options);
    this.name = 'WritingExportError';
    this.code = code;
  }
}

/** Indica si un error de exportación es de entrada inválida. */
export function isWritingExportInputError(error: unknown): boolean {
  return (
    error instanceof WritingExportError &&
    error.code === 'WRITING_EXPORT_INVALID_INPUT'
  );
}

/** Filtro de un diálogo nativo. */
export interface WritingDialogFilter {
  readonly name: string;
  readonly extensions: readonly string[];
}

/** Opciones mínimas de un diálogo de guardado. */
export interface WritingSaveDialogOptions {
  readonly title: string;
  readonly defaultPath: string;
  readonly filters: readonly WritingDialogFilter[];
}

/** Resultado de un diálogo de guardado. */
export interface WritingSaveDialogResult {
  readonly canceled: boolean;
  /** Ruta elegida; ausente o vacía equivale a cancelar. */
  readonly filePath?: string;
}

/** Puerto de diálogos nativos de la exportación. */
export interface WritingExportDialogPorts {
  showSaveDialog(
    options: WritingSaveDialogOptions,
  ): Promise<WritingSaveDialogResult>;
}

/** Puerto de escritura inyectable; permite probar la atomicidad. */
export interface WritingExportFileSystem {
  writeFile(filePath: string, content: Uint8Array): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(filePath: string): Promise<void>;
}

/** Servicio de exportación. */
export interface WritingExportService {
  export(input: WritingExportInput): Promise<WritingExportResult>;
}

/** Opciones del servicio; el diálogo, el destino y el sistema se inyectan. */
export interface WritingExportServiceOptions {
  readonly showSaveDialog: (
    options: WritingSaveDialogOptions,
  ) => Promise<WritingSaveDialogResult>;
  /** Carpeta inicial del diálogo; nunca se devuelve al renderer. */
  readonly documentsDir: string;
  readonly fs?: Partial<WritingExportFileSystem>;
  readonly randomToken?: () => string;
}

/**
 * Comprueba que los bytes son texto UTF-8 válido.
 *
 * El serializador del renderer siempre produce UTF-8; un contenido binario o
 * truncado indica una llamada manipulada y se rechaza antes del diálogo.
 */
export function isUtf8TextContent(content: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(content);

    return true;
  } catch {
    return false;
  }
}

/**
 * Valida la entrada antes de tocar el disco.
 *
 * Lanza `WritingExportError('WRITING_EXPORT_INVALID_INPUT')` si el formato, el
 * nombre, el tamaño o el contenido no son admisibles. El nombre debe viajar
 * sin rutas ni caracteres de control; la extensión la pone el proceso
 * principal.
 */
export function assertValidWritingExportInput(
  input: unknown,
): asserts input is WritingExportInput {
  if (typeof input !== 'object' || input === null) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  const candidate = input as {
    readonly format?: unknown;
    readonly suggestedName?: unknown;
    readonly content?: unknown;
  };

  if (!isWritingExportFormat(candidate.format)) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  if (typeof candidate.suggestedName !== 'string') {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  const suggestedName = candidate.suggestedName.trim();

  if (
    suggestedName.length < 1 ||
    suggestedName.length > WRITING_EXPORT_FILE_NAME_MAX_LENGTH ||
    /[\p{Cc}]/u.test(suggestedName) ||
    suggestedName.includes('/') ||
    suggestedName.includes('\\')
  ) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  if (!(candidate.content instanceof Uint8Array)) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  const content = candidate.content;

  if (
    content.byteLength < 1 ||
    content.byteLength > WRITING_EXPORT_MAX_BYTES ||
    !isUtf8TextContent(content)
  ) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }
}

/**
 * Compone el nombre por defecto de la exportación con su extensión.
 *
 * Se descarta una extensión final conocida (`.md`, `.markdown`, `.txt`,
 * `.text`) por si llega en el nombre sugerido y se sanea para Windows: nunca
 * se devuelve una ruta.
 */
export function buildWritingExportFileName(
  format: WritingExportFormat,
  suggestedName: string,
): string {
  const withoutExtension = suggestedName
    .trim()
    .replace(/\.(md|markdown|txt|text)$/i, '');
  const safe = sanitizeWindowsFileName(
    withoutExtension,
    WRITING_FILE_NAME_FALLBACK,
  );

  return `${safe}.${WRITING_EXPORT_EXTENSIONS[format]}`;
}

/** Añade la extensión del formato si la ruta elegida no la lleva. */
export function ensureWritingExportExtension(
  format: WritingExportFormat,
  filePath: string,
): string {
  const suffix = `.${WRITING_EXPORT_EXTENSIONS[format]}`;

  return filePath.toLowerCase().endsWith(suffix)
    ? filePath
    : `${filePath}${suffix}`;
}

/** Filtros del diálogo de exportación por formato. */
export function writingExportDialogFilters(
  format: WritingExportFormat,
): readonly WritingDialogFilter[] {
  return [
    {
      name: messages.writing.exportFilterNames[format],
      extensions: [WRITING_EXPORT_EXTENSIONS[format]],
    },
  ];
}

/** Título del diálogo de exportación. */
export const WRITING_EXPORT_DIALOG_TITLE = messages.writing.exportDialogTitle;

/**
 * Crea el servicio real.
 *
 * `documentsDir` debe ser una ruta absoluta utilizable; si no, el servicio
 * queda inerte con un error controlado (el diálogo no se abre).
 */
export function createWritingExportService(
  options: WritingExportServiceOptions,
): WritingExportService {
  if (
    typeof options.documentsDir !== 'string' ||
    options.documentsDir.trim().length === 0 ||
    options.documentsDir.includes('\0')
  ) {
    throw new WritingExportError('WRITING_EXPORT_UNAVAILABLE');
  }

  const fs: WritingExportFileSystem = {
    writeFile: (filePath, content) =>
      writeFile(filePath, content, { mode: 0o600 }),
    rename: (from, to) => rename(from, to),
    remove: (filePath) => rm(filePath, { force: true }),
    ...options.fs,
  };
  const randomToken =
    options.randomToken ?? (() => randomBytes(6).toString('hex'));
  const documentsDir = options.documentsDir;

  return {
    async export(input: WritingExportInput): Promise<WritingExportResult> {
      assertValidWritingExportInput(input);

      const fileName = buildWritingExportFileName(
        input.format,
        input.suggestedName,
      );
      const result = await options.showSaveDialog({
        title: WRITING_EXPORT_DIALOG_TITLE,
        defaultPath: join(documentsDir, fileName),
        filters: writingExportDialogFilters(input.format),
      });

      if (
        result.canceled ||
        result.filePath === undefined ||
        result.filePath.trim().length === 0
      ) {
        return { status: 'cancelled' };
      }

      const targetPath = ensureWritingExportExtension(
        input.format,
        result.filePath,
      );
      const temporaryPath = `${targetPath}.${randomToken()}.tmp`;

      try {
        await fs.writeFile(temporaryPath, input.content);
        await fs.rename(temporaryPath, targetPath);
      } catch {
        try {
          await fs.remove(temporaryPath);
        } catch {
          // La limpieza no debe ocultar el fallo original.
        }

        throw new WritingExportError('WRITING_EXPORT_WRITE_FAILED');
      }

      return { status: 'saved', fileName: basename(targetPath) };
    },
  };
}

/** Servicio inerte para modo seguro o composición incompleta. */
export function createUnavailableWritingExportService(): WritingExportService {
  return {
    async export(): Promise<WritingExportResult> {
      throw new WritingExportError('WRITING_EXPORT_UNAVAILABLE');
    },
  };
}

/** Construye el puerto de diálogos nativos sobre la ventana principal. */
export function createWritingExportDialogPorts(
  getWindow: () => BrowserWindow | null,
): WritingExportDialogPorts {
  return {
    async showSaveDialog(
      options: WritingSaveDialogOptions,
    ): Promise<WritingSaveDialogResult> {
      const electronOptions: SaveDialogOptions = {
        title: options.title,
        defaultPath: options.defaultPath,
        filters: options.filters.map((filter) => ({
          name: filter.name,
          extensions: [...filter.extensions],
        })),
      };
      const window = getWindow();
      const result =
        window === null
          ? await dialog.showSaveDialog(electronOptions)
          : await dialog.showSaveDialog(window, electronOptions);

      return {
        canceled: result.canceled,
        ...(result.filePath === undefined ? {} : { filePath: result.filePath }),
      };
    },
  };
}
