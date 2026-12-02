/**
 * Runner real del benchmark del spike (#161).
 *
 * Ejecuta tres pasadas por combinación motor + tamaño con motores de verdad:
 * carga de escenas, primera composición, previews y commits, paneo con rAF,
 * deshacer/rehacer por estrategia, exportaciones y memoria. Cada motor y cada
 * canvas se libera entre escenas y pasadas; no toca IPC, red ni disco.
 */
import {
  RASTER_EXPORT_SCALES,
  type RasterAvailability,
  type RasterCamera,
  type RasterEngine,
  type RasterEngineMemory,
  type RasterEngineKind,
  type RasterExportFailureReason,
  type RasterExportScale,
  type RasterDocument,
  type RasterUndoStrategy,
  type RasterViewport,
} from './contracts';
import {
  buildBenchmarkReport,
  countLongTasks,
  frameStats,
  type BenchmarkPanPass,
  type BenchmarkPass,
  type BenchmarkPngKey,
  type BenchmarkReport,
  type BenchmarkSceneSample,
} from './benchmark';
import {
  BENCHMARK_INTERACTION_SAMPLES,
  BENCHMARK_PAN_DURATION_MS,
  BENCHMARK_PAN_WARMUP_FRAMES,
  BENCHMARK_PASSES,
  BENCHMARK_SCENE_KEYS,
  BENCHMARK_SCENES,
  BENCHMARK_UNDO_SAMPLES,
  BENCHMARK_VIEWPORT,
  createBenchmarkBrush,
  createBenchmarkDocuments,
  createBenchmarkOperations,
  createBenchmarkPoints,
  createUndoTestOperation,
  effectiveUndoStrategy,
  estimateBenchmarkMemory,
  undoStrategiesToMeasure,
  type BenchmarkMemoryEstimate,
} from './benchmark-plan';
import { Canvas2dRasterEngine } from './engine-canvas2d';
import { Webgl2RasterEngine } from './engine-webgl2';
import { planPngExport } from './export-plan';
import { fitCamera, panCamera } from './geometry';
import { documentByteLength } from './serialize';

/** Fases que la UI puede anunciar por pasada. */
export type BenchmarkPassPhase =
  | 'starting'
  | 'loading'
  | 'interacting'
  | 'panning'
  | 'undo'
  | 'exporting'
  | 'done';

/** Evento de progreso del runner. */
export interface BenchmarkPassEvent {
  readonly pass: number;
  readonly total: number;
  readonly phase: BenchmarkPassPhase;
}

/** Fábrica de motores y utilidades inyectables. */
export interface BenchmarkRunnerRuntime {
  readonly now: () => number;
  readonly requestFrame: (callback: (timeMs: number) => void) => number;
  readonly createTarget: (options?: {
    readonly visible?: boolean;
  }) => HTMLCanvasElement;
  readonly createEngine: (input: {
    readonly kind: RasterEngineKind;
    readonly target: HTMLCanvasElement;
    readonly undoStrategy: RasterUndoStrategy;
  }) => RasterEngine;
  readonly readHeapUsed: () => number | null;
  readonly viewport: RasterViewport;
}

/** Opciones del runner. */
export interface BenchmarkRunnerOptions {
  readonly engine: RasterEngineKind;
  readonly width: number;
  readonly height: number;
  readonly passes?: number;
  readonly signal?: AbortSignal;
  readonly onPass?: (event: BenchmarkPassEvent) => void;
  readonly runtime?: Partial<BenchmarkRunnerRuntime>;
}

/** Evidencia de una exportación, incluso si falla o se bloquea. */
export interface BenchmarkExportEvidence {
  readonly pass: number;
  readonly format: 'png' | 'svg';
  readonly scale: RasterExportScale | null;
  readonly ok: boolean;
  readonly ms: number;
  readonly bytes: number | null;
  readonly reason: RasterExportFailureReason | null;
}

/** Memoria de una pasada con su desglose. */
export interface BenchmarkPassMemoryEvidence {
  readonly pass: number;
  readonly engine: RasterEngineMemory;
  readonly heapBefore: number | null;
  readonly heapAfter: number | null;
  readonly estimate: BenchmarkMemoryEstimate;
}

