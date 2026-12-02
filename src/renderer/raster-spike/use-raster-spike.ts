/**
 * Estado y ciclo de vida del laboratorio raster (#161).
 *
 * Mantiene el motor, la cámara, la escena y los historiales; monta el canvas
 * correcto para cada motor (un canvas no admite dos contextos), compone en rAF
 * y libera el motor al desmontar. Las acciones de dibujo devuelven operaciones
 * deterministas dentro del documento; la página solo traduce gestos.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type {
  RasterAvailability,
  RasterBrushPreview,
  RasterCamera,
  RasterDocument,
  RasterEngine,
  RasterEngineKind,
  RasterExportFailureReason,
  RasterExportScale,
  RasterLabelOperation,
  RasterOperation,
  RasterPoint,
  RasterViewport,
} from './contracts';
import {
  RASTER_DOCUMENT_SCHEMA,
  RASTER_DOCUMENT_VERSION,
  RASTER_DOCUMENT_SIZES,
  createDefaultRasterLayers,
} from './contracts';
import { BENCHMARK_PASSES } from './benchmark-plan';
import {
  BenchmarkCancelledError,
  BenchmarkUnsupportedError,
  runBenchmark,
  type BenchmarkPassEvent,
  type BenchmarkRunArtifact,
} from './benchmark-runner';
import { Canvas2dRasterEngine } from './engine-canvas2d';
import { Webgl2RasterEngine, probeWebgl2 } from './engine-webgl2';
import { exportFileName } from './export-plan';
import { fitCamera, panCamera, zoomCameraAt } from './geometry';
import { useMessages } from '../i18n/provider';
import { sceneStatistics, generateScene, type RasterSceneId } from './dataset';
import { RASTER_SCENE_COLORS } from './paint';
import { RASTER_LABEL_FONT_FAMILY } from './paint';

/** Herramienta activa del laboratorio. */
export type RasterSpikeTool = 'brush' | 'stamp' | 'path' | 'label';

/** Estado del benchmark. */
export type RasterSpikeBenchmarkState =
  'idle' | 'loading' | 'running' | 'done' | 'error';

/** Estado de una exportación manual. */
export type RasterSpikeExportState = 'idle' | 'loading' | 'done' | 'error';

/** Evidencia local de una exportación manual. */
export interface RasterSpikeExportResult {
  readonly format: 'png' | 'svg';
  readonly scale: RasterExportScale | null;
  readonly ok: boolean;
  readonly fileName: string;
  readonly bytes: number | null;
  readonly ms: number;
  readonly reason: RasterExportFailureReason | null;
}

/** Runtime inyectable para las pruebas de componentes. */
export interface RasterSpikeRuntime {
  readonly probeWebgl2: () => RasterAvailability;
  readonly createEngine: (
    kind: RasterEngineKind,
    target: HTMLCanvasElement,
  ) => RasterEngine;
  readonly runBenchmark: (options: {
    readonly engine: RasterEngineKind;
    readonly width: number;
    readonly height: number;
    readonly passes: number;
    readonly signal: AbortSignal;
    readonly onPass: (event: BenchmarkPassEvent) => void;
  }) => Promise<BenchmarkRunArtifact>;
}

/** Opciones del hook. */
export interface UseRasterSpikeOptions {
  readonly runtime?: Partial<RasterSpikeRuntime> | undefined;
}

const EMPTY_VIEWPORT: RasterViewport = {
  width: 800,
  height: 450,
};
const EMPTY_DOCUMENT_NAME = 'raster-spike-empty';
const BRUSH_SIZE_RATIO = 1 / 32;
const STAMP_SIZE_RATIO = 1 / 8;
const PATH_WIDTH_RATIO = 1 / 170;
const LABEL_SIZE_RATIO = 1 / 40;

const DEFAULT_RUNTIME: RasterSpikeRuntime = {
  probeWebgl2,
  createEngine: (kind, target) =>
    kind === 'canvas2d'
      ? new Canvas2dRasterEngine({ target, composeAnnotations: false })
      : new Webgl2RasterEngine({ target, composeAnnotations: false }),
  runBenchmark: (options) =>
    runBenchmark({
      engine: options.engine,
      width: options.width,
      height: options.height,
      passes: options.passes,
      signal: options.signal,
      onPass: options.onPass,
    }),
};

