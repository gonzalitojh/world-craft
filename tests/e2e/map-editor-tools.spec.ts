import type { Page } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';

import { expect, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  canvasBox,
  createMap,
  createWorld,
  editorRoot,
  layerRow,
  openMap,
  openMaps,
  readDocument,
  readRevision,
  saveEvidence155,
  toggleCartographyItem,
  waitForFeatureCount,
  waitForSaveState,
} from './fixtures/maps-fixtures';

/**
 * E2E de las herramientas avanzadas del editor (#155, §5 y §6).
 *
 * Medir es efímera y se lee en la barra de estado; el ajuste (`A`) se prueba
 * con una línea que empieza sobre un vértice existente; escala y leyenda son
 * overlays de sesión con su toggle en el menú Cartografía.
 *
 * Limitación declarada: el indicador de ajuste solo existe mientras Terra Draw
 * procesa el puntero; las guías de alineación dependen de que haya una segunda
 * arista alineada y no se dan por garantizadas en esta prueba.
 */

const editor = messages.maps.editor;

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

async function drawPoint(page: Page, position: Point): Promise<void> {
  await page.getByRole('button', { name: editor.toolbar.point }).click();
  await page.mouse.click(position.x, position.y);
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');
}

function statusbar(page: Page) {
  return page.locator('.wc-map-editor__tool-state');
}

test('medir: M activa, lecturas en la barra de estado, Intro termina y Esc limpia', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const revision = await readRevision(page);

  await page.keyboard.press('m');
  await expect(root).toHaveAttribute('data-active-tool', 'measure');
  await expect(root).toHaveAttribute('data-measure', 'idle');

  // Dos clics: la herramienta no toca el documento, solo el overlay efímero.
  // Se pincha fuera de la placa de vacío, que ocupa el centro del lienzo.
  await page.mouse.click(at(box, 0.12, 0.8).x, at(box, 0.12, 0.8).y);
  await expect(root).toHaveAttribute('data-measure', 'drawing');

  await page.mouse.click(at(box, 0.88, 0.2).x, at(box, 0.88, 0.2).y);

  await expect(statusbar(page)).toContainText(editor.measure.tool);
  await expect(statusbar(page)).toContainText('2 puntos');
  await expect(statusbar(page)).toContainText(/(\d+[.,]?\d*)\s(km|m)/);
  await expect(root).toHaveAttribute('data-feature-count', '0');

  // `Intro` termina y deja la lectura final.
  await page.keyboard.press('Enter');
  await expect(root).toHaveAttribute('data-measure', 'done');
  await expect(statusbar(page)).toContainText(
    editor.measure.readout(editor.measure.distance, ''),
  );

  // `Esc` limpia la medida sin historial ni cambio del documento.
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-measure', 'idle');
  await expect(statusbar(page)).not.toContainText(editor.measure.distance);

  expect((await readDocument(page))?.features).toHaveLength(0);
  expect(await readRevision(page)).toBe(revision);

  // Sin puntos, la lectura no aparece y `Esc` tampoco rompe nada.
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-measure', 'idle');
});

test('ajuste: A alterna y el primer vértice de una línea se pega al punto', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const anchor = at(box, 0.15, 0.8);

  await drawPoint(page, anchor);

  const before = await readDocument(page);
  const point = before?.features[0];

  expect(point?.geometry.type).toBe('Point');

  const anchorCoordinates =
    point?.geometry.type === 'Point' ? point.geometry.coordinates : null;

  // `A` alterna el ajuste y lo anuncia.
  await page.keyboard.press('a');
  await expect(root).toHaveAttribute('data-snap', 'off');
  await expect(page.locator('#wc-map-editor-announcer')).toHaveText(
    editor.cartography.announcedSnapOff,
  );

  await page.keyboard.press('a');
  await expect(root).toHaveAttribute('data-snap', 'on');
  await expect(page.locator('#wc-map-editor-announcer')).toHaveText(
    editor.cartography.announcedSnapOn,
  );

  // La línea empieza exactamente sobre el punto: Terra Draw muestra el
  // indicador de ajuste y el vértice se pega dentro de la tolerancia de 8 px.
  await layerRow(page, 'Caminos')
    .getByRole('button', { name: /^Capa / })
    .click();
  await page.getByRole('button', { name: editor.toolbar.line }).click();

  await page.mouse.move(anchor.x, anchor.y);
  await expect(page.locator('.wc-map-editor__snap')).toBeVisible();
  await expect(root).toHaveAttribute('data-snap', 'on');

  await page.mouse.click(anchor.x, anchor.y);
  await page.mouse.click(anchor.x + 120, anchor.y - 60);
  await page.keyboard.press('Enter');

  await waitForFeatureCount(page, 2);
  await waitForSaveState(page, 'saved');

  const after = await readDocument(page);
  const line = after?.features.find(
    (feature) => feature.geometry.type === 'LineString',
  );

  expect(line?.geometry.type).toBe('LineString');

  if (line?.geometry.type !== 'LineString' || anchorCoordinates === null) {
    throw new Error('Falta la línea o el punto de anclaje.');
  }

  const [start] = line.geometry.coordinates;

  expect(start?.[0]).toBeCloseTo(anchorCoordinates[0], 6);
  expect(start?.[1]).toBeCloseTo(anchorCoordinates[1], 6);

  await saveEvidence155(page, 'herramientas-ajuste');
});

test('escala y leyenda: toggles del menú Cartografía con placa y recuento', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);

  await drawPoint(page, at(box, 0.2, 0.8));

  await toggleCartographyItem(page, editor.cartography.scale);
  await expect(root).toHaveAttribute('data-scale', 'on');

  const scale = page.locator('.wc-map-editor__scale-bar');

  await expect(scale).toBeVisible();
  await expect(scale).toHaveAttribute('role', 'img');
  await expect(scale).toContainText(/(\d+[.,]?\d*)\s(km|m)/);

  await toggleCartographyItem(page, editor.cartography.legend);
  await expect(root).toHaveAttribute('data-legend', 'on');

  const legend = page.locator('.wc-map-editor__legend');

  await expect(legend).toBeVisible();
  await expect(legend).toHaveAttribute('role', 'group');
  await expect(
    legend.getByText(editor.legend.title, { exact: true }),
  ).toBeVisible();
  await expect(legend.locator('.wc-map-editor__legend-row')).toHaveCount(1);
  await expect(legend).toContainText('Lugares');
  await expect(legend).toContainText(editor.style.roles.prussian);
  await expect(legend).toContainText('1 elemento');

  await saveEvidence155(page, 'herramientas-escala-leyenda');

  // Los dos toggles se apagan y sus placas desaparecen.
  await toggleCartographyItem(page, editor.cartography.scale);
  await toggleCartographyItem(page, editor.cartography.legend);

  await expect(root).toHaveAttribute('data-scale', 'off');
  await expect(root).toHaveAttribute('data-legend', 'off');
  await expect(scale).toHaveCount(0);
  await expect(legend).toHaveCount(0);
});
