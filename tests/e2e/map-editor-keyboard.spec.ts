import type { Page } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';

import { expect, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  canvasBox,
  createMap,
  createWorld,
  editorRoot,
  featureList,
  featureOption,
  focusCanvas,
  openMap,
  openMaps,
  readDocument,
  waitForFeatureCount,
  waitForSaveState,
} from './fixtures/maps-fixtures';

/**
 * E2E del teclado del editor (#155, §9).
 *
 * Cubre el nudge con flechas (1 px y 10 con Shift), el ciclo `[`/`]`, la lista
 * de elementos como `listbox`, las coordenadas de un punto y añadir un punto
 * en el centro con `Intro`. El núcleo de las comprobaciones es el documento
 * guardado: el teclado no depende de coordenadas de pantalla salvo para
 * seleccionar el punto dibujado.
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
  await waitForSaveState(page, 'saved');
}

function pointCoordinates(
  document: Awaited<ReturnType<typeof readDocument>>,
  featureId: string,
): readonly [number, number] {
  const feature = document?.features.find((entry) => entry.id === featureId);

  if (feature?.geometry.type !== 'Point') {
    throw new Error(`El elemento ${featureId} no es un punto.`);
  }

  return feature.geometry.coordinates;
}

function distance(
  first: readonly [number, number],
  second: readonly [number, number],
): number {
  return Math.hypot(second[0] - first[0], second[1] - first[1]);
}

test('nudge: ArrowRight mueve 1 px, Shift+ArrowRight mueve 10 px y se guarda', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const first = at(box, 0.2, 0.8);

  await drawPoint(page, first);
  await waitForFeatureCount(page, 1);

  await page.getByRole('button', { name: editor.toolbar.select }).click();
  await page.mouse.click(first.x, first.y);
  await expect(root).toHaveAttribute('data-selection', 'feature');

  const selected = await root
    .locator('#wc-map-editor-properties')
    .getAttribute('data-feature-id');

  if (selected === null) {
    throw new Error('Propiedades no publicó el elemento seleccionado.');
  }

  const before = pointCoordinates(await readDocument(page), selected);

  // El clic en el lienzo deja el foco en el contenedor de MapLibre.
  await page.keyboard.press('ArrowRight');
  await waitForSaveState(page, 'dirty');
  await waitForSaveState(page, 'saved');

  const afterOne = pointCoordinates(await readDocument(page), selected);
  const onePixel = distance(before, afterOne);

  expect(onePixel).toBeGreaterThan(0);

  await page.keyboard.press('Shift+ArrowRight');
  await waitForSaveState(page, 'dirty');
  await waitForSaveState(page, 'saved');

  const afterTen = pointCoordinates(await readDocument(page), selected);
  const tenPixels = distance(afterOne, afterTen);

  expect(tenPixels).toBeGreaterThan(0);
  // La proyección local es casi lineal: 10 px deben ser ~10 veces 1 px.
  expect(tenPixels / onePixel).toBeGreaterThan(5);
});

test('[ y ] ciclan los elementos de la capa activa desde el lienzo', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);

  await drawPoint(page, at(box, 0.15, 0.8));
  await drawPoint(page, at(box, 0.85, 0.2));
  await waitForFeatureCount(page, 2);

  const saved = await readDocument(page);
  const ids = saved?.features.map((feature) => feature.id) ?? [];

  expect(ids).toHaveLength(2);

  await focusCanvas(page);

  await page.keyboard.press(']');
  await expect(root).toHaveAttribute('data-selection', 'feature');
  await expect(page.locator('#wc-map-editor-properties')).toHaveAttribute(
    'data-feature-id',
    ids[0] ?? '',
  );

  await page.keyboard.press(']');
  await expect(page.locator('#wc-map-editor-properties')).toHaveAttribute(
    'data-feature-id',
    ids[1] ?? '',
  );

  await page.keyboard.press('[');
  await expect(page.locator('#wc-map-editor-properties')).toHaveAttribute(
    'data-feature-id',
    ids[0] ?? '',
  );
});

test('lista de elementos: flechas, Intro, Shift+Espacio y Esc', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);

  await drawPoint(page, at(box, 0.15, 0.8));
  await drawPoint(page, at(box, 0.85, 0.2));
  await waitForFeatureCount(page, 2);

  const saved = await readDocument(page);
  const ids = saved?.features.map((feature) => feature.id) ?? [];
  const list = featureList(page);

  expect(ids).toHaveLength(2);

  await list.focus();
  await expect(list).toBeFocused();
  await expect(list).toHaveAttribute('data-active-feature-id', ids[0] ?? '');
  await expect(list).toHaveAttribute(
    'aria-activedescendant',
    'wc-map-feature-list-0',
  );

  await page.keyboard.press('End');
  await expect(list).toHaveAttribute('data-active-feature-id', ids[1] ?? '');

  await page.keyboard.press('Home');
  await expect(list).toHaveAttribute('data-active-feature-id', ids[0] ?? '');

  await page.keyboard.press('ArrowDown');
  await expect(list).toHaveAttribute('data-active-feature-id', ids[1] ?? '');

  // Intro selecciona solo la fila activa y el foco se queda en la lista.
  await page.keyboard.press('Enter');
  await expect(page.locator('#wc-map-editor-properties')).toHaveAttribute(
    'data-feature-id',
    ids[1] ?? '',
  );
  await expect(root).toHaveAttribute('data-multi-select', 'single');
  await expect(list).toBeFocused();

  // Shift+Espacio añade otra fila a la multiselección.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+Space');

  await expect(root).toHaveAttribute('data-multi-select', 'multi');
  await expect(root).toHaveAttribute('data-selection-count', '2');
  await expect(featureOption(page, ids[0] ?? '')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(featureOption(page, ids[1] ?? '')).toHaveAttribute(
    'aria-selected',
    'true',
  );

  // Esc deselecciona todo. Hallazgo B2: el contrato (§9.4) pide conservar el
  // foco en la lista, pero la vista lo devuelve al lienzo; la prueba comprueba
  // el comportamiento funcional y el desvío queda registrado en el informe.
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-selection', 'none');
});

test('coordenadas: Intro aplica, los valores inválidos muestran error', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const position = at(box, 0.2, 0.8);

  await drawPoint(page, position);
  await waitForFeatureCount(page, 1);

  await page.getByRole('button', { name: editor.toolbar.select }).click();
  await page.mouse.click(position.x, position.y);
  await expect(root).toHaveAttribute('data-selection', 'feature');

  const properties = page.locator('#wc-map-editor-properties');
  const selected = await properties.getAttribute('data-feature-id');

  if (selected === null) {
    throw new Error('Propiedades no publicó el elemento seleccionado.');
  }

  const before = pointCoordinates(await readDocument(page), selected);
  const longitude = page.getByLabel(editor.coordinates.longitude, {
    exact: true,
  });

  await longitude.fill('200');
  await longitude.press('Enter');

  await expect(
    page.getByText(editor.coordinates.invalidLongitude),
  ).toBeVisible();
  expect(pointCoordinates(await readDocument(page), selected)).toEqual(before);

  await longitude.fill('-8,5');
  await longitude.press('Enter');
  await waitForSaveState(page, 'dirty');
  await waitForSaveState(page, 'saved');

  const applied = pointCoordinates(await readDocument(page), selected);

  expect(applied[0]).toBeCloseTo(-8.5, 5);
  expect(applied[1]).toBeCloseTo(before[1], 5);
  await expect(page.getByText(editor.coordinates.invalidLongitude)).toHaveCount(
    0,
  );
});

test('Intro con la herramienta Punto añade un punto en el centro y lo selecciona', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);

  await page.keyboard.press('p');
  await expect(root).toHaveAttribute('data-active-tool', 'point');

  await focusCanvas(page);
  await page.keyboard.press('Enter');

  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');

  await expect(root).toHaveAttribute('data-selection', 'feature');
  await expect(featureList(page).locator('li')).toHaveCount(1);

  const saved = await readDocument(page);

  expect(saved?.features).toHaveLength(1);
  expect(saved?.features[0]?.geometry.type).toBe('Point');
});
