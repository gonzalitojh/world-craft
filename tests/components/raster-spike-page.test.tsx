import axe from 'axe-core';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type {
  RasterAvailability,
  RasterBrushPreview,
  RasterDocument,
  RasterEngine,
  RasterEngineKind,
  RasterExportScale,
  RasterOperation,
  RasterPngExport,
  RasterSvgExport,
} from '@/renderer/raster-spike/contracts';
import {
  buildBenchmarkReport,
  frameStats,
  type BenchmarkPanPass,
  type BenchmarkPass,
} from '@/renderer/raster-spike/benchmark';
import type { BenchmarkRunArtifact } from '@/renderer/raster-spike/benchmark-runner';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  RasterSpikePage,
  type RasterSpikePageProps,
} from '@/renderer/pages/raster-spike-page';
import type { RasterSpikeRuntime } from '@/renderer/raster-spike/use-raster-spike';

const AVAILABLE: RasterAvailability = {
  status: 'available',
  renderer: 'Test GPU',
  reason: null,
};
const UNSUPPORTED: RasterAvailability = {
  status: 'unsupported',
  renderer: null,
  reason: 'webgl2-unavailable',
};

function frameIntervals(frameMs: number, count = 20): readonly number[] {
  return Array.from({ length: count }, () => frameMs);
}

function panPass(
  intervals: readonly number[] = frameIntervals(16),
): BenchmarkPanPass {
  return {
    ...frameStats(intervals),
    longTasks: 0,
    warmupMs: 40,
  };
}

function reportPass(overrides: Partial<BenchmarkPass> = {}): BenchmarkPass {
  return {
    engine: 'canvas2d',
    width: 2_048,
    height: 1_152,
    renderer: 'Test GPU',
    loads: [
      { strokes: 1_000, value: 100 },
      { strokes: 2_000, value: 180 },
      { strokes: 5_000, value: 900 },
      { strokes: 10_000, value: 1_800 },
    ],
    json: [
      { strokes: 1_000, value: 200_000 },
      { strokes: 2_000, value: 400_000 },
      { strokes: 5_000, value: 900_000 },
      { strokes: 10_000, value: 2_000_000 },
    ],
    previewCpuMs: [1, 2],
    previewFrameMs: [16, 16.2],
    commitCpuMs: [5, 6, 7],
    commitFrameMs: [16, 16.2, 16.4],
    panFrameIntervalsMs: [16, 16, 16, 16],
    longTaskDurationsMs: [],
    pan: panPass(),
    undoMs: {
      'layer-replay': [6],
      'dirty-replay': [2],
      'region-snapshot': [1],
    },
    redoMs: [1],
    pngMs: { '1x': 500, '2x': 1_500, '4x': 6_000 },
    svg: { bytes: 512_000, ms: 20 },
    memory: { incrementalBytes: 100_000_000, peakBytes: 300_000_000 },
    ...overrides,
  };
}

function artifact(
  kind: RasterEngineKind = 'canvas2d',
  report: ReturnType<typeof buildBenchmarkReport> = buildBenchmarkReport([
    reportPass(),
  ]),
  renderer = 'Test GPU',
): BenchmarkRunArtifact {
  return {
    report,
    passes: [reportPass()],
    exports: [],
    passMemory: [],
    environment: {
      engine: kind,
      width: 2_048,
      height: 1_152,
      renderer,
      availability: AVAILABLE,
      viewport: { width: 960, height: 540 },
      heapAvailable: false,
    },
  };
}

class FakeEngine implements RasterEngine {
  readonly kind: RasterEngineKind = 'canvas2d';
  loaded: RasterDocument | null = null;
  disposed = false;
  readonly commits: RasterOperation[] = [];
  readonly previews: RasterBrushPreview[] = [];

  constructor(private readonly available: RasterAvailability = AVAILABLE) {}

  availability(): RasterAvailability {
    return this.available;
  }

  load(document: RasterDocument): void {
    this.loaded = document;
  }

  preview(brush: RasterBrushPreview): void {
    this.previews.push(brush);
  }

  commit(operation: RasterOperation): void {
    this.commits.push(operation);
  }

  undo(): boolean {
    return true;
  }

  redo(): boolean {
    return true;
  }

  compose(): void {}

  async exportPng(scale: RasterExportScale): Promise<RasterPngExport> {
    return {
      ok: true,
      bytes: new Uint8Array([1, 2, 3]),
      mime: 'image/png',
      width: 10,
      height: 10,
      scale,
    };
  }

  async exportSvg(): Promise<RasterSvgExport> {
    return { ok: true, svg: '<svg/>', bytes: 6 };
  }

  timings() {
    return {
      loadMs: 10,
      previewMs: [],
      commitMs: [],
      undoMs: [],
      redoMs: [],
      exportPngMs: [],
      exportSvgMs: [],
      undoStrategy: 'dirty-replay' as const,
    };
  }

