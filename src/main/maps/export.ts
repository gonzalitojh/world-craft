/**
 * Exportación de un mapa a un archivo local (#154).
 *
 * El renderer envía el formato, un nombre sugerido y los bytes ya
 * serializados. Este servicio valida el contenido **antes** de abrir el
 * diálogo, sanea el nombre, pide la ruta al sistema, escribe de forma atómica
 * (temporal + renombrado) y devuelve solo el basename. Las rutas absolutas no
 * salen del proceso principal.
 *
 * Validación por formato:
 * - GeoJSON: JSON válido con raíz `FeatureCollection`.
 * - SVG: raíz `<svg` y sin `DOCTYPE` ni `ENTITY`.
 * - PNG: firma binaria `\x89PNG\r\n\x1a\n`, chunk `IHDR` y dimensiones
 *   válidas (0 < ancho/alto ≤ 16384).
 *
 * Tamaños máximos: GeoJSON 8 MiB, SVG 16 MiB y PNG 32 MiB.
 */
import { randomBytes } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import {
  MAP_EXPORT_FORMATS,
  MAP_EXPORT_MAX_BYTES,
  type MapExportFormat,
  type MapExportInput,
  type MapExportResult,
} from '../../shared/contracts/maps';
import {
  MAP_EXPORT_DIALOG_TITLE,
  MAP_FILE_NAME_FALLBACK,
  buildMapExportFileName,
  ensureMapExportExtension,
  mapExportDialogFilters,
  type MapSaveDialogOptions,
  type MapSaveDialogResult,
} from './dialogs';

/** Códigos estables de fallo de exportación. */
export type MapExportErrorCode =
  | 'MAP_EXPORT_INVALID_INPUT'
  | 'MAP_EXPORT_WRITE_FAILED'
  | 'MAP_EXPORT_UNAVAILABLE';

/** Error controlado, sin rutas ni detalles internos en el mensaje. */
export class MapExportError extends Error {
  readonly code: MapExportErrorCode;

  constructor(
    code: MapExportErrorCode,
    options?: { readonly cause?: unknown },
  ) {
    super('No se pudo exportar el mapa.', options);
    this.name = 'MapExportError';
    this.code = code;
  }
}

/** Indica si un error de exportación es de entrada inválida. */
export function isMapExportInputError(error: unknown): boolean {
  return (
    error instanceof MapExportError && error.code === 'MAP_EXPORT_INVALID_INPUT'
  );
}

/** Puerto de escritura inyectable; permite probar la atomicidad. */
export interface MapExportFileSystem {
  writeFile(filePath: string, content: Uint8Array): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(filePath: string): Promise<void>;
}

/** Servicio de exportación. */
export interface MapExportService {
  export(input: MapExportInput): Promise<MapExportResult>;
}

/** Opciones del servicio; el diálogo, el destino y el sistema se inyectan. */
export interface MapExportServiceOptions {
  readonly showSaveDialog: (
    options: MapSaveDialogOptions,
  ) => Promise<MapSaveDialogResult>;
  /** Carpeta inicial del diálogo; nunca se devuelve al renderer. */
  readonly documentsDir: string;
  readonly fs?: Partial<MapExportFileSystem>;
  readonly randomToken?: () => string;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_IHDR = [0x49, 0x48, 0x44, 0x52];
/** Cabecera mínima: firma, longitud del chunk IHDR, tipo y ancho/alto. */
const PNG_MIN_HEADER_BYTES = 24;
/** Cota defensiva de dimensiones; un mapa nunca se acerca a este valor. */
const PNG_MAX_DIMENSION = 16384;

/** Indica si un valor es un formato de exportación admitido. */
export function isMapExportFormat(value: unknown): value is MapExportFormat {
  return (
    typeof value === 'string' &&
    (MAP_EXPORT_FORMATS as readonly string[]).includes(value)
  );
}

function decodeText(content: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(content);
}

/** Comprueba la firma binaria de un PNG. */
export function hasPngSignature(content: Uint8Array): boolean {
  if (content.byteLength < PNG_SIGNATURE.length) {
    return false;
  }

  return PNG_SIGNATURE.every((byte, index) => content[index] === byte);
}

/**
 * Valida la cabecera PNG de defensa en profundidad.
 *
 * Además de la firma, exige el chunk `IHDR` en los bytes 12–15 y unas
 * dimensiones razonables (mayores que 0 y no superiores a 16384 px). El
 * contenido lo genera el renderer con `capture`, pero el proceso principal no
 * confía en él: un PNG truncado o con dimensiones absurdas se rechaza antes de
 * tocar el disco.
 */
export function hasValidPngHeader(content: Uint8Array): boolean {
  if (content.byteLength < PNG_MIN_HEADER_BYTES || !hasPngSignature(content)) {
    return false;
  }

  if (!PNG_IHDR.every((byte, index) => content[12 + index] === byte)) {
    return false;
  }

  const view = new DataView(
    content.buffer,
    content.byteOffset,
    content.byteLength,
  );
  const width = view.getUint32(16);
  const height = view.getUint32(20);

  return (
    width > 0 &&
    width <= PNG_MAX_DIMENSION &&
    height > 0 &&
    height <= PNG_MAX_DIMENSION
  );
}

/**
 * Comprueba que el SVG tiene raíz `<svg` y no declara `DOCTYPE` ni `ENTITY`.
 *
 * Se tolera una declaración XML inicial, pero no una DTD: un documento con
 * entidades podría expandirse al abrirse y no lo genera esta aplicación.
 */
export function isSafeSvgContent(content: Uint8Array): boolean {
  const text = decodeText(content).replace(/^\uFEFF/, '');
  const lowered = text.toLowerCase();

  if (lowered.includes('<!doctype') || lowered.includes('<!entity')) {
    return false;
  }

  const withoutDeclaration = text
    .replace(/^\s*<\?xml[\s\S]*?\?>/i, '')
    .trimStart();

  return /^<svg[\s>/]/i.test(withoutDeclaration);
}

/** Comprueba que el contenido es una `FeatureCollection` de GeoJSON. */
export function isGeoJsonFeatureCollection(content: Uint8Array): boolean {
  let value: unknown;

  try {
    value = JSON.parse(decodeText(content)) as unknown;
  } catch {
    return false;
  }

  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { readonly type?: unknown }).type === 'FeatureCollection' &&
    Array.isArray((value as { readonly features?: unknown }).features)
  );
}

