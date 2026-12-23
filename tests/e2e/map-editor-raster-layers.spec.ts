import type { Locator, Page } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';

import { expect, test } from './fixtures/electron-app';
import {
  createWorld,
  dismissToasts,
  expectAxeClean,
  expectNoOverflow,
  openMaps,
  setTheme,
  setViewport,
} from './fixtures/maps-fixtures';

/**
 * E2E del editor raster v4: capas, escala, medida y guardado (#191, 172B).
 *
 * Recorre el flujo real: crear un mapa raster, ocultar/bloquear/cambiar
 * opacidad/reordenar, ajustar la escala a 2 m/px, medir distancia y área,
 * guardar, salir con y sin cambios y reabrir para comprobar la persistencia.
 * Mantiene la tolerancia a `webgl-unsupported` del spec de #190.
 */

const RASTER_NAME = 'Costa capas';
const LONG_RASTER_NAME = 'Costa'.repeat(24);
const copy = messages.maps.raster;

async function createMap(
  page: Page,
  nameValue: string = RASTER_NAME,
): Promise<void> {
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

  await name.fill(nameValue);
  await dialog
    .getByRole('button', { name: messages.maps.form.createSubmit })
    .click();

  await expect(
    page.getByRole('heading', { level: 3, name: nameValue, exact: true }),
  ).toBeVisible();
  await dismissToasts(page);
}

async function openMap(
  page: Page,
  nameValue: string = RASTER_NAME,
): Promise<'ready' | 'empty' | 'unsupported'> {
  await page
    .getByRole('button', { name: messages.maps.card.openNamed(nameValue) })
    .click();
  await expect(
    page.getByRole('heading', { level: 2, name: nameValue, exact: true }),
  ).toBeVisible();

  const root = page.getByTestId('raster-editor');

  await expect
    .poll(() => root.getAttribute('data-raster-status'), { timeout: 30_000 })
    .toMatch(/^(ready|empty|webgl-unsupported)$/);

  const status = await root.getAttribute('data-raster-status');

  return status === 'ready' || status === 'empty' ? status : 'unsupported';
}

function row(page: Page, id: string): Locator {
  return page.locator(`[data-layer-id="${id}"]`);
}

async function layerOrder(page: Page): Promise<(string | null)[]> {
  return page
    .locator('[data-layer-id]')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-layer-id')),
    );
}

