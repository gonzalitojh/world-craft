/**
 * Informe de rendimiento del spike.
 *
 * Todo es puro y tipado: no toca `window`, `performance` ni el DOM. La UI
 * inyecta el reloj y el planificador de frames (`FrameProbe`) y entrega las
 * muestras de cada pasada; este módulo calcula medianas, p95, fps, long tasks,
 * umbrales y veredicto GO / GO condicional / NO-GO.
 */
import {
  RASTER_UNDO_STRATEGIES,
  type RasterEngineKind,
  type RasterUndoStrategy,
} from './contracts';
import { availablePngScales } from './export-plan';

/** Esquema del informe para la evidencia del spike. */
export const BENCHMARK_SCHEMA = 'world-craft/raster-spike-benchmark';

/** Versión del informe. */
export const BENCHMARK_VERSION = 1;

/** Umbral de long task y de frame largo en milisegundos. */
export const LONG_TASK_MS = 50;

/** Veredicto del spike. */
export type BenchmarkVerdict = 'go' | 'conditional-go' | 'no-go' | 'incomplete';

/** Unidad de una comprobación. */
export type BenchmarkUnit = 'ms' | 'fps' | 'count' | 'bytes';

/** Estado de una comprobación. */
export type BenchmarkCheckStatus =
  'pass' | 'fail' | 'missing' | 'not-applicable';

/** Severidad de una comprobación. */
export type BenchmarkCheckSeverity = 'hard' | 'soft';

/** Identificadores estables de umbral; la UI los traduce a mensajes. */
export type BenchmarkMetricId =
  | 'pan-p95'
  | 'fps-target'
  | 'fps-floor'
  | 'long-tasks'
  | 'preview-p95'
  | 'commit-p95'
  | 'load-5k'
  | 'undo-p95'
  | 'undo-strategy'
  | 'undo-floor'
  | 'json-2k'
  | 'json-limit'
  | 'memory-incremental'
  | 'memory-incremental-limit'
  | 'memory-peak'
  | 'png-1x'
  | 'png-2x'
  | 'png-4x'
  | 'svg-budget';

/** Comprobación de umbral con su medida y su límite. */
export interface BenchmarkCheck {
  readonly id: BenchmarkMetricId;
  readonly severity: BenchmarkCheckSeverity;
  readonly status: BenchmarkCheckStatus;
  readonly actual: number | null;
  readonly limit: number | null;
  readonly unit: BenchmarkUnit;
  readonly strategy: RasterUndoStrategy | null;
  /** Las comprobaciones informativas no cambian el veredicto. */
  readonly decisive: boolean;
}

/** Resumen de una serie temporal. */
export interface BenchmarkSummary {
  readonly median: number;
  readonly p95: number;
  readonly min: number;
  readonly max: number;
  readonly samples: number;
  readonly passes: number;
}

/** Estadísticas de los intervalos entre frames. */
export interface BenchmarkFrameStats {
  readonly frames: number;
  readonly durationMs: number;
  readonly fps: number;
  readonly medianFrameMs: number;
  readonly p95FrameMs: number;
  readonly maxFrameMs: number;
  readonly longFrames: number;
}

/** Estadísticas de paneo de una pasada, sin el calentamiento. */
export interface BenchmarkPanPass extends BenchmarkFrameStats {
  readonly longTasks: number;
  readonly warmupMs: number;
}

/** Agregación del paneo: mediana de las pasadas, no flatten. */
export interface BenchmarkPanAggregate {
  readonly p95Ms: number;
  readonly fps: number;
  /** Peor pasada: el umbral exige cero long tasks en cada tramo medido. */
  readonly longTasks: number;
  readonly warmupMs: number;
  readonly passes: readonly BenchmarkPanPass[];
}

/** Clave de escala PNG del informe. */
export type BenchmarkPngKey = '1x' | '2x' | '4x';

/** Medida de carga o tamaño por número de trazos. */
export interface BenchmarkSceneSample {
  readonly strokes: number;
  readonly value: number;
}

