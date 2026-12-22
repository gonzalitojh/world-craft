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
  addMapV4Operation,
  createMapV4Operation,
  removeMapV4Operation,
} from '../../shared/maps/operations-v4';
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

/** Estado efímero del trazo de pincel. */
export interface RasterStrokeState {
  readonly active: boolean;
  /** Capa capturada al iniciar el trazo; `null` si no hay trazo. */
  readonly layerId: MapV4LayerId | null;
  /** Instantánea del pincel capturada al iniciar el trazo; `null` si no hay trazo. */
  readonly brush: RasterBrushConfig | null;
  readonly points: readonly MapV4Point[];
}

const EMPTY_STROKE: RasterStrokeState = Object.freeze({
  active: false,
  layerId: null,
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

/** Configuración efímera del pincel. Se inicializa con RASTER_BRUSH_PRESET. */
export interface RasterBrushConfig {
  readonly size: number;
  readonly opacity: number;
  readonly roughness: number;
  readonly density: number;
  readonly color: string;
  readonly variant: number;
}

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

/** Acota las capas que admiten pincel en el esquema v4. */
function isBrushLayerId(layerId: MapV4LayerId): layerId is 'terrain' | 'water' {
  return layerId === 'terrain' || layerId === 'water';
}

/** Capa destino de cada sello: bosque sobre vegetación, montaña sobre relieve. */
function resolveStampLayerId(kind: MapV4StampKind): 'vegetation' | 'relief' {
  return kind === 'forest' ? 'vegetation' : 'relief';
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
  readonly beginStroke: (point: MapV4Point) => void;
  readonly addStrokePoint: (point: MapV4Point) => void;
  /**
   * Incorpora varias muestras del trazo en una única actualización de estado.
   * Conserva la misma validación que `addStrokePoint` (punto dentro del canvas,
   * límite de puntos, deduplicación por distancia) sin renderizar por cada
   * muestra descartada ni por lote vacío.
   */
  readonly addStrokePoints: (points: readonly MapV4Point[]) => void;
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
  const undoStackRef = useRef<MapV4Operation[]>([]);
  const redoStackRef = useRef<MapV4Operation[]>([]);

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

  /** Apila una operación en undo respetando el límite, sin vaciar redo. */
  const pushUndoOperation = useCallback((operation: MapV4Operation): void => {
    const stack = undoStackRef.current;
    const next = [...stack, operation];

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
    // Un documento nuevo invalida cualquier trazo o borrador en curso.
    strokeRef.current = EMPTY_STROKE;
    setStrokeState(EMPTY_STROKE);
    pathRef.current = EMPTY_PATH;
    setPathState(EMPTY_PATH);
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

      if (layerId !== 'routes') {
        discardPathDraft();
      }
    },
    [discardPathDraft],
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

      if (layerId === 'routes' && !visible) {
        discardPathDraft();
      }

      const layers = messagesRef.current.maps.raster.layers;

      announce(
        visible
          ? layers.announcedShown(layerName(layerId))
          : layers.announcedHidden(layerName(layerId)),
      );
    },
    [announce, applyDocument, discardPathDraft, layerName],
  );

  const setLayerLocked = useCallback(
    (layerId: MapV4LayerId, locked: boolean): void => {
      const current = documentRef.current;
      const next = setRasterLayerLocked(current, layerId, locked);

      if (next === current) {
        return;
      }

      applyDocument(next);

      if (layerId === 'routes' && locked) {
        discardPathDraft();
      }

      const layers = messagesRef.current.maps.raster.layers;

      announce(
        locked
          ? layers.announcedLocked(layerName(layerId))
          : layers.announcedUnlocked(layerName(layerId)),
      );
    },
    [announce, applyDocument, discardPathDraft, layerName],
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
    (point: MapV4Point): void => {
      const current = strokeRef.current;

      if (current.active || !isBrushLayerId(activeLayerId)) {
        return;
      }

      const canvas = documentRef.current.canvas;

      if (!isCanvasPoint(point, canvas.width, canvas.height)) {
        return;
      }

      if (
        resolveActiveLayerStatus(documentRef.current, activeLayerId) !==
          'editable' ||
        isRasterCapacityFull(documentRef.current)
      ) {
        return;
      }

      setStroke({
        active: true,
        layerId: activeLayerId,
        brush: { ...brushRef.current },
        points: [{ x: point.x, y: point.y }],
      });
    },
    [activeLayerId, setStroke],
  );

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
      !isBrushLayerId(layerId) ||
      resolveActiveLayerStatus(documentRef.current, layerId) !== 'editable'
    ) {
      return;
    }

    // Por seguridad: sin instantánea no hay parámetros con los que crear el trazo.
    if (brushSnapshot === null) {
      return;
    }

    const created = createMapV4Operation(
      {
        kind: 'brush',
        layerId,
        points: current.points,
        ...brushSnapshot,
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

    // Solo se registra en el historial cuando `applyDocument` se va a ejecutar
    // (la operación recién creada produce un documento nuevo).
    pushUndoOperation(created.operation);
    redoStackRef.current = [];
    syncHistoryFlags();
    applyDocument(added.document);
  }, [applyDocument, pushUndoOperation, setStroke, syncHistoryFlags]);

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

    // La capa routes oculta o bloqueada no se edita: el modo no arranca.
    if (
      resolveActiveLayerStatus(documentRef.current, 'routes') !== 'editable' ||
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
    setActiveLayer('routes');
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
        resolveActiveLayerStatus(documentRef.current, 'routes') !== 'editable'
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
      resolveActiveLayerStatus(documentRef.current, 'routes') !== 'editable'
    ) {
      return;
    }

    const created = createMapV4Operation(
      {
        kind: 'path',
        layerId: 'routes',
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

    pushUndoOperation(created.operation);
    redoStackRef.current = [];
    syncHistoryFlags();
    applyDocument(added.document);
  }, [
    applyDocument,
    pushUndoOperation,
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
        resolveActiveLayerStatus(documentRef.current, 'annotations') !==
          'editable' ||
        isRasterCapacityFull(documentRef.current)
      ) {
        return;
      }

      const created = createMapV4Operation(
        {
          kind: 'label',
          layerId: 'annotations',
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

      pushUndoOperation(created.operation);
      redoStackRef.current = [];
      syncHistoryFlags();
      applyDocument(added.document);
    },
    [applyDocument, pushUndoOperation, syncHistoryFlags],
  );

  const placeStamp = useCallback(
    (kind: MapV4StampKind, point: MapV4Point): void => {
      if (kind !== 'forest' && kind !== 'mountain') {
        return;
      }

      const layerId = resolveStampLayerId(kind);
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

      pushUndoOperation(created.operation);
      redoStackRef.current = [];
      syncHistoryFlags();
      applyDocument(added.document);
    },
    [applyDocument, pushUndoOperation, syncHistoryFlags],
  );

  const undo = useCallback((): void => {
    // Con un trazo o un borrador de caminos activo no se toca el historial.
    if (strokeRef.current.active || pathRef.current.active) {
      return;
    }

    // En conflicto hay que resolver el guardado antes de deshacer.
    if (autosaveRef.current?.getState().state === 'conflict') {
      return;
    }

    const stack = undoStackRef.current;

    while (stack.length > 0) {
      const operation = stack.pop();

      if (operation === undefined) {
        break;
      }

      // Si la operación ya no existe en el documento, se descarta la entrada
      // sin bloquear el resto del historial.
      if (
        !documentRef.current.operations.some(
          (entry) => entry.id === operation.id,
        )
      ) {
        continue;
      }

      const next = removeMapV4Operation(documentRef.current, operation.id);

      // Misma referencia: el ID no estaba, se descarta la entrada.
      if (next === documentRef.current) {
        continue;
      }

      redoStackRef.current = [...redoStackRef.current, operation];
      applyDocument(next);
      syncHistoryFlags();
      announce(messagesRef.current.maps.editor.announcedUndo);

      return;
    }

    syncHistoryFlags();
  }, [announce, applyDocument, syncHistoryFlags]);

  const redo = useCallback((): void => {
    // Mismas guardas que undo: trazo o borrador de caminos activo, o conflicto.
    if (strokeRef.current.active || pathRef.current.active) {
      return;
    }

    if (autosaveRef.current?.getState().state === 'conflict') {
      return;
    }

    const stack = redoStackRef.current;

    while (stack.length > 0) {
      const operation = stack.pop();

      if (operation === undefined) {
        break;
      }

      const result = addMapV4Operation(documentRef.current, operation);

      // Si no valida, se descarta la entrada sin modificar el documento.
      if (!result.ok) {
        continue;
      }

      pushUndoOperation(operation);
      applyDocument(result.document);
      syncHistoryFlags();
      announce(messagesRef.current.maps.editor.announcedRedo);

      return;
    }

    syncHistoryFlags();
  }, [announce, applyDocument, pushUndoOperation, syncHistoryFlags]);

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
      undo,
      redo,
      captureThumbnail,
    },
  };
}