async function setRangeValue(locator: Locator, value: string): Promise<void> {
  await locator.evaluate((element, next) => {
    const input = element as HTMLInputElement;
    // El setter nativo evita el value tracker de React, que ignora una
    // asignación directa seguida de un evento `input`.
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;

    setter?.call(input, String(next));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function paperCenter(page: Page): Promise<{ x: number; y: number }> {
  const box = await page.locator('.wc-raster-editor__paper').boundingBox();

  if (box === null) {
    throw new Error('El papel raster no tiene caja visible.');
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function openExitDialog(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: messages.maps.editor.back })
    .first()
    .click();
  await expect(
    page.getByRole('dialog', { name: messages.maps.editor.exit.title }),
  ).toBeVisible();
}

function scaleInput(page: Page): Locator {
  return page.locator('[data-raster-scale="true"]');
}

async function openScalePopover(page: Page): Promise<void> {
  const trigger = page.locator('[data-raster-action="metadata"]');

  if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
    await trigger.click();
  }
}

async function setScale(page: Page, value: string): Promise<void> {
  await openScalePopover(page);
  await scaleInput(page).fill(value);
  await scaleInput(page).press('Enter');
}

test('editor raster: capas, escala, medida, guardado y reapertura', async ({
  electronApp,
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page);

  if ((await openMap(page)) === 'unsupported') {
    test.skip(true, 'WebGL2 no disponible en este equipo.');
  }

  // Caso normal a 1024×700: escala y barra de estado dentro del viewport.
  await setViewport(electronApp, page, 1024, 700);
  await openScalePopover(page);

  const root = page.getByTestId('raster-editor');
  const rootBox = await root.boundingBox();
  const scaleBox = await scaleInput(page).boundingBox();
  const statusBox = await page
    .locator('.wc-raster-editor__statusbar')
    .boundingBox();

  expect(rootBox).not.toBeNull();
  expect(scaleBox).not.toBeNull();
  expect(statusBox).not.toBeNull();
  expect((rootBox?.y ?? 0) + (rootBox?.height ?? 0)).toBeLessThanOrEqual(701);
  expect((scaleBox?.y ?? 0) + (scaleBox?.height ?? 0)).toBeLessThanOrEqual(701);
  expect((statusBox?.y ?? 0) + (statusBox?.height ?? 0)).toBeLessThanOrEqual(
    701,
  );

  // El popover se cierra para no tapar las interacciones con el lienzo.
  await page.keyboard.press('Escape');

  await expect(root).toHaveAttribute('data-raster-status', 'empty');
  await expect(page.locator('[data-raster-panel="true"]')).toBeVisible();
  expect(await layerOrder(page)).toEqual([
    'annotations',
    'routes',
    'vegetation',
    'relief',
    'water',
    'terrain',
  ]);

  // Visibilidad: la primera fila (Anotaciones) se oculta y se vuelve a mostrar.
  await row(page, 'annotations')
    .getByRole('button', { name: copy.layers.hideNamed('Anotaciones') })
    .click();
  await expect(row(page, 'annotations')).toHaveAttribute(
    'data-visible',
    'false',
  );
  await row(page, 'annotations')
    .getByRole('button', { name: copy.layers.showNamed('Anotaciones') })
    .click();
  await expect(row(page, 'annotations')).toHaveAttribute(
    'data-visible',
    'true',
  );

  // Bloqueo de Caminos, agua oculta y opacidad de Anotaciones al 40 %.
  await row(page, 'routes')
    .getByRole('button', { name: copy.layers.lockNamed('Caminos') })
    .click();
  await expect(row(page, 'routes')).toHaveAttribute('data-locked', 'true');
  await row(page, 'water')
    .getByRole('button', { name: copy.layers.hideNamed('Agua') })
    .click();
  await expect(row(page, 'water')).toHaveAttribute('data-visible', 'false');
  await setRangeValue(
    row(page, 'annotations').locator('[data-layer-action="opacity"]'),
    '40',
  );
  await expect(
    row(page, 'annotations').locator('[data-layer-action="opacity"]'),
  ).toHaveValue('40');

  // Orden: Anotaciones baja una posición y se nota en las filas.
  await row(page, 'annotations')
    .getByRole('button', { name: copy.layers.moveDownNamed('Anotaciones') })
    .click();
  expect((await layerOrder(page)).slice(0, 3)).toEqual([
    'routes',
    'annotations',
    'vegetation',
  ]);

  // Escala del lienzo a 2 m/px con resumen de tamaño.
  await setScale(page, '2');
  await expect(scaleInput(page)).toHaveValue('2');
  await expect(page.locator('[data-raster-scale-summary]')).toContainText(
    /Mapa:/,
  );

  // Medida de distancia y área sobre el papel.
  await page
    .getByRole('button', { name: copy.toolbar.measure, exact: true })
    .click();
  await expect(root).toHaveAttribute('data-measure-active', 'true');

  const center = await paperCenter(page);

  await page.mouse.click(center.x - 80, center.y);
  await page.mouse.click(center.x + 80, center.y);

  const distanceReadout = page.locator('[data-raster-measure-readout]');

  await expect(distanceReadout).toContainText(/Distancia:/);

  const distancePixels = Number(
    await distanceReadout.getAttribute('data-measure-pixels'),
  );
  const distanceMeters = Number(
    await distanceReadout.getAttribute('data-measure-meters'),
  );

  expect(distancePixels).toBeGreaterThan(0);
  expect(distanceMeters).toBeCloseTo(distancePixels * 2, 1);

  await page
    .getByRole('radio', { name: messages.maps.editor.measure.area })
    .click();
  await page.mouse.click(center.x, center.y + 70);
  await expect(distanceReadout).toContainText(/Área:/);

  const areaPixels = Number(
    await distanceReadout.getAttribute('data-measure-square-pixels'),
  );
  const areaMeters = Number(
    await distanceReadout.getAttribute('data-measure-square-meters'),
  );

  expect(areaPixels).toBeGreaterThan(0);
  expect(areaMeters).toBeCloseTo(areaPixels * 4, 1);

  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('[data-raster-measure="overlay"]')).toBeVisible();
  await expect(page.getByText(copy.measure.finishedLabel)).toBeVisible();

  // Medida terminada con teclado: se borra y se empieza una nueva con la mira.
  await page.getByRole('button', { name: copy.measure.clearAction }).click();
  await page
    .getByRole('radio', { name: messages.maps.editor.measure.distance })
    .click();
  await page
    .getByRole('group', { name: copy.canvasLabel(RASTER_NAME) })
    .focus();
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Enter');

  await expect(root).toHaveAttribute('data-measure-points', '2');
  await expect(distanceReadout).toContainText(/Distancia:/);
  expect(
    Number(await distanceReadout.getAttribute('data-measure-meters')),
  ).toBeGreaterThan(0);

  // Al cambiar la escala, la lectura de la medida se recalcula.
  const measuredPixels = Number(
    await distanceReadout.getAttribute('data-measure-pixels'),
  );

  await setScale(page, '3');
  await expect
    .poll(async () =>
      Number(await distanceReadout.getAttribute('data-measure-meters')),
    )
    .toBeCloseTo(measuredPixels * 3, 1);
  await setScale(page, '2');

  // Guardado explícito y estado visible.
  await page
    .getByRole('button', { name: copy.toolbar.save, exact: true })
    .click();
  await expect(root).toHaveAttribute('data-save-state', 'saved', {
    timeout: 10_000,
  });

  // Un cambio sin guardar abre el diálogo de salida; «Seguir editando» vuelve.
  await setScale(page, '3');
  await expect(root).toHaveAttribute('data-save-state', 'dirty');
  await openExitDialog(page);
  await page
    .getByRole('button', { name: messages.maps.editor.exit.stay })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Se guarda y se sale sin diálogo.
  await page
    .getByRole('button', { name: copy.toolbar.save, exact: true })
    .click();
  await expect(root).toHaveAttribute('data-save-state', 'saved');
  await page
    .getByRole('button', { name: messages.maps.editor.back })
    .first()
    .click();
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: messages.maps.list.title,
      exact: true,
    }),
  ).toBeVisible();

  // Reapertura: orden, opacidad, bloqueo y escala persisten.
  const reopened = await openMap(page);

  expect(reopened).not.toBe('unsupported');
  await expect(row(page, 'routes')).toHaveAttribute('data-locked', 'true');
  await expect(row(page, 'water')).toHaveAttribute('data-visible', 'false');
  await expect(
    row(page, 'annotations').locator('[data-layer-action="opacity"]'),
  ).toHaveValue('40');
  expect((await layerOrder(page)).slice(0, 3)).toEqual([
    'routes',
    'annotations',
    'vegetation',
  ]);
  await expect(scaleInput(page)).toHaveValue('3');
});