/** Entorno en el que se ejecutó la matriz. */
export interface BenchmarkRunEnvironment {
  readonly engine: RasterEngineKind;
  readonly width: number;
  readonly height: number;
  readonly renderer: string | null;
  readonly availability: RasterAvailability;
  readonly viewport: RasterViewport;
  readonly heapAvailable: boolean;
}

/** Resultado completo del runner para la UI y la evidencia E2E. */
export interface BenchmarkRunArtifact {
  readonly report: BenchmarkReport;
  readonly passes: readonly BenchmarkPass[];
  readonly exports: readonly BenchmarkExportEvidence[];
  readonly passMemory: readonly BenchmarkPassMemoryEvidence[];
  readonly environment: BenchmarkRunEnvironment;
}

/** El motor elegido no está disponible. */
export class BenchmarkUnsupportedError extends Error {
  constructor(readonly availability: RasterAvailability) {
    super('El motor no está disponible para el benchmark.');
    this.name = 'BenchmarkUnsupportedError';
  }
}

/** El usuario detuvo el benchmark. */
export class BenchmarkCancelledError extends Error {
  constructor() {
    super('Benchmark cancelado.');
    this.name = 'BenchmarkCancelledError';
  }
}

interface PerformanceWithMemory extends Performance {
  readonly memory?: {
    readonly usedJSHeapSize?: number;
  };
}

interface LongTaskObserver {
  readonly durations: readonly number[];
  disconnect(): void;
}

function defaultReadHeapUsed(): number | null {
  if (typeof performance === 'undefined') {
    return null;
  }

  const memory = (performance as PerformanceWithMemory).memory;
  const value = memory?.usedJSHeapSize;

  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Crea el lienzo del benchmark.
 *
 * Los objetivos de medición de carga y deshacer van desacoplados para no
 * ensuciar el DOM. El objetivo principal de cada pasada se monta dentro del
 * marco 16:9 del laboratorio (`[data-raster-spike-measure-mount]`), que deja
 * libres los controles, Detener y el live region. El backing store sigue siendo
 * el viewport fijo de 960×540; el CSS solo lo escala al marco.
 */
function defaultCreateTarget(
  options: {
    readonly visible?: boolean;
  } = {},
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');

  if (options.visible !== true) {
    return canvas;
  }

  canvas.dataset.testid = 'raster-spike-benchmark-surface';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.tabIndex = -1;
  canvas.style.cssText =
    'position:absolute;inset:0;inline-size:100%;block-size:100%;display:block;';

  const mount = document.querySelector<HTMLElement>(
    '[data-raster-spike-measure-mount]',
  );

  if (mount !== null) {
    mount.append(canvas);
    return canvas;
  }

  // Sin el marco de la página (no ocurre en el laboratorio) se deja fuera de
  // pantalla para no tapar controles ni el live region.
  canvas.style.cssText =
    'position:fixed;left:-10000px;top:0;width:960px;height:540px;';
  document.body.append(canvas);

  return canvas;
}

function defaultCreateEngine(input: {
  readonly kind: RasterEngineKind;
  readonly target: HTMLCanvasElement;
  readonly undoStrategy: RasterUndoStrategy;
}): RasterEngine {
  return input.kind === 'canvas2d'
    ? new Canvas2dRasterEngine({
        target: input.target,
        undoStrategy: input.undoStrategy,
        composeAnnotations: false,
      })
    : new Webgl2RasterEngine({
        target: input.target,
        undoStrategy: input.undoStrategy,
        composeAnnotations: false,
      });
}

function resolveRuntime(
  runtime: Partial<BenchmarkRunnerRuntime> | undefined,
): BenchmarkRunnerRuntime {
  return {
    now:
      runtime?.now ??
      (() =>
        typeof performance === 'undefined' ? Date.now() : performance.now()),
    requestFrame:
      runtime?.requestFrame ??
      ((callback) => window.requestAnimationFrame(callback)),
    createTarget: runtime?.createTarget ?? defaultCreateTarget,
    createEngine: runtime?.createEngine ?? defaultCreateEngine,
    readHeapUsed: runtime?.readHeapUsed ?? defaultReadHeapUsed,
    viewport: runtime?.viewport ?? BENCHMARK_VIEWPORT,
  };
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) {
    throw new BenchmarkCancelledError();
  }
}

