/**
 * Contrato compartido de los mapas por mundo.
 *
 * Es un módulo puro: no importa Electron, Node, SQLite, Zod ni React. El
 * proceso principal valida la entrada con Zod, el preload comprueba la forma de
 * las respuestas con estas guardas y el renderer consume los tipos.
 *
 * El contrato no transporta rutas, SQL, stacks ni rutas de assets: solo IDs y
 * metadatos. Las miniaturas se sirven con `wc-asset://` a partir de su ID.
 */
import { UUID_V7_PATTERN } from '../entities/uuid';
import { isAssetSummary, type AssetSummary } from './assets';
import type { MapBounds } from '../maps/bounds';
import type {
  MapDocumentErrorCode,
  MapFeature,
  MapGeometry,
  MapLabel,
  MapLayer,
  MapLayerKind,
  MapPropertyValue,
} from '../maps/document';
import type {
  AnyMapDocument,
  AnyMapDocumentErrorCode,
} from '../maps/document-dispatch';
import type { MapV4BaseKind, MapV4CanvasPresetId } from '../maps/document-v4';
import {
  MAP_LABEL_COLOR_ROLES,
  MAP_LABEL_SIZE_MAX,
  MAP_LABEL_SIZE_MIN,
  MAP_LABEL_TEXT_MAX_LENGTH,
  type MapLabelColorRole,
} from '../maps/kinds';
import type { MapGeoJsonErrorCode } from '../maps/geojson';
import type { MapColorRole, MapStyle } from '../maps/style';
import type { IpcResult } from './result';

/** Límites de paginación por cursor. */
export const MAPS_PAGE_LIMIT_DEFAULT = 50;
export const MAPS_PAGE_LIMIT_MAX = 200;

/** Cursor opaco `${updatedAt}:${id}` del listado de mapas. */
export const MAPS_CURSOR_PATTERN = /^\d+:[0-9a-f-]{36}$/;

/** Límites visibles de nombre y descripción. */
export const MAP_NAME_MAX_LENGTH = 120;
export const MAP_DESCRIPTION_MAX_LENGTH = 1_000;

/** Límites de la miniatura PNG capturada por el visor. */
export const MAP_THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;
export const MAP_THUMBNAIL_MAX_DIMENSION = 1_024;

/** Máximo timestamp representable por `Date`, en milisegundos. */
export const MAP_TIMESTAMP_MAX = 8_640_000_000_000_000;

/** Estado del servicio cuando la base no está disponible. */
export const MAPS_SAFE_MODE = 'safe-mode' as const;