test('editor raster: panel de capas en 1024/1280/1600, ambos temas, axe y reduced-motion', async ({
  electronApp,
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, LONG_RASTER_NAME);

  if ((await openMap(page, LONG_RASTER_NAME)) === 'unsupported') {
    test.skip(true, 'WebGL2 no disponible en este equipo.');
  }

  // Estados de capa excepcionales para que axe cubra «Oculta» y «Bloqueada».
  await row(page, 'water')
    .getByRole('button', { name: copy.layers.hideNamed('Agua') })
    .click();
  await row(page, 'routes')
    .getByRole('button', { name: copy.layers.lockNamed('Caminos') })
    .click();

  // Escala grande: el resumen debe envolver sin recortarse.
  await setScale(page, '999999');

  await page.emulateMedia({ reducedMotion: 'reduce' });

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);

    for (const [width, height] of [
      [1024, 700],
      [1280, 800],
      [1600, 900],
    ] as const) {
      await setViewport(electronApp, page, width, height);
      await expectNoOverflow(page);

      const panel = page.locator('[data-raster-panel="true"]');
      const scale = scaleInput(page);

      await expect(panel).toBeVisible();
      await expect(page.locator('[data-layer-id]')).toHaveCount(6);
      await expect(scale).toBeVisible();

      const summaryOverflow = await page
        .locator('[data-raster-scale-summary]')
        .evaluate((node) => ({
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
        }));

      expect(summaryOverflow.scrollWidth).toBeLessThanOrEqual(
        summaryOverflow.clientWidth,
      );

      const list = page.locator('.wc-raster-editor__layer-list');
      const firstRow = page.locator('[data-layer-id]').first();
      const listBox = await list.boundingBox();
      const rowBox = await firstRow.boundingBox();

      expect(listBox, `${width}px ${theme}`).not.toBeNull();
      expect(rowBox, `${width}px ${theme}`).not.toBeNull();

      if (listBox !== null && rowBox !== null) {
        // Al menos tres filas visibles sin depender del scroll.
        expect(listBox.height).toBeGreaterThanOrEqual(rowBox.height * 3 - 2);
      }

      // Ningún nombre se trunca horizontalmente en ningún ancho.
      const nameOverflow = await page
        .locator('.wc-raster-editor__layer-name')
        .evaluateAll((nodes) =>
          nodes.map((node) => ({
            scrollWidth: node.scrollWidth,
            clientWidth: node.clientWidth,
          })),
        );

      for (const name of nameOverflow) {
        expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
      }

      // La ayuda no sobresale de la raíz del editor (o la página ha crecido).
      const editorBox = await page.getByTestId('raster-editor').boundingBox();
      const helpBox = await page
        .locator('.wc-raster-editor__help-row .wc-map-viewer__help')
        .boundingBox();

      if (editorBox !== null && helpBox !== null) {
        expect(helpBox.y + helpBox.height).toBeLessThanOrEqual(
          editorBox.y + editorBox.height + 1,
        );
      }

      const panelBox = await panel.boundingBox();
      const scaleBox = await scale.boundingBox();

      expect(panelBox, `${width}px ${theme}`).not.toBeNull();
      expect(scaleBox, `${width}px ${theme}`).not.toBeNull();

      if (panelBox !== null && scaleBox !== null) {
        expect(scaleBox.x).toBeGreaterThanOrEqual(panelBox.x);
        expect(scaleBox.y).toBeGreaterThanOrEqual(panelBox.y);
        expect(scaleBox.x + scaleBox.width).toBeLessThanOrEqual(
          panelBox.x + panelBox.width + 1,
        );
        expect(scaleBox.y + scaleBox.height).toBeLessThanOrEqual(
          panelBox.y + panelBox.height + 1,
        );
      }

      await expectAxeClean(page, `panel raster ${width} ${theme}`);
    }
  }
});