function assertAvailable(engine: RasterEngine): RasterAvailability {
  const availability = engine.availability();

  if (availability.status !== 'available') {
    throw new BenchmarkUnsupportedError(availability);
  }

  return availability;
}

function releaseTarget(target: HTMLCanvasElement): void {
  target.width = 0;
  target.height = 0;
  target.remove();
}

function disposeEngine(
  engine: RasterEngine | null,
  target: HTMLCanvasElement | null,
): void {
  try {
    engine?.dispose();
  } finally {
    if (target !== null) {
      releaseTarget(target);
    }
  }
}

function startLongTaskObserver(): LongTaskObserver {
  const durations: number[] = [];

  if (typeof PerformanceObserver === 'undefined') {
    return { durations, disconnect: () => undefined };
  }

  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (Number.isFinite(entry.duration)) {
          durations.push(entry.duration);
        }
      }
    });
    observer.observe({ entryTypes: ['longtask'] });

    return {
      durations,
      disconnect: () => {
        observer.disconnect();
      },
    };
  } catch {
    return { durations, disconnect: () => undefined };
  }
}

function composeInitial(
  engine: RasterEngine,
  document: { readonly width: number; readonly height: number },
  viewport: RasterViewport,
): void {
  engine.compose(
    fitCamera(document.width, document.height, viewport),
    viewport,
  );
}

/**
 * Espera al siguiente frame y compone dentro de él.
 *
 * Devuelve la latencia desde `startedAt` hasta que la composición termina en el
 * callback de rAF. Es la latencia visible, no solo el coste de encolar. El
 * valor está cuantizado al refresco del equipo: en 60 Hz el mínimo práctico es
 * ~16,7 ms, que es justo el umbral de frame del informe.
 */
function nextComposedFrame(
  engine: RasterEngine,
  camera: RasterCamera,
  viewport: RasterViewport,
  runtime: BenchmarkRunnerRuntime,
  startedAt: number,
): Promise<number> {
  return new Promise((resolve) => {
    runtime.requestFrame(() => {
      engine.compose(camera, viewport);
      resolve(runtime.now() - startedAt);
    });
  });
}

async function measureSceneLoad(
  runtime: BenchmarkRunnerRuntime,
  engineKind: RasterEngineKind,
  document: RasterDocument,
): Promise<number> {
  const target = runtime.createTarget();
  const engine = runtime.createEngine({
    kind: engineKind,
    target,
    undoStrategy: 'dirty-replay',
  });

  try {
    assertAvailable(engine);
    const started = runtime.now();
    engine.load(document);
    composeInitial(engine, document, runtime.viewport);
    return runtime.now() - started;
  } finally {
    disposeEngine(engine, target);
  }
}