function createEmptyDocument(width: number, height: number): RasterDocument {
  return {
    schema: RASTER_DOCUMENT_SCHEMA,
    version: RASTER_DOCUMENT_VERSION,
    id: `${EMPTY_DOCUMENT_NAME}-${width}`,
    name: EMPTY_DOCUMENT_NAME,
    width,
    height,
    layers: createDefaultRasterLayers(),
    operations: [],
  };
}

/** Documento del laboratorio para una selección de dataset. */
export function createScenarioDocument(
  sceneId: RasterSceneId | null,
  stampsOn: boolean,
  width: number,
): RasterDocument {
  const height = Math.round((width * 9) / 16);

  if (sceneId === null && !stampsOn) {
    return createEmptyDocument(width, height);
  }

  if (sceneId === null) {
    return generateScene('stamps-10k', { width });
  }

  const base = generateScene(sceneId, { width });

  if (!stampsOn) {
    return base;
  }

  const stamps = generateScene('stamps-10k', { width });
  const extra = stamps.operations.filter(
    (operation) => operation.kind === 'stamp',
  );
  const operations = [
    ...base.operations,
    ...extra.map((operation) => ({
      ...operation,
      id: `add-${operation.id}`,
    })),
  ];

  return { ...base, operations };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  );
}

function sizeFor(width: number): {
  readonly width: number;
  readonly height: number;
} {
  return width === 4_096
    ? {
        width: RASTER_DOCUMENT_SIZES[1].width,
        height: RASTER_DOCUMENT_SIZES[1].height,
      }
    : {
        width: RASTER_DOCUMENT_SIZES[0].width,
        height: RASTER_DOCUMENT_SIZES[0].height,
      };
}