/** Una pasada completa de medida. */
export interface BenchmarkPass {
  readonly engine: RasterEngineKind;
  readonly width: number;
  readonly height: number;
  readonly renderer: string | null;
  readonly loads: readonly BenchmarkSceneSample[];
  readonly json: readonly BenchmarkSceneSample[];
  readonly previewCpuMs: readonly number[];
  readonly previewFrameMs: readonly number[];
  readonly commitCpuMs: readonly number[];
  readonly commitFrameMs: readonly number[];
  readonly panFrameIntervalsMs: readonly number[];
  readonly longTaskDurationsMs: readonly number[];
  readonly pan: BenchmarkPanPass;
  readonly undoMs: Readonly<
    Partial<Record<RasterUndoStrategy, readonly number[]>>
  >;
  readonly redoMs: readonly number[];
  readonly pngMs: Readonly<Record<BenchmarkPngKey, number | null>>;
  readonly svg: { readonly bytes: number; readonly ms: number };
  readonly memory: {
    readonly incrementalBytes: number;
    readonly peakBytes: number;
  } | null;
}

/** Agregación de las tres pasadas. */
export interface BenchmarkAggregates {
  readonly loads: readonly {
    readonly strokes: number;
    readonly summary: BenchmarkSummary;
  }[];
  readonly json: readonly {
    readonly strokes: number;
    readonly summary: BenchmarkSummary;
  }[];
  readonly previewCpu: BenchmarkSummary | null;
  readonly previewFrame: BenchmarkSummary | null;
  readonly commitCpu: BenchmarkSummary | null;
  readonly commitFrame: BenchmarkSummary | null;
  readonly pan: BenchmarkPanAggregate | null;
  readonly longTasks: number | null;
  readonly undo: Readonly<
    Partial<Record<RasterUndoStrategy, BenchmarkSummary | null>>
  >;
  readonly redo: BenchmarkSummary | null;
  readonly png: Readonly<Record<BenchmarkPngKey, BenchmarkSummary | null>>;
  readonly svg: {
    readonly bytes: BenchmarkSummary | null;
    readonly ms: BenchmarkSummary | null;
  };
  readonly memory: {
    readonly incremental: BenchmarkSummary | null;
    readonly peak: BenchmarkSummary | null;
  } | null;
}

/** Informe completo de un motor y un tamaño. */
export interface BenchmarkReport {
  readonly schema: typeof BENCHMARK_SCHEMA;
  readonly version: typeof BENCHMARK_VERSION;
  readonly engine: RasterEngineKind;
  readonly width: number;
  readonly height: number;
  readonly renderer: string | null;
  readonly passCount: number;
  readonly aggregates: BenchmarkAggregates;
  readonly checks: readonly BenchmarkCheck[];
  readonly verdict: BenchmarkVerdict;
}

/** Planificador de frames inyectable (evita depender de `requestAnimationFrame`). */
export interface FrameMeasurementScheduler {
  requestFrame(callback: (timeMs: number) => void): number;
  cancelFrame(handle: number): void;
}

/** Opciones de `FrameProbe`. */
export interface FrameProbeOptions {
  readonly longFrameMs?: number;
  readonly maxFrames?: number;
}

function finiteValues(values: readonly number[]): number[] {
  return values.filter((value) => Number.isFinite(value));
}

/** Mediana de una lista; `NaN` si está vacía. */
export function median(values: readonly number[]): number {
  return percentile(values, 50);
}

/** Percentil con interpolación lineal; `NaN` si la lista está vacía. */
export function percentile(
  values: readonly number[],
  position: number,
): number {
  const valid = finiteValues(values);

  if (valid.length === 0) {
    return Number.NaN;
  }

  const sorted = [...valid].sort((a, b) => a - b);
  const clamped = Math.min(100, Math.max(0, position)) / 100;
  const index = (sorted.length - 1) * clamped;
  const lowerIndex = Math.floor(index);
  const upperIndex = Math.ceil(index);
  const lower = sorted[lowerIndex];
  const upper = sorted[upperIndex];

  if (lower === undefined) {
    return Number.NaN;
  }

  if (upper === undefined || lowerIndex === upperIndex) {
    return lower;
  }

  return lower + (upper - lower) * (index - lowerIndex);
}

