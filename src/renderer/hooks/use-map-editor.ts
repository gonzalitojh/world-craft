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
  TerraDrawRenderMode,
  TerraDrawSelectMode,
  type GeoJSONStoreFeatures,
} from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';

import type {
  MapDetail,
  MapExportFormat,
  MapSummary,
} from '../../shared/contracts/maps';
import { MAP_EXPORT_MAX_BYTES } from '../../shared/contracts/maps';
import type { MapBounds } from '../../shared/maps/bounds';
import {
  MAP_DOCUMENT_LIMITS,
  byteLength,
  countMapLabels,
  serializeMapDocumentCompact,
  type MapDocument,
  type MapFeature,
  type MapGeometry,
  type MapLabel,
  type MapLayer,
  type MapLayerKind,
  type MapPosition,
} from '../../shared/maps/document';
import { createDefaultMapLayerStyle } from '../../shared/maps/kinds';
import type { MapLayerStyleSettings } from '../../shared/maps/kinds';
import {
  resolveMapLayerStyle,
  type MapBackground,
  type MapBackgroundBounds,
  type MapStyle,
} from '../../shared/maps/style';
import { useI18n } from '../i18n/provider';
import { MAP_EDITOR_CANVAS_HELP_ID } from '../maps/accessibility';
import {
  computeVisibleFeatureBounds,
  MAP_FIT_PADDING,
  resolveInitialCamera,
} from '../maps/camera';
import {
  captureMapThumbnail,
  captureMapComposite,
  loadRasterCanvas,
} from '../maps/capture';
import {
  createMapCapturePlan,
  MAP_VIEWER_CANVAS_CONTEXT,
  type MapCapturePlan,
} from '../maps/capture-plan';
import {
  MAP_EDITOR_FILL_LAYER_ID,
  MAP_EDITOR_MARQUEE_FILL_LAYER_ID,
  MAP_EDITOR_MARQUEE_HALO_LAYER_ID,
  MAP_EDITOR_MARQUEE_LINE_LAYER_ID,
  MAP_EDITOR_MARQUEE_SOURCE_ID,
  MAP_EDITOR_MEASURE_FILL_LAYER_ID,
  MAP_EDITOR_MEASURE_HALO_LAYER_ID,
  MAP_EDITOR_MEASURE_LINE_LAYER_ID,
  MAP_EDITOR_MEASURE_SOURCE_ID,
  MAP_EDITOR_RASTER_LAYER_ID,
  MAP_EDITOR_RASTER_SOURCE_ID,
  MAP_EDITOR_SELECTION_HALO_LAYER_ID,
  MAP_EDITOR_SELECTION_LINE_LAYER_ID,
  MAP_EDITOR_SELECTION_POINT_LAYER_ID,
  MAP_EDITOR_SELECTION_SOURCE_ID,
  MAP_EDITOR_SOURCE_ID,
  mapEditorFeatureCollection,
  mapEditorMarqueeCollection,
  mapEditorMarqueeLayers,
  mapEditorMeasureCollection,
  mapEditorMeasureLayers,
  mapEditorOverlayPaintUpdates,
  mapEditorPaintUpdates,
  mapEditorRasterLayer,
  mapEditorSelectionCollection,
  mapEditorSelectionLayers,
  mapEditorSelectionPaintUpdates,
  mapEditorStyleSpec,
  mapEditorVisibleLayerIds,
} from '../maps/editor-style';
import {
  createMapAutosave,
  resolveSaveAlert,
  type MapAutosaveController,
  type MapAutosaveSaveResult,
  type MapAutosaveSnapshot,
  type MapAutosaveState,
} from '../maps/editor/autosave';
import {
  addFeature,
  createLayer as createLayerOperation,
  deleteLayer as deleteLayerOperation,
  duplicateFeature,
  duplicateFeatures,
  offsetFeatures,
  removeFeature,
  removeFeatureLabel,
  removeFeatures,
  renameLayer as renameLayerOperation,
  reorderLayer,
  replaceFeatures,
  setFeatureLabel as setFeatureLabelOperation,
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
  resolveMapExportOptions,
  sanitizeMapExportName,
  type MapEditorExportOptions,
} from '../maps/editor/export-plan';
import {
  createMapBackground,
  withMapBackground,
  withMapBackgroundBounds,
  withMapBackgroundOpacity,
} from '../maps/editor/background';
import {
  countVertices,
  isGeometryAllowedInLayer,
  normalizeDraftGeometry,
} from '../maps/editor/geometry';
import {
  createEditorHistory,
  type MapEditorHistory,
} from '../maps/editor/history';
import { importErrorMessage } from '../maps/editor/import-feedback';
import { buildAlignmentGuides } from '../maps/editor/alignment';
import {
  editPointCoordinatesInDocument,
  nextFeatureId,
  nudgeSelectionInDocument,
} from '../maps/editor/keyboard-edit';
import { projectLabels, type MapProjectedLabel } from '../maps/editor/labels';
import {
  formatMeasureAreaValue,
  formatMeasureDistanceValue,
  measureAreaM2,
  measureDistanceMeters,
  measurePerimeterMeters,
  type MapEditorMeasureMode,
} from '../maps/editor/measure';
import {
  featureGeometryOffsetDelta,
  featuresInBox,
  selectionAfterToggle,
  type MapScreenRect,
} from '../maps/editor/multiselect';
import {
  selectionForFeature,
  selectionsForFeatures,
  topmostFeatureAt,
  type MapFeatureSelection,
} from '../maps/editor/selection';
import {
  buildSnapCandidates,
  findSnap,
  MAP_SNAP_TOLERANCE_PX,
  type MapSnapCandidates,
} from '../maps/editor/snap';
import {
  MAP_EDITOR_CANVAS_ARIA_KEYSHORTCUTS,
  resolveMapEditorShortcut,
  type MapEditorCommand,
  type MapEditorTool,
} from '../maps/editor/shortcuts';
import {
  MAP_EDITOR_DRAW_MODES,
  MAP_EDITOR_DRAW_PREFIX,
  mapEditorDrawStyleInput,
  mapEditorDrawStyles,
  mapEditorSelectFlags,
  normalizeEditorDrawGeometry,
  type MapEditorSnapping,
} from '../maps/editor/terra-draw';
import type { MapViewport } from '../maps/editor/projection';
import { readMapPalette } from '../maps/palette-dom';
import { MAP_PALETTE_FALLBACK, type MapPalette } from '../maps/palette';
import { mapRasterCoordinates, mapRasterDataUrl } from '../maps/raster';
import { supportsWebGl2 } from '../maps/webgl';

export type { MapEditorExportOptions } from '../maps/editor/export-plan';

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

/** Estado del fondo raster del mapa. */
export type MapEditorBackgroundStatus =
  'none' | 'loading' | 'ready' | 'missing' | 'error';

/** Estado de una importación. */
export type MapEditorImportStatus = 'idle' | 'importing' | 'error';