  memory() {
    return {
      layerBytes: 1,
      atlasBytes: 1,
      historyBytes: 0,
      totalBytes: 2,
      peakBytes: 2,
    };
  }

  dispose(): void {
    this.disposed = true;
  }
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });

  return { promise, resolve };
}

function runtime(
  overrides: Partial<RasterSpikeRuntime> = {},
): Partial<RasterSpikeRuntime> {
  return {
    probeWebgl2: () => AVAILABLE,
    createEngine: () => new FakeEngine(),
    runBenchmark: async () => artifact(),
    ...overrides,
  };
}

function renderPage(props: RasterSpikePageProps = {}) {
  return render(
    <I18nProvider locale="es">
      <RasterSpikePage {...props} />
    </I18nProvider>,
  );
}

describe('RasterSpikePage', () => {
  it('muestra banner, controles, lienzo vacío y métricas pendientes', async () => {
    renderPage({ runtime: runtime() });

    expect(screen.getByTestId('raster-spike')).toBeInTheDocument();
    expect(screen.getByTestId('raster-spike')).not.toHaveAttribute('aria-busy');
    expect(screen.getByText(messages.rasterSpike.banner.text)).toBeVisible();
    expect(
      screen.getByRole('heading', {
        level: 3,
        name: messages.rasterSpike.canvas.emptyTitle,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('columnheader', {
        name: messages.rasterSpike.metrics.columns.value,
      }),
    ).toBeVisible();
    expect(
      screen.getByText(messages.rasterSpike.controls.tools.hint),
    ).toBeVisible();
    expect(screen.getByTestId('raster-spike-verdict')).toHaveTextContent(
      messages.rasterSpike.metrics.verdict.pending,
    );
    expect(screen.getByTestId('raster-spike-metric-load')).toHaveAttribute(
      'data-status',
      'pending',
    );
    expect(
      screen.getByRole('button', { name: messages.rasterSpike.controls.run }),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);
  });

  it('carga un dataset y lista sus anotaciones', async () => {
    const user = userEvent.setup();
    renderPage({ runtime: runtime() });

    await user.click(screen.getByTestId('raster-spike-dataset-1000'));

    await waitFor(() => {
      expect(screen.getAllByTestId('raster-spike-annotation').length).toBe(30);
    });
    expect(screen.getByText('30 etiquetas')).toBeVisible();
    expect(screen.getByTestId('raster-spike-canvas')).toHaveAttribute(
      'data-labels',
      '30',
    );

    const first = screen.getAllByTestId('raster-spike-annotation')[0];
    const second = screen.getAllByTestId('raster-spike-annotation')[1];

    expect(first).toHaveAttribute('data-selected', 'false');
    expect(first).not.toHaveAttribute('aria-current');
    await user.click(first);
    expect(first).toHaveAttribute('data-selected', 'true');
    expect(first).toHaveAttribute('aria-current', 'true');
    expect(second).not.toHaveAttribute('aria-current');
  });

  it('deshabilita WebGL2 si la sonda no lo encuentra', () => {
    renderPage({
      runtime: runtime({ probeWebgl2: () => UNSUPPORTED }),
    });

    const select = screen
      .getByTestId('raster-spike-engine')
      .querySelector('select');

    expect(select).not.toBeNull();
    expect(
      within(select as HTMLElement).getByRole('option', {
        name: new RegExp(messages.rasterSpike.controls.engine.unavailable, 'u'),
      }),
    ).toBeDisabled();
    expect(
      screen.getByText(messages.rasterSpike.controls.engine.hint),
    ).toBeVisible();
  });

  it('bloquea PNG 4x a 4096 con el motivo visible', async () => {
    const user = userEvent.setup();
    renderPage({ runtime: runtime() });

    await user.selectOptions(
      screen
        .getByTestId('raster-spike-resolution')
        .querySelector('select') as HTMLSelectElement,
      '4096',
    );

    expect(screen.getByTestId('raster-spike-export-png-4x')).toBeDisabled();
    expect(screen.getByText(messages.rasterSpike.export.blocked)).toBeVisible();
  });

  it('muestra running, anuncia la pasada y devuelve el foco al terminar', async () => {
    const user = userEvent.setup();
    const pending = deferred<BenchmarkRunArtifact>();
    const runBenchmark = vi.fn(
      async (options: {
        readonly onPass: (event: {
          readonly pass: number;
          readonly total: number;
          readonly phase:
            | 'starting'
            | 'loading'
            | 'interacting'
            | 'panning'
            | 'undo'
            | 'exporting'
            | 'done';
        }) => void;
      }) => {
        options.onPass({ pass: 1, total: 3, phase: 'starting' });
        return pending.promise;
      },
    );

    renderPage({
      runtime: runtime({
        runBenchmark: runBenchmark as RasterSpikeRuntime['runBenchmark'],
      }),
    });

    await user.click(screen.getByTestId('raster-spike-run'));

    await waitFor(() => {
      expect(screen.getByTestId('raster-spike-stop')).toHaveFocus();
    });
    expect(screen.getByTestId('raster-spike')).toHaveAttribute(
      'data-benchmark',
      'running',
    );
    const live = screen.getByTestId('raster-spike-live');

    expect(live.closest('[aria-busy]')).toBeNull();
    expect(live).not.toHaveAttribute('aria-busy');
    expect(live).toHaveTextContent('Pasada 1 de 3');
    expect(document.querySelector('.wc-raster-spike__metrics')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    const measure = screen.getByRole('group', {
      name: messages.rasterSpike.measure.label,
    });

    expect(measure).toHaveTextContent('Pasada 1 de 3');
    expect(
      within(measure).getByRole('button', {
        name: messages.rasterSpike.controls.stop,
      }),
    ).toBeVisible();
    expect(live).toHaveTextContent(
      messages.rasterSpike.live.pass(
        '1',
        '3',
        messages.rasterSpike.controls.engine.canvas2d,
        messages.rasterSpike.controls.resolution.r2048,
      ),
    );

    pending.resolve(artifact());

    await waitFor(() => {
      expect(screen.getByTestId('raster-spike-verdict')).toHaveTextContent(
        messages.rasterSpike.metrics.verdict.go,
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('raster-spike-run')).toHaveFocus();
    });
    expect(screen.getByTestId('raster-spike')).toHaveAttribute(
      'data-verdict',
      'go',
    );
    expect(screen.getByTestId('raster-spike-metric-load')).toHaveAttribute(
      'data-status',
      'pass',
    );
    expect(screen.getByTestId('raster-spike-verdict')).toHaveTextContent(
      messages.rasterSpike.metrics.verdict.reason.go,
    );
    expect(
      document.querySelector('.wc-raster-spike__metrics'),
    ).not.toHaveAttribute('aria-busy');
    expect(screen.getByTestId('raster-spike-report').textContent).toContain(
      '"verdict": "go"',
    );
  });

  it('detiene el benchmark y vuelve a habilitar Ejecutar', async () => {
    const user = userEvent.setup();
    const pending = deferred<BenchmarkRunArtifact>();
    const runBenchmark = vi.fn(async () => pending.promise);

    renderPage({
      runtime: runtime({
        runBenchmark:
          runBenchmark as unknown as RasterSpikeRuntime['runBenchmark'],
      }),
    });

    await user.click(screen.getByTestId('raster-spike-run'));
    await user.click(screen.getByTestId('raster-spike-stop'));

    expect(screen.getByTestId('raster-spike-run')).toBeVisible();
    expect(screen.getByTestId('raster-spike')).toHaveAttribute(
      'data-benchmark',
      'idle',
    );
    expect(
      screen.getByText(messages.rasterSpike.states.cancelled),
    ).toBeVisible();
  });

  it('exporta PNG desde el motor en memoria y anuncia el tamaño', async () => {
    const user = userEvent.setup();
    renderPage({ runtime: runtime() });

    await user.click(screen.getByTestId('raster-spike-export-png-1x'));

    await waitFor(() => {
      expect(screen.getByTestId('raster-spike')).toHaveAttribute(
        'data-export',
        'done',
      );
    });
    const status = screen.getByTestId('raster-spike-export-status');

    expect(status).toHaveTextContent(messages.rasterSpike.export.png1x);
    expect(status).toHaveTextContent(/3\s*B/u);
  });

  it('muestra el frame y la CPU de preview y commit', async () => {
    const user = userEvent.setup();
    renderPage({ runtime: runtime() });

    await user.click(screen.getByTestId('raster-spike-run'));

    await waitFor(() => {
      expect(screen.getByTestId('raster-spike-report').textContent).toContain(
        '"verdict": "go"',
      );
    });

    const preview = screen.getByTestId('raster-spike-metric-preview');
    const commit = screen.getByTestId('raster-spike-metric-commit');

    expect(preview).toHaveAttribute('data-status', 'pass');
    expect(preview).toHaveTextContent(
      messages.rasterSpike.metrics.rows.preview,
    );
    expect(preview).toHaveTextContent(messages.rasterSpike.metrics.cpu);
    expect(commit).toHaveTextContent(messages.rasterSpike.metrics.rows.commit);
  });

  it('anuncia el tamaño intentado cuando el SVG no cabe en el presupuesto', async () => {
    const user = userEvent.setup();
    const attemptedBytes = 17 * 1024 * 1024;
    const engine = new FakeEngine();

    engine.exportSvg = async () => ({
      ok: false,
      reason: 'byte-budget',
      attemptedBytes,
    });

    renderPage({
      runtime: runtime({ createEngine: () => engine }),
    });

    await user.click(screen.getByTestId('raster-spike-export-svg'));

    await waitFor(() => {
      expect(screen.getByTestId('raster-spike')).toHaveAttribute(
        'data-export',
        'error',
      );
    });

    const alert = screen.getByRole('alert');

    expect(alert).toHaveTextContent(
      messages.rasterSpike.export.reasons['byte-budget'],
    );
    expect(alert).toHaveTextContent(/17/u);
    expect(alert).toHaveTextContent(/MB/u);
  });

  it('presenta la memoria del motor con pico, incremental y nota de proceso', async () => {
    const user = userEvent.setup();
    renderPage({ runtime: runtime() });

    await user.click(screen.getByTestId('raster-spike-run'));

    await waitFor(() => {
      expect(screen.getByTestId('raster-spike-report').textContent).toContain(
        '"verdict": "go"',
      );
    });

    const memory = screen.getByTestId('raster-spike-metric-memory');

    expect(memory).toHaveTextContent(messages.rasterSpike.metrics.rows.memory);
    expect(memory).toHaveTextContent(messages.rasterSpike.metrics.labels.peak);
    expect(memory).toHaveTextContent(
      messages.rasterSpike.metrics.labels.incremental,
    );
    expect(memory).toHaveTextContent(
      messages.rasterSpike.metrics.thresholds.memory,
    );
    expect(
      screen.getByText(messages.rasterSpike.metrics.memoryNote),
    ).toBeVisible();
  });

  it('muestra el motivo y las filas en fail del GO condicional', async () => {
    const user = userEvent.setup();
    const slowReport = buildBenchmarkReport([
      reportPass({
        previewFrameMs: frameIntervals(20),
        commitFrameMs: frameIntervals(20),
        panFrameIntervalsMs: frameIntervals(20),
        pan: panPass(frameIntervals(20)),
      }),
    ]);

    expect(slowReport.verdict).toBe('conditional-go');

    renderPage({
      runtime: runtime({
        runBenchmark: async () => artifact('canvas2d', slowReport),
      }),
    });

    await user.click(screen.getByTestId('raster-spike-run'));

    await waitFor(() => {
      expect(screen.getByTestId('raster-spike')).toHaveAttribute(
        'data-verdict',
        'conditional-go',
      );
    });

    const band = screen.getByTestId('raster-spike-verdict');

    expect(band).toHaveTextContent(
      messages.rasterSpike.metrics.verdict.conditional,
    );
    expect(band).toHaveTextContent('Fallan umbrales blandos de latencia');
    expect(band).toHaveTextContent(messages.rasterSpike.metrics.rows.preview);
    expect(band).toHaveTextContent(messages.rasterSpike.metrics.rows.commit);
    expect(band).toHaveTextContent(messages.rasterSpike.metrics.rows.pan);
  });

  it('resume el renderer de ANGLE en la referencia', async () => {
    const user = userEvent.setup();
    const renderer =
      'ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) X2-45 GPU (0x35464630) Direct3D11 vs_5_0 ps_5_0, D3D11)';

    renderPage({
      runtime: runtime({
        runBenchmark: async () => artifact('webgl2', undefined, renderer),
      }),
    });

    const select = screen
      .getByTestId('raster-spike-engine')
      .querySelector('select') as HTMLSelectElement;

    await user.selectOptions(select, 'webgl2');
    await user.click(screen.getByTestId('raster-spike-run'));

    await waitFor(() => {
      expect(screen.getByTestId('raster-spike-report').textContent).toContain(
        '"verdict": "go"',
      );
    });

    const reference = screen.getByTestId('raster-spike-metric-reference');

    expect(reference).toHaveTextContent(
      'WebGL2 · ANGLE · Adreno X2-45 · 2.048 × 1.152',
    );
    expect(reference).not.toHaveTextContent('Qualcomm');
  });

  it('muestra el estado de error si el benchmark falla', async () => {
    const user = userEvent.setup();

    renderPage({
      runtime: runtime({
        runBenchmark: async () => {
          throw new Error('boom');
        },
      }),
    });

    await user.click(screen.getByTestId('raster-spike-run'));

    await waitFor(() => {
      expect(screen.getByTestId('raster-spike')).toHaveAttribute(
        'data-benchmark',
        'error',
      );
    });

    const alert = screen.getByRole('alert');

    expect(alert).toHaveTextContent(messages.rasterSpike.states.errorTitle);
    expect(alert).toHaveTextContent(
      messages.rasterSpike.states.errorDescription,
    );
  });

  it('no tiene violaciones críticas de axe con el laboratorio vacío', async () => {
    const { container } = renderPage({ runtime: runtime() });

    const results = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });

    expect(
      results.violations.filter((violation) => violation.impact === 'critical'),
    ).toEqual([]);
  });
});
