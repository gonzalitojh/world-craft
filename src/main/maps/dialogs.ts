/**
 * Diálogos nativos de exportación e importación de mapas (#154).
 *
 * Las rutas se generan y se quedan en el proceso principal; el renderer solo
 * recibe el basename del resultado. El nombre sugerido se sanea para Windows:
 * NFC, sin caracteres prohibidos ni controles, sin punto o espacio final y sin
 * nombres reservados (`CON`, `NUL`, `COM1`…). La longitud máxima es 80.
 *
 * El puerto de diálogos se inyecta para probar los servicios sin abrir
 * Electron. La composición real usa `dialog` sobre la ventana principal.
 */
import {
  dialog,
  type BrowserWindow,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from 'electron';

import {
  MAP_EXPORT_EXTENSIONS,
  type MapExportFormat,
} from '../../shared/contracts/maps';
import { messages } from '../messages/es';
import { isWindowsReservedName } from '../transfer/format/paths';

/** Longitud máxima del nombre sugerido, sin extensión. */
export const MAP_FILE_NAME_MAX_LENGTH = 80;

/** Nombre de reserva si el sugerido queda vacío. */
export const MAP_FILE_NAME_FALLBACK = 'mapa';

// Windows prohíbe los caracteres de control en nombres de archivo.
// eslint-disable-next-line no-control-regex
const INVALID_FILE_NAME_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f]/g;

/** Filtro de un diálogo nativo. */
export interface MapDialogFilter {
  readonly name: string;
  readonly extensions: readonly string[];
}

/** Opciones mínimas de un diálogo de guardado. */
export interface MapSaveDialogOptions {
  readonly title: string;
  readonly defaultPath: string;
  readonly filters: readonly MapDialogFilter[];
}

/** Resultado de un diálogo de guardado. */
export interface MapSaveDialogResult {
  readonly canceled: boolean;
  readonly filePath?: string;
}

/** Opciones mínimas de un diálogo de apertura. */
export interface MapOpenDialogOptions {
  readonly title: string;
  readonly properties: readonly 'openFile'[];
  readonly filters: readonly MapDialogFilter[];
}

/** Resultado de un diálogo de apertura. */
export interface MapOpenDialogResult {
  readonly canceled: boolean;
  readonly filePaths: readonly string[];
}

/** Puerto inyectable de diálogos nativos. */
export interface MapFileDialogPorts {
  showSaveDialog(options: MapSaveDialogOptions): Promise<MapSaveDialogResult>;
  showOpenDialog(options: MapOpenDialogOptions): Promise<MapOpenDialogResult>;
}

/**
 * Sanea un nombre de archivo sugerido para Windows.
 *
 * Sustituye caracteres prohibidos, elimina puntos y espacios finales, evita
 * nombres reservados y limita la longitud. Nunca devuelve una ruta ni una
 * extensión añadida por el usuario.
 */
export function sanitizeMapFileName(raw: string): string {
  const normalized =
    typeof raw === 'string'
      ? raw
          .normalize('NFC')
          .replace(INVALID_FILE_NAME_CHARACTERS, '-')
          .replace(/\s+/g, ' ')
          .trim()
          .replace(/[. ]+$/g, '')
          .slice(0, MAP_FILE_NAME_MAX_LENGTH)
          .replace(/[. ]+$/g, '')
      : '';
  const candidate = normalized.length === 0 ? MAP_FILE_NAME_FALLBACK : normalized;
  const safe = isWindowsReservedName(candidate) ? `_${candidate}` : candidate;
  const trimmed = safe.replace(/[. ]+$/g, '').slice(0, MAP_FILE_NAME_MAX_LENGTH);

  return trimmed.length === 0 ? MAP_FILE_NAME_FALLBACK : trimmed;
}

/** Compone el nombre por defecto de una exportación con su extensión. */
export function buildMapExportFileName(
  format: MapExportFormat,
  suggestedName: string,
): string {
  return `${sanitizeMapFileName(suggestedName)}.${MAP_EXPORT_EXTENSIONS[format]}`;
}

/** Añade la extensión del formato si la ruta elegida no la lleva. */
export function ensureMapExportExtension(
  format: MapExportFormat,
  filePath: string,
): string {
  const extension = MAP_EXPORT_EXTENSIONS[format];
  const suffix = `.${extension}`;

  return filePath.toLowerCase().endsWith(suffix)
    ? filePath
    : `${filePath}${suffix}`;
}

/** Construye el puerto de diálogos sobre la ventana principal. */
export function createMapFileDialogPorts(
  getWindow: () => BrowserWindow | null,
): MapFileDialogPorts {
  return {
    async showSaveDialog(
      options: MapSaveDialogOptions,
    ): Promise<MapSaveDialogResult> {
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
        ...(result.filePath === undefined
          ? {}
          : { filePath: result.filePath }),
      };
    },

    async showOpenDialog(
      options: MapOpenDialogOptions,
    ): Promise<MapOpenDialogResult> {
      const electronOptions: OpenDialogOptions = {
        title: options.title,
        properties: [...options.properties],
        filters: options.filters.map((filter) => ({
          name: filter.name,
          extensions: [...filter.extensions],
        })),
      };
      const window = getWindow();
      const result =
        window === null
          ? await dialog.showOpenDialog(electronOptions)
          : await dialog.showOpenDialog(window, electronOptions);

      return { canceled: result.canceled, filePaths: result.filePaths };
    },
  };
}

/** Filtros del diálogo de exportación por formato. */
export function mapExportDialogFilters(
  format: MapExportFormat,
): readonly MapDialogFilter[] {
  return [
    {
      name: messages.maps.exportFilterName,
      extensions: [MAP_EXPORT_EXTENSIONS[format]],
    },
  ];
}

/** Filtros del diálogo de importación GeoJSON. */
export function mapImportDialogFilters(): readonly MapDialogFilter[] {
  return [
    { name: messages.maps.importFilterName, extensions: ['geojson', 'json'] },
    {
      name: messages.maps.importAllFilesFilterName,
      extensions: ['*'],
    },
  ];
}

/** Título del diálogo de exportación. */
export const MAP_EXPORT_DIALOG_TITLE = messages.maps.exportDialogTitle;

/** Título del diálogo de importación. */
export const MAP_IMPORT_DIALOG_TITLE = messages.maps.importDialogTitle;
