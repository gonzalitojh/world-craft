/**
 * Hook del editor de mapas (#154, fase F4).
 *
 * Orquesta MapLibre, Terra Draw, el documento v2, el historial y el
 * autoguardado. No expone objetos de MapLibre ni de Terra Draw en el estado
 * público: F5 solo consume `containerRef`, `state` y `actions`.
 *
 * Reglas de render:
 * - Una única fuente GeoJSON (`MAP_EDITOR_SOURCE_ID`) con las capas visibles y
 *   expresiones `match` por capa; el tema se aplica con `setPaintProperty`.
 * - Solo la feature activa vive en Terra Draw. Al seleccionarla se excluye de la
 *   fuente de MapLibre y, al aplicar, cancelar o deseleccionar, se restaura.
 * - Una capa bloqueada se selecciona con las capas de selección de solo lectura
 *   (halo y línea discontinua), sin asas.
 *
 * Se monta en el chunk diferido de la página; este módulo importa MapLibre y
 * Terra Draw a propósito.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  Map as MapLibreMap,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  TerraDraw,
  TerraDrawCircleMode,
  TerraDrawLineStringMode,
  TerraDrawPointMode,
  TerraDrawPolygonMode,
  TerraDrawRectangleMode,
  TerraDrawSelectMode,
  type GeoJSONStoreFeatures,
} from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';

import type {
  MapDetail,
  MapExportFormat,
  MapSummary,
} from '../../shared/contracts/maps';
import type { MapBounds } from '../../shared/maps/bounds';
import {
  MAP_DOCUMENT_LIMITS,
  byteLength,
  serializeMapDocumentCompact,
  type MapDocument,
  type MapFeature,
  type MapGeometry,
  type MapLayer,
  type MapLayerKind,
} from '../../shared/maps/document';
import { createDefaultMapLayerStyle } from '../../shared/maps/kinds';
import type { MapLayerStyleSettings } from '../../shared/maps/kinds';
import type { MapGeoJsonErrorCode } from '../../shared/maps/geojson';
import { resolveMapLayerStyle, type MapStyle } from '../../shared/maps/style';
import { useI18n } from '../i18n/provider';
import type { MessageCatalog } from '../messages';
import { MAP_EDITOR_CANVAS_HELP_ID } from '../maps/accessibility';
import {
  computeVisibleFeatureBounds,
  MAP_FIT_PADDING,
  resolveInitialCamera,
} from '../maps/camera';
import { captureMapThumbnail } from '../maps/capture';
import {
  createMapCapturePlan,
  MAP_VIEWER_CANVAS_CONTEXT,
  type MapCapturePlan,
} from '../maps/capture-plan';
import {
  MAP_EDITOR_SELECTION_HALO_LAYER_ID,
  MAP_EDITOR_SELECTION_LINE_LAYER_ID,
  MAP_EDITOR_SELECTION_POINT_LAYER_ID,
  MAP_EDITOR_SELECTION_SOURCE_ID,
  MAP_EDITOR_SOURCE_ID,
  mapEditorFeatureCollection,
  mapEditorPaintUpdates,
  mapEditorSelectionCollection,
  mapEditorSelectionLayers,
  mapEditorSelectionPaintUpdates,
  mapEditorStyleSpec,
  mapEditorVisibleLayerIds,
} from '../maps/editor-style';
import {
  createMapAutosave,
  resolveSaveAlert,
  type MapAutosaveSaveResult,
  type MapAutosaveSnapshot,
  type MapAutosaveState,
} from '../maps/editor/autosave';
import {
  addFeature,
  createLayer as createLayerOperation,
  deleteLayer as deleteLayerOperation,
  duplicateFeature,
  removeFeature,
  renameLayer as renameLayerOperation,
  reorderLayer,
  replaceFeatures,
  setLayerLocked,
  setLayerStyle as setLayerStyleOperation,
  setLayerVisible,
  updateFeatureGeometry,
  type MapLayerStylePatch,
  type MapOperationResult,
} from '../maps/editor/document-ops';
import {
  buildGeoJsonExport,
  buildPngPlan,
  buildSvgExport,
  sanitizeMapExportName,
} from '../maps/editor/export-plan';
import {
  countVertices,
  isGeometryAllowedInLayer,
  normalizeDraftGeometry,
} from '../maps/editor/geometry';
import {
  createEditorHistory,
  type MapEditorHistory,
} from '../maps/editor/history';
import {
  selectionForFeature,
  topmostFeatureAt,
  type MapFeatureSelection,
} from '../maps/editor/selection';
import {
  MAP_EDITOR_CANVAS_ARIA_KEYSHORTCUTS,
  resolveMapEditorShortcut,
  type MapEditorCommand,
  type MapEditorTool,
} from '../maps/editor/shortcuts';
import {
  MAP_EDITOR_DRAW_MODES,
  MAP_EDITOR_DRAW_PREFIX,
  MAP_EDITOR_SELECT_FLAGS,
  mapEditorDrawStyleInput,
  mapEditorDrawStyles,
  normalizeEditorDrawGeometry,
} from '../maps/editor/terra-draw';
import type { MapViewport } from '../maps/editor/projection';
import { readMapPalette } from '../maps/palette-dom';
import { MAP_PALETTE_FALLBACK, type MapPalette } from '../maps/palette';
import { supportsWebGl2 } from '../maps/webgl';

/** Estados del motor del editor. */
export type MapEditorStatus =
  'idle' | 'loading' | 'ready' | 'webgl' | 'engine' | 'tools-error';

/** Estado de la captura de miniatura. */
export type MapEditorThumbnailStatus = 'idle' | 'pending' | 'error';

/** Estado de una exportación. */
export type MapEditorExportStatus = 'idle' | 'exporting' | 'error';

/**
 * Resultado visible de una exportación para el diálogo de la UI.
 *
 * F5 necesita distinguir «guardado», «cancelado en el diálogo nativo» y
 * «error» para cerrar el diálogo solo cuando corresponde; F4 exponía `void`.
 */
export type MapEditorExportOutcome = 'saved' | 'cancelled' | 'error';

/** Estado de una importación. */
export type MapEditorImportStatus = 'idle' | 'importing' | 'error';

/** Opciones del hook. */
export interface UseMapEditorOptions {
  readonly worldId: string;
  readonly mapId: string;
  readonly mapName: string;
  readonly initialDocument: MapDocument;
  readonly initialRevision: number;
  readonly style: MapStyle;
  readonly bounds: MapBounds | null;
  /** El editor solo monta el motor cuando la pantalla está activa. */
  readonly active: boolean;
  /** Cambia para reintentar la sonda WebGL2 o la creación del motor. */
  readonly retryToken: number;
  readonly onThumbnailSaved?: ((summary: MapSummary) => void) | undefined;
  readonly onNotify?:
    ((tone: 'success' | 'error' | 'info', message: string) => void) | undefined;
}

/** Estado público del editor. */
export interface MapEditorState {
  readonly status: MapEditorStatus;
  readonly document: MapDocument | null;
  readonly activeLayerId: string | null;
  readonly tool: MapEditorTool;
  readonly selection: MapFeatureSelection | null;
  readonly save: MapAutosaveSnapshot;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly zoom: number | null;
  readonly bounds: MapBounds | null;
  readonly announcement: string;
  /** Mensaje que debe anunciarse en una región viva `assertive`. */
  readonly alert: string;
  readonly draftVertices: number;
  readonly exportStatus: MapEditorExportStatus;
  readonly exportError: string | null;
  readonly importStatus: MapEditorImportStatus;
  readonly importError: string | null;
  readonly thumbnailStatus: MapEditorThumbnailStatus;
  readonly conflictRevision: number | null;
}

/** Acciones del editor. */
export interface MapEditorActions {
  readonly setTool: (tool: MapEditorTool) => void;
  readonly setActiveLayer: (layerId: string) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly saveNow: () => Promise<void>;
  /** Reintenta un guardado en estado `error` sin esperar al debounce. */
  readonly retrySave: () => Promise<void>;
  readonly duplicateSelected: () => void;
  readonly deleteSelected: () => void;
  readonly deselect: () => void;
  readonly createLayer: (
    name: string,
    kind: MapLayerKind,
  ) => MapOperationResult<MapLayer>;
  readonly renameLayer: (
    layerId: string,
    name: string,
  ) => MapOperationResult<MapLayer>;
  readonly deleteLayer: (layerId: string) => MapOperationResult<void>;
  readonly moveLayer: (layerId: string, direction: 'up' | 'down') => void;
  readonly setLayerVisible: (layerId: string, visible: boolean) => void;
  readonly setLayerLocked: (layerId: string, locked: boolean) => void;
  readonly setLayerStyle: (
    layerId: string,
    patch: Partial<MapLayerStyleSettings>,
  ) => void;
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
  readonly fit: () => void;
  /** `fileName` permite el campo de nombre del diálogo de exportación. */
  readonly exportMap: (
    format: MapExportFormat,
    fileName?: string | undefined,
  ) => Promise<MapEditorExportOutcome>;
  readonly importGeoJson: (layerId?: string) => Promise<void>;
  readonly reloadAfterConflict: () => Promise<void>;
  readonly discardChanges: () => Promise<void>;
  /** `name` permite el nombre editable del diálogo «Guardar como copia». */
  readonly saveAsCopy: (name?: string | undefined) => Promise<void>;
  readonly captureThumbnail: () => void;
  readonly retry: () => void;
}

/** Superficie que consume la página del editor. */
export interface MapEditorController {
  readonly containerRef: RefObject<HTMLDivElement | null>;
  readonly state: MapEditorState;
  readonly actions: MapEditorActions;
}

/** Milisegundos para agrupar cambios de estilo en un único paso. */
const MAP_EDITOR_STYLE_BURST_MS = 600;