async function measurePan(
  engine: RasterEngine,
  document: RasterDocument,
  runtime: BenchmarkRunnerRuntime,
  signal: AbortSignal | undefined,
): Promise<{
  readonly intervals: readonly number[];
  readonly longTasks: readonly number[];
  readonly stats: BenchmarkPanPass;
}> {
  const cameraStart = fitCamera(
    document.width,
    document.height,
    runtime.viewport,
  );
  const warmupStarted = runtime.now();

  // Dos frames de calentamiento antes de abrir el observer. Un hitch de
  // arranque se registra en warmupMs y no contamina el tramo estable.
  await new Promise<void>((resolve, reject) => {
    let frames = 0;

    const warmupTick = (): void => {
      if (signal?.aborted === true) {
        reject(new BenchmarkCancelledError());
        return;
      }

      engine.compose(cameraStart, runtime.viewport);
      frames += 1;

      if (frames >= BENCHMARK_PAN_WARMUP_FRAMES) {
        resolve();
        return;
      }

      runtime.requestFrame(warmupTick);
    };

    runtime.requestFrame(warmupTick);
  });

  const warmupMs = runtime.now() - warmupStarted;
  const observer = startLongTaskObserver();
  const intervals: number[] = [];

  try {
    await new Promise<void>((resolve, reject) => {
      let startedAt: number | null = null;
      let lastFrame: number | null = null;

      const tick = (timeMs: number): void => {
        if (signal?.aborted === true) {
          reject(new BenchmarkCancelledError());
          return;
        }

        if (startedAt === null) {
          startedAt = timeMs;
        } else if (lastFrame !== null) {
          intervals.push(Math.max(0, timeMs - lastFrame));
        }

        lastFrame = timeMs;
        const elapsed = timeMs - startedAt;

        if (elapsed >= BENCHMARK_PAN_DURATION_MS) {
          resolve();
          return;
        }

        const phase = (elapsed / BENCHMARK_PAN_DURATION_MS) * Math.PI * 2;
        engine.compose(
          panCamera(cameraStart, Math.sin(phase) * 30, Math.cos(phase) * 18),
          runtime.viewport,
        );
        runtime.requestFrame(tick);
      };

      engine.compose(cameraStart, runtime.viewport);
      runtime.requestFrame(tick);
    });
  } finally {
    observer.disconnect();
  }

  const stats = {
    ...frameStats(intervals),
    longTasks: countLongTasks(observer.durations),
    warmupMs,
  } satisfies BenchmarkPanPass;

  return { intervals, longTasks: observer.durations, stats };
}

function pngKey(scale: RasterExportScale): BenchmarkPngKey {
  return `${scale}x` as BenchmarkPngKey;
}

async function measureExports(
  engine: RasterEngine,
  document: RasterDocument,
  passNumber: number,
  now: () => number,
): Promise<{
  readonly pngMs: Readonly<Record<BenchmarkPngKey, number | null>>;
  readonly svg: { readonly bytes: number; readonly ms: number };
  readonly evidence: readonly BenchmarkExportEvidence[];
}> {
  const pngMs: Record<BenchmarkPngKey, number | null> = {
    '1x': null,
    '2x': null,
    '4x': null,
  };
  const evidence: BenchmarkExportEvidence[] = [];

  for (const scale of RASTER_EXPORT_SCALES) {
    const plan = planPngExport({
      width: document.width,
      height: document.height,
      scale,
    });

    if (!plan.allowed) {
      evidence.push({
        pass: passNumber,
        format: 'png',
        scale,
        ok: false,
        ms: 0,
        bytes: null,
        reason:
          plan.reason === 'pixel-budget'
            ? 'pixel-budget'
            : plan.reason === 'unsupported-scale'
              ? 'unsupported'
              : 'invalid-state',
      });
      continue;
    }

    const started = now();
    const result = await engine.exportPng(scale);
    const ms = now() - started;
    pngMs[pngKey(scale)] = ms;
    evidence.push({
      pass: passNumber,
      format: 'png',
      scale,
      ok: result.ok,
      ms,
      bytes: result.ok ? result.bytes.byteLength : null,
      reason: result.ok ? null : result.reason,
    });
  }

  const svgStarted = now();
  const svgResult = await engine.exportSvg();
  const svgMs = now() - svgStarted;
  const svgAttemptedBytes = svgResult.ok
    ? svgResult.bytes
    : svgResult.attemptedBytes;
  evidence.push({
    pass: passNumber,
    format: 'svg',
    scale: null,
    ok: svgResult.ok,
    ms: svgMs,
    bytes: svgAttemptedBytes,
    reason: svgResult.ok ? null : svgResult.reason,
  });

  return {
    pngMs,
    svg: {
      bytes: svgAttemptedBytes,
      ms: svgMs,
    },
    evidence,
  };
}