/** Punto de pantalla del indicador de ajuste o de la marquesina. */
export interface MapEditorScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** Guía de alineación lista para pintar en la capa SVG de la UI. */
export interface MapEditorAlignmentGuide {
  readonly orientation: 'horizontal' | 'vertical';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** Estado efímero de la herramienta Medir. */
export interface MapEditorMeasureState {
  readonly active: boolean;
  readonly mode: MapEditorMeasureMode;
  readonly points: readonly MapPosition[];
  readonly distanceMeters: number;
  readonly areaM2: number;
  readonly perimeterMeters: number;
  readonly finished: boolean;
}

/** Medida vacía. */
const EMPTY_MEASURE: MapEditorMeasureState = Object.freeze({
  active: false,
  mode: 'distance',
  points: Object.freeze([]),
  distanceMeters: 0,
  areaM2: 0,
  perimeterMeters: 0,
  finished: false,
});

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
  /** Selección primaria; las secundarias viven en `selectionIds`. */
  readonly selection: MapFeatureSelection | null;
  /** Todos los IDs seleccionados, en el orden en que se añadieron. */
  readonly selectionIds: readonly string[];
  readonly selectionCount: number;
  readonly save: MapAutosaveSnapshot;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly zoom: number | null;
  readonly bounds: MapBounds | null;
  readonly announcement: string;
  /** Mensaje que debe anunciarse en una región viva `assertive`. */
  readonly alert: string;
  readonly draftVertices: number;
  /** Etiquetas proyectadas a píxeles; el overlay es responsabilidad de F5. */
  readonly labels: readonly MapProjectedLabel[];
  readonly labelCount: number;
  readonly labelsVisible: boolean;
  /** Estado del fondo raster; F5 lo usa para `data-background`. */
  readonly backgroundStatus: MapEditorBackgroundStatus;
  /** Referencia del fondo (asset, bounds y opacidad) o `null`. */
  readonly background: MapBackground | null;
  /** Data URL WebP del fondo listo para vista previa y exportación. */
  readonly backgroundDataUrl: string | null;
  readonly snapEnabled: boolean;
  readonly snapIndicator: MapEditorScreenPoint | null;
  readonly alignmentGuides: readonly MapEditorAlignmentGuide[];
  readonly measure: MapEditorMeasureState;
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
  /** Añade o quita un elemento de la multiselección de la capa activa. */
  readonly toggleFeatureInSelection: (featureId: string) => void;
  /** Selecciona un conjunto de IDs; el último (o `primaryId`) es la primaria. */
  readonly selectFeatures: (
    ids: readonly string[],
    primaryId?: string | undefined,
  ) => void;
  /** Cicla la capa activa: `1` siguiente, `-1` anterior. */
  readonly selectNextFeature: (direction: 1 | -1) => void;
  /** Mueve toda la selección un delta de píxeles agrupado en una ráfaga. */
  readonly nudgeSelection: (dxPx: number, dyPx: number) => void;
  readonly setLabelsVisible: (visible: boolean) => void;
  /** Importa una imagen local y la aplica como fondo con la vista actual. */
  readonly importBackground: () => Promise<void>;
  /** Quita la referencia del fondo sin borrar el asset. */
  readonly removeBackground: () => void;
  /** Cambia la opacidad del fondo (0–1) sin tocar el documento. */
  readonly setBackgroundOpacity: (opacity: number) => void;
  /** Cambia los bounds geográficos del fondo. */
  readonly setBackgroundBounds: (bounds: MapBackgroundBounds) => void;
  /** Crea, edita o quita (`null`) la etiqueta de un elemento. */
  readonly setFeatureLabel: (featureId: string, label: MapLabel | null) => void;
  readonly setFeatureCoordinates: (
    featureId: string,
    position: MapPosition,
  ) => void;
  readonly toggleSnap: () => void;
  readonly setSnapEnabled: (enabled: boolean) => void;
  readonly clearMeasure: () => void;
  readonly finishMeasure: () => void;
  /** Cambia entre distancia y área sin borrar los puntos de la medida. */
  readonly setMeasureMode: (mode: MapEditorMeasureMode) => void;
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
  /** `fileName` y `options` permiten el diálogo de exportación de F5. */
  readonly exportMap: (
    format: MapExportFormat,
    fileName?: string | undefined,
    options?: MapEditorExportOptions | undefined,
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

/** Milisegundos para agrupar el nudge de teclado en un único paso. */
const MAP_EDITOR_NUDGE_BURST_MS = 600;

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
    case 'measure':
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
  // Medir trabaja sobre el documento entero: basta con que haya una capa
  // visible y no depende de la capa activa ni de su bloqueo.
  if (tool === 'measure') {
    return true;
  }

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

/** Bounds de reserva si el mapa aún no tiene encuadre al importar el fondo. */
const MAP_BACKGROUND_FALLBACK_BOUNDS: MapBackgroundBounds = Object.freeze({
  west: -180,
  south: -85,
  east: 180,
  north: 85,
});

/**
 * Microcopy pendiente de la exportación de F5b.
 *
 * Los estados del fondo ya viven en `messages.maps.editor.background.*`; este
 * aviso de la exportación SVG se moverá al bloque `export` cuando F5b amplíe
 * el diálogo con las opciones de contenido.
 */
const MAP_BACKGROUND_ANNOUNCEMENTS = Object.freeze({
  svgOmitted:
    'El fondo no cabía en el SVG y se ha omitido; el resto se ha exportado igual.',
});

/** Retira la fuente y la capa raster del mapa, si existen. */
function removeEditorRaster(map: MapLibreMap): void {
  try {
    if (map.getLayer(MAP_EDITOR_RASTER_LAYER_ID) !== undefined) {
      map.removeLayer(MAP_EDITOR_RASTER_LAYER_ID);
    }
  } catch {
    // El estilo pudo recrearse mientras se retiraba.
  }

  try {
    if (map.getSource(MAP_EDITOR_RASTER_SOURCE_ID) !== undefined) {
      map.removeSource(MAP_EDITOR_RASTER_SOURCE_ID);
    }
  } catch {
    // La fuente ya no existía.
  }
}

/**
 * Añade el raster bajo los vectores.
 *
 * Se prefiere una fuente `canvas` (el canvas fuera del DOM se acota a 4096 px)
 * porque no necesita `connect-src blob:`. Si MapLibre rechaza el canvas, se cae
 * a una fuente `image` con el mismo Blob URL, que ya está permitido por
 * `img-src blob:`. La CSP no cambia.
 */
function addEditorRaster(
  map: MapLibreMap,
  background: MapBackground,
  canvas: HTMLCanvasElement,
  blobUrl: string,
): void {
  const coordinates = mapRasterCoordinates(background.bounds);
  const layer = mapEditorRasterLayer(background.opacity);
  const add = (source: Record<string, unknown>): void => {
    removeEditorRaster(map);
    map.addSource(MAP_EDITOR_RASTER_SOURCE_ID, source as never);

    try {
      map.addLayer(layer as never, MAP_EDITOR_FILL_LAYER_ID);
    } catch (error) {
      removeEditorRaster(map);
      throw error;
    }
  };

  try {
    add({ type: 'canvas', canvas, coordinates, animate: false });
  } catch {
    add({ type: 'image', url: blobUrl, coordinates });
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
  const selectionIdsRef = useRef<readonly string[]>([]);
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
  /** Agrupa los movimientos de teclado en un solo paso de historial. */
  const nudgeBurstRef = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    dirty: boolean;
  }>({ timer: null, dirty: false });
  /** Puntos y fin de la medida efímera (fuera del documento e historial). */
  const measurePointsRef = useRef<readonly MapPosition[]>([]);
  const measureModeRef = useRef<MapEditorMeasureMode>('distance');
  const measureFinishedRef = useRef(false);
  const measureHoverRef = useRef<MapPosition | null>(null);
  const measureFrameRef = useRef<number | null>(null);
  const labelsFrameRef = useRef<number | null>(null);
  const snapEnabledRef = useRef(true);
  const snapCacheRef = useRef<{
    readonly document: MapDocument;
    readonly version: number;
    readonly exclude: string | null;
    readonly candidates: MapSnapCandidates;
  } | null>(null);
  const snapVersionRef = useRef(0);
  const snapFrameRef = useRef<number | null>(null);
  const snapVisualRef = useRef<{
    point: MapEditorScreenPoint | null;
    targets: readonly MapEditorScreenPoint[];
  }>({ point: null, targets: [] });
  const marqueeRef = useRef<{
    active: boolean;
    start: MapEditorScreenPoint | null;
    rect: MapScreenRect | null;
  }>({ active: false, start: null, rect: null });
  const marqueeFrameRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const refreshOverlaysRef = useRef<() => void>(() => {});
  /** Generación del fondo para descartar lecturas antiguas al recargar. */
  const backgroundGenerationRef = useRef(0);
  const backgroundBlobUrlRef = useRef<string | null>(null);
  const backgroundCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backgroundDataUrlRef = useRef<string | null>(null);
  const backgroundDataUrlAssetRef = useRef<string | null>(null);
  const backgroundStatusRef = useRef<MapEditorBackgroundStatus>(
    style.background === null ? 'none' : 'loading',
  );

  const initialLayer = initialActiveLayerId(initialDocument);
  const history = useMemo(
    () => createEditorHistory(initialDocument),
    [initialDocument],
  );
  const historyRef = useRef<MapEditorHistory>(history);
  const autosaveRef = useRef<MapAutosaveController<MapDocument> | null>(null);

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
  const [selectionIds, setSelectionIds] = useState<readonly string[]>([]);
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
  const [labels, setLabels] = useState<readonly MapProjectedLabel[]>([]);
  const [labelsVisible, setLabelsVisibleState] = useState(true);
  const [backgroundStatus, setBackgroundStatusState] =
    useState<MapEditorBackgroundStatus>(
      style.background === null ? 'none' : 'loading',
    );
  const [background, setBackgroundState] = useState<MapBackground | null>(
    style.background,
  );
  const [backgroundDataUrl, setBackgroundDataUrlState] = useState<
    string | null
  >(null);
  const [snapEnabled, setSnapEnabledState] = useState(true);
  const [snapIndicator, setSnapIndicator] =
    useState<MapEditorScreenPoint | null>(null);
  const [alignmentGuides, setAlignmentGuides] = useState<
    readonly MapEditorAlignmentGuide[]
  >([]);
  const [measure, setMeasure] = useState<MapEditorMeasureState>(EMPTY_MEASURE);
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
    backgroundStatusRef.current = backgroundStatus;
  }, [backgroundStatus]);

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

