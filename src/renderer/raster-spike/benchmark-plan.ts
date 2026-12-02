/**
 * Piezas puras del runner de benchmark del spike (#161).
 *
 * Aquí viven las escenas que mide el runner, las operaciones sintéticas
 * deterministas, la selección de estrategias de deshacer y el cálculo de
 * memoria. El runner real (`benchmark-runner.ts`) aporta Canvas/WebGL, rAF y
 * `PerformanceObserver`; estas funciones se prueban en Node sin DOM.
 */
import {
  RASTER_UNDO_STRATEGIES,
  type RasterBrushOperation,
  type RasterBrushPreview,
  type RasterDocument,
  type RasterEngineKind,
  type RasterEngineMemory,
  type RasterPoint,
  type RasterUndoStrategy,
} from './contracts';
import { generateScene } from './dataset';
import { RASTER_SCENE_COLORS } from './paint';

/** Viewport fijo de las medidas para que las cifras sean comparables. */
export const BENCHMARK_VIEWPORT = { width: 960, height: 540 } as const;

/** Pasadas por combinación motor + tamaño. */
export const BENCHMARK_PASSES = 3;

/** Muestras de preview y commit por pasada. */
export const BENCHMARK_INTERACTION_SAMPLES = 20;

/** Muestras de deshacer y rehacer por estrategia. */
export const BENCHMARK_UNDO_SAMPLES = 5;

/** Duración del paneo sintético con `requestAnimationFrame`. */
export const BENCHMARK_PAN_DURATION_MS = 1_200;

/** Frames de calentamiento antes de abrir el observer de paneo. */
export const BENCHMARK_PAN_WARMUP_FRAMES = 2;

/** Escenas que se cargan y serializan en cada pasada. */
export const BENCHMARK_SCENE_KEYS = [
  'strokes-1k',
  'strokes-2k',
  'strokes-5k',
  'stamps-10k',
] as const;

/** Escena medida por el runner. */
export type BenchmarkSceneKey = (typeof BENCHMARK_SCENE_KEYS)[number];

/** Metadatos de una escena del benchmark. */
export interface BenchmarkSceneDescriptor {
  readonly key: BenchmarkSceneKey;
  readonly strokes: number;
  readonly labelStrokes: number;
}

/** Catálogo de escenas del benchmark. */
export const BENCHMARK_SCENES: Readonly<
  Record<BenchmarkSceneKey, BenchmarkSceneDescriptor>
> = {
  'strokes-1k': { key: 'strokes-1k', strokes: 1_000, labelStrokes: 1_000 },
  'strokes-2k': { key: 'strokes-2k', strokes: 2_000, labelStrokes: 2_000 },
  'strokes-5k': { key: 'strokes-5k', strokes: 5_000, labelStrokes: 5_000 },
  'stamps-10k': { key: 'stamps-10k', strokes: 10_000, labelStrokes: 10_000 },
};

/** Documentos deterministas de las cuatro escenas, a un tamaño dado. */
export function createBenchmarkDocuments(
  width: number,
  height: number,
): Readonly<Record<BenchmarkSceneKey, RasterDocument>> {
  return {
    'strokes-1k': generateScene('strokes-1k', { width, height }),
    'strokes-2k': generateScene('strokes-2k', { width, height }),
    'strokes-5k': generateScene('strokes-5k', { width, height }),
    'stamps-10k': generateScene('stamps-10k', { width, height }),
  };
}

/** Puntos sintéticos deterministas para preview, repartidos por el lienzo. */
export function createBenchmarkPoints(
  document: RasterDocument,
  count: number = BENCHMARK_INTERACTION_SAMPLES,
): readonly RasterPoint[] {
  const safeCount = Math.max(1, Math.trunc(count));
  const insetX = document.width * 0.2;
  const insetY = document.height * 0.2;
  const usableWidth = document.width - insetX * 2;
  const usableHeight = document.height - insetY * 2;

  return Array.from({ length: safeCount }, (_, index) => {
    const angle = (index / safeCount) * Math.PI * 2;
    const radius = 0.18 + (index % 5) * 0.04;

    return {
      x: insetX + usableWidth * (0.5 + Math.cos(angle) * radius),
      y: insetY + usableHeight * (0.5 + Math.sin(angle) * radius),
    };
  });
}

