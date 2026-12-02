import { describe, expect, it } from 'vitest';

import {
  buildBenchmarkReport,
  frameStats,
  type BenchmarkPass,
} from '@/renderer/raster-spike/benchmark';
import {
  buildRasterMetricRows,
  failedMetricRows,
  isLatencyRow,
  referenceLabel,
  shortRenderer,
} from '@/renderer/raster-spike/metrics';

function pass(overrides: Partial<BenchmarkPass> = {}): BenchmarkPass {
  return {
    engine: 'canvas2d',
    width: 2_048,
    height: 1_152,
    renderer: 'Test GPU',
    loads: [{ strokes: 5_000, value: 900 }],
    json: [{ strokes: 2_000, value: 400_000 }],
    previewCpuMs: [1],
    previewFrameMs: [16],
    commitCpuMs: [5],
    commitFrameMs: [16],
    panFrameIntervalsMs: [16],
    longTaskDurationsMs: [],
    pan: { ...frameStats([16]), longTasks: 0, warmupMs: 40 },
    undoMs: { 'dirty-replay': [2] },
    redoMs: [1],
    pngMs: { '1x': 500, '2x': 1_500, '4x': 6_000 },
    svg: { bytes: 512_000, ms: 20 },
    memory: { incrementalBytes: 100_000_000, peakBytes: 300_000_000 },
    ...overrides,
  };
}

describe('referencia corta del renderer', () => {
  const renderer =
    'ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) X2-45 GPU (0x35464630) Direct3D11 vs_5_0 ps_5_0, D3D11)';

  it('extrae el modelo de Adreno y conserva solo el nombre corto', () => {
    expect(shortRenderer(renderer)).toBe('Adreno X2-45');
    expect(shortRenderer(null)).toBeNull();
    expect(
      shortRenderer('ANGLE (Microsoft, Microsoft Basic Render Driver)'),
    ).toBeNull();
  });

  it('compone la referencia por motor sin volcar el renderer completo', () => {
    expect(
      referenceLabel('canvas2d', 'Canvas 2D', renderer, '2.048 × 1.152'),
    ).toBe('Canvas 2D · 2.048 × 1.152');
    expect(referenceLabel('webgl2', 'WebGL2', renderer, '2.048 × 1.152')).toBe(
      'WebGL2 · ANGLE · Adreno X2-45 · 2.048 × 1.152',
    );
    expect(referenceLabel('webgl2', 'WebGL2', null, '4.096 × 2.304')).toBe(
      'WebGL2 · ANGLE · 4.096 × 2.304',
    );
  });
});

describe('filas fallidas del veredicto', () => {
  it('deriva las filas en fail y distingue las de latencia', () => {
    const report = buildBenchmarkReport([
      pass({
        previewFrameMs: [20, 20, 20],
        commitFrameMs: [20, 20, 20],
        panFrameIntervalsMs: [20, 20, 20],
        pan: { ...frameStats([20, 20, 20]), longTasks: 0, warmupMs: 40 },
      }),
    ]);
    const rows = buildRasterMetricRows(report);

    expect(failedMetricRows(rows)).toEqual(['preview', 'commit', 'pan']);
    expect(isLatencyRow('preview')).toBe(true);
    expect(isLatencyRow('commit')).toBe(true);
    expect(isLatencyRow('pan')).toBe(true);
    expect(isLatencyRow('memory')).toBe(false);
  });

  it('no inventa fallos cuando todo cumple', () => {
    expect(
      failedMetricRows(buildRasterMetricRows(buildBenchmarkReport([pass()]))),
    ).toEqual([]);
  });
});
