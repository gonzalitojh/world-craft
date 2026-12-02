import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ElectronApplication, Page } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';
import { INTERNAL_RASTER_SPIKE_HASH } from '../../src/renderer/shell/internal-views';

import { analyzeWithAxe } from './fixtures/axe';
import { expect, test } from './fixtures/electron-app';
import {
  applyAuditTheme,
  auditFocus,
  auditReducedMotion,
  expectNoOverflow,
  measureView,
  setAuditViewport,
  settle,
} from './fixtures/audit';

/**
 * Evidencia del laboratorio raster del spike #161.
 *
 * Layout y accesibilidad en la matriz 1024/1280/1600 × Claro/Oscuro y, en un
 * test largo aparte, la matriz Canvas 2D/WebGL2 × 2048/4096 con las tres
 * pasadas del runner. La memoria del proceso se mide fuera del renderer con
 * `app.getAppMetrics()` y se guarda en `test-results/qa-161/`.
 */
const QA_DIR = join(process.cwd(), 'test-results', 'qa-161');
const WIDTHS = [1024, 1280, 1600] as const;
const THEMES = [
  { mode: 'light', label: messages.shell.theme.currentLight },
  { mode: 'dark', label: messages.shell.theme.currentDark },
] as const;

const AXE_OPTIONS = {
  runOnly: {
    type: 'tag' as const,
    values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
  },
};

interface AxeSummary {
  readonly critical: number;
  readonly serious: number;
  readonly violations: readonly string[];
}

interface LayoutRow {
  readonly width: number;
  readonly height: number;
  readonly theme: string;
  readonly railCollapsed: boolean;
  readonly overflow: Awaited<ReturnType<typeof measureView>>['overflow'];
  readonly canvas: {
    readonly width: number;
    readonly height: number;
    readonly ratio: number;
  };
  readonly axe: AxeSummary;
  readonly screenshot: string;
  readonly controlOrder?: {
    readonly dom: readonly string[];
    readonly visual: readonly string[];
    readonly rows: number;
  };
}

interface AxeState {
  readonly state: string;
  readonly width: number;
  readonly theme: string;
  readonly axe: AxeSummary;
  readonly screenshot: string;
}

interface MeasureRow {
  readonly width: number;
  readonly theme: string;
  readonly screenshot: string;
  readonly surfaceScreenshot: string;
  readonly focusOnStop: boolean;
  readonly noOverlap: boolean;
  readonly axe?: AxeSummary;
}

const CONTROL_ORDER = [
  'engine',
  'resolution',
  'dataset',
  'export',
  'tools',
  'history',
  'run',
] as const;

interface AppProcessMetric {
  readonly type: string;
  readonly pid: number;
  readonly workingSetSizeKb: number;
  readonly peakWorkingSetSizeKb: number;
}

interface ProcessMemory {
  readonly metrics: readonly AppProcessMetric[];
  readonly rendererWorkingSetSizeKb: number;
  readonly gpuWorkingSetSizeKb: number;
  readonly totalWorkingSetSizeKb: number;
  /** Suma de los picos por proceso que reporta `app.getAppMetrics()`. */
  readonly peakWorkingSetSizeKb: number;
}

interface MemoryRun {
  readonly baseline: ProcessMemory;
  readonly peak: ProcessMemory;
  readonly after: ProcessMemory;
  readonly samples: number;
  readonly deltas: {
    readonly rendererWorkingSetSizeKb: number;
    readonly gpuWorkingSetSizeKb: number;
    readonly totalWorkingSetSizeKb: number;
    readonly peakWorkingSetSizeKb: number;
  };
}

interface MemorySampler {
  stop(): Promise<{ readonly peak: ProcessMemory; readonly samples: number }>;
}

