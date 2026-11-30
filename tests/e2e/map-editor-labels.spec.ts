import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';

import { expect, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  backToMaps,
  canvasBox,
  createMap,
  createWorld,
  editorRoot,
  labelsOverlay,
  openMap,
  openMaps,
  patchSaveDialog,
  readDocument,
  restoreNativeDialogs,
  saveEvidence155,
  setRangeValue,
  toggleCartographyItem,
  waitForFeatureCount,
  waitForLabelCount,
  waitForSaveState,
} from './fixtures/maps-fixtures';

/**
 * E2E de etiquetas del editor (#155, §4).
 *
 * Cubre la edición en Propiedades, el overlay SVG con `textContent` (nunca
 * HTML), el toggle de sesión del menú Cartografía, la persistencia en
 * `document.label` y la exportación con el texto escapado. El ancla es un punto
 * dibujado con el ratón: así la posición en pantalla es la misma que la del
 * clic y no se depende de proyectar coordenadas sembradas.
 */

const editor = messages.maps.editor;
const LABEL_TEXT = '<Bahía & "norte">';

type Point = { readonly x: number; readonly y: number };

function at(
  box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  fractionX: number,
  fractionY: number,
): Point {
  return {
    x: box.x + box.width * fractionX,
    y: box.y + box.height * fractionY,
  };
}

async function createEditorMap(page: Page): Promise<void> {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await openMap(page);
}

async function drawAndSelectPoint(page: Page, position: Point): Promise<void> {
  await page.getByRole('button', { name: editor.toolbar.point }).click();
  await page.mouse.click(position.x, position.y);
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');

  await page.getByRole('button', { name: editor.toolbar.select }).click();
  await page.mouse.click(position.x, position.y);
  await expect(editorRoot(page)).toHaveAttribute('data-selection', 'feature');
}

async function editLabel(page: Page): Promise<void> {
  const text = page.getByLabel(editor.label.textLabel, { exact: true });

  await text.fill(LABEL_TEXT);
  await text.blur();

  await waitForLabelCount(page, 1);
  await waitForSaveState(page, 'saved');
}

test('etiqueta: crear, editar tamaño/color/halo, ocultar y persistir', async ({
  page,
}) => {
  await createEditorMap(page);

  const box = await canvasBox(page);

  await drawAndSelectPoint(page, at(box, 0.2, 0.8));
  await editLabel(page);

  const root = editorRoot(page);
  const overlay = labelsOverlay(page);
  const labelNode = overlay.locator('text');

  await expect(root).toHaveAttribute('data-labels', 'visible');
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveAttribute('aria-hidden', 'true');
  await expect(labelNode).toHaveCount(1);
  await expect(labelNode).toHaveText(LABEL_TEXT);
  // El texto vive como nodo de texto, no como HTML interpretado.
  expect(await labelNode.evaluate((node) => node.children.length)).toBe(0);

  // Tamaño: el slider agrupa la ráfaga y el halo se recalcula con el tamaño.
  await setRangeValue(
    page.getByLabel(editor.label.sizeLabel, { exact: true }),
    24,
  );
  await expect(labelNode).toHaveAttribute('font-size', '24');

  await page
    .getByLabel(editor.label.colorLabel, { exact: true })
    .selectOption('ochre');
  await expect(labelNode).toHaveAttribute('data-label-color', 'ochre');

  const strongHalos = await labelNode.getAttribute('stroke-width');

  await page.getByLabel(editor.label.haloLabel, { exact: true }).uncheck();

  await expect
    .poll(async () => labelNode.getAttribute('stroke-width'))
    .not.toBe(strongHalos);
  await waitForSaveState(page, 'saved');

  const saved = await readDocument(page);

  expect(saved?.features[0]?.label).toEqual({
    text: LABEL_TEXT,
    size: 24,
    color: 'ochre',
    halo: false,
  });

  await saveEvidence155(page, 'etiquetas-editor-claro');

  // El toggle es de sesión: no toca el documento.
  await toggleCartographyItem(page, editor.cartography.labels);
  await expect(root).toHaveAttribute('data-labels', 'hidden');
  await expect(overlay).toHaveCount(0);
  await expect(labelNode).toHaveCount(0);

  await toggleCartographyItem(page, editor.cartography.labels);
  await expect(root).toHaveAttribute('data-labels', 'visible');
  await expect(labelNode).toHaveCount(1);

  // Guardar y recargar: `document.label` sobrevive y el overlay se repinta.
  await backToMaps(page);
  await openMap(page);

  await waitForFeatureCount(page, 1);
  await waitForLabelCount(page, 1);

  const reopened = await readDocument(page);

  expect(reopened?.features[0]?.label).toEqual(saved?.features[0]?.label);

  await expect(labelsOverlay(page).locator('text')).toHaveText(LABEL_TEXT);
});

test('etiqueta: SVG con texto escapado y PNG con firma y dimensiones', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createEditorMap(page);

  const box = await canvasBox(page);

  await drawAndSelectPoint(page, at(box, 0.18, 0.78));
  await editLabel(page);

  // Ocultar en el lienzo no cambia la casilla del export: se decide aparte.
  await toggleCartographyItem(page, editor.cartography.labels);
  await expect(editorRoot(page)).toHaveAttribute('data-labels', 'hidden');

  const svgPath = join(userDataDir, 'qa-etiqueta');
  const pngPath = join(userDataDir, 'qa-etiqueta-png');

  try {
    await patchSaveDialog(electronApp, svgPath);
    await page.getByRole('button', { name: editor.toolbar.export }).click();

    const dialog = page.getByRole('dialog', { name: editor.export.title });

    await dialog.getByRole('radio', { name: 'SVG', exact: true }).check();
    await dialog
      .getByRole('checkbox', { name: editor.export.includeScale })
      .uncheck();
    await dialog
      .getByRole('checkbox', { name: editor.export.includeLegend })
      .uncheck();
    await expect(
      dialog.getByRole('checkbox', { name: editor.export.includeLabels }),
    ).toBeChecked();
    await dialog.getByRole('button', { name: editor.export.submit }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });

    const svg = await readFile(`${svgPath}.svg`, 'utf8');

    expect(svg).toContain('data-layer="labels"');
    expect(svg).toContain('&lt;Bahía &amp; &quot;norte&quot;&gt;');
    expect(svg).not.toContain('<Bahía');
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('<foreignObject');

    await patchSaveDialog(electronApp, pngPath);
    await page.getByRole('button', { name: editor.toolbar.export }).click();

    const pngDialog = page.getByRole('dialog', { name: editor.export.title });

    await pngDialog.getByRole('radio', { name: 'PNG', exact: true }).check();
    await pngDialog.getByRole('button', { name: editor.export.submit }).click();
    await expect(pngDialog).toHaveCount(0, { timeout: 30_000 });

    const png = await readFile(`${pngPath}.png`);

    expect([...png.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(1_920);
    expect(png.readUInt32BE(20)).toBeGreaterThan(0);
    expect(png.byteLength).toBeLessThan(32 * 1024 * 1024);
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});
