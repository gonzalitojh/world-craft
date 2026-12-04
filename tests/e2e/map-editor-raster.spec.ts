import type { Page } from '@playwright/test';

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
 * E2E del editor raster v4 (#190, rebanada 172A).
 *
 * Cubre el alta de un mapa raster, el despacho por versión, el estado vacío,
 * pan/zoom/encuadrar/100 %, rejilla y pantalla completa con respaldo de
 * ventana, además de la matriz 1024/1280/1600 × Claro/Oscuro. Si el equipo no
 * expone WebGL2, el flujo se detiene comprobando el estado y el aviso claros.
 */

const RASTER_NAME = 'Costa raster';
const rasterCopy = messages.maps.raster;

type Point = { readonly x: number; readonly y: number };

async function openRasterMap(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: messages.maps.card.openNamed(RASTER_NAME) })
    .click();
  await expect(
    page.getByRole('heading', { level: 2, name: RASTER_NAME, exact: true }),
  ).toBeVisible();

  const root = page.getByTestId('raster-editor');

  await expect(root).toBeVisible();
  await expect
    .poll(() => root.getAttribute('data-raster-status'), { timeout: 30_000 })
    .toMatch(/^(ready|empty|webgl-unsupported)$/);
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

async function makeNativeFullscreenPending(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value: () => new Promise<void>(() => {}),
    });
  });
}

function surface(page: Page) {
  return page.getByRole('group', { name: rasterCopy.canvasLabel(RASTER_NAME) });
}

async function paperBox(
  page: Page,
): Promise<Point & { width: number; height: number }> {
  const box = await page.locator('.wc-raster-editor__paper').boundingBox();

  if (box === null) {
    throw new Error('El papel raster no tiene caja visible.');
  }

  return box;
}

test('editor raster: crear v4, abrir, vacío, cámara, rejilla, pantalla completa y volver', async ({
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createRasterMap(page);
  await openRasterMap(page);

  const root = page.getByTestId('raster-editor');
  const status = await root.getAttribute('data-raster-status');

  if (status === 'webgl-unsupported') {
    await expect(page.getByRole('alert')).toContainText(
      rasterCopy.unsupported.title,
    );
    await expect(
      page.getByRole('button', { name: rasterCopy.unsupported.recheck }),
    ).toBeVisible();
    test.skip(true, 'WebGL2 no disponible en este equipo.');
  }

  // El documento v4 nace vacío: se distingue del error y no es modal.
  await expect(root).toHaveAttribute('data-raster-status', 'empty');
  await expect(root).toHaveAttribute('data-empty', 'true');
  await expect(page.getByText(rasterCopy.empty.badge)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(root).toHaveAttribute('data-grid', 'on');
  await expect(page.getByTestId('raster-editor-canvas')).toBeVisible();

  const initialZoom = Number(await root.getAttribute('data-zoom'));

  expect(initialZoom).toBeGreaterThan(0);
  expect(initialZoom).toBeLessThanOrEqual(1);

  // Zoom con botón y con la rueda (zoom al puntero).
  await page.getByRole('button', { name: rasterCopy.toolbar.zoomIn }).click();
  await expect
    .poll(async () => Number(await root.getAttribute('data-zoom')))
    .toBeGreaterThan(initialZoom);

  await surface(page).hover();
  await page.mouse.wheel(0, -120);
  await expect(root).not.toHaveAttribute('data-zoom', String(initialZoom));

  // 100 % exacto.
  await page
    .getByRole('button', { name: rasterCopy.toolbar.actualSizeShort })
    .click();
  await expect(root).toHaveAttribute('data-zoom', '1.000');

  // Paneo con espacio + arrastre izquierdo al 100 %: el papel cambia de
  // posición y el zoom se mantiene. El arrastre izquierdo sin espacio pinta.
  const zoomAfterActualSize = await root.getAttribute('data-zoom');
  const before = await paperBox(page);
  const surfaceBox = await surface(page).boundingBox();

  if (surfaceBox === null) {
    throw new Error('La superficie raster no tiene caja visible.');
  }

  const start = {
    x: surfaceBox.x + surfaceBox.width / 2,
    y: surfaceBox.y + surfaceBox.height / 2,
  };

  await surface(page).focus();
  await page.keyboard.down('Space');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y + 40, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Space');

  const after = await paperBox(page);

  expect(after.x).not.toBeCloseTo(before.x, 0);
  await expect(root).toHaveAttribute('data-zoom', zoomAfterActualSize ?? '');

  // Teclado: flechas panean y el lienzo conserva el foco.
  await surface(page).focus();
  await expect(surface(page)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const afterKeyboard = await paperBox(page);

  expect(afterKeyboard.x).not.toBeCloseTo(after.x, 0);

  // Encuadrar recupera el zoom inicial y centra el papel.
  await page.getByRole('button', { name: rasterCopy.toolbar.fit }).click();
  await expect
    .poll(async () => Number(await root.getAttribute('data-zoom')))
    .toBeLessThanOrEqual(initialZoom + 1e-6);

  // Rejilla: conmutador no persistido con anuncio.
  const grid = page.getByRole('button', { name: rasterCopy.toolbar.grid });

  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await grid.click();
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  await expect(root).toHaveAttribute('data-grid', 'off');
  await expect(page.locator('#wc-raster-editor-announcer')).toHaveText(
    rasterCopy.announce.gridOff,
  );

  // Pantalla completa con respaldo de ventana (sin cambiar la ventana real).
  await makeNativeFullscreenPending(page);
  await page.keyboard.press('F11');
  await expect(root).toHaveAttribute('data-fullscreen-pending', 'true');
  await expect(root).toHaveAttribute('data-fullscreen-mode', 'window', {
    timeout: 5_000,
  });
  await expect(surface(page)).toBeFocused();
  await expect(page.locator('[data-fullscreen-notice="window"]')).toHaveText(
    messages.maps.editor.fullscreen.windowFallback,
  );

  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-fullscreen', 'false');
  await expect(
    page.getByRole('button', { name: rasterCopy.toolbar.fullscreen }),
  ).toBeFocused();
  await expect(root).toHaveAttribute('data-raster-status', 'empty');

  // Volver a la lista sin diálogo de descarte (no hay cambios pendientes).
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
});

test('editor raster: matriz 1024/1280/1600, ambos temas, axe y reduced-motion', async ({
  electronApp,
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createRasterMap(page);
  await openRasterMap(page);

  const root = page.getByTestId('raster-editor');
  const status = await root.getAttribute('data-raster-status');

  test.skip(
    status === 'webgl-unsupported',
    'WebGL2 no disponible en este equipo.',
  );

  await expect(root).toHaveAttribute('data-raster-status', 'empty');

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

      const canvas = await page
        .getByTestId('raster-editor-canvas')
        .boundingBox();

      expect(canvas, `${width}px, tema ${theme}`).not.toBeNull();
      expect(canvas?.width ?? 0).toBeGreaterThan(0);
      expect(canvas?.height ?? 0).toBeGreaterThan(0);

      // El chip vacío no tapa los controles y sigue visible.
      await expect(page.getByText(rasterCopy.empty.badge)).toBeVisible();
      await expect(
        page.getByRole('group', { name: rasterCopy.toolbar.viewGroup }),
      ).toBeVisible();

      await expectAxeClean(page, `editor raster ${width} ${theme}`);
    }
  }

  // El nombre del mapa sigue visible tras la matriz de ventana y temas.
  const title = page.getByRole('heading', {
    level: 2,
    name: RASTER_NAME,
    exact: true,
  });

  await expect(title).toBeVisible();
});