interface BenchmarkArtifact {
  readonly report?: {
    readonly engine?: string;
    readonly width?: number;
    readonly height?: number;
    readonly passCount?: number;
    readonly verdict?: string;
    readonly renderer?: string | null;
    readonly checks?: readonly {
      readonly id: string;
      readonly status: string;
    }[];
    readonly aggregates?: {
      readonly loads?: readonly {
        readonly strokes: number;
        readonly summary: { readonly median: number; readonly p95: number };
      }[];
      readonly previewFrame?: {
        readonly median: number;
        readonly p95: number;
      } | null;
      readonly previewCpu?: {
        readonly median: number;
        readonly p95: number;
      } | null;
      readonly commitFrame?: {
        readonly median: number;
        readonly p95: number;
      } | null;
      readonly commitCpu?: {
        readonly median: number;
        readonly p95: number;
      } | null;
      readonly pan?: {
        readonly p95Ms: number;
        readonly fps: number;
        readonly longTasks: number;
        readonly warmupMs: number;
        readonly passes: readonly {
          readonly frames: number;
          readonly p95FrameMs: number;
          readonly longTasks: number;
        }[];
      } | null;
      readonly longTasks?: number;
      readonly memory?: {
        readonly incremental: {
          readonly median: number;
        } | null;
        readonly peak: { readonly median: number } | null;
      } | null;
      readonly json?: readonly {
        readonly strokes: number;
        readonly summary: { readonly median: number };
      }[];
      readonly png?: Readonly<
        Record<string, { readonly median: number } | null>
      >;
      readonly svg?: {
        readonly bytes: { readonly median: number } | null;
      };
    };
  };
  readonly environment?: {
    readonly renderer?: string | null;
    readonly availability?: { readonly status?: string };
    readonly viewport?: { readonly width: number; readonly height: number };
  };
  readonly exports?: readonly {
    readonly pass: number;
    readonly format: 'png' | 'svg';
    readonly scale: number | null;
    readonly ok: boolean;
    readonly ms: number;
    readonly bytes: number | null;
    readonly reason: string | null;
  }[];
}

async function openRasterSpike(page: Page): Promise<void> {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, INTERNAL_RASTER_SPIKE_HASH);

  await expect(
    page.getByRole('heading', {
      level: 1,
      name: messages.shell.views['raster-spike'],
    }),
  ).toBeVisible();
  await expect(page.getByTestId('raster-spike')).toBeVisible();
}

async function processMemory(
  electronApp: ElectronApplication,
): Promise<ProcessMemory> {
  const metrics = await electronApp.evaluate(({ app }) =>
    app.getAppMetrics().map((metric) => ({
      type: metric.type,
      pid: metric.pid,
      workingSetSizeKb: metric.memory?.workingSetSize ?? 0,
      peakWorkingSetSizeKb: metric.memory?.peakWorkingSetSize ?? 0,
    })),
  );
  const renderer = metrics.filter((metric) => metric.type === 'Tab');
  const gpu = metrics.filter((metric) => metric.type === 'GPU');

  return {
    metrics,
    rendererWorkingSetSizeKb: renderer.reduce(
      (total, metric) => total + metric.workingSetSizeKb,
      0,
    ),
    gpuWorkingSetSizeKb: gpu.reduce(
      (total, metric) => total + metric.workingSetSizeKb,
      0,
    ),
    totalWorkingSetSizeKb: metrics.reduce(
      (total, metric) => total + metric.workingSetSizeKb,
      0,
    ),
    peakWorkingSetSizeKb: metrics.reduce(
      (total, metric) => total + metric.peakWorkingSetSizeKb,
      0,
    ),
  };
}

/**
 * Muestrea la memoria del proceso mientras corre el benchmark.
 *
 * `app.getAppMetrics()` vive en el proceso principal, así que el renderer
 * ocupado no impide la lectura. El pico es la muestra con mayor `working set`
 * total; cada muestra conserva también el pico por proceso.
 */
function startMemorySampler(
  electronApp: ElectronApplication,
  baseline: ProcessMemory,
  intervalMs = 750,
): MemorySampler {
  let stopped = false;
  const samples: ProcessMemory[] = [baseline];
  const loop = (async (): Promise<void> => {
    while (!stopped) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, intervalMs);
      });

      if (stopped) {
        return;
      }

      try {
        samples.push(await processMemory(electronApp));
      } catch {
        return;
      }
    }
  })();

  return {
    async stop() {
      stopped = true;
      await loop;

      const peak = samples.reduce(
        (best, sample) =>
          sample.totalWorkingSetSizeKb > best.totalWorkingSetSizeKb
            ? sample
            : best,
        baseline,
      );

      return { peak, samples: samples.length };
    },
  };
}

async function writeJson(fileName: string, value: unknown): Promise<void> {
  await mkdir(QA_DIR, { recursive: true });
  await writeFile(
    join(QA_DIR, fileName),
    `${JSON.stringify(value, null, 2)}\n`,
    'utf8',
  );
}

