/**
 * Importación GeoJSON de un mapa desde un archivo local (#154).
 *
 * El proceso principal abre el diálogo, comprueba el tamaño con `lstat` **antes**
 * de leer, abre el archivo con `O_NOFOLLOW` y lectura acotada (revalidando con
 * `fstat` y cortando en el tope), parsea el lote con `parseMapGeoJson` y
 * devuelve las features con IDs nuevos. La validación es atómica: si una
 * feature falla, no se devuelve ninguna y el renderer no aplica cambios. Nunca
 * se devuelven rutas.
 *
 * Límites: 5 MiB de texto y 2.000 features por lote. El renderer añade además
 * el límite de 8 MiB del documento fusionado antes de aplicar.
 */
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { basename } from 'node:path';

import type {
  MapImportGeoJsonInput,
  MapImportGeoJsonResult,
} from '../../shared/contracts/maps';
import {
  MAP_GEOJSON_MAX_BYTES,
  parseMapGeoJson,
  type MapGeoJsonErrorCode,
} from '../../shared/maps/geojson';
import { MAP_ELEMENT_ID_PATTERN } from '../../shared/maps/document';
import { generateUuidv7 } from '../db/ids';
import {
  MAP_IMPORT_DIALOG_TITLE,
  mapImportDialogFilters,
  type MapOpenDialogOptions,
  type MapOpenDialogResult,
} from './dialogs';

/** Códigos estables de fallo de importación. */
export type MapImportErrorCode =
  | 'MAP_IMPORT_INVALID_INPUT'
  | 'MAP_IMPORT_READ_FAILED'
  | 'MAP_IMPORT_UNAVAILABLE';

/** Error controlado, sin rutas ni detalles internos en el mensaje. */
export class MapImportError extends Error {
  readonly code: MapImportErrorCode;

  constructor(
    code: MapImportErrorCode,
    options?: { readonly cause?: unknown },
  ) {
    super('No se pudo importar el mapa.', options);
    this.name = 'MapImportError';
    this.code = code;
  }
}

/** Indica si un error de importación es de entrada inválida. */
export function isMapImportInputError(error: unknown): boolean {
  return (
    error instanceof MapImportError && error.code === 'MAP_IMPORT_INVALID_INPUT'
  );
}

/** Metadatos mínimos del archivo, comprobados antes de leer. */
export interface MapImportFileStats {
  readonly size: number;
  readonly isFile: boolean;
  readonly isSymbolicLink: boolean;
}

/** Resultado de la lectura acotada: bytes o rechazo por tamaño. */
export type MapImportReadResult =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly reason: 'too-large' };

/** Métodos del handle necesarios para la lectura acotada; facilita las pruebas. */
export interface MapImportFileHandle {
  stat(): Promise<{
    readonly size: number;
    isFile(): boolean;
  }>;
  read(
    buffer: Uint8Array,
    offset: number,
    length: number,
    position: number,
  ): Promise<{ readonly bytesRead: number }>;
  close(): Promise<void>;
}

/** Apertura inyectable del archivo; por defecto usa `fs/promises.open`. */
export type MapImportOpenFile = (
  filePath: string,
) => Promise<MapImportFileHandle>;

/** Sistema de archivos inyectable para las pruebas. */
export interface MapImportFileSystem {
  stat(filePath: string): Promise<MapImportFileStats>;
  readLimited(filePath: string, maxBytes: number): Promise<MapImportReadResult>;
}

/** Nombre de reserva cuando el basename queda vacío tras sanearlo. */
export const MAP_IMPORT_FILE_NAME_FALLBACK = 'archivo';

/**
 * Bandera de apertura: solo lectura y sin seguir enlaces simbólicos.
 *
 * En Windows `O_NOFOLLOW` no existe; `0` como fallback mantiene la apertura
 * válida y el rechazo temprano por `lstat` cubre el caso de enlace.
 */
const MAP_IMPORT_OPEN_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);

/** Servicio de importación. */
export interface MapImportService {
  importGeoJson(input: MapImportGeoJsonInput): Promise<MapImportGeoJsonResult>;
}

/** Opciones del servicio; diálogo, sistema y generador se inyectan. */
export interface MapImportServiceOptions {
  readonly showOpenDialog: (
    options: MapOpenDialogOptions,
  ) => Promise<MapOpenDialogResult>;
  readonly fs?: Partial<MapImportFileSystem>;
  readonly generateId?: () => string;
}

/**
 * Abre el archivo con `O_NOFOLLOW` y lee como máximo `maxBytes` bytes.
 *
 * La comprobación de `lstat` del servicio es un rechazo temprano; aquí se
 * revalida con `fstat` sobre el handle ya abierto para cerrar la ventana
 * TOCTOU. Si el archivo crece entre la comprobación y la lectura, se corta en
 * `maxBytes + 1` y se devuelve `too-large` sin cargar el resto en memoria.
 * Rechaza handles que no sean archivos regulares con `MAP_IMPORT_READ_FAILED`.
 * El handle se cierra siempre, en éxito y en error.
 */
