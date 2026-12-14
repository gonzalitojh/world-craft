import { mkdir, writeFile } from 'node:fs/promises';

import type { Page } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';
import { hashMapString } from '../../src/shared/maps/deterministic';
import {
  createEmptyMapDocumentV4,
  validateMapDocumentV4,
  type MapDocumentV4,
  type MapV4BrushOperation,
} from '../../src/shared/maps/document-v4';

import { expect, test } from './fixtures/electron-app';
import {
  backToMaps,
  createWorld,
  dismissToasts,
  openMaps,
  seedDocument,
} from './fixtures/maps-fixtures';

/**
 * Puerta de rendimiento del editor raster v4 con 2.000 operaciones de pincel
 * (#204).
 *
 * Sigue la metodología de #155 (probes de `requestAnimationFrame` y
 * `PerformanceObserver('longtask')`, tres pasadas en caliente, paneo y zoom
 * sintéticos, mediana y evidencia JSON), cuyo spec de referencia se retiró
 * junto con el editor vectorial en #235. El documento se siembra por IPC con
 * 2.000 trazos brush válidos sobre el lienzo 2048×1152 y las seis capas por
 * defecto.
 *
 * Presupuesto: p95 ≤ 16,7 ms y ≤ 1,08 × refresco observado, fps ≥ 59 y cero
 * long tasks. Si el equipo no expone WebGL2 el spec se omite, igual que el
 * resto de E2E raster.
 */

const RASTER_NAME = 'Rendimiento raster';
const RASTER_OPERATIONS = 2_000;
const QA_204_EVIDENCE_DIR = 'test-results/qa-204';

/**
 * El p95 absoluto de 16,7 ms se guarda en la evidencia, pero la puerta usa el
 * ratio frente al refresco observado: `requestAnimationFrame` lo entrega
 * cuantizado (16,7–17,2 ms) y comparar contra 16,7 daría falsos negativos.
 */
const FRAME_P95_BUDGET_MS = 16.7;
const MAX_P95_REFRESH_RATIO = 1.08;
const MIN_EFFECTIVE_FPS = 59;
const PASSES = 3;

const rasterCopy = messages.maps.raster;

interface FrameSample {
  readonly p95: number;
  readonly frames: number;
  readonly worst: number;
  readonly durationMs: number;
  readonly refreshMs: number;
  readonly p95Ratio: number;
  readonly fps: number;
}

interface PassEvidence {
  readonly pass: number;
  readonly loadMs: number;
  readonly pan: FrameSample;
  readonly zoom: FrameSample;
  readonly longTasks: readonly number[];
}

async function createRasterMap(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: messages.maps.list.create })
    .first()
    .click();

  const dialog = page.getByRole('dialog', {
    name: messages.maps.form.createTitle,
  });
  const name = dialog.getByLabel(messages.maps.form.nameLabel, {
    exact: false,
  });

  await expect(name).toBeFocused();
  await name.fill(RASTER_NAME);
  await dialog
    .getByRole('button', { name: messages.maps.form.createSubmit })
    .click();

  await expect(
    page.getByRole('heading', { level: 3, name: RASTER_NAME, exact: true }),
  ).toBeVisible();
  await dismissToasts(page);
}

/**
 * Documento v4 determinista con 2.000 trazos brush repartidos en rejilla por
 * todo el lienzo. Se valida antes de sembrarlo para que un cambio de esquema
 * falle con el error exacto y no como un guardado genérico.
 */
function buildRasterPerformanceDocument(): MapDocumentV4 {
  const COLUMNS = 50;
  const ROWS = Math.ceil(RASTER_OPERATIONS / COLUMNS);
  const CELL_WIDTH = 2_048 / COLUMNS;
  const CELL_HEIGHT = 1_152 / ROWS;
  const COLORS = [
    '#2f6f4e',
    '#3d7ea6',
    '#6b5b3e',
    '#5a7d3a',
    '#2b5577',
  ] as const;
  const operations: MapV4BrushOperation[] = [];

  for (let index = 0; index < RASTER_OPERATIONS; index += 1) {
    const column = index % COLUMNS;
    const row = Math.floor(index / COLUMNS);
    const originX = column * CELL_WIDTH + 6;
    const originY = row * CELL_HEIGHT + 5;
    const direction = index % 2 === 0 ? 1 : -1;

    operations.push({
      kind: 'brush',
      id: `brush-${index}`,
      layerId: index % 3 === 0 ? 'water' : 'terrain',
      seed: hashMapString(`brush-${index}`),
      points: [
        { x: originX, y: originY },
        { x: originX + 9, y: originY + direction * 4 },
        { x: originX + 18, y: originY + 2 },
      ],
      size: 6 + (index % 7) * 2,
      opacity: 0.4 + (index % 6) * 0.1,
      roughness: (index % 5) / 5,
      density: 0.4 + (index % 4) * 0.15,
      color: COLORS[index % COLORS.length] ?? '#2f6f4e',
      variant: index % 8,
    });
  }

  const document = createEmptyMapDocumentV4({ operations });
  const validation = validateMapDocumentV4(document);

  if (!validation.ok) {
    throw new Error(
      `El documento raster de rendimiento no es válido: ${JSON.stringify(validation.error)}`,
    );
  }

  return validation.document;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0);
}

