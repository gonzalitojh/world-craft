/**
 * Servicio del catálogo de assets del editor de mapas.
 *
 * Importa PNG y SVG elegidos por el usuario, los valida por extensión, MIME
 * real, tamaño y dimensiones, los guarda con el pipeline local de `assets` y
 * registra sus metadatos en `map_assets`. La deduplicación es por mundo y hash
 * SHA-256 del contenido original: un duplicado devuelve el asset existente sin
 * escribir filas ni archivos nuevos.
 *
 * El SVG se sanea antes de rasterizarlo: solo se admiten elementos de dibujo
 * conocidos, sin scripts, manejadores de eventos ni referencias externas. Un
 * archivo inválido se informa en su resultado y no cancela los demás.
 *
 * Politica de errores:
 * - Mundo ausente o eliminado, categoría desconocida, nombre o pivot inválidos:
 *   `MapAssetInputError`, que el handler IPC traducirá a `INVALID_INPUT`.
 * - Fallos de un archivo concreto: uniones discriminadas por archivo.
 * - Resultados de dominio (no encontrado): uniones del contrato, sin lanzar.
 */
import { readFile, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';

import sharp from 'sharp';

import {
  MAP_ASSET_NAME_MAX_LENGTH,
  MAP_ASSET_PIVOT_MAX,
  MAP_ASSET_PIVOT_MIN,
  isMapAssetCategory,
  type MapAssetCategory,
  type MapAssetDeleteInput,
  type MapAssetDeleteResult,
  type MapAssetPivot,
  type MapAssetSummary,
  type MapAssetUpdateInput,
  type MapAssetUpdateResult,
} from '../../shared/contracts/map-assets';
import {
  ASSET_MAX_DIMENSION_PX,
  ASSET_MAX_FILE_BYTES,
  ASSET_MAX_PIXELS,
  ASSET_MIME_WEBP,
} from '../assets/constants';
import { AssetError } from '../assets/errors';
import {
  detectImageFormat,
  processImage as processImageFile,
  sha256,
  type ProcessedImage,
} from '../assets/image';
import { importAsset } from '../assets/import-asset';
import type { AssetLogger } from '../assets/logger';
import { createAssetRepository, type AssetRepository } from '../assets/store';
import type { WorldCraftDatabase } from '../db/client';
import type { SqliteDatabase } from '../db/connection';
import { generateUuidv7, isUuidV7 } from '../db/ids';
import { resolveDataPaths } from '../db/paths';
import {
  createMapAssetRepository,
  type MapAssetSummaryRecord,
  type NewMapAssetRecord,
} from './repository';

/** Punto de anclaje por defecto: centro de la imagen. */
const DEFAULT_PIVOT: MapAssetPivot = { x: 0.5, y: 0.5 };

/** Nombre de reserva cuando el archivo no aporta uno utilizable. */
const FALLBACK_ASSET_NAME = 'Asset';

/** Códigos estables de entrada rechazada. */
export type MapAssetInputErrorCode =
  | 'MAP_ASSET_WORLD_NOT_FOUND'
  | 'MAP_ASSET_CATEGORY_INVALID'
  | 'MAP_ASSET_NAME_INVALID'
  | 'MAP_ASSET_PIVOT_INVALID'
  | 'MAP_ASSET_PATHS_INVALID'
  | 'MAP_ASSET_SVG_INVALID'
  | 'MAP_ASSET_SVG_UNSAFE'
  | 'MAP_ASSET_DIMENSIONS_TOO_LARGE';

export class MapAssetInputError extends Error {
  readonly code: MapAssetInputErrorCode;

  constructor(code: MapAssetInputErrorCode) {
    super(`Asset de mapa rechazado: ${code}`);
    this.name = 'MapAssetInputError';
    this.code = code;
  }
}

/** Motivo por el que un archivo concreto no se pudo importar. */
export type MapAssetImportFailureCode =
  | 'unsupported-extension'
  | 'unreadable'
  | 'too-large'
  | 'invalid-png'
  | 'invalid-svg'
  | 'unsafe-svg'
  | 'dimensions-too-large'
  | 'import-failed';

/** Resultado de importar un archivo; los demás siguen aunque uno falle. */
export type MapAssetImportOutcome =
  | {
      readonly status: 'imported';
      readonly fileName: string;
      readonly asset: MapAssetSummary;
    }
  | {
      readonly status: 'duplicate';
      readonly fileName: string;
      readonly asset: MapAssetSummary;
    }
  | {
      readonly status: 'failed';
      readonly fileName: string;
      readonly code: MapAssetImportFailureCode;
    };

/** Datos para importar varios archivos en una sola operación. */
export interface MapAssetImportFilesInput {
  readonly worldId: string;
  readonly category: MapAssetCategory;
  readonly paths: readonly string[];
}

/** Servicio público del catálogo de assets de mapas. */
export interface MapAssetsService {
  list(worldId: string): readonly MapAssetSummary[];
  importFiles(
    input: MapAssetImportFilesInput,
  ): Promise<readonly MapAssetImportOutcome[]>;
  update(input: MapAssetUpdateInput): MapAssetUpdateResult;
  remove(input: MapAssetDeleteInput): MapAssetDeleteResult;
}

/** Opciones del servicio; las dependencias externas se inyectan. */
export interface MapAssetsServiceOptions {
  readonly database: WorldCraftDatabase;
  readonly sqlite: SqliteDatabase;
  readonly userDataDir: string;
  readonly assetRepository?: AssetRepository;
  readonly now?: () => number;
  readonly generateId?: () => string;
  readonly logger?: AssetLogger;
  /** Procesador de imágenes; las pruebas lo sustituyen por un doble. */
  readonly process?: (data: Buffer) => Promise<ProcessedImage>;
}

/** Crea el servicio sobre la base compartida del proceso principal. */
export function createMapAssetsService(
  options: MapAssetsServiceOptions,
): MapAssetsService {
  const paths = resolveDataPaths(options.userDataDir);
  const repository = createMapAssetRepository(options.database);
  const assetRepository =
    options.assetRepository ?? createAssetRepository(options.database);
  const now = options.now ?? Date.now;
  const generateId = options.generateId ?? generateUuidv7;
  const process = options.process ?? processImageFile;
  const write = <T>(operation: () => T): T =>
    options.sqlite.transaction(operation)();

  // Las importaciones se serializan para que la comprobación de duplicado y la
  // inserción sean atómicas dentro del proceso: dos archivos iguales en la
  // misma tanda no pueden crear dos filas ni dos juegos de archivos.
  let importQueue: Promise<unknown> = Promise.resolve();
  const withImportLock = <T>(task: () => Promise<T>): Promise<T> => {
    const run = importQueue.then(task, task);

    importQueue = run.then(
      () => undefined,
      () => undefined,
    );

    return run;
  };

  const worldAlive = (worldId: string): boolean => {
    if (!isUuidV7(worldId)) {
      return false;
    }

    const state = repository.worldState(worldId);

    return state !== null && state.deletedAt === null;
  };

  const importDependencies = () => ({
    userDataDir: paths.userDataDir,
    assetsDir: paths.assetsDir,
    assetsTempDir: paths.assetsTempDir,
    repository: assetRepository,
    now,
    generateId,
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  });

  const importProcessed = async (
    worldId: string,
    name: string,
    processed: ProcessedImage,
  ): Promise<{
    readonly sourceAssetId: string;
    readonly thumbnailAssetId: string;
  }> => {
    const dependencies = importDependencies();
    // `map` mantiene estos assets fuera de la galería de imágenes de fichas,
    // que solo lista `image`; el protocolo los sirve igual por su ID.
    const source = await importAsset(dependencies, {
      worldId,
      kind: 'map',
      alt: name,
      source: { kind: 'buffer', data: processed.data },
    });
    const thumbnail = await importAsset(dependencies, {
      worldId,
      kind: 'map',
      alt: name,
      source: { kind: 'buffer', data: processed.thumbnail.data },
    });

    return {
      sourceAssetId: source.asset.id,
      thumbnailAssetId: thumbnail.asset.id,
    };
  };

  const importOne = async (
    worldId: string,
    category: MapAssetCategory,
    path: string,
  ): Promise<MapAssetImportOutcome> => {
    const fileName = displayFileName(path);

    try {
      const kind = fileKind(path);

      if (kind === null) {
        throw new MapAssetFileError('unsupported-extension');
      }

      const data = await readSourceFile(path);
      const hash = sha256(data);
      const existing = repository.findByHash(worldId, hash);

      if (existing !== null) {
        return {
          status: 'duplicate',
          fileName,
          asset: toSummary(existing),
        };
      }

      const processed =
        kind === 'png'
          ? await processPng(data, process)
          : await processSvg(data, process);
      const name = assetNameFromFile(path);
      const references = await importProcessed(worldId, name, processed);
      const at = now();
      const record: NewMapAssetRecord = {
        id: generateId(),
        worldId,
        name,
        category,
        // El asset servible es siempre WebP: el MIME describe el archivo que
        // el protocolo entrega, igual que `byteSize` y las dimensiones.
        mime: ASSET_MIME_WEBP,
        width: processed.width,
        height: processed.height,
        pivotX: DEFAULT_PIVOT.x,
        pivotY: DEFAULT_PIVOT.y,
        contentHash: hash,
        sourceAssetId: references.sourceAssetId,
        thumbnailAssetId: references.thumbnailAssetId,
        createdAt: at,
        updatedAt: at,
      };

      write(() => repository.insert(record));

      const stored = repository.findById(worldId, record.id);

      if (stored === null) {
        throw new MapAssetFileError('import-failed');
      }

      return { status: 'imported', fileName, asset: toSummary(stored) };
    } catch (error) {
      return {
        status: 'failed',
        fileName,
        code: toFailureCode(error),
      };
    }
  };

  return {
    list(worldId) {
      if (!worldAlive(worldId)) {
        return [];
      }

      return repository.listByWorld(worldId).map(toSummary);
    },

    async importFiles(input) {
      if (!worldAlive(input.worldId)) {
        throw new MapAssetInputError('MAP_ASSET_WORLD_NOT_FOUND');
      }

      const category = requireCategory(input.category);

      if (
        !Array.isArray(input.paths) ||
        input.paths.some((path) => typeof path !== 'string')
      ) {
        throw new MapAssetInputError('MAP_ASSET_PATHS_INVALID');
      }

      const pathsToImport = [...input.paths];

      return withImportLock(async () => {
        const outcomes: MapAssetImportOutcome[] = [];

        for (const path of pathsToImport) {
          outcomes.push(await importOne(input.worldId, category, path));
        }

        return outcomes;
      });
    },

    update(input) {
      if (!worldAlive(input.worldId)) {
        return { status: 'not-found' };
      }

      const existing = repository.findById(input.worldId, input.id);

      if (existing === null) {
        return { status: 'not-found' };
      }

      const name =
        input.name === undefined
          ? undefined
          : normalizeMapAssetName(input.name);
      const category =
        input.category === undefined
          ? undefined
          : requireCategory(input.category);
      const pivot =
        input.pivot === undefined
          ? undefined
          : normalizeMapAssetPivot(input.pivot);
      const at = now();
      const updated = write(() => {
        const applied = repository.update(input.worldId, existing.id, {
          ...(name === undefined ? {} : { name }),
          ...(category === undefined ? {} : { category }),
          ...(pivot === undefined ? {} : { pivotX: pivot.x, pivotY: pivot.y }),
          updatedAt: at,
        });

        return applied ? repository.findById(input.worldId, existing.id) : null;
      });

      return updated === null
        ? { status: 'not-found' }
        : { status: 'updated', asset: toSummary(updated) };
    },

    remove(input) {
      if (!worldAlive(input.worldId)) {
        return { status: 'not-found' };
      }

      const deleted = write(() => repository.delete(input.worldId, input.id));

      return deleted ? { status: 'deleted' } : { status: 'not-found' };
    },
  };
}

/**
 * Servicio de sustitución en modo seguro.
 *
 * Cualquier llamada lanza y el router devuelve `INTERNAL_ERROR`; la interfaz
 * muestra un aviso en lugar de un catálogo inventado.
 */
export function createUnavailableMapAssetsService(): MapAssetsService {
  const unavailable = (): never => {
    throw new Error('Los assets de mapas no están disponibles en modo seguro.');
  };

  return {
    list: unavailable,
    importFiles: unavailable,
    update: unavailable,
    remove: unavailable,
  };
}

/** Error interno de un archivo concreto, ya clasificado. */
class MapAssetFileError extends Error {
  readonly code: MapAssetImportFailureCode;

  constructor(code: MapAssetImportFailureCode) {
    super(`Archivo de asset rechazado: ${code}`);
    this.name = 'MapAssetFileError';
    this.code = code;
  }
}

type MapAssetFileKind = 'png' | 'svg';

function fileKind(path: string): MapAssetFileKind | null {
  const extension = extname(path).toLowerCase();

  if (extension === '.png') {
    return 'png';
  }

  if (extension === '.svg') {
    return 'svg';
  }

  return null;
}

/** Lee el archivo comprobando tamaño antes y después de cargarlo. */
async function readSourceFile(path: string): Promise<Buffer> {
  let stats;

  try {
    stats = await stat(path);
  } catch {
    throw new MapAssetFileError('unreadable');
  }

  if (!stats.isFile()) {
    throw new MapAssetFileError('unreadable');
  }

  if (stats.size > ASSET_MAX_FILE_BYTES) {
    throw new MapAssetFileError('too-large');
  }

  let data: Buffer;

  try {
    data = await readFile(path);
  } catch {
    throw new MapAssetFileError('unreadable');
  }

  if (data.byteLength > ASSET_MAX_FILE_BYTES) {
    throw new MapAssetFileError('too-large');
  }

  if (data.byteLength === 0) {
    throw new MapAssetFileError(
      fileKind(path) === 'svg' ? 'invalid-svg' : 'invalid-png',
    );
  }

  return data;
}

/** Valida un PNG por contenido real y lo normaliza al WebP servible. */
async function processPng(
  data: Buffer,
  process: (data: Buffer) => Promise<ProcessedImage>,
): Promise<ProcessedImage> {
  if (detectImageFormat(data) !== 'png') {
    throw new MapAssetFileError('invalid-png');
  }

  try {
    return await process(data);
  } catch (error) {
    throw imageFailure(error, 'invalid-png');
  }
}

/** Sanea el SVG, lo rasteriza y normaliza el resultado como imagen. */
async function processSvg(
  data: Buffer,
  process: (data: Buffer) => Promise<ProcessedImage>,
): Promise<ProcessedImage> {
  let text: string;

  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw new MapAssetFileError('invalid-svg');
  }

  const sanitized = sanitizeSvg(text);
  const png = await rasterizeSvg(sanitized);

  try {
    return await process(png);
  } catch (error) {
    throw imageFailure(error, 'invalid-svg');
  }
}

