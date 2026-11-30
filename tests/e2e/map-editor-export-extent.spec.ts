import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';
import type { MapFeature } from '../../src/shared/maps/document';

import { expect, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  buildEditorDocument,
  buildMapLabel,
  createMap,
  createWorld,
  layerRow,
  openMap,
  openMaps,
  patchSaveDialog,
  restoreNativeDialogs,
  saveEvidence155,
  seedDocument,
  waitForFeatureCount,
  waitForSaveState,
  withMapLabel,
} from './fixtures/maps-fixtures';

/**
 * E2E de exportación a extensión completa (#155, §10).
 *
 * Siembra tres puntos etiquetados muy separados y una región. Tras acercar el
 * lienzo, el encuadre actual deja fuera los extremos; la extensión completa los
 * reencuadra. Las capas ocultas no se exportan (D-155-11) y las casillas de
 * etiquetas, escala y leyenda solo están activas en SVG/PNG.
 */

const editor = messages.maps.editor;

interface ExportOptions {
  readonly extent?: 'current' | 'full';
  readonly labels?: boolean;
  readonly scale?: boolean;
  readonly legend?: boolean;
}

function buildExtentDocument() {
  const features: MapFeature[] = [
    withMapLabel(
      {
        id: 'point-west',
        layerId: 'places',
        geometry: { type: 'Point', coordinates: [-60, -20] },
        properties: { name: 'Oeste' },
      },
      buildMapLabel('Oeste'),
    ),
    withMapLabel(
      {
        id: 'point-center',
        layerId: 'places',
        geometry: { type: 'Point', coordinates: [0, 10] },
        properties: { name: 'Centro' },
      },
      buildMapLabel('Centro'),
    ),
    withMapLabel(
      {
        id: 'point-east',
        layerId: 'places',
        geometry: { type: 'Point', coordinates: [60, 20] },
        properties: { name: 'Este' },
      },
      buildMapLabel('Este'),
    ),
    {
      id: 'region-south',
      layerId: 'regions',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-15, -30],
            [15, -30],
            [15, -22],
            [-15, -22],
            [-15, -30],
          ],
        ],
      },
      properties: { name: 'Delta' },
    },
  ];

  return buildEditorDocument({ features });
}

async function createSeededMap(page: Page): Promise<void> {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedDocument(page, { document: buildExtentDocument() });
  await openMap(page);
  await waitForFeatureCount(page, 4);
}

async function exportAs(
  page: Page,
  format: 'GeoJSON' | 'SVG' | 'PNG',
  options: ExportOptions = {},
): Promise<void> {
  await page.getByRole('button', { name: editor.toolbar.export }).click();

  const dialog = page.getByRole('dialog', { name: editor.export.title });

  await dialog.getByRole('radio', { name: format, exact: true }).check();

  if (options.extent !== undefined) {
    await dialog
      .getByRole('radio', {
        name:
          options.extent === 'full'
            ? editor.export.extent.full.label
            : editor.export.extent.current.label,
        exact: true,
      })
      .check();
  }

  for (const [key, label] of [
    ['labels', editor.export.includeLabels],
    ['scale', editor.export.includeScale],
    ['legend', editor.export.includeLegend],
  ] as const) {
    const value = options[key];

    if (value === undefined) {
      continue;
    }

    const checkbox = dialog.getByRole('checkbox', { name: label });

    if (value) {
      await checkbox.check();
    } else {
      await checkbox.uncheck();
    }
  }

  await dialog.getByRole('button', { name: editor.export.submit }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
}

interface SvgCircle {
  readonly x: number;
  readonly y: number;
}

function svgSize(svg: string): {
  readonly width: number;
  readonly height: number;
} {
  const match = /<svg[^>]*width="(\d+)" height="(\d+)"/u.exec(svg);

  if (match === null) {
    throw new Error('El SVG no declara ancho y alto.');
  }

  return { width: Number(match[1]), height: Number(match[2]) };
}

function svgCircles(svg: string): readonly SvgCircle[] {
  return [...svg.matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)"/gu)].map(
    (match) => ({ x: Number(match[1]), y: Number(match[2]) }),
  );
}

function svgTextCount(svg: string): number {
  return (svg.match(/<text /gu) ?? []).length;
}

async function zoomIn(page: Page, times: number): Promise<void> {
  const button = page.getByRole('button', { name: editor.toolbar.zoomIn });

  for (let index = 0; index < times; index += 1) {
    await button.click();
  }

  // `zoomIn` anima 160 ms; se espera a que la cámara termine antes de capturar
  // el encuadre actual. No es una espera de red ni de guardado.
  await page.waitForTimeout(250);
}

function dialogContent(dialog: Locator) {
  return dialog.locator('[data-export-extent]');
}