/** Media de una lista; 0 si está vacía. */
export function mean(values: readonly number[]): number {
  const valid = finiteValues(values);

  if (valid.length === 0) {
    return 0;
  }

  let total = 0;

  for (const value of valid) {
    total += value;
  }

  return total / valid.length;
}

/** FPS a partir de los intervalos entre frames. */
export function fpsFromFrameIntervals(intervals: readonly number[]): number {
  const average = mean(intervals);
  return average > 0 ? 1_000 / average : 0;
}

/** Cuenta long tasks (por defecto, 50 ms o más). */
export function countLongTasks(
  durations: readonly number[],
  thresholdMs: number = LONG_TASK_MS,
): number {
  return finiteValues(durations).filter((duration) => duration >= thresholdMs)
    .length;
}

/** Estadísticas de frames a partir de los intervalos. */
export function frameStats(
  intervals: readonly number[],
  longFrameMs: number = LONG_TASK_MS,
): BenchmarkFrameStats {
  const valid = finiteValues(intervals);
  const durationMs = valid.reduce((total, value) => total + value, 0);

  return {
    frames: valid.length,
    durationMs,
    fps: fpsFromFrameIntervals(valid),
    medianFrameMs: median(valid),
    p95FrameMs: percentile(valid, 95),
    maxFrameMs: valid.length === 0 ? 0 : Math.max(...valid),
    longFrames: countLongTasks(valid, longFrameMs),
  };
}

/** Resumen de varias pasadas: mediana de medianas y p95 de la muestra unida. */
export function summarizePassSeries(
  seriesPerPass: readonly (readonly number[])[],
): BenchmarkSummary | null {
  const passMedians: number[] = [];
  const pooled: number[] = [];
  let passes = 0;

  for (const series of seriesPerPass) {
    const valid = finiteValues(series);

    if (valid.length === 0) {
      continue;
    }

    passes += 1;
    passMedians.push(median(valid));
    pooled.push(...valid);
  }

  if (pooled.length === 0) {
    return null;
  }

  let min = pooled[0] ?? 0;
  let max = pooled[0] ?? 0;

  for (const value of pooled) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }

  return {
    median: median(passMedians),
    p95: percentile(pooled, 95),
    min,
    max,
    samples: pooled.length,
    passes,
  };
}

/** Resumen de una única serie (una pasada). */
export function summarizeValues(
  values: readonly number[],
): BenchmarkSummary | null {
  return summarizePassSeries([values]);
}

/** Sonda de frames con planificador inyectado. */
export class FrameProbe {
  private intervals: number[] = [];
  private lastTime: number | null = null;
  private handle: number | null = null;
  private running = false;

  constructor(
    private readonly scheduler: FrameMeasurementScheduler,
    private readonly options: FrameProbeOptions = {},
  ) {}

  get samples(): readonly number[] {
    return this.intervals;
  }

  get active(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) {
      return;
    }

    this.intervals = [];
    this.lastTime = null;
    this.running = true;
    this.handle = this.scheduler.requestFrame(this.tick);
  }

  stop(): void {
    this.running = false;

    if (this.handle !== null) {
      this.scheduler.cancelFrame(this.handle);
      this.handle = null;
    }
  }

  reset(): void {
    this.stop();
    this.intervals = [];
    this.lastTime = null;
  }

  stats(): BenchmarkFrameStats {
    return frameStats(this.intervals, this.options.longFrameMs ?? LONG_TASK_MS);
  }

  private readonly tick = (timeMs: number): void => {
    if (!this.running) {
      return;
    }

    if (this.lastTime !== null) {
      this.intervals.push(Math.max(0, timeMs - this.lastTime));
    }

    this.lastTime = timeMs;
    const maxFrames = this.options.maxFrames ?? 600;

    if (this.intervals.length >= maxFrames) {
      this.running = false;
      this.handle = null;
      return;
    }

    this.handle = this.scheduler.requestFrame(this.tick);
  };
}