/** Resumen de un mapa para listados y tarjetas. */
export interface MapSummary {
  readonly id: string;
  readonly worldId: string;
  readonly name: string;
  readonly description: string | null;
  readonly layerCount: number;
  readonly featureCount: number;
  readonly thumbnailAssetId: string | null;
  readonly revision: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Detalle de un mapa con su documento ya validado (v3 o v4). */
export interface MapDetail extends MapSummary {
  readonly document: AnyMapDocument | null;
  /** Código estable si el documento guardado no se pudo validar. */
  readonly documentError: AnyMapDocumentErrorCode | null;
  readonly style: MapStyle;
  readonly bounds: MapBounds | null;
}

/** Página de mapas de un mundo. */
export interface MapPage {
  readonly items: readonly MapSummary[];
  readonly nextCursor: string | null;
  /** `false` si la base no está disponible (modo seguro). */
  readonly available: boolean;
}

/** Datos para listar los mapas de un mundo. */
export interface MapListInput {
  readonly worldId: string;
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
}

/** Datos para leer un mapa. */
export interface MapGetInput {
  readonly worldId: string;
  readonly id: string;
}

/**
 * Lienzo inicial de un mapa v4: preset publicado o dimensiones concretas.
 *
 * Las dimensiones se validan en el proceso principal contra los límites
 * compartidos de `document-v4`; aquí solo viaja la intención.
 */
export type MapCreateCanvasInput =
  | { readonly preset: MapV4CanvasPresetId }
  | { readonly width: number; readonly height: number };

/** Datos para crear un mapa. */
export interface MapCreateInput {
  readonly worldId: string;
  readonly name: string;
  readonly description?: string | null | undefined;
  /**
   * Versión del documento con el que nace el mapa.
   *
   * Por defecto 3 para no cambiar el comportamiento de los clientes actuales;
   * 4 crea el lienzo v4 con las seis capas canónicas.
   */
  readonly documentVersion?: 3 | 4 | undefined;
  /**
   * Lienzo inicial de un mapa v4. Si falta, se usa el preset por defecto
   * (2048×1152). Se ignora en documentos v3.
   */
  readonly canvas?: MapCreateCanvasInput | undefined;
  /**
   * Base inicial de un mapa v4: todo tierra (por defecto) o todo mar.
   *
   * Se materializa como fondo y capas por defecto, nunca como operaciones.
   * Se ignora en documentos v3.
   */
  readonly base?: MapV4BaseKind | undefined;
}

/** Datos para editar los metadatos de un mapa. */
export interface MapUpdateInput {
  readonly worldId: string;
  readonly id: string;
  readonly name: string;
  readonly description?: string | null | undefined;
}

/** Datos para duplicar un mapa con un nombre nuevo. */
export interface MapDuplicateInput {
  readonly worldId: string;
  readonly id: string;
  readonly name: string;
}

/** Datos para convertir un mapa v3 en un mapa v4 nuevo. */
export interface MapConvertInput {
  readonly worldId: string;
  readonly id: string;
  readonly name: string;
}

/** Datos para guardar el documento con concurrencia optimista. */
export interface MapSaveInput {
  readonly worldId: string;
  readonly id: string;
  readonly document: AnyMapDocument;
  readonly style: MapStyle;
  readonly bounds: MapBounds | null;
  readonly baseRevision: number;
}

/** Datos para guardar la miniatura PNG de un mapa. */
export interface MapThumbnailInput {
  readonly worldId: string;
  readonly id: string;
  readonly content: Uint8Array;
}

/** Resultado de crear un mapa. */
export type MapCreateResult =
  | { readonly status: 'created'; readonly map: MapDetail }
  | { readonly status: 'name-taken' }
  | { readonly status: 'not-found' };

/** Resultado de editar los metadatos. */
export type MapUpdateResult =
  | { readonly status: 'updated'; readonly map: MapDetail }
  | { readonly status: 'name-taken' }
  | { readonly status: 'not-found' };

/** Resultado de duplicar. */
export type MapDuplicateResult =
  | { readonly status: 'duplicated'; readonly map: MapDetail }
  | { readonly status: 'name-taken' }
  | { readonly status: 'not-found' };

/**
 * Resultado de convertir un mapa v3 a v4.
 *
 * Equivale a `MapCreateResult` con un estado extra para un documento de origen
 * que no sea un v3 válido o que no se pueda convertir: se informa como estado
 * tipado, no como excepción.
 */
export type MapConvertResult =
  MapCreateResult | { readonly status: 'document-invalid' };

/** Resultado de guardar el documento. */
export type MapSaveResult =
  | { readonly status: 'saved'; readonly map: MapDetail }
  | { readonly status: 'conflict'; readonly revision: number }
  | { readonly status: 'not-found' };

/** Resultado de guardar la miniatura. */
export type MapThumbnailResult =
  | { readonly status: 'saved'; readonly map: MapSummary }
  | { readonly status: 'not-found' };

/** Resultado de borrar un mapa (borrado lógico). */
export type MapRemoveResult =
  { readonly status: 'deleted' } | { readonly status: 'not-found' };

/**
 * Exportación de un mapa a un archivo local (#154).
 *
 * El renderer aporta los bytes ya serializados y un nombre sugerido **sin
 * extensión ni rutas**. El proceso principal abre el diálogo nativo, sanea el
 * nombre, valida contenido y tamaño, escribe y devuelve solo el basename.
 */
export const MAP_EXPORT_FORMATS = ['geojson', 'svg', 'png'] as const;

export type MapExportFormat = (typeof MAP_EXPORT_FORMATS)[number];

/** Extensiones canónicas por formato. */
export const MAP_EXPORT_EXTENSIONS: Readonly<Record<MapExportFormat, string>> =
  Object.freeze({
    geojson: 'geojson',
    svg: 'svg',
    png: 'png',
  });

/** Límites de contenido por formato. */
export const MAP_EXPORT_MAX_BYTES: Readonly<Record<MapExportFormat, number>> =
  Object.freeze({
    geojson: 8 * 1024 * 1024,
    svg: 16 * 1024 * 1024,
    png: 32 * 1024 * 1024,
  });

/** Entrada del canal `maps:export`. */
export interface MapExportInput {
  readonly format: MapExportFormat;
  /** Nombre visible sin extensión ni separadores; el main lo sanea. */
  readonly suggestedName: string;
  readonly content: Uint8Array;
}

/** Resultado de exportar un mapa. */
export type MapExportResult =
  | { readonly status: 'saved'; readonly fileName: string }
  | { readonly status: 'cancelled' };

/**
 * Importación GeoJSON de un mapa (#154).
 *
 * El proceso principal abre el diálogo, lee y valida el archivo con la capa
 * destino y devuelve las features listas para que el renderer las aplique como
 * un único paso de historial. Nunca devuelve rutas.
 */
export interface MapImportGeoJsonInput {
  readonly layerId: string;
}

export type MapImportGeoJsonResult =
  | {
      readonly status: 'imported';
      /** Basename del archivo elegido, para mostrarlo en la interfaz. */
      readonly fileName: string;
      readonly layerId: string;
      /** Features de entrada que eran `Multi*` y se aplanaron. */
      readonly flattened: number;
      readonly features: readonly MapFeature[];
    }
  | { readonly status: 'cancelled' }
  | { readonly status: 'invalid'; readonly reason: MapGeoJsonErrorCode };

/**
 * Importación del fondo raster de un mapa (#155).
 *
 * El proceso principal comprueba que el mapa existe, abre el diálogo nativo de
 * una sola imagen, la importa como asset `kind: 'map'` y devuelve solo el
 * resumen. La ruta elegida y los bytes nunca cruzan el IPC.
 */
export interface MapImportBackgroundInput {
  readonly worldId: string;
  readonly mapId: string;
}

export type MapImportBackgroundResult =
  | { readonly status: 'imported'; readonly asset: AssetSummary }
  | { readonly status: 'cancelled' }
  | { readonly status: 'not-found' }
  | { readonly status: 'invalid' };

/**
 * Lectura de los bytes del fondo raster referenciado por el estilo del mapa.
 *
 * Solo se sirve el asset que el documento del mapa referencia, del mismo mundo
 * y con `kind: 'map'`. La respuesta no incluye rutas.
 */
export interface MapReadBackgroundInput {
  readonly worldId: string;
  readonly mapId: string;
  readonly assetId: string;
}

export type MapReadBackgroundResult =
  | {
      readonly status: 'ok';
      readonly content: Uint8Array;
      readonly mime: 'image/webp';
    }
  | { readonly status: 'not-found' };

/** API tipada de mapas expuesta por el preload. */
export interface WorldCraftMapsApi {
  readonly list: (input: MapListInput) => Promise<IpcResult<MapPage>>;
  readonly get: (input: MapGetInput) => Promise<IpcResult<MapDetail | null>>;
  readonly create: (
    input: MapCreateInput,
  ) => Promise<IpcResult<MapCreateResult>>;
  readonly update: (
    input: MapUpdateInput,
  ) => Promise<IpcResult<MapUpdateResult>>;
  readonly duplicate: (
    input: MapDuplicateInput,
  ) => Promise<IpcResult<MapDuplicateResult>>;
  readonly convert: (
    input: MapConvertInput,
  ) => Promise<IpcResult<MapConvertResult>>;
  readonly save: (input: MapSaveInput) => Promise<IpcResult<MapSaveResult>>;
  readonly setThumbnail: (
    input: MapThumbnailInput,
  ) => Promise<IpcResult<MapThumbnailResult>>;
  readonly remove: (input: MapGetInput) => Promise<IpcResult<MapRemoveResult>>;
  readonly export: (
    input: MapExportInput,
  ) => Promise<IpcResult<MapExportResult>>;
  readonly importGeoJson: (
    input: MapImportGeoJsonInput,
  ) => Promise<IpcResult<MapImportGeoJsonResult>>;
  readonly importBackground: (
    input: MapImportBackgroundInput,
  ) => Promise<IpcResult<MapImportBackgroundResult>>;
  readonly readBackground: (
    input: MapReadBackgroundInput,
  ) => Promise<IpcResult<MapReadBackgroundResult>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Guardas de forma del preload, sin Zod.
 *
 * El proceso principal sigue validando documentos, estilos y bounds con los
 * esquemas Zod de `src/main`. El preload es un transporte: no puede requerir
 * `zod` dentro del sandbox y solo comprueba que la respuesta tiene la forma del
 * contrato antes de entregarla al renderer.
 */
const CONTRACT_MAP_LAYER_KINDS = ['region', 'path', 'point'] as const;
const CONTRACT_MAP_COLOR_ROLES = [
  'moss',
  'ochre',
  'prussian',
  'danger',
] as const;
/**
 * Constantes v4 duplicadas a propósito.
 *
 * El preload no puede importar `document-v4.ts` en tiempo de ejecución porque
 * ese módulo carga Zod y el sandbox no lo expone. La guarda solo comprueba la
 * forma somera; las constantes canónicas reales viven en `document-v4.ts` y sus
 * pruebas cubren que no divergen.
 */
const CONTRACT_MAP_V4_LAYER_IDS = [
  'terrain',
  'water',
  'relief',
  'vegetation',
  'routes',
  'annotations',
] as const;
const CONTRACT_MAP_V4_OPERATION_KINDS = [
  'brush',
  'stamp',
  'path',
  'label',
] as const;
/**
 * Límites del canvas v4 duplicados a propósito.
 *
 * Igual que con las capas, el preload no puede importar `document-v4.ts` en
 * tiempo de ejecución porque carga Zod; las pruebas de contrato verifican que
 * estos valores no divergen de `MAP_DOCUMENT_V4_CANVAS_LIMITS`.
 */
const CONTRACT_MAP_V4_CANVAS_LIMITS = {
  minWidth: 256,
  maxWidth: 2_048,
  minHeight: 256,
  maxHeight: 2_048,
} as const;
const CONTRACT_MAP_GEOJSON_ERROR_CODES = [
  'MAP_GEOJSON_INVALID_INPUT',
  'MAP_GEOJSON_TOO_LARGE',
  'MAP_GEOJSON_INVALID_JSON',
  'MAP_GEOJSON_TOO_MANY_FEATURES',
  'MAP_GEOJSON_INVALID_COLLECTION',
  'MAP_GEOJSON_MULTI_GEOMETRY',
  'MAP_GEOJSON_GEOMETRY_COLLECTION',
  'MAP_GEOJSON_UNSUPPORTED_GEOMETRY',
  'MAP_GEOJSON_INVALID_GEOMETRY',
  'MAP_GEOJSON_POLYGON_HOLES',
  'MAP_GEOJSON_INVALID_LAYER',
  'MAP_GEOJSON_LAYER_MISMATCH',
  'MAP_GEOJSON_TOO_MANY_VERTICES',
] as const;

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** Indica si un valor es un tipo de capa admitido. */
export function isMapLayerKind(value: unknown): value is MapLayerKind {
  return (
    typeof value === 'string' &&
    (CONTRACT_MAP_LAYER_KINDS as readonly string[]).includes(value)
  );
}

/** Indica si un valor es un tipo de geometría admitido. */
export function isMapGeometryType(
  value: unknown,
): value is MapGeometry['type'] {
  return value === 'Point' || value === 'LineString' || value === 'Polygon';
}

/** Indica si un valor es una capa del documento con la forma esperada. */
export function isMapLayer(value: unknown): value is MapLayer {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    isMapLayerKind(value.kind) &&
    typeof value.visible === 'boolean' &&
    typeof value.locked === 'boolean' &&
    isMapLayerStyle(value.style)
  );
}

function isMapPosition(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    Number.isFinite(value[0]) &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[1])
  );
}