export async function readLimitedFile(
  filePath: string,
  maxBytes: number,
  openFile: MapImportOpenFile = (target) => open(target, MAP_IMPORT_OPEN_FLAGS),
): Promise<MapImportReadResult> {
  const handle = await openFile(filePath);

  try {
    const stats = await handle.stat();

    if (!stats.isFile() || !Number.isFinite(stats.size) || stats.size < 0) {
      throw new MapImportError('MAP_IMPORT_READ_FAILED');
    }

    if (stats.size > maxBytes) {
      return { ok: false, reason: 'too-large' };
    }

    const limit = maxBytes + 1;
    const buffer = new Uint8Array(limit);
    let total = 0;

    while (total < limit) {
      const { bytesRead } = await handle.read(
        buffer,
        total,
        limit - total,
        total,
      );

      if (bytesRead <= 0) {
        break;
      }

      total += bytesRead;
    }

    if (total > maxBytes) {
      return { ok: false, reason: 'too-large' };
    }

    return { ok: true, bytes: buffer.subarray(0, total) };
  } finally {
    await handle.close();
  }
}

/**
 * Sanea el nombre visible del archivo importado.
 *
 * Elimina los caracteres de formato (`\p{Cf}`, como U+202E) y los controles
 * (`\p{Cc}`) para que el nombre no pueda reordenar el texto de la interfaz. Si
 * no queda nada, devuelve un nombre de reserva.
 */
export function sanitizeImportedFileName(filePath: string): string {
  const cleaned = basename(filePath).replace(/[\p{Cf}\p{Cc}]/gu, '');

  return cleaned.length > 0 ? cleaned : MAP_IMPORT_FILE_NAME_FALLBACK;
}

/** Servicio inerte para modo seguro o composición incompleta. */
export function createUnavailableMapImportService(): MapImportService {
  return {
    async importGeoJson(): Promise<MapImportGeoJsonResult> {
      throw new MapImportError('MAP_IMPORT_UNAVAILABLE');
    },
  };
}

/** Resultado de validar el archivo antes de leerlo. */
type PreReadCheck =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: MapGeoJsonErrorCode;
    };

/**
 * Crea el servicio real.
 *
 * El diálogo solo acepta un archivo. Un enlace simbólico o un archivo que no
 * sea regular se rechaza con error controlado; un tamaño desmedido devuelve
 * `MAP_GEOJSON_TOO_LARGE` sin cargar el contenido.
 */
export function createMapImportService(
  options: MapImportServiceOptions,
): MapImportService {
  const fs: MapImportFileSystem = {
    stat: async (filePath) => {
      const stats = await lstat(filePath);

      return {
        size: stats.size,
        isFile: stats.isFile(),
        isSymbolicLink: stats.isSymbolicLink(),
      };
    },
    readLimited: (filePath, maxBytes) => readLimitedFile(filePath, maxBytes),
    ...options.fs,
  };
  const generateId = options.generateId ?? generateUuidv7;

  return {
    async importGeoJson(
      input: MapImportGeoJsonInput,
    ): Promise<MapImportGeoJsonResult> {
      if (
        typeof input !== 'object' ||
        input === null ||
        typeof input.layerId !== 'string' ||
        !MAP_ELEMENT_ID_PATTERN.test(input.layerId)
      ) {
        throw new MapImportError('MAP_IMPORT_INVALID_INPUT');
      }

      const dialogResult = await options.showOpenDialog({
        title: MAP_IMPORT_DIALOG_TITLE,
        properties: ['openFile'],
        filters: mapImportDialogFilters(),
      });

      if (dialogResult.canceled) {
        return { status: 'cancelled' };
      }

      const filePath = dialogResult.filePaths[0];

      if (filePath === undefined) {
        return { status: 'cancelled' };
      }

      let stats: MapImportFileStats;

      try {
        stats = await fs.stat(filePath);
      } catch {
        throw new MapImportError('MAP_IMPORT_READ_FAILED');
      }

      const preRead = checkBeforeRead(stats);

      if (!preRead.ok) {
        return { status: 'invalid', reason: preRead.reason };
      }

      let read: MapImportReadResult;

      try {
        read = await fs.readLimited(filePath, MAP_GEOJSON_MAX_BYTES);
      } catch (error) {
        if (error instanceof MapImportError) {
          throw error;
        }

        throw new MapImportError('MAP_IMPORT_READ_FAILED', { cause: error });
      }

      if (!read.ok) {
        return { status: 'invalid', reason: 'MAP_GEOJSON_TOO_LARGE' };
      }

      const text = new TextDecoder('utf-8', { fatal: false }).decode(
        read.bytes,
      );

      const parsed = parseMapGeoJson(text, {
        layerId: input.layerId,
        generateId,
      });

      if (!parsed.ok) {
        return { status: 'invalid', reason: parsed.error.code };
      }

      return {
        status: 'imported',
        fileName: sanitizeImportedFileName(filePath),
        layerId: input.layerId,
        flattened: parsed.data.flattened,
        features: parsed.data.features,
      };
    },
  };
}

function checkBeforeRead(stats: MapImportFileStats): PreReadCheck {
  if (
    !stats.isFile ||
    stats.isSymbolicLink ||
    !Number.isFinite(stats.size) ||
    stats.size < 0
  ) {
    throw new MapImportError('MAP_IMPORT_READ_FAILED');
  }

  if (stats.size > MAP_GEOJSON_MAX_BYTES) {
    return { ok: false, reason: 'MAP_GEOJSON_TOO_LARGE' };
  }

  return { ok: true };
}