function scenesFor(
  passes: readonly BenchmarkPass[],
  key: 'loads' | 'json',
): readonly number[] {
  const strokes = new Set<number>();

  for (const pass of passes) {
    for (const sample of pass[key]) {
      if (Number.isFinite(sample.strokes)) {
        strokes.add(sample.strokes);
      }
    }
  }

  return [...strokes].sort((a, b) => a - b);
}

function sceneValue(
  samples: readonly BenchmarkSceneSample[],
  strokes: number,
): number[] {
  const sample = samples.find((item) => item.strokes === strokes);
  return sample === undefined ? [] : [sample.value];
}

function seriesForPasses(
  passes: readonly BenchmarkPass[],
  selector: (pass: BenchmarkPass) => readonly number[],
): readonly (readonly number[])[] {
  return passes.map(selector);
}

function summarizePng(
  passes: readonly BenchmarkPass[],
  key: BenchmarkPngKey,
): BenchmarkSummary | null {
  const series = passes
    .map((pass) => pass.pngMs[key])
    .filter(
      (value): value is number => value !== null && Number.isFinite(value),
    )
    .map((value) => [value]);

  return summarizePassSeries(series);
}

/** Agrega varias pasadas; exige el mismo motor y tamaño. */
export function buildBenchmarkAggregates(
  passes: readonly BenchmarkPass[],
): BenchmarkAggregates {
  if (passes.length === 0) {
    throw new Error('El informe necesita al menos una pasada.');
  }

  const first = passes[0];

  if (first === undefined) {
    throw new Error('El informe necesita al menos una pasada.');
  }

  for (const pass of passes) {
    if (
      pass.engine !== first.engine ||
      pass.width !== first.width ||
      pass.height !== first.height
    ) {
      throw new Error('No se pueden mezclar motores o tamaños en un informe.');
    }
  }

  const loads = scenesFor(passes, 'loads').flatMap((strokes) => {
    const summary = summarizePassSeries(
      passes.map((pass) => sceneValue(pass.loads, strokes)),
    );

    return summary === null ? [] : [{ strokes, summary }];
  });

  const json = scenesFor(passes, 'json').flatMap((strokes) => {
    const summary = summarizePassSeries(
      passes.map((pass) => sceneValue(pass.json, strokes)),
    );

    return summary === null ? [] : [{ strokes, summary }];
  });

  const panPasses = passes
    .map((pass) => pass.pan)
    .filter((pass) => pass.frames > 0);
  const pan: BenchmarkPanAggregate | null =
    panPasses.length === 0
      ? null
      : {
          p95Ms: median(panPasses.map((pass) => pass.p95FrameMs)),
          fps: median(panPasses.map((pass) => pass.fps)),
          longTasks: Math.max(...panPasses.map((pass) => pass.longTasks)),
          warmupMs: median(panPasses.map((pass) => pass.warmupMs)),
          passes: panPasses,
        };
  const longTasks = pan?.longTasks ?? null;

  const undo: Partial<Record<RasterUndoStrategy, BenchmarkSummary | null>> = {};

  for (const strategy of RASTER_UNDO_STRATEGIES) {
    undo[strategy] = summarizePassSeries(
      passes.map((pass) => pass.undoMs[strategy] ?? []),
    );
  }

  const memoryPasses = passes
    .map((pass) => pass.memory)
    .filter(
      (
        memory,
      ): memory is {
        readonly incrementalBytes: number;
        readonly peakBytes: number;
      } => memory !== null,
    );

  return {
    loads,
    json,
    previewCpu: summarizePassSeries(
      seriesForPasses(passes, (pass) => pass.previewCpuMs),
    ),
    previewFrame: summarizePassSeries(
      seriesForPasses(passes, (pass) => pass.previewFrameMs),
    ),
    commitCpu: summarizePassSeries(
      seriesForPasses(passes, (pass) => pass.commitCpuMs),
    ),
    commitFrame: summarizePassSeries(
      seriesForPasses(passes, (pass) => pass.commitFrameMs),
    ),
    pan,
    longTasks,
    undo,
    redo: summarizePassSeries(seriesForPasses(passes, (pass) => pass.redoMs)),
    png: {
      '1x': summarizePng(passes, '1x'),
      '2x': summarizePng(passes, '2x'),
      '4x': summarizePng(passes, '4x'),
    },
    svg: {
      bytes: summarizePassSeries(passes.map((pass) => [pass.svg.bytes])),
      ms: summarizePassSeries(passes.map((pass) => [pass.svg.ms])),
    },
    memory:
      memoryPasses.length === 0
        ? null
        : {
            incremental: summarizePassSeries(
              memoryPasses.map((memory) => [memory.incrementalBytes]),
            ),
            peak: summarizePassSeries(
              memoryPasses.map((memory) => [memory.peakBytes]),
            ),
          },
  };
}