  /**
   * Publica una selección múltiple y su primaria.
   *
   * Solo la primaria editable se carga en Terra Draw; el resto (y una primaria
   * bloqueada o con agujeros) se pinta en la fuente de selección. La selección
   * múltiple es de sesión: no se persiste.
   */
  const applySelectionSet = useCallback(
    (
      selections: readonly MapFeatureSelection[],
      primaryId: string | null,
    ): void => {
      const draw = drawRef.current;
      const previous = selectionRef.current;
      const primary =
        primaryId === null
          ? null
          : (selections.find((entry) => entry.featureId === primaryId) ?? null);

      managingSelectionRef.current = true;

      try {
        if (draw !== null && previous !== null) {
          const mustLeaveDraw =
            primary === null ||
            primary.featureId !== previous.featureId ||
            primary.readOnly ||
            !primary.visible;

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

        const ids = selections.map((entry) => entry.featureId);

        selectionIdsRef.current = ids;
        selectionRef.current = primary;
        setSelectionIds(ids);
        setSelectionState(primary);

        if (
          draw !== null &&
          primary !== null &&
          primary.visible &&
          !primary.readOnly
        ) {
          const feature = documentRef.current?.features.find(
            (entry) => entry.id === primary.featureId,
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

  /** Publica una selección simple (firma pública de #154). */
  const applySelection = useCallback(
    (next: MapFeatureSelection | null): void => {
      if (next === null) {
        applySelectionSet([], null);

        return;
      }

      applySelectionSet([next], next.featureId);
    },
    [applySelectionSet],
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
      !currentSelection.readOnly &&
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
      const selectionCollection = mapEditorSelectionCollection(
        selectionsForFeatures(document, selectionIdsRef.current),
        currentSelection?.featureId ?? null,
      );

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

      for (const update of mapEditorOverlayPaintUpdates(palette)) {
        map.setPaintProperty(
          update.layerId,
          update.property,
          update.value as never,
        );
      }

      refreshOverlaysRef.current();
    } catch {
      // El estilo aún se está cargando; se reintenta al terminar `load`.
    }
  }, []);

  /** Datos de las fuentes efímeras de la medida y de la marquesina. */
  const refreshOverlays = useCallback((): void => {
    const map = mapRef.current;

    if (map === null) {
      return;
    }

    try {
      const measureSource = map.getSource(MAP_EDITOR_MEASURE_SOURCE_ID) as
        GeoJSONSource | undefined;
      const marqueeSource = map.getSource(MAP_EDITOR_MARQUEE_SOURCE_ID) as
        GeoJSONSource | undefined;
      const measureCollection = mapEditorMeasureCollection(
        measurePointsRef.current,
        {
          hover: measureHoverRef.current,
          finished: measureFinishedRef.current,
          mode: measureModeRef.current,
        },
      );
      const marqueeCollection = mapEditorMarqueeCollection(
        marqueeRef.current.active ? marqueeRef.current.rect : null,
        (point) => {
          const position = map.unproject([point.x, point.y]);

          return [position.lng, position.lat];
        },
      );

      measureSource?.setData(
        measureCollection as unknown as Parameters<GeoJSONSource['setData']>[0],
      );
      marqueeSource?.setData(
        marqueeCollection as unknown as Parameters<GeoJSONSource['setData']>[0],
      );

      for (const layerId of [
        MAP_EDITOR_MEASURE_FILL_LAYER_ID,
        MAP_EDITOR_MEASURE_HALO_LAYER_ID,
        MAP_EDITOR_MEASURE_LINE_LAYER_ID,
      ]) {
        map.setLayoutProperty(
          layerId,
          'visibility',
          measureCollection.features.length > 0 ? 'visible' : 'none',
        );
      }

      for (const layerId of [
        MAP_EDITOR_MARQUEE_FILL_LAYER_ID,
        MAP_EDITOR_MARQUEE_HALO_LAYER_ID,
        MAP_EDITOR_MARQUEE_LINE_LAYER_ID,
      ]) {
        map.setLayoutProperty(
          layerId,
          'visibility',
          marqueeCollection.features.length > 0 ? 'visible' : 'none',
        );
      }
    } catch {
      // El estilo aún no está listo; se reintenta al cargar o al cambiar.
    }
  }, []);

  useEffect(() => {
    refreshOverlaysRef.current = refreshOverlays;
  }, [refreshOverlays]);

  // ---------------------------------------------------------------------
  // Fondo raster (#155, F4b)
  // ---------------------------------------------------------------------

  const updateBackgroundStatus = useCallback(
    (next: MapEditorBackgroundStatus): void => {
      backgroundStatusRef.current = next;
      setBackgroundStatusState(next);
    },
    [],
  );

  const updateBackgroundDataUrl = useCallback((next: string | null): void => {
    backgroundDataUrlRef.current = next;
    setBackgroundDataUrlState(next);
  }, []);

  /** Revoca el Blob URL, suelta el canvas y retira la capa raster. */
  const releaseBackgroundResources = useCallback((): void => {
    const map = mapRef.current;

    if (map !== null) {
      removeEditorRaster(map);
    }

    if (backgroundBlobUrlRef.current !== null) {
      URL.revokeObjectURL(backgroundBlobUrlRef.current);
      backgroundBlobUrlRef.current = null;
    }

    backgroundCanvasRef.current = null;
    backgroundDataUrlRef.current = null;
    backgroundDataUrlAssetRef.current = null;
  }, []);

  /**
   * Lee y pinta el fondo del estilo actual.
   *
   * Si el asset falta o falla la lectura, el mapa se queda sin raster pero el
   * estilo y el documento no se tocan. Una generación creciente descarta las
   * respuestas que llegan después de quitar o reemplazar el fondo.
   */
  const syncBackground =
    useCallback(async (): Promise<MapEditorBackgroundStatus> => {
      const map = mapRef.current;
      const background = styleRef.current.background;
      const generation = backgroundGenerationRef.current + 1;

      backgroundGenerationRef.current = generation;

      if (background === null) {
        releaseBackgroundResources();
        setBackgroundState(null);
        updateBackgroundDataUrl(null);
        updateBackgroundStatus('none');

        return 'none';
      }

      // Una imagen de otro asset no puede exportarse con los bounds nuevos.
      if (backgroundDataUrlAssetRef.current !== background.assetId) {
        updateBackgroundDataUrl(null);
        backgroundDataUrlAssetRef.current = null;
      }

      setBackgroundState(background);
      updateBackgroundStatus('loading');

      if (map === null) {
        return 'loading';
      }

      try {
        const result = await window.worldCraft.maps.readBackground({
          worldId: idsRef.current.worldId,
          mapId: idsRef.current.mapId,
          assetId: background.assetId,
        });

        if (
          generation !== backgroundGenerationRef.current ||
          !mountedRef.current
        ) {
          return backgroundStatusRef.current;
        }

        if (!result.ok || result.data.status !== 'ok') {
          releaseBackgroundResources();
          setBackgroundState(background);
          updateBackgroundDataUrl(null);
          updateBackgroundStatus(result.ok ? 'missing' : 'error');

          return result.ok ? 'missing' : 'error';
        }

        const blob = new Blob([result.data.content as unknown as BlobPart], {
          type: result.data.mime,
        });
        const blobUrl = URL.createObjectURL(blob);
        let canvas: HTMLCanvasElement;

        try {
          canvas = await loadRasterCanvas(blobUrl);
        } catch {
          URL.revokeObjectURL(blobUrl);
          throw new Error('El fondo del mapa no se pudo dibujar.');
        }

        if (
          generation !== backgroundGenerationRef.current ||
          !mountedRef.current
        ) {
          URL.revokeObjectURL(blobUrl);

          return backgroundStatusRef.current;
        }

        const currentMap = mapRef.current;

        if (currentMap === null) {
          URL.revokeObjectURL(blobUrl);
          updateBackgroundStatus('error');

          return 'error';
        }

        const dataUrl = mapRasterDataUrl(result.data.content, result.data.mime);

        if (backgroundBlobUrlRef.current !== null) {
          URL.revokeObjectURL(backgroundBlobUrlRef.current);
        }

        backgroundBlobUrlRef.current = blobUrl;
        backgroundCanvasRef.current = canvas;
        backgroundDataUrlAssetRef.current = background.assetId;
        updateBackgroundDataUrl(dataUrl);
        setBackgroundState(background);
        addEditorRaster(currentMap, background, canvas, blobUrl);
        updateBackgroundStatus('ready');

        return 'ready';
      } catch {
        if (
          generation === backgroundGenerationRef.current &&
          mountedRef.current
        ) {
          releaseBackgroundResources();
          setBackgroundState(background);
          updateBackgroundDataUrl(null);
          updateBackgroundStatus('error');
        }

        return 'error';
      }
    }, [
      releaseBackgroundResources,
      updateBackgroundDataUrl,
      updateBackgroundStatus,
    ]);

  /** Importa una imagen local y la aplica con los bounds de la vista actual. */
  const importBackground = useCallback(async (): Promise<void> => {
    const map = mapRef.current;

    if (map === null) {
      return;
    }

    const previousStatus = backgroundStatusRef.current;

    updateBackgroundStatus('loading');

    try {
      const result = await window.worldCraft.maps.importBackground({
        worldId: idsRef.current.worldId,
        mapId: idsRef.current.mapId,
      });

      if (!mountedRef.current) {
        return;
      }

      if (!result.ok) {
        updateBackgroundStatus('error');
        announce(messagesRef.current.maps.editor.background.errorImport);
        notify('error', messagesRef.current.maps.editor.background.errorImport);

        return;
      }

      if (result.data.status === 'cancelled') {
        updateBackgroundStatus(previousStatus);

        return;
      }

      if (result.data.status === 'not-found') {
        updateBackgroundStatus('missing');
        announce(messagesRef.current.maps.editor.background.missingShort);

        return;
      }

      if (result.data.status === 'invalid') {
        updateBackgroundStatus('error');
        announce(messagesRef.current.maps.editor.background.errorImport);
        notify('error', messagesRef.current.maps.editor.background.errorImport);

        return;
      }

      const current = boundsFromMap(map) ?? boundsRef.current;
      const bounds: MapBackgroundBounds =
        current === null
          ? MAP_BACKGROUND_FALLBACK_BOUNDS
          : {
              west: current.west,
              south: current.south,
              east: current.east,
              north: current.north,
            };
      const background = createMapBackground(result.data.asset.id, bounds);

      // Cancela cualquier lectura anterior antes de cambiar la referencia.
      backgroundGenerationRef.current += 1;
      styleRef.current = withMapBackground(styleRef.current, background);
      setBackgroundState(background);

      // `maps.readBackground` valida el `assetId` contra el estilo **persistido**
      // (seguridad del canal): hay que confirmar el guardado antes de leer o el
      // fondo recién importado responde `not-found` y quedaría en `missing`
      // hasta reabrir el mapa (B5 de #155). `flush` resuelve el intento, no los
      // reintentos automáticos: un fallo o un conflicto se muestran como error
      // y el diálogo ofrece reintentar.
      scheduleSave();

      const autosave = autosaveRef.current;

      if (autosave !== null) {
        await autosave.flush();

        if (!mountedRef.current) {
          return;
        }
      }

      const saveState = autosave?.getState().state ?? 'error';

      if (saveState !== 'saved' && saveState !== 'dirty') {
        updateBackgroundStatus('error');
        announce(messagesRef.current.maps.editor.background.saveError);
        notify('error', messagesRef.current.maps.editor.background.saveError);

        return;
      }

      const status = await syncBackground();

      if (status === 'ready') {
        announce(messagesRef.current.maps.editor.background.saved);

        return;
      }

      if (status === 'missing') {
        announce(messagesRef.current.maps.editor.background.missingShort);

        return;
      }

      if (status === 'error') {
        announce(messagesRef.current.maps.editor.background.renderError);
        notify('error', messagesRef.current.maps.editor.background.renderError);
      }
    } catch {
      if (mountedRef.current) {
        updateBackgroundStatus('error');
        announce(messagesRef.current.maps.editor.background.errorImport);
        notify('error', messagesRef.current.maps.editor.background.errorImport);
      }
    }
  }, [announce, notify, scheduleSave, syncBackground, updateBackgroundStatus]);

  /** Quita la referencia del fondo y programa el autoguardado. */
  const removeBackground = useCallback((): void => {
    const style = styleRef.current;
    const next = withMapBackground(style, null);

    if (next === style) {
      return;
    }

    backgroundGenerationRef.current += 1;
    styleRef.current = next;
    releaseBackgroundResources();
    setBackgroundState(null);
    updateBackgroundDataUrl(null);
    updateBackgroundStatus('none');
    scheduleSave();
    announce(messagesRef.current.maps.editor.background.removed);
  }, [
    announce,
    releaseBackgroundResources,
    scheduleSave,
    updateBackgroundDataUrl,
    updateBackgroundStatus,
  ]);

  /** Cambia la opacidad del raster y programa el autoguardado. */
  const setBackgroundOpacity = useCallback(
    (opacity: number): void => {
      const style = styleRef.current;
      const next = withMapBackgroundOpacity(style, opacity);

      if (next === style) {
        return;
      }

      styleRef.current = next;

      const background = next.background;

      setBackgroundState(background);

      const map = mapRef.current;

      if (map !== null && background !== null) {
        try {
          if (map.getLayer(MAP_EDITOR_RASTER_LAYER_ID) !== undefined) {
            map.setPaintProperty(
              MAP_EDITOR_RASTER_LAYER_ID,
              'raster-opacity',
              background.opacity,
            );
          } else {
            const canvas = backgroundCanvasRef.current;
            const blobUrl = backgroundBlobUrlRef.current;

            if (canvas !== null && blobUrl !== null) {
              addEditorRaster(map, background, canvas, blobUrl);
            }
          }
        } catch {
          // El estilo se está recargando; `syncBackground` lo repinta.
        }
      }

      scheduleSave();
    },
    [scheduleSave],
  );

  /** Cambia los bounds del raster y programa el autoguardado. */
  const setBackgroundBounds = useCallback(
    (bounds: MapBackgroundBounds): void => {
      const style = styleRef.current;
      const next = withMapBackgroundBounds(style, bounds);

      if (next === style) {
        return;
      }

      styleRef.current = next;

      const background = next.background;

      setBackgroundState(background);

      const map = mapRef.current;

      if (map !== null && background !== null) {
        const source = map.getSource(MAP_EDITOR_RASTER_SOURCE_ID) as
          { setCoordinates?: (coordinates: unknown) => void } | undefined;

        if (source?.setCoordinates !== undefined) {
          try {
            source.setCoordinates(mapRasterCoordinates(background.bounds));
          } catch {
            // La fuente puede haberse retirado al cambiar de estilo.
          }
        } else {
          const canvas = backgroundCanvasRef.current;
          const blobUrl = backgroundBlobUrlRef.current;

          if (canvas !== null && blobUrl !== null) {
            addEditorRaster(map, background, canvas, blobUrl);
          }
        }
      }

      scheduleSave();
    },
    [scheduleSave],
  );

  /**
   * Recalcula las etiquetas proyectadas sin pintarlas en MapLibre.
   *
   * Se agrupa en `requestAnimationFrame` para no repetir la proyección varias
   * veces por frame durante un paneo o un zoom.
   */
  const scheduleLabels = useCallback((): void => {
    if (labelsFrameRef.current !== null) {
      return;
    }

    labelsFrameRef.current = requestAnimationFrame(() => {
      labelsFrameRef.current = null;

      const map = mapRef.current;
      const document = documentRef.current;

      if (map === null || document === null) {
        return;
      }

      const container = containerRef.current;
      const next = projectLabels(
        document,
        mapEditorVisibleLayerIds(document),
        (position) => {
          const projected = map.project([position[0], position[1]]);

          return { x: projected.x, y: projected.y };
        },
        {
          width: container?.clientWidth,
          height: container?.clientHeight,
        },
      );

      setLabels(next);
    });
  }, []);

  useEffect(() => {
    refreshRenderRef.current = refreshRender;
  }, [refreshRender]);

  /** Invalida los candidatos de ajuste al mover la cámara o el documento. */
  const invalidateSnapCache = useCallback((): void => {
    snapVersionRef.current += 1;
    snapCacheRef.current = null;
  }, []);

  /**
   * Candidatos de ajuste proyectados con la cámara actual.
   *
   * Se cachean por documento, versión de cámara y feature excluida; el dibujo
   * solo recalcula cuando la cámara o el documento cambian.
   */
  const getSnapCandidates = useCallback(
    (
      project: (lng: number, lat: number) => MapEditorScreenPoint,
      exclude: string | null,
    ): MapSnapCandidates => {
      const document = documentRef.current;

      if (document === null) {
        return { vertices: [], segments: [], features: [] };
      }

      const cached = snapCacheRef.current;

      if (
        cached !== null &&
        cached.document === document &&
        cached.version === snapVersionRef.current &&
        cached.exclude === exclude
      ) {
        return cached.candidates;
      }

      const candidates = buildSnapCandidates(
        document,
        mapEditorVisibleLayerIds(document),
        exclude,
        (position) => project(position[0], position[1]),
      );

      snapCacheRef.current = {
        document,
        version: snapVersionRef.current,
        exclude,
        candidates,
      };

      return candidates;
    },
    [],
  );

  /**
   * Publica el indicador de ajuste y las guías de alineación en rAF.
   *
   * No se anuncia cada evento: el movimiento del vértice y la barra de estado ya
   * reflejan el cambio (§9.3).
   */
  const scheduleSnapVisuals = useCallback(
    (
      point: MapEditorScreenPoint | null,
      targets: readonly MapEditorScreenPoint[],
    ): void => {
      snapVisualRef.current = { point, targets };

      if (snapFrameRef.current !== null) {
        return;
      }

      snapFrameRef.current = requestAnimationFrame(() => {
        snapFrameRef.current = null;

        const visual = snapVisualRef.current;

        setSnapIndicator(visual.point);
        setAlignmentGuides(
          visual.point === null
            ? []
            : buildAlignmentGuides(visual.point, visual.targets).map(
                (guide) => ({
                  orientation: guide.orientation,
                  x1: guide.from.x,
                  y1: guide.from.y,
                  x2: guide.to.x,
                  y2: guide.to.y,
                }),
              ),
        );
      });
    },
    [],
  );

  /** Retira el indicador de ajuste y las guías. */
  const clearSnapVisuals = useCallback((): void => {
    snapVisualRef.current = { point: null, targets: [] };

    if (snapFrameRef.current !== null) {
      cancelAnimationFrame(snapFrameRef.current);
      snapFrameRef.current = null;
    }

    setSnapIndicator(null);
    setAlignmentGuides([]);
  }, []);

  /** Configuración de ajuste que comparten los modos de dibujo y `select`. */
  const createSnapping = useCallback((): MapEditorSnapping => {
    return {
      toDegree: { degree: 90 },
      showSnappingPoint: true,
      toCustom: (event, context) => {
        if (!snapEnabledRef.current) {
          return undefined;
        }

        const exclude =
          typeof context.currentId === 'string' ? context.currentId : null;
        const candidates = getSnapCandidates(
          (lng, lat) => context.project(lng, lat),
          exclude,
        );
        const pointer = { x: event.containerX, y: event.containerY };
        const result = findSnap(pointer, candidates, MAP_SNAP_TOLERANCE_PX);
        const targets = candidates.vertices.map((vertex) => vertex.position);

        scheduleSnapVisuals(result === null ? null : result.position, targets);

        if (result === null) {
          return undefined;
        }

        const position = context.unproject(
          result.position.x,
          result.position.y,
        );

        return [position.lng, position.lat];
      },
    };
  }, [getSnapCandidates, scheduleSnapVisuals]);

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
    const snapping = snapEnabledRef.current ? createSnapping() : undefined;
    const update = draw.updateModeOptions as (
      mode: string,
      options: {
        styles: Record<string, unknown>;
        snapping?: MapEditorSnapping | undefined;
        flags?: Record<string, unknown> | undefined;
      },
    ) => void;

    for (const mode of MAP_EDITOR_DRAW_MODES) {
      update.call(draw, mode, {
        styles: mapEditorDrawStyles(
          mode,
          mapEditorDrawStyleInput(palette, resolved),
        ),
        snapping,
      });
    }

    update.call(draw, 'select', {
      styles: mapEditorDrawStyles(
        'select',
        mapEditorDrawStyleInput(palette, resolved),
      ),
      flags: mapEditorSelectFlags(snapping),
    });
  }, [createSnapping]);

  // Un cambio de estilo del mapa (por ejemplo, al recargar) repinta sin recrear.
  useEffect(() => {
    refreshRender();
    configureDrawStyles();
    void syncBackground();
  }, [configureDrawStyles, refreshRender, style, syncBackground]);

  /** Aplica el modo de Terra Draw de una herramienta. */
  const applyToolMode = useCallback(
    (next: MapEditorTool): void => {
      const draw = drawRef.current;
      const map = mapRef.current;

      if (draw === null) {
        return;
      }

      configureDrawStyles();

      managingSelectionRef.current = true;

      try {
        draw.setMode(next);
      } catch {
        try {
          draw.setMode('select');
        } catch {
          // Sin modos disponibles la herramienta no cambia.
        }
      } finally {
        managingSelectionRef.current = false;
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
      selectionNow.readOnly ||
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

    let nextDocument = result.value.document;
    const secondaryIds = selectionIdsRef.current.filter(
      (featureId) => featureId !== selectionNow.featureId,
    );
    const delta = featureGeometryOffsetDelta(
      selectionNow.geometry,
      normalized.geometry,
    );

    if (secondaryIds.length > 0 && delta !== null) {
      const moved = offsetFeatures(nextDocument, secondaryIds, delta);

      if (moved.ok) {
        nextDocument = moved.value.document;
      }
    }

    applyDocument(nextDocument);

    const selections = selectionsForFeatures(
      nextDocument,
      selectionIdsRef.current,
    );
    const nextSelection = selectionForFeature(
      nextDocument,
      selectionNow.featureId,
    );

    if (nextSelection !== null) {
      selectionRef.current = nextSelection;
      setSelectionState(nextSelection);
    }

    setSelectionIds(selections.map((entry) => entry.featureId));
    refreshRender();
  }, [announce, applyDocument, refreshRender]);

  /** Sincroniza la selección cuando el documento cambia por otra vía. */
  const syncSelectionWithDocument = useCallback(
    (document: MapDocument): void => {
      const current = selectionRef.current;
      const ids = selectionIdsRef.current;

      if (current === null && ids.length === 0) {
        return;
      }

      const selections = selectionsForFeatures(document, ids);

      if (selections.length !== ids.length) {
        const primary =
          selections.find((entry) => entry.featureId === current?.featureId) ??
          selections[selections.length - 1] ??
          null;

        applySelectionSet(selections, primary?.featureId ?? null);

        return;
      }

      const next = current
        ? (selectionForFeature(document, current.featureId) ?? null)
        : null;

      if (next === null) {
        applySelectionSet(
          selections,
          selections[selections.length - 1]?.featureId ?? null,
        );

        return;
      }

      if (current === null) {
        applySelectionSet(selections, next.featureId);

        return;
      }

      if (
        next.locked !== current.locked ||
        next.visible !== current.visible ||
        next.readOnly !== current.readOnly
      ) {
        applySelectionSet(selections, next.featureId);

        return;
      }

      if (
        geometryFingerprint(next.geometry) !==
        geometryFingerprint(current.geometry)
      ) {
        selectionRef.current = next;
        setSelectionState(next);

        const draw = drawRef.current;

        if (
          draw !== null &&
          !next.readOnly &&
          draw.hasFeature(next.featureId)
        ) {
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
    [applySelectionSet, refreshRender],
  );

  useEffect(() => {
    if (documentState === null) {
      return;
    }

    documentRef.current = documentState;
    syncSelectionWithDocument(documentState);
    invalidateSnapCache();
    refreshRender();
    scheduleLabels();
  }, [
    documentState,
    invalidateSnapCache,
    refreshRender,
    scheduleLabels,
    syncSelectionWithDocument,
  ]);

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

  /** Agrupa los movimientos con flechas en un paso por ráfaga de 600 ms. */
  const flushNudgeBurst = useCallback((): void => {
    const burst = nudgeBurstRef.current;

    if (burst.timer !== null) {
      clearTimeout(burst.timer);
      burst.timer = null;
    }

    if (!burst.dirty) {
      return;
    }

    burst.dirty = false;

    const document = documentRef.current;

    if (document !== null) {
      historyRef.current?.push(document);
      syncHistoryFlags();
    }
  }, [syncHistoryFlags]);

  const flushStyleBurst = useCallback((): void => {
    flushNudgeBurst();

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
  }, [flushNudgeBurst, syncHistoryFlags]);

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
  // Medida efímera
  // ---------------------------------------------------------------------

  /** Publica la medida y repinta su fuente efímera. */
  const publishMeasure = useCallback((active: boolean): void => {
    const points = measurePointsRef.current;
    const mode = measureModeRef.current;
    const isArea = mode === 'area';

    setMeasure({
      active,
      mode,
      points: [...points],
      distanceMeters: isArea ? 0 : measureDistanceMeters(points),
      areaM2: isArea && points.length >= 3 ? measureAreaM2([points]) : 0,
      perimeterMeters: isArea ? measurePerimeterMeters(points) : 0,
      finished: measureFinishedRef.current,
    });
    refreshOverlaysRef.current();
  }, []);

  /** Borra la medida sin anunciar (cambio de herramienta, capa o diálogo). */
  const clearMeasureSilently = useCallback(
    (active: boolean = toolRef.current === 'measure'): void => {
      measurePointsRef.current = [];
      measureHoverRef.current = null;
      measureFinishedRef.current = false;
      publishMeasure(active);
      clearSnapVisuals();
    },
    [clearSnapVisuals, publishMeasure],
  );

  /** Borra la medida y lo anuncia. */
  const clearMeasure = useCallback((): void => {
    const hadPoints = measurePointsRef.current.length > 0;

    clearMeasureSilently();

    if (hadPoints) {
      announce(messagesRef.current.maps.editor.measure.cleared);
    }
  }, [announce, clearMeasureSilently]);

  /**
   * Cambia el modo de medida sin borrar los puntos.
   *
   * Recalcula la lectura con la geometría existente y anuncia el modo; en área
   * recuerda el mínimo de tres puntos solo mientras no se alcanza.
   */
  const setMeasureMode = useCallback(
    (mode: MapEditorMeasureMode): void => {
      if (mode === measureModeRef.current) {
        return;
      }

      measureModeRef.current = mode;
      measureFinishedRef.current = false;
      publishMeasure(
        toolRef.current === 'measure' || measurePointsRef.current.length > 0,
      );

      const copy = messagesRef.current.maps.editor.measure;

      if (mode === 'area') {
        announce(
          measurePointsRef.current.length < 3
            ? copy.modeAreaNeedsThree
            : copy.modeAnnouncedArea,
        );

        return;
      }

      announce(copy.modeAnnouncedDistance);
    },
    [announce, publishMeasure],
  );

  /** Añade un vértice a la medida; un clic tras terminar empieza otra. */
  const addMeasurePoint = useCallback(
    (position: MapPosition): void => {
      if (measureFinishedRef.current) {
        measurePointsRef.current = [];
      }

      measureFinishedRef.current = false;
      measureHoverRef.current = null;
      measurePointsRef.current = [...measurePointsRef.current, position];
      publishMeasure(true);
    },
    [publishMeasure],
  );

  /** Termina la medida y anuncia la lectura final del modo activo. */
  const finishMeasure = useCallback((): void => {
    const points = measurePointsRef.current;
    const copy = messagesRef.current.maps.editor.measure;
    const units = copy.unit;
    const format = formatsRef.current.formatNumber;

    if (points.length === 0) {
      return;
    }

    if (measureModeRef.current === 'distance') {
      if (points.length < 2) {
        announce(copy.distanceNeedsTwo);

        return;
      }

      measureFinishedRef.current = true;
      measureHoverRef.current = null;
      publishMeasure(true);
      announce(
        copy.finishedDistance(
          formatMeasureDistanceValue(
            measureDistanceMeters(points),
            format,
            units,
          ),
        ),
      );

      return;
    }

    if (points.length < 3) {
      announce(copy.areaNeedsThree);

      return;
    }

    measureFinishedRef.current = true;
    measureHoverRef.current = null;
    publishMeasure(true);
    announce(
      copy.finishedAreaWithPerimeter(
        formatMeasureAreaValue(measureAreaM2([points]), format, units),
        formatMeasureDistanceValue(
          measurePerimeterMeters(points),
          format,
          units,
        ),
      ),
    );
  }, [announce, publishMeasure]);

  // ---------------------------------------------------------------------
  // Herramientas, capas y selección
  // ---------------------------------------------------------------------

  const canUseTool = useCallback((next: MapEditorTool): boolean => {
    const document = documentRef.current;
    const layer = activeLayerRef.current;

    if (document === null) {
      return false;
    }

    if (next === 'select' || next === 'measure') {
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

      if (toolRef.current === 'measure') {
        clearMeasureSilently(false);
      }

      if (next === 'measure') {
        // Cada activación de Medir empieza en distancia, con la geometría vacía.
        measureModeRef.current = 'distance';
        clearMeasureSilently(true);
      } else if (next !== 'select') {
        applySelection(null);
      }

      toolRef.current = next;
      setToolState(next);
      applyToolMode(next);

      if (next === 'measure') {
        announce(messagesRef.current.maps.editor.measure.announcedOnDistance);
      }

      if (next === 'select' && selectionIdsRef.current.length > 0) {
        const document = documentRef.current;

        if (document !== null) {
          applySelectionSet(
            selectionsForFeatures(document, selectionIdsRef.current),
            selectionRef.current?.featureId ?? null,
          );
        }
      }
    },
    [
      announce,
      applySelection,
      applySelectionSet,
      applyToolMode,
      canUseTool,
      clearMeasureSilently,
      commitOrCancelDraft,
    ],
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

      if (toolRef.current === 'measure') {
        clearMeasureSilently();
      }

      if (
        selectionIdsRef.current.length > 0 &&
        selectionRef.current?.layerId !== layerId
      ) {
        applySelectionSet([], null);
        announce(
          messagesRef.current.maps.editor.properties.announcedDeselected,
        );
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
      applySelectionSet,
      applyToolMode,
      clearMeasureSilently,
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
        toolRef.current === 'measure' &&
        !nextDocument.layers.some((entry) => entry.visible)
      ) {
        clearMeasureSilently(false);
        toolRef.current = 'select';
        setToolState('select');
        applyToolMode('select');

        return;
      }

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
    [applyToolMode, clearMeasureSilently, configureDrawStyles],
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
    if (selectionIdsRef.current.length === 0) {
      return;
    }

    applySelectionSet([], null);
    announce(messagesRef.current.maps.editor.properties.announcedDeselected);
  }, [announce, applySelectionSet]);

  /** Anuncio único de la selección, compartido por mapa y teclado. */
  const announceSelection = useCallback(
    (selection: MapFeatureSelection): void => {
      announce(
        messagesRef.current.maps.editor.properties.announcedSelected(
          messagesRef.current.maps.editor.properties.type[
            geometryKindKey(selection.geometryKind)
          ],
          selection.layerName,
          formatsRef.current.plural(
            countVertices(selection.geometry),
            messagesRef.current.maps.editor.toolState.vertices,
          ),
        ),
      );
    },
    [announce],
  );

  /** Cambia la capa activa desde el mapa sin limpiar la selección nueva. */
  const activateLayerForSelection = useCallback(
    (layer: MapLayer): void => {
      activeLayerIdRef.current = layer.id;
      activeLayerRef.current = layer;
      setActiveLayerIdState(layer.id);

      if (!toolFitsLayer(toolRef.current, layer)) {
        toolRef.current = 'select';
        setToolState('select');
        applyToolMode('select');
      }
    },
    [applyToolMode],
  );

  /** Selecciona un conjunto de IDs de una sola capa y fija la primaria. */
  const selectFeatures = useCallback(
    (ids: readonly string[], primaryId?: string | undefined): void => {
      const document = documentRef.current;

      if (document === null) {
        return;
      }

      const unique = [...new Set(ids)];

      if (unique.length === 0) {
        applySelectionSet([], null);

        return;
      }

      const requested = selectionsForFeatures(document, unique);

      if (requested.length === 0) {
        applySelectionSet([], null);

        return;
      }

      const primary =
        requested.find((entry) => entry.featureId === primaryId) ??
        requested[requested.length - 1];

      if (primary === undefined) {
        applySelectionSet([], null);

        return;
      }

      // La multiselección es de una sola capa: la de la primaria.
      const selections = requested.filter(
        (entry) => entry.layerId === primary.layerId,
      );
      const layer = document.layers.find(
        (entry) => entry.id === primary.layerId,
      );

      if (layer !== undefined && activeLayerIdRef.current !== layer.id) {
        activateLayerForSelection(layer);
      }

      applySelectionSet(selections, primary.featureId);
    },
    [activateLayerForSelection, applySelectionSet],
  );

  /** Añade o quita un elemento de la multiselección de la capa activa. */
  const toggleFeatureInSelection = useCallback(
    (featureId: string): void => {
      const document = documentRef.current;

      if (document === null) {
        return;
      }

      const selection = selectionForFeature(document, featureId);

      if (selection === null) {
        return;
      }

      const primary = selectionRef.current;

      // Otra capa reinicia la selección con ese elemento (§5.3).
      if (primary !== null && primary.layerId !== selection.layerId) {
        const layer = document.layers.find(
          (entry) => entry.id === selection.layerId,
        );

        if (layer !== undefined) {
          activateLayerForSelection(layer);
        }

        applySelectionSet([selection], selection.featureId);
        announce(
          messagesRef.current.maps.editor.features.selectionReset(
            selection.layerName,
          ),
        );

        return;
      }

      const nextIds = selectionAfterToggle(selectionIdsRef.current, featureId);
      const selections = selectionsForFeatures(document, nextIds);
      const nextPrimaryId =
        nextIds.length === 0 ? null : (nextIds[nextIds.length - 1] ?? null);

      applySelectionSet(selections, nextPrimaryId);

      if (nextIds.length > 0 && nextIds.includes(featureId)) {
        announceSelection(selection);

        return;
      }

      if (nextIds.length === 0) {
        announce(
          messagesRef.current.maps.editor.properties.announcedDeselected,
        );

        return;
      }

      const remaining = selections[selections.length - 1];

      if (remaining !== undefined) {
        announceSelection(remaining);
      }
    },
    [announce, announceSelection, applySelectionSet, activateLayerForSelection],
  );

  /** Cicla la capa activa y selecciona el elemento siguiente o anterior. */
  const selectNextFeature = useCallback(
    (direction: 1 | -1): void => {
      const document = documentRef.current;
      const layerId = activeLayerIdRef.current;

      if (document === null || layerId === null) {
        return;
      }

      const nextId = nextFeatureId(
        document,
        layerId,
        selectionRef.current?.featureId ?? null,
        direction === 1 ? 'next' : 'previous',
      );

      if (nextId === null) {
        return;
      }

      const next = selectionForFeature(document, nextId);

      if (next === null) {
        return;
      }

      applySelectionSet([next], next.featureId);
      announceSelection(next);
    },
    [announceSelection, applySelectionSet],
  );

  /** Mueve toda la selección un delta de píxeles (nudge de teclado). */
  const nudgeSelection = useCallback(
    (dxPx: number, dyPx: number): void => {
      const map = mapRef.current;
      const document = documentRef.current;
      const ids = selectionIdsRef.current;
      const container = containerRef.current;

      if (
        map === null ||
        document === null ||
        ids.length === 0 ||
        (dxPx === 0 && dyPx === 0)
      ) {
        return;
      }

      const center = map.getCenter();
      const result = nudgeSelectionInDocument(
        document,
        ids,
        { x: dxPx, y: dyPx },
        {
          center: [center.lng, center.lat],
          zoom: map.getZoom(),
          width: Math.max(1, container?.clientWidth ?? 1),
          height: Math.max(1, container?.clientHeight ?? 1),
        },
      );

      if (!result.ok || result.value.document === document) {
        return;
      }

      applyDocument(result.value.document, { history: false });

      const burst = nudgeBurstRef.current;

      burst.dirty = true;

      if (burst.timer !== null) {
        clearTimeout(burst.timer);
      }

      burst.timer = setTimeout(() => {
        flushNudgeBurst();
      }, MAP_EDITOR_NUDGE_BURST_MS);
    },
    [applyDocument, flushNudgeBurst],
  );

  /** Crea, edita o quita la etiqueta de un elemento con historial. */
  const setFeatureLabel = useCallback(
    (featureId: string, label: MapLabel | null): void => {
      const document = documentRef.current;

      if (document === null) {
        return;
      }

      const feature = document.features.find((entry) => entry.id === featureId);

      if (feature === undefined) {
        return;
      }

      const hadLabel = feature.label !== undefined;
      const result =
        label === null
          ? removeFeatureLabel(document, featureId)
          : setFeatureLabelOperation(document, featureId, label);

      if (!result.ok) {
        announce(messagesRef.current.maps.editor.errors.feature);

        return;
      }

      if (result.value.document === document) {
        return;
      }

      flushStyleBurst();
      applyDocument(result.value.document);

      if (!hadLabel && label !== null) {
        announce(messagesRef.current.maps.editor.label.announcedAdded);

        return;
      }

      if (hadLabel && label === null) {
        announce(messagesRef.current.maps.editor.label.announcedRemoved);
      }
    },
    [announce, applyDocument, flushStyleBurst],
  );

  /** Sustituye las coordenadas de un punto (editor de F5). */
  const setFeatureCoordinates = useCallback(
    (featureId: string, position: MapPosition): void => {
      const document = documentRef.current;

      if (document === null) {
        return;
      }

      const result = editPointCoordinatesInDocument(
        document,
        featureId,
        position,
      );

      if (!result.ok) {
        announce(messagesRef.current.maps.editor.errors.feature);

        return;
      }

      if (result.value.document === document) {
        return;
      }

      flushStyleBurst();
      applyDocument(result.value.document);
    },
    [announce, applyDocument, flushStyleBurst],
  );

  /** Muestra u oculta las etiquetas sin tocar el documento. */
  const setLabelsVisible = useCallback(
    (visible: boolean): void => {
      if (visible === labelsVisible) {
        return;
      }

      setLabelsVisibleState(visible);
      announce(
        visible
          ? messagesRef.current.maps.editor.cartography.announcedLabelsOn
          : messagesRef.current.maps.editor.cartography.announcedLabelsOff,
      );
    },
    [announce, labelsVisible],
  );

  /** Activa o desactiva el ajuste y su indicador. */
  const setSnapEnabled = useCallback(
    (enabled: boolean): void => {
      if (enabled === snapEnabledRef.current) {
        return;
      }

      snapEnabledRef.current = enabled;
      setSnapEnabledState(enabled);
      configureDrawStyles();

      if (!enabled) {
        clearSnapVisuals();
      }

      announce(
        enabled
          ? messagesRef.current.maps.editor.cartography.announcedSnapOn
          : messagesRef.current.maps.editor.cartography.announcedSnapOff,
      );
    },
    [announce, clearSnapVisuals, configureDrawStyles],
  );

  const toggleSnap = useCallback((): void => {
    setSnapEnabled(!snapEnabledRef.current);
  }, [setSnapEnabled]);

  const deleteSelected = useCallback((): void => {
    const current = selectionRef.current;
    const document = documentRef.current;
    const ids = selectionIdsRef.current;

    if (current === null || document === null || ids.length === 0) {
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

    const result =
      ids.length === 1
        ? removeFeature(document, current.featureId)
        : removeFeatures(document, ids);

    if (!result.ok) {
      announce(messagesRef.current.maps.editor.errors.feature);

      return;
    }

    applySelectionSet([], null);
    applyDocument(result.value.document);

    if (ids.length === 1) {
      announce(messagesRef.current.maps.editor.properties.announcedRemoved);

      return;
    }

    announce(
      messagesRef.current.maps.editor.announcedMultiRemoved(
        formatsRef.current.plural(
          ids.length,
          messagesRef.current.maps.editor.properties.items,
        ),
      ),
    );
  }, [announce, applyDocument, applySelectionSet, flushStyleBurst]);

  const duplicateSelected = useCallback((): void => {
    const current = selectionRef.current;
    const document = documentRef.current;
    const ids = selectionIdsRef.current;

    if (current === null || document === null || ids.length === 0) {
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

    if (ids.length === 1) {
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

      return;
    }

    const result = duplicateFeatures(document, ids, createEditorId);

    if (!result.ok) {
      announce(messagesRef.current.maps.editor.errors.feature);

      return;
    }

    applyDocument(result.value.document);

    const copies = result.value.features;
    const copyIds = copies.map((feature) => feature.id);
    const selections = selectionsForFeatures(result.value.document, copyIds);
    const primary = selections[selections.length - 1] ?? null;

    if (primary !== null) {
      applySelectionSet(selections, primary.featureId);
    }

    announce(
      messagesRef.current.maps.editor.announcedMultiDuplicated(
        formatsRef.current.plural(
          copies.length,
          messagesRef.current.maps.editor.properties.items,
        ),
      ),
    );
  }, [
    announce,
    applyDocument,
    applySelection,
    applySelectionSet,
    flushStyleBurst,
  ]);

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

      if (
        selectionIdsRef.current.length > 0 &&
        selectionRef.current?.layerId === layerId
      ) {
        const selections = selectionsForFeatures(
          result.value.document,
          selectionIdsRef.current,
        );

        applySelectionSet(selections, selectionRef.current.featureId);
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
      applySelectionSet,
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
      options?: MapEditorExportOptions | undefined,
    ): Promise<MapEditorExportOutcome> => {
      commitOrCancelDraft();
      clearMeasureSilently();

      const map = mapRef.current;
      const document = documentRef.current;

      if (map === null || document === null) {
        return 'error';
      }

      const editorMessages = messagesRef.current.maps.editor;
      const visible = mapEditorVisibleLayerIds(document);
      const resolved = resolveMapExportOptions(options);

      if (visible.length === 0) {
        failExport(editorMessages.export.hiddenNote);

        return 'error';
      }

      setExportStatus('exporting');
      setExportError(null);

      try {
        const palette = paletteRef.current;
        const style = styleRef.current;
        const background = style.background;
        const backgroundDataUrl = backgroundDataUrlRef.current;
        const svgBackground =
          background !== null &&
          background.opacity > 0 &&
          backgroundDataUrl !== null
            ? {
                dataUrl: backgroundDataUrl,
                bounds: background.bounds,
                opacity: background.opacity,
              }
            : null;
        // La extensión completa solo cuenta el fondo si se va a pintar.
        const exportStyle: MapStyle =
          svgBackground === null ? { ...style, background: null } : style;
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
            exportStyle,
            palette,
            viewport,
            {
              extent: resolved.extent,
              includeLabels: resolved.includeLabels,
              includeScaleBar: resolved.includeScaleBar,
              includeLegend: resolved.includeLegend,
              backgroundDataUrl: svgBackground?.dataUrl ?? null,
              background:
                svgBackground === null
                  ? null
                  : {
                      bounds: svgBackground.bounds,
                      opacity: svgBackground.opacity,
                    },
              locale: formatsRef.current.locale,
              legendRoleLabels: editorMessages.style.roles,
            },
          );

          if (!result.ok) {
            failExport(editorMessages.export.tooLarge);

            return 'error';
          }

          if (result.backgroundOmitted) {
            notify('info', MAP_BACKGROUND_ANNOUNCEMENTS.svgOmitted);
          }

          content = new TextEncoder().encode(result.svg);
        } else {
          const container = containerRef.current;
          const center = map.getCenter();
          const plan = buildPngPlan(
            document,
            visible,
            exportStyle,
            palette,
            {
              center: [center.lng, center.lat],
              zoom: map.getZoom(),
              bearing: 0,
              pitch: 0,
            },
            Math.max(1, container?.clientWidth ?? 960),
            Math.max(1, container?.clientHeight ?? 540),
            resolved.extent,
            svgBackground,
          );
          const overlay = buildSvgExport(
            document,
            visible,
            exportStyle,
            palette,
            {
              center: plan.camera.center,
              zoom: plan.camera.zoom,
              width: plan.width,
              height: plan.height,
            },
            {
              extent: 'current',
              includeLabels: resolved.includeLabels,
              includeScaleBar: resolved.includeScaleBar,
              includeLegend: resolved.includeLegend,
              locale: formatsRef.current.locale,
              legendRoleLabels: editorMessages.style.roles,
              overlayOnly: true,
            },
          );

          if (!overlay.ok) {
            failExport(editorMessages.export.tooLarge);

            return 'error';
          }

          content = await captureMapComposite(plan, overlay.svg);

          if (content.byteLength > MAP_EXPORT_MAX_BYTES.png) {
            failExport(editorMessages.export.tooLarge);

            return 'error';
          }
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
    [clearMeasureSilently, commitOrCancelDraft, failExport, notify],
  );

  const importGeoJson = useCallback(
    async (layerId?: string): Promise<void> => {
      commitOrCancelDraft();
      clearMeasureSilently();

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

        // §10.4: el parser aplana los `Multi*`; se avisa del recuento aplanado
        // sin cambiar el mensaje de éxito, que ya usa el total final.
        if (result.data.flattened > 0) {
          notify(
            'success',
            editorMessages.import.flattened(
              formatsRef.current.plural(
                result.data.flattened,
                editorMessages.import.flattenedItems,
              ),
            ),
          );
        }
      } catch {
        failImport(editorMessages.import.errors.unknown);
      }
    },
    [
      applyDocument,
      applySelection,
      clearMeasureSilently,
      commitOrCancelDraft,
      notify,
    ],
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

        if (detail.document === null || detail.document.version !== 3) {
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
        clearMeasureSilently();
        void syncBackground();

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
          // Sin capa válida no queda Medir activo: el selector no debe seguir
          // montado cuando el flujo termina en Seleccionar.
          clearMeasureSilently(false);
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
      clearMeasureSilently,
      configureDrawStyles,
      fitToDocument,
      refreshRender,
      syncBackground,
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
      clearMeasureSilently();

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
    [clearMeasureSilently, commitOrCancelDraft, notify],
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

  /** Selecciona o alterna con `Shift` + clic (multiselección de una capa). */
  const handleShiftSelect = useCallback(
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
        return;
      }

      if (activeLayerIdRef.current !== hit.layerId) {
        const layer = document.layers.find((entry) => entry.id === hit.layerId);

        if (layer !== undefined) {
          activateLayerForSelection(layer);
        }

        applySelectionSet([hit], hit.featureId);
        announce(
          messagesRef.current.maps.editor.features.selectionReset(
            hit.layerName,
          ),
        );

        return;
      }

      toggleFeatureInSelection(hit.featureId);
    },
    [
      activateLayerForSelection,
      announce,
      applySelectionSet,
      toggleFeatureInSelection,
    ],
  );

  /** Añade un punto en el centro del lienzo (`Intro` con la herramienta Punto). */
  const addPointAtCenter = useCallback((): void => {
    const map = mapRef.current;
    const document = documentRef.current;
    const layer = activeLayerRef.current;

    if (
      map === null ||
      document === null ||
      layer === null ||
      layer.locked ||
      !layer.visible ||
      layer.kind !== 'point'
    ) {
      return;
    }

    const center = map.getCenter();
    const result = addFeature(document, {
      id: createEditorId(),
      layerId: layer.id,
      geometry: {
        type: 'Point',
        coordinates: [roundCoordinate(center.lng), roundCoordinate(center.lat)],
      },
    });

    if (!result.ok) {
      announce(messagesRef.current.maps.editor.errors.feature);

      return;
    }

    flushStyleBurst();
    applyDocument(result.value.document);

    const selection = selectionForFeature(
      result.value.document,
      result.value.feature.id,
    );

    if (selection !== null) {
      applySelectionSet([selection], selection.featureId);
      announceSelection(selection);
    }

    map.getCanvasContainer().focus({ preventScroll: true });
  }, [
    announce,
    announceSelection,
    applyDocument,
    applySelectionSet,
    flushStyleBurst,
  ]);

  /** Repinta la marquesina en el siguiente frame. */
  const scheduleMarqueePaint = useCallback((): void => {
    if (marqueeFrameRef.current !== null) {
      return;
    }

    marqueeFrameRef.current = requestAnimationFrame(() => {
      marqueeFrameRef.current = null;
      refreshOverlaysRef.current();
    });
  }, []);

  /** Coordenadas locales de un ratón respecto al contenedor del lienzo. */
  const eventPoint = useCallback(
    (event: MouseEvent): MapEditorScreenPoint | null => {
      const container = containerRef.current;

      if (container === null) {
        return null;
      }

      const rect = container.getBoundingClientRect();

      return {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
    },
    [],
  );

  /** Fin común de la marquesina: selecciona lo que intersecta. */
  const finishMarquee = useCallback(
    (cancel: boolean): void => {
      const map = mapRef.current;
      const marquee = marqueeRef.current;

      if (map === null || !marquee.active) {
        return;
      }

      const rect = marquee.rect;

      marqueeRef.current = { active: false, start: null, rect: null };
      map.dragPan.enable();
      map.getCanvas().style.cursor = '';
      refreshOverlaysRef.current();

      if (cancel || rect === null) {
        return;
      }

      const start = marquee.start;

      if (Math.abs(rect.x2 - rect.x1) < 2 || Math.abs(rect.y2 - rect.y1) < 2) {
        // `Shift` sin arrastre: es un clic de multiselección; se resuelve aquí
        // para que Terra Draw no lo procese antes como una selección simple.
        if (start !== null) {
          handleShiftSelect(start);
        }

        return;
      }

      const document = documentRef.current;
      const layerId = activeLayerIdRef.current;

      if (document === null || layerId === null) {
        return;
      }

      const ids = featuresInBox(document, layerId, rect, (position) => {
        const projected = map.project([position[0], position[1]]);

        return { x: projected.x, y: projected.y };
      });
      const selections = selectionsForFeatures(document, ids);
      const primary = selections[selections.length - 1] ?? null;

      applySelectionSet(selections, primary?.featureId ?? null);

      if (primary === null) {
        announce(
          messagesRef.current.maps.editor.properties.announcedDeselected,
        );

        return;
      }

      announce(
        formatsRef.current.plural(
          selections.length,
          messagesRef.current.maps.editor.toolState.selected,
        ),
      );
    },
    [announce, applySelectionSet, handleShiftSelect],
  );

  /**
   * Inicia la marquesina con `Shift` + arrastrar desde el lienzo.
   *
   * Se engancha a `pointerdown` (no a `mousedown`) y corta la propagación para
   * que Terra Draw no reciba el gesto: su `pointerup` resolvería un
   * `Shift`+clic como selección simple y borraría la multiselección antes de
   * que este hook la aplique.
   */
  const startMarquee = useCallback(
    (event: PointerEvent): boolean => {
      const map = mapRef.current;
      const target = event.target;

      if (
        map === null ||
        event.button !== 0 ||
        !event.shiftKey ||
        toolRef.current !== 'select' ||
        marqueeRef.current.active
      ) {
        return false;
      }

      if (
        target instanceof Element &&
        target.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"]',
        ) !== null
      ) {
        return false;
      }

      const point = eventPoint(event);

      if (point === null) {
        return false;
      }

      event.preventDefault();
      event.stopPropagation();
      map.getCanvasContainer().focus({ preventScroll: true });

      marqueeRef.current = {
        active: true,
        start: point,
        rect: { x1: point.x, y1: point.y, x2: point.x, y2: point.y },
      };
      map.dragPan.disable();
      map.getCanvas().style.cursor = 'crosshair';
      scheduleMarqueePaint();

      return true;
    },
    [eventPoint, scheduleMarqueePaint],
  );

  /** Actualiza el rectángulo de la marquesina mientras se arrastra. */
  const moveMarquee = useCallback(
    (event: PointerEvent): void => {
      const marquee = marqueeRef.current;
      const start = marquee.start;

      if (!marquee.active || start === null) {
        return;
      }

      const point = eventPoint(event);

      if (point === null) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      marquee.rect = {
        x1: start.x,
        y1: start.y,
        x2: point.x,
        y2: point.y,
      };
      scheduleMarqueePaint();
    },
    [eventPoint, scheduleMarqueePaint],
  );

  /** Cierra la marquesina y selecciona; `Esc` la cancela sin tocar la selección. */
  const endMarquee = useCallback(
    (event: PointerEvent): void => {
      if (!marqueeRef.current.active) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 100);
      finishMarquee(false);
    },
    [finishMarquee],
  );

  const handleMapClick = useCallback(
    (event: MapMouseEvent): void => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false;

        return;
      }

      if (toolRef.current === 'measure') {
        addMeasurePoint([event.lngLat.lng, event.lngLat.lat]);

        return;
      }

      if (toolRef.current !== 'select') {
        return;
      }

      const original = event.originalEvent as MouseEvent | undefined;

      if (original?.shiftKey === true) {
        handleShiftSelect(event.point);

        return;
      }

      selectFeatureAt(event.point);
    },
    [addMeasurePoint, handleShiftSelect, selectFeatureAt],
  );

  /** Punto elástico de la medida bajo el puntero, agrupado en rAF. */
  const handleMapMouseMove = useCallback((event: MapMouseEvent): void => {
    if (toolRef.current !== 'measure' || measureFinishedRef.current) {
      return;
    }

    measureHoverRef.current = [event.lngLat.lng, event.lngLat.lat];

    if (measureFrameRef.current !== null) {
      return;
    }

    measureFrameRef.current = requestAnimationFrame(() => {
      measureFrameRef.current = null;
      refreshOverlaysRef.current();
    });
  }, []);

  const handleTerraFinish = useCallback(
    (id: string | number, context: { mode: string; action: string }): void => {
      const draw = drawRef.current;

      if (draw === null) {
        return;
      }

      clearSnapVisuals();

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
    [announce, applyDocument, clearSnapVisuals, flushSelectedGeometry],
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

  /** Contexto y comando del atajo para un evento real del DOM. */
  const resolveShortcutForEvent = useCallback(
    (event: KeyboardEvent): MapEditorCommand | null => {
      const container = containerRef.current;
      const target = event.target;

      if (
        target instanceof Element &&
        target.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"]',
        ) !== null
      ) {
        return null;
      }

      return resolveMapEditorShortcut(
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
          hasSelection: selectionIdsRef.current.length > 0,
          tool: toolRef.current,
          measureActive: toolRef.current === 'measure',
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
    },
    [],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent): void => {
      const command = resolveShortcutForEvent(event);

      if (command === null) {
        return;
      }

      event.preventDefault();

      const run = (value: MapEditorCommand): void => {
        const step = event.shiftKey ? 10 : 1;

        switch (value) {
          case 'select':
          case 'point':
          case 'linestring':
          case 'polygon':
          case 'rectangle':
          case 'circle':
            setTool(value);
            break;
          case 'measure':
            if (toolRef.current === 'measure') {
              announce(messagesRef.current.maps.editor.measure.announcedOff);
              setTool('select');
            } else if (canUseTool('measure')) {
              setTool('measure');
            }
            break;
          case 'toggle-snap':
            toggleSnap();
            break;
          case 'previous-feature':
            selectNextFeature(-1);
            break;
          case 'next-feature':
            selectNextFeature(1);
            break;
          case 'nudge-up':
            nudgeSelection(0, -step);
            break;
          case 'nudge-down':
            nudgeSelection(0, step);
            break;
          case 'nudge-left':
            nudgeSelection(-step, 0);
            break;
          case 'nudge-right':
            nudgeSelection(step, 0);
            break;
          case 'add-point':
            addPointAtCenter();
            break;
          case 'finish-measure':
            finishMeasure();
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

            if (toolRef.current === 'measure') {
              clearMeasure();

              return;
            }

            if (marqueeRef.current.active) {
              finishMarquee(true);

              return;
            }

            if (draw !== null && draw.getModeState() === 'drawing') {
              cancelDraft({ announce: true });

              return;
            }

            if (selectionIdsRef.current.length > 0) {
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
      addPointAtCenter,
      announce,
      cancelDraft,
      canUseTool,
      clearMeasure,
      deleteSelected,
      deselect,
      finishDraft,
      finishMarquee,
      finishMeasure,
      fit,
      nudgeSelection,
      redo,
      resolveShortcutForEvent,
      saveNow,
      selectNextFeature,
      setTool,
      toggleSnap,
      undo,
      zoomIn,
      zoomOut,
    ],
  );

  /**
   * Intercepta en captura las flechas y `[`/`]`.
   *
   * MapLibre escucha las flechas en el contenedor del lienzo y panearía antes
   * de que llegue el manejador de burbuja. Con captura se decide primero: con
   * selección mueve el elemento, sin selección deja el evento a MapLibre.
   */
  const handleCaptureKeyDown = useCallback(
    (event: KeyboardEvent): void => {
      const command = resolveShortcutForEvent(event);

      if (
        command === null ||
        (!command.startsWith('nudge-') &&
          command !== 'previous-feature' &&
          command !== 'next-feature')
      ) {
        return;
      }

      event.stopImmediatePropagation();
      handleKeyDown(event);
    },
    [handleKeyDown, resolveShortcutForEvent],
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
    let marqueeDownHandler: ((event: PointerEvent) => void) | null = null;
    let marqueeMoveHandler: ((event: PointerEvent) => void) | null = null;
    let marqueeUpHandler: ((event: PointerEvent) => void) | null = null;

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

        for (const update of mapEditorOverlayPaintUpdates(paletteRef.current)) {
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
      scheduleLabels();
    };

    const handleMoveEnd = (): void => {
      if (disposed || map === null) {
        return;
      }

      setZoom(map.getZoom());
      invalidateSnapCache();
      scheduleLabels();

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
          [MAP_EDITOR_MARQUEE_SOURCE_ID]: {
            type: 'geojson',
            data: mapEditorMarqueeCollection(null, (point) => [
              point.x,
              point.y,
            ]),
          },
          [MAP_EDITOR_MEASURE_SOURCE_ID]: {
            type: 'geojson',
            data: mapEditorMeasureCollection([]),
          },
        },
        layers: [
          ...spec.layers,
          ...mapEditorMeasureLayers(paletteRef.current),
          ...mapEditorMarqueeLayers(paletteRef.current),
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
      currentMap.on(
        'mousemove',
        handleMapMouseMove as (event: MapMouseEvent) => void,
      );
      currentMap.on('dblclick', () => {
        if (toolRef.current === 'measure') {
          finishMeasure();
        }
      });
      currentMap.on('zoom', () => {
        if (!disposed) {
          setZoom(currentMap.getZoom());
          scheduleLabels();
        }
      });
      currentMap.on('move', () => {
        if (!disposed) {
          scheduleLabels();
        }
      });
      currentMap.on('moveend', handleMoveEnd);
      currentMap.on('mouseout', clearSnapVisuals);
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

      // Marquesina: captura de puntero en el contenedor. Terra Draw escucha
      // `pointerdown`/`pointerup` en el lienzo; cortar la propagación evita que
      // interprete el `Shift`+clic como una selección simple.
      const handleMarqueePointerDown = (event: PointerEvent): void => {
        if (!startMarquee(event)) {
          return;
        }

        window.addEventListener('pointermove', moveMarquee, true);
        window.addEventListener('pointerup', handleMarqueePointerUp, true);
      };
      const handleMarqueePointerUp = (event: PointerEvent): void => {
        window.removeEventListener('pointermove', moveMarquee, true);
        window.removeEventListener('pointerup', handleMarqueePointerUp, true);
        endMarquee(event);
      };

      canvasContainerElement.addEventListener(
        'pointerdown',
        handleMarqueePointerDown,
        true,
      );

      marqueeDownHandler = handleMarqueePointerDown;
      marqueeMoveHandler = moveMarquee;
      marqueeUpHandler = handleMarqueePointerUp;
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
      document.addEventListener('keydown', handleCaptureKeyDown, true);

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
          const snapping = snapEnabledRef.current
            ? createSnapping()
            : undefined;

          draw = new TerraDraw({
            adapter,
            modes: [
              new TerraDrawPointMode({
                styles: stylesFor('point'),
                snapping,
                showSnappingPoint: snapEnabledRef.current,
              } as unknown as ConstructorParameters<
                typeof TerraDrawPointMode
              >[0]),
              new TerraDrawLineStringMode({
                styles: stylesFor('linestring'),
                snapping: snapping as never,
                showSnappingPoint: snapEnabledRef.current,
              } as unknown as ConstructorParameters<
                typeof TerraDrawLineStringMode
              >[0]),
              new TerraDrawPolygonMode({
                styles: stylesFor('polygon'),
                snapping: snapping as never,
                showSnappingPoint: snapEnabledRef.current,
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
                snapping: snapping as never,
                showSnappingPoint: snapEnabledRef.current,
              } as unknown as ConstructorParameters<
                typeof TerraDrawCircleMode
              >[0]),
              new TerraDrawRenderMode({
                modeName: 'measure',
                styles: {},
              }),
              new TerraDrawSelectMode({
                styles: stylesFor('select'),
                flags: mapEditorSelectFlags(snapping),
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
          scheduleLabels();
          void syncBackground();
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
      backgroundGenerationRef.current += 1;
      releaseBackgroundResources();
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keydown', handleCaptureKeyDown, true);

      if (map !== null) {
        map
          .getCanvas()
          .removeEventListener('webglcontextlost', handleContextLost);
        map.off('click', handleMapClick as (event: MapMouseEvent) => void);
        map.off(
          'mousemove',
          handleMapMouseMove as (event: MapMouseEvent) => void,
        );
        map.off('moveend', handleMoveEnd);
        map.off('mouseout', clearSnapVisuals);
      }

      if (canvasContainer !== null && canvasFocusHandler !== null) {
        canvasContainer.removeEventListener('pointerdown', canvasFocusHandler);
      }

      if (canvasContainer !== null && marqueeDownHandler !== null) {
        canvasContainer.removeEventListener(
          'pointerdown',
          marqueeDownHandler,
          true,
        );
      }

      if (marqueeMoveHandler !== null) {
        window.removeEventListener('pointermove', marqueeMoveHandler, true);
      }

      if (marqueeUpHandler !== null) {
        window.removeEventListener('pointerup', marqueeUpHandler, true);
      }

      finishMarquee(true);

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
    clearSnapVisuals,
    configureDrawStyles,
    createSnapping,
    endMarquee,
    engineTick,
    finishMarquee,
    finishMeasure,
    fitToDocument,
    handleCaptureKeyDown,
    handleKeyDown,
    handleMapClick,
    handleMapMouseMove,
    handleTerraChange,
    handleTerraDeselect,
    handleTerraFinish,
    invalidateSnapCache,
    moveMarquee,
    refreshRender,
    releaseBackgroundResources,
    retryToken,
    scheduleLabels,
    scheduleSave,
    startMarquee,
    syncBackground,
  ]);

  // Limpieza de temporizadores y frames fuera del ciclo del motor.
  useEffect(() => {
    const burst = nudgeBurstRef.current;

    return () => {
      if (burst.timer !== null) {
        clearTimeout(burst.timer);
        burst.timer = null;
      }

      for (const frameRef of [
        labelsFrameRef,
        measureFrameRef,
        snapFrameRef,
        marqueeFrameRef,
      ]) {
        if (frameRef.current !== null) {
          cancelAnimationFrame(frameRef.current);
          frameRef.current = null;
        }
      }
    };
  }, []);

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
    toggleFeatureInSelection,
    selectFeatures,
    selectNextFeature,
    nudgeSelection,
    setLabelsVisible,
    importBackground,
    removeBackground,
    setBackgroundOpacity,
    setBackgroundBounds,
    setFeatureLabel,
    setFeatureCoordinates,
    toggleSnap,
    setSnapEnabled,
    clearMeasure,
    finishMeasure,
    setMeasureMode,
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
    selectionIds,
    selectionCount: selectionIds.length,
    save,
    canUndo: historyFlags.canUndo,
    canRedo: historyFlags.canRedo,
    zoom,
    bounds: boundsState,
    announcement,
    alert,
    draftVertices,
    labels,
    labelCount: documentState === null ? 0 : countMapLabels(documentState),
    labelsVisible,
    backgroundStatus,
    background,
    backgroundDataUrl,
    snapEnabled,
    snapIndicator,
    alignmentGuides,
    measure,
    exportStatus,
    exportError,
    importStatus,
    importError,
    thumbnailStatus,
    conflictRevision,
  };

  return { containerRef, state, actions };
}