async function measureUndo(
  runtime: BenchmarkRunnerRuntime,
  engineKind: RasterEngineKind,
  document: RasterDocument,
  signal: AbortSignal | undefined,
): Promise<{
  readonly undoMs: Readonly<
    Partial<Record<RasterUndoStrategy, readonly number[]>>
  >;
  readonly redoMs: readonly number[];
}> {
  const undoMs: Partial<Record<RasterUndoStrategy, number[]>> = {};
  const redoMs: number[] = [];

  for (const strategy of undoStrategiesToMeasure(engineKind)) {
    throwIfAborted(signal);
    const target = runtime.createTarget();
    const engine = runtime.createEngine({
      kind: engineKind,
      target,
      undoStrategy: effectiveUndoStrategy(engineKind, strategy),
    });

    try {
      assertAvailable(engine);
      engine.load(document);
      composeInitial(engine, document, runtime.viewport);
      const testOperation = createUndoTestOperation(document);
      engine.commit(testOperation);

      const undoSamples: number[] = [];

      for (let sample = 0; sample < BENCHMARK_UNDO_SAMPLES; sample += 1) {
        throwIfAborted(signal);
        const undoStarted = runtime.now();
        const undone = engine.undo();

        if (!undone) {
          throw new Error(`El motor no pudo deshacer en ${strategy}.`);
        }

        undoSamples.push(runtime.now() - undoStarted);

        const redoStarted = runtime.now();
        const redone = engine.redo();

        if (!redone) {
          throw new Error(`El motor no pudo rehacer en ${strategy}.`);
        }

        redoMs.push(runtime.now() - redoStarted);
      }

      const reportedStrategy = engine.timings().undoStrategy;
      undoMs[reportedStrategy] = undoSamples;
    } finally {
      disposeEngine(engine, target);
    }
  }

  return { undoMs, redoMs };
}

/**
 * Ejecuta la matriz completa de una combinación motor + tamaño.
 *
 * El primer motor que falla la disponibilidad detiene el runner con
 * `BenchmarkUnsupportedError`; la UI lo traduce a estado unsupported.
 */
