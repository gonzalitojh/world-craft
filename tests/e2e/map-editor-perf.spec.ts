import { mkdir, writeFile } from 'node:fs/promises';

import type { Page } from '@playwright/test';

import type { MapFeature } from '../../src/shared/maps/document';
import { es as messages } from '../../src/renderer/messages/es';

import { expect, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  QA_EVIDENCE_DIR,
  backToMaps,
  buildEditorDocument,
  canvasBox,
  createMap,
  createWorld,
  editorRoot,
  openMap,
  openMaps,
  openWorld,
  seedDocument,
} from './fixtures/maps-fixtures';

/**
 * Rendimiento del editor con 500 elementos (#154).
 *
 * Mide la carga (clic de abrir → `data-map-ready`) y el paneo sintético
 * (deltas de `requestAnimationFrame` y `PerformanceObserver('longtask')`). Los
 * umbrales son los del contrato —carga ≤ 1.500 ms, p95 ≤ 33 ms y cero long
 * tasks— y no se rebajan aunque el entorno no los cumpla: en ese caso el test
 * falla y deja la evidencia en `test-results/qa-154/perf.json`.
 *
 * Metodología (L5 de QA). La carga de las tres pasadas se mide en caliente: el
 * chunk diferido de MapLibre/Terra Draw ya se descargó al abrir el mapa por
 * primera vez, así que **no incluye el arranque en frío del chunk**. Para dejar
 * constancia se mide aparte, sin volver a sembrar el documento, la primera
 * apertura tras `page.reload()` (`reloadOpenMs`), que sí vuelve a pedir el
 * chunk al renderer recién cargado. Ese dato es informativo: el umbral se
 * mantiene sobre la mediana de las tres pasadas.
 */

const LOAD_BUDGET_MS = 1_500;
const FRAME_P95_BUDGET_MS = 33;
const PASSES = 3;

interface FrameSample {
  readonly p95: number;
  readonly frames: number;
  readonly worst: number;
}

interface PassEvidence {
  readonly pass: number;
  readonly loadMs: number;
  readonly frame: FrameSample;
  readonly longTasks: readonly number[];
}

function buildPerformanceDocument() {
  const features: MapFeature[] = [];

  for (let index = 0; index < 480; index += 1) {
    features.push({
      id: `point-${index}`,
      layerId: 'places',
      geometry: {
        type: 'Point',
        coordinates: [
          -24 + ((index % 24) / 24) * 48,
          -16 + (Math.floor(index / 24) / 19) * 32,
        ],
      },
      properties: { index },
    });
  }

  for (let index = 0; index < 10; index += 1) {
    features.push({
      id: `line-${index}`,
      layerId: 'paths',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-20 + index, -14 + index],
          [-6 + index, -2 + index],
          [8 + index, 10 + index],
          [18 + index, 14 - index],
        ],
      },
      properties: { index },
    });
    features.push({
      id: `region-${index}`,
      layerId: 'regions',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-24 + index * 3, -12 + index * 2],
            [-18 + index * 3, -12 + index * 2],
            [-18 + index * 3, -6 + index * 2],
            [-24 + index * 3, -12 + index * 2],
          ],
        ],
      },
      properties: { index },
    });
  }

  return buildEditorDocument({ features });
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

    return {
      frame: {
        p95: sorted[index] ?? 0,
        frames: frames.length,
        worst: sorted[sorted.length - 1] ?? 0,
      },
      longTasks: scope.__wcLongTasks ?? [],
    };
  });
}

test('500 elementos: carga ≤ 1,5 s, paneo p95 ≤ 33 ms y cero long tasks', async ({
  page,
}) => {
  test.setTimeout(180_000);

  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedDocument(page, { document: buildPerformanceDocument() });

  const passes: PassEvidence[] = [];

  await openMap(page);
  await expect(editorRoot(page)).toHaveAttribute('data-feature-count', '500');
  await backToMaps(page);

  for (let pass = 1; pass <= PASSES; pass += 1) {
    const started = Date.now();

    await page
      .getByRole('button', { name: messages.maps.card.openNamed(MAP_NAME) })
      .click();
    await expect(page.locator('[data-map-ready="true"]')).toBeVisible({
      timeout: 30_000,
    });

    const loadMs = Date.now() - started;

    const box = await canvasBox(page);
    const start = {
      x: box.x + box.width * (0.4 + pass * 0.05),
      y: box.y + box.height * 0.5,
    };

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

    const sample = await stopProbes(page);

    passes.push({
      pass,
      loadMs,
      frame: sample.frame,
      longTasks: sample.longTasks,
    });

    await backToMaps(page);
  }

  // Evidencia separada de arranque en frío del chunk (L5 de QA): tras recargar
  // el renderer no se vuelve a sembrar; la base ya tiene el mapa de 500
  // elementos y aquí sí se paga la descarga inicial del chunk diferido.
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  await openWorld(page);
  await openMaps(page);

  const reloadStarted = Date.now();

  await page
    .getByRole('button', { name: messages.maps.card.openNamed(MAP_NAME) })
    .click();
  await expect(page.locator('[data-map-ready="true"]')).toBeVisible({
    timeout: 30_000,
  });
  const reloadOpenMs = Date.now() - reloadStarted;

  await expect(editorRoot(page)).toHaveAttribute('data-feature-count', '500');
  await backToMaps(page);

  const environment = await page.evaluate(() => {
    const navigatorWithMemory = navigator as Navigator & {
      readonly deviceMemory?: number;
    };

    return {
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: navigatorWithMemory.deviceMemory ?? null,
    };
  });

  const evidence = {
    issue: 154,
    capturedAt: new Date().toISOString(),
    environment,
    budgets: {
      loadMs: LOAD_BUDGET_MS,
      frameP95Ms: FRAME_P95_BUDGET_MS,
      longTasks: 0,
    },
    passes,
    // Dato informativo: incluye el arranque en frío del chunk diferido.
    coldStart: {
      reloadOpenMs,
      measuredAfter: 'page.reload() sin volver a sembrar',
    },
    median: {
      loadMs: median(passes.map((entry) => entry.loadMs)),
      frameP95Ms: median(passes.map((entry) => entry.frame.p95)),
      longTasks: passes.reduce(
        (total, entry) => total + entry.longTasks.length,
        0,
      ),
    },
  };

  await mkdir(QA_EVIDENCE_DIR, { recursive: true });
  await writeFile(
    `${QA_EVIDENCE_DIR}/perf.json`,
    `${JSON.stringify(evidence, null, 2)}\n`,
    'utf8',
  );

  // Diagnóstico legible antes de las aserciones.
  for (const entry of passes) {
    console.log(
      `pasada ${entry.pass}: carga ${entry.loadMs} ms · frames ${entry.frame.frames} · p95 ${entry.frame.p95.toFixed(1)} ms · peor ${entry.frame.worst.toFixed(1)} ms · long tasks ${entry.longTasks.length}`,
    );
  }
  console.log(
    `primera apertura tras page.reload(): ${reloadOpenMs} ms (incluye el arranque en frío del chunk)`,
  );

  expect(evidence.median.loadMs, 'carga mediana').toBeLessThanOrEqual(
    LOAD_BUDGET_MS,
  );
  expect(evidence.median.frameP95Ms, 'p95 de frames').toBeLessThanOrEqual(
    FRAME_P95_BUDGET_MS,
  );
  expect(evidence.median.longTasks, 'long tasks').toBe(0);
});
