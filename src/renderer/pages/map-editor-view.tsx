/**
 * Editor de mapas (#154) — vista presentacional.
 *
 * No importa MapLibre ni Terra Draw: recibe el estado y las acciones del hook y
 * pinta la barra, la banda, el lienzo, la barra de estado y el panel. El
 * contenedor del mapa llega por `containerRef`, de modo que la vista se puede
 * probar en jsdom igual que el visor de #153.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import type { MapDetail } from '../../shared/contracts/maps';
import type { MapDocument, MapLayer } from '../../shared/maps/document';
import { MAP_COLOR_TOKENS } from '../../shared/maps/kinds';
import { DEFAULT_MAP_STYLE } from '../../shared/maps/style';
import type { MapEditorActions, MapEditorState } from '../hooks/use-map-editor';
import { useI18n } from '../i18n/provider';
import type { MessageCatalog } from '../messages';
import { MAP_EDITOR_CANVAS_HELP_ID } from '../maps/accessibility';
import { labelHaloWidth } from '../maps/editor/labels';
import { buildLegendEntries, overlayLegendRows } from '../maps/editor/legend';
import {
  formatMeasureAreaValue,
  formatMeasureDistanceValue,
  formatScaleBarValue,
} from '../maps/editor/measure';
import { chooseScaleBar, metersPerPixel } from '../maps/editor/scale-bar';
import type { MapEditorTool } from '../maps/editor/shortcuts';
import {
  countFeaturesByLayer,
  hasVisibleFeatures,
  visibleFeatureCount,
} from '../maps/layers';
import { Button } from '../components/button';
import { Menu } from '../components/menu';
import { MapBackgroundDialog } from '../components/maps/map-background-dialog';
import { MapConflictBanner } from '../components/maps/map-conflict-banner';
import { MapExportDialog } from '../components/maps/map-export-dialog';
import { MapMeasureMode } from '../components/maps/map-measure-mode';
import {
  MapLayerCreateDialog,
  MapLayerDeleteDialog,
  MapLayerRenameDialog,
} from '../components/maps/map-layer-dialogs';
import {
  MAP_EDITOR_TOOL_DATA,
  MapEditorToolbar,
  MapShortcutsDialog,
} from '../components/maps/map-editor-toolbar';
import { MapEditorLayers } from '../components/maps/map-editor-layers';
import { MapEditorProperties } from '../components/maps/map-editor-properties';

/** Estado de pantalla del editor, ya resuelto por la página. */
export type MapEditorScreenStatus =
  | 'loading'
  | 'ready'
  | 'error'
  | 'not-found'
  | 'invalid'
  | 'webgl'
  | 'engine'
  | 'safe-mode';

export interface MapEditorViewProps {
  readonly status: MapEditorScreenStatus;
  readonly detail: MapDetail | null;
  readonly state: MapEditorState;
  readonly actions: MapEditorActions;
  readonly containerRef: RefObject<HTMLDivElement | null>;
  readonly onBack: () => void;
  readonly onRetryLoad: () => void;
  readonly onRetryEngine: () => void;
}

type FocusRequest =
  | { readonly kind: 'layer'; readonly id: string }
  | { readonly kind: 'active' }
  | { readonly kind: 'new' }
  | null;

/** Pantalla completa nativa (Fullscreen API) o de ventana (respaldo). */
type FullscreenMode = 'native' | 'window';

/**
 * Margen para que la Fullscreen API confirme la entrada.
 *
 * Electron puede dejar la promesa de `requestFullscreen` pendiente para
 * siempre si la ventana no puede pasar a pantalla completa (por ejemplo, en
 * un entorno sin foco). Pasado este tiempo se usa el modo de ventana, que no
 * depende del permiso del sistema.
 */
const FULLSCREEN_REQUEST_TIMEOUT_MS = 300;

interface EditorAlertProps {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}

function EditorAlert({ title, description, children }: EditorAlertProps) {
  return (
    <section className="wc-alert" role="alert">
      <h2 className="wc-alert__title">{title}</h2>
      <p>{description}</p>
      <div className="wc-alert__actions">{children}</div>
    </section>
  );
}

function toolLabel(
  tool: MapEditorTool,
  copy: MessageCatalog['maps']['editor']['toolbar'],
): string {
  switch (tool) {
    case 'select':
      return copy.select;
    case 'point':
      return copy.point;
    case 'linestring':
      return copy.line;
    case 'polygon':
      return copy.polygon;
    case 'rectangle':
      return copy.rectangle;
    case 'circle':
      return copy.circle;
    case 'measure':
      return copy.measure;
    default:
      return copy.select;
  }
}