export async function runBenchmark(
  options: BenchmarkRunnerOptions,
): Promise<BenchmarkRunArtifact> {
  throwIfAborted(options.signal);

  const runtime = resolveRuntime(options.runtime);
  const passCount = Math.max(1, Math.trunc(options.passes ?? BENCHMARK_PASSES));
  const documents = createBenchmarkDocuments(options.width, options.height);
  const jsonBytes = Object.fromEntries(
    BENCHMARK_SCENE_KEYS.map((key) => [
      key,
      documentByteLength(documents[key]),
    ]),
  ) as Record<(typeof BENCHMARK_SCENE_KEYS)[number], number>;
  const mainDocument = documents['strokes-2k'];
  const brush = createBenchmarkBrush(mainDocument);
  const points = createBenchmarkPoints(mainDocument);
  const commitOperations = createBenchmarkOperations(
    mainDocument,
    BENCHMARK_INTERACTION_SAMPLES,
  );
  const passes: BenchmarkPass[] = [];
  const exportsEvidence: BenchmarkExportEvidence[] = [];
  const passMemory: BenchmarkPassMemoryEvidence[] = [];
  let environmentAvailability: RasterAvailability | null = null;

  for (let passIndex = 0; passIndex < passCount; passIndex += 1) {
    throwIfAborted(options.signal);
    const passNumber = passIndex + 1;
    const emit = (phase: BenchmarkPassPhase): void => {
      options.onPass?.({ pass: passNumber, total: passCount, phase });
    };
    emit('starting');
    const heapBefore = runtime.readHeapUsed();
    const loads: BenchmarkSceneSample[] = [];

    for (const key of BENCHMARK_SCENE_KEYS) {
      if (key === 'strokes-2k') {
        continue;
      }

      throwIfAborted(options.signal);
      emit('loading');
      const scene = documents[key];
      const loadMs = await measureSceneLoad(runtime, options.engine, scene);
      loads.push({
        strokes: BENCHMARK_SCENES[key].strokes,
        value: loadMs,
      });
    }

    const mainTarget = runtime.createTarget({ visible: true });
    const mainEngine = runtime.createEngine({
      kind: options.engine,
      target: mainTarget,
      undoStrategy: 'dirty-replay',
    });

    try {
      const availability = assertAvailable(mainEngine);
      environmentAvailability = availability;
      const mainStarted = runtime.now();
      mainEngine.load(mainDocument);
      composeInitial(mainEngine, mainDocument, runtime.viewport);
      loads.push({
        strokes: BENCHMARK_SCENES['strokes-2k'].strokes,
        value: runtime.now() - mainStarted,
      });
      loads.sort((a, b) => a.strokes - b.strokes);

      emit('interacting');
      const previewCpu: number[] = [];
      const previewFrame: number[] = [];
      const interactionCamera = fitCamera(
        mainDocument.width,
        mainDocument.height,
        runtime.viewport,
      );

      for (const point of points) {
        throwIfAborted(options.signal);
        const frameStarted = runtime.now();
        const cpuStarted = runtime.now();
        mainEngine.preview(brush, point);
        previewCpu.push(runtime.now() - cpuStarted);
        previewFrame.push(
          await nextComposedFrame(
            mainEngine,
            interactionCamera,
            runtime.viewport,
            runtime,
            frameStarted,
          ),
        );
      }

      mainEngine.preview(brush, null);
      const commitCpu: number[] = [];
      const commitFrame: number[] = [];

      for (const operation of commitOperations) {
        throwIfAborted(options.signal);
        const frameStarted = runtime.now();
        const cpuStarted = runtime.now();
        mainEngine.commit(operation);
        commitCpu.push(runtime.now() - cpuStarted);
        commitFrame.push(
          await nextComposedFrame(
            mainEngine,
            interactionCamera,
            runtime.viewport,
            runtime,
            frameStarted,
          ),
        );
      }

      emit('panning');
      const pan = await measurePan(
        mainEngine,
        mainDocument,
        runtime,
        options.signal,
      );

      emit('exporting');
      const engineMemory = mainEngine.memory();
      const heapAfter = runtime.readHeapUsed();
      const memoryEstimate = estimateBenchmarkMemory({
        engine: engineMemory,
        heapBefore,
        heapAfter,
        documentWidth: mainDocument.width,
        documentHeight: mainDocument.height,
      });
      passMemory.push({
        pass: passNumber,
        engine: engineMemory,
        heapBefore,
        heapAfter,
        estimate: memoryEstimate,
      });

      const exports = await measureExports(
        mainEngine,
        mainDocument,
        passNumber,
        runtime.now,
      );
      exportsEvidence.push(...exports.evidence);

      emit('undo');
      const undo = await measureUndo(
        runtime,
        options.engine,
        mainDocument,
        options.signal,
      );

      passes.push({
        engine: options.engine,
        width: options.width,
        height: options.height,
        renderer: availability.renderer,
        loads,
        json: BENCHMARK_SCENE_KEYS.map((key) => ({
          strokes: BENCHMARK_SCENES[key].strokes,
          value: jsonBytes[key],
        })),
        previewCpuMs: previewCpu,
        previewFrameMs: previewFrame,
        commitCpuMs: commitCpu,
        commitFrameMs: commitFrame,
        panFrameIntervalsMs: pan.intervals,
        longTaskDurationsMs: pan.longTasks,
        pan: pan.stats,
        undoMs: undo.undoMs,
        redoMs: undo.redoMs,
        pngMs: exports.pngMs,
        svg: exports.svg,
        memory: {
          incrementalBytes: memoryEstimate.incrementalBytes,
          peakBytes: memoryEstimate.peakBytes,
        },
      });
      emit('done');
    } finally {
      disposeEngine(mainEngine, mainTarget);
    }
  }

  throwIfAborted(options.signal);

  if (environmentAvailability === null) {
    throw new Error('El benchmark no obtuvo disponibilidad del motor.');
  }

  return {
    report: buildBenchmarkReport(passes),
    passes,
    exports: exportsEvidence,
    passMemory,
    environment: {
      engine: options.engine,
      width: options.width,
      height: options.height,
      renderer: environmentAvailability.renderer,
      availability: environmentAvailability,
      viewport: runtime.viewport,
      heapAvailable: passMemory.some(
        (memory) => memory.heapBefore !== null && memory.heapAfter !== null,
      ),
    },
  };
}
