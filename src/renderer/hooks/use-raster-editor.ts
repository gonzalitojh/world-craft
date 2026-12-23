/**
 * Hook del editor raster v4 (#191, rebanada 172B).
 *
 * Concentra el documento v4, el autoguardado con conflicto, el guardado
 * explícito, la salida con cambios, la medida efímera y la miniatura del mapa.
 * No conoce WebGL ni la cámara: la vista le entrega puntos del documento ya
 * convertidos. No importa MapLibre ni Terra Draw.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { MapDetail } from '../../shared/contracts/maps';
import { splitMapBrushPoints } from '../../shared/maps/deterministic';
import {
  MAP_DOCUMENT_V4_COORDINATE_DECIMALS,
  MAP_DOCUMENT_V4_LIMITS,
  byteLength,
  serializeMapDocumentV4Compact,
  type MapDocumentV4,
  type MapV4LayerId,
  type MapV4Operation,
  type MapV4Point,
  type MapV4StampKind,
} from '../../shared/maps/document-v4';
import {
  expandBoundsV4,
  operationBoundsV4,
  pointsBoundsV4,
  type MapV4Rect,
} from '../../shared/maps/geometry-v4';
import {
  addMapV4Operation,
  addMapV4Operations,
  createMapV4Operation,
  removeMapV4Operation,
} from '../../shared/maps/operations-v4';
import { scatterMapV4Stamps } from '../../shared/maps/scatter-v4';
import type { MapStyle } from '../../shared/maps/style';
import { useI18n } from '../i18n/provider';
import {
  createMapAutosave,
  resolveSaveAlert,
  type MapAutosaveController,
  type MapAutosaveSaveResult,
  type MapAutosaveSnapshot,
} from '../maps/editor/autosave';
import {
  formatMeasureAreaValue,
  formatMeasureDistanceValue,
} from '../maps/editor/measure';
import {
  moveRasterLayer,
  rasterLayerAcceptsTool,
  resolveRasterStampLayerId,
  resolveRasterToolOwnerLayerId,
  setRasterLayerLocked,
  setRasterLayerOpacity,
  setRasterLayerVisible,
  setRasterMetersPerPixel,
  type RasterLayerDirection,
} from '../raster/layers';
import { measureRasterArea, measureRasterDistance } from '../raster/measure';
import { exportRasterMapThumbnail } from '../raster/export-png';

/** Modo de la herramienta Medir. Solo de sesión. */
export type RasterMeasureMode = 'distance' | 'area';

/** Submodo de la herramienta Tierra/Mar que origina un trazo. */
export type RasterStrokeMode = 'land' | 'sea' | 'smooth';

/** Estado de la miniatura del mapa, independiente del guardado. */
export type RasterThumbnailState = 'idle' | 'pending' | 'success' | 'error';

/** Estado efímero de la medida raster. */
export interface RasterMeasureState {
  readonly active: boolean;
  readonly mode: RasterMeasureMode;
  readonly points: readonly MapV4Point[];
  readonly finished: boolean;
}

const EMPTY_MEASURE: RasterMeasureState = Object.freeze({
  active: false,
  mode: 'distance',
  points: Object.freeze([]),
  finished: false,
});

/**
 * Editabilidad derivada de la capa activa.
 *
 * `hidden-locked` indica que la capa está oculta y bloqueada a la vez. La
 * selección de una capa no editable sigue permitida: solo informa de que las
 * próximas acciones de dibujo no pueden aplicarse.
 */
export type RasterActiveLayerStatus =
  'editable' | 'hidden' | 'locked' | 'hidden-locked';

/**
 * Estado efímero del trazo de pincel.
 *
 * Captura la capa, el submodo Tierra/Mar y la instantánea del pincel al
 * iniciar: el commit usa exactamente esos valores aunque la selección o el
 * pincel cambien durante el gesto. El pincel compartido nunca se muta desde
 * aquí.
 */
export interface RasterStrokeState {
  readonly active: boolean;
  /** Capa capturada al iniciar el trazo; `null` si no hay trazo. */
  readonly layerId: MapV4LayerId | null;
  /** Submodo capturado al iniciar el trazo; `null` si es el pincel genérico. */
  readonly mode: RasterStrokeMode | null;
  /** Instantánea del pincel capturada al iniciar el trazo; `null` si no hay trazo. */
  readonly brush: RasterBrushConfig | null;
  readonly points: readonly MapV4Point[];
}

const EMPTY_STROKE: RasterStrokeState = Object.freeze({
  active: false,
  layerId: null,
  mode: null,
  brush: null,
  points: Object.freeze([]),
});

/**
 * Estado efímero del borrador de caminos.
 *
 * El color y el ancho se capturan al iniciar el borrador para que la
 * previsualización y la operación confirmada sean exactamente iguales aunque
 * el pincel cambie mientras se añaden puntos.
 */
export interface RasterPathState {
  readonly active: boolean;
  readonly points: readonly MapV4Point[];
  /** Color del pincel capturado al iniciar; `null` si no hay borrador. */
  readonly color: string | null;
  /** Ancho derivado del pincel y acotado a v4; `null` si no hay borrador. */
  readonly width: number | null;
}

const EMPTY_PATH: RasterPathState = Object.freeze({
  active: false,
  points: Object.freeze([]),
  color: null,
  width: null,
});

/**
 * Estado efímero del borrador de pincel.
 *
 * Acumula las operaciones de la capa capturada que el gesto ha intersectado:
 * la vista las previsualiza como zona a borrar y solo el commit las elimina,
 * en un único paso de historial. Cancelar o perder la captura descarta el
 * borrador sin modificar el documento.
 */
export interface RasterEraseState {
  readonly active: boolean;
  /** Capa capturada al iniciar el gesto; `null` si no hay borrador. */
  readonly layerId: MapV4LayerId | null;
  readonly points: readonly MapV4Point[];
  /** Operaciones intersectadas acumuladas que se eliminarán al confirmar. */
  readonly operations: readonly MapV4Operation[];
}

const EMPTY_ERASE: RasterEraseState = Object.freeze({
  active: false,
  layerId: null,
  points: Object.freeze([]),
  operations: Object.freeze([]),
});

/**
 * Configuración de la brocha de área.
 *
 * Se captura al iniciar el gesto y no se relee durante el arrastre: el
 * reparto confirmado usa exactamente estos parámetros aunque la vista cambie
 * la selección mientras el gesto sigue activo.
 */
export interface RasterAreaBrushConfig {
  /** Tipo de sello que reparte el gesto. */
  readonly stamp: MapV4StampKind;
  /** Sellos pedidos por cada 1 000 px² del área. */
  readonly density: number;
  /** Radio base del sello en píxeles. */
  readonly radius: number;
  /** Escala mínima (inclusive) del sello. */
  readonly minScale: number;
  /** Escala máxima (inclusive) del sello. */
  readonly maxScale: number;
  /** Distancia mínima centro-centro entre sellos, en píxeles. */
  readonly minSeparation: number;
  /** Semilla del PRNG del reparto. */
  readonly seed: number;
}

/** Capa que puede recibir sellos de área: vegetación o relieve. */
export type RasterAreaLayerId = 'vegetation' | 'relief';

/**
 * Estado efímero del gesto de brocha de área.
 *
 * Acumula los puntos del arrastre y la configuración capturada al iniciar: el
 * commit reparte sellos deterministas sobre el área dibujada y solo entonces
 * toca documento e historial. Cancelar descarta el borrador sin cambios.
 */
export interface RasterAreaState {
  readonly active: boolean;
  /** Capa capturada al iniciar el gesto; `null` si no hay gesto. */
  readonly layerId: RasterAreaLayerId | null;
  /** Configuración capturada al iniciar el gesto; `null` si no hay gesto. */
  readonly brush: RasterAreaBrushConfig | null;
  readonly points: readonly MapV4Point[];
}

const EMPTY_AREA: RasterAreaState = Object.freeze({
  active: false,
  layerId: null,
  brush: null,
  points: Object.freeze([]),
});

/** Configuración efímera del pincel. Se inicializa con RASTER_BRUSH_PRESET. */
export interface RasterBrushConfig {
  readonly size: number;
  readonly opacity: number;
  readonly roughness: number;
  readonly density: number;
  readonly color: string;
  readonly variant: number;
}

/**
 * Radio mínimo del pincel del submodo Suavizar de Tierra/Mar: el trazo suave
 * nunca es más fino que este tamaño.
 */
export const RASTER_SMOOTH_BRUSH_SIZE = 128;

/** Opacidad fija del pincel del submodo Suavizar de Tierra/Mar. */
export const RASTER_SMOOTH_BRUSH_OPACITY = 0.2;

/** Cota inferior del tamaño del pincel (el esquema v4 no exporta estas cotas). */
const RASTER_BRUSH_SIZE_MIN = 0.5;
/** Cota superior del tamaño del pincel. */
const RASTER_BRUSH_SIZE_MAX = 1_024;
/** Patrón de color `#rrggbb`, igual que el esquema v4. */
const RASTER_BRUSH_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** Límite de operaciones que conserva el historial de deshacer/rehacer. */
const RASTER_HISTORY_LIMIT = 100;

/** Cuota del documento v4 que puede agotarse durante la edición. */
export type RasterCapacityQuota = 'operations' | 'strokes' | 'stamps' | 'bytes';

/** Nivel preventivo de capacidad del documento. */
export type RasterCapacityLevel = 'ok' | 'warning' | 'full';

/** Capacidad derivada del documento actual y de las cuotas de v4. */
export interface RasterCapacityState {
  readonly level: RasterCapacityLevel;
  /** Cuota más restrictiva en este momento. */
  readonly quota: RasterCapacityQuota;
  /** Consumo de la cuota más restrictiva, en su unidad. */
  readonly used: number;
  /** Techo de la cuota más restrictiva, en su unidad. */
  readonly limit: number;
  /** Proporción consumida de la cuota, entre 0 y 1 o superior si se supera. */
  readonly ratio: number;
}

/** Umbral a partir del cual se avisa de que la cuota está cerca. */
const RASTER_CAPACITY_WARNING_RATIO = 0.9;

interface RasterCapacityReading {
  readonly quota: RasterCapacityQuota;
  readonly used: number;
  readonly limit: number;
}

/**
 * Caché por identidad del documento.
 *
 * Los documentos v4 son inmutables y cada edición crea uno nuevo, así que los
 * guards pueden reutilizar el cálculo de la misma referencia sin serializar de
 * nuevo el documento completo en cada gesto.
 */
const capacityCache = new WeakMap<MapDocumentV4, RasterCapacityState>();

/**
 * Deriva el consumo de las cuatro cuotas del documento v4.
 *
 * Usa las mismas constantes que la validación y mide los bytes con la
 * serialización compacta, que es la forma exacta que comprueba el guardado.
 * La cuota con mayor proporción consumida es la que determina el nivel.
 */