function imageFailure(
  error: unknown,
  fallback: MapAssetImportFailureCode,
): MapAssetFileError {
  if (error instanceof AssetError) {
    if (error.code === 'ASSET_TOO_LARGE') {
      return new MapAssetFileError('too-large');
    }

    if (error.code === 'ASSET_DIMENSIONS_TOO_LARGE') {
      return new MapAssetFileError('dimensions-too-large');
    }
  }

  return new MapAssetFileError(fallback);
}

function toFailureCode(error: unknown): MapAssetImportFailureCode {
  if (error instanceof MapAssetFileError) {
    return error.code;
  }

  if (error instanceof MapAssetInputError) {
    switch (error.code) {
      case 'MAP_ASSET_SVG_UNSAFE':
        return 'unsafe-svg';
      case 'MAP_ASSET_SVG_INVALID':
        return 'invalid-svg';
      case 'MAP_ASSET_DIMENSIONS_TOO_LARGE':
        return 'dimensions-too-large';
      default:
        return 'import-failed';
    }
  }

  if (error instanceof AssetError) {
    return error.code === 'ASSET_TOO_LARGE' ? 'too-large' : 'import-failed';
  }

  return 'import-failed';
}

function displayFileName(path: string): string {
  const name = basename(path)
    .replace(/[\p{Cc}]/gu, ' ')
    .trim();

  return name.length === 0
    ? FALLBACK_ASSET_NAME
    : [...name].slice(0, 200).join('');
}

