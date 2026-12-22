/**
 * Contrato compartido del catálogo de assets del editor de mapas.
 *
 * Es un módulo puro: no importa Electron, Node, SQLite, Zod ni React. El
 * proceso principal valida la entrada con Zod, el preload comprueba la forma de
 * las respuestas con estas guardas y el renderer consume los tipos.
 *
 * Los assets (sellos, texturas y símbolos) pertenecen a un mundo y no se
 * embeben en el documento del mapa v4: el documento solo guarda sus IDs. El
 * renderer nunca recibe rutas del sistema; las miniaturas se sirven con
 * `wc-asset://` a partir de su ID.
 */
import type { IpcResult } from './result';

/** Categorías del catálogo: sellos, texturas y símbolos. */
export const MAP_ASSET_CATEGORIES = ['stamp', 'texture', 'symbol'] as const;

export type MapAssetCategory = (typeof MAP_ASSET_CATEGORIES)[number];

/** Límites visibles del nombre y del punto de anclaje normalizado. */
export const MAP_ASSET_NAME_MAX_LENGTH = 120;
export const MAP_ASSET_PIVOT_MIN = 0;
export const MAP_ASSET_PIVOT_MAX = 1;

/** Punto de anclaje del asset, normalizado de 0 a 1 sobre la imagen. */
export interface MapAssetPivot {
  readonly x: number;
  readonly y: number;
}

/** Metadatos de la imagen original del asset. */
export interface MapAssetImageMetadata {
  readonly width: number;
  readonly height: number;
  readonly mimeType: string;
  readonly byteSize: number;
}

/** Resumen de un asset del catálogo. */
export interface MapAssetSummary {
  readonly id: string;
  readonly worldId: string;
  readonly name: string;
  readonly category: MapAssetCategory;
  readonly pivot: MapAssetPivot;
  readonly thumbnailAssetId: string | null;
  readonly image: MapAssetImageMetadata;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/**
 * Datos para importar un asset.
 *
 * El proceso principal abre el diálogo nativo y lee el archivo elegido: el
 * renderer nunca recibe rutas del sistema.
 */
export interface MapAssetImportInput {
  readonly worldId: string;
  readonly category: MapAssetCategory;
}

/** Resultado de importar: el asset creado o la cancelación del diálogo. */
export type MapAssetImportResult =
  | { readonly status: 'imported'; readonly asset: MapAssetSummary }
  | { readonly status: 'cancelled' };

/** Datos para editar un asset; los campos ausentes no se modifican. */
export interface MapAssetUpdateInput {
  readonly worldId: string;
  readonly id: string;
  readonly name?: string | undefined;
  readonly category?: MapAssetCategory | undefined;
  readonly pivot?: MapAssetPivot | undefined;
}

/** Resultado de editar un asset. */
export type MapAssetUpdateResult =
  | { readonly status: 'updated'; readonly asset: MapAssetSummary }
  | { readonly status: 'not-found' };

/** Datos para borrar un asset. */
export interface MapAssetDeleteInput {
  readonly worldId: string;
  readonly id: string;
}

/** Resultado de borrar un asset. */
export type MapAssetDeleteResult =
  { readonly status: 'deleted' } | { readonly status: 'not-found' };

/** API tipada del catálogo de assets de mapas expuesta por el preload. */
export interface WorldCraftMapAssetsApi {
  readonly list: (
    worldId: string,
  ) => Promise<IpcResult<readonly MapAssetSummary[]>>;
  readonly import: (
    input: MapAssetImportInput,
  ) => Promise<IpcResult<MapAssetImportResult>>;
  readonly update: (
    input: MapAssetUpdateInput,
  ) => Promise<IpcResult<MapAssetUpdateResult>>;
  readonly delete: (
    input: MapAssetDeleteInput,
  ) => Promise<IpcResult<MapAssetDeleteResult>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** Indica si un valor es una categoría del catálogo cerrado. */
export function isMapAssetCategory(value: unknown): value is MapAssetCategory {
  return (
    typeof value === 'string' &&
    (MAP_ASSET_CATEGORIES as readonly string[]).includes(value)
  );
}

/** Indica si un valor es un punto de anclaje normalizado válido. */
export function isMapAssetPivot(value: unknown): value is MapAssetPivot {
  return (
    isRecord(value) &&
    typeof value.x === 'number' &&
    Number.isFinite(value.x) &&
    value.x >= MAP_ASSET_PIVOT_MIN &&
    value.x <= MAP_ASSET_PIVOT_MAX &&
    typeof value.y === 'number' &&
    Number.isFinite(value.y) &&
    value.y >= MAP_ASSET_PIVOT_MIN &&
    value.y <= MAP_ASSET_PIVOT_MAX
  );
}

/** Indica si un valor son metadatos de imagen válidos. */
export function isMapAssetImageMetadata(
  value: unknown,
): value is MapAssetImageMetadata {
  return (
    isRecord(value) &&
    isPositiveInteger(value.width) &&
    isPositiveInteger(value.height) &&
    typeof value.mimeType === 'string' &&
    value.mimeType.length > 0 &&
    isPositiveInteger(value.byteSize)
  );
}

/** Indica si un valor es un resumen de asset con la forma esperada. */
export function isMapAssetSummary(value: unknown): value is MapAssetSummary {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.worldId === 'string' &&
    typeof value.name === 'string' &&
    isMapAssetCategory(value.category) &&
    isMapAssetPivot(value.pivot) &&
    (value.thumbnailAssetId === null ||
      typeof value.thumbnailAssetId === 'string') &&
    isMapAssetImageMetadata(value.image) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

/** Comprueba la forma de una lista de assets. */
export function isMapAssetList(
  value: unknown,
): value is readonly MapAssetSummary[] {
  return Array.isArray(value) && value.every(isMapAssetSummary);
}

/** Comprueba la forma del resultado de importar. */
export function isMapAssetImportResult(
  value: unknown,
): value is MapAssetImportResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status === 'imported') {
    return isMapAssetSummary(value.asset);
  }

  return value.status === 'cancelled';
}

/** Comprueba la forma del resultado de editar. */
export function isMapAssetUpdateResult(
  value: unknown,
): value is MapAssetUpdateResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status === 'updated') {
    return isMapAssetSummary(value.asset);
  }

  return value.status === 'not-found';
}

/** Comprueba la forma del resultado de borrar. */
export function isMapAssetDeleteResult(
  value: unknown,
): value is MapAssetDeleteResult {
  return (
    isRecord(value) &&
    (value.status === 'deleted' || value.status === 'not-found')
  );
}
