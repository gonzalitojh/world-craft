/**
 * Editor raster v4 — vista presentacional (#190, ampliada en #191).
 *
 * No conoce IPC ni WebGL: recibe la cámara, el estado del documento y las
 * acciones de la página. Reutiliza la armazón editorial del visor/editor
 * vectorial y añade la barra de documento, el pie flotante con la cámara y el
 * estado, el papel, la rejilla DOM, el panel de capas y escala, la medida
 * efímera y los estados. La pantalla completa usa el hook compartido de #163.
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

import type { MapAssetSummary } from '../../shared/contracts/map-assets';
import type { MapDetail } from '../../shared/contracts/maps';
import {
  MAP_DOCUMENT_V4_LIMITS,
  normalizeMapV4Text,
  type MapV4LayerId,
  type MapV4Point,
  type MapV4StampKind,
} from '../../shared/maps/document-v4';
import {
  expandBoundsV4,
  operationBoundsV4,
  pointsBoundsV4,
  type MapV4Rect,
} from '../../shared/maps/geometry-v4';
import { scatterMapV4Stamps } from '../../shared/maps/scatter-v4';
import {
  RASTER_SMOOTH_BRUSH_OPACITY,
  RASTER_SMOOTH_BRUSH_SIZE,
  type RasterAreaBrushConfig,
  type RasterBrushConfig,
  type RasterCapacityQuota,
  type RasterEditorActions,
  type RasterEditorState,
  type RasterStrokeMode,
} from '../hooks/use-raster-editor';
import { useFullscreen } from '../hooks/use-fullscreen';
import { useI18n } from '../i18n/provider';
import {
  normalizeRasterScale,
  resolveRasterStampLayerId,
  resolveRasterToolOwnerLayerId,
} from '../raster/layers';
import {
  RASTER_GRID_MAJOR,
  RASTER_GRID_MINOR,
  RASTER_GRID_MIN_SCREEN_GAP,
  RASTER_MAX_SCALE,
  RASTER_WHEEL_STEP,
  documentToScreen,
  fitScale,
  paperRect,
  screenToDocument,
  zoomPercent,
  type RasterCamera,
  type RasterDocumentSize,
  type RasterPoint,
  type RasterViewport,
} from '../raster/camera';
import {
  formatRasterArea,
  formatRasterDistance,
  formatRasterPerimeter,
  measureRasterArea,
  measureRasterDistance,
} from '../raster/measure';
import {
  formatScaleBarValue,
  type MapMeasureNumberFormat,
  type MapMeasureUnits,
} from '../maps/editor/measure';
import { chooseScaleBar } from '../maps/editor/scale-bar';
import { Button } from '../components/button';
import { IconButton } from '../components/icon-button';
import { EditorAlert } from '../components/maps/editor-alert';
import { MapAssetsPanel } from '../components/maps/map-assets-panel';
import { RasterLayersPanel } from '../components/maps/raster-layers-panel';
import {
  AreaBrushIcon,
  EraseIcon,
  ExitFullscreenIcon,
  FitIcon,
  ForestIcon,
  FullscreenIcon,
  GridIcon,
  LabelIcon,
  LineToolIcon,
  MeasureIcon,
  MountainIcon,
  NavigateIcon,
  RedoIcon,
  SaveIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '../components/maps/map-icons';

/** Estado de pantalla del editor raster. */
export type RasterScreenStatus =
  | 'loading'
  | 'ready'
  | 'empty'
  | 'load-error'
  | 'invalid'
  | 'not-found'
  | 'webgl-unsupported'
  | 'lost';

/** Acciones de cámara de la página. */
export interface RasterViewActions {
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
  readonly fit: () => void;
  readonly actualSize: () => void;
  readonly zoomAt: (anchor: RasterPoint, factor: number) => void;
  readonly pan: (deltaX: number, deltaY: number) => void;
  readonly recheck: () => void;
}

export interface MapEditorRasterViewProps {
  readonly detail: MapDetail;
  readonly status: RasterScreenStatus;
  readonly camera: RasterCamera;
  readonly viewport: RasterViewport;
  readonly actions: RasterViewActions;
  readonly documentState: RasterEditorState;
  readonly documentActions: RasterEditorActions;
  /** Indica que la exportación PNG está componiendo la imagen. */
  readonly exportPending: boolean;
  /** Inicia la exportación PNG del documento actual. */
  readonly onExport: () => void;
  /** Banner de conflicto renderizado dentro de la raíz (también fullscreen). */
  readonly conflictBanner?: ReactNode;
  /** Vuelve a mostrar el banner tras «Seguir editando». */
  readonly onResolveConflict: () => void;
  readonly setCanvasRef: (node: HTMLCanvasElement | null) => void;
  /** Overlay Canvas2D de operaciones; se monta sobre el papel y la rejilla. */
  readonly setOperationsCanvasRef: (node: HTMLCanvasElement | null) => void;
  readonly setContainerRef: (node: HTMLDivElement | null) => void;
  readonly onBack: () => void;
}

/** Color de las líneas de la rejilla: contenido de color constante. */
const GRID_MINOR_COLOR = 'rgba(34, 39, 35, 0.16)';
const GRID_MAJOR_COLOR = 'rgba(34, 39, 35, 0.32)';

const PAN_STEP = 40;
const PAN_STEP_LARGE = 160;

/**
 * Damero de la previsualización del borrador, en px de pantalla.
 *
 * Replica el damero de transparencia de la textura del borrador
 * (`paintEraserTexture`, celda de 8 px): celdas alternas con dos opacidades
 * para que la zona a borrar no se confunda con pintura.
 */
const ERASER_PREVIEW_CELL = 8;
const ERASER_PREVIEW_TILE = ERASER_PREVIEW_CELL * 2;
const ERASER_PREVIEW_COLOR = '#b3261e';

/** Capas propietarias de las herramientas fijas, según el catálogo compartido. */
const PATH_TOOL_LAYER_ID = resolveRasterToolOwnerLayerId('path');
const LABEL_TOOL_LAYER_ID = resolveRasterToolOwnerLayerId('label');

/** Herramienta de la brocha de área: reparte sellos o borra lo intersectado. */
type RasterAreaTool = 'paint' | 'erase';

/** Submodo de la herramienta Tierra/Mar: pintar tierra, mar o suavizar. */
type EarthSeaMode = RasterStrokeMode;

/** Submodos de Tierra/Mar en el orden en que los ciclan las flechas. */
const EARTH_SEA_MODES = ['land', 'sea', 'smooth'] as const;

/** Herramienta Tierra/Mar activa; `null` cuando está inactiva. */
interface EarthSeaState {
  readonly mode: EarthSeaMode;
}

/** Siguiente submodo al ciclar con las flechas (derecha/abajo avanzan). */
function cycleEarthSeaMode(
  current: EarthSeaMode,
  direction: 1 | -1,
): EarthSeaMode {
  const index = EARTH_SEA_MODES.indexOf(current);
  const next =
    EARTH_SEA_MODES[
      (index + direction + EARTH_SEA_MODES.length) % EARTH_SEA_MODES.length
    ];

  return next ?? current;
}

/**
 * Configuración inicial de la brocha de área.
 *
 * Atada al contrato v4: densidad en sellos por cada 1 000 px², radio y
 * separación en píxeles del documento, escalas positivas con la máxima nunca
 * menor que la mínima y semilla entera de 32 bits (el reparto la trunca con
 * `>>> 0`).
 */
const AREA_BRUSH_DEFAULTS = Object.freeze({
  stamp: 'forest',
  density: 12,
  radius: 24,
  minScale: 0.6,
  maxScale: 1.4,
  minSeparation: 12,
  seed: 1,
} as const);

/*
 * Límites de la interfaz de la brocha de área.
 *
 * El tamaño de un sello v4 es `radio × escala × 2` y no puede superar 4 096 px:
 * con radio ≤ 256 y escala ≤ 4 el máximo posible es 2 048 px, holgado. La
 * escala mínima se mantiene > 0 y nunca mayor que la máxima porque
 * `scatterMapV4Stamps` rechaza rangos invertidos o no positivos.
 */
const AREA_RADIUS_MIN = 1;
const AREA_RADIUS_MAX = 256;
const AREA_DENSITY_MIN = 0;
const AREA_DENSITY_MAX = 100;
const AREA_SCALE_MIN = 0.1;
const AREA_SCALE_MAX = 4;
const AREA_SEPARATION_MIN = 0;
const AREA_SEPARATION_MAX = 256;
const AREA_SEED_MIN = 0;
const AREA_SEED_MAX = 0xffffffff;

/** Tope de círculos dibujados en la previsualización por rendimiento. */
const AREA_PREVIEW_MAX_STAMPS = 600;

/**
 * Etiquetas provisionales del aviso de capacidad.
 *
 * Esta rebanada no añade copy al catálogo: el texto se deriva de las cuotas
 * compartidas de v4 y se localizará junto con el resto de mensajes de límites.
 */
const CAPACITY_QUOTA_LABELS: Record<RasterCapacityQuota, string> = {
  operations: 'operaciones',
  strokes: 'trazos',
  stamps: 'sellos',
  bytes: 'tamaño',
};

const CAPACITY_WARNING_SUFFIX = 'Te acercas al límite; guardar puede fallar.';
const CAPACITY_FULL_SUFFIX =
  'Límite alcanzado; no se pueden crear más elementos.';

/** Icono de quitado del asset activo: la × no depende de una fuente. */
function ClearAssetIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 5l10 10M15 5L5 15" />
    </svg>
  );
}

/** Icono de capas del conmutador del dock lateral. */
function LayersIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m10 3.2 6.5 3.6L10 10.4 3.5 6.8z" />
      <path d="m4.2 10.2 5.8 3.2 5.8-3.2" />
      <path d="m4.2 13.6 5.8 3.2 5.8-3.2" />
    </svg>
  );
}

/** Icono de controles del conmutador del panel de propiedades. */
function PropertiesIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3.5 6.5h13M3.5 13.5h13" />
      <circle cx="7.5" cy="6.5" r="2" />
      <circle cx="12.5" cy="13.5" r="2" />
    </svg>
  );
}

/** Icono de la biblioteca de assets del rail. */
function AssetsIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2.8" y="5.4" width="11.4" height="9.2" rx="1.2" />
      <circle cx="6.4" cy="8.6" r="1" />
      <path d="m4.4 13.2 2.8-2.8 2 2 1.8-1.8 2 2.2" />
      <path d="M16.2 7.2v6.2a1.4 1.4 0 0 1-1.4 1.4H7.4" />
    </svg>
  );
}

/** Icono de la herramienta Tierra/Mar del rail: una colina sobre dos olas. */
function EarthSeaIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4.2 8.8 7.6 5l2.6 2.6L12 6l3.8 2.8" />
      <path d="M2.8 13c1.3-1 2.5-1 3.8 0s2.5 1 3.8 0 2.5-1 3.8 0 1.4.8 2.2 0" />
      <path d="M2.8 16c1.3-1 2.5-1 3.8 0s2.5 1 3.8 0 2.5-1 3.8 0 1.4.8 2.2 0" />
    </svg>
  );
}

/** Caret del disparador de metadatos de la cabecera compacta. */
function CaretDownIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m6 8 4 4 4-4" />
    </svg>
  );
}

/** Convierte el texto del campo de escala a un número positivo, o `null`. */
function parseScale(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');

  if (trimmed.length === 0) {
    return null;
  }

  const value = Number(trimmed);

  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Normaliza el texto del campo de escala, o `null` si no es válido. */
function normalizeScaleText(raw: string): number | null {
  const parsed = parseScale(raw);

  return parsed === null ? null : normalizeRasterScale(parsed);
}

/**
 * Formatea el tamaño del lienzo en el mapa.
 *
 * Una escala muy pequeña produciría «0 m»; se muestra «< 1 m» para no dar una
 * lectura falsa de tamaño cero.
 */
function formatCanvasSize(
  meters: number,
  format: MapMeasureNumberFormat,
  units: MapMeasureUnits,
): string {
  if (meters > 0 && meters < 1) {
    return `< 1 ${units.m}`;
  }

  return formatScaleBarValue(meters, format, units);
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT')
  );
}

function isInsideDocument(
  point: MapV4Point,
  size: RasterDocumentSize,
): boolean {
  return (
    point.x >= 0 &&
    point.y >= 0 &&
    point.x <= size.width &&
    point.y <= size.height
  );
}

/**
 * Acota un valor al rango indicado.
 *
 * Devuelve `null` para valores no finitos: los setters ignoran el cambio en
 * lugar de propagar `NaN` al reparto de sellos.
 */
function clampAreaValue(
  value: number,
  min: number,
  max: number,
): number | null {
  if (!Number.isFinite(value)) {
    return null;
  }

  return Math.min(max, Math.max(min, value));
}

/**
 * Recorta un rectángulo a los límites del canvas.
 *
 * Replica el recorte del commit de la brocha de área: devuelve `null` si no
 * queda ancho o alto positivos, por ejemplo con un gesto pegado al borde.
 */
