/**
 * Hook del visor de solo lectura de mapas (#153).
 *
 * Monta MapLibre con el worker local y un estilo inline sin teselas, glifos,
 * sprites ni fuentes remotas. La visibilidad de capas es de sesión y no se
 * persiste. La única escritura es la captura explícita de la miniatura, que usa
 * un mapa temporal con `preserveDrawingBuffer: true`; el mapa principal lo
 * mantiene siempre en `false`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  Map as MapLibreMap,
  setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

import type { MapSummary } from '../../shared/contracts/maps';
import type { MapBounds } from '../../shared/maps/bounds';
import type { MapDocument } from '../../shared/maps/document';
import type { MapStyle } from '../../shared/maps/style';
import { useI18n } from '../i18n/provider';
import {
  MAP_CANVAS_HELP_ID,
  MAP_CANVAS_KEY_SHORTCUTS,
} from '../maps/accessibility';
import {
  computeVisibleFeatureBounds,
  MAP_FIT_PADDING,
  resolveInitialCamera,
} from '../maps/camera';
import { captureMapThumbnail } from '../maps/capture';
import {
  createMapCapturePlan,
  MAP_VIEWER_CANVAS_CONTEXT,
} from '../maps/capture-plan';
import {
  hasVisibleFeatures,
  initialLayerVisibility,
  visibleLayerCount,
} from '../maps/layers';
import { readMapPalette } from '../maps/palette-dom';
import type { MapPalette } from '../maps/palette';
import { buildMapStyle, mapLayerIdsFor, mapPaintUpdates } from '../maps/style';
import { supportsWebGl2 } from '../maps/webgl';

export type MapViewerStatus = 'idle' | 'loading' | 'ready' | 'webgl' | 'engine';

export type MapThumbnailStatus = 'idle' | 'pending' | 'error';

export interface UseMapViewerOptions {
  readonly worldId: string;
  readonly mapId: string;
  readonly mapName: string;
  readonly mapDocument: MapDocument | null;
  readonly style: MapStyle;
  readonly bounds: MapBounds | null;
  readonly active: boolean;
  /** Cambia para reintentar la creación del mapa o la sonda WebGL2. */
  readonly retryToken: number;
  readonly onThumbnailSaved?: ((summary: MapSummary) => void) | undefined;
}

export interface MapViewerState {
  readonly status: MapViewerStatus;
  readonly visibility: Readonly<Record<string, boolean>>;
  readonly zoom: number | null;
  readonly thumbnailStatus: MapThumbnailStatus;
  readonly announcement: string;
}

export interface MapViewerActions {
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
  readonly fit: () => void;
  readonly toggleLayer: (layerId: string, visible: boolean) => void;
  readonly showAllLayers: () => void;
  readonly captureThumbnail: () => void;
  /** Reintenta la sonda WebGL2 o la creación del motor del mapa. */
  readonly retry: () => void;
}