export function resolveRasterCapacity(
  document: MapDocumentV4,
): RasterCapacityState {
  const cached = capacityCache.get(document);

  if (cached !== undefined) {
    return cached;
  }

  let strokeCount = 0;
  let stampCount = 0;

  for (const operation of document.operations) {
    if (operation.kind === 'brush') {
      strokeCount += 1;
    } else if (operation.kind === 'stamp') {
      stampCount += 1;
    }
  }

  const readings: readonly [RasterCapacityReading, ...RasterCapacityReading[]] =
    [
      {
        quota: 'operations',
        used: document.operations.length,
        limit: MAP_DOCUMENT_V4_LIMITS.maxOperations,
      },
      {
        quota: 'strokes',
        used: strokeCount,
        limit: MAP_DOCUMENT_V4_LIMITS.maxBrushOperations,
      },
      {
        quota: 'stamps',
        used: stampCount,
        limit: MAP_DOCUMENT_V4_LIMITS.maxStampOperations,
      },
      {
        quota: 'bytes',
        used: byteLength(serializeMapDocumentV4Compact(document)),
        limit: MAP_DOCUMENT_V4_LIMITS.maxBytes,
      },
    ];

  let mostRestrictive = readings[0];

  for (const reading of readings) {
    if (
      reading.used / reading.limit >
      mostRestrictive.used / mostRestrictive.limit
    ) {
      mostRestrictive = reading;
    }
  }

  const ratio = mostRestrictive.used / mostRestrictive.limit;
  const level: RasterCapacityLevel =
    ratio >= 1
      ? 'full'
      : ratio >= RASTER_CAPACITY_WARNING_RATIO
        ? 'warning'
        : 'ok';

  const capacity: RasterCapacityState = {
    level,
    quota: mostRestrictive.quota,
    used: mostRestrictive.used,
    limit: mostRestrictive.limit,
    ratio,
  };

  capacityCache.set(document, capacity);

  return capacity;
}

/** Indica si el documento ha agotado alguna cuota de v4. */
function isRasterCapacityFull(document: MapDocumentV4): boolean {
  return resolveRasterCapacity(document).level === 'full';
}

/** Cota inferior del ancho de un camino según el esquema v4. */
const RASTER_PATH_WIDTH_MIN = 0.5;
/** Cota superior del ancho de un camino según el esquema v4. */
const RASTER_PATH_WIDTH_MAX = 512;

/** Cota inferior del tamaño de una etiqueta según el esquema v4. */
const RASTER_LABEL_SIZE_MIN = 1;
/** Cota superior del tamaño de una etiqueta según el esquema v4. */
const RASTER_LABEL_SIZE_MAX = 512;

/** Cota inferior del tamaño de un sello de área según el esquema v4. */
const RASTER_AREA_STAMP_SIZE_MIN = 1;
/** Cota superior del tamaño de un sello de área según el esquema v4. */
const RASTER_AREA_STAMP_SIZE_MAX = 4_096;

/** Redondea a 3 decimales igual que el esquema v4. */
function roundRasterBrushValue(value: number): number {
  const factor = 10 ** MAP_DOCUMENT_V4_COORDINATE_DECIMALS;
  const rounded = Math.round(value * factor) / factor;

  return rounded === 0 ? 0 : rounded;
}

/**
 * Preset del pincel. Tamaño, color y opacidad son editables en sesión;
 * rugosidad y densidad se mantienen fijas en el preset.
 */
export const RASTER_BRUSH_PRESET: RasterBrushConfig = {
  size: 24,
  opacity: 0.8,
  roughness: 0.3,
  density: 0.5,
  color: '#2e5b45',
  variant: 0,
};

/** Preset del sello. Tamaño, rotación y variante fijos para toda la sesión. */
const RASTER_STAMP_PRESET = {
  size: 64,
  rotation: 0,
  variant: 0,
} as const;

/** Capa activa inicial de una sesión del editor raster. */
export const INITIAL_RASTER_ACTIVE_LAYER_ID: MapV4LayerId = 'terrain';

/** Capa propietaria de la herramienta de caminos según el catálogo compartido. */
const RASTER_PATH_LAYER_ID = resolveRasterToolOwnerLayerId('path');

/** Capa propietaria de la herramienta de etiquetas según el catálogo compartido. */
const RASTER_LABEL_LAYER_ID = resolveRasterToolOwnerLayerId('label');

/**
 * Deriva la editabilidad de la capa activa desde el documento actual.
 *
 * El esquema v4 garantiza las seis capas; si faltara alguna, se trata como no
 * editable para no habilitar dibujo sobre una capa inexistente.
 */
function resolveActiveLayerStatus(
  document: MapDocumentV4,
  layerId: MapV4LayerId,
): RasterActiveLayerStatus {
  const layer = document.layers.find((entry) => entry.id === layerId);
  const hidden = layer?.visible !== true;
  const locked = layer?.locked !== false;

  if (hidden && locked) {
    return 'hidden-locked';
  }

  if (hidden) {
    return 'hidden';
  }

  if (locked) {
    return 'locked';
  }

  return 'editable';
}

/** Acota las capas que admiten pincel según el catálogo compartido. */
function isBrushLayerId(layerId: MapV4LayerId): layerId is 'terrain' | 'water' {
  return (
    (layerId === 'terrain' || layerId === 'water') &&
    rasterLayerAcceptsTool(layerId, 'brush')
  );
}

/**
 * Comprueba que la capa capturada es admisible para el submodo del trazo.
 *
 * Tierra exige terrain y Mar exige water aunque el panel de capas tenga otra
 * seleccionada; Suavizar y el pincel genérico exigen una capa de pincel. Acota
 * la capa a las que admiten pincel para conservar el estrechamiento del tipo.
 */
function isStrokeLayerAllowed(
  mode: RasterStrokeMode | null | undefined,
  layerId: MapV4LayerId,
): layerId is 'terrain' | 'water' {
  if (mode === 'land') {
    return layerId === 'terrain' && isBrushLayerId(layerId);
  }

  if (mode === 'sea') {
    return layerId === 'water' && isBrushLayerId(layerId);
  }

  return isBrushLayerId(layerId);
}

/**
 * Capa destino de cada sello según el catálogo: bosque → vegetación,
 * montaña → relieve. Devuelve `null` si el catálogo dejara de apuntar a una capa
 * compatible con operaciones stamp.
 */
function resolveStampLayerId(
  kind: MapV4StampKind,
): RasterAreaLayerId | null {
  const layerId = resolveRasterStampLayerId(kind);

  return layerId === 'vegetation' || layerId === 'relief' ? layerId : null;
}

/** Comprueba que un punto es finito y cae dentro del canvas. */
function isCanvasPoint(
  point: MapV4Point,
  width: number,
  height: number,
): boolean {
  return (
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    point.x >= 0 &&
    point.y >= 0 &&
    point.x <= width &&
    point.y <= height
  );
}

/**
 * Recorta un rectángulo a los límites del canvas.
 *
 * Devuelve `null` si el recorte no deja ancho o alto positivos: un gesto pegado
 * al borde puede quedar fuera tras expandirlo por el radio del sello.
 */