const MIB = 1_024 * 1_024;
const GIB = 1_024 * MIB;

function makeCheck(
  id: BenchmarkMetricId,
  severity: BenchmarkCheckSeverity,
  status: BenchmarkCheckStatus,
  actual: number | null,
  limit: number | null,
  unit: BenchmarkUnit,
  strategy: RasterUndoStrategy | null = null,
  decisive = true,
): BenchmarkCheck {
  return { id, severity, status, actual, limit, unit, strategy, decisive };
}

function evaluate(
  id: BenchmarkMetricId,
  severity: BenchmarkCheckSeverity,
  actual: number | null,
  limit: number,
  unit: BenchmarkUnit,
  comparator: 'max' | 'min',
  applicable = true,
  strategy: RasterUndoStrategy | null = null,
  decisive = true,
): BenchmarkCheck {
  if (!applicable) {
    return makeCheck(
      id,
      severity,
      'not-applicable',
      null,
      null,
      unit,
      strategy,
      decisive,
    );
  }

  if (actual === null || !Number.isFinite(actual)) {
    return makeCheck(
      id,
      severity,
      'missing',
      null,
      limit,
      unit,
      strategy,
      decisive,
    );
  }

  const passes = comparator === 'max' ? actual <= limit : actual >= limit;

  return makeCheck(
    id,
    severity,
    passes ? 'pass' : 'fail',
    actual,
    limit,
    unit,
    strategy,
    decisive,
  );
}