function isMapPropertyValue(value: unknown): value is MapPropertyValue {
  return (
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function isClosedPositionRing(
  ring: readonly (readonly [number, number])[],
): boolean {
  const first = ring[0];
  const last = ring[ring.length - 1];

  if (first === undefined || last === undefined) {
    return false;
  }

  return (
    Math.abs(first[0] - last[0]) <= 1e-9 && Math.abs(first[1] - last[1]) <= 1e-9
  );
}

function isMapGeometry(value: unknown): value is MapGeometry {
  if (!isRecord(value) || !isMapGeometryType(value.type)) {
    return false;
  }

  const coordinates = value.coordinates;

  switch (value.type) {
    case 'Point':
      return isMapPosition(coordinates);
    case 'LineString':
      return (
        Array.isArray(coordinates) &&
        coordinates.length >= 2 &&
        coordinates.every(isMapPosition)
      );
    case 'Polygon':
      return (
        Array.isArray(coordinates) &&
        coordinates.length >= 1 &&
        coordinates.every(
          (ring) =>
            Array.isArray(ring) &&
            ring.length >= 4 &&
            ring.every(isMapPosition) &&
            isClosedPositionRing(
              ring as readonly (readonly [number, number])[],
            ),
        )
      );
  }
}

function isMapLabelColorRole(value: unknown): value is MapLabelColorRole {
  return (
    typeof value === 'string' &&
    (MAP_LABEL_COLOR_ROLES as readonly string[]).includes(value)
  );
}

function isMapLabel(value: unknown): value is MapLabel {
  return (
    isRecord(value) &&
    typeof value.text === 'string' &&
    value.text.length >= 1 &&
    value.text.length <= MAP_LABEL_TEXT_MAX_LENGTH &&
    typeof value.size === 'number' &&
    Number.isInteger(value.size) &&
    value.size >= MAP_LABEL_SIZE_MIN &&
    value.size <= MAP_LABEL_SIZE_MAX &&
    (value.color === null || isMapLabelColorRole(value.color)) &&
    typeof value.halo === 'boolean'
  );
}

/** Indica si un valor es una feature del documento con la forma esperada. */
export function isMapFeature(value: unknown): value is MapFeature {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.layerId === 'string' &&
    isMapGeometry(value.geometry) &&
    isRecord(value.properties) &&
    Object.values(value.properties).every(isMapPropertyValue) &&
    (value.label === undefined || isMapLabel(value.label))
  );
}

function isMapLayerStyle(value: unknown): boolean {
  return (
    isRecord(value) &&
    (value.fill === null || isContractColorRole(value.fill)) &&
    (value.stroke === null || isContractColorRole(value.stroke)) &&
    (value.width === null ||
      (typeof value.width === 'number' &&
        Number.isFinite(value.width) &&
        value.width >= 0.5 &&
        value.width <= 8)) &&
    (value.opacity === null ||
      (typeof value.opacity === 'number' &&
        Number.isFinite(value.opacity) &&
        value.opacity >= 0 &&
        value.opacity <= 1))
  );
}

function isContractColorRole(value: unknown): value is MapColorRole {
  return (
    typeof value === 'string' &&
    (CONTRACT_MAP_COLOR_ROLES as readonly string[]).includes(value)
  );
}

function isMapFamilyStyle(value: unknown): boolean {
  return (
    isRecord(value) &&
    (value.fill === null || isContractColorRole(value.fill)) &&
    (value.stroke === null || isContractColorRole(value.stroke)) &&
    typeof value.width === 'number' &&
    Number.isFinite(value.width) &&
    value.width >= 0.5 &&
    value.width <= 8 &&
    typeof value.opacity === 'number' &&
    Number.isFinite(value.opacity) &&
    value.opacity >= 0 &&
    value.opacity <= 1
  );
}

function isMapV4CanvasDimension(
  value: unknown,
  min: number,
  max: number,
): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function isMapV4Canvas(value: unknown): boolean {
  return (
    isRecord(value) &&
    isMapV4CanvasDimension(
      value.width,
      CONTRACT_MAP_V4_CANVAS_LIMITS.minWidth,
      CONTRACT_MAP_V4_CANVAS_LIMITS.maxWidth,
    ) &&
    isMapV4CanvasDimension(
      value.height,
      CONTRACT_MAP_V4_CANVAS_LIMITS.minHeight,
      CONTRACT_MAP_V4_CANVAS_LIMITS.maxHeight,
    ) &&
    typeof value.background === 'string' &&
    typeof value.metersPerPixel === 'number' &&
    Number.isFinite(value.metersPerPixel) &&
    value.metersPerPixel > 0
  );
}

interface ContractMapV4Layer {
  readonly id: string;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly opacity: number;
}

function isMapV4Layer(value: unknown): value is ContractMapV4Layer {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    (CONTRACT_MAP_V4_LAYER_IDS as readonly string[]).includes(value.id) &&
    typeof value.visible === 'boolean' &&
    typeof value.locked === 'boolean' &&
    typeof value.opacity === 'number' &&
    Number.isFinite(value.opacity) &&
    value.opacity >= 0 &&
    value.opacity <= 1
  );
}