async function screenshot(page: Page, fileName: string): Promise<void> {
  await mkdir(QA_DIR, { recursive: true });
  await page.screenshot({
    path: join(QA_DIR, fileName),
    animations: 'disabled',
  });
}

async function axeSummary(page: Page): Promise<AxeSummary> {
  const results = await analyzeWithAxe(page, AXE_OPTIONS);
  const violations = results.violations.filter(
    (violation) =>
      violation.impact === 'critical' || violation.impact === 'serious',
  );

  return {
    critical: violations.filter((violation) => violation.impact === 'critical')
      .length,
    serious: violations.filter((violation) => violation.impact === 'serious')
      .length,
    violations: violations.flatMap((violation) =>
      violation.nodes.map(
        (node) => `${violation.id}: ${node.target.join(' ')}`,
      ),
    ),
  };
}

/**
 * Orden DOM, orden visual y número de filas de los siete grupos de controles.
 *
 * El grid alinea los grupos de una fila por su borde superior; ordenar por
 * `top` y luego por `left` reproduce el orden de lectura. `rows` cuenta los
 * topes distintos para verificar el contrato 2 filas a ≥1200 y 3 a <1200.
 */
async function controlOrder(page: Page): Promise<{
  readonly dom: readonly string[];
  readonly visual: readonly string[];
  readonly rows: number;
}> {
  return page.evaluate(() => {
    const groups = [
      ...document.querySelectorAll<HTMLElement>(
        '.wc-raster-spike__controls [data-control]',
      ),
    ];
    const entries = groups.map((element) => {
      const rect = element.getBoundingClientRect();

      return {
        id: element.dataset.control ?? '',
        top: Math.round(rect.top),
        left: Math.round(rect.left),
      };
    });

    return {
      dom: entries.map((entry) => entry.id),
      visual: [...entries]
        .sort((first, second) =>
          first.top === second.top
            ? first.left - second.left
            : first.top - second.top,
        )
        .map((entry) => entry.id),
      rows: new Set(entries.map((entry) => entry.top)).size,
    };
  });
}

async function canvasMetrics(page: Page): Promise<{
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
}> {
  return page.getByTestId('raster-spike-canvas').evaluate((element) => {
    const rect = element.getBoundingClientRect();

    return {
      width: rect.width,
      height: rect.height,
      ratio: rect.height === 0 ? 0 : rect.width / rect.height,
    };
  });
}

function viewportHeight(width: number): number {
  return width === 1_024 ? 700 : width === 1_280 ? 800 : 900;
}

async function readArtifact(page: Page): Promise<BenchmarkArtifact> {
  const text = await page.getByTestId('raster-spike-report').textContent();

  if (text === null) {
    throw new Error('No hay informe del benchmark en el DOM.');
  }

  return JSON.parse(text) as BenchmarkArtifact;
}

async function environmentEvidence(
  electronApp: ElectronApplication,
  page: Page,
): Promise<Record<string, unknown>> {
  return {
    platform: process.platform,
    arch: process.arch,
    appVersion: await electronApp.evaluate(({ app }) => app.getVersion()),
    electron: await electronApp.evaluate(() => process.versions.electron),
    chrome: await electronApp.evaluate(() => process.versions.chrome),
    node: await electronApp.evaluate(() => process.versions.node),
    webgl2: await page.getByTestId('raster-spike').getAttribute('data-webgl2'),
  };
}