/** Evalúa los umbrales del plan para un tamaño y una agregación. */
export function evaluateBenchmarkThresholds(
  width: number,
  height: number,
  aggregates: BenchmarkAggregates,
): readonly BenchmarkCheck[] {
  const standard = width === 2_048 && height === 1_152;
  const commitLimit = standard ? 16.7 : 33;
  const loadLimit = standard ? 2_000 : 5_000;
  const incrementalLimit = standard ? 300 * MIB : 600 * MIB;
  const peakLimit = standard ? 800 * MIB : 1.3 * GIB;
  const json2k = aggregates.json.find((entry) => entry.strokes === 2_000);
  const load5k = aggregates.loads.find((entry) => entry.strokes === 5_000);
  const undoValues = RASTER_UNDO_STRATEGIES.flatMap((strategy) => {
    const value = aggregates.undo[strategy]?.p95;
    return value === undefined || !Number.isFinite(value) ? [] : [value];
  });
  const undoBest = undoValues.length === 0 ? null : Math.min(...undoValues);
  const scales = availablePngScales(width, height);
  const twoXAvailable = scales.includes(2);
  const fourXAvailable = scales.includes(4);

  const checks: BenchmarkCheck[] = [
    evaluate(
      'pan-p95',
      'soft',
      aggregates.pan?.p95Ms ?? null,
      16.7,
      'ms',
      'max',
    ),
    evaluate(
      'fps-target',
      'soft',
      aggregates.pan?.fps ?? null,
      59,
      'fps',
      'min',
    ),
    evaluate(
      'fps-floor',
      'hard',
      aggregates.pan?.fps ?? null,
      30,
      'fps',
      'min',
    ),
    evaluate('long-tasks', 'soft', aggregates.longTasks, 0, 'count', 'max'),
    evaluate(
      'preview-p95',
      'soft',
      aggregates.previewFrame?.p95 ?? null,
      16.7,
      'ms',
      'max',
    ),
    evaluate(
      'commit-p95',
      'soft',
      aggregates.commitFrame?.p95 ?? null,
      commitLimit,
      'ms',
      'max',
    ),
    evaluate(
      'load-5k',
      'soft',
      load5k?.summary.median ?? null,
      loadLimit,
      'ms',
      'max',
    ),
    evaluate(
      'json-2k',
      'soft',
      json2k?.summary.median ?? null,
      8 * MIB,
      'bytes',
      'max',
    ),
    evaluate(
      'json-limit',
      'hard',
      json2k?.summary.median ?? null,
      16 * MIB,
      'bytes',
      'max',
    ),
    evaluate(
      'memory-incremental',
      'soft',
      aggregates.memory?.incremental?.median ?? null,
      incrementalLimit,
      'bytes',
      'max',
    ),
    evaluate(
      'memory-incremental-limit',
      'hard',
      aggregates.memory?.incremental?.median ?? null,
      1 * GIB,
      'bytes',
      'max',
      standard,
    ),
    evaluate(
      'memory-peak',
      'soft',
      aggregates.memory?.peak?.median ?? null,
      peakLimit,
      'bytes',
      'max',
    ),
    evaluate(
      'png-1x',
      'soft',
      aggregates.png['1x']?.median ?? null,
      2_000,
      'ms',
      'max',
    ),
    evaluate(
      'png-2x',
      'soft',
      aggregates.png['2x']?.median ?? null,
      5_000,
      'ms',
      'max',
      twoXAvailable,
    ),
    evaluate(
      'png-4x',
      'soft',
      aggregates.png['4x']?.median ?? null,
      10_000,
      'ms',
      'max',
      fourXAvailable,
    ),
    evaluate(
      'svg-budget',
      'soft',
      aggregates.svg.bytes?.median ?? null,
      16 * MIB,
      'bytes',
      'max',
    ),
  ];

  for (const strategy of RASTER_UNDO_STRATEGIES) {
    const summary = aggregates.undo[strategy];

    checks.push(
      evaluate(
        'undo-strategy',
        'soft',
        summary?.p95 ?? null,
        16.7,
        'ms',
        'max',
        summary !== null && summary !== undefined,
        strategy,
        false,
      ),
    );
  }

  // El plan elige la mejor estrategia: el umbral blando se evalúa sobre la más
  // rápida y el duro solo falla si ninguna baja de 100 ms.
  checks.push(evaluate('undo-p95', 'soft', undoBest, 16.7, 'ms', 'max'));
  checks.push(evaluate('undo-floor', 'hard', undoBest, 100, 'ms', 'max'));

  return checks;
}

/** Calcula el veredicto a partir de las comprobaciones. */
export function verdictFromChecks(
  checks: readonly BenchmarkCheck[],
): BenchmarkVerdict {
  const decisive = checks.filter((check) => check.decisive);

  if (decisive.some((check) => check.status === 'missing')) {
    return 'incomplete';
  }

  if (
    decisive.some(
      (check) => check.severity === 'hard' && check.status === 'fail',
    )
  ) {
    return 'no-go';
  }

  if (decisive.some((check) => check.status === 'fail')) {
    return 'conditional-go';
  }

  return 'go';
}

/** Construye el informe completo de una matriz motor + tamaño. */
export function buildBenchmarkReport(
  passes: readonly BenchmarkPass[],
): BenchmarkReport {
  const first = passes[0];

  if (first === undefined) {
    throw new Error('El informe necesita al menos una pasada.');
  }

  const aggregates = buildBenchmarkAggregates(passes);
  const checks = evaluateBenchmarkThresholds(
    first.width,
    first.height,
    aggregates,
  );
  const renderer =
    passes.find((pass) => pass.renderer !== null)?.renderer ?? null;

  return {
    schema: BENCHMARK_SCHEMA,
    version: BENCHMARK_VERSION,
    engine: first.engine,
    width: first.width,
    height: first.height,
    renderer,
    passCount: passes.length,
    aggregates,
    checks,
    verdict: verdictFromChecks(checks),
  };
}
