import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';
import type { MapFeature } from '../../src/shared/maps/document';

import { expect, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  buildEditorDocument,
  canvasBox,
  createMap,
  createWorld,
  dismissToasts,
  dragBy,
  editorRoot,
  featureList,
  featureOption,
  focusCanvas,
  layerRow,
  openMap,
  openMaps,
  patchOpenDialog,
  readDocument,
  restoreNativeDialogs,
  seedDocument,
  waitForFeatureCount,
  waitForSaveState,
} from './fixtures/maps-fixtures';

/**
 * E2E de `Multi*`, agujeros y multiselección (#155, §5 y §10.4).
 *
 * La importación aplana `Multi*` y los polígonos con agujeros se aceptan y
 * quedan en solo lectura; `GeometryCollection` se rechaza. La multiselección de
 * una sola capa se prueba con marquesina, lista y operaciones en lote. Las
 * desviaciones detectadas quedan como fallos esperados con su hallazgo (B1:
 * avisos de importación; B3: Shift+clic sobre otro punto).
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

async function shiftClickAt(
  page: Page,
  box: { readonly x: number; readonly y: number },
  position: Point,
): Promise<void> {
  await page.locator('.maplibregl-canvas').click({
    position: { x: position.x - box.x, y: position.y - box.y },
    modifiers: ['Shift'],
  });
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

function multiPointFile(): object {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Trío' },
        geometry: {
          type: 'MultiPoint',
          coordinates: [
            [-4, 2],
            [0, 4],
          ],
        },
      },
    ],
  };
}

function multiPolygonFile(): object {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'MultiPolygon',
          coordinates: [
            [
              [
                [-6, -4],
                [-2, -4],
                [-2, 0],
                [-6, -4],
              ],
            ],
            [
              [
                [2, 0],
                [6, 0],
                [6, 4],
                [2, 0],
              ],
            ],
          ],
        },
      },
    ],
  };
}

function holedPolygonFeature(): MapFeature {
  return {
    id: 'region-agujero',
    layerId: 'regions',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-10, -8],
          [10, -8],
          [10, 8],
          [-10, 8],
          [-10, -8],
        ],
        [
          [-2, -2],
          [2, -2],
          [2, 2],
          [-2, -2],
        ],
      ],
    },
    properties: { name: 'Anillo' },
  };
}

test('importar MultiPoint: se aplana en puntos individuales', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createEditorMap(page);

  const path = join(userDataDir, 'qa-multipoint.geojson');

  await writeFile(path, JSON.stringify(multiPointFile()), 'utf8');

  try {
    await patchOpenDialog(electronApp, path);
    await page.getByRole('button', { name: editor.toolbar.import }).click();

    await waitForFeatureCount(page, 2);
    await waitForSaveState(page, 'saved');

    await expect(
      page.getByText(editor.import.success('2 elementos', 'Lugares')),
    ).toBeVisible();

    const document = await readDocument(page);

    expect(document?.features).toHaveLength(2);
    expect(
      document?.features.every((feature) => feature.geometry.type === 'Point'),
    ).toBe(true);

    await dismissToasts(page);
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});

test('importar MultiPoint: aviso de aplanado', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createEditorMap(page);

  const path = join(userDataDir, 'qa-multipoint-warning.geojson');

  await writeFile(path, JSON.stringify(multiPointFile()), 'utf8');

  try {
    await patchOpenDialog(electronApp, path);
    await page.getByRole('button', { name: editor.toolbar.import }).click();

    await waitForFeatureCount(page, 2);
    await expect(page.getByText(/aplanad/i)).toBeVisible();
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});

test('importar MultiPolygon: se aplana en polígonos individuales', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createEditorMap(page);

  const path = join(userDataDir, 'qa-multipolygon.geojson');

  await writeFile(path, JSON.stringify(multiPolygonFile()), 'utf8');

  try {
    await layerRow(page, 'Regiones')
      .getByRole('button', { name: /^Capa / })
      .click();

    await patchOpenDialog(electronApp, path);
    await page.getByRole('button', { name: editor.toolbar.import }).click();

    await waitForFeatureCount(page, 2);
    await waitForSaveState(page, 'saved');

    await expect(
      page.getByText(editor.import.success('2 elementos', 'Regiones')),
    ).toBeVisible();
    await expect(
      page.getByText(editor.import.flattened('1 geometría múltiple')),
    ).toBeVisible();

    const document = await readDocument(page);

    expect(document?.features).toHaveLength(2);
    expect(
      document?.features.every(
        (feature) => feature.geometry.type === 'Polygon',
      ),
    ).toBe(true);

    await dismissToasts(page);
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});

test('agujeros: se muestran, se seleccionan y no se editan', async ({
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);

  const document = buildEditorDocument({
    features: [holedPolygonFeature()],
  });

  await seedDocument(page, { document });
  await openMap(page);

  const root = editorRoot(page);

  await waitForFeatureCount(page, 1);

  // La lista muestra la capa activa; el polígono vive en Regiones.
  await layerRow(page, 'Regiones')
    .getByRole('button', { name: /^Capa / })
    .click();

  const row = featureOption(page, 'region-agujero');

  await expect(row).toHaveAttribute('data-readonly', 'true');
  await expect(row).toHaveAttribute('aria-label', /Solo lectura/);

  await featureList(page).focus();
  await page.keyboard.press('Enter');

  await expect(root).toHaveAttribute('data-selection', 'feature');

  const properties = page.locator('#wc-map-editor-properties');

  await expect(
    properties.getByText(editor.properties.holesNotice),
  ).toBeVisible();
  await expect(row).toHaveAttribute('data-primary', 'true');

  // Sin asas ni arrastre: el arrastre en el centro no cambia la geometría.
  const box = await canvasBox(page);

  await dragBy(page, at(box, 0.5, 0.5), { dx: 120, dy: 40 });

  const afterDrag = await readDocument(page);

  expect(afterDrag?.features[0]?.geometry).toEqual(
    document.features[0]?.geometry,
  );

  // El nudge de teclado tampoco edita un polígono de solo lectura.
  await focusCanvas(page);
  await page.keyboard.press('ArrowRight');

  const afterNudge = await readDocument(page);

  expect(afterNudge?.features[0]?.geometry).toEqual(
    document.features[0]?.geometry,
  );
});

test('importar GeometryCollection: error con mensaje propio', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createEditorMap(page);

  const path = join(userDataDir, 'qa-collection.geojson');

  await writeFile(
    path,
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'GeometryCollection', geometries: [] },
        },
      ],
    }),
    'utf8',
  );

  try {
    await patchOpenDialog(electronApp, path);
    await page.getByRole('button', { name: editor.toolbar.import }).click();

    await expect(editorRoot(page)).toHaveAttribute(
      'data-import-status',
      'error',
    );
    await expect(page.getByText(/colección de geometrías/i)).toBeVisible();

    await dismissToasts(page);
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});

test('multiselección: Shift+arrastre selecciona varios', async ({ page }) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const first = at(box, 0.15, 0.8);
  const second = at(box, 0.5, 0.85);
  const third = at(box, 0.85, 0.2);

  await drawPoint(page, first);
  await drawPoint(page, second);
  await drawPoint(page, third);
  await waitForFeatureCount(page, 3);

  await page.getByRole('button', { name: editor.toolbar.select }).click();

  await page.keyboard.down('Shift');
  await page.mouse.move(at(box, 0.08, 0.12).x, at(box, 0.08, 0.12).y);
  await page.mouse.down();
  await page.mouse.move(at(box, 0.92, 0.95).x, at(box, 0.92, 0.95).y, {
    steps: 12,
  });
  await page.mouse.up();
  await page.keyboard.up('Shift');

  await expect(root).toHaveAttribute('data-multi-select', 'multi');
  await expect(root).toHaveAttribute('data-selection-count', '3');

  const saved = await readDocument(page);
  const ids = saved?.features.map((feature) => feature.id) ?? [];

  for (const id of ids) {
    await expect(featureOption(page, id)).toHaveAttribute(
      'aria-selected',
      'true',
    );
  }
});

test('multiselección: Shift+clic añade un elemento', async ({ page }) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const first = at(box, 0.15, 0.8);
  const second = at(box, 0.85, 0.2);

  await drawPoint(page, first);
  await drawPoint(page, second);
  await waitForFeatureCount(page, 2);

  const document = await readDocument(page);
  const ids = document?.features.map((feature) => feature.id) ?? [];

  expect(ids).toHaveLength(2);

  await page.getByRole('button', { name: editor.toolbar.select }).click();
  await page.mouse.click(first.x, first.y);
  await shiftClickAt(page, box, second);

  await expect(root).toHaveAttribute('data-multi-select', 'multi');
  await expect(root).toHaveAttribute('data-selection-count', '2');

  // La última añadida es la primaria; la primera sigue seleccionada.
  const [firstId, secondId] = ids;

  await expect(featureOption(page, firstId!)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(featureOption(page, secondId!)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(featureOption(page, secondId!)).toHaveAttribute(
    'data-primary',
    'true',
  );
  await expect(featureOption(page, firstId!)).not.toHaveAttribute(
    'data-primary',
    'true',
  );
});

test('multiselección: Shift+clic y duplicado/borrado en lote', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const first = at(box, 0.15, 0.8);
  const second = at(box, 0.85, 0.2);

  await drawPoint(page, first);
  await drawPoint(page, second);
  await waitForFeatureCount(page, 2);

  await page.getByRole('button', { name: editor.toolbar.select }).click();
  await page.mouse.click(first.x, first.y);
  await shiftClickAt(page, box, second);

  await expect(root).toHaveAttribute('data-selection-count', '2');

  // Duplicar en lote: cuatro elementos y las dos copias seleccionadas.
  await page
    .getByRole('button', {
      name: editor.properties.duplicateMany.other.replace('{count}', '2'),
    })
    .click();

  await waitForFeatureCount(page, 4);
  await waitForSaveState(page, 'saved');

  await expect(root).toHaveAttribute('data-multi-select', 'multi');
  await expect(root).toHaveAttribute('data-selection-count', '2');

  // Supr borra el lote seleccionado (las copias) y deja los originales.
  await page.keyboard.press('Delete');

  await waitForFeatureCount(page, 2);
  await waitForSaveState(page, 'saved');

  const remaining = await readDocument(page);

  expect(remaining?.features).toHaveLength(2);
});

test('multiselección: Supr borra el lote en un paso', async ({ page }) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const first = at(box, 0.15, 0.8);
  const second = at(box, 0.85, 0.2);

  await drawPoint(page, first);
  await drawPoint(page, second);
  await waitForFeatureCount(page, 2);

  await page.getByRole('button', { name: editor.toolbar.select }).click();
  await page.mouse.click(first.x, first.y);

  // La lista añade el segundo con Shift+Espacio (mecanismo verificado).
  const list = featureList(page);

  await list.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Space');

  await expect(root).toHaveAttribute('data-selection-count', '2');

  await page.keyboard.press('Delete');

  await waitForFeatureCount(page, 0);
  await waitForSaveState(page, 'saved');

  await expect(root).toHaveAttribute('data-selection', 'none');
  expect((await readDocument(page))?.features).toHaveLength(0);
});

test('multiselección: duplicar y mover en lote', async ({ page }) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const first = at(box, 0.15, 0.8);
  const second = at(box, 0.85, 0.2);

  await drawPoint(page, first);
  await drawPoint(page, second);
  await waitForFeatureCount(page, 2);

  const original = await readDocument(page);
  const originalIds = original?.features.map((feature) => feature.id) ?? [];

  await page.getByRole('button', { name: editor.toolbar.select }).click();
  await page.mouse.click(first.x, first.y);

  const list = featureList(page);

  await list.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Space');

  await expect(root).toHaveAttribute('data-selection-count', '2');

  // Duplicar en lote: cuatro elementos y las copias seleccionadas.
  await page
    .getByRole('button', {
      name: editor.properties.duplicateMany.other.replace('{count}', '2'),
    })
    .click();

  await waitForFeatureCount(page, 4);
  await waitForSaveState(page, 'saved');

  await expect(root).toHaveAttribute('data-multi-select', 'multi');
  await expect(root).toHaveAttribute('data-selection-count', '2');

  const duplicated = await readDocument(page);

  if (duplicated === null) {
    throw new Error('No se pudo leer el documento tras duplicar.');
  }

  const duplicatedIds = duplicated.features.map((feature) => feature.id);
  const copyIds = duplicatedIds.filter((id) => !originalIds.includes(id));

  expect(copyIds).toHaveLength(2);

  for (const id of copyIds) {
    await expect(featureOption(page, id)).toHaveAttribute(
      'aria-selected',
      'true',
    );
  }

  // Mover en lote: las dos copias se desplazan el mismo delta.
  const before = duplicated.features
    .filter((feature) => copyIds.includes(feature.id))
    .map((feature) => feature.geometry);

  await focusCanvas(page);
  await page.keyboard.press('ArrowRight');
  await waitForSaveState(page, 'dirty');
  await waitForSaveState(page, 'saved');

  const moved = await readDocument(page);
  const after = copyIds.map((id) => {
    const feature = moved?.features.find((entry) => entry.id === id);

    if (feature?.geometry.type !== 'Point') {
      throw new Error(`La copia ${id} no es un punto.`);
    }

    return feature.geometry;
  });

  expect(after[0]).not.toEqual(before[0]);
  expect(after[1]).not.toEqual(before[1]);

  if (before[0]?.type !== 'Point' || after[0]?.type !== 'Point') {
    throw new Error('Faltan las copias duplicadas.');
  }

  const firstDelta = {
    x: after[0].coordinates[0] - before[0].coordinates[0],
    y: after[0].coordinates[1] - before[0].coordinates[1],
  };
  const secondBefore = before[1];
  const secondAfter = after[1];

  if (secondBefore?.type !== 'Point' || secondAfter?.type !== 'Point') {
    throw new Error('Falta la segunda copia.');
  }

  expect(secondAfter.coordinates[0] - secondBefore.coordinates[0]).toBeCloseTo(
    firstDelta.x,
    9,
  );
  expect(secondAfter.coordinates[1] - secondBefore.coordinates[1]).toBeCloseTo(
    firstDelta.y,
    9,
  );
});