/** Nombre legible a partir del archivo, recortado al límite del contrato. */
function assetNameFromFile(path: string): string {
  const raw = basename(path, extname(path))
    .replace(/[\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const candidate = [...raw]
    .slice(0, MAP_ASSET_NAME_MAX_LENGTH)
    .join('')
    .trim();

  return candidate.length === 0 ? FALLBACK_ASSET_NAME : candidate;
}

/** Valida y normaliza el nombre editable de un asset. */
export function normalizeMapAssetName(value: unknown): string {
  if (typeof value !== 'string') {
    throw new MapAssetInputError('MAP_ASSET_NAME_INVALID');
  }

  const trimmed = value.trim();

  if (
    trimmed.length === 0 ||
    trimmed.length > MAP_ASSET_NAME_MAX_LENGTH ||
    /[\p{Cc}]/u.test(trimmed)
  ) {
    throw new MapAssetInputError('MAP_ASSET_NAME_INVALID');
  }

  return trimmed;
}

/** Valida el punto de anclaje normalizado del contrato. */
export function normalizeMapAssetPivot(value: unknown): MapAssetPivot {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new MapAssetInputError('MAP_ASSET_PIVOT_INVALID');
  }

  const { x, y } = value as { readonly x?: unknown; readonly y?: unknown };

  if (
    typeof x !== 'number' ||
    !Number.isFinite(x) ||
    x < MAP_ASSET_PIVOT_MIN ||
    x > MAP_ASSET_PIVOT_MAX ||
    typeof y !== 'number' ||
    !Number.isFinite(y) ||
    y < MAP_ASSET_PIVOT_MIN ||
    y > MAP_ASSET_PIVOT_MAX
  ) {
    throw new MapAssetInputError('MAP_ASSET_PIVOT_INVALID');
  }

  return { x, y };
}

function requireCategory(value: unknown): MapAssetCategory {
  if (!isMapAssetCategory(value)) {
    throw new MapAssetInputError('MAP_ASSET_CATEGORY_INVALID');
  }

  return value;
}

function toSummary(record: MapAssetSummaryRecord): MapAssetSummary {
  return {
    id: record.id,
    worldId: record.worldId,
    name: record.name,
    category: record.category,
    pivot: { x: record.pivotX, y: record.pivotY },
    thumbnailAssetId: record.thumbnailAssetId,
    image: {
      width: record.width,
      height: record.height,
      mimeType: record.mime,
      // Una fila cuyo asset se borró sigue siendo listable: la guarda exige un
      // tamaño positivo y la miniatura es la mejor aproximación disponible.
      byteSize: Math.max(1, record.sourceSize ?? record.thumbnailSize ?? 0),
    },
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/** Elementos SVG que admite el catálogo: solo dibujo, sin recursos externos. */
const SVG_ALLOWED_ELEMENTS = new Set([
  'svg',
  'g',
  'defs',
  'title',
  'desc',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'textpath',
  'use',
  'symbol',
  'clippath',
  'mask',
  'lineargradient',
  'radialgradient',
  'stop',
  'pattern',
  'marker',
]);

/** Espacios de nombres declarables; cualquier otro se rechaza. */
const SVG_ALLOWED_NAMESPACES = new Set([
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xlink',
]);

/** Atributos que nunca se aceptan aunque su valor parezca inocuo. */
const SVG_FORBIDDEN_ATTRIBUTES = new Set([
  'src',
  'srcset',
  'poster',
  'action',
  'formaction',
  'xml:base',
]);

/** Etiqueta de apertura o cierre con sus atributos completos. */
const SVG_TAG_PATTERN =
  /<(\/?)([a-zA-Z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;

/** Atributo con valor entre comillas. */
const SVG_ATTRIBUTE_PATTERN =
  /([a-zA-Z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Declaración XML opcional al principio del documento. */
const SVG_XML_DECLARATION = /^\s*<\?xml[\s\S]*?\?>/i;

/** Entidades XML predefinidas; el resto se rechaza. */
const SVG_ENTITY_PATTERN = /&(amp|lt|gt|quot|apos);/g;

/**
 * Sanea un SVG y devuelve el documento que se puede rasterizar.
 *
 * No reescribe el dibujo: valida que solo use elementos de la lista blanca y
 * que ningún atributo pueda ejecutar código o resolver un recurso externo.
 * Lanza `MAP_ASSET_SVG_UNSAFE` si encuentra algo peligroso y
 * `MAP_ASSET_SVG_INVALID` si no es un SVG bien formado.
 */
export function sanitizeSvg(content: string): string {
  const withoutDeclaration = content
    .replace(/^\uFEFF/, '')
    .replace(SVG_XML_DECLARATION, '');

  if (/<\?/.test(withoutDeclaration)) {
    throw new MapAssetInputError('MAP_ASSET_SVG_UNSAFE');
  }

  const withoutComments = withoutDeclaration.replace(/<!--[\s\S]*?-->/g, '');

  if (withoutComments.includes('<!--') || withoutComments.includes('-->')) {
    throw new MapAssetInputError('MAP_ASSET_SVG_INVALID');
  }

  if (withoutComments.includes('<!')) {
    throw new MapAssetInputError('MAP_ASSET_SVG_UNSAFE');
  }

  // Solo entidades predefinidas: una referencia numérica podría ofuscar
  // `javascript:` o una URL externa y librsvg la decodificaría igual.
  const withoutEntities = withoutComments.replace(SVG_ENTITY_PATTERN, '');

  if (withoutEntities.includes('&')) {
    throw new MapAssetInputError('MAP_ASSET_SVG_UNSAFE');
  }

  const tags = [...withoutComments.matchAll(SVG_TAG_PATTERN)];

  if (tags.length === 0) {
    throw new MapAssetInputError('MAP_ASSET_SVG_INVALID');
  }

  let lastIndex = 0;
  let rootSeen = false;
  const openElements: string[] = [];

  for (const tag of tags) {
    const [raw, closing, rawName, rawAttributes] = tag;
    const between = withoutComments.slice(lastIndex, tag.index);

    if (between.includes('<')) {
      throw new MapAssetInputError('MAP_ASSET_SVG_INVALID');
    }

    const element = (rawName ?? '').toLowerCase();

    if (closing === '/') {
      if (
        (rawAttributes ?? '').trim().length > 0 ||
        openElements.pop() !== element
      ) {
        throw new MapAssetInputError('MAP_ASSET_SVG_INVALID');
      }
    } else {
      if (!rootSeen) {
        if (element !== 'svg') {
          throw new MapAssetInputError('MAP_ASSET_SVG_INVALID');
        }

        rootSeen = true;
      } else if (openElements.length === 0) {
        // Un segundo elemento raíz no es un SVG válido.
        throw new MapAssetInputError('MAP_ASSET_SVG_INVALID');
      }

      if (!SVG_ALLOWED_ELEMENTS.has(element)) {
        throw new MapAssetInputError('MAP_ASSET_SVG_UNSAFE');
      }

      const attributes = rawAttributes ?? '';

      validateSvgAttributes(attributes);

      if (!/\/\s*$/.test(attributes)) {
        openElements.push(element);
      }
    }

    lastIndex = (tag.index ?? 0) + raw.length;
  }

  if (
    !rootSeen ||
    openElements.length > 0 ||
    withoutComments.slice(lastIndex).includes('<')
  ) {
    throw new MapAssetInputError('MAP_ASSET_SVG_INVALID');
  }

  return withoutComments.trim();
}

function validateSvgAttributes(raw: string): void {
  const trimmed = raw.replace(/\/\s*$/, '');
  const seen = new Set<string>();

  for (const match of trimmed.matchAll(SVG_ATTRIBUTE_PATTERN)) {
    const name = (match[1] ?? '').toLowerCase();
    const value = match[2] ?? match[3] ?? '';

    if (seen.has(name)) {
      throw new MapAssetInputError('MAP_ASSET_SVG_UNSAFE');
    }

    seen.add(name);

    if (name.startsWith('on') || SVG_FORBIDDEN_ATTRIBUTES.has(name)) {
      throw new MapAssetInputError('MAP_ASSET_SVG_UNSAFE');
    }

    if (name === 'href' || name === 'xlink:href') {
      if (!/^#[A-Za-z_][\w:.-]*$/.test(value.trim())) {
        throw new MapAssetInputError('MAP_ASSET_SVG_UNSAFE');
      }

      continue;
    }

    if (name === 'xmlns' || name.startsWith('xmlns:')) {
      if (!SVG_ALLOWED_NAMESPACES.has(value.trim())) {
        throw new MapAssetInputError('MAP_ASSET_SVG_UNSAFE');
      }

      continue;
    }

    if (isUnsafeSvgValue(value)) {
      throw new MapAssetInputError('MAP_ASSET_SVG_UNSAFE');
    }
  }

  if (trimmed.replace(SVG_ATTRIBUTE_PATTERN, '').trim().length > 0) {
    // Atributos sin comillas o sintaxis que el escáner no entiende: no se
    // rasteriza algo que no se ha podido inspeccionar por completo.
    throw new MapAssetInputError('MAP_ASSET_SVG_UNSAFE');
  }
}

function isUnsafeSvgValue(value: string): boolean {
  // eslint-disable-next-line no-control-regex
  const compact = value.toLowerCase().replace(/[\s\u0000-\u001f]+/g, '');

  if (compact.includes('\\')) {
    return true;
  }

  for (const token of [
    'javascript:',
    'vbscript:',
    'data:',
    'file:',
    'http:',
    'https:',
    'ftp:',
    '@import',
    'expression(',
    'behavior:',
    'binding:',
  ]) {
    if (compact.includes(token)) {
      return true;
    }
  }

  for (const match of compact.matchAll(/url\((['"]?)([^)'"]*)/g)) {
    if (!(match[2] ?? '').startsWith('#')) {
      return true;
    }
  }

  return false;
}

/**
 * Rasteriza un SVG ya saneado respetando los límites de imagen del proyecto.
 *
 * El tamaño se comprueba en la cabecera antes de decodificar y otra vez sobre
 * el PNG resultante: un SVG con dimensiones enormes no llega a reservar la
 * memoria completa.
 */
async function rasterizeSvg(content: string): Promise<Buffer> {
  const buffer = Buffer.from(content, 'utf8');

  try {
    const metadata = await sharp(buffer).metadata();
    const width = metadata.width;
    const height = metadata.height;

    if (
      width !== undefined &&
      height !== undefined &&
      (width > ASSET_MAX_DIMENSION_PX ||
        height > ASSET_MAX_DIMENSION_PX ||
        width * height > ASSET_MAX_PIXELS)
    ) {
      throw new MapAssetInputError('MAP_ASSET_DIMENSIONS_TOO_LARGE');
    }

    const raster = await sharp(buffer, {
      density: 72,
      limitInputPixels: ASSET_MAX_PIXELS,
      failOn: 'error',
    })
      .png()
      .toBuffer({ resolveWithObject: true });

    if (
      raster.info.width > ASSET_MAX_DIMENSION_PX ||
      raster.info.height > ASSET_MAX_DIMENSION_PX ||
      raster.info.width * raster.info.height > ASSET_MAX_PIXELS
    ) {
      throw new MapAssetInputError('MAP_ASSET_DIMENSIONS_TOO_LARGE');
    }

    return raster.data;
  } catch (error) {
    if (error instanceof MapAssetInputError) {
      throw error;
    }

    throw new MapAssetInputError('MAP_ASSET_SVG_INVALID');
  }
}