/**
 * Guarda estructural somera de una operación v4.
 *
 * No recorre los puntos ni comprueba los límites completos: eso es del dominio
 * (`document-v4.ts`). Solo verifica el campo mínimo de cada tipo para que una
 * respuesta con la forma equivocada no cruce el puente.
 */
function isMapV4Operation(value: unknown): boolean {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.layerId !== 'string' ||
    typeof value.kind !== 'string' ||
    !(CONTRACT_MAP_V4_OPERATION_KINDS as readonly string[]).includes(
      value.kind,
    ) ||
    typeof value.seed !== 'number' ||
    !Number.isInteger(value.seed) ||
    value.seed < 0 ||
    value.seed > 0xffff_ffff
  ) {
    return false;
  }

  switch (value.kind) {
    case 'brush':
      return (
        (value.layerId === 'terrain' || value.layerId === 'water') &&
        Array.isArray(value.points) &&
        value.points.length > 0 &&
        typeof value.size === 'number' &&
        typeof value.color === 'string'
      );
    case 'stamp':
      return (
        ((value.stamp === 'forest' && value.layerId === 'vegetation') ||
          (value.stamp === 'mountain' && value.layerId === 'relief')) &&
        typeof value.x === 'number' &&
        Number.isFinite(value.x) &&
        typeof value.y === 'number' &&
        Number.isFinite(value.y)
      );
    case 'path':
      return (
        value.layerId === 'routes' &&
        Array.isArray(value.points) &&
        value.points.length > 0 &&
        (value.rank === 'primary' || value.rank === 'secondary')
      );
    case 'label':
      return (
        value.layerId === 'annotations' &&
        typeof value.text === 'string' &&
        value.text.length > 0 &&
        (value.role === 'label' || value.role === 'icon')
      );
    default:
      return false;
  }
}