export interface MapViewerController {
  readonly containerRef: RefObject<HTMLDivElement | null>;
  readonly state: MapViewerState;
  readonly actions: MapViewerActions;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Hook del visor; se ejecuta solo en el chunk diferido. */
export function useMapViewer({
  worldId,
  mapId,
  mapName,
  mapDocument,
  style,
  bounds,
  active,
  retryToken,
  onThumbnailSaved,
}: UseMapViewerOptions): MapViewerController {
  const { messages, formats } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const documentRef = useRef<MapDocument | null>(mapDocument);
  const styleRef = useRef<MapStyle>(style);
  const paletteRef = useRef<MapPalette | null>(null);
  const visibilityRef = useRef<Readonly<Record<string, boolean>>>({});
  const statusRef = useRef<MapViewerStatus>('idle');
  const thumbnailRef = useRef<MapThumbnailStatus>('idle');
  const mountedRef = useRef(true);
  const fitRef = useRef<() => void>(() => {});

  const initialVisibility = useMemo(
    () => initialLayerVisibility(mapDocument),
    [mapDocument],
  );
  const [status, setStatus] = useState<MapViewerStatus>('idle');
  const [visibilityState, setVisibilityState] = useState<{
    readonly document: MapDocument | null;
    readonly value: Readonly<Record<string, boolean>>;
  }>({ document: null, value: {} });
  const visibility =
    visibilityState.document === mapDocument
      ? visibilityState.value
      : initialVisibility;
  const [zoom, setZoom] = useState<number | null>(null);
  const [thumbnailStatus, setThumbnailStatus] =
    useState<MapThumbnailStatus>('idle');
  const [announcement, setAnnouncement] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    documentRef.current = mapDocument;
  }, [mapDocument]);

  useEffect(() => {
    styleRef.current = style;
  }, [style]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    visibilityRef.current = visibility;
  }, [visibility]);

  useEffect(() => {
    if (!active || mapDocument === null) {
      return;
    }

    const container = containerRef.current;

    if (container === null) {
      return;
    }

    let disposed = false;
    let map: MapLibreMap | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let themeObserver: MutationObserver | null = null;
    let loaded = false;

    if (!supportsWebGl2()) {
      queueMicrotask(() => {
        if (!disposed) {
          setStatus('webgl');
        }
      });

      return () => {
        disposed = true;
      };
    }

    queueMicrotask(() => {
      if (!disposed) {
        setStatus('loading');
        setAnnouncement('');
      }
    });

    const reportEngineError = (): void => {
      queueMicrotask(() => {
        if (!disposed) {
          console.error(
            '[WC_MAP_VIEWER_ENGINE] No se pudo iniciar el visor de mapas.',
          );
          setStatus('engine');
        }
      });
    };

    const updateZoom = (): void => {
      if (!disposed && map !== null) {
        setZoom(map.getZoom());
      }
    };

    const applyTheme = (): void => {
      if (disposed || map === null) {
        return;
      }

      paletteRef.current = readMapPalette(container);

      for (const update of mapPaintUpdates(
        mapDocument,
        style,
        paletteRef.current,
      )) {
        try {
          map.setPaintProperty(update.layerId, update.property, update.value);
        } catch {
          // El estilo todavía no está listo; se reintenta al cargar.
        }
      }
    };

    const fitToVisible = (): void => {
      if (disposed || map === null || !loaded) {
        return;
      }

      const visibleBounds = computeVisibleFeatureBounds(
        documentRef.current,
        visibilityRef.current,
      );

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
      setAnnouncement(messages.maps.viewer.announcedFit);
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (disposed) {
        return;
      }

      if (event.shiftKey && event.key.startsWith('Arrow')) {
        // La rotación está desactivada; la guarda evita que una versión de
        // MapLibre cambie bearing o pitch con Shift+flechas.
        event.preventDefault();
        return;
      }

      if (event.key !== '0') {
        return;
      }

      const target = event.target;

      if (!(target instanceof Node) || !container.contains(target)) {
        return;
      }

      event.preventDefault();
      fitToVisible();
    };

    try {
      setWorkerUrl(workerUrl);
      paletteRef.current = readMapPalette(container);
      map = new MapLibreMap({
        container,
        style: buildMapStyle(
          mapDocument,
          style,
          paletteRef.current,
          initialVisibility,
        ) as unknown as StyleSpecification,
        center: [0, 0],
        zoom: 1.2,
        bearing: 0,
        pitch: 0,
        attributionControl: false,
        renderWorldCopies: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        fadeDuration: prefersReducedMotion() ? 0 : 300,
        canvasContextAttributes: MAP_VIEWER_CANVAS_CONTEXT,
      });
      mapRef.current = map;
      const currentMap = map;

      currentMap.keyboard.disableRotation();

      const canvasContainer = currentMap.getCanvasContainer();
      canvasContainer.setAttribute('role', 'application');
      canvasContainer.setAttribute(
        'aria-label',
        messages.maps.viewer.canvasLabel(mapName),
      );
      canvasContainer.setAttribute('aria-describedby', MAP_CANVAS_HELP_ID);
      canvasContainer.setAttribute(
        'aria-keyshortcuts',
        MAP_CANVAS_KEY_SHORTCUTS,
      );
      canvasContainer.setAttribute('tabindex', '0');

      map.on('zoom', updateZoom);

      map.on('error', () => {
        if (!loaded && !disposed) {
          reportEngineError();
        }
      });

      const handleContextLost = (event: Event): void => {
        event.preventDefault();

        if (!disposed) {
          setStatus('engine');
        }
      };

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

      container.addEventListener('keydown', handleKeyDown);

      map.once('load', () => {
        if (disposed) {
          return;
        }

        loaded = true;
        fitRef.current = fitToVisible;

        for (const layer of mapDocument.layers) {
          const isVisible = visibilityRef.current[layer.id] ?? layer.visible;

          for (const mapLayerId of mapLayerIdsFor(layer)) {
            try {
              currentMap.setLayoutProperty(
                mapLayerId,
                'visibility',
                isVisible ? 'visible' : 'none',
              );
            } catch {
              // La capa del estilo todavía no está disponible.
            }
          }
        }

        const camera = resolveInitialCamera(
          mapDocument,
          bounds,
          initialVisibility,
        );

        if (camera.kind === 'fit') {
          currentMap.fitBounds(
            [
              [camera.bounds.west, camera.bounds.south],
              [camera.bounds.east, camera.bounds.north],
            ],
            { padding: MAP_FIT_PADDING, duration: 0 },
          );
        } else {
          currentMap.jumpTo({
            center: [camera.center[0], camera.center[1]],
            zoom: camera.zoom,
          });
        }

        setZoom(currentMap.getZoom());
        applyTheme();
        setStatus('ready');
      });

      return () => {
        disposed = true;
        resizeObserver?.disconnect();
        themeObserver?.disconnect();
        container.removeEventListener('keydown', handleKeyDown);

        if (map !== null) {
          map
            .getCanvas()
            .removeEventListener('webglcontextlost', handleContextLost);

          try {
            map.remove();
          } catch {
            // La limpieza no debe romper StrictMode.
          }
        }

        mapRef.current = null;
        fitRef.current = () => {};
      };
    } catch {
      reportEngineError();

      return () => {
        disposed = true;
        resizeObserver?.disconnect();
        themeObserver?.disconnect();
        container.removeEventListener('keydown', handleKeyDown);

        try {
          map?.remove();
        } catch {
          // El mapa pudo no llegar a crearse.
        }

        mapRef.current = null;
      };
    }
  }, [
    active,
    bounds,
    mapDocument,
    initialVisibility,
    mapName,
    messages,
    retryTick,
    retryToken,
    style,
  ]);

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

  const fit = useCallback((): void => {
    fitRef.current();
  }, []);

  const toggleLayer = useCallback(
    (layerId: string, visible: boolean): void => {
      const currentDocument = documentRef.current;

      if (currentDocument === null) {
        return;
      }

      const layer = currentDocument.layers.find(
        (entry) => entry.id === layerId,
      );

      if (layer === undefined) {
        return;
      }

      const next = { ...visibilityRef.current, [layerId]: visible };
      visibilityRef.current = next;
      setVisibilityState({ document: currentDocument, value: next });

      const map = mapRef.current;

      if (map !== null) {
        for (const mapLayerId of mapLayerIdsFor(layer)) {
          try {
            map.setLayoutProperty(
              mapLayerId,
              'visibility',
              visible ? 'visible' : 'none',
            );
          } catch {
            // El estilo aún se está cargando; se aplica al terminar.
          }
        }
      }

      const total = formats.formatNumber(currentDocument.layers.length);
      const visibleCount = formats.formatNumber(
        visibleLayerCount(currentDocument, next),
      );

      setAnnouncement(
        visible
          ? messages.maps.viewer.announcedLayerShown(
              layer.name,
              visibleCount,
              total,
            )
          : messages.maps.viewer.announcedLayerHidden(
              layer.name,
              visibleCount,
              total,
            ),
      );
    },
    [formats, messages],
  );

  const showAllLayers = useCallback((): void => {
    const currentDocument = documentRef.current;

    if (currentDocument === null) {
      return;
    }

    const next: Record<string, boolean> = Object.fromEntries(
      currentDocument.layers.map((layer) => [layer.id, true]),
    );
    visibilityRef.current = next;
    setVisibilityState({ document: currentDocument, value: next });

    const map = mapRef.current;

    if (map !== null) {
      for (const layer of currentDocument.layers) {
        for (const mapLayerId of mapLayerIdsFor(layer)) {
          try {
            map.setLayoutProperty(mapLayerId, 'visibility', 'visible');
          } catch {
            // El estilo aún se está cargando; se aplica al terminar.
          }
        }
      }
    }

    const total = formats.formatNumber(currentDocument.layers.length);
    setAnnouncement(messages.maps.viewer.announcedAllShown(total));
  }, [formats, messages]);

  const captureThumbnail = useCallback((): void => {
    const map = mapRef.current;
    const currentDocument = documentRef.current;

    if (
      map === null ||
      currentDocument === null ||
      statusRef.current !== 'ready' ||
      thumbnailRef.current === 'pending' ||
      !hasVisibleFeatures(currentDocument, visibilityRef.current)
    ) {
      return;
    }

    thumbnailRef.current = 'pending';
    setThumbnailStatus('pending');
    const center = map.getCenter();

    void (async () => {
      try {
        const palette =
          containerRef.current === null
            ? paletteRef.current
            : readMapPalette(containerRef.current);

        if (palette === null) {
          throw new Error('La paleta del mapa no está disponible.');
        }

        const plan = createMapCapturePlan({
          document: currentDocument,
          style: styleRef.current,
          palette,
          camera: {
            center: [center.lng, center.lat],
            zoom: map.getZoom(),
            bearing: 0,
            pitch: 0,
          },
          visibleLayerIds: currentDocument.layers
            .filter((layer) => visibilityRef.current[layer.id] ?? layer.visible)
            .map((layer) => layer.id),
        });
        const content = await captureMapThumbnail(plan);
        const result = await window.worldCraft.maps.setThumbnail({
          worldId,
          id: mapId,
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
        onThumbnailSaved?.(result.data.map);
      } catch {
        console.error(
          '[WC_MAP_THUMBNAIL] No se pudo guardar la miniatura del mapa.',
        );

        if (mountedRef.current) {
          thumbnailRef.current = 'error';
          setThumbnailStatus('error');
        }
      }
    })();
  }, [mapId, onThumbnailSaved, worldId]);

  const retry = useCallback((): void => {
    thumbnailRef.current = 'idle';
    setThumbnailStatus('idle');
    setAnnouncement('');
    setStatus('idle');
    setRetryTick((current) => current + 1);
  }, []);

  const state: MapViewerState = {
    status,
    visibility,
    zoom,
    thumbnailStatus,
    announcement,
  };

  return {
    containerRef,
    state,
    actions: {
      zoomIn,
      zoomOut,
      fit,
      toggleLayer,
      showAllLayers,
      captureThumbnail,
      retry,
    },
  };
}
