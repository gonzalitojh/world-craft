import { describe, expect, it } from 'vitest';

import {
  BENCHMARK_INTERACTION_SAMPLES,
  BENCHMARK_SCENES,
  BENCHMARK_VIEWPORT,
  createBenchmarkBrush,
  createBenchmarkDocuments,
  createBenchmarkOperations,
  createBenchmarkPoints,
  createUndoTestOperation,
  effectiveUndoStrategy,
  estimateBenchmarkMemory,
  undoStrategiesToMeasure,
} from '@/renderer/raster-spike/benchmark-plan';
import { RASTER_SCENE_COLORS } from '@/renderer/raster-spike/paint';

describe('plan del benchmark', () => {
  const documents = createBenchmarkDocuments(2_048, 1_152);

  it('genera las cuatro escenas con sus recuentos', () => {
    expect(Object.keys(documents)).toEqual([
      'strokes-1k',
      'strokes-2k',
      'strokes-5k',
      'stamps-10k',
    ]);
    expect(documents['strokes-1k'].operations).toHaveLength(1_000);
    expect(documents['strokes-2k'].operations).toHaveLength(2_000);
    expect(documents['strokes-5k'].operations).toHaveLength(5_000);
    expect(documents['stamps-10k'].operations).toHaveLength(10_080);
    expect(BENCHMARK_SCENES['stamps-10k'].strokes).toBe(10_000);
    expect(BENCHMARK_VIEWPORT).toEqual({ width: 960, height: 540 });
  });

  it('genera puntos y operaciones deterministas dentro del lienzo', () => {
    const document = documents['strokes-2k'];
    const points = createBenchmarkPoints(document);
    const operations = createBenchmarkOperations(document);
    const brush = createBenchmarkBrush(document);
    const undoOperation = createUndoTestOperation(document);

    expect(points).toHaveLength(BENCHMARK_INTERACTION_SAMPLES);
    expect(operations).toHaveLength(BENCHMARK_INTERACTION_SAMPLES);
    expect(new Set(operations.map((operation) => operation.id)).size).toBe(
      operations.length,
    );
    expect(operations).toEqual(createBenchmarkOperations(document));
    expect(points).toEqual(createBenchmarkPoints(document));
    expect(brush.layerId).toBe('terrain');
    expect(brush.biomeColor).toBe(RASTER_SCENE_COLORS.terrain);
    expect(undoOperation.id).toBe('bench-undo');

    for (const point of [
      ...points,
      ...operations.flatMap((operation) => operation.points),
      ...undoOperation.points,
    ]) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(document.width);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(document.height);
    }
  });

  it('selecciona las estrategias de deshacer de cada motor', () => {
    expect(undoStrategiesToMeasure('canvas2d')).toEqual([
      'layer-replay',
      'dirty-replay',
      'region-snapshot',
    ]);
    expect(undoStrategiesToMeasure('webgl2')).toEqual(['dirty-replay']);
    expect(effectiveUndoStrategy('webgl2', 'region-snapshot')).toBe(
      'dirty-replay',
    );
    expect(effectiveUndoStrategy('canvas2d', 'layer-replay')).toBe(
      'layer-replay',
    );
  });

  it('estima memoria incremental y pico con el buffer de exportación', () => {
    const estimate = estimateBenchmarkMemory({
      engine: {
        layerBytes: 1_000,
        atlasBytes: 200,
        historyBytes: 300,
        totalBytes: 1_500,
        peakBytes: 1_800,
      },
      heapBefore: 10_000,
      heapAfter: 12_500,
      documentWidth: 2_048,
      documentHeight: 1_152,
    });

    expect(estimate.heapDeltaBytes).toBe(2_500);
    expect(estimate.exportBufferBytes).toBe(2_048 * 1_152 * 4);
    expect(estimate.incrementalBytes).toBe(4_000);
    expect(estimate.peakBytes).toBe(4_000 + 2_048 * 1_152 * 4);
  });

  it('trata un heap negativo como cero y sin medición como null', () => {
    const base = {
      layerBytes: 0,
      atlasBytes: 0,
      historyBytes: 0,
      totalBytes: 0,
      peakBytes: 0,
    };

    expect(
      estimateBenchmarkMemory({
        engine: base,
        heapBefore: 20,
        heapAfter: 10,
        documentWidth: 10,
        documentHeight: 10,
      }).incrementalBytes,
    ).toBe(0);

    expect(
      estimateBenchmarkMemory({
        engine: base,
        heapBefore: null,
        heapAfter: 10,
        documentWidth: 10,
        documentHeight: 10,
      }).heapDeltaBytes,
    ).toBeNull();
  });
});