/**
 * Indica si un valor es un documento de mapa v3 o v4 con la forma esperada.
 *
 * El preload solo comprueba la forma: el proceso principal valida las reglas
 * completas con Zod. v1 y v2 se migran en el proceso principal y v5 o superior
 * se rechazan, así que ninguno pasa esta guarda. En v4 las capas deben ser las
 * seis canónicas exactamente una vez; el orden puede ser cualquiera.
 */
export function isMapDocument(value: unknown): value is AnyMapDocument {
  if (!isRecord(value) || value.format !== 'world-craft-map') {
    return false;
  }

  if (value.version === 3) {
    return (
      Array.isArray(value.layers) &&
      value.layers.every(isMapLayer) &&
      Array.isArray(value.features) &&
      value.features.every(isMapFeature)
    );
  }

  if (value.version === 4) {
    if (
      !isMapV4Canvas(value.canvas) ||
      !Array.isArray(value.layers) ||
      value.layers.length !== CONTRACT_MAP_V4_LAYER_IDS.length
    ) {
      return false;
    }

    const layerIds = new Set<string>();

    for (const layer of value.layers) {
      if (!isMapV4Layer(layer) || layerIds.has(layer.id)) {
        return false;
      }

      layerIds.add(layer.id);
    }

    return (
      Array.isArray(value.operations) &&
      value.operations.every(isMapV4Operation)
    );
  }

  return false;
}