export function MapEditorView({
  status,
  detail,
  state,
  actions,
  containerRef,
  onBack,
  onRetryLoad,
  onRetryEngine,
}: MapEditorViewProps) {
  const { messages, formats } = useI18n();
  const editorCopy = messages.maps.editor;
  const toolbarCopy = editorCopy.toolbar;
  const documentState: MapDocument | null = state.document;
  const layers = documentState?.layers ?? [];
  const features = documentState?.features ?? [];
  const counts = countFeaturesByLayer(documentState);
  const visibility = Object.fromEntries(
    layers.map((layer) => [layer.id, layer.visible]),
  );
  const activeLayer =
    layers.find((layer) => layer.id === state.activeLayerId) ?? null;
  const title = detail?.name ?? editorCopy.fallbackTitle;
  const ready = status === 'ready';
  const mapReady = ready && state.status === 'ready';
  const layerCount = layers.length;
  const featureCount = features.length;
  const visibleLayers = layers.filter((layer) => layer.visible).length;
  const hasVisibleLayers = visibleLayers > 0;
  const canImport =
    activeLayer !== null && activeLayer.visible && !activeLayer.locked;
  const canFit = hasVisibleFeatures(documentState, visibility);
  const visibleCount = visibleFeatureCount(documentState, visibility);
  const measureActive = state.measure.active || state.measure.points.length > 0;
  const measureMode = state.measure.mode;
  const measureTool = editorCopy.measure.tool;
  const measureModeLabel =
    measureMode === 'area'
      ? editorCopy.measure.area
      : editorCopy.measure.distance;
  const measureSegments: string[] = [measureTool];
  const measurePoints = state.measure.points.length;

  if (measureActive) {
    const areaMode = measureMode === 'area';

    if (measurePoints === 0) {
      measureSegments.push(measureModeLabel, editorCopy.measure.emptyHint);
    } else if (state.measure.finished) {
      if (areaMode) {
        measureSegments.push(
          editorCopy.measure.readout(
            editorCopy.measure.area,
            formatMeasureAreaValue(
              state.measure.areaM2,
              formats.formatNumber,
              editorCopy.measure.unit,
            ),
          ),
          editorCopy.measure.readout(
            editorCopy.measure.perimeter,
            formatMeasureDistanceValue(
              state.measure.perimeterMeters,
              formats.formatNumber,
              editorCopy.measure.unit,
            ),
          ),
        );
      } else {
        measureSegments.push(
          editorCopy.measure.readout(
            editorCopy.measure.distance,
            formatMeasureDistanceValue(
              state.measure.distanceMeters,
              formats.formatNumber,
              editorCopy.measure.unit,
            ),
          ),
        );
      }
    } else {
      measureSegments.push(
        formats.plural(measurePoints, editorCopy.measure.points),
      );

      if (areaMode && measurePoints >= 3) {
        measureSegments.push(
          formatMeasureAreaValue(
            state.measure.areaM2,
            formats.formatNumber,
            editorCopy.measure.unit,
          ),
        );
      } else if (!areaMode && measurePoints >= 2) {
        measureSegments.push(
          formatMeasureDistanceValue(
            state.measure.distanceMeters,
            formats.formatNumber,
            editorCopy.measure.unit,
          ),
        );
      }
    }
  }

  const centerLatitude =
    state.bounds === null
      ? null
      : (state.bounds.south + state.bounds.north) / 2;
  const scaleBar =
    state.zoom === null || centerLatitude === null
      ? null
      : chooseScaleBar(metersPerPixel(state.zoom, centerLatitude));
  const scaleText =
    scaleBar === null
      ? null
      : formatScaleBarValue(
          scaleBar.meters,
          formats.formatNumber,
          editorCopy.measure.unit,
        );
  const legendEntries =
    documentState === null
      ? []
      : buildLegendEntries(
          documentState,
          layers.filter((layer) => layer.visible).map((layer) => layer.id),
          detail?.style ?? DEFAULT_MAP_STYLE,
        );
  const legendOverlay = overlayLegendRows(legendEntries, 6);
  const legendTitleId = 'wc-map-legend-title';
  const backgroundVisible =
    state.background !== null && state.background.opacity > 0;
  const activeHidden = activeLayer !== null && !activeLayer.visible;
  const activeLocked = activeLayer !== null && activeLayer.locked;
  const layerNoticeId =
    mapReady && (activeHidden || activeLocked) ? 'wc-map-layer-notice' : null;
  const save = state.save;
  const saveState = save.state;
  const selectionKind =
    state.draftVertices > 0
      ? 'drawing'
      : state.selection === null
        ? 'none'
        : 'feature';
  const editorStatus =
    status !== 'ready'
      ? status
      : !mapReady
        ? 'loading'
        : layerCount === 0 || featureCount === 0
          ? 'empty'
          : 'ready';

  // `data-editor-mode` solo declara edición cuando el motor está listo. El
  // estado `invalid` (documento ilegible o guardado con una versión posterior)
  // no promete solo lectura: el editor no se monta y no se puede consultar.
  const editorMode =
    mapReady === true ? 'edit' : status === 'invalid' ? 'invalid' : null;

  const [panelsOpen, setPanelsOpen] = useState(true);
  const [propertiesOpen, setPropertiesOpen] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<MapLayer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MapLayer | null>(null);
  const [deleteError, setDeleteError] = useState<string | undefined>(undefined);
  const [deletePending, setDeletePending] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [dismissedConflictRevision, setDismissedConflictRevision] = useState<
    number | null
  >(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest>(null);
  const [now, setNow] = useState(() => Date.now());
  const [scaleVisible, setScaleVisible] = useState(false);
  const [legendVisible, setLegendVisible] = useState(false);
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const [sessionAnnouncement, setSessionAnnouncement] = useState('');
  const [fullscreenMode, setFullscreenMode] = useState<FullscreenMode | null>(
    null,
  );
  const [fullscreenPending, setFullscreenPending] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const fullscreenButtonRef = useRef<HTMLButtonElement | null>(null);
  const fullscreenModeRef = useRef<FullscreenMode | null>(null);
  const fullscreenPendingRef = useRef(false);
  const fullscreenRequestRef = useRef(0);
  const fullscreenTimerRef = useRef<number | null>(null);
  const hadSelection = useRef(false);
  const lastAnnouncementRef = useRef(state.announcement);
  const conflictRevision = state.conflictRevision ?? save.revision;
  const conflictVisible =
    saveState === 'conflict' && dismissedConflictRevision !== conflictRevision;

  useEffect(() => {
    const tick = (): void => {
      setNow(Date.now());
    };
    const timer = window.setInterval(tick, 30_000);

    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  useEffect(() => {
    if (state.selection !== null && !hadSelection.current) {
      setPropertiesOpen(true);
    }

    hadSelection.current = state.selection !== null;
  }, [state.selection]);

  useEffect(() => {
    if (state.announcement === lastAnnouncementRef.current) {
      return;
    }

    lastAnnouncementRef.current = state.announcement;
    setSessionAnnouncement('');
  }, [state.announcement]);

  useEffect(() => {
    if (focusRequest === null) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      const selector =
        focusRequest.kind === 'layer'
          ? `[data-layer-id="${focusRequest.id}"] .wc-map-editor__layer-select`
          : focusRequest.kind === 'active'
            ? '[data-active="true"] .wc-map-editor__layer-select'
            : '#wc-map-editor-new-layer';
      const target =
        document.querySelector<HTMLElement>(selector) ??
        document.getElementById('wc-map-editor-new-layer');

      target?.focus();
      setFocusRequest(null);
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [focusRequest, layerCount, state.activeLayerId]);

  const closeCreate = (): void => {
    setCreateOpen(false);
  };

  const closeRename = (): void => {
    setRenameTarget(null);
  };

  const closeDelete = (): void => {
    if (!deletePending) {
      setDeleteTarget(null);
      setDeleteError(undefined);
    }
  };

  const handleCreate = (name: string, kind: MapLayer['kind']): boolean => {
    const result = actions.createLayer(name, kind);

    if (!result.ok) {
      return false;
    }

    setFocusRequest({ kind: 'layer', id: result.value.id });

    return true;
  };

  const handleRename = (name: string): boolean => {
    if (renameTarget === null) {
      return false;
    }

    const result = actions.renameLayer(renameTarget.id, name);

    if (!result.ok) {
      return false;
    }

    setFocusRequest({ kind: 'layer', id: renameTarget.id });

    return true;
  };

  const requestDelete = (layer: MapLayer): void => {
    const count = counts[layer.id] ?? 0;

    if (count === 0) {
      const result = actions.deleteLayer(layer.id);

      if (result.ok) {
        setFocusRequest({ kind: 'active' });
      }

      return;
    }

    setDeleteError(undefined);
    setDeleteTarget(layer);
  };

  const confirmDelete = (): void => {
    if (deleteTarget === null) {
      return;
    }

    setDeletePending(true);
    const result = actions.deleteLayer(deleteTarget.id);
    setDeletePending(false);

    if (!result.ok) {
      setDeleteError(editorCopy.errors.layer);
      return;
    }

    setDeleteTarget(null);
    setFocusRequest({ kind: 'active' });
  };

  const showAllLayers = (): void => {
    for (const layer of layers) {
      if (!layer.visible) {
        actions.setLayerVisible(layer.id, true);
      }
    }
  };

  const focusCanvas = useCallback((): void => {
    window.requestAnimationFrame(() => {
      containerRef.current
        ?.querySelector<HTMLElement>('.maplibregl-canvas-container')
        ?.focus();
    });
  }, [containerRef]);

  const setFullscreenPendingValue = useCallback((pending: boolean): void => {
    if (fullscreenPendingRef.current === pending) {
      return;
    }

    fullscreenPendingRef.current = pending;
    setFullscreenPending(pending);
  }, []);

  /**
   * Aplica una transición de pantalla completa una sola vez.
   *
   * Los anuncios y el foco se resuelven aquí, en la transición real (handler o
   * `fullscreenchange`), no en un efecto: así no se provocan renders en
   * cascada y el foco vuelve al botón tanto si se sale con Esc como con F11.
   */
  const applyFullscreenMode = useCallback(
    (mode: FullscreenMode | null): void => {
      setFullscreenPendingValue(false);

      if (fullscreenModeRef.current === mode) {
        return;
      }

      fullscreenModeRef.current = mode;
      setFullscreenMode(mode);

      if (mode !== null) {
        focusCanvas();
        setSessionAnnouncement(
          mode === 'window'
            ? editorCopy.fullscreen.windowFallback
            : editorCopy.fullscreen.entered,
        );
        return;
      }

      fullscreenButtonRef.current?.focus();
      setSessionAnnouncement(editorCopy.fullscreen.exited);
    },
    [editorCopy.fullscreen, focusCanvas, setFullscreenPendingValue],
  );

  const enterFullscreen = useCallback((): void => {
    // La entrada se bloquea hasta que el motor publica el lienzo; la salida de
    // un modo ya activo sigue permitida desde `toggleFullscreen`.
    if (!mapReady || fullscreenPendingRef.current) {
      return;
    }

    const root = rootRef.current;

    if (root === null) {
      return;
    }

    if (
      document.fullscreenEnabled === false ||
      typeof root.requestFullscreen !== 'function'
    ) {
      applyFullscreenMode('window');
      return;
    }

    setFullscreenPendingValue(true);
    setSessionAnnouncement(editorCopy.fullscreen.activating);

    let request: Promise<void>;

    try {
      request = Promise.resolve(root.requestFullscreen());
    } catch {
      applyFullscreenMode('window');
      return;
    }

    // Cada petición invalida la anterior: una promesa nativa que resuelve
    // tarde no puede reactivar el modo de ventana después de que el usuario
    // haya salido ni actualizar estado tras desmontar.
    const requestId = fullscreenRequestRef.current + 1;

    fullscreenRequestRef.current = requestId;

    const timer = window.setTimeout(() => {
      if (fullscreenTimerRef.current === timer) {
        fullscreenTimerRef.current = null;
      }

      if (
        fullscreenRequestRef.current === requestId &&
        document.fullscreenElement !== root
      ) {
        applyFullscreenMode('window');
      }
    }, FULLSCREEN_REQUEST_TIMEOUT_MS);

    fullscreenTimerRef.current = timer;

    const settle = (): boolean => {
      window.clearTimeout(timer);

      if (fullscreenTimerRef.current === timer) {
        fullscreenTimerRef.current = null;
      }

      return fullscreenRequestRef.current === requestId;
    };

    void request
      .then(() => {
        if (!settle()) {
          return;
        }

        const current = document.fullscreenElement ?? null;

        if (current === root) {
          applyFullscreenMode('native');
        } else {
          // La API resolvió sin entrar de verdad (o entró otro elemento): se
          // usa el modo de ventana para que el editor siga usable y el usuario
          // reciba el aviso.
          applyFullscreenMode('window');
        }
      })
      .catch(() => {
        if (!settle()) {
          return;
        }

        if (document.fullscreenElement !== root) {
          applyFullscreenMode('window');
        }
      });
  }, [
    applyFullscreenMode,
    editorCopy.fullscreen.activating,
    mapReady,
    setFullscreenPendingValue,
  ]);

  const exitFullscreen = useCallback((): void => {
    const root = rootRef.current;
    const native = root !== null && document.fullscreenElement === root;

    setFullscreenPendingValue(false);
    fullscreenRequestRef.current += 1;

    if (fullscreenTimerRef.current !== null) {
      window.clearTimeout(fullscreenTimerRef.current);
      fullscreenTimerRef.current = null;
    }

    if (native && typeof document.exitFullscreen === 'function') {
      void Promise.resolve(document.exitFullscreen())
        .then(() => {
          if (document.fullscreenElement !== root) {
            applyFullscreenMode(null);
          }
        })
        .catch(() => {
          applyFullscreenMode(null);
        });
      return;
    }

    applyFullscreenMode(null);
  }, [applyFullscreenMode, setFullscreenPendingValue]);

  const toggleFullscreen = useCallback((): void => {
    if (fullscreenPendingRef.current) {
      return;
    }

    const native =
      rootRef.current !== null &&
      document.fullscreenElement === rootRef.current;

    if (fullscreenModeRef.current !== null || native) {
      exitFullscreen();
      return;
    }

    enterFullscreen();
  }, [enterFullscreen, exitFullscreen]);

  /** Sincroniza el estado con la salida del navegador (Esc, gesto o sistema). */
  useEffect(() => {
    const rootAtMount = rootRef.current;

    const handleFullscreenChange = (): void => {
      const root = rootRef.current;

      if (root === null) {
        return;
      }

      if (document.fullscreenElement === root) {
        applyFullscreenMode('native');
        return;
      }

      if (
        document.fullscreenElement === null &&
        fullscreenModeRef.current === 'native'
      ) {
        applyFullscreenMode(null);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      fullscreenPendingRef.current = false;
      fullscreenRequestRef.current += 1;

      if (fullscreenTimerRef.current !== null) {
        window.clearTimeout(fullscreenTimerRef.current);
        fullscreenTimerRef.current = null;
      }

      // Al desmontar, la ventana no puede quedar atrapada en pantalla completa.
      if (
        rootAtMount !== null &&
        document.fullscreenElement === rootAtMount &&
        typeof document.exitFullscreen === 'function'
      ) {
        void Promise.resolve(document.exitFullscreen()).catch(() => undefined);
      }
    };
  }, [applyFullscreenMode]);

  /**
   * Aísla el editor del resto del shell mientras dura la pantalla completa.
   *
   * `inert` retira del orden de tabulación y del árbol de accesibilidad el
   * enlace de salto, el rail y la barra superior. No se aplica a
   * `.wc-shell__main` porque contiene el propio editor. Al salir se restaura
   * el valor previo de cada atributo, también si el editor se desmonta.
   */
  useEffect(() => {
    if (fullscreenMode === null) {
      return;
    }

    const elements = [
      document.querySelector<HTMLElement>('.wc-skip-link'),
      document.querySelector<HTMLElement>('.wc-shell__rail'),
      document.querySelector<HTMLElement>('.wc-topbar'),
    ].filter((element): element is HTMLElement => element !== null);

    const previous = elements.map((element) => ({
      element,
      inert: element.getAttribute('inert'),
    }));

    for (const element of elements) {
      element.setAttribute('inert', '');
    }

    return () => {
      for (const entry of previous) {
        if (entry.inert === null) {
          entry.element.removeAttribute('inert');
        } else {
          entry.element.setAttribute('inert', entry.inert);
        }
      }
    };
  }, [fullscreenMode]);

  /**
   * F11 alterna la pantalla completa y Esc sale del modo de ventana. En la
   * pantalla nativa Esc lo gestiona el navegador: aquí solo se detiene la
   * propagación para no cancelar además el borrador o la selección.
   *
   * El listener vive en `window` en captura para adelantarse a los atajos del
   * editor y de MapLibre. F11 se procesa antes de descartar campos porque no
   * es una tecla de texto; Escape respeta campos, diálogos y menús abiertos.
   */
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) {
        return;
      }

      const target = event.target;
      const inDialog =
        target instanceof Element &&
        target.closest('dialog, [role="dialog"]') !== null;

      if (inDialog) {
        return;
      }

      if (event.key === 'F11') {
        if (event.altKey || event.ctrlKey || event.metaKey) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        toggleFullscreen();
        return;
      }

      if (event.key !== 'Escape') {
        return;
      }

      const editable =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (editable) {
        return;
      }

      // Un menú abierto consume el primer Escape para cerrarse.
      const menuOpen =
        (target instanceof Element &&
          target.closest('[role="menu"]') !== null) ||
        document.querySelector('[role="menu"]') !== null;

      if (menuOpen) {
        return;
      }

      if (fullscreenModeRef.current === 'window') {
        event.preventDefault();
        event.stopImmediatePropagation();
        exitFullscreen();
        return;
      }

      if (
        rootRef.current !== null &&
        document.fullscreenElement === rootRef.current
      ) {
        event.stopImmediatePropagation();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [exitFullscreen, toggleFullscreen]);

  const startDrawing = (): void => {
    if (activeLayer === null || !activeLayer.visible || activeLayer.locked) {
      return;
    }

    const tool: MapEditorTool =
      activeLayer.kind === 'point'
        ? 'point'
        : activeLayer.kind === 'path'
          ? 'linestring'
          : 'polygon';

    actions.setTool(tool);
    focusCanvas();
  };

  const layerCountLabel =
    layerCount === 0
      ? messages.maps.card.layersNone
      : formats.plural(layerCount, messages.maps.card.layers);
  const featureCountLabel =
    featureCount === 0
      ? messages.maps.card.featuresNone
      : formats.plural(featureCount, messages.maps.card.features);
  const toolSegments = [
    state.draftVertices > 0
      ? editorCopy.toolState.drafting(
          toolLabel(state.tool, toolbarCopy),
          formats.plural(state.draftVertices, editorCopy.toolState.vertices),
        )
      : editorCopy.toolState.current(toolLabel(state.tool, toolbarCopy)),
  ];

  if (state.selection !== null) {
    toolSegments.push(formats.plural(1, editorCopy.toolState.selected));
  }

  const saveRelative =
    save.lastSavedAt === null
      ? null
      : formats.formatRelativeTime(save.lastSavedAt, now);
  const saveText =
    saveState === 'idle'
      ? editorCopy.save.idle
      : saveState === 'dirty'
        ? editorCopy.save.dirty
        : saveState === 'saving'
          ? editorCopy.save.saving
          : saveState === 'saved'
            ? editorCopy.save.saved
            : saveState === 'error'
              ? editorCopy.save.error
              : editorCopy.save.conflict;
  const help = measureActive
    ? state.measure.mode === 'area'
      ? editorCopy.measure.cursorHintArea
      : editorCopy.measure.cursorHintDistance
    : state.draftVertices > 0
      ? editorCopy.canvas.drawingHint(
          formats.plural(state.draftVertices, editorCopy.toolState.vertices),
        )
      : editorCopy.help;
  const captureDisabled =
    !mapReady || !canFit || state.thumbnailStatus === 'pending';
  const deleteCountLabel =
    deleteTarget === null
      ? ''
      : formats.plural(counts[deleteTarget.id] ?? 0, editorCopy.layers.items);

  const fatal =
    status === 'error' ||
    status === 'not-found' ||
    status === 'invalid' ||
    status === 'webgl' ||
    status === 'engine' ||
    status === 'safe-mode';

  return (
    <div
      ref={rootRef}
      className="wc-page wc-map-viewer wc-map-editor"
      data-fullscreen={fullscreenMode === null ? 'false' : 'true'}
      data-fullscreen-mode={fullscreenMode ?? undefined}
      data-fullscreen-pending={fullscreenPending ? 'true' : undefined}
      data-editor-status={editorStatus}
      data-map-ready={mapReady ? 'true' : undefined}
      data-save-state={saveState}
      data-feature-count={String(featureCount)}
      data-layer-count={String(layerCount)}
      data-active-tool={MAP_EDITOR_TOOL_DATA[state.tool]}
      data-measure-mode={state.measure.mode}
      data-measure={
        state.measure.finished
          ? 'done'
          : state.measure.active && state.measure.points.length > 0
            ? 'drawing'
            : 'idle'
      }
      data-snap={state.snapEnabled ? 'on' : 'off'}
      data-labels={state.labelsVisible ? 'visible' : 'hidden'}
      data-label-count={String(state.labelCount)}
      data-scale={scaleVisible ? 'on' : 'off'}
      data-legend={legendVisible ? 'on' : 'off'}
      data-background={state.backgroundStatus}
      data-background-visible={backgroundVisible ? 'true' : 'false'}
      data-selection={selectionKind}
      data-multi-select={
        state.selectionCount > 1
          ? 'multi'
          : state.selection === null
            ? 'none'
            : 'single'
      }
      data-selection-count={String(state.selectionCount)}
      data-active-layer-id={state.activeLayerId ?? undefined}
      data-editor-mode={editorMode ?? undefined}
      data-export-status={state.exportStatus}
      data-import-status={state.importStatus}
    >
      <header className="wc-page__header wc-map-viewer__bar wc-map-editor__bar">
        <Button variant="ghost" onClick={onBack}>
          {editorCopy.back}
        </Button>

        <div className="wc-map-viewer__identity">
          <h2 className="wc-map-viewer__title" id="wc-map-title" tabIndex={-1}>
            {title}
          </h2>
          <p className="wc-map-viewer__meta">
            <span className="wc-map-viewer__meta-item">{layerCountLabel}</span>
            <span className="wc-map-viewer__meta-item">
              {featureCountLabel}
            </span>
          </p>
        </div>

        <div className="wc-map-viewer__tools">
          <span
            className="wc-map-viewer__menu"
            aria-busy={state.thumbnailStatus === 'pending' ? true : undefined}
          >
            <Menu
              label={messages.maps.viewer.thumbnail.menuLabel}
              triggerTooltip={messages.maps.viewer.thumbnail.menuLabel}
              align="end"
              disabled={captureDisabled}
              items={[
                {
                  id: 'capture-thumbnail',
                  label: messages.maps.viewer.thumbnail.action,
                  disabled: captureDisabled,
                  onSelect: actions.captureThumbnail,
                },
              ]}
            />
          </span>
        </div>
      </header>
      {fatal ? (
        status === 'not-found' ? (
          <EditorAlert
            title={editorCopy.canvas.notFoundTitle}
            description={editorCopy.canvas.notFoundDescription}
          >
            <Button variant="secondary" onClick={onBack}>
              {editorCopy.canvas.backToMaps}
            </Button>
          </EditorAlert>
        ) : status === 'invalid' ? (
          <EditorAlert
            title={editorCopy.canvas.invalidTitle}
            description={editorCopy.canvas.invalidDescription}
          >
            <Button variant="secondary" onClick={onBack}>
              {editorCopy.canvas.backToMaps}
            </Button>
          </EditorAlert>
        ) : status === 'webgl' ? (
          <EditorAlert
            title={editorCopy.canvas.webglTitle}
            description={editorCopy.canvas.webglDescription}
          >
            <Button variant="secondary" onClick={onRetryEngine}>
              {editorCopy.canvas.recheck}
            </Button>
            <Button variant="ghost" onClick={onBack}>
              {editorCopy.canvas.backToMaps}
            </Button>
          </EditorAlert>
        ) : status === 'safe-mode' ? (
          <EditorAlert
            title={messages.maps.safeMode.title}
            description={messages.maps.safeMode.description}
          >
            <Button variant="secondary" onClick={onBack}>
              {editorCopy.canvas.backToMaps}
            </Button>
          </EditorAlert>
        ) : status === 'engine' ? (
          <EditorAlert
            title={editorCopy.canvas.engineTitle}
            description={editorCopy.canvas.engineDescription}
          >
            <Button variant="secondary" onClick={onRetryEngine}>
              {editorCopy.canvas.retry}
            </Button>
            <Button variant="ghost" onClick={onBack}>
              {editorCopy.canvas.backToMaps}
            </Button>
          </EditorAlert>
        ) : (
          <EditorAlert
            title={editorCopy.canvas.loadErrorTitle}
            description={editorCopy.canvas.loadErrorDescription}
          >
            <Button variant="secondary" onClick={onRetryLoad}>
              {editorCopy.canvas.retry}
            </Button>
            <Button variant="ghost" onClick={onBack}>
              {editorCopy.canvas.backToMaps}
            </Button>
          </EditorAlert>
        )
      ) : (
        <>
          <MapEditorToolbar
            mapReady={mapReady}
            activeLayer={activeLayer}
            hasVisibleLayers={hasVisibleLayers}
            hasVisibleFeatures={canFit}
            canImport={canImport}
            tool={state.tool}
            canUndo={state.canUndo}
            canRedo={state.canRedo}
            saveState={saveState}
            operationBusy={
              state.exportStatus === 'exporting' ||
              state.importStatus === 'importing'
            }
            panelsOpen={panelsOpen}
            noticeId={layerNoticeId}
            labelsVisible={state.labelsVisible}
            labelCount={state.labelCount}
            snapEnabled={state.snapEnabled}
            scaleVisible={scaleVisible}
            legendVisible={legendVisible}
            fullscreen={fullscreenMode !== null}
            fullscreenPending={fullscreenPending}
            fullscreenButtonRef={fullscreenButtonRef}
            onSelectTool={actions.setTool}
            onUndo={actions.undo}
            onRedo={actions.redo}
            onSave={() => {
              void actions.saveNow();
            }}
            onOpenExport={() => {
              setExportOpen(true);
            }}
            onImport={() => {
              if (activeLayer !== null && canImport) {
                void actions.importGeoJson(activeLayer.id);
              }
            }}
            onZoomIn={actions.zoomIn}
            onZoomOut={actions.zoomOut}
            onFit={actions.fit}
            onTogglePanels={() => {
              setPanelsOpen((current) => !current);
            }}
            onToggleLabels={() => {
              actions.setLabelsVisible(!state.labelsVisible);
            }}
            onToggleSnap={actions.toggleSnap}
            onToggleScale={() => {
              const next = !scaleVisible;
              setScaleVisible(next);
              setSessionAnnouncement(
                next
                  ? editorCopy.cartography.announcedScaleOn
                  : editorCopy.cartography.announcedScaleOff,
              );
            }}
            onToggleLegend={() => {
              const next = !legendVisible;
              setLegendVisible(next);
              setSessionAnnouncement(
                next
                  ? editorCopy.cartography.announcedLegendOn
                  : editorCopy.cartography.announcedLegendOff,
              );
            }}
            onOpenBackground={() => {
              setBackgroundOpen(true);
            }}
            onToggleFullscreen={toggleFullscreen}
          />

          {conflictVisible ? (
            <MapConflictBanner
              mapName={title}
              onReload={actions.reloadAfterConflict}
              onSaveCopy={actions.saveAsCopy}
              onKeepEditing={() => {
                setDismissedConflictRevision(conflictRevision);
              }}
            />
          ) : null}

          <div
            className="wc-map-viewer__body wc-map-editor__body"
            data-panels={panelsOpen ? 'open' : 'closed'}
          >
            <section
              className="wc-map-viewer__stage wc-map-editor__stage"
              aria-labelledby="wc-map-title"
              aria-busy={!mapReady ? true : undefined}
            >
              <div className="wc-map-viewer__canvas-frame">
                <div className="wc-map-viewer__canvas" ref={containerRef} />

                {mapReady ? (
                  <>
                    {!state.snapEnabled ||
                    state.alignmentGuides.length === 0 ? null : (
                      <svg className="wc-map-editor__guides" aria-hidden="true">
                        {state.alignmentGuides
                          .slice(0, 2)
                          .map((guide, index) => (
                            <g key={`${guide.orientation}-${index}`}>
                              <line
                                className="wc-map-editor__guide-halo"
                                x1={guide.x1}
                                y1={guide.y1}
                                x2={guide.x2}
                                y2={guide.y2}
                                strokeWidth={2}
                              />
                              <line
                                className="wc-map-editor__guide-line"
                                x1={guide.x1}
                                y1={guide.y1}
                                x2={guide.x2}
                                y2={guide.y2}
                                strokeWidth={1}
                              />
                            </g>
                          ))}
                      </svg>
                    )}

                    {state.snapEnabled && state.snapIndicator !== null ? (
                      <span
                        className="wc-map-editor__snap"
                        style={{
                          left: `${state.snapIndicator.x}px`,
                          top: `${state.snapIndicator.y}px`,
                        }}
                        aria-hidden="true"
                      />
                    ) : null}

                    {state.labelsVisible && state.labels.length > 0 ? (
                      <svg className="wc-map-editor__labels" aria-hidden="true">
                        {state.labels.map((label) => (
                          <text
                            key={label.featureId}
                            x={label.x}
                            y={label.y}
                            fontSize={label.size}
                            textAnchor="middle"
                            className="wc-map-editor__label-text"
                            data-label-color={label.color}
                            strokeWidth={labelHaloWidth(label.size, label.halo)}
                            paintOrder="stroke fill"
                            strokeLinejoin="round"
                          >
                            {label.text}
                          </text>
                        ))}
                      </svg>
                    ) : null}

                    {scaleVisible && scaleBar !== null && scaleText !== null ? (
                      <div
                        className="wc-map-editor__scale-bar"
                        role="img"
                        aria-label={editorCopy.scale.ariaLabel(scaleText)}
                      >
                        <span
                          className="wc-map-editor__scale-bar-line"
                          style={{ inlineSize: `${scaleBar.widthPx}px` }}
                          aria-hidden="true"
                        />
                        <span aria-hidden="true">{scaleText}</span>
                      </div>
                    ) : null}

                    {legendVisible && legendOverlay.rows.length > 0 ? (
                      <div
                        className="wc-map-editor__legend"
                        role="group"
                        aria-labelledby={legendTitleId}
                      >
                        <p
                          className="wc-map-editor__legend-title"
                          id={legendTitleId}
                        >
                          {editorCopy.legend.title}
                        </p>
                        <ul className="wc-map-editor__legend-list">
                          {legendOverlay.rows.map((entry) => (
                            <li
                              className="wc-map-editor__legend-row"
                              key={entry.layerId}
                            >
                              <span
                                className="wc-map-editor__legend-swatch"
                                style={{
                                  backgroundColor: `var(${MAP_COLOR_TOKENS[entry.role]})`,
                                }}
                                aria-hidden="true"
                              />
                              <span className="wc-map-editor__legend-text">
                                {editorCopy.legend.row(
                                  entry.name,
                                  editorCopy.style.roles[entry.role],
                                  formats.plural(
                                    entry.count,
                                    editorCopy.layers.items,
                                  ),
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                        {legendOverlay.hiddenCount > 0 ? (
                          <p className="wc-map-editor__legend-more">
                            {formats.plural(
                              legendOverlay.hiddenCount,
                              editorCopy.legend.more,
                            )}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                ) : null}

                {!mapReady ? (
                  <div className="wc-map-viewer__plate" role="status">
                    <p className="wc-map-viewer__plate-title">
                      {editorCopy.canvas.loading}
                    </p>
                  </div>
                ) : null}

                {mapReady && layerCount === 0 ? (
                  <div className="wc-map-viewer__plate">
                    <p className="wc-map-viewer__plate-title">
                      {editorCopy.canvas.noLayersTitle}
                    </p>
                    <p>{editorCopy.canvas.noLayersDescription}</p>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setCreateOpen(true);
                      }}
                    >
                      {editorCopy.canvas.createLayer}
                    </Button>
                  </div>
                ) : null}

                {mapReady &&
                layerCount > 0 &&
                featureCount > 0 &&
                !hasVisibleLayers ? (
                  <div className="wc-map-viewer__plate">
                    <p className="wc-map-viewer__plate-title">
                      {editorCopy.canvas.hiddenTitle}
                    </p>
                    <p>{editorCopy.canvas.hiddenDescription}</p>
                    <Button variant="secondary" onClick={showAllLayers}>
                      {editorCopy.canvas.showAll}
                    </Button>
                  </div>
                ) : null}

                {mapReady && layerCount > 0 && featureCount === 0 ? (
                  <div className="wc-map-viewer__plate">
                    <p className="wc-map-viewer__plate-title">
                      {editorCopy.canvas.emptyTitle}
                    </p>
                    <p>{editorCopy.canvas.emptyDescription}</p>
                    <Button
                      variant="secondary"
                      onClick={startDrawing}
                      disabled={
                        activeLayer === null ||
                        !activeLayer.visible ||
                        activeLayer.locked
                      }
                    >
                      {editorCopy.canvas.startDrawing}
                    </Button>
                  </div>
                ) : null}
              </div>

              {mapReady ? (
                <div
                  className="wc-map-editor__statusbar"
                  data-visible-features={String(visibleCount)}
                >
                  {measureActive ? (
                    <MapMeasureMode
                      mode={state.measure.mode}
                      onSelect={actions.setMeasureMode}
                    />
                  ) : null}

                  {layerNoticeId === null ? (
                    <p className="wc-map-editor__tool-state">
                      {(measureActive ? measureSegments : toolSegments).map(
                        (segment) => (
                          <span key={segment}>{segment}</span>
                        ),
                      )}
                    </p>
                  ) : (
                    <div
                      className="wc-map-editor__layer-notice"
                      id={layerNoticeId}
                    >
                      <p>
                        {activeHidden
                          ? editorCopy.layers.activeHiddenNoticeShort(
                              activeLayer?.name ?? '',
                            )
                          : editorCopy.layers.activeLockedNoticeShort(
                              activeLayer?.name ?? '',
                            )}
                      </p>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          if (activeLayer === null) {
                            return;
                          }

                          if (activeHidden) {
                            actions.setLayerVisible(activeLayer.id, true);
                          } else {
                            actions.setLayerLocked(activeLayer.id, false);
                          }
                        }}
                      >
                        {activeHidden
                          ? editorCopy.layers.showActive
                          : editorCopy.layers.unlockActive}
                      </Button>
                    </div>
                  )}

                  <div
                    className="wc-map-editor__save"
                    role="group"
                    aria-label={editorCopy.save.groupLabel}
                  >
                    <span
                      className="wc-map-editor__save-text"
                      data-save-state={saveState}
                    >
                      {saveText}
                    </span>
                    {saveState === 'saved' && saveRelative !== null ? (
                      <time
                        className="wc-map-editor__save-time"
                        dateTime={new Date(
                          save.lastSavedAt ?? now,
                        ).toISOString()}
                        title={
                          save.lastSavedAt === null
                            ? undefined
                            : formats.formatDateTime(save.lastSavedAt)
                        }
                      >
                        {saveRelative}
                      </time>
                    ) : null}
                    {saveState === 'error' ? (
                      <>
                        <span className="wc-map-editor__save-detail">
                          {editorCopy.save.errorDetail}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="wc-map-editor__danger-action"
                          onClick={() => {
                            void actions.retrySave();
                          }}
                        >
                          {editorCopy.save.retry}
                        </Button>
                      </>
                    ) : null}
                    {saveState === 'conflict' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setDismissedConflictRevision(null);
                        }}
                      >
                        {editorCopy.save.resolveConflict}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="wc-map-editor__help-row">
                <p
                  className="wc-map-viewer__help"
                  id={MAP_EDITOR_CANVAS_HELP_ID}
                >
                  {help}
                  <span className="wc-map-editor__help-note">
                    {editorCopy.import.directNote}
                  </span>
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setShortcutsOpen(true);
                  }}
                >
                  {editorCopy.shortcuts.open}
                </Button>
                {fullscreenMode === 'window' ? (
                  <p
                    className="wc-map-editor__fullscreen-notice"
                    data-fullscreen-notice="window"
                  >
                    {editorCopy.fullscreen.windowFallback}
                  </p>
                ) : null}
              </div>
            </section>

            <aside
              className="wc-map-editor__panel"
              id="wc-map-editor-panel"
              aria-label={editorCopy.layers.panelLabel}
              hidden={!panelsOpen}
            >
              {mapReady ? (
                <>
                  <MapEditorLayers
                    id="wc-map-editor-layers"
                    layers={layers}
                    activeLayerId={state.activeLayerId}
                    counts={counts}
                    style={detail?.style ?? DEFAULT_MAP_STYLE}
                    noticeId={layerNoticeId}
                    onActivate={actions.setActiveLayer}
                    onToggleVisible={actions.setLayerVisible}
                    onToggleLocked={actions.setLayerLocked}
                    onMove={actions.moveLayer}
                    onCreate={() => {
                      setCreateOpen(true);
                    }}
                    onRename={(layer) => {
                      setRenameTarget(layer);
                    }}
                    onDelete={requestDelete}
                  />

                  <MapEditorProperties
                    open={propertiesOpen}
                    onToggle={setPropertiesOpen}
                    document={documentState}
                    activeLayer={activeLayer}
                    selection={state.selection}
                    selectionIds={state.selectionIds}
                    selectionCount={state.selectionCount}
                    labelsVisible={state.labelsVisible}
                    labelCount={state.labelCount}
                    style={detail?.style ?? DEFAULT_MAP_STYLE}
                    onSelectFeatures={actions.selectFeatures}
                    onToggleFeature={actions.toggleFeatureInSelection}
                    onSetLabel={actions.setFeatureLabel}
                    onSetCoordinates={actions.setFeatureCoordinates}
                    onShowLabels={() => {
                      actions.setLabelsVisible(true);
                    }}
                    onShowLayer={() => {
                      if (activeLayer !== null) {
                        actions.setLayerVisible(activeLayer.id, true);
                      }
                    }}
                    onDuplicate={actions.duplicateSelected}
                    onDelete={() => {
                      actions.deleteSelected();
                      focusCanvas();
                    }}
                    onDeselect={() => {
                      actions.deselect();
                      focusCanvas();
                    }}
                    onDeselectFromList={actions.deselect}
                    onUnlockLayer={() => {
                      if (activeLayer !== null) {
                        actions.setLayerLocked(activeLayer.id, false);
                      }
                    }}
                    onStyle={(patch) => {
                      if (activeLayer !== null) {
                        actions.setLayerStyle(activeLayer.id, patch);
                      }
                    }}
                    onResetStyle={() => {
                      if (activeLayer !== null) {
                        actions.setLayerStyle(activeLayer.id, {
                          fill: null,
                          stroke: null,
                          width: null,
                          opacity: null,
                        });
                      }
                    }}
                  />
                </>
              ) : (
                <div
                  className="wc-map-editor__panel-skeleton"
                  aria-hidden="true"
                >
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
              )}
            </aside>
          </div>
        </>
      )}
      {createOpen ? (
        <MapLayerCreateDialog
          open
          pending={false}
          onClose={closeCreate}
          onSubmit={handleCreate}
        />
      ) : null}
      {renameTarget !== null ? (
        <MapLayerRenameDialog
          key={renameTarget.id}
          open
          layer={renameTarget}
          pending={false}
          onClose={closeRename}
          onSubmit={handleRename}
        />
      ) : null}
      <MapLayerDeleteDialog
        open={deleteTarget !== null}
        layer={deleteTarget}
        countLabel={deleteCountLabel}
        pending={deletePending}
        error={deleteError}
        onClose={closeDelete}
        onConfirm={confirmDelete}
      />
      {exportOpen ? (
        <MapExportDialog
          open
          mapName={title}
          exporting={state.exportStatus === 'exporting'}
          error={state.exportError}
          hasVisibleLayers={hasVisibleLayers}
          labelCount={state.labelCount}
          backgroundStatus={state.backgroundStatus}
          backgroundDataUrl={state.backgroundDataUrl}
          onClose={() => {
            if (state.exportStatus !== 'exporting') {
              setExportOpen(false);
            }
          }}
          onSubmit={(format, name, options) => {
            void actions.exportMap(format, name, options).then((outcome) => {
              if (outcome === 'saved') {
                setExportOpen(false);
              }
            });
          }}
        />
      ) : null}
      {backgroundOpen ? (
        <MapBackgroundDialog
          key={state.background?.assetId ?? 'empty'}
          open
          status={state.backgroundStatus}
          background={state.background}
          dataUrl={state.backgroundDataUrl}
          viewBounds={state.bounds}
          onClose={() => {
            if (state.backgroundStatus !== 'loading') {
              setBackgroundOpen(false);
            }
          }}
          onImport={actions.importBackground}
          onRemove={actions.removeBackground}
          onOpacity={actions.setBackgroundOpacity}
          onBounds={actions.setBackgroundBounds}
        />
      ) : null}
      <MapShortcutsDialog
        open={shortcutsOpen}
        onClose={() => {
          setShortcutsOpen(false);
        }}
      />
      <p
        className="wc-visually-hidden"
        id="wc-map-editor-announcer"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {sessionAnnouncement || state.announcement}
      </p>
      {/*
        El error definitivo de guardado es el único estado que se anuncia en
        `assertive` desde el editor; el conflicto ya usa `role="alert"` en su
        banner. La región solo existe cuando hay mensaje para no duplicar el
        anuncio ni el texto visible (L4 de QA).
      */}
      {state.alert === '' ? null : (
        <p
          className="wc-visually-hidden"
          id="wc-map-editor-alert"
          role="alert"
          aria-atomic="true"
        >
          {state.alert}
        </p>
      )}
    </div>
  );
}