/** Milisegundos mínimos entre dos anuncios de autoguardado rutinario. */
const MAP_EDITOR_SAVE_ANNOUNCE_MS = 30_000;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** ID opaco compatible con `MAP_ELEMENT_ID_PATTERN`. */
function createEditorId(): string {
  const random = globalThis.crypto?.randomUUID?.();

  if (random !== undefined) {
    return random;
  }

  return `wc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function roundCoordinate(value: number): number {
  return Math.round(value * 10_000_000) / 10_000_000;
}

/** Capa activa inicial: la primera visible y desbloqueada de frente a fondo. */
function initialActiveLayerId(document: MapDocument): string | null {
  const frontToBack = [...document.layers].reverse();
  const preferred =
    frontToBack.find((layer) => layer.visible && !layer.locked) ??
    frontToBack.find((layer) => layer.visible) ??
    document.layers[0];

  return preferred?.id ?? null;
}

/** Siguiente capa activa cuando la actual desaparece. */
function nextActiveLayerId(
  document: MapDocument,
  excludedLayerId: string,
): string | null {
  const candidates = [...document.layers]
    .reverse()
    .filter((layer) => layer.id !== excludedLayerId);
  const preferred =
    candidates.find((layer) => layer.visible && !layer.locked) ??
    candidates.find((layer) => layer.visible) ??
    candidates[0];

  return preferred?.id ?? null;
}

/** Familia de capa que usa una herramienta; `select` no tiene familia. */
function toolLayerKind(tool: MapEditorTool): MapLayerKind | null {
  switch (tool) {
    case 'select':
      return null;
    case 'point':
      return 'point';
    case 'linestring':
      return 'path';
    case 'polygon':
    case 'rectangle':
    case 'circle':
      return 'region';
  }
}

/** Indica si la herramienta encaja con la capa activa. */
function toolFitsLayer(tool: MapEditorTool, layer: MapLayer): boolean {
  const kind = toolLayerKind(tool);

  return kind === null || kind === layer.kind;
}

/**
 * Indica si una herramienta se puede usar sobre una capa.
 *
 * `select` solo necesita que la capa sea visible; las de dibujo exigen que la
 * capa sea visible, esté desbloqueada y sea de su familia.
 */
function toolAllowedOnLayer(tool: MapEditorTool, layer: MapLayer): boolean {
  if (tool === 'select') {
    return layer.visible;
  }

  return layer.visible && !layer.locked && toolFitsLayer(tool, layer);
}

function geometryFingerprint(geometry: MapGeometry): string {
  return JSON.stringify(geometry);
}

/** Clave de microcopy del tipo de geometría guardado. */
function geometryKindKey(
  kind: MapGeometry['type'],
): 'point' | 'line' | 'polygon' {
  switch (kind) {
    case 'Point':
      return 'point';
    case 'LineString':
      return 'line';
    case 'Polygon':
      return 'polygon';
  }
}

/** Cuenta vértices de una geometría en bruto de Terra Draw. */
function roughVertexCount(geometry: unknown): number {
  if (typeof geometry !== 'object' || geometry === null) {
    return 0;
  }

  const candidate = geometry as {
    readonly type?: unknown;
    readonly coordinates?: unknown;
  };

  if (candidate.type === 'Point') {
    return 1;
  }

  if (candidate.type === 'LineString' && Array.isArray(candidate.coordinates)) {
    return candidate.coordinates.length;
  }

  if (candidate.type === 'Polygon' && Array.isArray(candidate.coordinates)) {
    const ring = candidate.coordinates[0];

    if (!Array.isArray(ring)) {
      return 0;
    }

    const first = ring[0];
    const last = ring[ring.length - 1];

    if (
      Array.isArray(first) &&
      Array.isArray(last) &&
      first[0] === last[0] &&
      first[1] === last[1]
    ) {
      return Math.max(0, ring.length - 1);
    }

    return ring.length;
  }

  return 0;
}

/** Bounds del viewport actual, recortados al rango válido. */
function boundsFromMap(map: MapLibreMap): MapBounds | null {
  const bounds = map.getBounds();
  const west = Math.max(-180, bounds.getWest());
  const east = Math.min(180, bounds.getEast());
  const south = Math.max(-90, bounds.getSouth());
  const north = Math.min(90, bounds.getNorth());

  if (west > east || south > north) {
    return null;
  }

  return {
    west: roundCoordinate(west),
    south: roundCoordinate(south),
    east: roundCoordinate(east),
    north: roundCoordinate(north),
    zoom: roundCoordinate(map.getZoom()),
  };
}

function sameBounds(
  first: MapBounds | null,
  second: MapBounds | null,
): boolean {
  if (first === null || second === null) {
    return first === second;
  }

  return (
    first.west === second.west &&
    first.south === second.south &&
    first.east === second.east &&
    first.north === second.north &&
    first.zoom === second.zoom
  );
}

/** Mensajes del editor de mapas, derivados del catálogo. */
type MapEditorMessages = MessageCatalog['maps']['editor'];

/** Traduce un código de error de importación a un mensaje legible. */
function importErrorMessage(
  reason: MapGeoJsonErrorCode,
  errors: MapEditorMessages['import']['errors'],
): string {
  switch (reason) {
    case 'MAP_GEOJSON_INVALID_INPUT':
    case 'MAP_GEOJSON_INVALID_JSON':
    case 'MAP_GEOJSON_INVALID_COLLECTION':
      return errors.invalidJson;
    case 'MAP_GEOJSON_TOO_LARGE':
      return errors.tooLarge;
    case 'MAP_GEOJSON_TOO_MANY_FEATURES':
      return errors.tooManyFeatures;
    case 'MAP_GEOJSON_MULTI_GEOMETRY':
      return errors.multiGeometry;
    case 'MAP_GEOJSON_UNSUPPORTED_GEOMETRY':
    case 'MAP_GEOJSON_INVALID_GEOMETRY':
      return errors.unsupportedGeometry;
    case 'MAP_GEOJSON_POLYGON_HOLES':
      return errors.holes;
    case 'MAP_GEOJSON_INVALID_LAYER':
    case 'MAP_GEOJSON_LAYER_MISMATCH':
      return errors.layerUnavailable;
    default:
      return errors.unknown;
  }
}

/** Feature del documento como feature del store de Terra Draw. */
function toStoreFeature(feature: MapFeature): GeoJSONStoreFeatures {
  // Terra Draw resuelve las banderas de edición (`draggable`, asas de vértice)
  // por `properties.mode`; sin él, una feature añadida al store por selección
  // se pinta, pero no se puede arrastrar ni editar. La geometría guardada no
  // recuerda la herramienta, así que el modo se deduce del tipo.
  const mode =
    feature.geometry.type === 'Point'
      ? 'point'
      : feature.geometry.type === 'LineString'
        ? 'linestring'
        : 'polygon';

  return {
    type: 'Feature',
    id: feature.id,
    geometry: feature.geometry as unknown as GeoJSONStoreFeatures['geometry'],
    properties: {
      wcId: feature.id,
      wcLayerId: feature.layerId,
      mode,
    },
  };
}

/**
 * Hook del editor de mapas.
 *
 * Requiere `WorldCraftMapsApi` en `window.worldCraft.maps` y que el componente
 * monte `containerRef` antes de que el estado pase a `loading`.
 */
export function useMapEditor({
  worldId,
  mapId,
  mapName,
  initialDocument,
  initialRevision,
  style,
  bounds,
  active,
  retryToken,
  onThumbnailSaved,
  onNotify,
}: UseMapEditorOptions): MapEditorController {
  const { messages, formats } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const paletteRef = useRef<MapPalette>(MAP_PALETTE_FALLBACK);
  const styleRef = useRef<MapStyle>(style);
  const boundsRef = useRef<MapBounds | null>(bounds);
  const documentRef = useRef<MapDocument | null>(initialDocument);
  const selectionRef = useRef<MapFeatureSelection | null>(null);
  const toolRef = useRef<MapEditorTool>('select');
  const activeLayerRef = useRef<MapLayer | null>(null);
  const activeLayerIdRef = useRef<string | null>(
    initialActiveLayerId(initialDocument),
  );
  const statusRef = useRef<MapEditorStatus>('idle');
  const thumbnailRef = useRef<MapEditorThumbnailStatus>('idle');
  const mountedRef = useRef(true);
  const managingSelectionRef = useRef(false);
  const suppressBoundsRef = useRef(true);
  /** El encuadre solo se persiste tras un gesto real del usuario. */
  const userMovedRef = useRef(false);
  const refreshRenderRef = useRef<() => void>(() => {});
  const manualSaveRef = useRef(false);
  const lastSaveStateRef = useRef<MapAutosaveState>('idle');
  const lastSavedAnnouncementRef = useRef(0);
  const styleBurstRef = useRef<{
    key: string;
    timer: ReturnType<typeof setTimeout> | null;
  }>({ key: '', timer: null });
  const messagesRef = useRef(messages);
  const formatsRef = useRef(formats);
  const onNotifyRef = useRef(onNotify);
  const onThumbnailSavedRef = useRef(onThumbnailSaved);
  const mapNameRef = useRef(mapName);
  const idsRef = useRef({ worldId, mapId });

  const initialLayer = initialActiveLayerId(initialDocument);
  const history = useMemo(
    () => createEditorHistory(initialDocument),
    [initialDocument],
  );
  const historyRef = useRef<MapEditorHistory>(history);
  const autosaveRef = useRef<ReturnType<typeof createMapAutosave> | null>(null);

  const [status, setStatus] = useState<MapEditorStatus>('idle');
  const [documentState, setDocumentState] = useState<MapDocument | null>(
    initialDocument,
  );
  const [activeLayerId, setActiveLayerIdState] = useState<string | null>(
    initialLayer,
  );
  const [tool, setToolState] = useState<MapEditorTool>('select');
  const [selection, setSelectionState] = useState<MapFeatureSelection | null>(
    null,
  );
  const [save, setSave] = useState<MapAutosaveSnapshot>({
    state: 'idle',
    revision: initialRevision,
    dirty: false,
    lastSavedAt: null,
    attempts: 0,
  });
  const [historyFlags, setHistoryFlags] = useState({
    canUndo: false,
    canRedo: false,
  });
  const [zoom, setZoom] = useState<number | null>(null);
  const [boundsState, setBoundsState] = useState<MapBounds | null>(bounds);
  const [announcement, setAnnouncement] = useState('');
  const [alert, setAlert] = useState('');
  const [draftVertices, setDraftVertices] = useState(0);
  const [exportStatus, setExportStatus] =
    useState<MapEditorExportStatus>('idle');
  const [exportError, setExportError] = useState<string | null>(null);
  const [importStatus, setImportStatus] =
    useState<MapEditorImportStatus>('idle');
  const [importError, setImportError] = useState<string | null>(null);
  const [thumbnailStatus, setThumbnailStatus] =
    useState<MapEditorThumbnailStatus>('idle');
  const [conflictRevision, setConflictRevision] = useState<number | null>(null);
  const [engineTick, setEngineTick] = useState(0);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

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
    onThumbnailSavedRef.current = onThumbnailSaved;
  }, [onThumbnailSaved]);

  useEffect(() => {
    mapNameRef.current = mapName;
  }, [mapName]);

  useEffect(() => {
    idsRef.current = { worldId, mapId };
  }, [mapId, worldId]);

  useEffect(() => {
    styleRef.current = style;
  }, [style]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    boundsRef.current = boundsState;
  }, [boundsState]);

  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);

  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  useEffect(() => {
    activeLayerIdRef.current = activeLayerId;

    const document = documentRef.current;
    activeLayerRef.current =
      document?.layers.find((layer) => layer.id === activeLayerId) ?? null;
  }, [activeLayerId, documentState]);

  // El historial se reinicia si la página entrega otro documento inicial (por
  // ejemplo, al recargar tras un conflicto desde fuera del hook).
  useEffect(() => {
    if (initialDocument === documentRef.current) {
      return;
    }

    documentRef.current = initialDocument;
    historyRef.current = history;
    setDocumentState(initialDocument);
    setHistoryFlags({ canUndo: false, canRedo: false });

    const nextLayerId = initialActiveLayerId(initialDocument);
    activeLayerIdRef.current = nextLayerId;
    setActiveLayerIdState(nextLayerId);
  }, [history, initialDocument]);

  const announce = useCallback((message: string): void => {
    setAnnouncement(message);
  }, []);

  const notify = useCallback(
    (tone: 'success' | 'error' | 'info', message: string): void => {
      onNotifyRef.current?.(tone, message);
    },
    [],
  );

  /** Actualiza los indicadores de deshacer/rehacer. */
  const syncHistoryFlags = useCallback((): void => {
    const current = historyRef.current;

    if (current === null) {
      return;
    }

    setHistoryFlags({
      canUndo: current.canUndo(),
      canRedo: current.canRedo(),
    });
  }, []);

  /**
   * Aplica un documento nuevo: estado, historial y autoguardado.
   *
   * No crea pasos cuando `history` es `false` (por ejemplo, en una ráfaga de
   * estilo que se confirma al final).
   */
  const applyDocument = useCallback(
    (next: MapDocument, options: { history?: boolean } = {}): void => {
      if (next === documentRef.current) {
        return;
      }

      documentRef.current = next;
      setDocumentState(next);

      if (options.history !== false) {
        historyRef.current?.push(next);
        syncHistoryFlags();
      }

      autosaveRef.current?.schedule(next);
    },
    [syncHistoryFlags],
  );

  /** Programa un guardado sin cambiar el documento (bounds). */
  const scheduleSave = useCallback((): void => {
    const document = documentRef.current;

    if (document !== null) {
      autosaveRef.current?.schedule(document);
    }
  }, []);

  /** Publica la selección en el estado y en Terra Draw. */
  const applySelection = useCallback(
    (next: MapFeatureSelection | null): void => {
      const draw = drawRef.current;
      const previous = selectionRef.current;

      managingSelectionRef.current = true;

      try {
        if (draw !== null && previous !== null) {
          const mustLeaveDraw =
            next === null ||
            next.featureId !== previous.featureId ||
            next.locked ||
            !next.visible;

          if (mustLeaveDraw && draw.hasFeature(previous.featureId)) {
            try {
              draw.deselectFeature(previous.featureId);
            } catch {
              // La selección ya no existía.
            }

            try {
              draw.removeFeatures([previous.featureId]);
            } catch {
              // La feature ya se había retirado.
            }
          }
        }

        selectionRef.current = next;
        setSelectionState(next);

        if (draw !== null && next !== null && next.visible && !next.locked) {
          const feature = documentRef.current?.features.find(
            (entry) => entry.id === next.featureId,
          );

          if (feature !== undefined) {
            // Editar una feature siempre implica la herramienta Seleccionar: no
            // se deja un estado imposible si la acción llegó desde el panel.
            if (toolRef.current !== 'select') {
              toolRef.current = 'select';
              setToolState('select');

              const map = mapRef.current;

              if (map !== null) {
                map.getCanvas().style.cursor = '';
              }
            }

            if (!draw.hasFeature(feature.id)) {
              try {
                draw.addFeatures([toStoreFeature(feature)]);
              } catch {
                // Una geometría no válida para el modo no se edita.
              }
            }

            if (draw.getMode() !== 'select') {
              try {
                draw.setMode('select');
              } catch {
                // Sin modo select no hay asas; la selección sigue visible.
              }
            }

            if (draw.hasFeature(feature.id)) {
              try {
                draw.selectFeature(feature.id);
              } catch {
                // La feature pudo salir del store entre las dos llamadas.
              }
            }
          }
        }
      } finally {
        managingSelectionRef.current = false;
      }

      refreshRenderRef.current();
    },
    [],
  );

  /** Fuente y pintura del documento y de la selección. */
  const refreshRender = useCallback((): void => {
    const map = mapRef.current;
    const document = documentRef.current;

    if (map === null || document === null) {
      return;
    }

    const currentSelection = selectionRef.current;
    const editableSelectionId =
      currentSelection !== null &&
      !currentSelection.locked &&
      currentSelection.visible
        ? currentSelection.featureId
        : undefined;
    const palette = paletteRef.current;

    try {
      const documentSource = map.getSource(MAP_EDITOR_SOURCE_ID) as
        GeoJSONSource | undefined;
      const selectionSource = map.getSource(MAP_EDITOR_SELECTION_SOURCE_ID) as
        GeoJSONSource | undefined;

      documentSource?.setData(
        mapEditorFeatureCollection(document, {
          excludeFeatureId: editableSelectionId,
        }) as unknown as Parameters<GeoJSONSource['setData']>[0],
      );
      const selectionCollection =
        mapEditorSelectionCollection(currentSelection);

      selectionSource?.setData(
        selectionCollection as unknown as Parameters<
          GeoJSONSource['setData']
        >[0],
      );

      const visible =
        selectionCollection.features.length > 0 ? 'visible' : 'none';

      for (const layerId of [
        MAP_EDITOR_SELECTION_HALO_LAYER_ID,
        MAP_EDITOR_SELECTION_LINE_LAYER_ID,
        MAP_EDITOR_SELECTION_POINT_LAYER_ID,
      ]) {
        map.setLayoutProperty(layerId, 'visibility', visible);
      }

      for (const update of mapEditorPaintUpdates(
        document,
        styleRef.current,
        palette,
      )) {
        map.setPaintProperty(
          update.layerId,
          update.property,
          update.value as never,
        );
      }

      for (const update of mapEditorSelectionPaintUpdates(palette)) {
        map.setPaintProperty(
          update.layerId,
          update.property,
          update.value as never,
        );
      }
    } catch {
      // El estilo aún se está cargando; se reintenta al terminar `load`.
    }
  }, []);

  useEffect(() => {
    refreshRenderRef.current = refreshRender;
  }, [refreshRender]);

  /** Estilos de Terra Draw para la capa activa y el tema actual. */
  const configureDrawStyles = useCallback((): void => {
    const draw = drawRef.current;

    if (draw === null) {
      return;
    }

    const layer = activeLayerRef.current ?? {
      kind: 'region' as const,
      style: createDefaultMapLayerStyle(),
    };
    const resolved = resolveMapLayerStyle(styleRef.current, layer);
    const palette = paletteRef.current;
    const update = draw.updateModeOptions as (
      mode: string,
      options: { styles: Record<string, unknown> },
    ) => void;

    for (const mode of [...MAP_EDITOR_DRAW_MODES, 'select'] as const) {
      update.call(draw, mode, {
        styles: mapEditorDrawStyles(
          mode,
          mapEditorDrawStyleInput(palette, resolved),
        ),
      });
    }
  }, []);

  // Un cambio de estilo del mapa (por ejemplo, al recargar) repinta sin recrear.
  useEffect(() => {
    refreshRender();
    configureDrawStyles();
  }, [configureDrawStyles, refreshRender, style]);

  /** Aplica el modo de Terra Draw de una herramienta. */
  const applyToolMode = useCallback(
    (next: MapEditorTool): void => {
      const draw = drawRef.current;
      const map = mapRef.current;

      if (draw === null) {
        return;
      }

      configureDrawStyles();

      try {
        draw.setMode(next);
      } catch {
        try {
          draw.setMode('select');
        } catch {
          // Sin modos disponibles la herramienta no cambia.
        }
      }

      if (map !== null) {
        map.getCanvas().style.cursor = next === 'select' ? '' : 'crosshair';
      }
    },
    [configureDrawStyles],
  );

  /**
   * Confirma o cancela el borrador de dibujo antes de cambiar de herramienta,
   * capa o aplicar una acción destructiva (§4.1).
   */
  const commitOrCancelDraft = useCallback(
    (options: { announce?: boolean } = {}): void => {
      const draw = drawRef.current;

      if (draw === null || draw.getModeState() !== 'drawing') {
        return;
      }

      const layer = activeLayerRef.current;
      const document = documentRef.current;
      const snapshot = draw.getSnapshot();
      const draft = snapshot.find(
        (feature) => feature.properties.currentlyDrawing === true,
      );
      const drawingMode = draw.getMode() as MapEditorTool;

      // `setMode` limpia el borrador en Terra Draw; el commit lo hace el
      // documento para no depender de APIs internas del modo.
      try {
        draw.setMode(drawingMode);
      } catch {
        // Sin modo válido se sigue con el cambio de herramienta.
      }

      setDraftVertices(0);

      if (draft === undefined || layer === null || document === null) {
        if (options.announce === true) {
          announce(messagesRef.current.maps.editor.announcedDraftCancelled);
        }

        return;
      }

      const normalized = normalizeEditorDrawGeometry(
        drawingMode,
        draft.geometry,
      );

      if (
        !normalized.ok ||
        !isGeometryAllowedInLayer(normalized.geometry.type, layer.kind) ||
        layer.locked ||
        !layer.visible
      ) {
        if (options.announce === true) {
          announce(messagesRef.current.maps.editor.announcedDraftCancelled);
        }

        return;
      }

      const result = addFeature(document, {
        id: createEditorId(),
        layerId: layer.id,
        geometry: normalized.geometry,
      });

      if (!result.ok) {
        if (options.announce === true) {
          announce(messagesRef.current.maps.editor.errors.feature);
        }

        return;
      }

      applyDocument(result.value.document);

      if (options.announce === true) {
        announce(messagesRef.current.maps.editor.announcedDraftCommitted);
      }
    },
    [announce, applyDocument],
  );

  /**
   * Cancela el borrador de dibujo sin añadirlo al documento.
   *
   * Es la semántica de `Esc` y de `Ctrl+Z`/`Ctrl+Shift+Z` con un borrador
   * activo (§3.3, §4.1): el borrador nunca se confirma solo por descartarlo.
   */
  const cancelDraft = useCallback(
    (options: { announce?: boolean } = {}): boolean => {
      const draw = drawRef.current;

      if (draw === null || draw.getModeState() !== 'drawing') {
        return false;
      }

      const drawingMode = draw.getMode() as MapEditorTool;

      try {
        draw.setMode(drawingMode);
      } catch {
        // Sin modo válido se sale del borrador igualmente.
      }

      setDraftVertices(0);

      if (options.announce === true) {
        announce(messagesRef.current.maps.editor.announcedDraftCancelled);
      }

      return true;
    },
    [announce],
  );

  /**
   * Termina el borrador activo si la forma es válida (atajo `Intro`).
   *
   * No usa eventos sintéticos sobre el canvas: valida el borrador con las
   * mismas reglas que el resto del editor y lo añade al documento como un paso
   * de historial. Si la forma no es válida se conserva el borrador para que el
   * usuario pueda corregirlo o cancelarlo con `Esc`.
   */
  const finishDraft = useCallback((): boolean => {
    const draw = drawRef.current;

    if (draw === null || draw.getModeState() !== 'drawing') {
      return false;
    }

    const layer = activeLayerRef.current;
    const document = documentRef.current;
    const snapshot = draw.getSnapshot();
    const draft = snapshot.find(
      (feature) => feature.properties.currentlyDrawing === true,
    );

    if (draft === undefined || document === null || layer === null) {
      return false;
    }

    const drawingMode = draw.getMode() as MapEditorTool;
    const normalized = normalizeEditorDrawGeometry(drawingMode, draft.geometry);

    if (
      !normalized.ok ||
      !isGeometryAllowedInLayer(normalized.geometry.type, layer.kind) ||
      layer.locked ||
      !layer.visible
    ) {
      announce(messagesRef.current.maps.editor.announcedDraftInvalid);

      return false;
    }

    try {
      // `setMode` limpia el borrador de Terra Draw sin emitir `finish`; el
      // documento se actualiza aquí para no confiar en APIs internas del modo.
      draw.setMode(drawingMode);
    } catch {
      return false;
    }

    setDraftVertices(0);

    const result = addFeature(document, {
      id: createEditorId(),
      layerId: layer.id,
      geometry: normalized.geometry,
    });

    if (!result.ok) {
      announce(messagesRef.current.maps.editor.errors.feature);

      return false;
    }

    applyDocument(result.value.document);

    return true;
  }, [announce, applyDocument]);

  /** Vuelca al documento la geometría editada de la feature seleccionada. */
  const flushSelectedGeometry = useCallback((): void => {
    const draw = drawRef.current;
    const selectionNow = selectionRef.current;

    if (
      draw === null ||
      selectionNow === null ||
      selectionNow.locked ||
      !draw.hasFeature(selectionNow.featureId)
    ) {
      return;
    }

    const snapshot = draw.getSnapshotFeature(selectionNow.featureId);

    if (snapshot === undefined) {
      return;
    }

    const normalized = normalizeDraftGeometry(snapshot.geometry);

    if (!normalized.ok) {
      return;
    }

    if (
      geometryFingerprint(normalized.geometry) ===
      geometryFingerprint(selectionNow.geometry)
    ) {
      return;
    }

    const document = documentRef.current;

    if (document === null) {
      return;
    }

    const result = updateFeatureGeometry(
      document,
      selectionNow.featureId,
      normalized.geometry,
    );

    if (!result.ok) {
      announce(messagesRef.current.maps.editor.errors.feature);

      return;
    }

    applyDocument(result.value.document);

    const nextSelection = selectionForFeature(
      result.value.document,
      selectionNow.featureId,
    );

    if (nextSelection !== null) {
      selectionRef.current = nextSelection;
      setSelectionState(nextSelection);
      refreshRender();
    }
  }, [announce, applyDocument, refreshRender]);

  /** Sincroniza la selección cuando el documento cambia por otra vía. */
  const syncSelectionWithDocument = useCallback(
    (document: MapDocument): void => {
      const current = selectionRef.current;

      if (current === null) {
        return;
      }

      const next = selectionForFeature(document, current.featureId);

      if (next === null) {
        applySelection(null);

        return;
      }

      if (next.locked !== current.locked || next.visible !== current.visible) {
        applySelection(next);

        return;
      }

      if (
        geometryFingerprint(next.geometry) !==
        geometryFingerprint(current.geometry)
      ) {
        selectionRef.current = next;
        setSelectionState(next);

        const draw = drawRef.current;

        if (draw !== null && !next.locked && draw.hasFeature(next.featureId)) {
          try {
            draw.updateFeatureGeometry(
              next.featureId,
              next.geometry as unknown as GeoJSONStoreFeatures['geometry'],
            );
          } catch {
            // Terra Draw rechazó una geometría intermedia; se queda la previa.
          }
        }

        refreshRender();
      }
    },
    [applySelection, refreshRender],
  );

  useEffect(() => {
    if (documentState === null) {
      return;
    }

    documentRef.current = documentState;
    syncSelectionWithDocument(documentState);
    refreshRender();
  }, [documentState, refreshRender, syncSelectionWithDocument]);

  // ---------------------------------------------------------------------
  // Autoguardado
  // ---------------------------------------------------------------------

  const handleAutosaveState = useCallback(
    (snapshot: MapAutosaveSnapshot): void => {
      setSave(snapshot);
      setConflictRevision(
        snapshot.state === 'conflict' ? snapshot.revision : null,
      );

      const previous = lastSaveStateRef.current;

      lastSaveStateRef.current = snapshot.state;

      const editorMessages = messagesRef.current.maps.editor;

      if (snapshot.state === 'saved' && previous !== 'saved') {
        const manual = manualSaveRef.current;
        const now = Date.now();

        manualSaveRef.current = false;

        if (
          manual ||
          now - lastSavedAnnouncementRef.current >= MAP_EDITOR_SAVE_ANNOUNCE_MS
        ) {
          lastSavedAnnouncementRef.current = now;
          announce(editorMessages.save.announceSaved);
        }
      }

      // La alerta `assertive` solo vive mientras el estado sea `error`; al
      // salir de él se limpia para que un error idéntico repetido se anuncie
      // de nuevo (L4 de QA).
      const alertUpdate = resolveSaveAlert(
        snapshot.state,
        previous,
        editorMessages.save.announceError,
      );

      if (alertUpdate !== null) {
        setAlert(alertUpdate);
      }

      if (snapshot.state === 'conflict' && previous !== 'conflict') {
        announce(editorMessages.conflict.title);
      }
    },
    [announce],
  );

  const saveDocument = useCallback(
    async (
      document: MapDocument,
      baseRevision: number,
    ): Promise<MapAutosaveSaveResult> => {
      try {
        const result = await window.worldCraft.maps.save({
          worldId: idsRef.current.worldId,
          id: idsRef.current.mapId,
          document,
          style: styleRef.current,
          bounds: boundsRef.current,
          baseRevision,
        });

        if (!result.ok) {
          return { status: 'error' };
        }

        if (result.data.status === 'saved') {
          return {
            status: 'saved',
            revision: result.data.map.revision,
          };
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
    const controller = createMapAutosave({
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

  // ---------------------------------------------------------------------
  // Ráfagas de estilo: un único paso por control y ventana
  // ---------------------------------------------------------------------

  const flushStyleBurst = useCallback((): void => {
    const burst = styleBurstRef.current;

    if (burst.timer !== null) {
      clearTimeout(burst.timer);
      burst.timer = null;
    }

    if (burst.key === '') {
      return;
    }

    burst.key = '';

    const document = documentRef.current;

    if (document !== null) {
      historyRef.current?.push(document);
      syncHistoryFlags();
    }
  }, [syncHistoryFlags]);

  useEffect(() => {
    const burst = styleBurstRef.current;

    return () => {
      if (burst.timer !== null) {
        clearTimeout(burst.timer);
        burst.timer = null;
      }
    };
  }, []);

  // ---------------------------------------------------------------------
  // Cámara
  // ---------------------------------------------------------------------

  const announceFit = useCallback((): void => {
    announce(messagesRef.current.maps.editor.announcedFit);
  }, [announce]);

  const fitToDocument = useCallback(
    (document: MapDocument, targetBounds: MapBounds | null): void => {
      const map = mapRef.current;

      if (map === null) {
        return;
      }

      const visibility = Object.fromEntries(
        document.layers.map((layer) => [layer.id, layer.visible]),
      );
      const visibleBounds =
        targetBounds ?? computeVisibleFeatureBounds(document, visibility);

      if (visibleBounds === null) {
        return;
      }

      map.fitBounds(
        [
          [visibleBounds.west, visibleBounds.south],
          [visibleBounds.east, visibleBounds.north],
        ],
        {
          padding: MAP_FIT_PADDING,
          duration: prefersReducedMotion() ? 0 : 160,
        },
      );
    },
    [],
  );

  const fit = useCallback((): void => {
    const map = mapRef.current;
    const document = documentRef.current;

    if (map === null || document === null) {
      return;
    }

    fitToDocument(document, null);
    announceFit();
  }, [announceFit, fitToDocument]);

  const zoomIn = useCallback((): void => {
    const map = mapRef.current;

    if (map === null || statusRef.current !== 'ready') {
      return;
    }

    map.zoomIn({ duration: prefersReducedMotion() ? 0 : 160 });
  }, []);

  const zoomOut = useCallback((): void => {
    const map = mapRef.current;

    if (map === null || statusRef.current !== 'ready') {
      return;
    }

    map.zoomOut({ duration: prefersReducedMotion() ? 0 : 160 });
  }, []);

  // ---------------------------------------------------------------------
  // Herramientas, capas y selección
  // ---------------------------------------------------------------------

  const canUseTool = useCallback((next: MapEditorTool): boolean => {
    const document = documentRef.current;
    const layer = activeLayerRef.current;

    if (document === null) {
      return false;
    }

    if (next === 'select') {
      return document.layers.some((entry) => entry.visible);
    }

    return layer !== null && layer.visible && !layer.locked;
  }, []);

  const setTool = useCallback(
    (next: MapEditorTool): void => {
      if (next === toolRef.current || !canUseTool(next)) {
        return;
      }

      commitOrCancelDraft({ announce: true });

      if (next !== 'select') {
        applySelection(null);
      }

      toolRef.current = next;
      setToolState(next);
      applyToolMode(next);
    },
    [applySelection, applyToolMode, canUseTool, commitOrCancelDraft],
  );

  const setActiveLayer = useCallback(
    (layerId: string): void => {
      const document = documentRef.current;

      if (document === null) {
        return;
      }

      const layer = document.layers.find((entry) => entry.id === layerId);

      if (layer === undefined || activeLayerIdRef.current === layerId) {
        return;
      }

      commitOrCancelDraft({ announce: true });

      if (
        selectionRef.current !== null &&
        selectionRef.current.layerId !== layerId
      ) {
        applySelection(null);
      }

      activeLayerIdRef.current = layerId;
      activeLayerRef.current = layer;
      setActiveLayerIdState(layerId);

      if (
        toolRef.current !== 'select' &&
        !toolAllowedOnLayer(toolRef.current, layer)
      ) {
        const kindChanged = !toolFitsLayer(toolRef.current, layer);

        toolRef.current = 'select';
        setToolState('select');
        applyToolMode('select');

        if (kindChanged) {
          announce(
            messagesRef.current.maps.editor.announcedToolForced(
              layer.name,
              messagesRef.current.maps.editor.properties.kind[layer.kind],
            ),
          );
        }
      } else {
        configureDrawStyles();
      }
    },
    [
      announce,
      applySelection,
      applyToolMode,
      commitOrCancelDraft,
      configureDrawStyles,
    ],
  );

  /**
   * Ajusta la herramienta activa tras cambiar visibilidad o bloqueo.
   *
   * Si la capa activa deja de admitir la herramienta (se oculta o se bloquea),
   * se vuelve a «Seleccionar» sin dejar un estado imposible (§3.2).
   */
  const enforceToolForDocument = useCallback(
    (nextDocument: MapDocument): void => {
      const nextLayer =
        nextDocument.layers.find(
          (entry) => entry.id === activeLayerIdRef.current,
        ) ?? null;

      activeLayerRef.current = nextLayer;

      if (
        nextLayer !== null &&
        toolRef.current !== 'select' &&
        !toolAllowedOnLayer(toolRef.current, nextLayer)
      ) {
        toolRef.current = 'select';
        setToolState('select');
        applyToolMode('select');

        return;
      }

      configureDrawStyles();
    },
    [applyToolMode, configureDrawStyles],
  );

  const selectFeatureAt = useCallback(
    (point: { readonly x: number; readonly y: number }): void => {
      const map = mapRef.current;
      const document = documentRef.current;

      if (map === null || document === null) {
        return;
      }

      const hit = topmostFeatureAt(document, point, (position) => {
        const projected = map.project([position[0], position[1]]);

        return { x: projected.x, y: projected.y };
      });

      if (hit === null) {
        if (selectionRef.current !== null) {
          applySelection(null);
          announce(
            messagesRef.current.maps.editor.properties.announcedDeselected,
          );
        }

        return;
      }

      if (activeLayerIdRef.current !== hit.layerId) {
        const layer = document.layers.find((entry) => entry.id === hit.layerId);

        if (layer !== undefined) {
          activeLayerIdRef.current = layer.id;
          activeLayerRef.current = layer;
          setActiveLayerIdState(layer.id);

          if (!toolFitsLayer(toolRef.current, layer)) {
            toolRef.current = 'select';
            setToolState('select');
            applyToolMode('select');
          }
        }
      }

      applySelection(hit);
      announce(
        messagesRef.current.maps.editor.properties.announcedSelected(
          messagesRef.current.maps.editor.properties.type[
            geometryKindKey(hit.geometryKind)
          ],
          hit.layerName,
          formatsRef.current.plural(
            countVertices(hit.geometry),
            messagesRef.current.maps.editor.toolState.vertices,
          ),
        ),
      );
    },
    [announce, applySelection, applyToolMode],
  );

  const deselect = useCallback((): void => {
    if (selectionRef.current === null) {
      return;
    }

    applySelection(null);
    announce(messagesRef.current.maps.editor.properties.announcedDeselected);
  }, [announce, applySelection]);

  const deleteSelected = useCallback((): void => {
    const current = selectionRef.current;
    const document = documentRef.current;

    if (current === null || document === null) {
      return;
    }

    flushStyleBurst();

    if (current.locked) {
      announce(
        messagesRef.current.maps.editor.properties.announcedLockedAction(
          current.layerName,
        ),
      );

      return;
    }

    const result = removeFeature(document, current.featureId);

    if (!result.ok) {
      announce(messagesRef.current.maps.editor.errors.feature);

      return;
    }

    applySelection(null);
    applyDocument(result.value.document);
    announce(messagesRef.current.maps.editor.properties.announcedRemoved);
  }, [announce, applyDocument, applySelection, flushStyleBurst]);

  const duplicateSelected = useCallback((): void => {
    const current = selectionRef.current;
    const document = documentRef.current;

    if (current === null || document === null) {
      return;
    }

    flushStyleBurst();

    if (current.locked) {
      announce(
        messagesRef.current.maps.editor.properties.announcedLockedAction(
          current.layerName,
        ),
      );

      return;
    }

    const result = duplicateFeature(
      document,
      current.featureId,
      createEditorId(),
    );

    if (!result.ok) {
      announce(messagesRef.current.maps.editor.errors.feature);

      return;
    }

    applyDocument(result.value.document);

    const nextSelection = selectionForFeature(
      result.value.document,
      result.value.feature.id,
    );

    if (nextSelection !== null) {
      applySelection(nextSelection);
    }

    announce(messagesRef.current.maps.editor.properties.announcedDuplicated);
  }, [announce, applyDocument, applySelection, flushStyleBurst]);

  // ---------------------------------------------------------------------
  // Historial
  // ---------------------------------------------------------------------

  const undo = useCallback((): void => {
    // Con un borrador activo, `Ctrl+Z` solo lo cancela: no toca el historial.
    if (cancelDraft({ announce: true })) {
      return;
    }

    flushStyleBurst();

    const next = historyRef.current?.undo() ?? null;

    if (next === null) {
      return;
    }

    documentRef.current = next;
    setDocumentState(next);
    syncSelectionWithDocument(next);
    autosaveRef.current?.schedule(next);
    syncHistoryFlags();
    announce(messagesRef.current.maps.editor.announcedUndo);
  }, [
    announce,
    cancelDraft,
    flushStyleBurst,
    syncHistoryFlags,
    syncSelectionWithDocument,
  ]);

  const redo = useCallback((): void => {
    cancelDraft({ announce: true });
    flushStyleBurst();

    const next = historyRef.current?.redo() ?? null;

    if (next === null) {
      return;
    }

    documentRef.current = next;
    setDocumentState(next);
    syncSelectionWithDocument(next);
    autosaveRef.current?.schedule(next);
    syncHistoryFlags();
    announce(messagesRef.current.maps.editor.announcedRedo);
  }, [
    announce,
    cancelDraft,
    flushStyleBurst,
    syncHistoryFlags,
    syncSelectionWithDocument,
  ]);

  const saveNow = useCallback(async (): Promise<void> => {
    const autosave = autosaveRef.current;

    if (autosave === null) {
      return;
    }

    if (drawRef.current?.getModeState() === 'drawing') {
      announce(messagesRef.current.maps.editor.save.announceDraftSaveBlocked);

      return;
    }

    if (autosave.getState().state === 'conflict') {
      return;
    }

    flushStyleBurst();
    manualSaveRef.current = true;
    await autosave.flush();

    if (manualSaveRef.current && autosave.getState().state !== 'saved') {
      manualSaveRef.current = false;
    }
  }, [announce, flushStyleBurst]);

  const retrySave = useCallback(async (): Promise<void> => {
    const autosave = autosaveRef.current;

    if (autosave === null) {
      return;
    }

    flushStyleBurst();
    manualSaveRef.current = true;
    await autosave.retry();

    if (manualSaveRef.current && autosave.getState().state !== 'saved') {
      manualSaveRef.current = false;
    }
  }, [flushStyleBurst]);

  // ---------------------------------------------------------------------
  // Operaciones de capa
  // ---------------------------------------------------------------------

  const createLayer = useCallback(
    (name: string, kind: MapLayerKind): MapOperationResult<MapLayer> => {
      const document = documentRef.current;

      if (document === null) {
        return { ok: false, error: { code: 'not-found' } };
      }

      commitOrCancelDraft();
      flushStyleBurst();

      const result = createLayerOperation(document, {
        id: createEditorId(),
        name,
        kind,
      });

      if (!result.ok) {
        announce(messagesRef.current.maps.editor.errors.layer);

        return result;
      }

      applyDocument(result.value.document);

      const created = result.value.layer;
      activeLayerIdRef.current = created.id;
      activeLayerRef.current = created;
      setActiveLayerIdState(created.id);

      if (!toolFitsLayer(toolRef.current, created)) {
        toolRef.current = 'select';
        setToolState('select');
        applyToolMode('select');
      } else {
        configureDrawStyles();
      }

      announce(
        messagesRef.current.maps.editor.layers.announcedCreated(created.name),
      );

      return { ok: true, value: created };
    },
    [
      announce,
      applyDocument,
      applyToolMode,
      commitOrCancelDraft,
      configureDrawStyles,
      flushStyleBurst,
    ],
  );

  const renameLayer = useCallback(
    (layerId: string, name: string): MapOperationResult<MapLayer> => {
      const document = documentRef.current;

      if (document === null) {
        return { ok: false, error: { code: 'not-found' } };
      }

      commitOrCancelDraft();
      flushStyleBurst();

      const result = renameLayerOperation(document, layerId, name);

      if (!result.ok) {
        announce(messagesRef.current.maps.editor.errors.layer);

        return result;
      }

      applyDocument(result.value.document);

      if (selectionRef.current?.layerId === layerId) {
        const next = selectionForFeature(
          result.value.document,
          selectionRef.current.featureId,
        );

        if (next !== null) {
          selectionRef.current = next;
          setSelectionState(next);
        }
      }

      notify('success', messagesRef.current.maps.editor.layers.renamed);

      return { ok: true, value: result.value.layer };
    },
    [announce, applyDocument, commitOrCancelDraft, flushStyleBurst, notify],
  );

  const deleteLayer = useCallback(
    (layerId: string): MapOperationResult<void> => {
      const document = documentRef.current;

      if (document === null) {
        return { ok: false, error: { code: 'not-found' } };
      }

      commitOrCancelDraft();
      flushStyleBurst();

      const layer = document.layers.find((entry) => entry.id === layerId);

      if (layer === undefined) {
        return { ok: false, error: { code: 'not-found' } };
      }

      const result = deleteLayerOperation(document, layerId);

      if (!result.ok) {
        announce(messagesRef.current.maps.editor.errors.layer);

        return result;
      }

      if (selectionRef.current?.layerId === layerId) {
        applySelection(null);
      }

      applyDocument(result.value.document);

      if (activeLayerIdRef.current === layerId) {
        const nextId = nextActiveLayerId(result.value.document, layerId);
        const nextLayer = result.value.document.layers.find(
          (entry) => entry.id === nextId,
        );

        activeLayerIdRef.current = nextId;
        activeLayerRef.current = nextLayer ?? null;
        setActiveLayerIdState(nextId);

        if (nextLayer === undefined) {
          toolRef.current = 'select';
          setToolState('select');
          applyToolMode('select');
        } else if (!toolAllowedOnLayer(toolRef.current, nextLayer)) {
          toolRef.current = 'select';
          setToolState('select');
          applyToolMode('select');
        } else {
          configureDrawStyles();
        }
      }

      announce(
        messagesRef.current.maps.editor.layers.announcedDeleted(layer.name),
      );

      return { ok: true, value: undefined };
    },
    [
      announce,
      applyDocument,
      applySelection,
      applyToolMode,
      commitOrCancelDraft,
      configureDrawStyles,
      flushStyleBurst,
    ],
  );

  const moveLayer = useCallback(
    (layerId: string, direction: 'up' | 'down'): void => {
      const document = documentRef.current;

      if (document === null) {
        return;
      }

      commitOrCancelDraft();
      flushStyleBurst();

      const layer = document.layers.find((entry) => entry.id === layerId);

      if (layer === undefined) {
        return;
      }

      const result = reorderLayer(document, layerId, direction);

      if (!result.ok) {
        announce(messagesRef.current.maps.editor.errors.layer);

        return;
      }

      if (result.value.document === document) {
        return;
      }

      applyDocument(result.value.document);

      const index = result.value.document.layers.findIndex(
        (entry) => entry.id === layerId,
      );
      const position = formatsRef.current.formatNumber(
        result.value.document.layers.length - index,
      );

      announce(
        messagesRef.current.maps.editor.layers.announcedMoved(
          layer.name,
          position,
        ),
      );
    },
    [announce, applyDocument, commitOrCancelDraft, flushStyleBurst],
  );

  const setLayerVisibility = useCallback(
    (layerId: string, visible: boolean): void => {
      const document = documentRef.current;

      if (document === null) {
        return;
      }

      commitOrCancelDraft();
      flushStyleBurst();

      const layer = document.layers.find((entry) => entry.id === layerId);

      if (layer === undefined) {
        return;
      }

      const result = setLayerVisible(document, layerId, visible);

      if (!result.ok) {
        announce(messagesRef.current.maps.editor.errors.layer);

        return;
      }

      if (result.value.document === document) {
        return;
      }

      if (!visible && selectionRef.current?.layerId === layerId) {
        applySelection(null);
      }

      applyDocument(result.value.document);
      enforceToolForDocument(result.value.document);

      announce(
        visible
          ? messagesRef.current.maps.editor.layers.announcedShown(layer.name)
          : messagesRef.current.maps.editor.layers.announcedHidden(layer.name),
      );
    },
    [
      announce,
      applyDocument,
      applySelection,
      commitOrCancelDraft,
      enforceToolForDocument,
      flushStyleBurst,
    ],
  );

  const setLayerLock = useCallback(
    (layerId: string, locked: boolean): void => {
      const document = documentRef.current;

      if (document === null) {
        return;
      }

      commitOrCancelDraft();
      flushStyleBurst();

      const layer = document.layers.find((entry) => entry.id === layerId);

      if (layer === undefined) {
        return;
      }

      const result = setLayerLocked(document, layerId, locked);

      if (!result.ok) {
        announce(messagesRef.current.maps.editor.errors.layer);

        return;
      }

      if (result.value.document === document) {
        return;
      }

      applyDocument(result.value.document);
      enforceToolForDocument(result.value.document);

      if (selectionRef.current?.layerId === layerId) {
        const next = selectionForFeature(
          result.value.document,
          selectionRef.current.featureId,
        );
        applySelection(next);
      }

      announce(
        locked
          ? messagesRef.current.maps.editor.layers.announcedLocked(layer.name)
          : messagesRef.current.maps.editor.layers.announcedUnlocked(
              layer.name,
            ),
      );
    },
    [
      announce,
      applyDocument,
      applySelection,
      commitOrCancelDraft,
      enforceToolForDocument,
      flushStyleBurst,
    ],
  );

  const setLayerStyle = useCallback(
    (layerId: string, patch: Partial<MapLayerStyleSettings>): void => {
      const document = documentRef.current;

      if (document === null) {
        return;
      }

      const result = setLayerStyleOperation(
        document,
        layerId,
        patch as MapLayerStylePatch,
      );

      if (!result.ok) {
        announce(messagesRef.current.maps.editor.errors.layer);

        return;
      }

      const next = result.value.document;

      if (next === document) {
        return;
      }

      const key = `${layerId}:${Object.keys(patch).sort().join(',')}`;
      const burst = styleBurstRef.current;

      if (burst.key !== key) {
        flushStyleBurst();
        burst.key = key;
      }

      if (burst.timer !== null) {
        clearTimeout(burst.timer);
      }

      burst.timer = setTimeout(() => {
        flushStyleBurst();
      }, MAP_EDITOR_STYLE_BURST_MS);

      documentRef.current = next;
      setDocumentState(next);

      const nextActiveLayer = next.layers.find(
        (entry) => entry.id === activeLayerIdRef.current,
      );

      if (nextActiveLayer !== undefined) {
        activeLayerRef.current = nextActiveLayer;
      }

      autosaveRef.current?.schedule(next);
      configureDrawStyles();
    },
    [announce, configureDrawStyles, flushStyleBurst],
  );

  // ---------------------------------------------------------------------
  // Exportar, importar y miniatura
  // ---------------------------------------------------------------------

  const failExport = useCallback(
    (message: string): void => {
      setExportStatus('error');
      setExportError(message);
      notify('error', message);
    },
    [notify],
  );

  const exportMap = useCallback(
    async (
      format: MapExportFormat,
      fileName?: string | undefined,
    ): Promise<MapEditorExportOutcome> => {
      commitOrCancelDraft();

      const map = mapRef.current;
      const document = documentRef.current;

      if (map === null || document === null) {
        return 'error';
      }

      const editorMessages = messagesRef.current.maps.editor;
      const visible = mapEditorVisibleLayerIds(document);

      if (visible.length === 0) {
        failExport(editorMessages.export.hiddenNote);

        return 'error';
      }

      setExportStatus('exporting');
      setExportError(null);

      try {
        const palette = paletteRef.current;
        let content: Uint8Array;

        if (format === 'geojson') {
          const result = buildGeoJsonExport(document, visible);

          if (!result.ok) {
            failExport(editorMessages.export.tooLarge);

            return 'error';
          }

          content = result.content;
        } else if (format === 'svg') {
          const container = containerRef.current;
          const center = map.getCenter();
          const viewport: MapViewport = {
            center: [center.lng, center.lat],
            zoom: map.getZoom(),
            width: Math.max(1, container?.clientWidth ?? 1),
            height: Math.max(1, container?.clientHeight ?? 1),
          };
          const result = buildSvgExport(
            document,
            visible,
            styleRef.current,
            palette,
            viewport,
          );

          if (!result.ok) {
            failExport(editorMessages.export.tooLarge);

            return 'error';
          }

          content = new TextEncoder().encode(result.svg);
        } else {
          const container = containerRef.current;
          const center = map.getCenter();
          const plan = buildPngPlan(
            document,
            visible,
            styleRef.current,
            palette,
            {
              center: [center.lng, center.lat],
              zoom: map.getZoom(),
              bearing: 0,
              pitch: 0,
            },
            Math.max(1, container?.clientWidth ?? 960),
            Math.max(1, container?.clientHeight ?? 540),
          );

          content = await captureMapThumbnail(plan);
        }

        const result = await window.worldCraft.maps.export({
          format,
          suggestedName: sanitizeMapExportName(fileName ?? mapNameRef.current),
          content,
        });

        if (!result.ok) {
          failExport(editorMessages.export.writeError);

          return 'error';
        }

        if (result.data.status === 'cancelled') {
          setExportStatus('idle');

          return 'cancelled';
        }

        setExportStatus('idle');
        notify('success', editorMessages.export.success(result.data.fileName));

        return 'saved';
      } catch {
        failExport(editorMessages.export.error);

        return 'error';
      }
    },
    [commitOrCancelDraft, failExport, notify],
  );

  const importGeoJson = useCallback(
    async (layerId?: string): Promise<void> => {
      commitOrCancelDraft();

      const document = documentRef.current;

      if (document === null) {
        return;
      }

      const editorMessages = messagesRef.current.maps.editor;
      const targetId = layerId ?? activeLayerIdRef.current;
      const target = document.layers.find((entry) => entry.id === targetId);

      const failImport = (message: string): void => {
        setImportStatus('error');
        setImportError(message);
        notify('error', message);
      };

      if (target === undefined || target.locked) {
        failImport(editorMessages.import.errors.layerUnavailable);

        return;
      }

      setImportStatus('importing');
      setImportError(null);

      try {
        const result = await window.worldCraft.maps.importGeoJson({
          layerId: target.id,
        });

        if (!result.ok) {
          failImport(editorMessages.import.errors.unknown);

          return;
        }

        if (result.data.status === 'cancelled') {
          setImportStatus('idle');

          return;
        }

        if (result.data.status === 'invalid') {
          failImport(
            importErrorMessage(
              result.data.reason,
              editorMessages.import.errors,
            ),
          );

          return;
        }

        const imported = result.data.features;

        if (imported.length === 0) {
          failImport(editorMessages.import.errors.empty);

          return;
        }

        const geometryKinds = new Set(
          imported.map((feature) => feature.geometry.type),
        );

        if (geometryKinds.size > 1) {
          failImport(editorMessages.import.errors.mixed);

          return;
        }

        if (
          imported.some(
            (feature) =>
              !isGeometryAllowedInLayer(feature.geometry.type, target.kind),
          )
        ) {
          failImport(editorMessages.import.errors.incompatibleLayer);

          return;
        }

        const mergedFeatures: readonly MapFeature[] = [
          ...document.features,
          ...imported.map((feature) => ({
            ...feature,
            layerId: target.id,
          })),
        ];

        if (mergedFeatures.length > MAP_DOCUMENT_LIMITS.maxFeatures) {
          failImport(editorMessages.import.errors.documentLimitFeatures);

          return;
        }

        const mergedDocument: MapDocument = {
          ...document,
          features: mergedFeatures,
        };

        if (
          byteLength(serializeMapDocumentCompact(mergedDocument)) >
          MAP_DOCUMENT_LIMITS.maxBytes
        ) {
          failImport(editorMessages.import.errors.documentLimitSize);

          return;
        }

        const applied = replaceFeatures(document, mergedFeatures);

        if (!applied.ok) {
          failImport(editorMessages.import.errors.unknown);

          return;
        }

        applyDocument(applied.value.document);

        const firstImported = imported[0];

        if (firstImported !== undefined) {
          const nextSelection = selectionForFeature(
            applied.value.document,
            firstImported.id,
          );

          if (nextSelection !== null) {
            applySelection(nextSelection);
          }
        }

        setImportStatus('idle');
        notify(
          'success',
          editorMessages.import.success(
            formatsRef.current.plural(
              imported.length,
              editorMessages.import.items,
            ),
            target.name,
          ),
        );
      } catch {
        failImport(editorMessages.import.errors.unknown);
      }
    },
    [applyDocument, applySelection, commitOrCancelDraft, notify],
  );

  const captureThumbnail = useCallback((): void => {
    const map = mapRef.current;
    const document = documentRef.current;

    if (
      map === null ||
      document === null ||
      statusRef.current !== 'ready' ||
      thumbnailRef.current === 'pending' ||
      mapEditorVisibleLayerIds(document).length === 0
    ) {
      return;
    }

    thumbnailRef.current = 'pending';
    setThumbnailStatus('pending');

    const center = map.getCenter();

    void (async () => {
      try {
        const plan: MapCapturePlan = createMapCapturePlan({
          document,
          style: styleRef.current,
          palette: paletteRef.current,
          camera: {
            center: [center.lng, center.lat],
            zoom: map.getZoom(),
            bearing: 0,
            pitch: 0,
          },
          visibleLayerIds: mapEditorVisibleLayerIds(document),
        });
        const content = await captureMapThumbnail(plan);
        const result = await window.worldCraft.maps.setThumbnail({
          worldId: idsRef.current.worldId,
          id: idsRef.current.mapId,
          content,
        });

        if (!result.ok || result.data.status !== 'saved') {
          throw new Error('El proceso principal no guardó la miniatura.');
        }

        if (!mountedRef.current) {
          return;
        }

        thumbnailRef.current = 'idle';
        setThumbnailStatus('idle');
        notify('success', messagesRef.current.maps.viewer.thumbnail.success);
        onThumbnailSavedRef.current?.(result.data.map);
      } catch {
        if (mountedRef.current) {
          thumbnailRef.current = 'error';
          setThumbnailStatus('error');
          notify('error', messagesRef.current.maps.viewer.thumbnail.error);
        }
      }
    })();
  }, [notify]);

  // ---------------------------------------------------------------------
  // Conflicto
  // ---------------------------------------------------------------------

  const reloadFromServer = useCallback(
    async (announcementText: string): Promise<void> => {
      const editorMessages = messagesRef.current.maps.editor;

      try {
        const result = await window.worldCraft.maps.get({
          worldId: idsRef.current.worldId,
          id: idsRef.current.mapId,
        });

        if (!result.ok || result.data === null) {
          announce(editorMessages.save.announceError);

          return;
        }

        const detail: MapDetail = result.data;

        if (detail.document === null) {
          announce(editorMessages.save.announceError);

          return;
        }

        if (drawRef.current !== null) {
          try {
            drawRef.current.setMode('select');
          } catch {
            // El motor puede no estar listo.
          }
        }

        applySelection(null);

        documentRef.current = detail.document;
        setDocumentState(detail.document);
        historyRef.current?.reset(detail.document);
        setHistoryFlags({ canUndo: false, canRedo: false });
        styleRef.current = detail.style;
        boundsRef.current = detail.bounds;
        setBoundsState(detail.bounds);
        setDraftVertices(0);

        const nextLayerId = initialActiveLayerId(detail.document);
        const nextLayer = detail.document.layers.find(
          (entry) => entry.id === nextLayerId,
        );

        activeLayerIdRef.current = nextLayerId;
        activeLayerRef.current = nextLayer ?? null;
        setActiveLayerIdState(nextLayerId);

        if (
          nextLayer === undefined ||
          !toolAllowedOnLayer(toolRef.current, nextLayer)
        ) {
          toolRef.current = 'select';
          setToolState('select');
          applyToolMode('select');
        } else {
          configureDrawStyles();
        }

        autosaveRef.current?.markSaved(detail.revision);
        lastSaveStateRef.current = 'saved';
        lastSavedAnnouncementRef.current = Date.now();
        refreshRender();
        suppressBoundsRef.current = true;
        userMovedRef.current = false;
        fitToDocument(detail.document, detail.bounds);
        announce(announcementText);

        setTimeout(() => {
          if (mountedRef.current) {
            suppressBoundsRef.current = false;
          }
        }, 800);
      } catch {
        announce(editorMessages.save.announceError);
      }
    },
    [
      announce,
      applySelection,
      applyToolMode,
      configureDrawStyles,
      fitToDocument,
      refreshRender,
    ],
  );

  const reloadAfterConflict = useCallback(async (): Promise<void> => {
    await reloadFromServer(messagesRef.current.maps.editor.conflict.reloaded);
  }, [reloadFromServer]);

  const discardChanges = useCallback(async (): Promise<void> => {
    await reloadFromServer(messagesRef.current.maps.editor.conflict.discarded);
  }, [reloadFromServer]);

  const saveAsCopy = useCallback(
    async (name?: string | undefined): Promise<void> => {
      const document = documentRef.current;
      const editorMessages = messagesRef.current.maps.editor;

      if (document === null) {
        return;
      }

      commitOrCancelDraft();

      const fallbackName = editorMessages.conflict.copyDialog.defaultName(
        mapNameRef.current,
      );
      const copyName =
        typeof name === 'string' && name.trim().length > 0
          ? name.trim()
          : fallbackName;

      try {
        const created = await window.worldCraft.maps.create({
          worldId: idsRef.current.worldId,
          name: copyName,
        });

        if (!created.ok || created.data.status !== 'created') {
          notify('error', editorMessages.errors.saveCopy);

          return;
        }

        const saved = await window.worldCraft.maps.save({
          worldId: idsRef.current.worldId,
          id: created.data.map.id,
          document: documentRef.current ?? document,
          style: styleRef.current,
          bounds: boundsRef.current,
          baseRevision: 1,
        });

        if (!saved.ok || saved.data.status !== 'saved') {
          notify('error', editorMessages.errors.saveCopy);

          return;
        }

        notify('success', editorMessages.conflict.copyDialog.done(copyName));
      } catch {
        notify('error', editorMessages.errors.saveCopy);
      }
    },
    [commitOrCancelDraft, notify],
  );

  const retry = useCallback((): void => {
    thumbnailRef.current = 'idle';
    setThumbnailStatus('idle');
    setStatus('idle');
    setEngineTick((current) => current + 1);
  }, []);

  // ---------------------------------------------------------------------
  // Motor: MapLibre + Terra Draw
  // ---------------------------------------------------------------------

  const handleMapClick = useCallback(
    (event: MapMouseEvent): void => {
      if (toolRef.current !== 'select') {
        return;
      }

      selectFeatureAt(event.point);
    },
    [selectFeatureAt],
  );

  const handleTerraFinish = useCallback(
    (id: string | number, context: { mode: string; action: string }): void => {
      const draw = drawRef.current;

      if (draw === null) {
        return;
      }

      if (context.mode === 'select') {
        flushSelectedGeometry();

        return;
      }

      if (context.action !== 'draw') {
        return;
      }

      const snapshot = draw.getSnapshotFeature(id);
      const layer = activeLayerRef.current;
      const document = documentRef.current;

      if (snapshot === undefined || document === null) {
        return;
      }

      try {
        draw.removeFeatures([id]);
      } catch {
        // La feature ya no estaba en el store.
      }

      if (draw.hasFeature(id)) {
        // Sin poder retirarla del store, añadirla al documento la duplicaría.
        announce(messagesRef.current.maps.editor.errors.feature);

        return;
      }

      const drawingTool = context.mode as MapEditorTool;

      if (
        layer === null ||
        layer.locked ||
        !layer.visible ||
        !toolFitsLayer(drawingTool, layer)
      ) {
        announce(messagesRef.current.maps.editor.announcedDraftInvalid);

        return;
      }

      const normalized = normalizeEditorDrawGeometry(
        drawingTool,
        snapshot.geometry,
      );

      if (!normalized.ok) {
        announce(messagesRef.current.maps.editor.announcedDraftInvalid);

        return;
      }

      const result = addFeature(document, {
        id: createEditorId(),
        layerId: layer.id,
        geometry: normalized.geometry,
      });

      if (!result.ok) {
        announce(messagesRef.current.maps.editor.errors.feature);

        return;
      }

      setDraftVertices(0);
      applyDocument(result.value.document);
    },
    [announce, applyDocument, flushSelectedGeometry],
  );

  const handleTerraChange = useCallback((): void => {
    const draw = drawRef.current;

    if (draw === null || draw.getModeState() !== 'drawing') {
      return;
    }

    const draft = draw
      .getSnapshot()
      .find((feature) => feature.properties.currentlyDrawing === true);

    setDraftVertices(
      draft === undefined ? 0 : roughVertexCount(draft.geometry),
    );
  }, []);

  const handleTerraDeselect = useCallback((): void => {
    if (managingSelectionRef.current || selectionRef.current === null) {
      return;
    }

    // Un clic en vacío o `Esc` dentro de Terra Draw puede llegar antes que el
    // `finish` de un arrastre: se vuelca la geometría antes de soltar.
    flushSelectedGeometry();
    applySelection(null);
    announce(messagesRef.current.maps.editor.properties.announcedDeselected);
  }, [announce, applySelection, flushSelectedGeometry]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent): void => {
      const container = containerRef.current;
      const target = event.target;

      if (
        target instanceof Element &&
        target.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"]',
        ) !== null
      ) {
        return;
      }

      const command = resolveMapEditorShortcut(
        {
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        },
        {
          canvasFocused:
            container !== null && container.contains(document.activeElement),
          target: {
            tagName: target instanceof Element ? target.tagName : undefined,
            isContentEditable:
              target instanceof HTMLElement ? target.isContentEditable : false,
            role:
              target instanceof Element
                ? target.getAttribute('role')
                : undefined,
            inDialog:
              target instanceof Element &&
              target.closest('[role="dialog"]') !== null,
          },
        },
      );

      if (command === null) {
        return;
      }

      event.preventDefault();

      const run = (value: MapEditorCommand): void => {
        switch (value) {
          case 'select':
          case 'point':
          case 'linestring':
          case 'polygon':
          case 'rectangle':
          case 'circle':
            setTool(value);
            break;
          case 'undo':
            undo();
            break;
          case 'redo':
            redo();
            break;
          case 'save':
            void saveNow();
            break;
          case 'delete':
            deleteSelected();
            break;
          case 'escape': {
            const draw = drawRef.current;

            if (draw !== null && draw.getModeState() === 'drawing') {
              cancelDraft({ announce: true });

              return;
            }

            if (selectionRef.current !== null) {
              deselect();
            }

            break;
          }
          case 'finish':
            finishDraft();
            break;
          case 'zoom-in':
            zoomIn();
            break;
          case 'zoom-out':
            zoomOut();
            break;
          case 'fit':
            fit();
            break;
        }
      };

      run(command);
    },
    [
      cancelDraft,
      deleteSelected,
      deselect,
      finishDraft,
      fit,
      redo,
      saveNow,
      setTool,
      undo,
      zoomIn,
      zoomOut,
    ],
  );

  useEffect(() => {
    if (!active) {
      return;
    }

    const container = containerRef.current;

    if (container === null) {
      return;
    }

    const initial = documentRef.current;

    if (initial === null) {
      return;
    }

    let disposed = false;
    let map: MapLibreMap | null = null;
    let draw: TerraDraw | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let themeObserver: MutationObserver | null = null;
    let canvasContainer: HTMLElement | null = null;
    let canvasFocusHandler: (() => void) | null = null;
    let loaded = false;

    userMovedRef.current = false;

    if (!supportsWebGl2()) {
      queueMicrotask(() => {
        if (!disposed) {
          setStatus('webgl');
        }
      });

      return;
    }

    queueMicrotask(() => {
      if (!disposed) {
        setStatus('loading');
        setAnnouncement('');
      }
    });

    paletteRef.current = readMapPalette(container);

    const reportEngineError = (): void => {
      queueMicrotask(() => {
        if (!disposed) {
          setStatus('engine');
        }
      });
    };

    const applyTheme = (): void => {
      if (disposed || map === null) {
        return;
      }

      paletteRef.current = readMapPalette(container);

      try {
        for (const update of mapEditorPaintUpdates(
          documentRef.current ?? initial,
          styleRef.current,
          paletteRef.current,
        )) {
          map.setPaintProperty(
            update.layerId,
            update.property,
            update.value as never,
          );
        }

        for (const update of mapEditorSelectionPaintUpdates(
          paletteRef.current,
        )) {
          map.setPaintProperty(
            update.layerId,
            update.property,
            update.value as never,
          );
        }
      } catch {
        // El estilo aún no está listo; se aplica al cargar.
      }

      configureDrawStyles();
    };

    const handleMoveEnd = (): void => {
      if (disposed || map === null) {
        return;
      }

      setZoom(map.getZoom());

      const nextBounds = boundsFromMap(map);

      if (nextBounds === null || sameBounds(nextBounds, boundsRef.current)) {
        return;
      }

      boundsRef.current = nextBounds;
      setBoundsState(nextBounds);

      // El encuadre inicial y las recargas no deben marcar el mapa como sucio.
      if (suppressBoundsRef.current) {
        suppressBoundsRef.current = false;

        return;
      }

      // Un encuadre programático (carga, zoom de botón) tampoco escribe: solo
      // se persiste el encuadre tras un gesto del usuario o al guardar.
      if (!userMovedRef.current) {
        return;
      }

      scheduleSave();
    };

    const handleContextLost = (event: Event): void => {
      event.preventDefault();

      if (!disposed) {
        setStatus('engine');
      }
    };

    try {
      setWorkerUrl(workerUrl);

      const spec = mapEditorStyleSpec(
        initial,
        styleRef.current,
        paletteRef.current,
      );
      const inlineStyle: StyleSpecification = {
        ...spec,
        sources: {
          ...spec.sources,
          [MAP_EDITOR_SELECTION_SOURCE_ID]: {
            type: 'geojson',
            data: mapEditorSelectionCollection(null),
          },
        },
        layers: [
          ...spec.layers,
          ...mapEditorSelectionLayers(paletteRef.current),
        ],
      } as unknown as StyleSpecification;
      const camera = resolveInitialCamera(initial, boundsRef.current);

      map = new MapLibreMap({
        container,
        style: inlineStyle,
        center:
          camera.kind === 'neutral'
            ? [camera.center[0], camera.center[1]]
            : [0, 0],
        zoom: camera.kind === 'neutral' ? camera.zoom : 1.2,
        bearing: 0,
        pitch: 0,
        attributionControl: false,
        renderWorldCopies: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        doubleClickZoom: false,
        fadeDuration: prefersReducedMotion() ? 0 : 300,
        canvasContextAttributes: MAP_VIEWER_CANVAS_CONTEXT,
        locale: { 'Map.Title': mapNameRef.current },
      });

      mapRef.current = map;

      const currentMap = map;

      currentMap.keyboard.disableRotation();
      currentMap.doubleClickZoom.disable();

      const canvasContainerElement = currentMap.getCanvasContainer();

      canvasContainer = canvasContainerElement;

      canvasContainerElement.setAttribute('role', 'application');
      canvasContainerElement.setAttribute(
        'aria-label',
        messagesRef.current.maps.editor.canvasLabel(mapNameRef.current),
      );
      canvasContainerElement.setAttribute(
        'aria-describedby',
        MAP_EDITOR_CANVAS_HELP_ID,
      );
      canvasContainerElement.setAttribute(
        'aria-keyshortcuts',
        MAP_EDITOR_CANVAS_ARIA_KEYSHORTCUTS,
      );
      canvasContainerElement.setAttribute('tabindex', '0');

      // El lienzo es un único tab stop: al interactuar con el ratón se enfoca
      // para que Terra Draw y los atajos de dibujo (`Intro`, `Esc`) reciban las
      // teclas sin obligar a tabular hasta él.
      const focusCanvas = (): void => {
        canvasContainerElement.focus({ preventScroll: true });
      };

      canvasFocusHandler = focusCanvas;
      canvasContainerElement.addEventListener('pointerdown', focusCanvas);

      currentMap.on('click', handleMapClick as (event: MapMouseEvent) => void);
      currentMap.on('zoom', () => {
        if (!disposed) {
          setZoom(currentMap.getZoom());
        }
      });
      currentMap.on('moveend', handleMoveEnd);
      currentMap.on('movestart', (event) => {
        if (
          (event as { readonly originalEvent?: unknown }).originalEvent !==
          undefined
        ) {
          userMovedRef.current = true;
        }
      });
      currentMap.on('error', () => {
        if (!loaded && !disposed) {
          reportEngineError();
        }
      });

      currentMap
        .getCanvas()
        .addEventListener('webglcontextlost', handleContextLost);

      resizeObserver = new ResizeObserver(() => {
        if (!disposed) {
          currentMap.resize();
        }
      });
      resizeObserver.observe(container);

      themeObserver = new MutationObserver(() => {
        applyTheme();
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });

      document.addEventListener('keydown', handleKeyDown);

      currentMap.once('load', () => {
        if (disposed) {
          return;
        }

        loaded = true;
        setZoom(currentMap.getZoom());

        const document = documentRef.current ?? initial;

        suppressBoundsRef.current = true;

        if (boundsRef.current !== null) {
          fitToDocument(document, boundsRef.current);
        } else {
          const nextCamera = resolveInitialCamera(document, null);

          if (nextCamera.kind === 'fit') {
            fitToDocument(document, nextCamera.bounds);
          }
        }

        try {
          const adapter = new TerraDrawMapLibreGLAdapter<MapLibreMap>({
            map: currentMap,
            prefixId: MAP_EDITOR_DRAW_PREFIX,
            coordinatePrecision: 7,
          });
          const palette = paletteRef.current;
          const layer = activeLayerRef.current ?? {
            kind: 'region' as const,
            style: createDefaultMapLayerStyle(),
          };
          const resolved = resolveMapLayerStyle(styleRef.current, layer);
          const stylesFor = (mode: MapEditorTool): Record<string, unknown> =>
            mapEditorDrawStyles(
              mode,
              mapEditorDrawStyleInput(palette, resolved),
            );

          draw = new TerraDraw({
            adapter,
            modes: [
              new TerraDrawPointMode({
                styles: stylesFor('point'),
              } as unknown as ConstructorParameters<
                typeof TerraDrawPointMode
              >[0]),
              new TerraDrawLineStringMode({
                styles: stylesFor('linestring'),
              } as unknown as ConstructorParameters<
                typeof TerraDrawLineStringMode
              >[0]),
              new TerraDrawPolygonMode({
                styles: stylesFor('polygon'),
              } as unknown as ConstructorParameters<
                typeof TerraDrawPolygonMode
              >[0]),
              new TerraDrawRectangleMode({
                styles: stylesFor('rectangle'),
              } as unknown as ConstructorParameters<
                typeof TerraDrawRectangleMode
              >[0]),
              new TerraDrawCircleMode({
                styles: stylesFor('circle'),
              } as unknown as ConstructorParameters<
                typeof TerraDrawCircleMode
              >[0]),
              new TerraDrawSelectMode({
                styles: stylesFor('select'),
                flags: MAP_EDITOR_SELECT_FLAGS,
              } as unknown as ConstructorParameters<
                typeof TerraDrawSelectMode
              >[0]),
            ],
          });

          draw.on('finish', handleTerraFinish);
          draw.on('change', handleTerraChange);
          draw.on('deselect', handleTerraDeselect);
          draw.start();
          draw.setMode('select');
          drawRef.current = draw;

          applyTheme();
          refreshRender();
          setStatus('ready');
        } catch {
          setStatus('tools-error');
        }

        // Red de seguridad: si el encuadre no emitió `moveend`, el primer paneo
        // del usuario vuelve a persistir el encuadre.
        setTimeout(() => {
          if (!disposed) {
            suppressBoundsRef.current = false;
          }
        }, 800);
      });
    } catch {
      reportEngineError();
    }

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      document.removeEventListener('keydown', handleKeyDown);

      if (map !== null) {
        map
          .getCanvas()
          .removeEventListener('webglcontextlost', handleContextLost);
        map.off('click', handleMapClick as (event: MapMouseEvent) => void);
        map.off('moveend', handleMoveEnd);
      }

      if (canvasContainer !== null && canvasFocusHandler !== null) {
        canvasContainer.removeEventListener('pointerdown', canvasFocusHandler);
      }

      if (draw !== null) {
        draw.off('finish', handleTerraFinish);
        draw.off('change', handleTerraChange);
        draw.off('deselect', handleTerraDeselect);

        try {
          draw.stop();
        } catch {
          // El mapa ya puede estar destruido.
        }
      }

      try {
        map?.remove();
      } catch {
        // La limpieza no debe romper StrictMode.
      }

      mapRef.current = null;
      drawRef.current = null;
    };
  }, [
    active,
    configureDrawStyles,
    engineTick,
    fitToDocument,
    handleKeyDown,
    handleMapClick,
    handleTerraChange,
    handleTerraDeselect,
    handleTerraFinish,
    refreshRender,
    retryToken,
    scheduleSave,
  ]);

  // ---------------------------------------------------------------------
  // Salida con cambios
  // ---------------------------------------------------------------------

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

  const actions: MapEditorActions = {
    setTool,
    setActiveLayer,
    undo,
    redo,
    saveNow,
    retrySave,
    duplicateSelected,
    deleteSelected,
    deselect,
    createLayer,
    renameLayer,
    deleteLayer,
    moveLayer,
    setLayerVisible: setLayerVisibility,
    setLayerLocked: setLayerLock,
    setLayerStyle,
    zoomIn,
    zoomOut,
    fit,
    exportMap,
    importGeoJson,
    reloadAfterConflict,
    discardChanges,
    saveAsCopy,
    captureThumbnail,
    retry,
  };

  const state: MapEditorState = {
    status,
    document: documentState,
    activeLayerId,
    tool,
    selection,
    save,
    canUndo: historyFlags.canUndo,
    canRedo: historyFlags.canRedo,
    zoom,
    bounds: boundsState,
    announcement,
    alert,
    draftVertices,
    exportStatus,
    exportError,
    importStatus,
    importError,
    thumbnailStatus,
    conflictRevision,
  };

  return { containerRef, state, actions };
}