/**
 * Valida la entrada antes de tocar el disco.
 *
 * Lanza `MapExportError('MAP_EXPORT_INVALID_INPUT')` si el formato, el nombre,
 * el tamaño o el contenido no son admisibles.
 */
export function assertValidMapExportInput(
  input: unknown,
): asserts input is MapExportInput {
  if (typeof input !== 'object' || input === null) {
    throw new MapExportError('MAP_EXPORT_INVALID_INPUT');
  }

  const candidate = input as {
    readonly format?: unknown;
    readonly suggestedName?: unknown;
    readonly content?: unknown;
  };

  if (!isMapExportFormat(candidate.format)) {
    throw new MapExportError('MAP_EXPORT_INVALID_INPUT');
  }

  if (
    typeof candidate.suggestedName !== 'string' ||
    /[\p{Cc}]/u.test(candidate.suggestedName)
  ) {
    throw new MapExportError('MAP_EXPORT_INVALID_INPUT');
  }

  if (!(candidate.content instanceof Uint8Array)) {
    throw new MapExportError('MAP_EXPORT_INVALID_INPUT');
  }

  const content = candidate.content;

  if (
    content.byteLength < 1 ||
    content.byteLength > MAP_EXPORT_MAX_BYTES[candidate.format]
  ) {
    throw new MapExportError('MAP_EXPORT_INVALID_INPUT');
  }

  switch (candidate.format) {
    case 'geojson':
      if (!isGeoJsonFeatureCollection(content)) {
        throw new MapExportError('MAP_EXPORT_INVALID_INPUT');
      }
      break;
    case 'svg':
      if (!isSafeSvgContent(content)) {
        throw new MapExportError('MAP_EXPORT_INVALID_INPUT');
      }
      break;
    case 'png':
      if (!hasValidPngHeader(content)) {
        throw new MapExportError('MAP_EXPORT_INVALID_INPUT');
      }
      break;
  }
}

/**
 * Crea el servicio real.
 *
 * `documentsDir` debe ser una ruta absoluta utilizable; si no, el servicio
 * queda inerte con un error controlado (el diálogo no se abre).
 */
export function createMapExportService(
  options: MapExportServiceOptions,
): MapExportService {
  if (
    typeof options.documentsDir !== 'string' ||
    options.documentsDir.trim().length === 0 ||
    options.documentsDir.includes('\0')
  ) {
    throw new MapExportError('MAP_EXPORT_UNAVAILABLE');
  }

  const fs: MapExportFileSystem = {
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
    async export(input: MapExportInput): Promise<MapExportResult> {
      assertValidMapExportInput(input);

      const fileName = buildMapExportFileName(
        input.format,
        input.suggestedName,
      );
      const result = await options.showSaveDialog({
        title: MAP_EXPORT_DIALOG_TITLE,
        defaultPath: join(documentsDir, fileName),
        filters: mapExportDialogFilters(input.format),
      });

      if (result.canceled || result.filePath === undefined) {
        return { status: 'cancelled' };
      }

      const targetPath = ensureMapExportExtension(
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

        throw new MapExportError('MAP_EXPORT_WRITE_FAILED');
      }

      return { status: 'saved', fileName: basename(targetPath) };
    },
  };
}

/** Servicio inerte para modo seguro o composición incompleta. */
export function createUnavailableMapExportService(): MapExportService {
  return {
    async export(): Promise<MapExportResult> {
      throw new MapExportError('MAP_EXPORT_UNAVAILABLE');
    },
  };
}

/** Nombre de reserva exportado para las pruebas del saneado. */
export { MAP_FILE_NAME_FALLBACK };