/** Ajustes de preview del pincel del benchmark. */
export function createBenchmarkBrush(
  document: RasterDocument,
): RasterBrushPreview {
  return {
    layerId: 'terrain',
    size: Math.max(18, document.width / 48),
    opacity: 0.8,
    roughness: 0.35,
    biomeColor: RASTER_SCENE_COLORS.terrain,
  };
}

function brushPath(
  document: RasterDocument,
  index: number,
): readonly RasterPoint[] {
  const baseX = document.width * (0.3 + (index % 5) * 0.08);
  const baseY = document.height * (0.35 + (index % 4) * 0.08);
  const step = Math.max(10, document.width / 100);

  return [
    { x: baseX, y: baseY },
    { x: baseX + step * 2, y: baseY + step },
    { x: baseX + step * 3, y: baseY - step * 0.5 },
    { x: baseX + step * 4, y: baseY + step * 0.5 },
  ];
}

/** Operaciones de commit sintéticas y deterministas para medir el motor. */
export function createBenchmarkOperations(
  document: RasterDocument,
  count: number = BENCHMARK_INTERACTION_SAMPLES,
): readonly RasterBrushOperation[] {
  const safeCount = Math.max(1, Math.trunc(count));

  return Array.from({ length: safeCount }, (_, index) => ({
    kind: 'brush',
    id: `bench-commit-${String(index).padStart(3, '0')}`,
    layerId: 'terrain' as const,
    seed: 10_000 + index,
    points: brushPath(document, index),
    size: 22 + (index % 5) * 6,
    opacity: 0.8,
    roughness: 0.3,
    biomeColor: RASTER_SCENE_COLORS.terrain,
  }));
}

/** Operación de prueba para el ciclo deshacer/rehacer. */
export function createUndoTestOperation(
  document: RasterDocument,
): RasterBrushOperation {
  return {
    kind: 'brush',
    id: 'bench-undo',
    layerId: 'terrain',
    seed: 90_001,
    points: [
      { x: document.width * 0.45, y: document.height * 0.45 },
      { x: document.width * 0.55, y: document.height * 0.5 },
      { x: document.width * 0.6, y: document.height * 0.45 },
    ],
    size: Math.max(24, document.width / 40),
    opacity: 0.85,
    roughness: 0.25,
    biomeColor: RASTER_SCENE_COLORS.water,
  };
}

/**
 * Estrategias que mide el runner.
 *
 * Canvas 2D expone las tres del plan. WebGL2 declara su estrategia real de
 * replay; el motor decide si `region-snapshot` se degrada a rectángulo sucio.
 */
export function undoStrategiesToMeasure(
  engine: RasterEngineKind,
): readonly RasterUndoStrategy[] {
  return engine === 'canvas2d' ? RASTER_UNDO_STRATEGIES : ['dirty-replay'];
}

/** Estrategia efectiva que debe pedirse al motor. */
export function effectiveUndoStrategy(
  engine: RasterEngineKind,
  strategy: RasterUndoStrategy,
): RasterUndoStrategy {
  if (engine === 'canvas2d') {
    return strategy;
  }

  return 'dirty-replay';
}

/** Cálculo puro de la memoria declarada por una pasada. */
export interface BenchmarkMemoryEstimate {
  readonly heapDeltaBytes: number | null;
  readonly exportBufferBytes: number;
  readonly incrementalBytes: number;
  readonly peakBytes: number;
}

/** Estima memoria incremental y pico con el buffer de exportación reservado. */
export function estimateBenchmarkMemory(input: {
  readonly engine: RasterEngineMemory;
  readonly heapBefore: number | null;
  readonly heapAfter: number | null;
  readonly documentWidth: number;
  readonly documentHeight: number;
}): BenchmarkMemoryEstimate {
  const heapDeltaBytes =
    input.heapBefore === null || input.heapAfter === null
      ? null
      : Math.max(0, input.heapAfter - input.heapBefore);
  const incrementalBytes = input.engine.totalBytes + (heapDeltaBytes ?? 0);
  const exportBufferBytes =
    Math.max(0, input.documentWidth) * Math.max(0, input.documentHeight) * 4;

  return {
    heapDeltaBytes,
    exportBufferBytes,
    incrementalBytes,
    peakBytes:
      Math.max(input.engine.peakBytes, incrementalBytes) + exportBufferBytes,
  };
}
