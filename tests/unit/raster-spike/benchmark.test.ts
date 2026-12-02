import { describe, expect, it } from 'vitest';

import {
  FrameProbe,
  buildBenchmarkAggregates,
  buildBenchmarkReport,
  countLongTasks,
  fpsFromFrameIntervals,
  frameStats,
  median,
  percentile,
  summarizePassSeries,
  type BenchmarkPanPass,
  type BenchmarkPass,
} from '@/renderer/raster-spike/benchmark';

const MIB = 1_024 * 1_024;

function frameIntervals(frameMs: number, count = 60): readonly number[] {
  return Array.from({ length: count }, () => frameMs);
}

function panPass(
  intervals: readonly number[] = frameIntervals(16.6),
  longTasks = 0,
  warmupMs = 35,
): BenchmarkPanPass {
  return { ...frameStats(intervals), longTasks, warmupMs };
}

function standardPass(overrides: Partial<BenchmarkPass> = {}): BenchmarkPass {
  return {
    engine: 'canvas2d',
    width: 2_048,
    height: 1_152,
    renderer: 'Test GPU',
    loads: [
      { strokes: 1_000, value: 500 },
      { strokes: 2_000, value: 900 },
      { strokes: 5_000, value: 1_800 },
    ],
    json: [
      { strokes: 1_000, value: 400_000 },
      { strokes: 2_000, value: 800_000 },
    ],
    previewCpuMs: [1, 2, 3],
    previewFrameMs: [16, 16.2, 16.4],
    commitCpuMs: [8, 9, 10],
    commitFrameMs: [16, 16.2, 16.4],
    panFrameIntervalsMs: frameIntervals(16.6),
    longTaskDurationsMs: [],
    pan: panPass(),
    undoMs: {
      'layer-replay': [8],
      'dirty-replay': [2],
      'region-snapshot': [1],
    },
    redoMs: [3],
    pngMs: { '1x': 900, '2x': 2_500, '4x': 8_000 },
    svg: { bytes: 1 * MIB, ms: 120 },
    memory: { incrementalBytes: 120 * MIB, peakBytes: 400 * MIB },
    ...overrides,
  };
}

describe('métricas del benchmark', () => {
  it('calcula mediana y percentiles con interpolación', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(percentile([1, 2, 3, 4], 95)).toBeCloseTo(3.85, 10);
    expect(percentile([], 95)).toBeNaN();
  });

  it('calcula fps y long tasks', () => {
    expect(fpsFromFrameIntervals([16, 16, 16])).toBe(62.5);
    expect(fpsFromFrameIntervals([])).toBe(0);
    expect(countLongTasks([10, 49, 50, 120])).toBe(2);

    const stats = frameStats([10, 20, 60, 80]);
    expect(stats.frames).toBe(4);
    expect(stats.durationMs).toBe(170);
    expect(stats.medianFrameMs).toBe(40);
    expect(stats.maxFrameMs).toBe(80);
    expect(stats.longFrames).toBe(2);
  });

  it('resume pasadas con mediana de medianas y p95 agrupado', () => {
    const summary = summarizePassSeries([
      [1, 2, 3],
      [10, 20, 30],
      [100, 200, 300],
    ]);

    expect(summary).toMatchObject({
      median: 20,
      samples: 9,
      passes: 3,
      min: 1,
      max: 300,
    });
    expect(summary?.p95).toBeGreaterThan(200);
    expect(summarizePassSeries([[], []])).toBeNull();
  });
});

describe('sonda de frames', () => {
  it('mide intervalos con un planificador inyectado', () => {
    const queue: Array<(time: number) => void> = [];
    const scheduler = {
      requestFrame: (callback: (time: number) => void) => {
        queue.push(callback);
        return queue.length;
      },
      cancelFrame: () => undefined,
    };
    const probe = new FrameProbe(scheduler, { maxFrames: 4 });

    probe.start();

    for (const time of [0, 16, 32, 48, 64]) {
      const callback = queue.shift();

      if (callback !== undefined) {
        callback(time);
      }
    }

    expect(probe.active).toBe(false);
    expect(probe.samples).toEqual([16, 16, 16, 16]);
    expect(probe.stats().fps).toBe(62.5);
    expect(probe.stats().longFrames).toBe(0);
  });
});