function now(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

function requestBrowserFrame(callback: (time: number) => void): number {
  if (typeof window.requestAnimationFrame === 'function') {
    return window.requestAnimationFrame(callback);
  }

  return window.setTimeout(() => callback(now()), 16);
}

function cancelBrowserFrame(handle: number): void {
  if (typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(handle);
  } else {
    window.clearTimeout(handle);
  }
}

function operationId(prefix: string, counter: number): string {
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

/**
 * Hook del laboratorio. Devuelve el estado y las acciones que la página
 * conecta a controles, canvas y panel.
 */
export function useRasterSpike(options: UseRasterSpikeOptions = {}) {
  const messages = useMessages();
  const runtime = useMemo(
    () => ({ ...DEFAULT_RUNTIME, ...options.runtime }),
    [options.runtime],
  );
  const [webglAvailability] = useState<RasterAvailability>(() =>
    runtime.probeWebgl2(),
  );
  const [engineKind, setEngineKindState] =
    useState<RasterEngineKind>('canvas2d');
  const [size, setSizeState] = useState<number>(2_048);
  const [sceneId, setSceneIdState] = useState<RasterSceneId | null>(null);
  const [stampsOn, setStampsOnState] = useState(false);
  const [tool, setTool] = useState<RasterSpikeTool>('brush');
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<RasterViewport>(EMPTY_VIEWPORT);
  const [document, setDocument] = useState<RasterDocument>(() =>
    createEmptyDocument(2_048, 1_152),
  );
  const [operations, setOperations] = useState<readonly RasterOperation[]>([]);
  const [camera, setCameraState] = useState<RasterCamera>(() =>
    fitCamera(2_048, 1_152, EMPTY_VIEWPORT),
  );
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<
    string | null
  >(null);
  const [engineError, setEngineError] = useState<'webgl-lost' | null>(null);
  const [benchmarkState, setBenchmarkState] =
    useState<RasterSpikeBenchmarkState>('idle');
  const [benchmarkPass, setBenchmarkPass] = useState<BenchmarkPassEvent | null>(
    null,
  );
  const [benchmarkArtifact, setBenchmarkArtifact] =
    useState<BenchmarkRunArtifact | null>(null);
  const [benchmarkReport, setBenchmarkReport] = useState<
    BenchmarkRunArtifact['report'] | null
  >(null);
  const [benchmarkError, setBenchmarkError] = useState<string | null>(null);
  const [benchmarkStale, setBenchmarkStale] = useState(false);
  const [announcement, setAnnouncement] = useState(
    messages.rasterSpike.states.idle,
  );
  const [exportState, setExportState] =
    useState<RasterSpikeExportState>('idle');
  const [exportResult, setExportResult] =
    useState<RasterSpikeExportResult | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [historyCounts, setHistoryCounts] = useState({
    canUndo: false,
    canRedo: false,
  });

  const engineRef = useRef<RasterEngine | null>(null);
  const documentRef = useRef(document);
  const cameraRef = useRef(camera);
  const viewportRef = useRef(viewport);
  const engineKindRef = useRef(engineKind);
  const sizeRef = useRef(size);
  const sceneIdRef = useRef(sceneId);
  const stampsRef = useRef(stampsOn);
  const undoStack = useRef<readonly RasterOperation[]>([]);
  const redoStack = useRef<readonly RasterOperation[]>([]);
  const idCounter = useRef(0);
  const hasUserCamera = useRef(false);
  const frameRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const reportRef = useRef(benchmarkReport);
  const operationsRef = useRef(operations);

  useEffect(() => {
    documentRef.current = document;
    cameraRef.current = camera;
    viewportRef.current = viewport;
    engineKindRef.current = engineKind;
    sizeRef.current = size;
    sceneIdRef.current = sceneId;
    stampsRef.current = stampsOn;
    reportRef.current = benchmarkReport;
    operationsRef.current = operations;
  }, [
    document,
    camera,
    viewport,
    engineKind,
    size,
    sceneId,
    stampsOn,
    benchmarkReport,
    operations,
  ]);

  const syncHistory = useCallback((): void => {
    setHistoryCounts({
      canUndo: undoStack.current.length > 0,
      canRedo: redoStack.current.length > 0,
    });
  }, []);

  const scheduleCompose = useCallback((): void => {
    if (frameRef.current !== null) {
      return;
    }

    frameRef.current = requestBrowserFrame(() => {
      frameRef.current = null;
      engineRef.current?.compose(cameraRef.current, viewportRef.current);
    });
  }, []);

  const updateCamera = useCallback(
    (next: RasterCamera, user: boolean): void => {
      cameraRef.current = next;
      setCameraState(next);

      if (user) {
        hasUserCamera.current = true;
      }

      scheduleCompose();
    },
    [scheduleCompose],
  );

  const markStale = useCallback((): void => {
    if (reportRef.current !== null) {
      setBenchmarkStale(true);
    }
  }, []);

  const clearBenchmark = useCallback((): void => {
    setBenchmarkArtifact(null);
    setBenchmarkReport(null);
    setBenchmarkStale(false);
    setBenchmarkState('idle');
    setBenchmarkPass(null);
    setBenchmarkError(null);
  }, []);

  const resetForScene = useCallback((): void => {
    undoStack.current = [];
    redoStack.current = [];
    syncHistory();
    setSelectedAnnotationId(null);
    setExportState('idle');
    setExportResult(null);
    setExportError(null);
    clearBenchmark();
    setAnnouncement(messages.rasterSpike.states.idle);
  }, [clearBenchmark, messages, syncHistory]);

  const setDocumentAndReset = useCallback(
    (next: RasterDocument): void => {
      resetForScene();
      setDocument(next);
    },
    [resetForScene],
  );

  const setEngineKind = useCallback(
    (next: RasterEngineKind): void => {
      if (next === engineKindRef.current) {
        return;
      }

      if (next === 'webgl2' && webglAvailability.status !== 'available') {
        return;
      }

      const nextDocument = createEmptyDocument(
        sizeRef.current,
        Math.round((sizeRef.current * 9) / 16),
      );
      setEngineKindState(next);
      setSceneIdState(null);
      setStampsOnState(false);
      setEngineError(null);
      setDocumentAndReset(nextDocument);
    },
    [setDocumentAndReset, webglAvailability.status],
  );

  const setSize = useCallback(
    (next: number): void => {
      if (next === sizeRef.current) {
        return;
      }

      const nextDocument = createEmptyDocument(
        next,
        Math.round((next * 9) / 16),
      );
      setSizeState(next);
      setSceneIdState(null);
      setStampsOnState(false);
      setDocumentAndReset(nextDocument);
    },
    [setDocumentAndReset],
  );

  const setSceneId = useCallback(
    (next: RasterSceneId | null): void => {
      if (next === null && sceneIdRef.current === null && !stampsRef.current) {
        return;
      }

      setSceneIdState(next);
      setDocumentAndReset(
        createScenarioDocument(next, stampsRef.current, sizeRef.current),
      );
    },
    [setDocumentAndReset],
  );

  const setStampsOn = useCallback(
    (next: boolean): void => {
      setStampsOnState(next);
      setDocumentAndReset(
        createScenarioDocument(sceneIdRef.current, next, sizeRef.current),
      );
    },
    [setDocumentAndReset],
  );

  useEffect(() => {
    if (canvas === null) {
      return;
    }

    const engine = runtime.createEngine(engineKind, canvas);
    engineRef.current = engine;

    const handleLost = (event: Event): void => {
      event.preventDefault();
      setEngineError('webgl-lost');
      setAnnouncement(messages.rasterSpike.states.webglLost);
    };

    canvas.addEventListener('webglcontextlost', handleLost);

    return () => {
      canvas.removeEventListener('webglcontextlost', handleLost);
      engine.dispose();
      engineRef.current = null;
    };
  }, [canvas, engineKind, messages, runtime]);

  useEffect(() => {
    const engine = engineRef.current;

    if (engine === null || canvas === null) {
      return;
    }

    engine.load(document);
    setOperations(document.operations);
    setEngineError(null);
    undoStack.current = [];
    redoStack.current = [];
    syncHistory();
    hasUserCamera.current = false;
    const nextCamera = fitCamera(
      document.width,
      document.height,
      viewportRef.current,
    );
    cameraRef.current = nextCamera;
    setCameraState(nextCamera);
    scheduleCompose();
  }, [canvas, document, engineKind, scheduleCompose, syncHistory]);

  useEffect(() => {
    if (container === null) {
      return;
    }

    const update = (): void => {
      const rect = container.getBoundingClientRect();
      const nextViewport = {
        width: Math.max(1, Math.round(rect.width)),
        height: Math.max(1, Math.round(rect.height)),
      };

      if (nextViewport.width < 2 || nextViewport.height < 2) {
        return;
      }

      if (
        nextViewport.width === viewportRef.current.width &&
        nextViewport.height === viewportRef.current.height
      ) {
        return;
      }

      viewportRef.current = nextViewport;
      setViewport(nextViewport);

      if (!hasUserCamera.current) {
        const nextCamera = fitCamera(
          documentRef.current.width,
          documentRef.current.height,
          nextViewport,
        );
        cameraRef.current = nextCamera;
        setCameraState(nextCamera);
      }

      scheduleCompose();
    };

    update();

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(update);
    observer.observe(container);

    return () => observer.disconnect();
  }, [container, scheduleCompose]);

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) {
        cancelBrowserFrame(frameRef.current);
        frameRef.current = null;
      }

      abortRef.current?.abort();
    };
  }, []);

  const commitOperation = useCallback(
    (operation: RasterOperation): void => {
      const engine = engineRef.current;

      if (engine === null) {
        return;
      }

      engine.commit(operation);
      undoStack.current = [...undoStack.current, operation];
      redoStack.current = [];
      setOperations((current) => [...current, operation]);
      syncHistory();
      markStale();
      scheduleCompose();
    },
    [markStale, scheduleCompose, syncHistory],
  );

  const nextBrushOperation = useCallback(
    (points: readonly RasterPoint[]): RasterOperation => {
      const currentDocument = documentRef.current;
      idCounter.current += 1;
      const id = operationId('brush', idCounter.current);

      return {
        kind: 'brush',
        id,
        layerId: 'terrain',
        seed: (idCounter.current * 2_654_435_761) >>> 0,
        points,
        size: Math.max(16, currentDocument.width * BRUSH_SIZE_RATIO),
        opacity: 0.8,
        roughness: 0.4,
        biomeColor: RASTER_SCENE_COLORS.terrain,
      };
    },
    [],
  );

  const commitBrush = useCallback(
    (points: readonly RasterPoint[]): void => {
      if (points.length === 0) {
        return;
      }

      commitOperation(nextBrushOperation(points));
    },
    [commitOperation, nextBrushOperation],
  );

  const commitStamp = useCallback(
    (point: RasterPoint): void => {
      const currentDocument = documentRef.current;
      idCounter.current += 1;
      const seed = (idCounter.current * 2_654_435_761) >>> 0;

      commitOperation({
        kind: 'stamp',
        id: operationId('stamp', idCounter.current),
        layerId: 'vegetation',
        seed,
        stamp: 'forest',
        x: point.x,
        y: point.y,
        size: Math.max(48, currentDocument.width * STAMP_SIZE_RATIO),
        rotation: (seed % 628) / 100,
        variant: seed % 3,
      });
    },
    [commitOperation],
  );

  const commitPath = useCallback(
    (points: readonly RasterPoint[]): void => {
      if (points.length === 0) {
        return;
      }

      const currentDocument = documentRef.current;
      idCounter.current += 1;

      commitOperation({
        kind: 'path',
        id: operationId('path', idCounter.current),
        layerId: 'routes',
        seed: (idCounter.current * 2_654_435_761) >>> 0,
        points,
        width: Math.max(6, currentDocument.width * PATH_WIDTH_RATIO),
        color: RASTER_SCENE_COLORS.road,
        rank: 'primary',
      });
    },
    [commitOperation],
  );

  const commitLabel = useCallback(
    (point: RasterPoint, text: string): void => {
      const value = text.trim();

      if (value.length === 0) {
        return;
      }

      const currentDocument = documentRef.current;
      idCounter.current += 1;

      commitOperation({
        kind: 'label',
        id: operationId('label', idCounter.current),
        layerId: 'annotations',
        seed: (idCounter.current * 2_654_435_761) >>> 0,
        text: value,
        x: point.x,
        y: point.y,
        size: Math.max(20, currentDocument.width * LABEL_SIZE_RATIO),
        color: RASTER_SCENE_COLORS.label,
        role: 'label',
        halo: RASTER_SCENE_COLORS.halo,
      });
    },
    [commitOperation],
  );

  const preview = useCallback(
    (point: RasterPoint | null): void => {
      const engine = engineRef.current;

      if (engine === null) {
        return;
      }

      const brush: RasterBrushPreview = {
        layerId: 'terrain',
        size: Math.max(16, documentRef.current.width * BRUSH_SIZE_RATIO),
        opacity: 0.8,
        roughness: 0.4,
        biomeColor: RASTER_SCENE_COLORS.terrain,
      };
      engine.preview(brush, point);
      scheduleCompose();
    },
    [scheduleCompose],
  );

  const undo = useCallback((): void => {
    const engine = engineRef.current;
    const operation = undoStack.current[undoStack.current.length - 1];

    if (engine === null || operation === undefined || !engine.undo()) {
      return;
    }

    undoStack.current = undoStack.current.slice(0, -1);
    redoStack.current = [...redoStack.current, operation];
    setOperations((current) =>
      current.filter((candidate) => candidate.id !== operation.id),
    );
    syncHistory();
    markStale();
    scheduleCompose();
  }, [markStale, scheduleCompose, syncHistory]);

  const redo = useCallback((): void => {
    const engine = engineRef.current;
    const operation = redoStack.current[redoStack.current.length - 1];

    if (engine === null || operation === undefined || !engine.redo()) {
      return;
    }

    redoStack.current = redoStack.current.slice(0, -1);
    undoStack.current = [...undoStack.current, operation];
    setOperations((current) => [...current, operation]);
    syncHistory();
    markStale();
    scheduleCompose();
  }, [markStale, scheduleCompose, syncHistory]);

  const clear = useCallback((): void => {
    const engine = engineRef.current;
    const removed = new Set<string>();

    if (engine === null) {
      return;
    }

    for (const operation of undoStack.current) {
      if (engine.undo()) {
        removed.add(operation.id);
        redoStack.current = [...redoStack.current, operation];
      }
    }

    undoStack.current = [];
    setOperations((current) =>
      current.filter((candidate) => !removed.has(candidate.id)),
    );
    syncHistory();
    setAnnouncement(messages.rasterSpike.controls.history.cleared);
    markStale();
    scheduleCompose();
  }, [markStale, messages, scheduleCompose, syncHistory]);

  const setCamera = useCallback(
    (next: RasterCamera): void => {
      updateCamera(next, true);
    },
    [updateCamera],
  );

  const pan = useCallback(
    (deltaX: number, deltaY: number): void => {
      updateCamera(panCamera(cameraRef.current, deltaX, deltaY), true);
    },
    [updateCamera],
  );

  const zoomAt = useCallback(
    (factor: number, anchor: RasterPoint): void => {
      updateCamera(zoomCameraAt(cameraRef.current, factor, anchor), true);
    },
    [updateCamera],
  );

  const zoomBy = useCallback(
    (factor: number): void => {
      zoomAt(factor, {
        x: viewportRef.current.width / 2,
        y: viewportRef.current.height / 2,
      });
    },
    [zoomAt],
  );

  const fit = useCallback((): void => {
    const nextCamera = fitCamera(
      documentRef.current.width,
      documentRef.current.height,
      viewportRef.current,
    );
    hasUserCamera.current = false;
    updateCamera(nextCamera, false);
  }, [updateCamera]);

  const focusAnnotation = useCallback(
    (id: string): void => {
      const label = operationsRef.current.find(
        (operation) => operation.id === id && operation.kind === 'label',
      ) as RasterLabelOperation | undefined;

      if (label === undefined) {
        return;
      }

      const zoom = cameraRef.current.zoom;
      const nextCamera: RasterCamera = {
        x: label.x - viewportRef.current.width / (2 * zoom),
        y: label.y - viewportRef.current.height / (2 * zoom),
        zoom,
      };
      setSelectedAnnotationId(id);
      updateCamera(nextCamera, true);
    },
    [updateCamera],
  );

  const runMeasuredBenchmark = useCallback(async (): Promise<void> => {
    if (
      abortRef.current !== null ||
      benchmarkState === 'loading' ||
      benchmarkState === 'running' ||
      (engineKindRef.current === 'webgl2' &&
        webglAvailability.status !== 'available')
    ) {
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setBenchmarkState('loading');
    setBenchmarkPass(null);
    setBenchmarkError(null);
    setBenchmarkStale(reportRef.current !== null);

    try {
      const { width, height } = sizeFor(sizeRef.current);
      const artifact = await runtime.runBenchmark({
        engine: engineKindRef.current,
        width,
        height,
        passes: BENCHMARK_PASSES,
        signal: controller.signal,
        onPass: (event) => {
          if (controller.signal.aborted) {
            return;
          }

          setBenchmarkState('running');
          setBenchmarkPass(event);
          setAnnouncement(
            messages.rasterSpike.live.pass(
              String(event.pass),
              String(event.total),
              messages.rasterSpike.controls.engine[engineKindRef.current],
              messages.rasterSpike.controls.resolution[
                width === 4_096 ? 'r4096' : 'r2048'
              ],
            ),
          );
        },
      });

      if (controller.signal.aborted) {
        setBenchmarkState('idle');
        setBenchmarkPass(null);
        setAnnouncement(messages.rasterSpike.states.cancelled);
        return;
      }

      setBenchmarkArtifact(artifact);
      setBenchmarkReport(artifact.report);
      setBenchmarkState('done');
      setBenchmarkStale(false);
      setAnnouncement(
        messages.rasterSpike.live.done(
          messages.rasterSpike.metrics.verdict[
            artifact.report.verdict === 'conditional-go'
              ? 'conditional'
              : artifact.report.verdict === 'no-go'
                ? 'noGo'
                : 'go'
          ],
        ),
      );
    } catch (error) {
      if (
        controller.signal.aborted ||
        error instanceof BenchmarkCancelledError
      ) {
        setBenchmarkState('idle');
        setBenchmarkPass(null);
        setAnnouncement(messages.rasterSpike.states.cancelled);
        return;
      }

      setBenchmarkState('error');
      setBenchmarkError(
        error instanceof BenchmarkUnsupportedError ? 'unsupported' : 'failed',
      );
      setAnnouncement(messages.rasterSpike.live.error);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  }, [benchmarkState, messages, runtime, webglAvailability.status]);

  const stopBenchmark = useCallback((): void => {
    abortRef.current?.abort();
    setBenchmarkState('idle');
    setBenchmarkPass(null);
    setAnnouncement(messages.rasterSpike.states.cancelled);
  }, [messages]);

  const downloadBytes = useCallback(
    (bytes: Uint8Array, fileName: string, mime: string): void => {
      if (
        typeof URL.createObjectURL !== 'function' ||
        typeof window === 'undefined' ||
        window.document === undefined
      ) {
        return;
      }

      const blob = new Blob([new Uint8Array(bytes)], { type: mime });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.rel = 'noopener';
      window.document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    },
    [],
  );

  const exportPng = useCallback(
    async (scale: RasterExportScale): Promise<void> => {
      const engine = engineRef.current;

      if (engine === null || exportState === 'loading') {
        return;
      }

      setExportState('loading');
      setExportError(null);
      setExportResult(null);
      const started = now();

      try {
        const result = await engine.exportPng(scale);
        const ms = now() - started;
        const { width, height } = sizeFor(sizeRef.current);
        const fileName = exportFileName({
          format: 'png',
          engine: engineKindRef.current,
          width,
          height,
          scale,
          documentName: documentRef.current.name,
        });

        if (!result.ok) {
          setExportResult({
            format: 'png',
            scale,
            ok: false,
            fileName,
            bytes: null,
            ms,
            reason: result.reason,
          });
          setExportError(result.reason);
          setExportState('error');
          return;
        }

        downloadBytes(result.bytes, fileName, 'image/png');
        setExportResult({
          format: 'png',
          scale,
          ok: true,
          fileName,
          bytes: result.bytes.byteLength,
          ms,
          reason: null,
        });
        setExportState('done');
      } catch {
        setExportError('encoding-failed');
        setExportState('error');
      }
    },
    [downloadBytes, exportState],
  );

  const exportSvg = useCallback(async (): Promise<void> => {
    const engine = engineRef.current;

    if (engine === null || exportState === 'loading') {
      return;
    }

    setExportState('loading');
    setExportError(null);
    setExportResult(null);
    const started = now();

    try {
      const result = await engine.exportSvg();
      const ms = now() - started;
      const { width, height } = sizeFor(sizeRef.current);
      const fileName = exportFileName({
        format: 'svg',
        engine: engineKindRef.current,
        width,
        height,
        documentName: documentRef.current.name,
      });

      if (!result.ok) {
        setExportResult({
          format: 'svg',
          scale: null,
          ok: false,
          fileName,
          bytes: result.attemptedBytes,
          ms,
          reason: result.reason,
        });
        setExportError(result.reason);
        setExportState('error');
        return;
      }

      downloadBytes(
        new TextEncoder().encode(result.svg),
        fileName,
        'image/svg+xml',
      );
      setExportResult({
        format: 'svg',
        scale: null,
        ok: true,
        fileName,
        bytes: result.bytes,
        ms,
        reason: null,
      });
      setExportState('done');
    } catch {
      setExportError('encoding-failed');
      setExportState('error');
    }
  }, [downloadBytes, exportState]);

  const sceneStatisticsValue = useMemo(
    () => sceneStatistics({ ...document, operations }),
    [document, operations],
  );

  const annotations = useMemo(
    () =>
      operations.filter(
        (operation): operation is RasterLabelOperation =>
          operation.kind === 'label',
      ),
    [operations],
  );

  const canUndo = historyCounts.canUndo;
  const canRedo = historyCounts.canRedo;

  return {
    messages,
    canvas,
    setCanvas,
    setContainer,
    viewport,
    camera,
    engineKind,
    setEngineKind,
    size,
    setSize,
    sceneId,
    setSceneId,
    stampsOn,
    setStampsOn,
    datasetKey: sceneId ?? (stampsOn ? 'stamps-10k' : 'empty'),
    tool,
    setTool,
    document,
    operations,
    statistics: sceneStatisticsValue,
    annotations,
    selectedAnnotationId,
    focusAnnotation,
    empty: operations.length === 0,
    engineError,
    webglAvailability,
    webglAvailable: webglAvailability.status === 'available',
    benchmarkState,
    benchmarkPass,
    benchmarkArtifact,
    benchmarkReport,
    benchmarkError,
    benchmarkStale,
    announcement,
    runBenchmark: runMeasuredBenchmark,
    stopBenchmark,
    exportState,
    exportResult,
    exportError,
    exportPng,
    exportSvg,
    canUndo,
    canRedo,
    undo,
    redo,
    clear,
    commitBrush,
    commitStamp,
    commitPath,
    commitLabel,
    preview,
    setCamera,
    pan,
    zoomAt,
    zoomBy,
    fit,
    labelFontFamily: RASTER_LABEL_FONT_FAMILY,
    isEditableTarget,
  };
}

/** Tipo del valor devuelto por el hook para la página. */
export type RasterSpikeController = ReturnType<typeof useRasterSpike>;