test('extensión: el encuadre actual recorta y la completa reencuadra el contenido', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createSeededMap(page);
  await zoomIn(page, 4);

  const currentPath = join(userDataDir, 'qa-extent-current');
  const fullPath = join(userDataDir, 'qa-extent-full');

  try {
    await patchSaveDialog(electronApp, currentPath);
    await exportAs(page, 'SVG', {
      extent: 'current',
      labels: true,
      scale: false,
      legend: false,
    });

    await patchSaveDialog(electronApp, fullPath);
    await exportAs(page, 'SVG', {
      extent: 'full',
      labels: true,
      scale: false,
      legend: false,
    });

    const current = await readFile(`${currentPath}.svg`, 'utf8');
    const full = await readFile(`${fullPath}.svg`, 'utf8');

    const currentSize = svgSize(current);
    const fullSize = svgSize(full);

    expect(current).not.toBe(full);
    expect(fullSize).toEqual(currentSize);

    const currentCircles = svgCircles(current);
    const fullCircles = svgCircles(full);

    expect(currentCircles).toHaveLength(3);
    expect(fullCircles).toHaveLength(3);

    // El encuadre actual deja al menos un punto fuera del viewport.
    expect(
      currentCircles.some(
        (circle) =>
          circle.x < 0 ||
          circle.y < 0 ||
          circle.x > currentSize.width ||
          circle.y > currentSize.height,
      ),
    ).toBe(true);

    // La extensión completa coloca todos los puntos dentro con su margen.
    for (const circle of fullCircles) {
      expect(circle.x).toBeGreaterThanOrEqual(0);
      expect(circle.y).toBeGreaterThanOrEqual(0);
      expect(circle.x).toBeLessThanOrEqual(fullSize.width);
      expect(circle.y).toBeLessThanOrEqual(fullSize.height);
    }

    // Las etiquetas se recortan por ancla: el encuadre actual pierde las de los
    // extremos y la extensión completa las recupera.
    const currentLabels = svgTextCount(current);
    const fullLabels = svgTextCount(full);

    expect(fullLabels).toBe(3);
    expect(currentLabels).toBeLessThan(fullLabels);
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});

test('extensión completa: las capas ocultas no se exportan (D-155-11)', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createSeededMap(page);

  await layerRow(page, 'Lugares')
    .getByRole('button', { name: editor.layers.hideNamed('Lugares') })
    .click();
  await waitForSaveState(page, 'saved');

  const path = join(userDataDir, 'qa-extent-hidden');

  try {
    await patchSaveDialog(electronApp, path);
    await exportAs(page, 'SVG', {
      extent: 'full',
      labels: true,
      scale: false,
      legend: false,
    });

    const svg = await readFile(`${path}.svg`, 'utf8');

    expect(svg).not.toContain('data-layer-id="places"');
    expect(svg).not.toContain('data-layer="labels"');
    expect(svgCircles(svg)).toHaveLength(0);
    expect(svg).toContain('data-layer-id="regions"');
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});

test('casillas: GeoJSON deshabilita extensión, etiquetas, escala y leyenda', async ({
  page,
}) => {
  await createSeededMap(page);

  await page.getByRole('button', { name: editor.toolbar.export }).click();

  const dialog = page.getByRole('dialog', { name: editor.export.title });
  const content = dialogContent(dialog);

  await expect(content).toHaveAttribute('data-export-extent', 'current');

  await dialog.getByRole('radio', { name: 'GeoJSON', exact: true }).check();

  await expect(
    dialog.getByRole('radio', { name: editor.export.extent.full.label }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole('checkbox', { name: editor.export.includeLabels }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole('checkbox', { name: editor.export.includeScale }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole('checkbox', { name: editor.export.includeLegend }),
  ).toBeDisabled();
  await expect(dialog.getByText(editor.export.geojsonNoExtent)).toBeVisible();
  await expect(
    dialog.getByText(editor.export.geojsonNoOptions).first(),
  ).toBeVisible();

  // Al volver a SVG las casillas se reactivan; el encuadre se elige aparte.
  await dialog.getByRole('radio', { name: 'SVG', exact: true }).check();
  await dialog
    .getByRole('radio', { name: editor.export.extent.full.label })
    .check();

  await expect(content).toHaveAttribute('data-export-extent', 'full');
  await expect(
    dialog.getByRole('checkbox', { name: editor.export.includeLabels }),
  ).toBeEnabled();
  await expect(
    dialog.getByRole('checkbox', { name: editor.export.includeScale }),
  ).toBeEnabled();
  await expect(
    dialog.getByRole('checkbox', { name: editor.export.includeLegend }),
  ).toBeEnabled();

  await dialog.getByRole('button', { name: editor.export.cancel }).click();
});

test('SVG con escala y leyenda, y PNG a extensión completa', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createSeededMap(page);

  const svgPath = join(userDataDir, 'qa-extent-overlays');
  const pngPath = join(userDataDir, 'qa-extent-png');

  try {
    await patchSaveDialog(electronApp, svgPath);
    await exportAs(page, 'SVG', {
      extent: 'full',
      labels: true,
      scale: true,
      legend: true,
    });

    const svg = await readFile(`${svgPath}.svg`, 'utf8');

    expect(svg).toContain('data-layer="labels"');
    expect(svg).toContain('data-layer="scale-bar"');
    expect(svg).toContain('data-layer="legend"');
    await expect(
      page.getByText(/Mapa exportado como «qa-extent-overlays\.svg»/u),
    ).toBeVisible();

    await saveEvidence155(page, 'export-extent-svg');

    await patchSaveDialog(electronApp, pngPath);
    await exportAs(page, 'PNG', { extent: 'full' });

    const png = await readFile(`${pngPath}.png`);
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);

    expect([...png.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(width).toBeGreaterThanOrEqual(1_920);
    expect(width).toBeLessThanOrEqual(4_096);
    expect(height).toBeGreaterThan(0);
    expect(height).toBeLessThanOrEqual(2_304);
    expect(png.byteLength).toBeLessThan(32 * 1024 * 1024);
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});