describe('informe del benchmark', () => {
  it('agrega tres pasadas y da GO cuando todo cumple', () => {
    const passes = [standardPass(), standardPass(), standardPass()];
    const report = buildBenchmarkReport(passes);
    const aggregates = buildBenchmarkAggregates(passes);

    expect(report.schema).toBe('world-craft/raster-spike-benchmark');
    expect(report.passCount).toBe(3);
    expect(report.engine).toBe('canvas2d');
    expect(report.renderer).toBe('Test GPU');
    expect(report.verdict).toBe('go');
    expect(
      aggregates.loads.find((entry) => entry.strokes === 5_000)?.summary,
    ).toMatchObject({ median: 1_800, passes: 3 });
    expect(report.checks.every((check) => check.status !== 'fail')).toBe(true);
  });

  it('da GO condicional si falla solo un umbral blando', () => {
    const report = buildBenchmarkReport([
      standardPass({
        panFrameIntervalsMs: frameIntervals(20),
        pan: panPass(frameIntervals(20)),
      }),
    ]);

    expect(
      report.checks.find((check) => check.id === 'fps-target'),
    ).toMatchObject({ status: 'fail', severity: 'soft' });
    expect(
      report.checks.find((check) => check.id === 'fps-floor'),
    ).toMatchObject({ status: 'pass', severity: 'hard' });
    expect(report.verdict).toBe('conditional-go');
  });

  it('da NO-GO si se incumple un umbral duro', () => {
    const slow = buildBenchmarkReport([
      standardPass({
        panFrameIntervalsMs: frameIntervals(40),
        pan: panPass(frameIntervals(40)),
      }),
    ]);
    expect(slow.verdict).toBe('no-go');

    const hugeJson = buildBenchmarkReport([
      standardPass({
        json: [{ strokes: 2_000, value: 20 * MIB }],
      }),
    ]);
    expect(hugeJson.verdict).toBe('no-go');
  });

  it('da NO-GO a 4096 cuando el paneo baja del suelo de 30 fps', () => {
    const report = buildBenchmarkReport([
      standardPass({
        width: 4_096,
        height: 2_304,
        panFrameIntervalsMs: frameIntervals(60),
        pan: panPass(frameIntervals(60)),
      }),
    ]);

    expect(
      report.checks.find((check) => check.id === 'fps-floor'),
    ).toMatchObject({ status: 'fail', severity: 'hard' });
    expect(report.verdict).toBe('no-go');
  });

  it('marca incompleto si falta una medida obligatoria', () => {
    const report = buildBenchmarkReport([
      standardPass({ pngMs: { '1x': null, '2x': 2_500, '4x': 8_000 } }),
    ]);

    expect(report.checks.find((check) => check.id === 'png-1x')?.status).toBe(
      'missing',
    );
    expect(report.verdict).toBe('incomplete');
  });

  it('aplica paneo, fps, long tasks y PNG 1x/2x también a 4096', () => {
    const report = buildBenchmarkReport([
      standardPass({
        width: 4_096,
        height: 2_304,
        loads: [
          { strokes: 1_000, value: 1_500 },
          { strokes: 2_000, value: 2_500 },
          { strokes: 5_000, value: 4_500 },
        ],
        commitFrameMs: [20, 22, 24],
        pngMs: { '1x': 900, '2x': 4_500, '4x': null },
        memory: { incrementalBytes: 500 * MIB, peakBytes: 1_200 * MIB },
      }),
    ]);

    for (const id of [
      'pan-p95',
      'fps-target',
      'fps-floor',
      'long-tasks',
      'png-1x',
      'png-2x',
    ] as const) {
      expect(
        report.checks.find((check) => check.id === id)?.status,
        id,
      ).not.toBe('not-applicable');
    }

    expect(report.checks.find((check) => check.id === 'png-1x')).toMatchObject({
      limit: 2_000,
    });
    expect(report.checks.find((check) => check.id === 'png-2x')).toMatchObject({
      status: 'pass',
      limit: 5_000,
    });
    expect(report.checks.find((check) => check.id === 'png-4x')).toMatchObject({
      status: 'not-applicable',
    });
    expect(report.verdict).toBe('go');
  });

  it('agrega el paneo por pasada con mediana, no con flatten', () => {
    const first = standardPass({
      panFrameIntervalsMs: frameIntervals(16),
      pan: panPass(frameIntervals(16)),
    });
    const second = standardPass({
      panFrameIntervalsMs: [16, 100],
      pan: panPass([16, 100]),
    });
    const third = standardPass({
      panFrameIntervalsMs: frameIntervals(16),
      pan: panPass(frameIntervals(16)),
    });
    const aggregates = buildBenchmarkAggregates([first, second, third]);

    expect(aggregates.pan?.p95Ms).toBeCloseTo(16, 6);
    expect(aggregates.pan?.passes).toHaveLength(3);
    expect(aggregates.pan?.passes[1]?.p95FrameMs).toBeCloseTo(95.8, 6);
  });

  it('registra el tamaño intentado del SVG y lo evalúa como fail', () => {
    const report = buildBenchmarkReport([
      standardPass({
        svg: { bytes: 17 * MIB, ms: 120 },
      }),
    ]);

    expect(
      report.checks.find((check) => check.id === 'svg-budget'),
    ).toMatchObject({ status: 'fail', actual: 17 * MIB });
    expect(report.checks.filter((check) => check.status === 'missing')).toEqual(
      [],
    );
    expect(report.verdict).toBe('conditional-go');
  });

  it('evalúa el frame de preview con el umbral de 16,7 ms', () => {
    const report = buildBenchmarkReport([
      standardPass({ previewFrameMs: [20, 21, 22] }),
    ]);

    expect(
      report.checks.find((check) => check.id === 'preview-p95'),
    ).toMatchObject({ status: 'fail', actual: 21.9 });
    expect(report.verdict).toBe('conditional-go');
  });

  it('no aplica las estrategias de deshacer que un motor no mide', () => {
    const report = buildBenchmarkReport([
      standardPass({
        engine: 'webgl2',
        undoMs: {
          'layer-replay': [8],
          'dirty-replay': [2],
        },
      }),
    ]);

    const region = report.checks.find(
      (check) =>
        check.id === 'undo-strategy' && check.strategy === 'region-snapshot',
    );

    expect(region?.status).toBe('not-applicable');
    expect(report.verdict).toBe('go');
  });

  it('elige la mejor estrategia de deshacer y deja las demás como evidencia', () => {
    const report = buildBenchmarkReport([
      standardPass({
        undoMs: {
          'layer-replay': [200],
          'dirty-replay': [2],
          'region-snapshot': [1],
        },
      }),
    ]);

    const slow = report.checks.find(
      (check) =>
        check.id === 'undo-strategy' && check.strategy === 'layer-replay',
    );
    const best = report.checks.find(
      (check) => check.id === 'undo-p95' && check.decisive,
    );

    expect(slow).toMatchObject({ status: 'fail', decisive: false });
    expect(best).toMatchObject({ status: 'pass', actual: 1 });
    expect(report.verdict).toBe('go');
  });

  it('da NO-GO si ninguna estrategia de deshacer baja de 100 ms', () => {
    const report = buildBenchmarkReport([
      standardPass({
        undoMs: {
          'layer-replay': [150],
          'dirty-replay': [140],
          'region-snapshot': [130],
        },
      }),
    ]);

    expect(
      report.checks.find((check) => check.id === 'undo-floor'),
    ).toMatchObject({ status: 'fail', severity: 'hard', actual: 130 });
    expect(report.verdict).toBe('no-go');
  });

  it('rechaza mezclar motores o tamaños', () => {
    expect(() =>
      buildBenchmarkReport([
        standardPass(),
        standardPass({ engine: 'webgl2' }),
      ]),
    ).toThrow();
    expect(() =>
      buildBenchmarkReport([standardPass(), standardPass({ width: 4_096 })]),
    ).toThrow();
  });
});