function clipAreaToCanvas(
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

interface AreaRangeControlProps {
  /** Identificador del control para los tests (`data-raster-area`). */
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly valueText: string;
  readonly disabled: boolean;
  readonly onChange: (value: number) => void;
}

/** Control deslizante etiquetado de la brocha de área. */
function AreaRangeControl({
  id,
  label,
  value,
  min,
  max,
  step,
  valueText,
  disabled,
  onChange,
}: AreaRangeControlProps) {
  return (
    <label>
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={valueText}
        data-raster-area={id}
        disabled={disabled}
        onChange={(event) => {
          onChange(Number(event.target.value));
        }}
      />
      <span aria-hidden="true">{valueText}</span>
    </label>
  );
}

export function MapEditorRasterView({
  detail,
  status,
  camera,
  viewport,
  actions,
  documentState,
  documentActions,
  exportPending,
  onExport,
  conflictBanner,
  onResolveConflict,
  setCanvasRef,
  setOperationsCanvasRef,
  setContainerRef,
  onBack,
}: MapEditorRasterViewProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.raster;
  const editorMeasure = messages.maps.editor.measure;
  const editorLabel = messages.maps.editor.label;
  const editorScale = messages.maps.editor.scale;
  const {
    document: mapDocument,
    save,
    conflictRevision,
    measure,
    stroke,
    path,
    erase,
    area: areaGesture,
    brush,
    activeLayerId,
    activeLayerStatus,
    capacity,
    announcement,
    alert,
    thumbnail,
  } = documentState;
  const addStrokePoints = documentActions.addStrokePoints;
  const [gridVisible, setGridVisible] = useState(true);
  // Paneles flotantes del editor: las capas arrancan abiertas. Propiedades
  // nace abierto si la medida ya está activa al montar (restaurada desde la
  // página), para que su selector de modo esté disponible.
  const [layersOpen, setLayersOpen] = useState(true);
  const [propertiesOpen, setPropertiesOpen] = useState(() => measure.active);
  // Cajón de la biblioteca de assets dentro del inspector. Nace cerrado: ya no
  // hay una caja permanente sobre el lienzo.
  const [assetsOpen, setAssetsOpen] = useState(false);
  const [metadataOpen, setMetadataOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Borrador del campo de escala. Se conserva al cerrar el popover (Escape o
  // clic fuera) y solo se descarta al confirmar o cancelar explícitamente.
  const [scaleDraft, setScaleDraft] = useState<{
    readonly mapId: string;
    readonly source: number;
    readonly text: string;
  } | null>(null);
  const [scaleAttempted, setScaleAttempted] = useState(false);
  const [localAnnouncement, setLocalAnnouncement] = useState('');
  const [panning, setPanning] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [stampKind, setStampKind] = useState<MapV4StampKind | null>(null);
  const [labelMode, setLabelMode] = useState(false);
  const [labelText, setLabelText] = useState('');
  const [labelError, setLabelError] = useState(false);
  const [eraseMode, setEraseMode] = useState(false);
  const [areaMode, setAreaMode] = useState(false);
  const [areaTool, setAreaTool] = useState<RasterAreaTool>('paint');
  const [areaConfig, setAreaConfig] =
    useState<RasterAreaBrushConfig>(AREA_BRUSH_DEFAULTS);
  // Herramienta Tierra/Mar: un único objeto con el submodo activo, o `null`
  // cuando está inactiva. Tierra y Mar fuerzan la capa terrain/water.
  const [earthSea, setEarthSea] = useState<EarthSeaState | null>(null);
  const [activeAsset, setActiveAsset] = useState<MapAssetSummary | null>(null);
  const [measureCursor, setMeasureCursor] = useState<MapV4Point | null>(null);
  // Posición del puntero relativa a la superficie para el aro del pincel.
  const [brushCursor, setBrushCursor] = useState<RasterPoint | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const fullscreenButtonRef = useRef<HTMLButtonElement | null>(null);
  const metadataButtonRef = useRef<HTMLButtonElement | null>(null);
  const shortcutsButtonRef = useRef<HTMLButtonElement | null>(null);
  const labelInputRef = useRef<HTMLInputElement | null>(null);
  const panOriginRef = useRef<RasterPoint | null>(null);
  const strokePointerRef = useRef<number | null>(null);
  const erasePointerRef = useRef<number | null>(null);
  const areaPointerRef = useRef<number | null>(null);
  const stampPreviousLayerRef = useRef<MapV4LayerId | null>(null);
  const labelPreviousLayerRef = useRef<MapV4LayerId | null>(null);
  const areaPreviousLayerRef = useRef<MapV4LayerId | null>(null);
  // Capa previa a Tierra/Mar y última capa forzada por Tierra/Mar: la forzada
  // se conserva al pasar a Suavizar para poder restaurar al salir.
  const earthSeaPreviousLayerRef = useRef<MapV4LayerId | null>(null);
  const earthSeaForcedLayerRef = useRef<MapV4LayerId | null>(null);
  // Configuración del pincel antes de Suavizar, para restaurarla al salir.
  const smoothBrushRef = useRef<RasterBrushConfig | null>(null);
  const strokeQueueRef = useRef<MapV4Point[]>([]);
  const strokeFrameRef = useRef<number | null>(null);
  const helpId = useId();
  const summaryId = useId();
  const actualSizeHintId = useId();
  const saveConflictHintId = useId();
  const labelErrorId = useId();
  const areaLayerHintId = useId();
  const earthSeaLayerHintId = useId();
  const layersPanelId = useId();
  const propertiesPanelId = useId();
  const propertiesTitleId = useId();
  const assetsDrawerId = useId();
  const metadataPanelId = useId();
  const shortcutsPanelId = useId();
  const scaleInputId = useId();
  const scaleHelpId = useId();
  const scaleErrorId = useId();
  // El id de `useId` puede traer caracteres que no son válidos en una
  // referencia `url(#…)`; se sanea para usarlo como id del patrón del damero.
  const erasePatternId = `erase-checker-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const ready = status === 'ready' || status === 'empty';
  const size: RasterDocumentSize = mapDocument.canvas;
  const metersPerPixel = mapDocument.canvas.metersPerPixel;
  const widthLabel = formats.formatNumber(size.width);
  const heightLabel = formats.formatNumber(size.height);
  const sizePlain = `${widthLabel} × ${heightLabel}`;
  const sizeLabel = copy.status.size(widthLabel, heightLabel);
  const title = detail.name.length > 0 ? detail.name : copy.titleFallback;
  const fit = fitScale(size, viewport);
  const minZoom = fit;
  const maxZoom = RASTER_MAX_SCALE;
  const atMin = camera.scale <= minZoom + 1e-6;
  const atMax = camera.scale >= maxZoom - 1e-6;
  const movable = ready;
  const measureActive = measure.active;

  const scaleUnits = editorMeasure.unit;
  const scaleDraftActive =
    scaleDraft !== null &&
    scaleDraft.mapId === detail.id &&
    scaleDraft.source === metersPerPixel;
  const scaleText = scaleDraftActive ? scaleDraft.text : String(metersPerPixel);
  const normalizedScale = normalizeScaleText(scaleText);
  const scaleError =
    scaleAttempted && scaleDraftActive && normalizedScale === null
      ? copy.scale.invalid
      : null;
  const widthSize = formatCanvasSize(
    size.width * metersPerPixel,
    formats.formatNumber,
    scaleUnits,
  );
  const heightSize = formatCanvasSize(
    size.height * metersPerPixel,
    formats.formatNumber,
    scaleUnits,
  );
  const scaleSizeSummary = copy.scale.summary(
    copy.scale.sizeValue(widthSize, heightSize),
  );

  const commitScale = (): void => {
    setScaleAttempted(true);

    if (normalizedScale === null) {
      return;
    }

    setScaleAttempted(false);
    setScaleDraft(null);
    documentActions.setMetersPerPixel(normalizedScale);
  };

  const cancelScale = (): void => {
    setScaleAttempted(false);
    setScaleDraft(null);
  };

  const distance = measureRasterDistance(measure.points, metersPerPixel);
  const area = measureRasterArea(measure.points, metersPerPixel);
  const distanceLabel = formatRasterDistance(
    distance,
    formats.formatNumber,
    editorMeasure.unit,
  );
  const areaLabel = formatRasterArea(
    area,
    formats.formatNumber,
    editorMeasure.unit,
  );
  const perimeterLabel = formatRasterPerimeter(
    area,
    formats.formatNumber,
    editorMeasure.unit,
  );
  const pointCountLabel = formats.plural(
    measure.points.length,
    editorMeasure.points,
  );
  const measureReadout =
    measure.mode === 'distance'
      ? measure.points.length >= 2
        ? copy.status.measure.distance(distanceLabel)
        : pointCountLabel
      : measure.points.length >= 3
        ? copy.status.measure.area(areaLabel, perimeterLabel)
        : pointCountLabel;
  const measureScreenPoints = measure.points.map((point) =>
    documentToScreen(camera, viewport, point),
  );
  const measurePolyline = measureScreenPoints
    .map((point) => `${point.x},${point.y}`)
    .join(' ');
  const strokeScreenPoints = stroke.points.map((point) =>
    documentToScreen(camera, viewport, point),
  );
  const strokePolyline = strokeScreenPoints
    .map((point) => `${point.x},${point.y}`)
    .join(' ');
  const previewBrush = stroke.brush ?? brush;
  const strokeRadius = (previewBrush.size * camera.scale) / 2;
  const strokeWidth = previewBrush.size * camera.scale;
  // El trazo suave no se previsualiza aquí: lo dibuja el overlay de operaciones
  // con los parámetros que el hook capturó al iniciar el gesto.
  const strokeVisible =
    stroke.active && strokeScreenPoints.length > 0 && stroke.mode !== 'smooth';
  const strokeDot =
    strokeScreenPoints.length === 1 ? strokeScreenPoints[0] : undefined;
  const pathActive = path.active;
  const earthSeaMode = earthSea?.mode ?? null;
  const earthSeaActive = earthSea !== null;
  const earthSeaSmooth = earthSeaMode === 'smooth';
  const earthSeaModeLabels: Record<EarthSeaMode, string> = {
    land: copy.earthSea.land,
    sea: copy.earthSea.sea,
    smooth: copy.earthSea.smooth,
  };
  // Modo neutro del rail: ninguna herramienta de dibujo (ni la medida) activa.
  const navigateActive =
    stampKind === null &&
    !areaMode &&
    !pathActive &&
    !eraseMode &&
    !labelMode &&
    earthSea === null &&
    !measureActive;
  // Herramienta activa derivada del estado existente: el inspector contextual
  // no guarda una copia propia, solo decide qué controles ya existentes monta.
  const activeTool =
    stampKind ??
    (areaMode
      ? 'area'
      : pathActive
        ? 'path'
        : eraseMode
          ? 'erase'
          : labelMode
            ? 'label'
            : earthSeaActive
              ? 'earth-sea'
              : measureActive
                ? 'measure'
                : 'navigate');
  const activeToolLabel =
    activeTool === 'area'
      ? copy.area.toggle
      : activeTool === 'path'
        ? messages.maps.editor.toolbar.line
        : activeTool === 'erase'
          ? copy.toolbar.erase
          : activeTool === 'label'
            ? editorLabel.title
            : activeTool === 'earth-sea'
              ? copy.earthSea.toggle
              : activeTool === 'measure'
                ? copy.toolbar.measure
                : activeTool === 'forest'
                  ? copy.toolbar.forest
                  : activeTool === 'mountain'
                    ? copy.toolbar.mountain
                    : copy.toolbar.navigate;
  // Cursor circular del pincel: solo presentación, no toca documento ni
  // historial. Se oculta con las herramientas sin pincel propio (navegar,
  // medir) y mientras se panea; el diámetro depende del tamaño del pincel y
  // del zoom, así que se recalcula en cada render.
  const brushCursorEnabled =
    activeTool !== 'navigate' && activeTool !== 'measure';
  const brushCursorRadius = (previewBrush.size * camera.scale) / 2;
  const brushCursorPosition =
    brushCursorEnabled && !panning ? brushCursor : null;
  // El pincel libre sigue disponible en el modo neutro y lo usan Línea,
  // Borrar trazos y Etiqueta. Medir y Área tienen sus propios parámetros.
  const brushInspectorVisible =
    activeTool === 'navigate' ||
    activeTool === 'path' ||
    activeTool === 'erase' ||
    activeTool === 'label' ||
    (earthSeaActive && !earthSeaSmooth);
  const brushColorVisible =
    activeTool === 'navigate' ||
    activeTool === 'path' ||
    activeTool === 'label' ||
    activeTool === 'earth-sea';
  const brushOpacityVisible = activeTool === 'navigate';
  const pathScreenPoints = path.points.map((point) =>
    documentToScreen(camera, viewport, point),
  );
  const pathPolyline = pathScreenPoints
    .map((point) => `${point.x},${point.y}`)
    .join(' ');
  const pathColor = path.color ?? brush.color;
  const pathWidth = (path.width ?? brush.size) * camera.scale;
  const eraseScreenPoints = erase.points.map((point) =>
    documentToScreen(camera, viewport, point),
  );
  const erasePolyline = eraseScreenPoints
    .map((point) => `${point.x},${point.y}`)
    .join(' ');
  const eraseWidth = brush.size * camera.scale;
  const eraseRadius = Math.max(1, eraseWidth / 2);
  // Zona a borrar acumulada por el gesto: la caja de cada operación
  // intersectada en coordenadas de pantalla, rellena con el damero.
  const erasePreviewRects = erase.operations.map((operation) => {
    const bounds = operationBoundsV4(operation);
    const topLeft = documentToScreen(camera, viewport, {
      x: bounds.x,
      y: bounds.y,
    });
    const bottomRight = documentToScreen(camera, viewport, {
      x: bounds.x + bounds.width,
      y: bounds.y + bounds.height,
    });

    return {
      id: operation.id,
      x: topLeft.x,
      y: topLeft.y,
      width: bottomRight.x - topLeft.x,
      height: bottomRight.y - topLeft.y,
    };
  });
  const routesLayer = mapDocument.layers.find(
    (layer) => layer.id === PATH_TOOL_LAYER_ID,
  );
  const routesEditable =
    routesLayer !== undefined &&
    routesLayer.visible === true &&
    routesLayer.locked === false;
  const annotationsLayer = mapDocument.layers.find(
    (layer) => layer.id === LABEL_TOOL_LAYER_ID,
  );
  const annotationsEditable =
    annotationsLayer !== undefined &&
    annotationsLayer.visible === true &&
    annotationsLayer.locked === false;
  const cursorDocument = measureCursor ?? {
    x: size.width / 2,
    y: size.height / 2,
  };
  const cursorScreen = documentToScreen(camera, viewport, cursorDocument);
  const conflictBannerVisible =
    conflictBanner !== undefined && conflictBanner !== null;
  const capacityUsed =
    capacity.quota === 'bytes'
      ? formats.formatBytes(capacity.used)
      : formats.formatNumber(capacity.used);
  const capacityLimit =
    capacity.quota === 'bytes'
      ? formats.formatBytes(capacity.limit)
      : formats.formatNumber(capacity.limit);
  const capacityUsage = `${CAPACITY_QUOTA_LABELS[capacity.quota]}: ${capacityUsed} / ${capacityLimit}`;
  const capacityNotice =
    capacity.level === 'ok'
      ? ''
      : `${capacityUsage}. ${
          capacity.level === 'full'
            ? CAPACITY_FULL_SUFFIX
            : CAPACITY_WARNING_SUFFIX
        }`;
  // El texto de la región viva no incluye el consumo: cambia solo al cambiar
  // de nivel o de cuota, así que no reanuncia la capacidad tras cada trazo.
  const capacityAnnouncement =
    capacity.level === 'ok'
      ? ''
      : `${CAPACITY_QUOTA_LABELS[capacity.quota]}: límite ${capacityLimit}. ${
          capacity.level === 'full'
            ? CAPACITY_FULL_SUFFIX
            : CAPACITY_WARNING_SUFFIX
        }`;
  const capacityFull = capacity.level === 'full';
  // Capa que recibirá los sellos de la brocha de área y si admite dibujo.
  const areaLayerId = resolveRasterStampLayerId(areaConfig.stamp);
  const areaLayer = mapDocument.layers.find(
    (layer) => layer.id === areaLayerId,
  );
  const areaLayerEditable =
    areaLayer !== undefined &&
    areaLayer.visible === true &&
    areaLayer.locked === false;
  const areaControlsDisabled = !ready || capacityFull || !areaLayerEditable;
  // Capa activa de Tierra/Mar: cada submodo pinta en su máscara (Tierra en
  // terrain, Mar en water) y Suavizar o el pincel sin submodo admiten ambas.
  // Solo terrain/water aceptan el pincel, y además la capa debe ser editable
  // (visible y sin bloquear), dato que ya expone el estado del documento.
  const earthSeaLayerAllowed =
    earthSeaMode === 'land'
      ? activeLayerId === 'terrain'
      : earthSeaMode === 'sea'
        ? activeLayerId === 'water'
        : activeLayerId === 'terrain' || activeLayerId === 'water';
  const earthSeaLayerUsable =
    earthSeaLayerAllowed && activeLayerStatus === 'editable';

  const focusSurface = useCallback((): void => {
    surfaceRef.current?.focus();
  }, []);

  const fullscreen = useFullscreen({
    rootRef,
    buttonRef: fullscreenButtonRef,
    enabled: ready,
    copy: messages.maps.editor.fullscreen,
    focusOnEnter: focusSurface,
    announce: setLocalAnnouncement,
  });

  const announce = useCallback((message: string): void => {
    // Dos mensajes iguales seguidos seguirían siendo válidos; se limpia antes
    // para que la región viva vuelva a leer el cambio.
    setLocalAnnouncement('');
    window.requestAnimationFrame(() => {
      setLocalAnnouncement(message);
    });
  }, []);

  /**
   * Fija el asset activo de la herramienta y lo anuncia.
   *
   * La vista no habla con IPC: el panel resuelve el catálogo y aquí solo se
   * guarda el resumen elegido para el chip de la barra de herramientas.
   */
  const handleSelectAsset = useCallback(
    (asset: MapAssetSummary | null): void => {
      setActiveAsset(asset);
      announce(
        asset === null
          ? copy.assets.announcedCleared
          : copy.assets.announcedActive(asset.name),
      );
    },
    [announce, copy.assets],
  );

  /** El cajón solo está a la vista si el inspector que lo contiene lo está. */
  const assetsVisible = propertiesOpen && assetsOpen;

  const closeAssets = useCallback((): void => {
    setAssetsOpen(false);
  }, []);

  /**
   * Alterna la biblioteca dentro del inspector.
   *
   * Si ya está visible la cierra; en cualquier otro caso abre el inspector y
   * el cajón en un solo gesto, para que el botón del rail funcione también
   * con el panel de propiedades cerrado.
   */
  const toggleAssets = useCallback((): void => {
    if (propertiesOpen && assetsOpen) {
      setAssetsOpen(false);

      return;
    }

    setAssetsOpen(true);
    setPropertiesOpen(true);
  }, [assetsOpen, propertiesOpen]);

  const toggleGrid = (): void => {
    const next = !gridVisible;

    setGridVisible(next);
    announce(next ? copy.announce.gridOn : copy.announce.gridOff);
  };

  const leaveStampMode = useCallback((): void => {
    if (
      stampKind !== null &&
      activeLayerId === resolveRasterStampLayerId(stampKind) &&
      stampPreviousLayerRef.current !== null
    ) {
      // El pincel solo pinta en terrain/water; por eso se restaura
      // la capa que estaba activa antes del sello.
      documentActions.setActiveLayer(stampPreviousLayerRef.current);
    }

    stampPreviousLayerRef.current = null;
    setStampKind(null);
  }, [activeLayerId, documentActions, stampKind]);

  const leaveLabelMode = useCallback((): void => {
    if (
      labelMode &&
      activeLayerId === LABEL_TOOL_LAYER_ID &&
      labelPreviousLayerRef.current !== null
    ) {
      // Igual que los sellos: una etiqueta deja annotations activa, que no
      // admite trazos de pincel; al salir se recupera la capa anterior.
      documentActions.setActiveLayer(labelPreviousLayerRef.current);
    }

    labelPreviousLayerRef.current = null;
    setLabelMode(false);
  }, [activeLayerId, documentActions, labelMode]);

  /** Descarta el gesto de borrado sin tocar el documento. */
  const clearEraseGesture = useCallback((): void => {
    erasePointerRef.current = null;
    documentActions.cancelErase();
  }, [documentActions]);

  /** Sale del modo borrado y descarta cualquier gesto pendiente. */
  const leaveEraseMode = useCallback((): void => {
    clearEraseGesture();
    setEraseMode(false);
  }, [clearEraseGesture]);

  /**
   * Sale de la brocha de área y descarta cualquier gesto pendiente.
   *
   * Cancela el reparto en curso y, si el modo borrar de la brocha reutilizaba
   * el gesto de borrado, lo descarta también. Solo restaura la capa anterior
   * cuando la activa sigue siendo la del sello: si el usuario eligió otra, su
   * elección manda.
   */
  const leaveAreaMode = useCallback((): void => {
    areaPointerRef.current = null;
    documentActions.cancelArea();

    if (erasePointerRef.current !== null) {
      clearEraseGesture();
    }

    const previousLayer = areaPreviousLayerRef.current;

    if (
      areaMode &&
      activeLayerId === resolveRasterStampLayerId(areaConfig.stamp) &&
      previousLayer !== null
    ) {
      documentActions.setActiveLayer(previousLayer);
    }

    areaPreviousLayerRef.current = null;
    setAreaMode(false);
  }, [
    activeLayerId,
    areaConfig.stamp,
    areaMode,
    clearEraseGesture,
    documentActions,
  ]);

  /** Restaura el pincel que había antes de entrar en el submodo Suavizar. */
  const restoreSmoothBrush = useCallback((): void => {
    const previous = smoothBrushRef.current;

    if (previous === null) {
      return;
    }

    documentActions.setBrushSize(previous.size);
    documentActions.setBrushOpacity(previous.opacity);
    smoothBrushRef.current = null;
  }, [documentActions]);

  /** Aplica el pincel suave de Suavizar conservando el anterior. */
  const applySmoothBrush = useCallback((): void => {
    if (smoothBrushRef.current !== null) {
      return;
    }

    smoothBrushRef.current = { ...brush };
    // Los setters leen el brush actual de forma síncrona: el orden es seguro.
    // Los valores viven en el hook para que la preview del overlay use
    // exactamente los mismos que el trazo confirmado.
    documentActions.setBrushSize(
      Math.max(brush.size, RASTER_SMOOTH_BRUSH_SIZE),
    );
    documentActions.setBrushOpacity(RASTER_SMOOTH_BRUSH_OPACITY);
  }, [brush, documentActions]);

  /** Sale de Tierra/Mar: restaura el pincel y la capa previos. */
  const leaveEarthSeaMode = useCallback((): void => {
    restoreSmoothBrush();
    const previousLayer = earthSeaPreviousLayerRef.current;

    if (
      earthSeaForcedLayerRef.current !== null &&
      activeLayerId === earthSeaForcedLayerRef.current &&
      previousLayer !== null
    ) {
      documentActions.setActiveLayer(previousLayer);
    }

    earthSeaForcedLayerRef.current = null;
    earthSeaPreviousLayerRef.current = null;
    setEarthSea(null);
  }, [activeLayerId, documentActions, restoreSmoothBrush]);

  /**
   * Capa que había antes de Tierra/Mar. Se captura antes de salir del modo,
   * porque `leaveEarthSeaMode` restaura la capa y limpia su referencia.
   */
  const resolveLayerBeforeEarthSea = useCallback(
    (): MapV4LayerId =>
      earthSeaActive && earthSeaPreviousLayerRef.current !== null
        ? earthSeaPreviousLayerRef.current
        : activeLayerId,
    [activeLayerId, earthSeaActive],
  );

  /** Cambia el submodo de Tierra/Mar ajustando capa y pincel. */
  const changeEarthSeaMode = useCallback(
    (next: EarthSeaMode): void => {
      if (earthSea === null || earthSea.mode === next) {
        return;
      }

      if (next === 'smooth') {
        applySmoothBrush();
        setEarthSea({ mode: 'smooth' });
        announce(copy.earthSea.announcedSmooth);

        return;
      }

      restoreSmoothBrush();
      const layerId: MapV4LayerId = next === 'land' ? 'terrain' : 'water';

      earthSeaForcedLayerRef.current = layerId;
      documentActions.setActiveLayer(layerId);
      setEarthSea({ mode: next });
      announce(
        next === 'land'
          ? copy.earthSea.announcedLand
          : copy.earthSea.announcedSea,
      );
    },
    [
      announce,
      applySmoothBrush,
      copy.earthSea,
      documentActions,
      earthSea,
      restoreSmoothBrush,
    ],
  );

  /** Cicla el submodo con las flechas y lleva el foco a la opción nueva. */
  const handleEarthSeaModeKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>): void => {
      if (
        event.key !== 'ArrowLeft' &&
        event.key !== 'ArrowRight' &&
        event.key !== 'ArrowUp' &&
        event.key !== 'ArrowDown'
      ) {
        return;
      }

      event.preventDefault();

      const direction: 1 | -1 =
        event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
      const next = cycleEarthSeaMode(earthSeaMode ?? 'land', direction);
      const group = event.currentTarget;

      changeEarthSeaMode(next);
      window.requestAnimationFrame(() => {
        group
          .querySelector<HTMLElement>(
            `[data-earth-sea-mode-option="${next}"]`,
          )
          ?.focus();
      });
    },
    [changeEarthSeaMode, earthSeaMode],
  );

  // El campo de texto es la entrada principal del modo Etiqueta: al activarlo
  // se lleva el foco allí para poder escribir sin un clic extra.
  useEffect(() => {
    if (labelMode) {
      labelInputRef.current?.focus();
    }
  }, [labelMode]);

  const toggleMeasure = useCallback((): void => {
    leaveEarthSeaMode();
    leaveAreaMode();
    leaveLabelMode();
    leaveStampMode();
    leaveEraseMode();

    // Medir y Caminos son excluyentes: activar uno cancela el otro.
    if (pathActive) {
      documentActions.cancelPath();
    }

    documentActions.toggleMeasure();

    // La medida vive en el panel de propiedades: se abre al activarla (botón o
    // atajo M). Se hace en el handler y no en un efecto: abrir estado dentro de
    // un efecto provoca renders en cascada y el lint del proyecto lo rechaza.
    // Cerrar el panel a mano con la medida activa no lo reabre.
    if (!measure.active) {
      setPropertiesOpen(true);
    }

    // El teclado de la mira necesita el foco en el lienzo; se respeta el foco
    // de un campo de texto para no sacar al usuario de la escala o el nombre.
    if (!isEditableTarget(window.document.activeElement)) {
      focusSurface();
    }
  }, [
    documentActions,
    focusSurface,
    leaveAreaMode,
    leaveEarthSeaMode,
    leaveEraseMode,
    leaveLabelMode,
    leaveStampMode,
    measure.active,
    pathActive,
  ]);

  const toggleErase = useCallback((): void => {
    leaveEarthSeaMode();
    leaveAreaMode();

    if (eraseMode) {
      leaveEraseMode();

      return;
    }

    leaveLabelMode();
    leaveStampMode();

    if (measure.active) {
      toggleMeasure();
    }

    if (pathActive) {
      documentActions.cancelPath();
    }

    setEraseMode(true);
    setPropertiesOpen(true);
  }, [
    documentActions,
    eraseMode,
    leaveAreaMode,
    leaveEarthSeaMode,
    leaveEraseMode,
    leaveLabelMode,
    leaveStampMode,
    measure.active,
    pathActive,
    toggleMeasure,
  ]);

  const toggleStamp = (kind: MapV4StampKind): void => {
    // Se captura antes de salir de Tierra/Mar: al salir se restaura la capa
    // previa y se limpia su referencia.
    const earthSeaBaseLayer = resolveLayerBeforeEarthSea();

    leaveEarthSeaMode();
    leaveAreaMode();
    leaveEraseMode();

    if (stampKind === kind) {
      leaveStampMode();

      return;
    }

    // Si se llega desde Etiqueta, la capa previa a la etiqueta es la que debe
    // recuperarse al salir del sello, no la capa annotations forzada.
    const baseLayer =
      labelMode && labelPreviousLayerRef.current !== null
        ? labelPreviousLayerRef.current
        : earthSeaBaseLayer;

    leaveLabelMode();

    if (measure.active) {
      toggleMeasure();
    }

    if (pathActive) {
      documentActions.cancelPath();
    }

    if (stampKind === null) {
      stampPreviousLayerRef.current = baseLayer;
    }

    setStampKind(kind);
    // El inspector contextual se abre al elegir la herramienta; cerrarlo a
    // mano no la desactiva. El sello necesita un asset, así que la biblioteca
    // se muestra en el mismo gesto.
    setPropertiesOpen(true);
    setAssetsOpen(true);
    documentActions.setActiveLayer(resolveRasterStampLayerId(kind));
  };

  const togglePath = useCallback((): void => {
    leaveEarthSeaMode();
    leaveAreaMode();
    leaveEraseMode();

    if (pathActive) {
      documentActions.cancelPath();

      return;
    }

    leaveLabelMode();
    leaveStampMode();

    if (measure.active) {
      toggleMeasure();
    }

    documentActions.startPath();
    setPropertiesOpen(true);

    // El borrador captura nuevos puntos con clics: el lienzo debe tener foco
    // para que Enter y Escape lleguen a la superficie.
    if (!isEditableTarget(window.document.activeElement)) {
      focusSurface();
    }
  }, [
    documentActions,
    focusSurface,
    leaveAreaMode,
    leaveEarthSeaMode,
    leaveEraseMode,
    leaveLabelMode,
    leaveStampMode,
    measure.active,
    pathActive,
    toggleMeasure,
  ]);

  const toggleLabel = useCallback((): void => {
    // Se captura antes de salir de Tierra/Mar: al salir se restaura la capa
    // previa y se limpia su referencia.
    const earthSeaBaseLayer = resolveLayerBeforeEarthSea();

    leaveEarthSeaMode();
    leaveAreaMode();
    leaveEraseMode();

    if (labelMode) {
      leaveLabelMode();

      return;
    }

    // La capa previa a la etiqueta se conserva para restaurarla al salir,
    // aunque el modo se active desde un sello.
    const baseLayer =
      stampKind !== null && stampPreviousLayerRef.current !== null
        ? stampPreviousLayerRef.current
        : earthSeaBaseLayer;

    leaveStampMode();

    if (measure.active) {
      toggleMeasure();
    }

    if (pathActive) {
      documentActions.cancelPath();
    }

    labelPreviousLayerRef.current = baseLayer;
    setLabelError(false);
    // El campo de texto vive en el panel de propiedades: se abre en el mismo
    // gesto para que el input exista en este render y el foco funcione.
    setPropertiesOpen(true);
    setLabelMode(true);

    // Se selecciona annotations sin cambiar su visibilidad ni su bloqueo: si
    // está oculta o bloqueada, los clics no crearán operaciones.
    if (LABEL_TOOL_LAYER_ID !== null) {
      documentActions.setActiveLayer(LABEL_TOOL_LAYER_ID);
    }
  }, [
    documentActions,
    labelMode,
    leaveAreaMode,
    leaveEarthSeaMode,
    leaveEraseMode,
    leaveLabelMode,
    leaveStampMode,
    measure.active,
    pathActive,
    resolveLayerBeforeEarthSea,
    stampKind,
    toggleMeasure,
  ]);

  /**
   * Activa o desactiva la brocha de área.
   *
   * Sigue el patrón de Etiqueta: antes de salir de los modos activos se
   * calcula la capa que había debajo (la previa del sello o de la etiqueta si
   * procede) para restaurarla al desactivar la brocha.
   */
  const toggleArea = useCallback((): void => {
    // Se captura antes de salir de Tierra/Mar: al salir se restaura la capa
    // previa y se limpia su referencia.
    const earthSeaBaseLayer = resolveLayerBeforeEarthSea();

    leaveEarthSeaMode();

    if (areaMode) {
      leaveAreaMode();
      announce(copy.area.announcedDeactivated);

      return;
    }

    const baseLayer =
      stampKind !== null && stampPreviousLayerRef.current !== null
        ? stampPreviousLayerRef.current
        : labelMode && labelPreviousLayerRef.current !== null
          ? labelPreviousLayerRef.current
          : earthSeaBaseLayer;

    leaveStampMode();
    leaveLabelMode();
    leaveEraseMode();

    if (measure.active) {
      toggleMeasure();
    }

    if (pathActive) {
      documentActions.cancelPath();
    }

    areaPreviousLayerRef.current = baseLayer;
    // Los controles de la brocha viven en el panel de propiedades.
    setPropertiesOpen(true);
    setAreaMode(true);
    documentActions.setActiveLayer(resolveRasterStampLayerId(areaConfig.stamp));

    if (!isEditableTarget(window.document.activeElement)) {
      focusSurface();
    }

    announce(copy.area.announcedActivated);
  }, [
    announce,
    areaConfig.stamp,
    areaMode,
    copy.area,
    documentActions,
    focusSurface,
    labelMode,
    leaveAreaMode,
    leaveEarthSeaMode,
    leaveEraseMode,
    leaveLabelMode,
    leaveStampMode,
    measure.active,
    pathActive,
    resolveLayerBeforeEarthSea,
    stampKind,
    toggleMeasure,
  ]);

  /**
   * Modo neutro del rail: sale de todas las herramientas de dibujo sin tocar
   * el documento ni el historial, y deja el lienzo en su paneo normal.
   */
  const activateNavigate = useCallback((): void => {
    leaveEarthSeaMode();
    leaveAreaMode();
    leaveEraseMode();
    leaveLabelMode();
    leaveStampMode();

    if (pathActive) {
      documentActions.cancelPath();
    }

    if (measure.active) {
      documentActions.toggleMeasure();
    }

    if (!isEditableTarget(window.document.activeElement)) {
      focusSurface();
    }
  }, [
    documentActions,
    focusSurface,
    leaveAreaMode,
    leaveEarthSeaMode,
    leaveEraseMode,
    leaveLabelMode,
    leaveStampMode,
    measure.active,
    pathActive,
  ]);

  /**
   * Activa o desactiva Tierra/Mar.
   *
   * Sigue el patrón del resto del rail: antes de salir de los modos activos se
   * calcula la capa que había debajo para restaurarla al desactivar.
   */
  const toggleEarthSea = useCallback((): void => {
    if (earthSeaActive) {
      leaveEarthSeaMode();
      announce(copy.earthSea.announcedDeactivated);

      return;
    }

    const baseLayer =
      stampKind !== null && stampPreviousLayerRef.current !== null
        ? stampPreviousLayerRef.current
        : labelMode && labelPreviousLayerRef.current !== null
          ? labelPreviousLayerRef.current
          : areaMode && areaPreviousLayerRef.current !== null
            ? areaPreviousLayerRef.current
            : activeLayerId;

    leaveStampMode();
    leaveLabelMode();
    leaveEraseMode();
    leaveAreaMode();

    if (measure.active) {
      toggleMeasure();
    }

    if (pathActive) {
      documentActions.cancelPath();
    }

    earthSeaPreviousLayerRef.current = baseLayer;
    earthSeaForcedLayerRef.current = 'terrain';
    documentActions.setActiveLayer('terrain');
    setPropertiesOpen(true);
    setEarthSea({ mode: 'land' });

    if (!isEditableTarget(window.document.activeElement)) {
      focusSurface();
    }

    announce(copy.earthSea.announcedActivated);
  }, [
    activeLayerId,
    announce,
    areaMode,
    copy.earthSea,
    documentActions,
    earthSeaActive,
    focusSurface,
    labelMode,
    leaveAreaMode,
    leaveEarthSeaMode,
    leaveEraseMode,
    leaveLabelMode,
    leaveStampMode,
    measure.active,
    pathActive,
    stampKind,
    toggleMeasure,
  ]);

  const setAreaStamp = useCallback(
    (kind: MapV4StampKind): void => {
      setAreaConfig((current) => ({ ...current, stamp: kind }));
      // La brocha pinta en la capa del sello: al cambiarlo, se selecciona la
      // nueva para que el panel y el borrado apunten al mismo sitio.
      documentActions.setActiveLayer(resolveRasterStampLayerId(kind));
    },
    [documentActions],
  );

  const setAreaRadius = useCallback((value: number): void => {
    const next = clampAreaValue(value, AREA_RADIUS_MIN, AREA_RADIUS_MAX);

    if (next === null) {
      return;
    }

    setAreaConfig((current) => ({ ...current, radius: next }));
  }, []);

  const setAreaDensity = useCallback((value: number): void => {
    const next = clampAreaValue(value, AREA_DENSITY_MIN, AREA_DENSITY_MAX);

    if (next === null) {
      return;
    }

    setAreaConfig((current) => ({ ...current, density: next }));
  }, []);

  const setAreaMinScale = useCallback((value: number): void => {
    const next = clampAreaValue(value, AREA_SCALE_MIN, AREA_SCALE_MAX);

    if (next === null) {
      return;
    }

    // La escala máxima nunca queda por debajo de la mínima.
    setAreaConfig((current) => ({
      ...current,
      minScale: next,
      maxScale: Math.max(current.maxScale, next),
    }));
  }, []);

  const setAreaMaxScale = useCallback((value: number): void => {
    const next = clampAreaValue(value, AREA_SCALE_MIN, AREA_SCALE_MAX);

    if (next === null) {
      return;
    }

    // La escala mínima nunca queda por encima de la máxima.
    setAreaConfig((current) => ({
      ...current,
      maxScale: next,
      minScale: Math.min(current.minScale, next),
    }));
  }, []);

  const setAreaSeparation = useCallback((value: number): void => {
    const next = clampAreaValue(
      value,
      AREA_SEPARATION_MIN,
      AREA_SEPARATION_MAX,
    );

    if (next === null) {
      return;
    }

    setAreaConfig((current) => ({ ...current, minSeparation: next }));
  }, []);

  const setAreaSeed = useCallback((value: number): void => {
    const next = clampAreaValue(value, AREA_SEED_MIN, AREA_SEED_MAX);

    if (next === null) {
      return;
    }

    setAreaConfig((current) => ({ ...current, seed: Math.trunc(next) }));
  }, []);

  /** Avanza la semilla con un paso LCG determinista y la anuncia. */
  const regenerateAreaSeed = useCallback((): void => {
    // La misma semilla da siempre la misma siguiente: la secuencia es
    // reproducible y testeable.
    const next = (Math.imul(areaConfig.seed >>> 0, 1664525) + 1013904223) >>> 0;

    setAreaConfig((current) => ({ ...current, seed: next }));
    announce(copy.area.announcedSeed(formats.formatNumber(next)));
  }, [announce, areaConfig.seed, copy.area, formats]);

  const changeAreaTool = useCallback(
    (tool: RasterAreaTool): void => {
      setAreaTool(tool);
      announce(
        copy.area.announcedMode(
          tool === 'paint' ? copy.area.paint : copy.area.erase,
        ),
      );
    },
    [announce, copy.area],
  );

  /**
   * Previsualización del reparto de la brocha de área.
   *
   * Usa `area.brush` (la configuración capturada al iniciar el gesto) y no la
   * selección actual: la previsualización y el commit deben compartir semilla y
   * parámetros. Solo se calcula en el modo pintar con un gesto activo.
   */
  const areaPreview = useMemo(() => {
    const brushSnapshot = areaGesture.brush;

    if (
      !areaMode ||
      areaTool !== 'paint' ||
      !areaGesture.active ||
      brushSnapshot === null
    ) {
      return null;
    }

    const bounds = pointsBoundsV4(areaGesture.points);

    if (bounds === null) {
      return null;
    }

    const rect = clipAreaToCanvas(
      expandBoundsV4(bounds, brushSnapshot.radius),
      size.width,
      size.height,
    );

    if (rect === null) {
      return null;
    }

    return {
      area: rect,
      ...scatterMapV4Stamps({ area: rect, ...brushSnapshot }),
    };
  }, [
    areaGesture.active,
    areaGesture.brush,
    areaGesture.points,
    areaMode,
    areaTool,
    size.height,
    size.width,
  ]);

  const areaPreviewRect =
    areaPreview === null
      ? null
      : (() => {
          const topLeft = documentToScreen(camera, viewport, {
            x: areaPreview.area.x,
            y: areaPreview.area.y,
          });
          const bottomRight = documentToScreen(camera, viewport, {
            x: areaPreview.area.x + areaPreview.area.width,
            y: areaPreview.area.y + areaPreview.area.height,
          });

          return {
            x: topLeft.x,
            y: topLeft.y,
            width: bottomRight.x - topLeft.x,
            height: bottomRight.y - topLeft.y,
          };
        })();
  const areaStampRadius = areaGesture.brush?.radius ?? 0;

  const moveMeasureCursor = useCallback(
    (deltaX: number, deltaY: number): void => {
      setMeasureCursor((current) => {
        const base = current ?? {
          x: size.width / 2,
          y: size.height / 2,
        };

        return {
          x: Math.min(size.width, Math.max(0, base.x + deltaX)),
          y: Math.min(size.height, Math.max(0, base.y + deltaY)),
        };
      });
    },
    [size.height, size.width],
  );

  // Espacio + arrastre: se sigue el estado global, pero solo actúa cuando el
  // foco está en la superficie del lienzo para no romper botones ni campos.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || event.defaultPrevented) {
        return;
      }

      const target = event.target;

      if (
        target !== surfaceRef.current &&
        target !== window.document.body &&
        target !== window.document.documentElement
      ) {
        return;
      }

      setSpacePressed(true);
      event.preventDefault();
    };
    const handleKeyUp = (event: KeyboardEvent): void => {
      if (event.code === 'Space') {
        setSpacePressed(false);
      }
    };
    const handleBlur = (): void => {
      setSpacePressed(false);
      panOriginRef.current = null;
      setPanning(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  // Atajos globales del documento y de la medida. Ctrl/Cmd+S funciona también
  // con el foco en un campo; M y Esc respetan inputs, diálogos y menús.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) {
        return;
      }

      const modifier = event.ctrlKey || event.metaKey;

      if (
        modifier &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 's'
      ) {
        event.preventDefault();

        // Si el campo de escala tiene un borrador válido, se confirma antes
        // de guardar para que el guardado incluya el valor escrito.
        const active = window.document.activeElement;

        if (
          active instanceof HTMLInputElement &&
          active.matches('[data-raster-scale="true"]')
        ) {
          const pending = normalizeScaleText(active.value);

          if (pending !== null) {
            documentActions.setMetersPerPixel(pending);
          }
        }

        void documentActions.saveNow();

        return;
      }

      if (isEditableTarget(event.target)) {
        return;
      }

      const target = event.target;

      if (
        target instanceof Element &&
        target.closest('dialog, [role="dialog"], [role="menu"]') !== null
      ) {
        return;
      }

      if (modifier && !event.altKey) {
        const key = event.key.toLowerCase();

        if (key === 'z') {
          event.preventDefault();

          if (event.shiftKey) {
            documentActions.redo();
          } else {
            documentActions.undo();
          }

          return;
        }

        if (key === 'y') {
          event.preventDefault();
          documentActions.redo();

          return;
        }
      }

      if (
        !modifier &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'm'
      ) {
        event.preventDefault();
        toggleMeasure();

        return;
      }

      if (
        !modifier &&
        !event.altKey &&
        event.key === 'Escape' &&
        earthSeaActive
      ) {
        event.preventDefault();
        leaveEarthSeaMode();

        return;
      }

      if (!modifier && !event.altKey && event.key === 'Escape' && areaMode) {
        event.preventDefault();
        leaveAreaMode();

        return;
      }

      if (!modifier && !event.altKey && event.key === 'Escape' && eraseMode) {
        event.preventDefault();
        leaveEraseMode();

        return;
      }

      if (!modifier && !event.altKey && event.key === 'Escape' && labelMode) {
        event.preventDefault();
        leaveLabelMode();

        return;
      }

      if (!modifier && !event.altKey && event.key === 'Escape' && pathActive) {
        event.preventDefault();
        documentActions.cancelPath();

        return;
      }

      if (
        !modifier &&
        !event.altKey &&
        event.key === 'Escape' &&
        measureActive
      ) {
        event.preventDefault();
        documentActions.clearMeasure();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    areaMode,
    documentActions,
    earthSeaActive,
    eraseMode,
    labelMode,
    leaveAreaMode,
    leaveEarthSeaMode,
    leaveEraseMode,
    leaveLabelMode,
    measureActive,
    pathActive,
    toggleMeasure,
  ]);

  // La rueda debe poder cancelar el scroll de la página: listener no pasivo.
  useEffect(() => {
    const surface = wheelRef.current;

    if (surface === null) {
      return;
    }

    const handleWheel = (event: WheelEvent): void => {
      event.preventDefault();

      if (!ready) {
        return;
      }

      const rect = surface.getBoundingClientRect();
      const factor =
        event.deltaY < 0 ? RASTER_WHEEL_STEP : 1 / RASTER_WHEEL_STEP;

      actions.zoomAt(
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        factor,
      );
    };

    surface.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      surface.removeEventListener('wheel', handleWheel);
    };
  }, [actions, ready]);

  const pointerToDocument = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): MapV4Point => {
    const rect = event.currentTarget.getBoundingClientRect();

    return screenToDocument(camera, viewport, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
  };

  const cancelScheduledStrokePoints = useCallback((): void => {
    if (strokeFrameRef.current !== null) {
      window.cancelAnimationFrame(strokeFrameRef.current);
      strokeFrameRef.current = null;
    }
  }, []);

  const publishStrokePoints = useCallback((): void => {
    const pending = strokeQueueRef.current;
    strokeQueueRef.current = [];

    if (pending.length > 0) {
      addStrokePoints(pending);
    }
  }, [addStrokePoints]);

  const flushStrokePoints = useCallback((): void => {
    cancelScheduledStrokePoints();
    publishStrokePoints();
  }, [cancelScheduledStrokePoints, publishStrokePoints]);

  const discardStrokePoints = useCallback((): void => {
    cancelScheduledStrokePoints();
    strokeQueueRef.current = [];
  }, [cancelScheduledStrokePoints]);

  const enqueueStrokePoints = useCallback(
    (points: readonly MapV4Point[]): void => {
      if (points.length === 0) {
        return;
      }

      strokeQueueRef.current.push(...points);

      if (strokeFrameRef.current === null) {
        strokeFrameRef.current = window.requestAnimationFrame(() => {
          strokeFrameRef.current = null;
          publishStrokePoints();
        });
      }
    },
    [publishStrokePoints],
  );

  // Solo al desmontar: el descarte es estable porque solo usa refs.
  useEffect(() => () => discardStrokePoints(), [discardStrokePoints]);

  const pointerSamplesToDocument = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): MapV4Point[] => {
    const nativeEvent = event.nativeEvent;
    let samples: readonly PointerEvent[] = [];

    try {
      if (typeof nativeEvent.getCoalescedEvents === 'function') {
        const coalesced = nativeEvent.getCoalescedEvents();

        if (Array.isArray(coalesced)) {
          samples = coalesced;
        }
      }
    } catch {
      // Algunos navegadores pueden no exponer o implementar este método.
    }

    if (samples.length === 0) {
      samples = [nativeEvent];
    }

    const rect = event.currentTarget.getBoundingClientRect();

    return samples.map((sample) =>
      screenToDocument(camera, viewport, {
        x: sample.clientX - rect.left,
        y: sample.clientY - rect.top,
      }),
    );
  };

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): void => {
    // Un gesto a la vez: con trazo, borrado, área o paneo en curso se ignoran
    // nuevos pulsos.
    if (
      !movable ||
      strokePointerRef.current !== null ||
      erasePointerRef.current !== null ||
      areaPointerRef.current !== null ||
      panOriginRef.current !== null ||
      (event.button !== 0 && event.button !== 1)
    ) {
      return;
    }

    const panWithButton = event.button === 1 || spacePressed;

    // Con Medir activo, el clic izquierdo añade un punto sobre el papel y no
    // inicia paneo ni trazo; el botón central y el espacio siguen moviendo la
    // vista.
    if (measureActive && event.button === 0 && !panWithButton) {
      const point = pointerToDocument(event);

      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });

      if (isInsideDocument(point, size)) {
        setMeasureCursor(point);
        documentActions.addMeasurePoint(point);
      }

      return;
    }

    // El borrado (de la herramienta o del modo borrar de la brocha de área)
    // libera capacidad: se atiende antes del aviso de cuota llena.
    if (
      (eraseMode || (areaMode && areaTool === 'erase')) &&
      event.button === 0 &&
      !panWithButton
    ) {
      const point = pointerToDocument(event);

      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });

      if (!isInsideDocument(point, size)) {
        return;
      }

      // La capa activa debe existir, ser visible y no estar bloqueada.
      if (activeLayerStatus !== 'editable') {
        announce(
          areaMode && areaTool === 'erase'
            ? copy.area.layerUnavailable(copy.layers.names[activeLayerId])
            : copy.layers.notEditable,
        );

        return;
      }

      erasePointerRef.current = event.pointerId;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      documentActions.beginErase(point);

      return;
    }

    // Brocha de área en modo pintar: inicia el gesto que repartirá sellos al
    // soltar. Se comprueba la capa del sello y la capacidad antes de empezar.
    if (
      areaMode &&
      areaTool === 'paint' &&
      event.button === 0 &&
      !panWithButton
    ) {
      const point = pointerToDocument(event);

      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });

      if (!isInsideDocument(point, size)) {
        return;
      }

      if (!areaLayerEditable) {
        announce(copy.area.layerUnavailable(copy.layers.names[areaLayerId]));

        return;
      }

      if (capacityFull) {
        announce(capacityNotice);

        return;
      }

      areaPointerRef.current = event.pointerId;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      documentActions.beginArea(areaConfig, point);

      return;
    }

    // Con una cuota agotada se descarta cualquier gesto que crearía una
    // operación (trazo, sello, etiqueta o camino) sin corromper el documento.
    // Medir sigue disponible porque no modifica el documento.
    if (capacityFull && event.button === 0 && !panWithButton) {
      event.preventDefault();
      announce(capacityNotice);

      return;
    }

    if (pathActive && event.button === 0 && !panWithButton) {
      const point = pointerToDocument(event);

      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });

      // La capa routes oculta o bloqueada no admite puntos nuevos.
      if (isInsideDocument(point, size) && routesEditable) {
        documentActions.addPathPoint(point);
      }

      return;
    }

    if (labelMode && event.button === 0 && !panWithButton) {
      const point = pointerToDocument(event);

      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });

      // Ni una capa annotations oculta o bloqueada ni un texto vacío crean la
      // operación; tampoco se alteran la visibilidad ni el bloqueo.
      if (isInsideDocument(point, size) && annotationsEditable) {
        if (normalizeMapV4Text(labelText).length === 0) {
          setLabelError(true);
          // El aviso y el campo viven en el panel de propiedades: si el
          // usuario lo cerró, se reabre. El foco se difiere al siguiente
          // frame solo cuando el input todavía no está montado.
          setPropertiesOpen(true);

          if (labelInputRef.current === null) {
            window.requestAnimationFrame(() => {
              labelInputRef.current?.focus();
            });
          } else {
            labelInputRef.current.focus();
          }
        } else {
          documentActions.placeLabel(labelText, point);
          announce(editorLabel.announcedAdded);
        }
      }

      return;
    }

    if (stampKind !== null && event.button === 0 && !panWithButton) {
      const point = pointerToDocument(event);

      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });

      if (isInsideDocument(point, size)) {
        const layerId = resolveRasterStampLayerId(stampKind);
        const layer = mapDocument.layers.find((entry) => entry.id === layerId);

        // No se crea una operación sobre una capa oculta o bloqueada.
        if (
          layer !== undefined &&
          layer.visible === true &&
          layer.locked === false
        ) {
          documentActions.placeStamp(stampKind, point);
        }
      }

      return;
    }

    // Clic izquierdo sin Medir ni espacio: pintar. La captura mantiene el
    // trazo aunque el puntero salga de la superficie.
    if (event.button === 0 && !panWithButton) {
      const point = pointerToDocument(event);

      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      strokePointerRef.current = event.pointerId;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      discardStrokePoints();
      documentActions.beginStroke(point, earthSeaMode ?? undefined);

      return;
    }

    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    panOriginRef.current = { x: event.clientX, y: event.clientY };
    setPanning(true);
  };

  const handlePointerMove = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): void => {
    // El aro del pincel sigue al puntero en coordenadas de pantalla. Con las
    // herramientas que lo ocultan no se actualiza para no re-renderizar de más.
    if (brushCursorEnabled) {
      const rect = event.currentTarget.getBoundingClientRect();

      setBrushCursor({
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    }

    const origin = panOriginRef.current;

    // El paneo en curso tiene prioridad sobre cualquier trazo.
    if (origin !== null) {
      actions.pan(event.clientX - origin.x, event.clientY - origin.y);
      panOriginRef.current = { x: event.clientX, y: event.clientY };

      return;
    }

    if (erasePointerRef.current === event.pointerId) {
      documentActions.addErasePoints(pointerSamplesToDocument(event));

      return;
    }

    if (areaPointerRef.current === event.pointerId) {
      documentActions.addAreaPoints(pointerSamplesToDocument(event));

      return;
    }

    if (strokePointerRef.current === event.pointerId) {
      enqueueStrokePoints(pointerSamplesToDocument(event));
    }
  };

  const endPan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    panOriginRef.current = null;
    setPanning(false);

    if (event.currentTarget.hasPointerCapture?.(event.pointerId) === true) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (erasePointerRef.current === event.pointerId) {
      erasePointerRef.current = null;
      documentActions.addErasePoints(pointerSamplesToDocument(event));
      // Un único commit por gesto: el hook agrupa todo el borrado en un paso
      // de undo/redo y descarta las operaciones de otras capas.
      documentActions.commitErase();

      if (event.currentTarget.hasPointerCapture?.(event.pointerId) === true) {
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      }

      return;
    }

    if (areaPointerRef.current === event.pointerId) {
      // La ref se limpia antes de liberar la captura para que el
      // `lostpointercapture` posterior no cancele el gesto ya confirmado.
      areaPointerRef.current = null;
      documentActions.addAreaPoints(pointerSamplesToDocument(event));
      // Un único commit por gesto: el hook reparte los sellos y los agrupa en
      // un solo paso de undo/redo.
      documentActions.commitArea();

      if (event.currentTarget.hasPointerCapture?.(event.pointerId) === true) {
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      }

      return;
    }

    if (strokePointerRef.current === event.pointerId) {
      // La ref se limpia antes de liberar la captura para que el
      // `lostpointercapture` posterior no cancele el trazo ya confirmado.
      strokePointerRef.current = null;
      enqueueStrokePoints(pointerSamplesToDocument(event));
      flushStrokePoints();
      documentActions.commitStroke();

      if (event.currentTarget.hasPointerCapture?.(event.pointerId) === true) {
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      }

      return;
    }

    endPan(event);
  };

  const handlePointerCancel = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): void => {
    if (pathActive) {
      documentActions.cancelPath();
    }

    if (erasePointerRef.current === event.pointerId) {
      clearEraseGesture();
    }

    if (areaPointerRef.current === event.pointerId) {
      areaPointerRef.current = null;
      documentActions.cancelArea();
    }

    if (strokePointerRef.current === event.pointerId) {
      strokePointerRef.current = null;
      discardStrokePoints();
      documentActions.cancelStroke();
    }

    endPan(event);
  };

  const handleLostPointerCapture = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): void => {
    // Perder la captura significa perder el gesto: el trazo, el borrado o el
    // área se descarta sin tocar el documento.
    if (erasePointerRef.current === event.pointerId) {
      clearEraseGesture();
    }

    if (areaPointerRef.current === event.pointerId) {
      areaPointerRef.current = null;
      documentActions.cancelArea();
    }

    if (strokePointerRef.current === event.pointerId) {
      strokePointerRef.current = null;
      discardStrokePoints();
      documentActions.cancelStroke();
    }
  };

  const handleSurfaceKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
  ): void => {
    if (isEditableTarget(event.target)) {
      return;
    }

    if (pathActive) {
      if (
        event.key === 'Enter' &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        event.preventDefault();
        documentActions.commitPath();

        return;
      }

      if (
        event.key === 'Escape' &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        event.preventDefault();
        documentActions.cancelPath();

        return;
      }
    }

    if (measureActive) {
      const stepScreen = event.shiftKey ? 50 : 10;
      const delta = stepScreen / camera.scale;

      if (event.altKey && event.key.startsWith('Arrow')) {
        event.preventDefault();

        switch (event.key) {
          case 'ArrowLeft':
            moveMeasureCursor(-delta, 0);
            return;
          case 'ArrowRight':
            moveMeasureCursor(delta, 0);
            return;
          case 'ArrowUp':
            moveMeasureCursor(0, -delta);
            return;
          case 'ArrowDown':
            moveMeasureCursor(0, delta);
            return;
          default:
            return;
        }
      }

      if (event.key === 'Enter') {
        event.preventDefault();

        if (event.shiftKey) {
          documentActions.finishMeasure();
        } else {
          documentActions.addMeasurePoint(cursorDocument);
        }

        return;
      }

      if (event.key === 'Escape' && !event.altKey && !event.ctrlKey) {
        event.preventDefault();
        documentActions.clearMeasure();

        return;
      }
    }

    if (!movable || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    const step = event.shiftKey ? PAN_STEP_LARGE : PAN_STEP;

    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        actions.pan(step, 0);
        return;
      case 'ArrowRight':
        event.preventDefault();
        actions.pan(-step, 0);
        return;
      case 'ArrowUp':
        event.preventDefault();
        actions.pan(0, step);
        return;
      case 'ArrowDown':
        event.preventDefault();
        actions.pan(0, -step);
        return;
      case '+':
      case '=':
        event.preventDefault();
        actions.zoomIn();
        return;
      case '-':
        event.preventDefault();
        actions.zoomOut();
        return;
      case '0':
        event.preventDefault();
        actions.fit();
        announce(copy.announce.fit);
        return;
      case '1':
        event.preventDefault();
        actions.actualSize();
        announce(copy.announce.actualSize);
        return;
      default:
        return;
    }
  };

  const majorGap = RASTER_GRID_MAJOR * camera.scale;
  const minorGap = RASTER_GRID_MINOR * camera.scale;
  const showMajor = majorGap >= RASTER_GRID_MIN_SCREEN_GAP;
  const showMinor = minorGap >= RASTER_GRID_MIN_SCREEN_GAP;
  const paper = paperRect(camera, viewport, size);
  const gridImage: string[] = [];
  const gridSize: string[] = [];

  if (showMajor) {
    gridImage.push(
      `linear-gradient(to right, ${GRID_MAJOR_COLOR} 1px, transparent 1px)`,
      `linear-gradient(to bottom, ${GRID_MAJOR_COLOR} 1px, transparent 1px)`,
    );
    gridSize.push(`${majorGap}px ${majorGap}px`);
  }

  if (showMinor) {
    gridImage.push(
      `linear-gradient(to right, ${GRID_MINOR_COLOR} 1px, transparent 1px)`,
      `linear-gradient(to bottom, ${GRID_MINOR_COLOR} 1px, transparent 1px)`,
    );
    gridSize.push(`${minorGap}px ${minorGap}px`);
  }

  const showGrid = gridVisible && ready && gridImage.length > 0;
  /*
   * Escala gráfica sobre el papel: m/px efectivo en pantalla = m/px del
   * documento entre la escala de cámara (px CSS por px documento).
   * `chooseScaleBar` devuelve `null` con valores no finitos o no positivos; se
   * le pasa 0 en ese caso para no introducir NaN en la elección del paso.
   */
  const screenMetersPerPixel =
    Number.isFinite(metersPerPixel) &&
    metersPerPixel > 0 &&
    Number.isFinite(camera.scale) &&
    camera.scale > 0
      ? metersPerPixel / camera.scale
      : 0;
  const scaleBar = chooseScaleBar(screenMetersPerPixel);
  const scaleLabel =
    scaleBar === null
      ? null
      : formatScaleBarValue(
          scaleBar.meters,
          formats.formatNumber,
          editorMeasure.unit,
        );
  const fatal =
    status === 'load-error' ||
    status === 'invalid' ||
    status === 'not-found' ||
    status === 'webgl-unsupported' ||
    status === 'lost';
  const saveLabel = messages.maps.editor.save[save.state];
  const helpText = measureActive
    ? measure.mode === 'distance'
      ? copy.measure.cursorHintDistance
      : copy.measure.cursorHintArea
    : copy.help;
  const hasReadouts =
    thumbnail !== 'idle' ||
    capacityNotice.length > 0 ||
    measureActive ||
    pathActive ||
    measure.finished;

  return (
    <div
      ref={rootRef}
      className="wc-page wc-map-viewer wc-raster-editor"
      data-testid="raster-editor"
      data-raster-status={status}
      data-zoom={camera.scale.toFixed(3)}
      data-grid={gridVisible ? 'on' : 'off'}
      data-empty={status === 'empty' ? 'true' : 'false'}
      data-save-state={save.state}
      data-conflict={conflictRevision === null ? 'false' : 'true'}
      data-stamp-kind={stampKind ?? undefined}
      data-active-asset-id={activeAsset?.id ?? undefined}
      data-active-asset-category={activeAsset?.category ?? undefined}
      data-label-active={labelMode ? 'true' : 'false'}
      data-path-active={pathActive ? 'true' : 'false'}
      data-path-points={path.points.length}
      data-erase-active={eraseMode ? 'true' : 'false'}
      data-erase-points={erase.points.length}
      data-erase-operations={erase.operations.length}
      data-area-active={areaMode ? 'true' : 'false'}
      data-area-tool={areaMode ? areaTool : undefined}
      data-area-stamp={areaConfig.stamp}
      data-area-points={areaGesture.points.length}
      data-area-seed={areaConfig.seed}
      data-area-preview-stamps={areaPreview?.stamps.length ?? 0}
      data-measure-active={measureActive ? 'true' : 'false'}
      data-measure-mode={measure.mode}
      data-measure-points={measure.points.length}
      data-raster-capacity={capacity.level}
      data-raster-capacity-quota={capacity.quota}
      data-raster-capacity-used={capacity.used}
      data-raster-capacity-limit={capacity.limit}
      data-stroke-active={stroke.active ? 'true' : 'false'}
      data-stroke-layer={stroke.layerId ?? undefined}
      data-fullscreen={fullscreen.mode === null ? 'false' : 'true'}
      data-fullscreen-mode={fullscreen.mode ?? undefined}
      data-fullscreen-pending={fullscreen.pending ? 'true' : undefined}
      data-layers-open={layersOpen ? 'true' : 'false'}
      data-properties-open={propertiesOpen ? 'true' : 'false'}
      data-assets-open={assetsVisible ? 'true' : 'false'}
      data-active-tool={activeTool}
      data-earth-sea-active={earthSeaActive}
      data-earth-sea-mode={earthSeaMode ?? undefined}
    >
      <header className="wc-page__header wc-map-viewer__bar wc-raster-editor__bar">
        <div className="wc-map-viewer__identity wc-raster-editor__identity">
          <h2 className="wc-map-viewer__title" id="wc-map-title" tabIndex={-1}>
            {title}
          </h2>
          <div
            className="wc-raster-editor__meta"
            onBlur={(event) => {
              if (
                !event.currentTarget.contains(
                  event.relatedTarget as Node | null,
                )
              ) {
                setMetadataOpen(false);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && metadataOpen) {
                event.stopPropagation();
                setMetadataOpen(false);
                metadataButtonRef.current?.focus();
              }
            }}
          >
            <button
              type="button"
              className="wc-raster-editor__meta-trigger"
              ref={metadataButtonRef}
              aria-expanded={metadataOpen}
              aria-controls={metadataOpen ? metadataPanelId : undefined}
              title={copy.canvasSummary(sizePlain)}
              data-raster-action="metadata"
              onClick={() => {
                setMetadataOpen((current) => !current);
              }}
            >
              <span className="wc-raster-editor__meta-item">
                {messages.maps.form.typeRaster}
              </span>
              <span
                className="wc-raster-editor__meta-item"
                data-raster-size="true"
              >
                {sizeLabel}
              </span>
              <span
                className="wc-raster-editor__meta-item"
                data-raster-scale-value="true"
              >
                {formats.formatNumber(metersPerPixel)} {copy.scale.unit}
              </span>
              <span className="wc-raster-editor__meta-caret" aria-hidden="true">
                <CaretDownIcon />
              </span>
            </button>
            {metadataOpen ? (
              <div
                id={metadataPanelId}
                className="wc-raster-editor__meta-popover"
                role="group"
                aria-label={copy.scale.title}
              >
                <p className="wc-raster-editor__meta-line">
                  <span className="wc-raster-editor__meta-key">
                    {copy.scale.label}
                  </span>
                  <span className="wc-raster-editor__meta-value">
                    {formats.formatNumber(metersPerPixel)} {copy.scale.unit}
                  </span>
                </p>
                {scaleLabel !== null ? (
                  <p className="wc-raster-editor__meta-line">
                    <span className="wc-raster-editor__meta-key">
                      {editorScale.label}
                    </span>
                    <span className="wc-raster-editor__meta-value">
                      {scaleLabel}
                    </span>
                  </p>
                ) : null}
                <p
                  className="wc-raster-editor__panel-summary"
                  data-raster-scale-summary
                >
                  {scaleSizeSummary}
                </p>
                <label className="wc-raster-editor__scale-field">
                  <span>{copy.scale.label}</span>
                  <span className="wc-raster-editor__scale-input">
                    <input
                      id={scaleInputId}
                      type="number"
                      min={0}
                      step="any"
                      inputMode="decimal"
                      value={scaleText}
                      disabled={!ready}
                      aria-describedby={`${scaleHelpId}${
                        scaleError === null ? '' : ` ${scaleErrorId}`
                      }`}
                      aria-invalid={scaleError === null ? undefined : true}
                      data-raster-scale="true"
                      onChange={(event) => {
                        setScaleDraft({
                          mapId: detail.id,
                          source: metersPerPixel,
                          text: event.target.value,
                        });
                        setScaleAttempted(false);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          commitScale();
                        }
                      }}
                    />
                    <span aria-hidden="true">{copy.scale.unit}</span>
                  </span>
                </label>
                <p className="wc-raster-editor__panel-hint" id={scaleHelpId}>
                  {copy.scale.hint}
                </p>
                {scaleError === null ? null : (
                  <p
                    className="wc-raster-editor__panel-error"
                    id={scaleErrorId}
                    role="alert"
                  >
                    {scaleError}
                  </p>
                )}
                <div className="wc-raster-editor__scale-actions">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!ready}
                    data-raster-action="scale-apply"
                    onClick={commitScale}
                  >
                    {copy.scale.apply}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    data-raster-action="scale-cancel"
                    onClick={cancelScale}
                  >
                    {copy.scale.cancel}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {fatal ? null : (
          <div className="wc-raster-editor__bar-actions">
            <div
              className="wc-raster-editor__toolbar-group"
              role="group"
              aria-label={copy.toolbar.documentGroup}
            >
              <Button
                variant="secondary"
                size="sm"
                className="wc-raster-editor__save"
                disabled={!ready || save.state === 'conflict'}
                aria-keyshortcuts="Control+S"
                aria-describedby={
                  save.state === 'conflict' ? saveConflictHintId : undefined
                }
                title={
                  save.state === 'conflict'
                    ? copy.save.conflictBlocked
                    : undefined
                }
                data-raster-action="save"
                onClick={() => {
                  void documentActions.saveNow();
                }}
              >
                <SaveIcon />
                {copy.toolbar.save}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={exportPending}
                disabled={!ready}
                data-raster-action="export"
                onClick={onExport}
              >
                {exportPending
                  ? messages.maps.editor.export.pending
                  : messages.maps.editor.export.submit}
              </Button>
              {/*
               * Deshacer y Rehacer viven en el grupo de documento, pero se
               * mantienen dentro de un subgrupo «Historial» para no perder el
               * nombre accesible con el que se agrupan sus botones.
               */}
              <div
                className="wc-raster-editor__toolbar-group"
                role="group"
                aria-label={messages.maps.editor.toolbar.historyGroup}
              >
                <IconButton
                  label={messages.maps.editor.toolbar.undo}
                  tooltip={copy.toolbar.withShortcut(
                    messages.maps.editor.toolbar.undo,
                    messages.maps.editor.shortcuts.keys.undo,
                  )}
                  icon={<UndoIcon />}
                  disabled={
                    !ready ||
                    !documentState.canUndo ||
                    stroke.active ||
                    pathActive ||
                    erase.active ||
                    areaGesture.active ||
                    save.state === 'conflict'
                  }
                  aria-keyshortcuts="Control+Z Meta+Z"
                  data-raster-action="undo"
                  onClick={documentActions.undo}
                />
                <IconButton
                  label={messages.maps.editor.toolbar.redo}
                  tooltip={copy.toolbar.withShortcut(
                    messages.maps.editor.toolbar.redo,
                    messages.maps.editor.shortcuts.keys.redo,
                  )}
                  icon={<RedoIcon />}
                  disabled={
                    !ready ||
                    !documentState.canRedo ||
                    stroke.active ||
                    pathActive ||
                    erase.active ||
                    areaGesture.active ||
                    save.state === 'conflict'
                  }
                  aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
                  data-raster-action="redo"
                  onClick={documentActions.redo}
                />
              </div>
            </div>
          </div>
        )}
      </header>

      {fatal ? null : (
        <div className="wc-raster-editor__toolbar" role="presentation">
          {/*
           * Las herramientas de dibujo viven en el rail vertical derecho y la
           * cámara en la píldora del pie; la barra conserva el chip del asset
           * activo junto al tamaño real y la pantalla completa.
           */}
          {activeAsset !== null ? (
            <div
              className="wc-raster-editor__toolbar-group"
              role="group"
              aria-label={copy.assets.toolGroup}
            >
              <div
                className="wc-raster-editor__active-asset"
                data-active-asset={activeAsset.id}
                data-asset-category={activeAsset.category}
                data-asset-pivot-x={String(activeAsset.pivot.x)}
                data-asset-pivot-y={String(activeAsset.pivot.y)}
              >
                <span
                  className="wc-raster-editor__active-asset-preview"
                  aria-hidden="true"
                >
                  <span
                    className="wc-raster-editor__asset-pivot-marker"
                    data-pivot-marker="true"
                    style={{
                      left: `${Math.round(activeAsset.pivot.x * 100)}%`,
                      top: `${Math.round(activeAsset.pivot.y * 100)}%`,
                    }}
                  />
                </span>
                <span className="wc-raster-editor__active-asset-label">
                  {copy.assets.activeChip(
                    activeAsset.name,
                    copy.assets.categories[activeAsset.category],
                  )}
                </span>
                <IconButton
                  size="sm"
                  label={copy.assets.clearNamed(activeAsset.name)}
                  tooltip={copy.assets.clearNamed(activeAsset.name)}
                  icon={<ClearAssetIcon />}
                  data-asset-action="clear"
                  onClick={() => {
                    handleSelectAsset(null);
                  }}
                />
              </div>
            </div>
          ) : null}

          <div
            className="wc-raster-editor__toolbar-group"
            role="group"
            aria-label={copy.toolbar.viewGroup}
          >
            <Button
              variant="ghost"
              size="sm"
              className="wc-raster-editor__actual-size"
              aria-describedby={actualSizeHintId}
              aria-keyshortcuts="1"
              title={copy.toolbar.withShortcut(copy.toolbar.actualSize, '1')}
              disabled={!ready}
              data-raster-action="actual-size"
              onClick={() => {
                actions.actualSize();
                announce(copy.announce.actualSize);
              }}
            >
              {copy.toolbar.actualSizeShort}
            </Button>
            <p className="wc-visually-hidden" id={actualSizeHintId}>
              {copy.toolbar.actualSize}
            </p>
            <IconButton
              ref={fullscreenButtonRef}
              data-fullscreen-toggle="true"
              label={
                fullscreen.mode === null
                  ? copy.toolbar.fullscreen
                  : copy.toolbar.exitFullscreen
              }
              tooltip={copy.toolbar.withShortcut(
                fullscreen.mode === null
                  ? copy.toolbar.fullscreen
                  : copy.toolbar.exitFullscreen,
                'F11',
              )}
              icon={
                fullscreen.mode === null ? (
                  <FullscreenIcon />
                ) : (
                  <ExitFullscreenIcon />
                )
              }
              pressed={fullscreen.mode !== null}
              loading={fullscreen.pending}
              disabled={!ready}
              aria-keyshortcuts="F11"
              onClick={fullscreen.toggle}
            />
          </div>

          <div
            className="wc-raster-editor__toolbar-group"
            role="group"
            aria-label={messages.maps.editor.toolbar.panelsGroup}
          >
            <IconButton
              label={copy.layers.title}
              tooltip={copy.layers.title}
              icon={<LayersIcon />}
              aria-expanded={layersOpen}
              aria-controls={layersOpen ? layersPanelId : undefined}
              data-raster-action="toggle-layers"
              onClick={() => {
                setLayersOpen((current) => !current);
              }}
            />
            <IconButton
              label={messages.maps.editor.properties.title}
              tooltip={messages.maps.editor.properties.title}
              icon={<PropertiesIcon />}
              aria-expanded={propertiesOpen}
              aria-controls={propertiesOpen ? propertiesPanelId : undefined}
              data-raster-action="toggle-properties"
              onClick={() => {
                if (propertiesOpen) {
                  // El cajón vive dentro del inspector: al cerrarlo se
                  // desmonta también para no dejar estado abierto invisible.
                  setAssetsOpen(false);
                  setPropertiesOpen(false);

                  return;
                }

                setPropertiesOpen(true);
              }}
            />
          </div>
        </div>
      )}

      {conflictBanner}

      {fatal ? (
        <section className="wc-map-viewer__stage wc-raster-editor__stage">
          {status === 'not-found' ? (
            <EditorAlert
              title={messages.maps.editor.canvas.notFoundTitle}
              description={messages.maps.editor.canvas.notFoundDescription}
            >
              <Button variant="secondary" onClick={onBack}>
                {messages.maps.editor.canvas.backToMaps}
              </Button>
            </EditorAlert>
          ) : status === 'invalid' ? (
            <EditorAlert
              title={messages.maps.editor.canvas.invalidTitle}
              description={messages.maps.editor.canvas.invalidDescription}
            >
              <Button variant="secondary" onClick={onBack}>
                {messages.maps.editor.canvas.backToMaps}
              </Button>
            </EditorAlert>
          ) : status === 'load-error' ? (
            <EditorAlert
              title={messages.maps.editor.canvas.loadErrorTitle}
              description={messages.maps.editor.canvas.loadErrorDescription}
            >
              <Button variant="secondary" onClick={actions.recheck}>
                {messages.maps.editor.canvas.retry}
              </Button>
              <Button variant="ghost" onClick={onBack}>
                {messages.maps.editor.canvas.backToMaps}
              </Button>
            </EditorAlert>
          ) : status === 'lost' ? (
            <EditorAlert
              title={copy.lost.title}
              description={copy.lost.description}
            >
              <Button variant="secondary" onClick={actions.recheck}>
                {copy.unsupported.recheck}
              </Button>
              <Button variant="ghost" onClick={onBack}>
                {messages.maps.editor.canvas.backToMaps}
              </Button>
            </EditorAlert>
          ) : (
            <EditorAlert
              title={copy.unsupported.title}
              description={copy.unsupported.description}
            >
              <Button variant="secondary" onClick={actions.recheck}>
                {copy.unsupported.recheck}
              </Button>
              <Button variant="ghost" onClick={onBack}>
                {messages.maps.editor.canvas.backToMaps}
              </Button>
            </EditorAlert>
          )}
        </section>
      ) : (
        <div className="wc-map-viewer__body wc-raster-editor__body">
          <section
            className="wc-map-viewer__stage wc-raster-editor__stage"
            aria-labelledby="wc-map-title"
            aria-busy={status === 'loading' ? true : undefined}
          >
            <div className="wc-map-viewer__canvas-frame">
              <div
                ref={(node) => {
                  wheelRef.current = node;
                  surfaceRef.current = node;
                  setContainerRef(node);
                }}
                className="wc-map-viewer__canvas wc-raster-editor__surface"
                role="group"
                tabIndex={ready ? 0 : -1}
                aria-label={copy.canvasLabel(title)}
                aria-describedby={`${helpId} ${summaryId}`}
                data-panning={panning ? 'true' : 'false'}
                data-space-pan={spacePressed ? 'true' : 'false'}
                data-measure-surface={measureActive ? 'true' : 'false'}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onLostPointerCapture={handleLostPointerCapture}
                onPointerLeave={() => {
                  if (panOriginRef.current === null) {
                    setPanning(false);
                  }

                  setBrushCursor(null);
                }}
                onKeyDown={handleSurfaceKeyDown}
              >
                <canvas
                  ref={setCanvasRef}
                  className="wc-raster-editor__canvas"
                  data-testid="raster-editor-canvas"
                  aria-hidden="true"
                />

                <div
                  className="wc-raster-editor__paper"
                  style={{
                    left: `${paper.left}px`,
                    top: `${paper.top}px`,
                    width: `${paper.width}px`,
                    height: `${paper.height}px`,
                  }}
                >
                  {showGrid ? (
                    <span
                      className="wc-raster-editor__grid"
                      aria-hidden="true"
                      style={{
                        backgroundImage: gridImage.join(', '),
                        backgroundSize: gridSize.join(', '),
                      }}
                    />
                  ) : null}
                </div>

                <canvas
                  ref={setOperationsCanvasRef}
                  className="wc-raster-editor__canvas wc-raster-editor__operations"
                  data-testid="raster-editor-operations"
                  aria-hidden="true"
                />

                {strokeVisible ? (
                  <svg
                    className="wc-raster-editor__measure"
                    data-raster-stroke="overlay"
                    data-raster-stroke-points={stroke.points.length}
                    data-raster-stroke-size={String(previewBrush.size)}
                    data-raster-stroke-color={previewBrush.color}
                    data-raster-stroke-opacity={String(previewBrush.opacity)}
                    aria-hidden="true"
                  >
                    {strokeDot !== undefined ? (
                      <circle
                        cx={strokeDot.x}
                        cy={strokeDot.y}
                        r={strokeRadius}
                        fill={previewBrush.color}
                        fillOpacity={previewBrush.opacity}
                      />
                    ) : (
                      <polyline
                        points={strokePolyline}
                        fill="none"
                        stroke={previewBrush.color}
                        strokeOpacity={previewBrush.opacity}
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </svg>
                ) : null}

                {(eraseMode || (areaMode && areaTool === 'erase')) &&
                eraseScreenPoints.length > 0 ? (
                  <svg
                    className="wc-raster-editor__measure"
                    data-raster-erase="overlay"
                    data-raster-erase-points={eraseScreenPoints.length}
                    data-raster-erase-operations={erase.operations.length}
                    aria-hidden="true"
                  >
                    <defs>
                      <pattern
                        id={erasePatternId}
                        width={ERASER_PREVIEW_TILE}
                        height={ERASER_PREVIEW_TILE}
                        patternUnits="userSpaceOnUse"
                      >
                        <rect
                          width={ERASER_PREVIEW_CELL}
                          height={ERASER_PREVIEW_CELL}
                          fill={ERASER_PREVIEW_COLOR}
                          fillOpacity="0.32"
                        />
                        <rect
                          x={ERASER_PREVIEW_CELL}
                          y={ERASER_PREVIEW_CELL}
                          width={ERASER_PREVIEW_CELL}
                          height={ERASER_PREVIEW_CELL}
                          fill={ERASER_PREVIEW_COLOR}
                          fillOpacity="0.32"
                        />
                        <rect
                          x={ERASER_PREVIEW_CELL}
                          width={ERASER_PREVIEW_CELL}
                          height={ERASER_PREVIEW_CELL}
                          fill={ERASER_PREVIEW_COLOR}
                          fillOpacity="0.1"
                        />
                        <rect
                          y={ERASER_PREVIEW_CELL}
                          width={ERASER_PREVIEW_CELL}
                          height={ERASER_PREVIEW_CELL}
                          fill={ERASER_PREVIEW_COLOR}
                          fillOpacity="0.1"
                        />
                      </pattern>
                    </defs>
                    {erasePreviewRects.map((rect) => (
                      <rect
                        key={rect.id}
                        data-raster-erase-operation={rect.id}
                        x={rect.x}
                        y={rect.y}
                        width={rect.width}
                        height={rect.height}
                        fill={`url(#${erasePatternId})`}
                        stroke={ERASER_PREVIEW_COLOR}
                        strokeOpacity="0.5"
                        strokeDasharray="3 3"
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                    {eraseScreenPoints.length >= 2 ? (
                      <polyline
                        points={erasePolyline}
                        fill="none"
                        stroke={ERASER_PREVIEW_COLOR}
                        strokeOpacity="0.35"
                        strokeWidth={eraseWidth}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : null}
                    {eraseScreenPoints.map((point, index) => (
                      <circle
                        // El orden de los puntos es la identidad del gesto.
                        key={index}
                        cx={point.x}
                        cy={point.y}
                        r={eraseRadius}
                        fill="none"
                        stroke={ERASER_PREVIEW_COLOR}
                        strokeDasharray="3 3"
                      />
                    ))}
                  </svg>
                ) : null}

                {areaPreview !== null && areaPreviewRect !== null ? (
                  <svg
                    className="wc-raster-editor__measure"
                    data-raster-area="overlay"
                    data-raster-area-stamps={areaPreview.stamps.length}
                    data-raster-area-requested={areaPreview.requested}
                    data-raster-area-dropped={areaPreview.dropped}
                    aria-hidden="true"
                  >
                    <rect
                      data-raster-area-bounds="true"
                      x={areaPreviewRect.x}
                      y={areaPreviewRect.y}
                      width={areaPreviewRect.width}
                      height={areaPreviewRect.height}
                      fill="none"
                      stroke="#2e5b45"
                      strokeOpacity="0.7"
                      strokeDasharray="4 4"
                      vectorEffect="non-scaling-stroke"
                    />
                    {areaPreview.stamps
                      .slice(0, AREA_PREVIEW_MAX_STAMPS)
                      .map((stamp, index) => {
                        const center = documentToScreen(
                          camera,
                          viewport,
                          stamp,
                        );

                        return (
                          <circle
                            // El orden del reparto identifica la vista previa.
                            key={index}
                            cx={center.x}
                            cy={center.y}
                            r={Math.max(
                              1,
                              areaStampRadius * stamp.scale * camera.scale,
                            )}
                            fill="rgba(46, 91, 69, 0.18)"
                            stroke="#2e5b45"
                            strokeOpacity="0.5"
                            vectorEffect="non-scaling-stroke"
                          />
                        );
                      })}
                  </svg>
                ) : null}

                {pathActive ? (
                  <svg
                    className="wc-raster-editor__measure"
                    data-raster-path="overlay"
                    data-raster-path-points={path.points.length}
                    data-raster-path-color={pathColor}
                    data-raster-path-width={String(path.width ?? '')}
                    aria-hidden="true"
                  >
                    {pathScreenPoints.length >= 2 ? (
                      <polyline
                        points={pathPolyline}
                        fill="none"
                        stroke={pathColor}
                        strokeWidth={pathWidth}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : null}
                    {pathScreenPoints.map((point, index) => (
                      <circle
                        // El orden de los puntos es la identidad del borrador.
                        key={index}
                        cx={point.x}
                        cy={point.y}
                        r={Math.max(3, pathWidth / 2)}
                        fill={pathColor}
                      />
                    ))}
                  </svg>
                ) : null}

                {measureActive ? (
                  <svg
                    className="wc-raster-editor__measure"
                    data-raster-measure="overlay"
                    aria-hidden="true"
                  >
                    {measure.mode === 'area' &&
                    measureScreenPoints.length >= 3 ? (
                      <polygon
                        className="wc-raster-editor__measure-area"
                        points={measurePolyline}
                      />
                    ) : null}
                    {measure.mode === 'distance' &&
                    measureScreenPoints.length >= 2 ? (
                      <polyline
                        className="wc-raster-editor__measure-line"
                        points={measurePolyline}
                      />
                    ) : null}
                    {measureScreenPoints.map((point, index) => (
                      <circle
                        // El orden de los puntos es la identidad de la medida.
                        key={index}
                        className="wc-raster-editor__measure-point"
                        cx={point.x}
                        cy={point.y}
                        r={4}
                      />
                    ))}
                    {measure.finished ? null : (
                      <g
                        className="wc-raster-editor__measure-cursor"
                        data-raster-measure-cursor="true"
                      >
                        <circle
                          className="wc-raster-editor__measure-cursor-ring"
                          cx={cursorScreen.x}
                          cy={cursorScreen.y}
                          r={7}
                        />
                        <line
                          className="wc-raster-editor__measure-cursor-line"
                          x1={cursorScreen.x - 11}
                          y1={cursorScreen.y}
                          x2={cursorScreen.x + 11}
                          y2={cursorScreen.y}
                        />
                        <line
                          className="wc-raster-editor__measure-cursor-line"
                          x1={cursorScreen.x}
                          y1={cursorScreen.y - 11}
                          x2={cursorScreen.x}
                          y2={cursorScreen.y + 11}
                        />
                      </g>
                    )}
                  </svg>
                ) : null}

                {brushCursorPosition !== null ? (
                  <svg
                    className="wc-raster-editor__brush-cursor"
                    data-raster-brush-cursor="true"
                    data-raster-brush-cursor-size={String(previewBrush.size)}
                    aria-hidden="true"
                  >
                    <circle
                      className="wc-raster-editor__brush-cursor-ring--outer"
                      cx={brushCursorPosition.x}
                      cy={brushCursorPosition.y}
                      r={brushCursorRadius}
                    />
                    <circle
                      className="wc-raster-editor__brush-cursor-ring--inner"
                      cx={brushCursorPosition.x}
                      cy={brushCursorPosition.y}
                      r={brushCursorRadius}
                    />
                    <circle
                      className="wc-raster-editor__brush-cursor-dot"
                      cx={brushCursorPosition.x}
                      cy={brushCursorPosition.y}
                      r={1.5}
                    />
                  </svg>
                ) : null}

                {status === 'empty' ? (
                  <div className="wc-raster-editor__empty" data-empty-badge>
                    <p className="wc-raster-editor__empty-title">
                      {copy.empty.badge}
                    </p>
                    <p className="wc-raster-editor__empty-description">
                      {copy.empty.description}
                    </p>
                  </div>
                ) : null}
              </div>

              {status === 'loading' ? (
                <div className="wc-map-viewer__plate" role="status">
                  <p className="wc-map-viewer__plate-title">{copy.loading}</p>
                </div>
              ) : null}

              <p className="wc-visually-hidden" id={summaryId}>
                {copy.canvasSummary(sizePlain)}
              </p>

              {/*
               * Panel de propiedades flotante sobre el lienzo. Se monta solo
               * cuando está abierto (no se oculta con `hidden`): sus controles
               * avanzados no deben existir en el DOM cerrado.
               */}
              {propertiesOpen ? (
                <section
                  id={propertiesPanelId}
                  className="wc-raster-editor__panel wc-raster-editor__properties"
                  data-properties-panel="true"
                  aria-labelledby={propertiesTitleId}
                >
                  <div className="wc-raster-editor__panel-heading">
                    <h3
                      className="wc-raster-editor__panel-title"
                      id={propertiesTitleId}
                    >
                      {messages.maps.editor.properties.title}
                    </h3>
                    <span
                      className="wc-raster-editor__properties-tool"
                      data-active-tool={activeTool}
                    >
                      {activeToolLabel}
                    </span>
                  </div>
                  <div
                    className="wc-raster-editor__properties-body"
                    data-active-tool={activeTool}
                  >
                    {brushInspectorVisible ? (
                      <div
                        className="wc-raster-editor__toolbar-group wc-raster-editor__panel-section"
                        role="group"
                        aria-label={messages.maps.editor.toolbar.drawGroup}
                        data-raster-brush="true"
                      >
                        <label>
                          <span>{editorLabel.sizeLabel}</span>
                          <input
                            type="range"
                            min={0.5}
                            max={1024}
                            step={0.5}
                            value={brush.size}
                            aria-label={editorLabel.sizeLabel}
                            aria-valuetext={editorLabel.sizeValue(
                              formats.formatNumber(brush.size),
                            )}
                            data-raster-brush="size"
                            disabled={!ready}
                            onChange={(event) => {
                              documentActions.setBrushSize(
                                Number(event.target.value),
                              );
                            }}
                          />
                          <span aria-hidden="true">
                            {editorLabel.sizeValue(
                              formats.formatNumber(brush.size),
                            )}
                          </span>
                        </label>
                        {brushColorVisible ? (
                          <label>
                            <span>{editorLabel.colorLabel}</span>
                            <input
                              type="color"
                              value={brush.color}
                              aria-label={editorLabel.colorLabel}
                              data-raster-brush="color"
                              disabled={!ready}
                              onChange={(event) => {
                                documentActions.setBrushColor(
                                  event.target.value,
                                );
                              }}
                            />
                          </label>
                        ) : null}
                        {brushOpacityVisible ? (
                          <label>
                            <span>{copy.layers.opacityShort}</span>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={1}
                              value={Math.round(brush.opacity * 100)}
                              aria-label={copy.layers.opacityShort}
                              aria-valuetext={copy.layers.opacityValue(
                                formats.formatNumber(
                                  Math.round(brush.opacity * 100),
                                ),
                              )}
                              data-raster-brush="opacity"
                              disabled={!ready}
                              onChange={(event) => {
                                documentActions.setBrushOpacity(
                                  Number(event.target.value) / 100,
                                );
                              }}
                            />
                            <span aria-hidden="true">
                              {copy.layers.opacityValue(
                                formats.formatNumber(
                                  Math.round(brush.opacity * 100),
                                ),
                              )}
                            </span>
                          </label>
                        ) : null}
                      </div>
                    ) : null}

                    {measureActive ? (
                      <div
                        className="wc-raster-editor__measure-mode wc-raster-editor__panel-section"
                        role="radiogroup"
                        aria-label={editorMeasure.modeGroup}
                        data-measure-mode-selector="true"
                        onKeyDown={(event) => {
                          if (
                            event.key !== 'ArrowLeft' &&
                            event.key !== 'ArrowRight' &&
                            event.key !== 'ArrowUp' &&
                            event.key !== 'ArrowDown'
                          ) {
                            return;
                          }

                          event.preventDefault();

                          const next =
                            measure.mode === 'distance' ? 'area' : 'distance';
                          const group = event.currentTarget;

                          documentActions.setMeasureMode(next);
                          window.requestAnimationFrame(() => {
                            group
                              .querySelector<HTMLElement>(
                                `[data-measure-mode-option="${next}"]`,
                              )
                              ?.focus();
                          });
                        }}
                      >
                        {(['distance', 'area'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            role="radio"
                            aria-checked={measure.mode === mode}
                            tabIndex={measure.mode === mode ? 0 : -1}
                            className="wc-raster-editor__mode-option"
                            data-measure-mode-option={mode}
                            onClick={() => {
                              documentActions.setMeasureMode(mode);
                            }}
                          >
                            {mode === 'distance'
                              ? editorMeasure.distance
                              : editorMeasure.area}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {areaMode ? (
                      <div
                        className="wc-raster-editor__toolbar-group wc-raster-editor__panel-section"
                        role="group"
                        aria-label={copy.area.group}
                        aria-describedby={
                          areaLayerEditable ? undefined : areaLayerHintId
                        }
                        data-raster-area-controls="true"
                      >
                        <div
                          className="wc-raster-editor__measure-mode"
                          role="radiogroup"
                          aria-label={copy.area.modeGroup}
                          data-area-mode-selector="true"
                          onKeyDown={(event) => {
                            if (
                              event.key !== 'ArrowLeft' &&
                              event.key !== 'ArrowRight' &&
                              event.key !== 'ArrowUp' &&
                              event.key !== 'ArrowDown'
                            ) {
                              return;
                            }

                            event.preventDefault();

                            const next: RasterAreaTool =
                              areaTool === 'paint' ? 'erase' : 'paint';
                            const group = event.currentTarget;

                            changeAreaTool(next);
                            window.requestAnimationFrame(() => {
                              group
                                .querySelector<HTMLElement>(
                                  `[data-area-mode-option="${next}"]`,
                                )
                                ?.focus();
                            });
                          }}
                        >
                          {(['paint', 'erase'] as const).map((tool) => (
                            <button
                              key={tool}
                              type="button"
                              role="radio"
                              aria-checked={areaTool === tool}
                              tabIndex={areaTool === tool ? 0 : -1}
                              className="wc-raster-editor__mode-option"
                              data-area-mode-option={tool}
                              onClick={() => {
                                changeAreaTool(tool);
                              }}
                            >
                              {tool === 'paint'
                                ? copy.area.paint
                                : copy.area.erase}
                            </button>
                          ))}
                        </div>
                        {areaTool === 'paint' ? (
                          <>
                            <label>
                              <span>{copy.area.stampLabel}</span>
                              <select
                                value={areaConfig.stamp}
                                aria-label={copy.area.stampLabel}
                                data-raster-area="stamp"
                                disabled={areaControlsDisabled}
                                onChange={(event) => {
                                  setAreaStamp(
                                    event.target.value === 'mountain'
                                      ? 'mountain'
                                      : 'forest',
                                  );
                                }}
                              >
                                <option value="forest">
                                  {copy.toolbar.forest}
                                </option>
                                <option value="mountain">
                                  {copy.toolbar.mountain}
                                </option>
                              </select>
                            </label>
                            <AreaRangeControl
                              id="radius"
                              label={copy.area.radiusLabel}
                              value={areaConfig.radius}
                              min={AREA_RADIUS_MIN}
                              max={AREA_RADIUS_MAX}
                              step={1}
                              valueText={copy.area.radiusValue(
                                formats.formatNumber(areaConfig.radius),
                              )}
                              disabled={areaControlsDisabled}
                              onChange={setAreaRadius}
                            />
                            <AreaRangeControl
                              id="density"
                              label={copy.area.densityLabel}
                              value={areaConfig.density}
                              min={AREA_DENSITY_MIN}
                              max={AREA_DENSITY_MAX}
                              step={1}
                              valueText={copy.area.densityValue(
                                formats.formatNumber(areaConfig.density),
                              )}
                              disabled={areaControlsDisabled}
                              onChange={setAreaDensity}
                            />
                            <AreaRangeControl
                              id="min-scale"
                              label={copy.area.minScaleLabel}
                              value={areaConfig.minScale}
                              min={AREA_SCALE_MIN}
                              max={AREA_SCALE_MAX}
                              step={0.1}
                              valueText={copy.area.scaleValue(
                                formats.formatNumber(areaConfig.minScale),
                              )}
                              disabled={areaControlsDisabled}
                              onChange={setAreaMinScale}
                            />
                            <AreaRangeControl
                              id="max-scale"
                              label={copy.area.maxScaleLabel}
                              value={areaConfig.maxScale}
                              min={AREA_SCALE_MIN}
                              max={AREA_SCALE_MAX}
                              step={0.1}
                              valueText={copy.area.scaleValue(
                                formats.formatNumber(areaConfig.maxScale),
                              )}
                              disabled={areaControlsDisabled}
                              onChange={setAreaMaxScale}
                            />
                            <AreaRangeControl
                              id="separation"
                              label={copy.area.separationLabel}
                              value={areaConfig.minSeparation}
                              min={AREA_SEPARATION_MIN}
                              max={AREA_SEPARATION_MAX}
                              step={1}
                              valueText={copy.area.separationValue(
                                formats.formatNumber(areaConfig.minSeparation),
                              )}
                              disabled={areaControlsDisabled}
                              onChange={setAreaSeparation}
                            />
                            <label>
                              <span>{copy.area.seedLabel}</span>
                              <input
                                type="number"
                                min={AREA_SEED_MIN}
                                max={AREA_SEED_MAX}
                                step={1}
                                value={areaConfig.seed}
                                aria-label={copy.area.seedLabel}
                                data-raster-area="seed"
                                disabled={areaControlsDisabled}
                                onChange={(event) => {
                                  setAreaSeed(Number(event.target.value));
                                }}
                              />
                            </label>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={areaControlsDisabled}
                              data-raster-action="area-regenerate-seed"
                              onClick={regenerateAreaSeed}
                            >
                              {copy.area.regenerateSeed}
                            </Button>
                          </>
                        ) : (
                          <span>{copy.area.eraseHint}</span>
                        )}
                        {!areaLayerEditable ? (
                          <span role="note" id={areaLayerHintId}>
                            {copy.area.layerUnavailable(
                              copy.layers.names[areaLayerId],
                            )}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {earthSeaActive ? (
                      <div
                        className="wc-raster-editor__toolbar-group wc-raster-editor__panel-section"
                        role="group"
                        aria-label={copy.earthSea.group}
                        aria-describedby={
                          earthSeaLayerUsable ? undefined : earthSeaLayerHintId
                        }
                        data-raster-earth-sea-controls="true"
                      >
                        <div
                          className="wc-raster-editor__measure-mode"
                          role="radiogroup"
                          aria-label={copy.earthSea.modeGroup}
                          data-earth-sea-mode-selector="true"
                          onKeyDown={handleEarthSeaModeKeyDown}
                        >
                          {EARTH_SEA_MODES.map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              role="radio"
                              aria-checked={earthSeaMode === mode}
                              tabIndex={earthSeaMode === mode ? 0 : -1}
                              className="wc-raster-editor__mode-option"
                              data-earth-sea-mode-option={mode}
                              onClick={() => {
                                changeEarthSeaMode(mode);
                              }}
                            >
                              {earthSeaModeLabels[mode]}
                            </button>
                          ))}
                        </div>
                        {earthSeaSmooth ? (
                          <span>{copy.earthSea.smoothHint}</span>
                        ) : null}
                        {!earthSeaLayerUsable ? (
                          <span role="note" id={earthSeaLayerHintId}>
                            {copy.earthSea.layerUnavailable(
                              copy.layers.names[activeLayerId],
                            )}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {labelMode ? (
                      <div className="wc-raster-editor__panel-section">
                        <label>
                          <span>{editorLabel.textLabel}</span>
                          <input
                            ref={labelInputRef}
                            type="text"
                            value={labelText}
                            // Nunca se interpreta como HTML: el texto se pinta
                            // con `fillText` y el esquema lo normaliza a texto
                            // plano.
                            maxLength={MAP_DOCUMENT_V4_LIMITS.maxTextLength}
                            aria-label={editorLabel.textLabel}
                            aria-invalid={labelError ? true : undefined}
                            aria-describedby={
                              labelError ? labelErrorId : undefined
                            }
                            data-raster-label="text"
                            disabled={!ready || capacityFull}
                            onChange={(event) => {
                              setLabelText(event.target.value);
                              setLabelError(false);
                            }}
                          />
                        </label>
                        {labelError ? (
                          <span role="alert" id={labelErrorId}>
                            {editorLabel.textRequired}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {!brushInspectorVisible &&
                    !measureActive &&
                    !areaMode &&
                    !earthSeaActive &&
                    !labelMode ? (
                      <p
                        className="wc-raster-editor__panel-hint"
                        data-inspector-empty="true"
                      >
                        {activeToolLabel}
                      </p>
                    ) : null}
                  </div>

                  {/*
                   * Cajón de la biblioteca de assets dentro del inspector.
                   * Mantiene las props y los callbacks del panel: el cajón
                   * solo decide dónde se monta y cuándo se cierra.
                   */}
                  {assetsOpen ? (
                    <div
                      className="wc-raster-editor__assets-drawer"
                      id={assetsDrawerId}
                      data-assets-drawer="true"
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          // El cajón es lo más interno: Escape lo cierra sin
                          // cancelar el gesto del lienzo.
                          event.stopPropagation();
                          closeAssets();
                        }
                      }}
                    >
                      <MapAssetsPanel
                        worldId={detail.worldId}
                        selectedAssetId={activeAsset?.id ?? null}
                        onSelectAsset={handleSelectAsset}
                        onClose={closeAssets}
                      />
                    </div>
                  ) : null}
                </section>
              ) : null}

              {/*
               * Dock de capas flotante a la izquierda del lienzo. El panel
               * interior conserva su rol complementary, su aria-label y su
               * alto completo; al cerrarse se desmonta en lugar de ocultarse.
               */}
              {layersOpen ? (
                <div
                  className="wc-raster-editor__layers-dock"
                  id={layersPanelId}
                  data-layers-dock="true"
                >
                  <RasterLayersPanel
                    layers={mapDocument.layers}
                    activeLayerId={activeLayerId}
                    activeLayerStatus={activeLayerStatus}
                    onSelectLayer={documentActions.setActiveLayer}
                    onToggleVisible={documentActions.setLayerVisible}
                    onToggleLocked={documentActions.setLayerLocked}
                    onOpacityChange={documentActions.setLayerOpacity}
                    onOpacityCommit={documentActions.announceLayerOpacity}
                    onMove={documentActions.moveLayer}
                  />
                </div>
              ) : null}

              {/*
               * Pie flotante: píldora compacta con cámara, guardado y acceso a
               * atajos, más los readouts transitorios en su propia región viva.
               * Vive dentro del marco del lienzo (position: relative) para
               * flotar solo sobre el papel, no sobre el rail ni el dock.
               */}
              <div
                className="wc-raster-editor__footer"
                data-raster-footer="true"
              >
                {hasReadouts ? (
                  <div className="wc-raster-editor__statusbar">
                    {/*
                      El span con role="status" ya anuncia cada cambio de estado
                      (pendiente → éxito/error), así que el texto no se duplica
                      en el anunciador oculto.
                    */}
                    {thumbnail !== 'idle' ? (
                      <span
                        role="status"
                        aria-atomic="true"
                        data-raster-thumbnail-state={thumbnail}
                      >
                        {messages.maps.viewer.thumbnail[thumbnail]}
                      </span>
                    ) : null}
                    {thumbnail === 'error' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        data-raster-action="retry-thumbnail"
                        onClick={() => {
                          documentActions.captureThumbnail();
                        }}
                      >
                        {messages.maps.editor.save.retry}
                      </Button>
                    ) : null}
                    {capacityNotice.length > 0 ? (
                      <span
                        data-raster-capacity-indicator={capacity.level}
                        data-raster-capacity-quota={capacity.quota}
                      >
                        {capacityNotice}
                      </span>
                    ) : null}
                    {measureActive ? (
                      <span
                        role="status"
                        data-raster-measure-readout
                        data-measure-pixels={
                          measure.mode === 'distance'
                            ? distance.pixels.toFixed(3)
                            : undefined
                        }
                        data-measure-meters={
                          measure.mode === 'distance'
                            ? distance.meters.toFixed(3)
                            : undefined
                        }
                        data-measure-square-pixels={
                          measure.mode === 'area'
                            ? area.squarePixels.toFixed(3)
                            : undefined
                        }
                        data-measure-square-meters={
                          measure.mode === 'area'
                            ? area.squareMeters.toFixed(3)
                            : undefined
                        }
                      >
                        {measureReadout}
                      </span>
                    ) : null}
                    {pathActive ? (
                      <span role="status" data-raster-path-readout>
                        {formats.plural(
                          path.points.length,
                          editorMeasure.points,
                        )}
                      </span>
                    ) : null}
                    {measure.finished ? (
                      <>
                        <span data-measure-finished>
                          {copy.measure.finishedLabel}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          data-raster-action="clear-measure"
                          onClick={documentActions.clearMeasure}
                        >
                          {copy.measure.clearAction}
                        </Button>
                      </>
                    ) : null}
                  </div>
                ) : null}

                {fullscreen.mode === 'window' ? (
                  <p
                    className="wc-raster-editor__fullscreen-notice"
                    data-fullscreen-notice="window"
                  >
                    {messages.maps.editor.fullscreen.windowFallback}
                  </p>
                ) : null}

                <div className="wc-raster-editor__pill" data-raster-pill="true">
                  <div
                    className="wc-raster-editor__pill-group"
                    role="group"
                    aria-label={messages.maps.editor.toolbar.viewGroup}
                  >
                    <IconButton
                      size="sm"
                      label={copy.toolbar.zoomOut}
                      tooltip={copy.toolbar.withShortcut(
                        copy.toolbar.zoomOut,
                        '-',
                      )}
                      icon={<ZoomOutIcon />}
                      disabled={!ready || atMin}
                      aria-keyshortcuts="-"
                      data-raster-action="zoom-out"
                      onClick={actions.zoomOut}
                    />
                    <span
                      className="wc-raster-editor__pill-zoom"
                      data-raster-zoom
                    >
                      {copy.status.zoom(String(zoomPercent(camera)))}
                    </span>
                    <IconButton
                      size="sm"
                      label={copy.toolbar.zoomIn}
                      tooltip={copy.toolbar.withShortcut(
                        copy.toolbar.zoomIn,
                        '+',
                      )}
                      icon={<ZoomInIcon />}
                      disabled={!ready || atMax}
                      aria-keyshortcuts="+"
                      data-raster-action="zoom-in"
                      onClick={actions.zoomIn}
                    />
                    <IconButton
                      size="sm"
                      label={copy.toolbar.fit}
                      tooltip={copy.toolbar.withShortcut(copy.toolbar.fit, '0')}
                      icon={<FitIcon />}
                      disabled={!ready}
                      aria-keyshortcuts="0"
                      data-raster-action="fit"
                      onClick={() => {
                        actions.fit();
                        announce(copy.announce.fit);
                      }}
                    />
                    <IconButton
                      size="sm"
                      label={copy.toolbar.grid}
                      tooltip={copy.toolbar.grid}
                      icon={<GridIcon />}
                      pressed={gridVisible}
                      disabled={!ready}
                      aria-pressed={gridVisible}
                      data-raster-action="grid"
                      onClick={toggleGrid}
                    />
                  </div>

                  <span
                    className="wc-raster-editor__pill-divider"
                    aria-hidden="true"
                  />

                  <div
                    className="wc-raster-editor__pill-group"
                    role="group"
                    aria-label={messages.maps.editor.save.groupLabel}
                  >
                    <span
                      className="wc-raster-editor__pill-save"
                      data-save-state={save.state}
                    >
                      <span
                        className="wc-raster-editor__pill-save-dot"
                        aria-hidden="true"
                      />
                      <span className="wc-raster-editor__pill-save-text">
                        {saveLabel}
                      </span>
                    </span>
                    {save.state === 'conflict' && !conflictBannerVisible ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        data-raster-action="show-conflict"
                        onClick={onResolveConflict}
                      >
                        {messages.maps.editor.save.resolveConflict}
                      </Button>
                    ) : null}
                    {save.state === 'error' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        data-raster-action="retry-save"
                        onClick={() => {
                          void documentActions.retrySave();
                        }}
                      >
                        {messages.maps.editor.save.retry}
                      </Button>
                    ) : null}
                  </div>

                  <span
                    className="wc-raster-editor__pill-divider"
                    aria-hidden="true"
                  />

                  <div
                    className="wc-raster-editor__shortcuts"
                    onBlur={(event) => {
                      if (
                        !event.currentTarget.contains(
                          event.relatedTarget as Node | null,
                        )
                      ) {
                        setShortcutsOpen(false);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && shortcutsOpen) {
                        event.stopPropagation();
                        setShortcutsOpen(false);
                        shortcutsButtonRef.current?.focus();
                      }
                    }}
                  >
                    <button
                      type="button"
                      ref={shortcutsButtonRef}
                      className="wc-raster-editor__pill-shortcuts"
                      aria-expanded={shortcutsOpen}
                      aria-controls={
                        shortcutsOpen ? shortcutsPanelId : undefined
                      }
                      data-raster-action="shortcuts"
                      onClick={() => {
                        setShortcutsOpen((current) => !current);
                      }}
                    >
                      {messages.maps.editor.shortcuts.open}
                    </button>
                    {shortcutsOpen ? (
                      <div
                        className="wc-raster-editor__shortcuts-popover"
                        id={shortcutsPanelId}
                        role="group"
                        aria-label={messages.maps.editor.shortcuts.title}
                      >
                        <p className="wc-raster-editor__shortcuts-text">
                          {helpText}
                        </p>
                        <Button
                          variant="ghost"
                          size="sm"
                          data-raster-action="close-shortcuts"
                          onClick={() => {
                            setShortcutsOpen(false);
                            shortcutsButtonRef.current?.focus();
                          }}
                        >
                          {messages.maps.editor.shortcuts.close}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>

                <p className="wc-visually-hidden" id={helpId}>
                  {helpText}
                </p>
              </div>
            </div>

            {/*
             * Rail vertical derecho: las nueve herramientas y el disparador de
             * la biblioteca de assets en una columna fija, fuera del marco del
             * lienzo para no tapar el papel ni los paneles flotantes. Conserva
             * los grupos, guardas y estados de cada botón; Navegar los
             * desactiva todos y deja el paneo normal.
             */}
            <div
              className="wc-raster-editor__rail"
              role="group"
              aria-label={messages.maps.editor.toolbar.cartographyGroup}
              data-raster-rail="true"
            >
              <div
                className="wc-raster-editor__rail-group"
                role="group"
                aria-label={copy.toolbar.stampGroup}
              >
                <IconButton
                  label={copy.toolbar.forest}
                  tooltip={copy.toolbar.forest}
                  icon={<ForestIcon />}
                  pressed={stampKind === 'forest'}
                  disabled={!ready || capacityFull}
                  data-raster-action="stamp-forest"
                  data-stamp-kind="forest"
                  onClick={() => toggleStamp('forest')}
                />
                <IconButton
                  label={copy.toolbar.mountain}
                  tooltip={copy.toolbar.mountain}
                  icon={<MountainIcon />}
                  pressed={stampKind === 'mountain'}
                  disabled={!ready || capacityFull}
                  data-raster-action="stamp-mountain"
                  data-stamp-kind="mountain"
                  onClick={() => toggleStamp('mountain')}
                />
                <IconButton
                  label={copy.area.toggle}
                  tooltip={copy.area.toggle}
                  icon={<AreaBrushIcon />}
                  pressed={areaMode}
                  disabled={!ready}
                  data-raster-action="area"
                  onClick={toggleArea}
                />
              </div>

              <div
                className="wc-raster-editor__rail-group"
                role="group"
                aria-label={copy.earthSea.group}
              >
                <IconButton
                  label={copy.earthSea.toggle}
                  tooltip={copy.earthSea.toggle}
                  icon={<EarthSeaIcon />}
                  pressed={earthSeaActive}
                  disabled={!ready}
                  data-raster-action="earth-sea"
                  onClick={toggleEarthSea}
                />
              </div>

              <div
                className="wc-raster-editor__rail-group"
                role="group"
                aria-label={copy.assets.title}
              >
                <IconButton
                  label={copy.assets.title}
                  tooltip={copy.assets.title}
                  icon={<AssetsIcon />}
                  aria-expanded={assetsVisible}
                  aria-controls={assetsVisible ? assetsDrawerId : undefined}
                  disabled={!ready}
                  data-raster-action="assets"
                  data-assets-toggle="true"
                  onClick={toggleAssets}
                />
              </div>

              <div
                className="wc-raster-editor__rail-group"
                role="group"
                aria-label={copy.layers.names.routes}
              >
                <IconButton
                  label={messages.maps.editor.toolbar.line}
                  tooltip={messages.maps.editor.toolbar.line}
                  icon={<LineToolIcon />}
                  pressed={pathActive}
                  disabled={!ready || !routesEditable || capacityFull}
                  aria-keyshortcuts="Enter Escape"
                  data-raster-action="path"
                  onClick={togglePath}
                />
              </div>

              <div
                className="wc-raster-editor__rail-group"
                role="group"
                aria-label={copy.toolbar.eraseGroup}
              >
                <IconButton
                  label={copy.toolbar.erase}
                  tooltip={copy.toolbar.erase}
                  icon={<EraseIcon />}
                  pressed={eraseMode}
                  disabled={!ready}
                  data-raster-action="erase"
                  onClick={toggleErase}
                />
              </div>

              <div
                className="wc-raster-editor__rail-group"
                role="group"
                aria-label={editorLabel.title}
              >
                <IconButton
                  label={editorLabel.title}
                  tooltip={editorLabel.title}
                  icon={<LabelIcon />}
                  pressed={labelMode}
                  disabled={!ready || capacityFull}
                  data-raster-action="label"
                  onClick={toggleLabel}
                />
              </div>

              <IconButton
                label={copy.toolbar.measure}
                tooltip={copy.toolbar.withShortcut(copy.toolbar.measure, 'M')}
                icon={<MeasureIcon />}
                pressed={measureActive}
                disabled={!ready}
                aria-keyshortcuts="M"
                data-raster-action="measure"
                onClick={toggleMeasure}
              />

              <IconButton
                label={copy.toolbar.navigate}
                tooltip={copy.toolbar.navigate}
                icon={<NavigateIcon />}
                pressed={navigateActive}
                disabled={!ready}
                data-raster-action="navigate"
                onClick={activateNavigate}
              />
            </div>
          </section>
        </div>
      )}

      <p className="wc-visually-hidden" id={saveConflictHintId}>
        {copy.save.conflictBlocked}
      </p>

      {alert.length > 0 ? (
        <p className="wc-visually-hidden" role="alert" aria-atomic="true">
          {alert}
        </p>
      ) : null}

      <p
        className="wc-visually-hidden"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </p>

      <p
        className="wc-visually-hidden"
        id="wc-raster-editor-announcer"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {localAnnouncement}
      </p>

      <p
        className="wc-visually-hidden"
        data-raster-capacity-announcer={capacity.level}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {capacityAnnouncement}
      </p>
    </div>
  );
}
