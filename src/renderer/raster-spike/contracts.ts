/**
 * Contratos del spike de lienzo raster (#161).
 *
 * Módulo puro y aislado: no importa `src/shared`, no toca IPC, no usa red ni
 * conoce el DOM. Define el documento de laboratorio (borrador de lo que será el
 * documento v4), las operaciones deterministas, la cámara y la interfaz común
 * que implementan ambos motores (Canvas 2D y WebGL2).
 *
 * El `bbox` de cada operación no forma parte del documento serializado: se
 * deriva en memoria con `geometry.operationBounds` y lo usan el índice espacial,
 * el deshacer y la exportación.
 */

/** Identificador del esquema del documento de laboratorio. */
export const RASTER_DOCUMENT_SCHEMA = 'world-craft/raster-spike';

/** Versión del esquema de laboratorio (no es todavía el documento v4). */
export const RASTER_DOCUMENT_VERSION = 1;

/** Capas canónicas, de abajo arriba. El orden es parte del contrato. */
export const RASTER_LAYER_IDS = [
  'terrain',
  'water',
  'relief',
  'vegetation',
  'routes',
  'annotations',
] as const;

/** Identificador de una capa del lienzo. */
export type RasterLayerId = (typeof RASTER_LAYER_IDS)[number];

/** Tamaños de documento admitidos por el spike (16:9). */
export const RASTER_DOCUMENT_SIZES = [
  { id: '2048', width: 2_048, height: 1_152 },
  { id: '4096', width: 4_096, height: 2_304 },
] as const;

/** Identificador legible de un tamaño de documento. */
export type RasterDocumentSizeId = (typeof RASTER_DOCUMENT_SIZES)[number]['id'];

/** Límites duros de validación del documento de laboratorio. */
export const RASTER_DOCUMENT_LIMITS = {
  maxOperations: 20_000,
  maxPointsPerOperation: 4_096,
  maxTextLength: 240,
  maxNameLength: 160,
  maxIdLength: 128,
  maxBrushSize: 1_024,
  maxPathWidth: 512,
  maxStampSize: 4_096,
  maxLabelSize: 512,
  maxAtlasVariants: 8,
} as const;

/** Límite de inglete de los caminos; compartido por geometría y triangulación. */
export const RASTER_PATH_MITER_LIMIT = 4;

/** Estrategias de deshacer medidas por el spike. */
export const RASTER_UNDO_STRATEGIES = [
  'layer-replay',
  'dirty-replay',
  'region-snapshot',
] as const;

/** Estrategia de deshacer. */
export type RasterUndoStrategy = (typeof RASTER_UNDO_STRATEGIES)[number];

/** Motor del lienzo. */
export type RasterEngineKind = 'canvas2d' | 'webgl2';

/** Escalas de exportación PNG admitidas. */
export const RASTER_EXPORT_SCALES = [1, 2, 4] as const;

/** Escala de exportación PNG. */
export type RasterExportScale = (typeof RASTER_EXPORT_SCALES)[number];

/** Punto en coordenadas del documento (píxeles, origen arriba a la izquierda). */
export interface RasterPoint {
  readonly x: number;
  readonly y: number;
}

