import type { Page } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';

import { expect, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  canvasBox,
  createMap,
  createWorld,
  editorRoot,
  expectAxeClean,
  expectNoOverflow,
  focusCanvas,
  layerRow,
  openMap,
  openMaps,
  readDocument,
  readRevision,
  saveEvidence155,
  setTheme,
  setViewport,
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

function boxesOverlap(
  first: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  second: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
): boolean {
  return (
    first.x < second.x + second.width &&
    second.x < first.x + first.width &&
    first.y < second.y + second.height &&
    second.y < first.y + first.height
  );
}

test('medir: modos distancia y área, teclado, lectura y limpieza', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const revision = await readRevision(page);
  const modeGroup = page.getByRole('radiogroup', {
    name: editor.measure.modeGroup,
  });
  const distanceOption = page.getByRole('radio', {
    name: editor.measure.distance,
  });
  const areaOption = page.getByRole('radio', { name: editor.measure.area });
  const announcer = page.locator('#wc-map-editor-announcer');

  await page.keyboard.press('m');
  await expect(root).toHaveAttribute('data-active-tool', 'measure');
  await expect(root).toHaveAttribute('data-measure', 'idle');
  await expect(root).toHaveAttribute('data-measure-mode', 'distance');
  await expect(modeGroup).toHaveAttribute('data-measure-mode-selector', 'true');
  await expect(distanceOption).toHaveAttribute('aria-checked', 'true');
  await expect(areaOption).toHaveAttribute('aria-checked', 'false');
  await expect(announcer).toHaveText(editor.measure.announcedOnDistance);
  await expect(statusbar(page)).toContainText(editor.measure.emptyHint);

  // Dos clics: distancia correcta sin tocar el documento.
  // Se pincha fuera de la placa de vacío, que ocupa el centro del lienzo.
  await page.mouse.click(at(box, 0.12, 0.8).x, at(box, 0.12, 0.8).y);
  await expect(root).toHaveAttribute('data-measure', 'drawing');

  await page.mouse.click(at(box, 0.88, 0.2).x, at(box, 0.88, 0.2).y);

  await expect(statusbar(page)).toContainText(editor.measure.tool);
  await expect(statusbar(page)).toContainText('2 puntos');
  await expect(statusbar(page)).toContainText(/(\d+[.,]?\d*)\s(km|m)/);
  await expect(statusbar(page)).not.toContainText(editor.measure.area);
  await expect(root).toHaveAttribute('data-feature-count', '0');

  // Un tercer punto sigue en distancia: no cierra ni muestra área.
  await page.mouse.click(at(box, 0.5, 0.15).x, at(box, 0.5, 0.15).y);
  await expect(statusbar(page)).toContainText('3 puntos');
  await expect(statusbar(page)).toContainText(/(\d+[.,]?\d*)\s(km|m)/);
  await expect(statusbar(page)).not.toContainText(editor.measure.area);
  await expect(root).toHaveAttribute('data-measure', 'drawing');
  await expect(root).toHaveAttribute('data-measure-mode', 'distance');

  // El selector conserva los puntos al cambiar a área con el teclado.
  await distanceOption.focus();
  await page.keyboard.press('ArrowRight');
  await expect(root).toHaveAttribute('data-measure-mode', 'area');
  await expect(areaOption).toHaveAttribute('aria-checked', 'true');
  await expect(distanceOption).toHaveAttribute('aria-checked', 'false');
  await expect(statusbar(page)).toContainText('3 puntos');
  await expect(statusbar(page)).toContainText(/(\d+[.,]?\d*)\s(ha|m²|km²)/);
  await expect(statusbar(page)).not.toContainText(
    editor.measure.readout(editor.measure.distance, ''),
  );

  // `Intro` con el foco en el lienzo termina y anuncia área y perímetro.
  await focusCanvas(page);
  await page.keyboard.press('Enter');
  await expect(root).toHaveAttribute('data-measure', 'done');
  await expect(announcer).toContainText('Área terminada');
  await expect(announcer).toContainText(editor.measure.perimeter.toLowerCase());
  await expect(statusbar(page)).toContainText(
    editor.measure.readout(editor.measure.area, ''),
  );
  await expect(statusbar(page)).toContainText(
    editor.measure.readout(editor.measure.perimeter, ''),
  );

  // `Esc` limpia sin salir de Medir: el selector sigue visible en área.
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-measure', 'idle');
  await expect(root).toHaveAttribute('data-active-tool', 'measure');
  await expect(modeGroup).toBeVisible();
  await expect(areaOption).toHaveAttribute('aria-checked', 'true');
  await expect(statusbar(page)).toContainText(editor.measure.emptyHint);
  await expect(statusbar(page)).not.toContainText(
    editor.measure.readout(editor.measure.area, ''),
  );

  expect((await readDocument(page))?.features).toHaveLength(0);
  expect(await readRevision(page)).toBe(revision);

  // Guardas de `Intro` por modo: área con menos de tres y distancia con uno.
  await page.mouse.click(at(box, 0.2, 0.8).x, at(box, 0.2, 0.8).y);
  await focusCanvas(page);
  await page.keyboard.press('Enter');
  await expect(announcer).toHaveText(editor.measure.areaNeedsThree);
  await expect(root).toHaveAttribute('data-measure', 'drawing');
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-measure', 'idle');

  await distanceOption.focus();
  await page.keyboard.press('Home');
  await expect(root).toHaveAttribute('data-measure-mode', 'distance');
  await page.mouse.click(at(box, 0.2, 0.8).x, at(box, 0.2, 0.8).y);
  await focusCanvas(page);
  await page.keyboard.press('Enter');
  await expect(announcer).toHaveText(editor.measure.distanceNeedsTwo);
  await expect(root).toHaveAttribute('data-measure', 'drawing');
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-measure', 'idle');

  // Sin puntos, `Intro` no hace nada y la herramienta sigue activa.
  await page.keyboard.press('Enter');
  await expect(root).toHaveAttribute('data-measure', 'idle');
  await expect(root).toHaveAttribute('data-active-tool', 'measure');

  expect((await readDocument(page))?.features).toHaveLength(0);
  expect(await readRevision(page)).toBe(revision);

  // Sin puntos, la lectura no aparece y `Esc` tampoco rompe nada.
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-measure', 'idle');
});