function clipBoundsToCanvas(
  rect: MapV4Rect,
  width: number,
  height: number,
): MapV4Rect | null {
  const left = Math.max(0, rect.x);
  const top = Math.max(0, rect.y);
  const right = Math.min(width, rect.x + rect.width);
  const bottom = Math.min(height, rect.y + rect.height);

  if (right - left <= 0 || bottom - top <= 0) {
    return null;
  }

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Deriva el ancho de un camino del tamaño del pincel, acotado al rango v4. */
function resolvePathWidth(size: number): number {
  if (!Number.isFinite(size)) {
    return RASTER_PATH_WIDTH_MIN;
  }

  return Math.min(
    RASTER_PATH_WIDTH_MAX,
    Math.max(RASTER_PATH_WIDTH_MIN, roundRasterBrushValue(size)),
  );
}

/** Deriva el tamaño de una etiqueta del pincel, acotado al rango v4. */
function resolveLabelSize(size: number): number {
  if (!Number.isFinite(size)) {
    return RASTER_LABEL_SIZE_MIN;
  }

  return Math.min(
    RASTER_LABEL_SIZE_MAX,
    Math.max(RASTER_LABEL_SIZE_MIN, roundRasterBrushValue(size)),
  );
}

/** ID opaco para operaciones creadas en la sesión (trazos, sellos y caminos). */
function createRasterOperationId(): string {
  const random = globalThis.crypto?.randomUUID?.();

  if (random !== undefined) {
    return random;
  }

  return `wc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Entrada del historial de la sesión.
 *
 * Agrupa una o varias operaciones para que un gesto completo (un trazo, un
 * camino, un sello o un borrado selectivo) se deshaga y se rehaga de una vez.
 * `kind` indica qué hizo el gesto: `added` si creó operaciones y `removed` si
 * las borró, de modo que deshacer sepa si debe quitarlas o devolverlas.
 */
interface RasterHistoryEntry {
  readonly kind: 'added' | 'removed';
  readonly operations: readonly MapV4Operation[];
}

/** Distancia de un punto al segmento `start`–`end`. */
function distancePointToSegment(
  point: MapV4Point,
  start: MapV4Point,
  end: MapV4Point,
): number {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY;

  if (lengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }

  const projection = Math.min(
    1,
    Math.max(
      0,
      ((point.x - start.x) * deltaX + (point.y - start.y) * deltaY) /
        lengthSquared,
    ),
  );

  return Math.hypot(
    point.x - (start.x + projection * deltaX),
    point.y - (start.y + projection * deltaY),
  );
}

/** Orientación de `c` respecto a la recta `a`–`b`: -1, 0 (colineal) o 1. */
function orientation(a: MapV4Point, b: MapV4Point, c: MapV4Point): number {
  const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

  if (Math.abs(cross) < 1e-9) {
    return 0;
  }

  return cross > 0 ? 1 : -1;
}

/** Indica si un punto colineal cae dentro de la caja del segmento. */
function isPointOnSegment(
  point: MapV4Point,
  start: MapV4Point,
  end: MapV4Point,
): boolean {
  return (
    point.x >= Math.min(start.x, end.x) &&
    point.x <= Math.max(start.x, end.x) &&
    point.y >= Math.min(start.y, end.y) &&
    point.y <= Math.max(start.y, end.y)
  );
}

/** Indica si dos segmentos se cortan, incluido el caso colineal. */
function segmentsIntersect(
  a1: MapV4Point,
  a2: MapV4Point,
  b1: MapV4Point,
  b2: MapV4Point,
): boolean {
  const o1 = orientation(a1, a2, b1);
  const o2 = orientation(a1, a2, b2);
  const o3 = orientation(b1, b2, a1);
  const o4 = orientation(b1, b2, a2);

  if (o1 !== o2 && o3 !== o4) {
    return true;
  }

  return (
    (o1 === 0 && isPointOnSegment(b1, a1, a2)) ||
    (o2 === 0 && isPointOnSegment(b2, a1, a2)) ||
    (o3 === 0 && isPointOnSegment(a1, b1, b2)) ||
    (o4 === 0 && isPointOnSegment(a2, b1, b2))
  );
}

/** Distancia mínima entre dos segmentos; 0 si se cortan. */
function distanceBetweenSegments(
  a1: MapV4Point,
  a2: MapV4Point,
  b1: MapV4Point,
  b2: MapV4Point,
): number {
  if (segmentsIntersect(a1, a2, b1, b2)) {
    return 0;
  }

  return Math.min(
    distancePointToSegment(a1, b1, b2),
    distancePointToSegment(a2, b1, b2),
    distancePointToSegment(b1, a1, a2),
    distancePointToSegment(b2, a1, a2),
  );
}

/** Distancia mínima de un punto a una polilínea. */
function distancePointToPolyline(
  point: MapV4Point,
  points: readonly MapV4Point[],
): number {
  const first = points[0];

  if (first === undefined) {
    return Number.POSITIVE_INFINITY;
  }

  if (points.length === 1) {
    return Math.hypot(point.x - first.x, point.y - first.y);
  }

  let minimum = Number.POSITIVE_INFINITY;

  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];

    if (start === undefined || end === undefined) {
      continue;
    }

    minimum = Math.min(minimum, distancePointToSegment(point, start, end));

    if (minimum === 0) {
      return 0;
    }
  }

  return minimum;
}

/** Distancia mínima entre dos polilíneas, incluidos sus cruces. */
function distanceBetweenPolylines(
  a: readonly MapV4Point[],
  b: readonly MapV4Point[],
): number {
  let minimum = Number.POSITIVE_INFINITY;

  for (const point of a) {
    minimum = Math.min(minimum, distancePointToPolyline(point, b));

    if (minimum === 0) {
      return 0;
    }
  }

  for (const point of b) {
    minimum = Math.min(minimum, distancePointToPolyline(point, a));

    if (minimum === 0) {
      return 0;
    }
  }

  // Dos segmentos largos pueden cruzarse sin que ningún vértice quede cerca.
  for (let aIndex = 1; aIndex < a.length; aIndex += 1) {
    const aStart = a[aIndex - 1];
    const aEnd = a[aIndex];

    if (aStart === undefined || aEnd === undefined) {
      continue;
    }

    for (let bIndex = 1; bIndex < b.length; bIndex += 1) {
      const bStart = b[bIndex - 1];
      const bEnd = b[bIndex];

      if (bStart === undefined || bEnd === undefined) {
        continue;
      }

      minimum = Math.min(
        minimum,
        distanceBetweenSegments(aStart, aEnd, bStart, bEnd),
      );

      if (minimum === 0) {
        return 0;
      }
    }
  }

  return minimum;
}

/** Indica si dos rectángulos se solapan. */
function rectsOverlap(a: MapV4Rect, b: MapV4Rect): boolean {
  return (
    a.x <= b.x + b.width &&
    b.x <= a.x + a.width &&
    a.y <= b.y + b.height &&
    b.y <= a.y + a.height
  );
}

/** Línea representativa de una operación para el borrado selectivo. */
function operationLine(operation: MapV4Operation): readonly MapV4Point[] {
  switch (operation.kind) {
    case 'brush':
    case 'path':
      return operation.points;
    case 'stamp':
    case 'label':
      return [{ x: operation.x, y: operation.y }];
    default: {
      const exhaustive: never = operation;

      return exhaustive;
    }
  }
}

/** Radio de la línea de una operación brush/path. */
function operationLineRadius(operation: MapV4Operation): number {
  switch (operation.kind) {
    case 'brush':
      return operation.size / 2;
    case 'path':
      return operation.width / 2;
    case 'stamp':
    case 'label':
      return 0;
    default: {
      const exhaustive: never = operation;

      return exhaustive;
    }
  }
}

/**
 * Indica si una operación se cruza con el gesto de borrado.
 *
 * Primero descarta por caja envolvente (barata) y después mide la distancia
 * real: los trazos y caminos se comparan contra su polilínea y los sellos o
 * etiquetas se dan por tocados cuando el gesto entra en su caja visible.
 */
function operationIntersectsGesture(
  operation: MapV4Operation,
  gesture: readonly MapV4Point[],
  radius: number,
): boolean {
  const gestureBounds = pointsBoundsV4(gesture);

  if (gestureBounds === null) {
    return false;
  }

  const safeRadius = Number.isFinite(radius) ? Math.max(0, radius) : 0;

  if (
    !rectsOverlap(
      operationBoundsV4(operation),
      expandBoundsV4(gestureBounds, safeRadius),
    )
  ) {
    return false;
  }

  if (operation.kind === 'stamp' || operation.kind === 'label') {
    return true;
  }

  const line = operationLine(operation);

  if (line.length === 0) {
    return false;
  }

  return (
    distanceBetweenPolylines(gesture, line) <=
    safeRadius + operationLineRadius(operation)
  );
}

/**
 * Acumula las operaciones de una capa que intersectan el gesto de borrado.
 *
 * Conserva las ya acumuladas y añade solo las nuevas, de modo que el gesto
 * pueda crecer punto a punto sin repetir operaciones ni perder las anteriores.
 * Devuelve el mismo array cuando no hay novedades para no invalidar el estado.
 */
function collectEraseTargets(
  document: MapDocumentV4,
  layerId: MapV4LayerId,
  gesture: readonly MapV4Point[],
  radius: number,
  already: readonly MapV4Operation[],
): readonly MapV4Operation[] {
  const seen = new Set(already.map((operation) => operation.id));
  const collected: MapV4Operation[] = [...already];

  for (const operation of document.operations) {
    if (
      operation.layerId === layerId &&
      !seen.has(operation.id) &&
      operationIntersectsGesture(operation, gesture, radius)
    ) {
      collected.push(operation);
      seen.add(operation.id);
    }
  }

  return collected.length === already.length ? already : collected;
}

/** Opciones del hook. */
export interface UseRasterEditorOptions {
  readonly worldId: string;
  readonly mapId: string;
  readonly mapName: string;
  readonly initialDocument: MapDocumentV4;
  readonly initialRevision: number;
  readonly style: MapStyle;
  readonly onNotify?:
    ((tone: 'success' | 'error' | 'info', message: string) => void) | undefined;
}

/** Estado público del editor raster. */
export interface RasterEditorState {
  readonly document: MapDocumentV4;
  readonly save: MapAutosaveSnapshot;
  readonly conflictRevision: number | null;
  readonly measure: RasterMeasureState;
  readonly stroke: RasterStrokeState;
  /** Borrador efímero de caminos. Solo de sesión. */
  readonly path: RasterPathState;
  /** Borrador efímero de borrado. Solo de sesión. */
  readonly erase: RasterEraseState;
  /** Borrador efímero de la brocha de área. Solo de sesión. */
  readonly area: RasterAreaState;
  /** Configuración actual del pincel. Solo de sesión. */
  readonly brush: RasterBrushConfig;
  /** Capa que recibirá las próximas acciones de dibujo. Solo de sesión. */
  readonly activeLayerId: MapV4LayerId;
  /** Editabilidad derivada de la capa activa según el documento actual. */
  readonly activeLayerStatus: RasterActiveLayerStatus;
  /** Margen restante frente a los límites duros del documento. */
  readonly capacity: RasterCapacityState;
  /**
   * Estado de la miniatura del mapa: solo se regenera tras un guardado
   * explícito o una acción del usuario, nunca desde el autoguardado.
   */
  readonly thumbnail: RasterThumbnailState;
  readonly announcement: string;
  readonly alert: string;
  /** Indica si hay una operación que deshacer en la sesión. */
  readonly canUndo: boolean;
  /** Indica si hay una operación que rehacer en la sesión. */
  readonly canRedo: boolean;
}

/** Acciones del editor raster. */
export interface RasterEditorActions {
  /** Selecciona la capa activa sin modificar el documento ni el autoguardado. */
  readonly setActiveLayer: (layerId: MapV4LayerId) => void;
  /** Ajusta el tamaño del pincel, validado y redondeado. Solo de sesión. */
  readonly setBrushSize: (size: number) => void;
  /** Ajusta el color del pincel, validado y normalizado. Solo de sesión. */
  readonly setBrushColor: (color: string) => void;
  /** Ajusta la opacidad del pincel, validada y redondeada. Solo de sesión. */
  readonly setBrushOpacity: (opacity: number) => void;
  readonly setLayerVisible: (layerId: MapV4LayerId, visible: boolean) => void;
  readonly setLayerLocked: (layerId: MapV4LayerId, locked: boolean) => void;
  readonly setLayerOpacity: (layerId: MapV4LayerId, opacity: number) => void;
  /** Anuncia una sola vez la opacidad al soltar/blur/tecla del control. */
  readonly announceLayerOpacity: (layerId: MapV4LayerId) => void;
  readonly moveLayer: (
    layerId: MapV4LayerId,
    direction: RasterLayerDirection,
  ) => void;
  readonly setMetersPerPixel: (metersPerPixel: number) => void;
  readonly saveNow: () => Promise<MapAutosaveSnapshot>;
  readonly retrySave: () => Promise<void>;
  readonly reloadAfterConflict: () => Promise<void>;
  readonly discardChanges: () => Promise<void>;
  readonly saveAsCopy: (name?: string | undefined) => Promise<void>;
  readonly toggleMeasure: () => void;
  readonly setMeasureMode: (mode: RasterMeasureMode) => void;
  readonly addMeasurePoint: (point: MapV4Point) => void;
  readonly finishMeasure: () => void;
  readonly clearMeasure: () => void;
  /**
   * Inicia un trazo de pincel sobre la capa activa.
   *
   * El submodo Tierra/Mar, si se indica, manda sobre la capa seleccionada:
   * `land` solo pinta en terrain, `sea` solo en water y `smooth` exige una capa
   * de pincel. La capa debe existir, ser visible y no estar bloqueada; la
   * opacidad no impide editar. En `smooth` la instantánea usa el radio mínimo y
   * la opacidad fija del pincel suave sin mutar el pincel compartido.
   */
  readonly beginStroke: (point: MapV4Point, mode?: RasterStrokeMode) => void;
  readonly addStrokePoint: (point: MapV4Point) => void;
  /**
   * Incorpora varias muestras del trazo en una única actualización de estado.
   * Conserva la misma validación que `addStrokePoint` (punto dentro del canvas,
   * límite de puntos, deduplicación por distancia) sin renderizar por cada
   * muestra descartada ni por lote vacío.
   */
  readonly addStrokePoints: (points: readonly MapV4Point[]) => void;
  /**
   * Confirma el trazo activo como un único paso de historial.
   *
   * Un gesto largo puede necesitar más dabs de los que admite una operación de
   * pincel: entonces se materializa en varias operaciones (una por trozo) que
   * `undo`/`redo` agrupan como una sola entrada, de modo que un único deshacer
   * revierte el trazo completo.
   */
  readonly commitStroke: () => void;
  readonly cancelStroke: () => void;
  /**
   * Inicia un borrador de camino sobre la capa routes y la selecciona, sin
   * cambiar su visibilidad ni su bloqueo.
   */
  readonly startPath: () => void;
  /** Añade un punto al borrador si la capa routes sigue editable. */
  readonly addPathPoint: (point: MapV4Point) => void;
  /**
   * Confirma el borrador: crea la operación path con dos o más puntos y
   * activa el autoguardado y el historial. Con menos puntos no hace nada.
   */
  readonly commitPath: () => void;
  /** Cancela el borrador sin persistirlo y restaura la capa anterior. */
  readonly cancelPath: () => void;
  /**
   * Coloca una etiqueta v4 sobre annotations con el texto normalizado y el
   * color y tamaño capturados del pincel. No altera la visibilidad ni el
   * bloqueo de la capa.
   */
  readonly placeLabel: (text: string, point: MapV4Point) => void;
  /** Coloca un sello de bosque o montaña en la capa compatible. */
  readonly placeStamp: (kind: MapV4StampKind, point: MapV4Point) => void;
  /**
   * Inicia un borrador de pincel sobre la capa activa.
   *
   * La capa debe existir, ser visible y no estar bloqueada; la opacidad no
   * impide editar. El borrador acumula las operaciones intersectadas para
   * previsualizarlas sin tocar el documento.
   */
  readonly beginErase: (point: MapV4Point) => void;
  /** Añade puntos al borrador y acumula las operaciones intersectadas. */
  readonly addErasePoints: (points: readonly MapV4Point[]) => void;
  /**
   * Confirma el borrador: elimina las operaciones acumuladas en un único paso
   * de undo/redo. Sin intersecciones no modifica el documento ni el historial.
   */
  readonly commitErase: () => void;
  /** Cancela el borrador sin tocar el documento ni el historial. */
  readonly cancelErase: () => void;
  /**
   * Inicia un gesto de brocha de área.
   *
   * La capa destino se deriva del sello y debe ser editable; la configuración
   * se captura al iniciar y no se relee durante el arrastre.
   */
  readonly beginArea: (
    config: RasterAreaBrushConfig,
    point: MapV4Point,
  ) => void;
  /** Añade puntos al gesto de área, filtrados y deduplicados. */
  readonly addAreaPoints: (points: readonly MapV4Point[]) => void;
  /**
   * Confirma el gesto: reparte sellos deterministas sobre el área dibujada y
   * los añade en un único paso de historial. Sin sellos no hace nada.
   */
  readonly commitArea: () => void;
  /** Cancela el gesto sin tocar el documento ni el historial. */
  readonly cancelArea: () => void;
  /** Deshace la última operación confirmada de la sesión. */
  readonly undo: () => void;
  /** Rehace la última operación deshecha de la sesión. */
  readonly redo: () => void;
  /**
   * Regenera la miniatura del documento actual si cambió desde la última
   * captura confirmada (reintento desde la vista).
   */
  readonly captureThumbnail: () => void;
}

/** Superficie que consume la página raster. */
export interface RasterEditorController {
  readonly state: RasterEditorState;
  readonly actions: RasterEditorActions;
}

export function useRasterEditor({
  worldId,
  mapId,
  mapName,
  initialDocument,
  initialRevision,
  style,
  onNotify,
}: UseRasterEditorOptions): RasterEditorController {
  const { messages, formats } = useI18n();
  const documentRef = useRef<MapDocumentV4>(initialDocument);
  const styleRef = useRef<MapStyle>(style);
  const idsRef = useRef({ worldId, mapId });
  const mapNameRef = useRef(mapName);
  const messagesRef = useRef(messages);
  const formatsRef = useRef(formats);
  const onNotifyRef = useRef(onNotify);
  const mountedRef = useRef(true);
  const measureRef = useRef<RasterMeasureState>(EMPTY_MEASURE);
  const strokeRef = useRef<RasterStrokeState>(EMPTY_STROKE);
  const pathRef = useRef<RasterPathState>(EMPTY_PATH);
  const eraseRef = useRef<RasterEraseState>(EMPTY_ERASE);
  const areaRef = useRef<RasterAreaState>(EMPTY_AREA);
  const pathPreviousLayerRef = useRef<MapV4LayerId | null>(null);
  const brushRef = useRef<RasterBrushConfig>(RASTER_BRUSH_PRESET);
  const manualSaveRef = useRef(false);
  const lastSaveStateRef = useRef<MapAutosaveSnapshot['state']>('idle');
  const thumbnailRef = useRef<RasterThumbnailState>('idle');
  /** Documento al que corresponde la última miniatura confirmada. */
  const lastThumbnailDocumentRef = useRef<MapDocumentV4 | null>(null);
  /** Última petición recibida con una captura de miniatura en vuelo. */
  const pendingThumbnailDocumentRef = useRef<MapDocumentV4 | null>(null);
  const lastOpacityAnnouncementRef = useRef<string | null>(null);
  const autosaveRef = useRef<MapAutosaveController<MapDocumentV4> | null>(null);
  const undoStackRef = useRef<RasterHistoryEntry[]>([]);
  const redoStackRef = useRef<RasterHistoryEntry[]>([]);

  const [documentState, setDocumentState] =
    useState<MapDocumentV4>(initialDocument);
  const [save, setSave] = useState<MapAutosaveSnapshot>({
    state: 'idle',
    revision: initialRevision,
    dirty: false,
    lastSavedAt: null,
    attempts: 0,
  });
  const [conflictRevision, setConflictRevision] = useState<number | null>(null);
  const [measure, setMeasureState] =
    useState<RasterMeasureState>(EMPTY_MEASURE);
  const [stroke, setStrokeState] = useState<RasterStrokeState>(EMPTY_STROKE);
  const [pathState, setPathState] = useState<RasterPathState>(EMPTY_PATH);
  const [eraseState, setEraseState] = useState<RasterEraseState>(EMPTY_ERASE);
  const [areaState, setAreaState] = useState<RasterAreaState>(EMPTY_AREA);
  const [brush, setBrushState] =
    useState<RasterBrushConfig>(RASTER_BRUSH_PRESET);
  const [activeLayerId, setActiveLayerId] = useState<MapV4LayerId>(
    INITIAL_RASTER_ACTIVE_LAYER_ID,
  );
  const activeLayerIdRef = useRef<MapV4LayerId>(INITIAL_RASTER_ACTIVE_LAYER_ID);
  const [announcement, setAnnouncement] = useState('');
  const [alert, setAlert] = useState('');
  const [thumbnail, setThumbnail] = useState<RasterThumbnailState>('idle');
  const [historyFlags, setHistoryFlags] = useState({
    canUndo: false,
    canRedo: false,
  });

  const activeLayerStatus = resolveActiveLayerStatus(
    documentState,
    activeLayerId,
  );
  const capacity = useMemo(
    () => resolveRasterCapacity(documentState),
    [documentState],
  );

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    styleRef.current = style;
  }, [style]);

  useEffect(() => {
    idsRef.current = { worldId, mapId };
  }, [mapId, worldId]);

  useEffect(() => {
    mapNameRef.current = mapName;
  }, [mapName]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    formatsRef.current = formats;
  }, [formats]);

  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  useEffect(() => {
    measureRef.current = measure;
  }, [measure]);

  useEffect(() => {
    strokeRef.current = stroke;
  }, [stroke]);

  const announce = useCallback((message: string): void => {
    setAnnouncement(message);
  }, []);

  const notify = useCallback(
    (tone: 'success' | 'error' | 'info', message: string): void => {
      onNotifyRef.current?.(tone, message);
    },
    [],
  );

  const applyDocument = useCallback((next: MapDocumentV4): void => {
    if (next === documentRef.current) {
      return;
    }

    documentRef.current = next;
    setDocumentState(next);
    autosaveRef.current?.schedule(next);
  }, []);

  /** Sincroniza `canUndo`/`canRedo` con el contenido real de las pilas. */
  const syncHistoryFlags = useCallback((): void => {
    const canUndo = undoStackRef.current.length > 0;
    const canRedo = redoStackRef.current.length > 0;

    setHistoryFlags((previous) =>
      previous.canUndo === canUndo && previous.canRedo === canRedo
        ? previous
        : { canUndo, canRedo },
    );
  }, []);

  /** Apila una entrada en undo respetando el límite, sin vaciar redo. */
  const pushUndoEntry = useCallback((entry: RasterHistoryEntry): void => {
    const stack = undoStackRef.current;
    const next = [...stack, entry];

    if (next.length > RASTER_HISTORY_LIMIT) {
      next.splice(0, next.length - RASTER_HISTORY_LIMIT);
    }

    undoStackRef.current = next;
  }, []);

  /** Vacía ambas pilas y deja los indicadores de deshacer/rehacer en falso. */
  const resetHistory = useCallback((): void => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const setPath = useCallback((next: RasterPathState): void => {
    pathRef.current = next;
    setPathState(next);
  }, []);

  const setErase = useCallback((next: RasterEraseState): void => {
    eraseRef.current = next;
    setEraseState(next);
  }, []);

  const setArea = useCallback((next: RasterAreaState): void => {
    areaRef.current = next;
    setAreaState(next);
  }, []);

  /** Descarta el gesto de área sin tocar el documento ni el historial. */
  const discardAreaDraft = useCallback((): void => {
    if (!areaRef.current.active) {
      return;
    }

    setArea(EMPTY_AREA);
  }, [setArea]);

  /**
   * Descarta el borrador de caminos sin restaurar la capa anterior.
   *
   * Se usa cuando la capa deja de ser editable: el usuario ya eligió otro
   * estado y no procede devolverle la capa que tenía antes del borrador.
   */
  const discardPathDraft = useCallback((): void => {
    if (!pathRef.current.active) {
      return;
    }

    pathPreviousLayerRef.current = null;
    setPath(EMPTY_PATH);
  }, [setPath]);

  const handleAutosaveState = useCallback(
    (snapshot: MapAutosaveSnapshot): void => {
      setSave(snapshot);
      setConflictRevision(
        snapshot.state === 'conflict' ? snapshot.revision : null,
      );

      const previous = lastSaveStateRef.current;

      lastSaveStateRef.current = snapshot.state;

      const currentMessages = messagesRef.current.maps;

      if (snapshot.state === 'saved' && previous !== 'saved') {
        manualSaveRef.current = false;
        announce(currentMessages.raster.save.announcedSaved);
      }

      const alertUpdate = resolveSaveAlert(
        snapshot.state,
        previous,
        currentMessages.raster.save.announcedError,
      );

      if (alertUpdate !== null) {
        setAlert(alertUpdate);
      }

      if (snapshot.state === 'conflict' && previous !== 'conflict') {
        announce(currentMessages.editor.conflict.title);
      }
    },
    [announce],
  );

  const saveDocument = useCallback(
    async (
      document: MapDocumentV4,
      baseRevision: number,
    ): Promise<MapAutosaveSaveResult> => {
      try {
        const api = window.worldCraft?.maps;

        if (api === undefined) {
          return { status: 'error' };
        }

        const result = await api.save({
          worldId: idsRef.current.worldId,
          id: idsRef.current.mapId,
          document,
          style: styleRef.current,
          bounds: null,
          baseRevision,
        });

        if (!result.ok) {
          return { status: 'error' };
        }

        if (result.data.status === 'saved') {
          return { status: 'saved', revision: result.data.map.revision };
        }

        if (result.data.status === 'conflict') {
          return { status: 'conflict', revision: result.data.revision };
        }

        return { status: 'error' };
      } catch {
        return { status: 'error' };
      }
    },
    [],
  );

  useEffect(() => {
    const controller = createMapAutosave<MapDocumentV4>({
      initialRevision,
      save: saveDocument,
      onState: handleAutosaveState,
    });

    autosaveRef.current = controller;

    return () => {
      controller.dispose();
      autosaveRef.current = null;
    };
  }, [handleAutosaveState, initialRevision, saveDocument]);

  // La página puede entregar otro documento (por ejemplo, al cambiar de mapa
  // sin desmontar el árbol). Se adopta como versión guardada solo si no hay
  // cambios locales en curso; si la revisión no cambió, no se toca el estado
  // del autoguardado.
  useEffect(() => {
    if (initialDocument === documentRef.current) {
      return;
    }

    const snapshot = autosaveRef.current?.getState();

    if (
      snapshot !== undefined &&
      (snapshot.dirty ||
        snapshot.state === 'conflict' ||
        snapshot.state === 'saving' ||
        initialRevision < snapshot.revision)
    ) {
      return;
    }

    documentRef.current = initialDocument;
    setDocumentState(initialDocument);
    // Un documento nuevo invalida cualquier trazo, borrador o gesto de área
    // en curso.
    strokeRef.current = EMPTY_STROKE;
    setStrokeState(EMPTY_STROKE);
    eraseRef.current = EMPTY_ERASE;
    setEraseState(EMPTY_ERASE);
    pathRef.current = EMPTY_PATH;
    setPathState(EMPTY_PATH);
    areaRef.current = EMPTY_AREA;
    setAreaState(EMPTY_AREA);
    pathPreviousLayerRef.current = null;
    // La miniatura describe el documento anterior: se descarta su estado y
    // la última petición en cola. Con una captura en vuelo se conserva el
    // cerrojo: su resultado se descartará por identidad y su drenaje lo
    // liberará al terminar.
    lastThumbnailDocumentRef.current = null;
    pendingThumbnailDocumentRef.current = null;

    if (thumbnailRef.current !== 'pending') {
      thumbnailRef.current = 'idle';
      setThumbnail('idle');
    }
    // El historial pertenece a la sesión del documento anterior: se descarta.
    resetHistory();

    if (snapshot?.revision !== initialRevision) {
      autosaveRef.current?.markSaved(initialRevision);
    }
  }, [initialDocument, initialRevision, resetHistory]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      const snapshot = autosaveRef.current?.getState();

      if (snapshot === undefined) {
        return;
      }

      if (
        snapshot.state === 'dirty' ||
        snapshot.state === 'saving' ||
        snapshot.state === 'error' ||
        snapshot.state === 'conflict'
      ) {
        event.preventDefault();
        event.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  const layerName = useCallback(
    (layerId: MapV4LayerId): string =>
      messagesRef.current.maps.raster.layers.names[layerId],
    [],
  );

  const setActiveLayer = useCallback(
    (layerId: MapV4LayerId): void => {
      // El ref se actualiza al instante: acciones del mismo lote (cambiar de
      // capa y empezar un camino) leen el valor recién elegido.
      activeLayerIdRef.current = layerId;
      setActiveLayerId(layerId);

      if (layerId !== RASTER_PATH_LAYER_ID) {
        discardPathDraft();
      }

      // Cambiar de capa descarta el gesto de área si apuntaba a otra.
      if (areaRef.current.active && areaRef.current.layerId !== layerId) {
        discardAreaDraft();
      }
    },
    [discardAreaDraft, discardPathDraft],
  );

  const setBrush = useCallback((next: RasterBrushConfig): void => {
    brushRef.current = next;
    setBrushState(next);
  }, []);

  const setBrushSize = useCallback(
    (size: number): void => {
      if (
        !Number.isFinite(size) ||
        size < RASTER_BRUSH_SIZE_MIN ||
        size > RASTER_BRUSH_SIZE_MAX
      ) {
        return;
      }

      const rounded = roundRasterBrushValue(size);

      if (rounded === brushRef.current.size) {
        return;
      }

      setBrush({ ...brushRef.current, size: rounded });
    },
    [setBrush],
  );

  const setBrushColor = useCallback(
    (color: string): void => {
      const normalized = color.trim().toLowerCase();

      if (!RASTER_BRUSH_COLOR_PATTERN.test(normalized)) {
        return;
      }

      if (normalized === brushRef.current.color) {
        return;
      }

      setBrush({ ...brushRef.current, color: normalized });
    },
    [setBrush],
  );

  const setBrushOpacity = useCallback(
    (opacity: number): void => {
      if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
        return;
      }

      const rounded = roundRasterBrushValue(opacity);

      if (rounded === brushRef.current.opacity) {
        return;
      }

      setBrush({ ...brushRef.current, opacity: rounded });
    },
    [setBrush],
  );

  const setLayerVisible = useCallback(
    (layerId: MapV4LayerId, visible: boolean): void => {
      const current = documentRef.current;
      const next = setRasterLayerVisible(current, layerId, visible);

      if (next === current) {
        return;
      }

      applyDocument(next);

      if (layerId === RASTER_PATH_LAYER_ID && !visible) {
        discardPathDraft();
      }

      // Ocultar la capa del gesto de área descarta su borrador.
      if (
        !visible &&
        areaRef.current.active &&
        areaRef.current.layerId === layerId
      ) {
        discardAreaDraft();
      }

      const layers = messagesRef.current.maps.raster.layers;

      announce(
        visible
          ? layers.announcedShown(layerName(layerId))
          : layers.announcedHidden(layerName(layerId)),
      );
    },
    [announce, applyDocument, discardAreaDraft, discardPathDraft, layerName],
  );

  const setLayerLocked = useCallback(
    (layerId: MapV4LayerId, locked: boolean): void => {
      const current = documentRef.current;
      const next = setRasterLayerLocked(current, layerId, locked);

      if (next === current) {
        return;
      }

      applyDocument(next);

      if (layerId === RASTER_PATH_LAYER_ID && locked) {
        discardPathDraft();
      }

      // Bloquear la capa del gesto de área descarta su borrador.
      if (
        locked &&
        areaRef.current.active &&
        areaRef.current.layerId === layerId
      ) {
        discardAreaDraft();
      }

      const layers = messagesRef.current.maps.raster.layers;

      announce(
        locked
          ? layers.announcedLocked(layerName(layerId))
          : layers.announcedUnlocked(layerName(layerId)),
      );
    },
    [announce, applyDocument, discardAreaDraft, discardPathDraft, layerName],
  );

  const setLayerOpacity = useCallback(
    (layerId: MapV4LayerId, opacity: number): void => {
      const current = documentRef.current;
      const next = setRasterLayerOpacity(current, layerId, opacity);

      if (next === current) {
        return;
      }

      lastOpacityAnnouncementRef.current = null;
      applyDocument(next);
    },
    [applyDocument],
  );

  const announceLayerOpacity = useCallback(
    (layerId: MapV4LayerId): void => {
      const layer = documentRef.current.layers.find(
        (entry) => entry.id === layerId,
      );

      if (layer === undefined) {
        return;
      }

      const percent = formatsRef.current.formatNumber(
        Math.round(layer.opacity * 100),
      );
      const key = `${layerId}:${percent}`;

      if (lastOpacityAnnouncementRef.current === key) {
        return;
      }

      lastOpacityAnnouncementRef.current = key;
      announce(
        messagesRef.current.maps.raster.layers.announcedOpacity(
          layerName(layerId),
          percent,
        ),
      );
    },
    [announce, layerName],
  );

  const moveLayer = useCallback(
    (layerId: MapV4LayerId, direction: RasterLayerDirection): void => {
      const current = documentRef.current;
      const next = moveRasterLayer(current, layerId, direction);

      if (next === current) {
        return;
      }

      applyDocument(next);

      const index = next.layers.findIndex((layer) => layer.id === layerId);
      // La posición visible cuenta desde arriba: la última capa del array es
      // la primera fila del panel.
      const position = formatsRef.current.formatNumber(
        next.layers.length - index,
      );

      announce(
        messagesRef.current.maps.raster.layers.announcedMoved(
          layerName(layerId),
          position,
        ),
      );
    },
    [announce, applyDocument, layerName],
  );

  const setMetersPerPixel = useCallback(
    (metersPerPixel: number): void => {
      const current = documentRef.current;
      const next = setRasterMetersPerPixel(current, metersPerPixel);

      if (next === current) {
        return;
      }

      applyDocument(next);
      announce(
        messagesRef.current.maps.raster.scale.committed(
          formatsRef.current.formatNumber(next.canvas.metersPerPixel, {
            maximumFractionDigits: 6,
          }),
        ),
      );
    },
    [announce, applyDocument],
  );

  /**
   * Regenera la miniatura del documento indicado.
   *
   * Solo se invoca tras un guardado explícito, una exportación o una acción
   * del usuario. Nunca hay dos capturas a la vez: si llega una petición nueva
   * mientras otra está en vuelo, se recuerda la última y se lanza al terminar.
   * Marca el estado como `pending` de forma síncrona y nunca bloquea el
   * guardado: cualquier fallo deja `error`. Si el mapa o el documento cambian
   * en vuelo, el resultado se descarta sin escribir estado.
   */
  const captureThumbnailFor = useCallback((document: MapDocumentV4): void => {
    // Última petición ganadora: con una captura en vuelo solo se recuerda.
    if (thumbnailRef.current === 'pending') {
      pendingThumbnailDocumentRef.current = document;

      return;
    }

    const run = async (target: MapDocumentV4): Promise<void> => {
      thumbnailRef.current = 'pending';
      setThumbnail('pending');

      const ids = idsRef.current;

      try {
        const composed = await exportRasterMapThumbnail(target);

        if (composed.status !== 'ready') {
          throw new Error('La miniatura no se pudo componer.');
        }

        const api = window.worldCraft?.maps;

        if (api === undefined) {
          throw new Error('La API de mapas no está disponible.');
        }

        const result = await api.setThumbnail({
          worldId: ids.worldId,
          id: ids.mapId,
          content: composed.content,
        });

        if (!result.ok || result.data.status !== 'saved') {
          throw new Error('El proceso principal no guardó la miniatura.');
        }

        // Un cambio de mapa o de documento en vuelo invalida el resultado:
        // la miniatura pertenece a una versión que ya no se está editando.
        if (
          !mountedRef.current ||
          idsRef.current.worldId !== ids.worldId ||
          idsRef.current.mapId !== ids.mapId ||
          documentRef.current !== target
        ) {
          return;
        }

        lastThumbnailDocumentRef.current = target;
        thumbnailRef.current = 'success';
        setThumbnail('success');
      } catch {
        // El error solo se publica si el mapa y el documento capturados siguen
        // siendo los actuales; si no, pertenece a una versión anterior.
        if (
          mountedRef.current &&
          idsRef.current.worldId === ids.worldId &&
          idsRef.current.mapId === ids.mapId &&
          documentRef.current === target
        ) {
          thumbnailRef.current = 'error';
          setThumbnail('error');
        }
      } finally {
        drain();
      }
    };

    const drain = (): void => {
      const pending = pendingThumbnailDocumentRef.current;

      pendingThumbnailDocumentRef.current = null;

      if (!mountedRef.current) {
        return;
      }

      // Solo se relanza lo pendiente si sigue siendo útil: el documento
      // actual y sin miniatura confirmada. Un fallo no se re-encola solo.
      if (
        pending !== null &&
        pending === documentRef.current &&
        pending !== lastThumbnailDocumentRef.current
      ) {
        void run(pending);

        return;
      }

      // Un resultado descartado deja el cerrojo tomado: se libera para no
      // bloquear capturas futuras.
      if (thumbnailRef.current === 'pending') {
        thumbnailRef.current = 'idle';
        setThumbnail('idle');
      }
    };

    void run(document);
  }, []);

  /**
   * Regenera la miniatura solo si el documento actual aún no la tiene.
   *
   * Los documentos v4 son inmutables, así que comparar por identidad evita
   * capturas duplicadas en guardados explícitos consecutivos sin cambios y,
   * a la vez, actualiza la miniatura cuando el autosave ya persistió el
   * contenido y el guardado explícito no tiene nada que escribir. Tras un
   * error sí se reintenta: el documento fallido nunca se marcó.
   */
  const captureThumbnailIfStale = useCallback((): void => {
    if (lastThumbnailDocumentRef.current === documentRef.current) {
      return;
    }

    captureThumbnailFor(documentRef.current);
  }, [captureThumbnailFor]);

  const saveNow = useCallback(async (): Promise<MapAutosaveSnapshot> => {
    const autosave = autosaveRef.current;

    if (autosave === null || autosave.getState().state === 'conflict') {
      return (
        autosave?.getState() ?? {
          state: 'idle',
          revision: initialRevision,
          dirty: false,
          lastSavedAt: null,
          attempts: 0,
        }
      );
    }

    const before = autosave.getState();

    // Sin cambios reales no se anuncia «Guardando…» ni se escribe, pero la
    // miniatura puede seguir desfasada si el autosave ya guardó el contenido.
    if (!before.dirty) {
      captureThumbnailIfStale();

      return before;
    }

    announce(messagesRef.current.maps.raster.save.announceSaving);
    manualSaveRef.current = true;
    await autosave.flush();

    if (manualSaveRef.current && autosave.getState().state !== 'saved') {
      manualSaveRef.current = false;
    }

    const snapshot = autosave.getState();

    // Solo un guardado explícito exitoso regenera la miniatura.
    if (snapshot.state === 'saved') {
      captureThumbnailIfStale();
    }

    return snapshot;
  }, [announce, captureThumbnailIfStale, initialRevision]);

  const retrySave = useCallback(async (): Promise<void> => {
    const autosave = autosaveRef.current;

    if (autosave === null) {
      return;
    }

    manualSaveRef.current = true;
    await autosave.retry();

    if (manualSaveRef.current && autosave.getState().state !== 'saved') {
      manualSaveRef.current = false;
    }

    if (autosave.getState().state === 'saved') {
      captureThumbnailIfStale();
    }
  }, [captureThumbnailIfStale]);

  const reloadFromServer = useCallback(
    async (announcementText: string): Promise<void> => {
      try {
        const api = window.worldCraft?.maps;

        if (api === undefined) {
          announce(messagesRef.current.maps.raster.save.announcedError);

          return;
        }

        const result = await api.get({
          worldId: idsRef.current.worldId,
          id: idsRef.current.mapId,
        });

        if (
          !result.ok ||
          result.data === null ||
          result.data.document === null ||
          result.data.document.version !== 4
        ) {
          announce(messagesRef.current.maps.raster.save.announcedError);

          return;
        }

        const detail: MapDetail = result.data;

        if (detail.document === null || detail.document.version !== 4) {
          announce(messagesRef.current.maps.raster.save.announcedError);

          return;
        }

        documentRef.current = detail.document;
        setDocumentState(detail.document);
        styleRef.current = detail.style;
        measureRef.current = EMPTY_MEASURE;
        setMeasureState(EMPTY_MEASURE);
        strokeRef.current = EMPTY_STROKE;
        setStrokeState(EMPTY_STROKE);
        eraseRef.current = EMPTY_ERASE;
        setEraseState(EMPTY_ERASE);
        areaRef.current = EMPTY_AREA;
        setAreaState(EMPTY_AREA);
        // La miniatura describe el documento anterior: se descarta su estado y
        // la última petición en cola. Con una captura en vuelo se conserva el
        // cerrojo: su resultado se descartará por identidad y su drenaje lo
        // liberará al terminar.
        lastThumbnailDocumentRef.current = null;
        pendingThumbnailDocumentRef.current = null;

        if (thumbnailRef.current !== 'pending') {
          thumbnailRef.current = 'idle';
          setThumbnail('idle');
        }
        // Al recargar desde el servidor el historial de sesión queda obsoleto.
        resetHistory();
        autosaveRef.current?.markSaved(detail.revision);
        announce(announcementText);
      } catch {
        announce(messagesRef.current.maps.raster.save.announcedError);
      }
    },
    [announce, resetHistory],
  );

  const reloadAfterConflict = useCallback(async (): Promise<void> => {
    await reloadFromServer(messagesRef.current.maps.raster.save.reloaded);
  }, [reloadFromServer]);

  const discardChanges = useCallback(async (): Promise<void> => {
    await reloadFromServer(messagesRef.current.maps.raster.save.discarded);
  }, [reloadFromServer]);

  const saveAsCopy = useCallback(
    async (name?: string | undefined): Promise<void> => {
      const api = window.worldCraft?.maps;

      if (api === undefined) {
        return;
      }

      const editorCopy = messagesRef.current.maps.editor;
      const fallbackName = editorCopy.conflict.copyDialog.defaultName(
        mapNameRef.current,
      );
      const copyName =
        typeof name === 'string' && name.trim().length > 0
          ? name.trim()
          : fallbackName;

      try {
        const created = await api.create({
          worldId: idsRef.current.worldId,
          name: copyName,
          documentVersion: 4,
        });

        if (!created.ok || created.data.status !== 'created') {
          notify('error', editorCopy.errors.saveCopy);

          return;
        }

        const saved = await api.save({
          worldId: idsRef.current.worldId,
          id: created.data.map.id,
          document: documentRef.current,
          style: styleRef.current,
          bounds: null,
          baseRevision: 1,
        });

        if (!saved.ok || saved.data.status !== 'saved') {
          notify('error', editorCopy.errors.saveCopy);

          return;
        }

        notify('success', editorCopy.conflict.copyDialog.done(copyName));
      } catch {
        notify('error', editorCopy.errors.saveCopy);
      }
    },
    [notify],
  );

  const setMeasure = useCallback((next: RasterMeasureState): void => {
    measureRef.current = next;
    setMeasureState(next);
  }, []);

  const toggleMeasure = useCallback((): void => {
    const current = measureRef.current;
    const measureCopy = messagesRef.current.maps.raster.measure;

    if (current.active) {
      setMeasure(EMPTY_MEASURE);
      announce(measureCopy.deactivated);

      return;
    }

    setMeasure({
      active: true,
      mode: current.mode,
      points: [],
      finished: false,
    });
    announce(
      current.mode === 'distance'
        ? measureCopy.activatedDistance
        : measureCopy.activatedArea,
    );
  }, [announce, setMeasure]);

  const setMeasureMode = useCallback(
    (mode: RasterMeasureMode): void => {
      const current = measureRef.current;

      if (current.mode === mode) {
        return;
      }

      const measureCopy = messagesRef.current.maps.raster.measure;

      setMeasure({
        ...current,
        mode,
        finished: false,
      });
      announce(
        mode === 'distance'
          ? measureCopy.modeAnnouncedDistance
          : measureCopy.modeAnnouncedArea,
      );
    },
    [announce, setMeasure],
  );

  const addMeasurePoint = useCallback(
    (point: MapV4Point): void => {
      const current = measureRef.current;
      const canvas = documentRef.current.canvas;

      if (
        !current.active ||
        current.finished ||
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y) ||
        point.x < 0 ||
        point.y < 0 ||
        point.x > canvas.width ||
        point.y > canvas.height
      ) {
        return;
      }

      const last = current.points[current.points.length - 1];

      if (
        last !== undefined &&
        Math.hypot(point.x - last.x, point.y - last.y) < 1
      ) {
        return;
      }

      setMeasure({
        ...current,
        points: [...current.points, { x: point.x, y: point.y }],
        finished: false,
      });
    },
    [setMeasure],
  );

  const finishMeasure = useCallback((): void => {
    const current = measureRef.current;

    if (!current.active || current.finished) {
      return;
    }

    const measureCopy = messagesRef.current.maps.raster.measure;
    const units = messagesRef.current.maps.editor.measure.unit;
    const scale = documentRef.current.canvas.metersPerPixel;

    if (current.mode === 'distance') {
      if (current.points.length < 2) {
        announce(measureCopy.distanceNeedsTwo);

        return;
      }

      const value = formatMeasureDistanceValue(
        measureRasterDistance(current.points, scale).meters,
        formatsRef.current.formatNumber,
        units,
      );

      setMeasure({ ...current, finished: true });
      announce(measureCopy.distanceFinished(value));

      return;
    }

    if (current.points.length < 3) {
      announce(measureCopy.areaNeedsThree);

      return;
    }

    const area = measureRasterArea(current.points, scale);
    const areaLabel = formatMeasureAreaValue(
      area.squareMeters,
      formatsRef.current.formatNumber,
      units,
    );
    const perimeterLabel = formatMeasureDistanceValue(
      area.perimeterMeters,
      formatsRef.current.formatNumber,
      units,
    );

    setMeasure({ ...current, finished: true });
    announce(measureCopy.areaFinished(areaLabel, perimeterLabel));
  }, [announce, setMeasure]);

  const clearMeasure = useCallback((): void => {
    setMeasure({ ...measureRef.current, points: [], finished: false });
    announce(messagesRef.current.maps.raster.measure.cleared);
  }, [announce, setMeasure]);

  const setStroke = useCallback((next: RasterStrokeState): void => {
    strokeRef.current = next;
    setStrokeState(next);
  }, []);

  const beginStroke = useCallback(
    (point: MapV4Point, mode?: RasterStrokeMode): void => {
      const current = strokeRef.current;
      // El ref se actualiza al instante: un cambio de capa en el mismo lote se
      // respeta aunque el estado de React aún no haya vuelto a renderizar.
      const layerId = activeLayerIdRef.current;

      // El submodo Tierra/Mar manda sobre la capa seleccionada: si la capa
      // activa no es la suya, el trazo se rechaza en silencio.
      if (current.active || !isStrokeLayerAllowed(mode, layerId)) {
        return;
      }

      const canvas = documentRef.current.canvas;

      if (!isCanvasPoint(point, canvas.width, canvas.height)) {
        return;
      }

      if (
        resolveActiveLayerStatus(documentRef.current, layerId) !== 'editable' ||
        isRasterCapacityFull(documentRef.current)
      ) {
        return;
      }

      // El pincel compartido no se toca: Suavizar ajusta solo la instantánea.
      const snapshot = brushRef.current;
      const brush: RasterBrushConfig =
        mode === 'smooth'
          ? {
              ...snapshot,
              size: Math.max(snapshot.size, RASTER_SMOOTH_BRUSH_SIZE),
              opacity: RASTER_SMOOTH_BRUSH_OPACITY,
            }
          : { ...snapshot };

      setStroke({
        active: true,
        layerId,
        mode: mode ?? null,
        brush,
        points: [{ x: point.x, y: point.y }],
      });
    },
    [setStroke],
  );

  /**
   * Acumula muestras del trazo activo en una única actualización de estado.
   *
   * Descarta puntos no finitos o fuera del canvas, corta al alcanzar el límite
   * de puntos por operación y deduplica muestras a menos de medio píxel de la
   * anterior.
   */
  const addStrokePoints = useCallback(
    (points: readonly MapV4Point[]): void => {
      const current = strokeRef.current;
      const canvas = documentRef.current.canvas;

      if (!current.active) {
        return;
      }

      const next = [...current.points];

      for (const point of points) {
        if (!isCanvasPoint(point, canvas.width, canvas.height)) {
          continue;
        }

        if (next.length >= MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation) {
          break;
        }

        const last = next[next.length - 1];

        if (
          last !== undefined &&
          Math.hypot(point.x - last.x, point.y - last.y) < 0.5
        ) {
          continue;
        }

        next.push({ x: point.x, y: point.y });
      }

      // Sin puntos aceptados no se publica estado: evita renders innecesarios.
      if (next.length === current.points.length) {
        return;
      }

      // Una única actualización sincroniza strokeRef y publica el estado.
      setStroke({ ...current, points: next });
    },
    [setStroke],
  );

  const addStrokePoint = useCallback(
    (point: MapV4Point): void => {
      addStrokePoints([point]);
    },
    [addStrokePoints],
  );

  /**
   * Confirma el trazo activo como un único paso de historial.
   *
   * Las muestras del gesto se parten con `splitMapBrushPoints` en trozos que
   * `mapBrushDabs` puede pintar sin ampliar el espaciado por el tope de dabs:
   * así un trazo rápido y largo no muestra huecos. Cada trozo es una operación
   * de pincel y todas se agregan en una sola entrada de undo/redo.
   */
  const commitStroke = useCallback((): void => {
    const current = strokeRef.current;

    if (!current.active || current.layerId === null) {
      return;
    }

    // El gesto termina siempre, aunque la validación acabe descartándolo.
    setStroke(EMPTY_STROKE);

    const layerId = current.layerId;
    const brushSnapshot = current.brush;
    const layer = documentRef.current.layers.find(
      (entry) => entry.id === layerId,
    );

    if (
      layer === undefined ||
      // Coherencia defensiva: el submodo capturado debe seguir admitiendo la
      // capa del trazo; si no, se descarta sin tocar documento ni historial.
      !isStrokeLayerAllowed(current.mode, layerId) ||
      resolveActiveLayerStatus(documentRef.current, layerId) !== 'editable'
    ) {
      return;
    }

    // Por seguridad: sin instantánea no hay parámetros con los que crear el trazo.
    if (brushSnapshot === null) {
      return;
    }

    // Los trozos consecutivos comparten el punto de corte, así que la unión de
    // sus dabs sigue siendo continua aunque se confirmen por separado.
    const chunks = splitMapBrushPoints(
      current.points,
      brushSnapshot.size,
      brushSnapshot.density,
    );
    const operations: MapV4Operation[] = [];

    for (const chunk of chunks) {
      const created = createMapV4Operation(
        {
          kind: 'brush',
          layerId,
          points: chunk,
          ...brushSnapshot,
        },
        createRasterOperationId,
      );

      // Todo o nada: un trozo inválido descarta el gesto completo sin tocar
      // documento ni historial.
      if (!created.ok) {
        return;
      }

      operations.push(created.operation);
    }

    if (operations.length === 0) {
      return;
    }

    const added = addMapV4Operations(documentRef.current, operations);

    if (!added.ok) {
      return;
    }

    // Una única entrada agrupa todas las operaciones del gesto: un solo undo
    // revierte el trazo completo. Solo se registra cuando `applyDocument` se va
    // a ejecutar (las operaciones recién creadas producen un documento nuevo).
    pushUndoEntry({ kind: 'added', operations });
    redoStackRef.current = [];
    syncHistoryFlags();
    applyDocument(added.document);
  }, [applyDocument, pushUndoEntry, setStroke, syncHistoryFlags]);

  const cancelStroke = useCallback((): void => {
    setStroke(EMPTY_STROKE);
  }, [setStroke]);

  const restorePathLayer = useCallback((): void => {
    const previous = pathPreviousLayerRef.current;

    pathPreviousLayerRef.current = null;

    if (previous !== null) {
      setActiveLayer(previous);
    }
  }, [setActiveLayer]);

  const startPath = useCallback((): void => {
    if (pathRef.current.active) {
      return;
    }

    // La capa propietaria del camino, oculta o bloqueada, no se edita: el modo
    // no arranca.
    if (
      RASTER_PATH_LAYER_ID === null ||
      resolveActiveLayerStatus(documentRef.current, RASTER_PATH_LAYER_ID) !==
        'editable' ||
      isRasterCapacityFull(documentRef.current)
    ) {
      return;
    }

    pathPreviousLayerRef.current = activeLayerIdRef.current;
    setPath({
      active: true,
      points: [],
      color: brushRef.current.color,
      width: resolvePathWidth(brushRef.current.size),
    });
    setActiveLayer(RASTER_PATH_LAYER_ID);
  }, [setActiveLayer, setPath]);

  const addPathPoint = useCallback(
    (point: MapV4Point): void => {
      const current = pathRef.current;

      if (!current.active) {
        return;
      }

      const canvas = documentRef.current.canvas;

      if (!isCanvasPoint(point, canvas.width, canvas.height)) {
        return;
      }

      if (
        RASTER_PATH_LAYER_ID === null ||
        resolveActiveLayerStatus(documentRef.current, RASTER_PATH_LAYER_ID) !==
          'editable'
      ) {
        return;
      }

      if (
        current.points.length >= MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation
      ) {
        return;
      }

      const last = current.points[current.points.length - 1];

      if (
        last !== undefined &&
        Math.hypot(point.x - last.x, point.y - last.y) < 0.5
      ) {
        return;
      }

      setPath({
        ...current,
        points: [...current.points, { x: point.x, y: point.y }],
      });
    },
    [setPath],
  );

  const commitPath = useCallback((): void => {
    const current = pathRef.current;

    if (!current.active || current.color === null || current.width === null) {
      return;
    }

    // Con menos de dos puntos el borrador sigue vivo: aún puede completarse.
    if (current.points.length < 2) {
      return;
    }

    // Si se agotó alguna cuota, el borrador se descarta sin crear la operación.
    if (isRasterCapacityFull(documentRef.current)) {
      setPath(EMPTY_PATH);
      restorePathLayer();

      return;
    }

    setPath(EMPTY_PATH);
    restorePathLayer();

    // Si la capa dejó de ser editable durante el borrador, no se persiste.
    if (
      RASTER_PATH_LAYER_ID !== 'routes' ||
      resolveActiveLayerStatus(documentRef.current, RASTER_PATH_LAYER_ID) !==
        'editable'
    ) {
      return;
    }

    const created = createMapV4Operation(
      {
        kind: 'path',
        layerId: RASTER_PATH_LAYER_ID,
        points: current.points,
        width: current.width,
        color: current.color,
        rank: 'primary',
      },
      createRasterOperationId,
    );

    if (!created.ok) {
      return;
    }

    const added = addMapV4Operation(documentRef.current, created.operation);

    if (!added.ok) {
      return;
    }

    pushUndoEntry({ kind: 'added', operations: [created.operation] });
    redoStackRef.current = [];
    syncHistoryFlags();
    applyDocument(added.document);
  }, [
    applyDocument,
    pushUndoEntry,
    restorePathLayer,
    setPath,
    syncHistoryFlags,
  ]);

  const cancelPath = useCallback((): void => {
    if (!pathRef.current.active) {
      return;
    }

    setPath(EMPTY_PATH);
    restorePathLayer();
  }, [restorePathLayer, setPath]);

  const placeLabel = useCallback(
    (text: string, point: MapV4Point): void => {
      const canvas = documentRef.current.canvas;

      if (!isCanvasPoint(point, canvas.width, canvas.height)) {
        return;
      }

      // Sin capa editable no se crea la operación, pero tampoco se tocan sus
      // propiedades: mostrar o desbloquear annotations es decisión del usuario.
      if (
        RASTER_LABEL_LAYER_ID !== 'annotations' ||
        resolveActiveLayerStatus(documentRef.current, RASTER_LABEL_LAYER_ID) !==
          'editable' ||
        isRasterCapacityFull(documentRef.current)
      ) {
        return;
      }

      const created = createMapV4Operation(
        {
          kind: 'label',
          layerId: RASTER_LABEL_LAYER_ID,
          text,
          x: point.x,
          y: point.y,
          size: resolveLabelSize(brushRef.current.size),
          color: brushRef.current.color,
          role: 'label',
          halo: null,
        },
        createRasterOperationId,
      );

      if (!created.ok) {
        return;
      }

      const added = addMapV4Operation(documentRef.current, created.operation);

      if (!added.ok) {
        return;
      }

      pushUndoEntry({ kind: 'added', operations: [created.operation] });
      redoStackRef.current = [];
      syncHistoryFlags();
      applyDocument(added.document);
    },
    [applyDocument, pushUndoEntry, syncHistoryFlags],
  );

  const placeStamp = useCallback(
    (kind: MapV4StampKind, point: MapV4Point): void => {
      if (kind !== 'forest' && kind !== 'mountain') {
        return;
      }

      const layerId = resolveStampLayerId(kind);
      const canvas = documentRef.current.canvas;

      if (
        layerId === null ||
        !isCanvasPoint(point, canvas.width, canvas.height)
      ) {
        return;
      }

      if (
        resolveActiveLayerStatus(documentRef.current, layerId) !== 'editable' ||
        isRasterCapacityFull(documentRef.current)
      ) {
        return;
      }

      const created = createMapV4Operation(
        {
          kind: 'stamp',
          layerId,
          stamp: kind,
          x: point.x,
          y: point.y,
          size: RASTER_STAMP_PRESET.size,
          rotation: RASTER_STAMP_PRESET.rotation,
          variant: RASTER_STAMP_PRESET.variant,
        },
        createRasterOperationId,
      );

      if (!created.ok) {
        return;
      }

      const added = addMapV4Operation(documentRef.current, created.operation);

      if (!added.ok) {
        return;
      }

      pushUndoEntry({ kind: 'added', operations: [created.operation] });
      redoStackRef.current = [];
      syncHistoryFlags();
      applyDocument(added.document);
    },
    [applyDocument, pushUndoEntry, syncHistoryFlags],
  );

  const beginErase = useCallback(
    (point: MapV4Point): void => {
      const current = eraseRef.current;
      // Igual que el trazo: la capa se captura al iniciar y el ref se lee al
      // instante para respetar un cambio de capa del mismo lote.
      const layerId = activeLayerIdRef.current;

      if (current.active) {
        return;
      }

      const canvas = documentRef.current.canvas;

      if (!isCanvasPoint(point, canvas.width, canvas.height)) {
        return;
      }

      // Misma guarda que las herramientas de pintado: la capa debe existir,
      // ser visible y no estar bloqueada. La opacidad no impide editar.
      if (
        resolveActiveLayerStatus(documentRef.current, layerId) !== 'editable'
      ) {
        return;
      }

      const gesture = [{ x: point.x, y: point.y }];

      setErase({
        active: true,
        layerId,
        points: gesture,
        operations: collectEraseTargets(
          documentRef.current,
          layerId,
          gesture,
          brushRef.current.size / 2,
          [],
        ),
      });
    },
    [setErase],
  );

  const addErasePoints = useCallback(
    (points: readonly MapV4Point[]): void => {
      const current = eraseRef.current;
      const canvas = documentRef.current.canvas;
      const layerId = current.layerId;

      if (!current.active || layerId === null) {
        return;
      }

      const next = [...current.points];

      for (const point of points) {
        if (!isCanvasPoint(point, canvas.width, canvas.height)) {
          continue;
        }

        const last = next[next.length - 1];

        if (
          last !== undefined &&
          Math.hypot(point.x - last.x, point.y - last.y) < 0.5
        ) {
          continue;
        }

        next.push({ x: point.x, y: point.y });
      }

      // Sin puntos aceptados no se publica estado: evita renders innecesarios.
      if (next.length === current.points.length) {
        return;
      }

      setErase({
        ...current,
        points: next,
        operations: collectEraseTargets(
          documentRef.current,
          layerId,
          next,
          brushRef.current.size / 2,
          current.operations,
        ),
      });
    },
    [setErase],
  );

  const commitErase = useCallback((): void => {
    const current = eraseRef.current;

    if (!current.active || current.layerId === null) {
      return;
    }

    // El gesto termina siempre, aunque la validación acabe descartándolo.
    setErase(EMPTY_ERASE);

    const document = documentRef.current;
    const layerId = current.layerId;

    // Si la capa dejó de ser editable durante el gesto, no se persiste.
    if (resolveActiveLayerStatus(document, layerId) !== 'editable') {
      return;
    }

    const presentIds = new Set(
      document.operations.map((operation) => operation.id),
    );
    const removed = current.operations.filter((operation) =>
      presentIds.has(operation.id),
    );

    if (removed.length === 0) {
      return;
    }

    const removedIds = new Set(removed.map((operation) => operation.id));
    const next: MapDocumentV4 = {
      ...document,
      operations: document.operations.filter(
        (operation) => !removedIds.has(operation.id),
      ),
    };

    // Un gesto de borrado es un único paso de historial: undo devuelve todas
    // las operaciones y redo las vuelve a quitar juntas.
    pushUndoEntry({ kind: 'removed', operations: removed });
    redoStackRef.current = [];
    syncHistoryFlags();
    applyDocument(next);
    announce(
      messagesRef.current.maps.editor.announcedMultiRemoved(
        formatsRef.current.formatNumber(removed.length),
      ),
    );
  }, [announce, applyDocument, pushUndoEntry, setErase, syncHistoryFlags]);

  const cancelErase = useCallback((): void => {
    setErase(EMPTY_ERASE);
  }, [setErase]);

  const beginArea = useCallback(
    (config: RasterAreaBrushConfig, point: MapV4Point): void => {
      const current = areaRef.current;

      if (current.active) {
        return;
      }

      const layerId = resolveStampLayerId(config.stamp);

      if (layerId === null) {
        return;
      }

      const canvas = documentRef.current.canvas;

      if (!isCanvasPoint(point, canvas.width, canvas.height)) {
        return;
      }

      if (
        resolveActiveLayerStatus(documentRef.current, layerId) !== 'editable' ||
        isRasterCapacityFull(documentRef.current)
      ) {
        return;
      }

      // La configuración se copia: el gesto no relee la selección de la vista.
      setArea({
        active: true,
        layerId,
        brush: { ...config },
        points: [{ x: point.x, y: point.y }],
      });
    },
    [setArea],
  );

  const addAreaPoints = useCallback(
    (points: readonly MapV4Point[]): void => {
      const current = areaRef.current;
      const canvas = documentRef.current.canvas;

      if (!current.active) {
        return;
      }

      const next = [...current.points];

      for (const point of points) {
        if (!isCanvasPoint(point, canvas.width, canvas.height)) {
          continue;
        }

        if (next.length >= MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation) {
          break;
        }

        const last = next[next.length - 1];

        if (
          last !== undefined &&
          Math.hypot(point.x - last.x, point.y - last.y) < 0.5
        ) {
          continue;
        }

        next.push({ x: point.x, y: point.y });
      }

      // Sin puntos aceptados no se publica estado: evita renders innecesarios.
      if (next.length === current.points.length) {
        return;
      }

      setArea({ ...current, points: next });
    },
    [setArea],
  );

  const commitArea = useCallback((): void => {
    const current = areaRef.current;

    if (!current.active) {
      return;
    }

    // El gesto termina siempre, aunque la validación acabe descartándolo.
    setArea(EMPTY_AREA);

    const layerId = current.layerId;
    const brushSnapshot = current.brush;

    // La capa pudo cambiar durante el gesto: si dejó de ser editable o el
    // documento agotó su capacidad, el reparto se descarta sin persistir.
    if (
      layerId === null ||
      brushSnapshot === null ||
      resolveActiveLayerStatus(documentRef.current, layerId) !== 'editable' ||
      isRasterCapacityFull(documentRef.current)
    ) {
      return;
    }

    const bounds = pointsBoundsV4(current.points);

    if (bounds === null) {
      return;
    }

    const canvas = documentRef.current.canvas;
    const area = clipBoundsToCanvas(
      expandBoundsV4(bounds, brushSnapshot.radius),
      canvas.width,
      canvas.height,
    );

    if (area === null) {
      return;
    }

    const scattered = scatterMapV4Stamps({
      area,
      stamp: brushSnapshot.stamp,
      density: brushSnapshot.density,
      radius: brushSnapshot.radius,
      minScale: brushSnapshot.minScale,
      maxScale: brushSnapshot.maxScale,
      minSeparation: brushSnapshot.minSeparation,
      seed: brushSnapshot.seed,
    });

    if (scattered.stamps.length === 0) {
      return;
    }

    const created: MapV4Operation[] = [];

    for (const stamp of scattered.stamps) {
      const result = createMapV4Operation(
        {
          kind: 'stamp',
          layerId,
          stamp: brushSnapshot.stamp,
          x: stamp.x,
          y: stamp.y,
          size: Math.min(
            RASTER_AREA_STAMP_SIZE_MAX,
            Math.max(
              RASTER_AREA_STAMP_SIZE_MIN,
              roundRasterBrushValue(brushSnapshot.radius * stamp.scale * 2),
            ),
          ),
          rotation: stamp.rotation,
          variant: stamp.variant,
        },
        createRasterOperationId,
      );

      // Todo o nada: un sello inválido descarta el lote completo sin tocar
      // documento ni historial.
      if (!result.ok) {
        return;
      }

      created.push(result.operation);
    }

    const added = addMapV4Operations(documentRef.current, created);

    if (!added.ok) {
      return;
    }

    pushUndoEntry({ kind: 'added', operations: created });
    redoStackRef.current = [];
    syncHistoryFlags();
    applyDocument(added.document);
  }, [applyDocument, pushUndoEntry, setArea, syncHistoryFlags]);

  const cancelArea = useCallback((): void => {
    setArea(EMPTY_AREA);
  }, [setArea]);

  const undo = useCallback((): void => {
    // Con un trazo, un borrador de caminos, un borrado o un gesto de área
    // activo no se toca el historial.
    if (
      strokeRef.current.active ||
      pathRef.current.active ||
      eraseRef.current.active ||
      areaRef.current.active
    ) {
      return;
    }

    // En conflicto hay que resolver el guardado antes de deshacer.
    if (autosaveRef.current?.getState().state === 'conflict') {
      return;
    }

    const stack = undoStackRef.current;

    while (stack.length > 0) {
      const entry = stack.pop();

      if (entry === undefined) {
        break;
      }

      let next = documentRef.current;
      const affected: MapV4Operation[] = [];

      // Deshacer invierte el gesto: si creó operaciones, las retira; si las
      // borró, las devuelve. Una entrada puede agrupar varias operaciones.
      if (entry.kind === 'added') {
        for (const operation of entry.operations) {
          const candidate = removeMapV4Operation(next, operation.id);

          if (candidate !== next) {
            affected.push(operation);
            next = candidate;
          }
        }
      } else {
        for (const operation of entry.operations) {
          const result = addMapV4Operation(next, operation);

          if (result.ok) {
            affected.push(operation);
            next = result.document;
          }
        }
      }

      // Ninguna operación del lote seguía siendo aplicable: se descarta la
      // entrada sin bloquear el resto del historial.
      if (affected.length === 0) {
        continue;
      }

      redoStackRef.current = [
        ...redoStackRef.current,
        { kind: entry.kind, operations: affected },
      ];
      applyDocument(next);
      syncHistoryFlags();
      announce(messagesRef.current.maps.editor.announcedUndo);

      return;
    }

    syncHistoryFlags();
  }, [announce, applyDocument, syncHistoryFlags]);

  const redo = useCallback((): void => {
    // Mismas guardas que undo: gesto activo o conflicto.
    if (
      strokeRef.current.active ||
      pathRef.current.active ||
      eraseRef.current.active ||
      areaRef.current.active
    ) {
      return;
    }

    if (autosaveRef.current?.getState().state === 'conflict') {
      return;
    }

    const stack = redoStackRef.current;

    while (stack.length > 0) {
      const entry = stack.pop();

      if (entry === undefined) {
        break;
      }

      let next = documentRef.current;
      const affected: MapV4Operation[] = [];

      // Rehacer repite el gesto original: vuelve a crear lo que se deshizo de
      // una entrada `added` o vuelve a borrar lo de una `removed`.
      if (entry.kind === 'added') {
        for (const operation of entry.operations) {
          const result = addMapV4Operation(next, operation);

          if (result.ok) {
            next = result.document;
            affected.push(operation);
          }
        }
      } else {
        for (const operation of entry.operations) {
          const candidate = removeMapV4Operation(next, operation.id);

          if (candidate !== next) {
            next = candidate;
            affected.push(operation);
          }
        }
      }

      // Si no queda ninguna operación aplicable, se descarta la entrada.
      if (affected.length === 0) {
        continue;
      }

      pushUndoEntry({ kind: entry.kind, operations: affected });
      applyDocument(next);
      syncHistoryFlags();
      announce(messagesRef.current.maps.editor.announcedRedo);

      return;
    }

    syncHistoryFlags();
  }, [announce, applyDocument, pushUndoEntry, syncHistoryFlags]);

  const captureThumbnail = useCallback((): void => {
    // Reintento desde la vista: no recaptura si el documento no cambió desde
    // la última miniatura confirmada.
    captureThumbnailIfStale();
  }, [captureThumbnailIfStale]);

  return {
    state: {
      document: documentState,
      save,
      conflictRevision,
      measure,
      stroke,
      path: pathState,
      erase: eraseState,
      area: areaState,
      brush,
      activeLayerId,
      activeLayerStatus,
      capacity,
      thumbnail,
      announcement,
      alert,
      canUndo: historyFlags.canUndo,
      canRedo: historyFlags.canRedo,
    },
    actions: {
      setActiveLayer,
      setBrushSize,
      setBrushColor,
      setBrushOpacity,
      setLayerVisible,
      setLayerLocked,
      setLayerOpacity,
      announceLayerOpacity,
      moveLayer,
      setMetersPerPixel,
      saveNow,
      retrySave,
      reloadAfterConflict,
      discardChanges,
      saveAsCopy,
      toggleMeasure,
      setMeasureMode,
      addMeasurePoint,
      finishMeasure,
      clearMeasure,
      beginStroke,
      addStrokePoint,
      addStrokePoints,
      commitStroke,
      cancelStroke,
      startPath,
      addPathPoint,
      commitPath,
      cancelPath,
      placeLabel,
      placeStamp,
      beginErase,
      addErasePoints,
      commitErase,
      cancelErase,
      beginArea,
      addAreaPoints,
      commitArea,
      cancelArea,
      undo,
      redo,
      captureThumbnail,
    },
  };
}