async function startProbes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const scope = window as unknown as {
      __wcFrames?: number[];
      __wcLongTasks?: number[];
      __wcFrameProbe: boolean;
      __wcObserver: PerformanceObserver | undefined;
    };

    scope.__wcFrames = [];
    scope.__wcLongTasks = [];
    scope.__wcFrameProbe = true;

    let previous = performance.now();

    const frame = (now: number): void => {
      scope.__wcFrames?.push(now - previous);
      previous = now;

      if (scope.__wcFrameProbe === true) {
        requestAnimationFrame(frame);
      }
    };

    requestAnimationFrame(frame);

    scope.__wcObserver?.disconnect();
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        scope.__wcLongTasks?.push(entry.duration);
      }
    });

    observer.observe({ entryTypes: ['longtask'] });
    scope.__wcObserver = observer;
  });
}

async function stopProbes(page: Page): Promise<{
  readonly frame: FrameSample;
  readonly longTasks: readonly number[];
}> {
  return page.evaluate(() => {
    const scope = window as unknown as {
      __wcFrames?: number[];
      __wcLongTasks?: number[];
      __wcFrameProbe: boolean;
      __wcObserver: PerformanceObserver | undefined;
    };

    scope.__wcFrameProbe = false;
    scope.__wcObserver?.disconnect();
    scope.__wcObserver = undefined;

    const frames = scope.__wcFrames ?? [];
    const sorted = [...frames].sort((first, second) => first - second);
    const index = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil(sorted.length * 0.95) - 1),
    );
    const durationMs = frames.reduce((total, value) => total + value, 0);
    const p95 = sorted[index] ?? 0;
    const refreshMs = sorted[Math.floor(sorted.length / 2)] ?? 0;

    return {
      frame: {
        p95,
        frames: frames.length,
        worst: sorted[sorted.length - 1] ?? 0,
        durationMs,
        refreshMs,
        p95Ratio: refreshMs > 0 ? p95 / refreshMs : Number.POSITIVE_INFINITY,
        fps: durationMs > 0 ? (frames.length / durationMs) * 1_000 : 0,
      },
      longTasks: scope.__wcLongTasks ?? [],
    };
  });
}

function rasterSurface(page: Page) {
  return page.getByRole('group', {
    name: rasterCopy.canvasLabel(RASTER_NAME),
  });
}

async function openRasterMap(page: Page): Promise<number> {
  const started = Date.now();

  await page
    .getByRole('button', { name: messages.maps.card.openNamed(RASTER_NAME) })
    .click();
  await expect(
    page.getByRole('heading', { level: 2, name: RASTER_NAME, exact: true }),
  ).toBeVisible();

  const root = page.getByTestId('raster-editor');

  await expect(root).toBeVisible();
  await expect
    .poll(() => root.getAttribute('data-raster-status'), { timeout: 60_000 })
    .toMatch(/^(ready|webgl-unsupported)$/);

  const status = await root.getAttribute('data-raster-status');

  if (status === 'webgl-unsupported') {
    test.skip(true, 'WebGL2 no disponible en este equipo.');
  }

  await expect(root).toHaveAttribute('data-raster-status', 'ready');

  return Date.now() - started;
}

interface ProbeSample {
  readonly frame: FrameSample;
  readonly longTasks: readonly number[];
}

async function measurePan(page: Page, pass: number): Promise<ProbeSample> {
  const box = await rasterSurface(page).boundingBox();

  if (box === null) {
    throw new Error('La superficie raster no tiene caja visible.');
  }

  const start = {
    x: box.x + box.width * (0.35 + pass * 0.05),
    y: box.y + box.height * 0.5,
  };

  // Espacio + arrastre: mide el paneo sin pintar sobre la capa activa.
  await rasterSurface(page).focus();
  await page.keyboard.down('Space');
  await startProbes(page);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();

  for (let step = 1; step <= 55; step += 1) {
    await page.mouse.move(
      start.x + step * 2,
      start.y + Math.sin(step / 6) * 24,
    );
    await page.waitForTimeout(20);
  }

  await page.mouse.up();
  await page.keyboard.up('Space');

  return stopProbes(page);
}

async function measureZoom(page: Page): Promise<ProbeSample> {
  await rasterSurface(page).hover();

  await startProbes(page);

  for (let step = 1; step <= 55; step += 1) {
    await page.mouse.wheel(0, step % 2 === 0 ? -120 : 120);
    await page.waitForTimeout(20);
  }

  return stopProbes(page);
}