test('medir: selector sin desbordar a 1024/1280/1600 en Claro y Oscuro con axe', async ({
  page,
  electronApp,
}) => {
  await createEditorMap(page);
  await page.keyboard.press('m');

  const root = editorRoot(page);
  const modeGroup = page.getByRole('radiogroup', {
    name: editor.measure.modeGroup,
  });

  await expect(root).toHaveAttribute('data-measure-mode', 'distance');

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);

    for (const [width, height] of [
      [1024, 700],
      [1280, 800],
      [1600, 900],
    ] as const) {
      await setViewport(electronApp, page, width, height);
      await expect(modeGroup).toBeVisible();
      await expectNoOverflow(page);
      await expectAxeClean(page, `medir ${theme} ${width}`);
    }
  }

  // Peor caso del contrato §1.5: área terminada con perímetro a 1024 y 1280.
  // Se mide una sola vez y se comprueba la matriz de anchos sin repetir temas.
  await setTheme(page, 'light');
  await setViewport(electronApp, page, 1024, 700);

  const areaBox = await canvasBox(page);

  for (const [fractionX, fractionY] of [
    [0.12, 0.8],
    [0.88, 0.2],
    [0.5, 0.15],
  ] as const) {
    const point = at(areaBox, fractionX, fractionY);

    await page.mouse.click(point.x, point.y);
  }

  await page.getByRole('radio', { name: editor.measure.distance }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(root).toHaveAttribute('data-measure-mode', 'area');
  await focusCanvas(page);
  await page.keyboard.press('Enter');
  await expect(root).toHaveAttribute('data-measure', 'done');
  await expect(statusbar(page)).toContainText(
    editor.measure.readout(editor.measure.perimeter, ''),
  );

  for (const [width, height] of [
    [1024, 700],
    [1280, 800],
  ] as const) {
    await setViewport(electronApp, page, width, height);
    await expectNoOverflow(page);

    const selectorBox = await modeGroup.boundingBox();
    const readoutBox = await statusbar(page).boundingBox();
    const saveBox = await page.locator('.wc-map-editor__save').boundingBox();

    if (selectorBox === null || readoutBox === null || saveBox === null) {
      throw new Error(`Falta una caja de la barra a ${width}×${height}.`);
    }

    expect(
      boxesOverlap(selectorBox, readoutBox),
      `selector y lectura se solapan a ${width}×${height}`,
    ).toBe(false);
    expect(
      boxesOverlap(selectorBox, saveBox),
      `selector y guardado se solapan a ${width}×${height}`,
    ).toBe(false);
    expect(
      boxesOverlap(readoutBox, saveBox),
      `lectura y guardado se solapan a ${width}×${height}`,
    ).toBe(false);
  }

  // Chromium no expone el anillo de `:focus-visible` de forma estable en E2E;
  // se comprueba el foco real: la opción marcada es el tab stop del grupo y se
  // alcanza tabulando desde el conmutador Medir de la banda (orden del §2.3).
  const areaOption = page.getByRole('radio', { name: editor.measure.area });

  await page.getByRole('button', { name: editor.toolbar.measure }).focus();

  for (let step = 0; step < 8; step += 1) {
    if (
      await areaOption.evaluate((element) => element === document.activeElement)
    ) {
      break;
    }

    await page.keyboard.press('Tab');
  }

  await expect(areaOption).toBeFocused();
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