async function runBenchmarkFor(
  electronApp: ElectronApplication,
  page: Page,
  engine: 'canvas2d' | 'webgl2',
  size: 2_048 | 4_096,
): Promise<BenchmarkArtifact> {
  await page
    .getByTestId('raster-spike-engine')
    .locator('select')
    .selectOption(engine);
  await page
    .getByTestId('raster-spike-resolution')
    .locator('select')
    .selectOption(String(size));
  await expect(page.getByTestId('raster-spike')).toHaveAttribute(
    'data-engine',
    engine,
  );
  await expect(page.getByTestId('raster-spike')).toHaveAttribute(
    'data-resolution',
    String(size),
  );
  await settle(page);

  const baseline = await processMemory(electronApp);
  const sampler = startMemorySampler(electronApp, baseline);
  const surface = page.getByTestId('raster-spike-benchmark-surface');
  let sampled: Awaited<ReturnType<MemorySampler['stop']>>;

  try {
    await page.getByTestId('raster-spike-run').click();
    await expect(surface).toBeVisible({ timeout: 30_000 });

    const stop = page.getByTestId('raster-spike-stop');
    const live = page.getByTestId('raster-spike-live');

    await expect(stop).toBeVisible();
    await expect(stop).toBeFocused({ timeout: 10_000 });
    await expect(live).toBeVisible();
    await expect(page.getByTestId('raster-spike-stop-measure')).toBeVisible();

    const [surfaceBox, stopBox, liveBox] = await Promise.all([
      surface.boundingBox(),
      stop.boundingBox(),
      live.boundingBox(),
    ]);

    if (surfaceBox === null || stopBox === null || liveBox === null) {
      throw new Error('Sin caja de la superficie o de Detener.');
    }

    expect(
      stopBox.y + stopBox.height <= surfaceBox.y + 1 &&
        liveBox.y + liveBox.height <= surfaceBox.y + 1,
      'La superficie de medición tapa Detener o el live region.',
    ).toBe(true);

    await expect(page.getByTestId('raster-spike')).toHaveAttribute(
      'data-benchmark',
      'done',
      { timeout: 25 * 60_000 },
    );
    await expect(surface).toHaveCount(0);
    await settle(page);
    sampled = await sampler.stop();
  } catch (error) {
    await sampler.stop().catch(() => undefined);
    throw error;
  }

  const after = await processMemory(electronApp);
  const artifact = await readArtifact(page);
  const environment = await environmentEvidence(electronApp, page);
  const memory: MemoryRun = {
    baseline,
    peak: sampled.peak,
    after,
    samples: sampled.samples,
    deltas: {
      rendererWorkingSetSizeKb:
        after.rendererWorkingSetSizeKb - baseline.rendererWorkingSetSizeKb,
      gpuWorkingSetSizeKb:
        after.gpuWorkingSetSizeKb - baseline.gpuWorkingSetSizeKb,
      totalWorkingSetSizeKb:
        after.totalWorkingSetSizeKb - baseline.totalWorkingSetSizeKb,
      peakWorkingSetSizeKb:
        sampled.peak.peakWorkingSetSizeKb - baseline.peakWorkingSetSizeKb,
    },
  };

  await screenshot(page, `benchmark-${engine}-${size}.png`);
  await writeJson(`benchmark-${engine}-${size}.json`, {
    engine,
    size,
    artifact,
    memory,
    environment,
  });

  return artifact;
}

function assertArtifact(
  artifact: BenchmarkArtifact,
  engine: 'canvas2d' | 'webgl2',
  size: 2_048 | 4_096,
): void {
  const report = artifact.report;
  const checks = report?.checks ?? [];

  expect(report?.engine).toBe(engine);
  expect(report?.width).toBe(size);
  expect(report?.height).toBe(size === 2_048 ? 1_152 : 2_304);
  expect(report?.passCount).toBe(3);
  expect(report?.verdict).toBeTruthy();
  expect(checks.length).toBeGreaterThan(0);
  expect(
    checks.filter((check) => check.status === 'missing'),
    'el informe no puede tener comprobaciones sin medida',
  ).toEqual([]);

  for (const id of [
    'pan-p95',
    'fps-target',
    'fps-floor',
    'long-tasks',
    'png-1x',
  ]) {
    expect(checks.find((check) => check.id === id)?.status, id).not.toBe(
      'not-applicable',
    );
  }

  const pan = report?.aggregates?.pan;
  const preview = report?.aggregates?.previewFrame;
  const commit = report?.aggregates?.commitFrame;

  expect(pan?.passes).toHaveLength(3);
  expect(typeof pan?.longTasks).toBe('number');
  expect(typeof preview?.p95).toBe('number');
  expect(typeof commit?.p95).toBe('number');

  const evidence = artifact.exports ?? [];

  expect(evidence).toHaveLength(3 * 4);

  for (const entry of evidence) {
    if (entry.format === 'svg') {
      expect(entry.bytes, 'svg intentado').toBeGreaterThan(0);
      continue;
    }

    if (entry.reason === 'pixel-budget' || entry.reason === 'unsupported') {
      expect(entry.bytes, `png ${entry.scale ?? ''} no aplicable`).toBeNull();
      continue;
    }

    expect(entry.bytes, `png ${entry.scale ?? ''}`).not.toBeNull();
  }
}