function isMapBackground(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.assetId === 'string' &&
    UUID_V7_PATTERN.test(value.assetId) &&
    isRecord(value.bounds) &&
    typeof value.bounds.west === 'number' &&
    Number.isFinite(value.bounds.west) &&
    typeof value.bounds.south === 'number' &&
    Number.isFinite(value.bounds.south) &&
    typeof value.bounds.east === 'number' &&
    Number.isFinite(value.bounds.east) &&
    typeof value.bounds.north === 'number' &&
    Number.isFinite(value.bounds.north) &&
    value.bounds.west <= value.bounds.east &&
    value.bounds.south <= value.bounds.north &&
    typeof value.opacity === 'number' &&
    Number.isFinite(value.opacity) &&
    value.opacity >= 0 &&
    value.opacity <= 1
  );
}

function isMapStyle(value: unknown): value is MapStyle {
  return (
    isRecord(value) &&
    value.format === 'world-craft-map-style' &&
    value.version === 3 &&
    (value.background === null || isMapBackground(value.background)) &&
    isMapFamilyStyle(value.region) &&
    isMapFamilyStyle(value.path) &&
    isMapFamilyStyle(value.point)
  );
}

function isNullableMapBounds(value: unknown): value is MapBounds | null {
  if (value === null) {
    return true;
  }

  return (
    isRecord(value) &&
    typeof value.west === 'number' &&
    Number.isFinite(value.west) &&
    value.west >= -180 &&
    value.west <= 180 &&
    typeof value.south === 'number' &&
    Number.isFinite(value.south) &&
    value.south >= -90 &&
    value.south <= 90 &&
    typeof value.east === 'number' &&
    Number.isFinite(value.east) &&
    value.east >= -180 &&
    value.east <= 180 &&
    typeof value.north === 'number' &&
    Number.isFinite(value.north) &&
    value.north >= -90 &&
    value.north <= 90 &&
    value.west <= value.east &&
    value.south <= value.north &&
    (value.zoom === null ||
      (typeof value.zoom === 'number' &&
        Number.isFinite(value.zoom) &&
        value.zoom >= 0 &&
        value.zoom <= 24))
  );
}