/** Rectángulo alineado a los ejes en coordenadas del documento. */
export interface RasterRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Cámara de vista: desplazamiento del documento y píxeles de pantalla por píxel. */
export interface RasterCamera {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

/** Tamaño del viewport en píxeles de pantalla. */
export interface RasterViewport {
  readonly width: number;
  readonly height: number;
}

/** Capa del documento. */
export interface RasterLayer {
  readonly id: RasterLayerId;
  readonly opacity: number;
  readonly visible: boolean;
}

interface RasterOperationBase {
  readonly id: string;
  readonly layerId: RasterLayerId;
  readonly seed: number;
}

/** Trazo libre de terreno o agua. */
export interface RasterBrushOperation extends RasterOperationBase {
  readonly kind: 'brush';
  readonly layerId: 'terrain' | 'water';
  readonly points: readonly RasterPoint[];
  readonly size: number;
  readonly opacity: number;
  readonly roughness: number;
  readonly biomeColor: string;
}

/** Tipo de sello procedural. */
export type RasterStampKind = 'forest' | 'mountain';

/** Sello de bosque o montaña. */
export interface RasterStampOperation extends RasterOperationBase {
  readonly kind: 'stamp';
  readonly layerId: 'relief' | 'vegetation';
  readonly stamp: RasterStampKind;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly rotation: number;
  readonly variant: number;
}

/** Jerarquía de un camino. */
export type RasterPathRank = 'primary' | 'secondary';

/** Camino primario o secundario. */
export interface RasterPathOperation extends RasterOperationBase {
  readonly kind: 'path';
  readonly layerId: 'routes';
  readonly points: readonly RasterPoint[];
  readonly width: number;
  readonly color: string;
  readonly rank: RasterPathRank;
}

/** Papel de una anotación editable sobre el raster. */
export type RasterLabelRole = 'label' | 'icon';

/** Etiqueta o icono editable. */
export interface RasterLabelOperation extends RasterOperationBase {
  readonly kind: 'label';
  readonly layerId: 'annotations';
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly color: string;
  readonly role: RasterLabelRole;
  /** Color del halo; cadena vacía para desactivarlo. */
  readonly halo: string;
}

/** Operación determinista del documento. */
export type RasterOperation =
  | RasterBrushOperation
  | RasterStampOperation
  | RasterPathOperation
  | RasterLabelOperation;

/** Documento de laboratorio. */
export interface RasterDocument {
  readonly schema: typeof RASTER_DOCUMENT_SCHEMA;
  readonly version: typeof RASTER_DOCUMENT_VERSION;
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly layers: readonly RasterLayer[];
  readonly operations: readonly RasterOperation[];
}

/** Ajustes de previsualización de pincel. */
export interface RasterBrushPreview {
  readonly layerId: 'terrain' | 'water';
  readonly size: number;
  readonly opacity: number;
  readonly roughness: number;
  readonly biomeColor: string;
}

/** Motivo por el que un motor no puede usarse. */
export type RasterUnavailableReason =
  | 'webgl2-unavailable'
  | 'shader-compile'
  | 'framebuffer-incomplete'
  | 'max-texture-size'
  | 'exception';

/** Disponibilidad declarada por un motor. */
export interface RasterAvailability {
  readonly status: 'available' | 'unsupported';
  /** `UNMASKED_RENDERER_WEBGL` cuando el navegador lo expone. */
  readonly renderer: string | null;
  readonly reason: RasterUnavailableReason | null;
}

/** Motivo de fallo de exportación. */
export type RasterExportFailureReason =
  | 'unsupported'
  | 'pixel-budget'
  | 'byte-budget'
  | 'encoding-failed'
  | 'invalid-state';

/** Resultado de una exportación PNG. */
export type RasterPngExport =
  | {
      readonly ok: true;
      readonly bytes: Uint8Array;
      readonly mime: 'image/png';
      readonly width: number;
      readonly height: number;
      readonly scale: RasterExportScale;
    }
  | { readonly ok: false; readonly reason: RasterExportFailureReason };

/** Resultado de una exportación SVG. */
export type RasterSvgExport =
  | { readonly ok: true; readonly svg: string; readonly bytes: number }
  | {
      readonly ok: false;
      readonly reason: RasterExportFailureReason;
      /** Bytes UTF-8 reales generados antes de fallar o superar el límite. */
      readonly attemptedBytes: number;
    };

/** Tiempos medidos por un motor. Las listas están acotadas por la sesión. */
export interface RasterEngineTimings {
  readonly loadMs: number | null;
  readonly previewMs: readonly number[];
  readonly commitMs: readonly number[];
  readonly undoMs: readonly number[];
  readonly redoMs: readonly number[];
  readonly exportPngMs: readonly number[];
  readonly exportSvgMs: readonly number[];
  readonly undoStrategy: RasterUndoStrategy;
}

/** Memoria aproximada del motor (canvas, atlas e historial). */
export interface RasterEngineMemory {
  readonly layerBytes: number;
  readonly atlasBytes: number;
  readonly historyBytes: number;
  readonly totalBytes: number;
  readonly peakBytes: number;
}

/**
 * Interfaz común de los dos motores del spike.
 *
 * `load` es síncrono porque el atlas es procedural y no hay E/S. La UI que
 * monte el laboratorio decide cuándo llamar a `compose`; `preview` y `commit`
 * solo actualizan el estado del motor.
 */
export interface RasterEngine {
  readonly kind: RasterEngineKind;
  availability(): RasterAvailability;
  load(document: RasterDocument): void;
  preview(brush: RasterBrushPreview, point: RasterPoint | null): void;
  commit(operation: RasterOperation): void;
  undo(): boolean;
  redo(): boolean;
  compose(camera: RasterCamera, viewport: RasterViewport): void;
  exportPng(scale: RasterExportScale): Promise<RasterPngExport>;
  exportSvg(): Promise<RasterSvgExport>;
  timings(): RasterEngineTimings;
  memory(): RasterEngineMemory;
  dispose(): void;
}

/** Comprueba si un par ancho/alto es uno de los tamaños admitidos. */
export function isRasterDocumentSize(width: number, height: number): boolean {
  return RASTER_DOCUMENT_SIZES.some(
    (size) => size.width === width && size.height === height,
  );
}

/** Capas por defecto del documento: todas visibles y opacas. */
export function createDefaultRasterLayers(): readonly RasterLayer[] {
  return RASTER_LAYER_IDS.map((id) => ({
    id,
    opacity: 1,
    visible: true,
  }));
}

/** Comprueba si una cadena es un identificador de capa canónico. */
export function isRasterLayerId(value: string): value is RasterLayerId {
  return (RASTER_LAYER_IDS as readonly string[]).includes(value);
}