async function runMatrixCase(
  electronApp: ElectronApplication,
  page: Page,
  engine: 'canvas2d' | 'webgl2',
  size: 2_048 | 4_096,
): Promise<void> {
  if (engine === 'webgl2') {
    const webgl = await page
      .getByTestId('raster-spike')
      .getAttribute('data-webgl2');

    await writeJson(`webgl2-probe-${size}.json`, { status: webgl });
    test.skip(
      webgl !== 'available',
      `WebGL2 no disponible en este equipo: ${webgl ?? 'desconocido'}.`,
    );
  }

  const artifact = await runBenchmarkFor(electronApp, page, engine, size);

  assertArtifact(artifact, engine, size);
}

test.describe('laboratorio raster', () => {
  test('solo por hash interno y fuera de rail, paleta y lastView', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const navigation = page.getByRole('navigation', {
      name: messages.shell.navigationLabel,
    });

    await expect(
      navigation.getByRole('button', {
        name: messages.shell.views['raster-spike'],
      }),
    ).toHaveCount(0);

    await openRasterSpike(page);
    await expect(page).toHaveURL(new RegExp('internal/raster-spike'));

    const lastView = await page.evaluate(async () => {
      const result = await window.worldCraft.preferences.get();
      return result.ok ? result.data.lastView : 'unavailable';
    });

    expect(lastView).not.toBe('raster-spike');

    await page
      .getByRole('button', { name: messages.shell.searchTrigger })
      .click();
    const palette = page.getByRole('dialog', { name: messages.palette.title });

    await expect(palette).toBeVisible();
    await expect(
      palette.getByText(messages.shell.views['raster-spike']),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('carga un dataset y dibuja con las cuatro herramientas', async ({
    electronApp,
    page,
  }) => {
    test.setTimeout(120_000);
    await setAuditViewport(electronApp, page, 1_280);
    await openRasterSpike(page);
    await applyAuditTheme(page, 'light');

    const canvas = page.getByTestId('raster-spike-canvas');

    await page.getByTestId('raster-spike-dataset-1000').click();
    await expect(canvas).toHaveAttribute('data-labels', '30');
    await expect(canvas).toHaveAttribute('data-strokes', '810');
    const loadedAxe = await axeSummary(page);
    expect(loadedAxe.critical, JSON.stringify(loadedAxe)).toBe(0);
    expect(loadedAxe.serious, JSON.stringify(loadedAxe)).toBe(0);
    await screenshot(page, 'tools-1280-light-dataset.png');

    const box = await canvas.boundingBox();

    if (box === null) {
      throw new Error('El lienzo no tiene caja.');
    }

    const center = {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    };

    await page.mouse.move(center.x - 40, center.y - 20);
    await page.mouse.down();
    await page.mouse.move(center.x + 40, center.y + 20, { steps: 4 });
    await page.mouse.up();
    await expect(canvas).toHaveAttribute('data-strokes', '811');
    await expect(page.getByTestId('raster-spike-undo')).toBeEnabled();
    await page.getByTestId('raster-spike-undo').click();
    await expect(canvas).toHaveAttribute('data-strokes', '810');
    await page.getByTestId('raster-spike-redo').click();
    await expect(canvas).toHaveAttribute('data-strokes', '811');

    await page.getByTestId('raster-spike-tool-stamp').click();
    await page.mouse.click(center.x, center.y);
    await expect(canvas).toHaveAttribute('data-stamps', '161');

    await page.getByTestId('raster-spike-tool-path').click();
    await page.mouse.click(center.x - 60, center.y + 40);
    await page.mouse.click(center.x + 60, center.y + 40);
    await canvas.focus();
    await page.keyboard.press('Enter');
    await expect(canvas).toHaveAttribute('data-strokes', '812');

    await page.getByTestId('raster-spike-tool-label').click();
    await page.mouse.click(center.x, center.y - 50);
    await page
      .getByLabel(messages.rasterSpike.annotations.fieldLabel)
      .fill('Vado de prueba');
    await page
      .getByRole('button', { name: messages.rasterSpike.annotations.submit })
      .click();
    await expect(
      page.getByTestId('raster-spike-annotation').filter({
        hasText: 'Vado de prueba',
      }),
    ).toHaveCount(1);
    await expect(page.getByText('31 etiquetas', { exact: true })).toBeVisible();
    await screenshot(page, 'tools-1280-light-drawn.png');

    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    await openRasterSpike(page);
    await applyAuditTheme(page, 'light');

    const freshBox = await page
      .getByTestId('raster-spike-canvas')
      .boundingBox();

    if (freshBox === null) {
      throw new Error('El lienzo limpio no tiene caja.');
    }

    await page.getByTestId('raster-spike-tool-label').click();
    await page.mouse.click(
      freshBox.x + freshBox.width / 2,
      freshBox.y + freshBox.height / 2,
    );
    await page
      .getByLabel(messages.rasterSpike.annotations.fieldLabel)
      .fill('Única etiqueta');
    await page
      .getByRole('button', { name: messages.rasterSpike.annotations.submit })
      .click();
    await expect(page.getByTestId('raster-spike-annotation')).toHaveCount(1);
    await expect(page.getByText('1 etiqueta', { exact: true })).toBeVisible();
    await screenshot(page, 'tools-1280-light-label.png');
  });

  test('layout, temas, axe, foco y movimiento reducido', async ({
    electronApp,
    page,
  }) => {
    test.setTimeout(300_000);
    const rows: LayoutRow[] = [];
    const states: AxeState[] = [];
    const measureRows: MeasureRow[] = [];

    for (const theme of THEMES) {
      for (const width of WIDTHS) {
        await setAuditViewport(electronApp, page, width);
        await openRasterSpike(page);
        await applyAuditTheme(page, theme.mode);
        await page.mouse.move(0, 0);
        await settle(page);

        const measured = await measureView(page, ['#wc-main']);
        expectNoOverflow(measured.overflow, `raster ${width} ${theme.mode}`);

        const canvas = await canvasMetrics(page);

        expect(canvas.width).toBeGreaterThan(0);
        expect(canvas.height).toBeGreaterThan(0);
        expect(canvas.ratio).toBeCloseTo(16 / 9, 1);
        expect(canvas.height).toBeLessThanOrEqual(
          Math.floor(viewportHeight(width) * 0.54) + 1,
        );

        const order = await controlOrder(page);

        expect(order.dom, `orden DOM ${width}`).toEqual([...CONTROL_ORDER]);
        expect(order.visual, `orden visual ${width}`).toEqual([
          ...CONTROL_ORDER,
        ]);
        expect(order.rows, `filas de controles ${width}`).toBe(
          width >= 1_200 ? 2 : 3,
        );

        const axe = await axeSummary(page);
        expect(axe.critical, JSON.stringify(axe)).toBe(0);
        expect(axe.serious, JSON.stringify(axe)).toBe(0);

        const file = `layout-${width}-${theme.mode}.png`;
        await screenshot(page, file);
        rows.push({
          width,
          height: viewportHeight(width),
          theme: theme.mode,
          railCollapsed: false,
          overflow: measured.overflow,
          canvas,
          axe,
          screenshot: file,
          controlOrder: order,
        });
      }
    }

    const pushCollapsed = async (
      width: (typeof WIDTHS)[number],
      themeMode: (typeof THEMES)[number]['mode'],
    ): Promise<void> => {
      await setAuditViewport(electronApp, page, width);
      await openRasterSpike(page);
      await applyAuditTheme(page, themeMode);
      await page.getByRole('button', { name: messages.shell.collapse }).click();
      await settle(page);

      const measured = await measureView(page, ['#wc-main']);
      expectNoOverflow(
        measured.overflow,
        `raster ${width} ${themeMode} rail plegado`,
      );

      const canvas = await canvasMetrics(page);

      expect(canvas.width).toBeGreaterThan(0);
      expect(canvas.height).toBeGreaterThan(0);
      expect(canvas.ratio).toBeCloseTo(16 / 9, 1);

      const axe = await axeSummary(page);
      expect(axe.critical, JSON.stringify(axe)).toBe(0);
      expect(axe.serious, JSON.stringify(axe)).toBe(0);

      const file = `layout-${width}-${themeMode}-collapsed.png`;
      await screenshot(page, file);
      rows.push({
        width,
        height: viewportHeight(width),
        theme: themeMode,
        railCollapsed: true,
        overflow: measured.overflow,
        canvas,
        axe,
        screenshot: file,
      });
      await page.getByRole('button', { name: messages.shell.expand }).click();
      await settle(page);
    };

    for (const theme of THEMES) {
      for (const width of [1_024, 1_600] as const) {
        await pushCollapsed(width, theme.mode);
      }
    }
    await pushCollapsed(1_280, 'light');

    await setAuditViewport(electronApp, page, 1_024);
    await openRasterSpike(page);
    await applyAuditTheme(page, 'light');
    await settle(page);

    const focus1024 = await auditFocus(page);

    expect(focus1024.stops).toBe(31);
    expect(focus1024.expectedStops).toBe(31);
    expect(focus1024.failures, focus1024.failures.join('\n')).toEqual([]);
    expect(focus1024.orderFailures, focus1024.orderFailures.join('\n')).toEqual(
      [],
    );
    expect(focus1024.tabindexPositive).toEqual([]);

    await setAuditViewport(electronApp, page, 1_280);
    await openRasterSpike(page);
    await applyAuditTheme(page, 'light');
    await settle(page);

    const focus = await auditFocus(page);

    expect(focus.stops).toBe(31);
    expect(focus.expectedStops).toBe(31);
    expect(focus.failures, focus.failures.join('\n')).toEqual([]);
    expect(focus.orderFailures, focus.orderFailures.join('\n')).toEqual([]);
    expect(focus.tabindexPositive).toEqual([]);

    await setAuditViewport(electronApp, page, 1_024);
    await openRasterSpike(page);
    await applyAuditTheme(page, 'light');
    await page.getByTestId('raster-spike-dataset-1000').click();
    await expect(page.getByTestId('raster-spike-canvas')).toHaveAttribute(
      'data-labels',
      '30',
    );
    await expect(page.getByText('30 etiquetas', { exact: true })).toBeVisible();

    const aside = page.getByRole('complementary', {
      name: messages.rasterSpike.metrics.asideLabel,
    });

    await aside.scrollIntoViewIfNeeded();
    await settle(page);
    await screenshot(page, 'layout-1024-light-aside.png');

    const asideAxe = await axeSummary(page);

    expect(asideAxe.critical, JSON.stringify(asideAxe)).toBe(0);
    expect(asideAxe.serious, JSON.stringify(asideAxe)).toBe(0);

    const asideEvidence = {
      width: 1_024,
      theme: 'light',
      stacked: true,
      annotationCount: 30,
      axe: asideAxe,
      screenshot: 'layout-1024-light-aside.png',
    };

    await setAuditViewport(electronApp, page, 1_280);
    await openRasterSpike(page);
    await applyAuditTheme(page, 'light');
    await page.getByTestId('raster-spike-dataset-1000').click();
    await expect(page.getByTestId('raster-spike-canvas')).toHaveAttribute(
      'data-labels',
      '30',
    );
    await settle(page);
    await screenshot(page, 'layout-1280-light-annotations.png');

    const annotationsAxe = await axeSummary(page);

    expect(annotationsAxe.critical, JSON.stringify(annotationsAxe)).toBe(0);
    expect(annotationsAxe.serious, JSON.stringify(annotationsAxe)).toBe(0);
    states.push({
      state: 'annotations',
      width: 1_280,
      theme: 'light',
      axe: annotationsAxe,
      screenshot: 'layout-1280-light-annotations.png',
    });

    await page
      .getByTestId('raster-spike-resolution')
      .locator('select')
      .selectOption('4096');
    await expect(page.getByTestId('raster-spike-export-png-4x')).toBeDisabled();
    await expect(
      page.getByText(messages.rasterSpike.export.blocked),
    ).toBeVisible();
    await settle(page);
    await screenshot(page, 'layout-4096-light-blocked.png');

    const blockedAxe = await axeSummary(page);

    expect(blockedAxe.critical, JSON.stringify(blockedAxe)).toBe(0);
    expect(blockedAxe.serious, JSON.stringify(blockedAxe)).toBe(0);
    states.push({
      state: '4096-blocked',
      width: 1_280,
      theme: 'light',
      axe: blockedAxe,
      screenshot: 'layout-4096-light-blocked.png',
    });

    for (const width of WIDTHS) {
      await setAuditViewport(electronApp, page, width);
      await openRasterSpike(page);
      await applyAuditTheme(page, 'light');
      await settle(page);
      await page.getByTestId('raster-spike-run').click();

      const surface = page.getByTestId('raster-spike-benchmark-surface');

      await expect(surface).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('raster-spike-measure')).toContainText(
        'Pasada 1 de 3',
        { timeout: 30_000 },
      );

      const stop = page.getByTestId('raster-spike-stop');
      const live = page.getByTestId('raster-spike-live');

      await expect(stop).toBeVisible();
      await expect(stop).toBeFocused({ timeout: 10_000 });
      await page.mouse.move(0, 0);
      await expect(live).toBeVisible();
      await expect(page.getByTestId('raster-spike-stop-measure')).toBeVisible();

      const [surfaceBox, stopBox, liveBox] = await Promise.all([
        surface.boundingBox(),
        stop.boundingBox(),
        live.boundingBox(),
      ]);

      if (surfaceBox === null || stopBox === null || liveBox === null) {
        throw new Error(`Sin caja de medición a ${width} px.`);
      }

      const noOverlap =
        stopBox.y + stopBox.height <= surfaceBox.y + 1 &&
        liveBox.y + liveBox.height <= surfaceBox.y + 1;

      expect(
        noOverlap,
        `La superficie tapa Detener o el live region a ${width} px.`,
      ).toBe(true);

      await settle(page);
      await screenshot(page, `measure-${width}-light.png`);
      await page.getByTestId('raster-spike-measure').scrollIntoViewIfNeeded();
      await settle(page);
      await screenshot(page, `measure-${width}-light-surface.png`);

      let measureAxe: AxeSummary | undefined;

      if (width === 1_280) {
        measureAxe = await axeSummary(page);
        expect(measureAxe.critical, JSON.stringify(measureAxe)).toBe(0);
        expect(measureAxe.serious, JSON.stringify(measureAxe)).toBe(0);
        states.push({
          state: 'running',
          width,
          theme: 'light',
          axe: measureAxe,
          screenshot: `measure-${width}-light-surface.png`,
        });
      }

      await page.getByTestId('raster-spike-stop-measure').click();
      await expect(page.getByTestId('raster-spike')).toHaveAttribute(
        'data-benchmark',
        'idle',
      );
      await expect(surface).toHaveCount(0, { timeout: 30_000 });
      await expect(page.getByTestId('raster-spike-stop-measure')).toHaveCount(
        0,
      );

      measureRows.push({
        width,
        theme: 'light',
        screenshot: `measure-${width}-light.png`,
        surfaceScreenshot: `measure-${width}-light-surface.png`,
        focusOnStop: true,
        noOverlap,
        ...(measureAxe === undefined ? {} : { axe: measureAxe }),
      });
    }

    await setAuditViewport(electronApp, page, 1_280);
    await openRasterSpike(page);
    await applyAuditTheme(page, 'light');
    await settle(page);

    const motion = await auditReducedMotion(page);

    expect(
      motion.transitions.every((transition) => transition.duration <= 0.02),
    ).toBe(true);
    expect(motion.loops).toEqual([]);

    await writeJson('layout.json', {
      rows,
      focus1024,
      focus,
      motion,
      aside: asideEvidence,
      states,
      measure: measureRows,
      notCovered: {
        error:
          'Prueba de componente: tests/components/raster-spike-page.test.tsx › muestra el estado de error si el benchmark falla.',
      },
    });
  });

  test('matriz Canvas 2D 2048 con 3 pasadas', async ({ electronApp, page }) => {
    test.setTimeout(30 * 60_000);
    await openRasterSpike(page);
    await runMatrixCase(electronApp, page, 'canvas2d', 2_048);
  });

  test('matriz Canvas 2D 4096 con 3 pasadas', async ({ electronApp, page }) => {
    test.setTimeout(30 * 60_000);
    await openRasterSpike(page);
    await runMatrixCase(electronApp, page, 'canvas2d', 4_096);
  });

  test('matriz WebGL2 2048 con 3 pasadas', async ({ electronApp, page }) => {
    test.setTimeout(30 * 60_000);
    await openRasterSpike(page);
    await runMatrixCase(electronApp, page, 'webgl2', 2_048);
  });

  test('matriz WebGL2 4096 con 3 pasadas', async ({ electronApp, page }) => {
    test.setTimeout(30 * 60_000);
    await openRasterSpike(page);
    await runMatrixCase(electronApp, page, 'webgl2', 4_096);
  });
});