/** Comprueba la forma de un resumen de mapa. */
export function isMapSummary(value: unknown): value is MapSummary {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.worldId === 'string' &&
    typeof value.name === 'string' &&
    (value.description === null || typeof value.description === 'string') &&
    isNonNegativeInteger(value.layerCount) &&
    isNonNegativeInteger(value.featureCount) &&
    (value.thumbnailAssetId === null ||
      typeof value.thumbnailAssetId === 'string') &&
    isPositiveInteger(value.revision) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

/** Comprueba la forma de una lista de resúmenes. */
export function isMapSummaryList(
  value: unknown,
): value is readonly MapSummary[] {
  return Array.isArray(value) && value.every(isMapSummary);
}

/** Comprueba la forma de un detalle de mapa. */
export function isMapDetail(value: unknown): value is MapDetail {
  if (!isMapSummary(value) || !isRecord(value)) {
    return false;
  }

  return (
    (value.document === null || isMapDocument(value.document)) &&
    (value.documentError === null || typeof value.documentError === 'string') &&
    isMapStyle(value.style) &&
    isNullableMapBounds(value.bounds)
  );
}

/** Comprueba la forma de una página de mapas. */
export function isMapPage(value: unknown): value is MapPage {
  return (
    isRecord(value) &&
    isMapSummaryList(value.items) &&
    (value.nextCursor === null || typeof value.nextCursor === 'string') &&
    typeof value.available === 'boolean'
  );
}

/** Comprueba el resultado de crear. */
export function isMapCreateResult(value: unknown): value is MapCreateResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status === 'created') {
    return isMapDetail(value.map);
  }

  return value.status === 'name-taken' || value.status === 'not-found';
}