test('raster v4: 2.000 operaciones brush a 60 fps, cero long tasks', async ({
  page,
}) => {
  test.setTimeout(420_000);

  await createWorld(page);
  await openMaps(page);
  await createRasterMap(page);

  await seedDocument(page, {
    document: buildRasterPerformanceDocument(),
    mapName: RASTER_NAME,
  });

  const passes: PassEvidence[] = [];

  for (let pass = 1; pass <= PASSES; pass += 1) {
    const loadMs = await openRasterMap(page);

    // El overlay y el papel deben existir y el estado raster estar listo antes
    // de medir. El canvas de operaciones cubre la superficie igual que el
    // canvas WebGL2.
    const operationsCanvas = page.getByTestId('raster-editor-operations');

    await expect(operationsCanvas).toBeVisible();

    const operationsBox = await operationsCanvas.boundingBox();

    expect(
      operationsBox,
      `pasada ${pass}: canvas de operaciones`,
    ).not.toBeNull();
    expect(operationsBox?.width ?? 0).toBeGreaterThan(0);
    expect(operationsBox?.height ?? 0).toBeGreaterThan(0);

    const paperBox = await page
      .locator('.wc-raster-editor__paper')
      .boundingBox();

    expect(paperBox, `pasada ${pass}: papel`).not.toBeNull();
    expect(paperBox?.width ?? 0).toBeGreaterThan(0);
    expect(paperBox?.height ?? 0).toBeGreaterThan(0);

    // El encuadre deja el papel entero en el viewport (sin margen de paneo).
    // Al 100 % se garantiza movimiento real y repintado de la cámara.
    await page
      .getByRole('button', { name: rasterCopy.toolbar.actualSizeShort })
      .click();
    await expect(page.getByTestId('raster-editor')).toHaveAttribute(
      'data-zoom',
      '1.000',
    );

    // Fuera de los probes: el primer fotograma ya construyó el cache de pincel
    // de las seis capas.
    await page.waitForTimeout(100);

    const pan = await measurePan(page, pass);
    const zoom = await measureZoom(page);

    passes.push({
      pass,
      loadMs,
      pan: pan.frame,
      zoom: zoom.frame,
      longTasks: [...pan.longTasks, ...zoom.longTasks],
    });

    await backToMaps(page);
  }

  const environment = await page.evaluate(() => {
    const navigatorWithMemory = navigator as Navigator & {
      readonly deviceMemory?: number;
    };

    return {
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: navigatorWithMemory.deviceMemory ?? null,
      devicePixelRatio: window.devicePixelRatio,
    };
  });

  const samples = passes.flatMap((entry) => [entry.pan, entry.zoom]);
  const longTaskCount = passes.reduce(
    (total, entry) => total + entry.longTasks.length,
    0,
  );
  const evidence = {
    issue: 204,
    capturedAt: new Date().toISOString(),
    environment,
    dataset: {
      documentVersion: 4,
      operations: RASTER_OPERATIONS,
      operationKind: 'brush',
      canvas: '2048×1152',
      layers: 'las seis por defecto',
      distribution: 'rejilla 50×40 por todo el lienzo',
    },
    budgets: {
      frameP95Ms: FRAME_P95_BUDGET_MS,
      maxP95RefreshRatio: MAX_P95_REFRESH_RATIO,
      minEffectiveFps: MIN_EFFECTIVE_FPS,
      longTasks: 0,
    },
    passes,
    median: {
      loadMs: median(passes.map((entry) => entry.loadMs)),
      frameP95Ms: median(samples.map((entry) => entry.p95)),
      refreshMs: median(samples.map((entry) => entry.refreshMs)),
      p95RefreshRatio: median(samples.map((entry) => entry.p95Ratio)),
      fps: median(samples.map((entry) => entry.fps)),
      longTasks: longTaskCount,
    },
  };

  await mkdir(QA_204_EVIDENCE_DIR, { recursive: true });
  await writeFile(
    `${QA_204_EVIDENCE_DIR}/perf-2000.json`,
    `${JSON.stringify(evidence, null, 2)}\n`,
    'utf8',
  );

  for (const entry of passes) {
    console.log(
      `pasada ${entry.pass}: carga ${entry.loadMs} ms · paneo ${entry.pan.frames} frames · refresco ${entry.pan.refreshMs.toFixed(2)} ms · p95 ${entry.pan.p95.toFixed(1)} ms (${entry.pan.p95Ratio.toFixed(2)}×) · ${entry.pan.fps.toFixed(1)} fps · zoom p95 ${entry.zoom.p95.toFixed(1)} ms (${entry.zoom.p95Ratio.toFixed(2)}×) · ${entry.zoom.fps.toFixed(1)} fps · long tasks ${entry.longTasks.length}`,
    );
  }

  expect(
    evidence.median.p95RefreshRatio,
    'p95 de frames relativo al refresco (≤ 1,08 = sin frames perdidos)',
  ).toBeLessThanOrEqual(MAX_P95_REFRESH_RATIO);
  expect(evidence.median.fps, 'fps efectivos').toBeGreaterThanOrEqual(
    MIN_EFFECTIVE_FPS,
  );
  expect(evidence.median.longTasks, 'long tasks').toBe(0);
});