/** Comprueba el resultado de convertir. */
export function isMapConvertResult(value: unknown): value is MapConvertResult {
  if (isMapCreateResult(value)) {
    return true;
  }

  return isRecord(value) && value.status === 'document-invalid';
}

/** Comprueba el resultado de editar. */
export function isMapUpdateResult(value: unknown): value is MapUpdateResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status === 'updated') {
    return isMapDetail(value.map);
  }

  return value.status === 'name-taken' || value.status === 'not-found';
}

/** Comprueba el resultado de duplicar. */
export function isMapDuplicateResult(
  value: unknown,
): value is MapDuplicateResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status === 'duplicated') {
    return isMapDetail(value.map);
  }

  return value.status === 'name-taken' || value.status === 'not-found';
}

/** Comprueba el resultado de guardar. */
export function isMapSaveResult(value: unknown): value is MapSaveResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status === 'saved') {
    return isMapDetail(value.map);
  }

  if (value.status === 'conflict') {
    return isPositiveInteger(value.revision);
  }

  return value.status === 'not-found';
}

/** Comprueba el resultado de la miniatura. */
export function isMapThumbnailResult(
  value: unknown,
): value is MapThumbnailResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status === 'saved') {
    return isMapSummary(value.map);
  }

  return value.status === 'not-found';
}

/** Comprueba el resultado del borrado. */
export function isMapRemoveResult(value: unknown): value is MapRemoveResult {
  return (
    isRecord(value) &&
    (value.status === 'deleted' || value.status === 'not-found')
  );
}

/** Comprueba el resultado de exportación. */
export function isMapExportResult(value: unknown): value is MapExportResult {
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

/** Comprueba el resultado de importación GeoJSON. */
export function isMapImportGeoJsonResult(
  value: unknown,
): value is MapImportGeoJsonResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status === 'cancelled') {
    return true;
  }

  if (value.status === 'invalid') {
    return (
      typeof value.reason === 'string' &&
      (CONTRACT_MAP_GEOJSON_ERROR_CODES as readonly string[]).includes(
        value.reason,
      )
    );
  }

  if (value.status !== 'imported') {
    return false;
  }

  return (
    typeof value.fileName === 'string' &&
    value.fileName.length > 0 &&
    value.fileName.length <= 255 &&
    !value.fileName.includes('/') &&
    !value.fileName.includes('\\') &&
    typeof value.layerId === 'string' &&
    isNonNegativeInteger(value.flattened) &&
    Array.isArray(value.features) &&
    value.features.every(isMapFeature)
  );
}

/** Comprueba el resultado de importación del fondo raster. */
export function isMapImportBackgroundResult(
  value: unknown,
): value is MapImportBackgroundResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status === 'imported') {
    return isAssetSummary(value.asset);
  }

  return (
    value.status === 'cancelled' ||
    value.status === 'not-found' ||
    value.status === 'invalid'
  );
}

/** Comprueba el resultado de lectura del fondo raster. */
export function isMapReadBackgroundResult(
  value: unknown,
): value is MapReadBackgroundResult {
  if (!isRecord(value) || typeof value.status !== 'string') {
    return false;
  }

  if (value.status !== 'ok') {
    return value.status === 'not-found';
  }

  return (
    value.content instanceof Uint8Array &&
    value.content.byteLength > 0 &&
    value.mime === 'image/webp'
  );
}

export type { MapDocumentErrorCode };
