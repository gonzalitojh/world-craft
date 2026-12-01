import type { ElectronApplication, Page } from '@playwright/test';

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
  layerRow,
  openMap,
  openMaps,
  setTheme,
  setViewport,
  waitForFeatureCount,
  waitForSaveState,
} from './fixtures/maps-fixtures';

/**
 * E2E de la pantalla completa del editor (#163).
 *
 * `requestFullscreen` se sustituye por una promesa que nunca resuelve: el
 * timeout de 300 ms activa el respaldo de ventana, que conserva el tamaño que
 * fija `setViewport`. La Fullscreen API nativa pasaría al tamaño real del
 * monitor y no permitiría comprobar 1024, 1280 y 1600; sus transiciones están
 * cubiertas por las pruebas de componente con stubs.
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

/** Espera dos fotogramas para que el layout de la ventana se estabilice. */
async function settleLayout(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
}

/**
 * Hace que la API nativa quede pendiente para siempre.
 *
 * Así se comprueba el estado `pending` y la caída al modo de ventana por
 * timeout, sin que la ventana pase al tamaño real del monitor.
 */
async function makeNativeFullscreenPending(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value: () => new Promise<void>(() => {}),
    });
  });
}

async function isWindowFullscreen(
  electronApp: ElectronApplication,
): Promise<boolean> {
  return electronApp.evaluate(({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows()[0];

    return main?.isFullScreen() ?? false;
  });
}

async function hasApplicationMenu(
  electronApp: ElectronApplication,
): Promise<boolean> {
  return electronApp.evaluate(({ Menu }) => Menu.getApplicationMenu() !== null);
}

async function expectEditorCoversWindow(page: Page): Promise<void> {
  await settleLayout(page);

  const metrics = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('.wc-map-editor');

    if (root === null) {
      throw new Error('No se encontró la raíz del editor.');
    }

    const rect = root.getBoundingClientRect();
    const point = document.elementFromPoint(4, 4);

    return {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
      covered: point !== null && root.contains(point),
    };
  });

  // El redondeo del zoom del renderer puede dejar fracciones de píxel.
  expect(metrics.left).toBe(0);
  expect(metrics.top).toBe(0);
  expect(Math.abs(metrics.width - metrics.viewportWidth)).toBeLessThanOrEqual(
    1,
  );
  expect(Math.abs(metrics.height - metrics.viewportHeight)).toBeLessThanOrEqual(
    1,
  );
  // El editor no introduce scroll horizontal propio en modo ventana.
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  // El rail y la barra superior quedan debajo del editor de ventana completa.
  expect(metrics.covered).toBe(true);
}

async function expectShellInert(page: Page): Promise<void> {
  const state = await page.evaluate(() => ({
    skip:
      document.querySelector('.wc-skip-link')?.hasAttribute('inert') ?? false,
    rail:
      document.querySelector('.wc-shell__rail')?.hasAttribute('inert') ?? false,
    topbar:
      document.querySelector('.wc-topbar')?.hasAttribute('inert') ?? false,
    main:
      document.querySelector('.wc-shell__main')?.hasAttribute('inert') ?? false,
  }));

  expect(state).toEqual({
    skip: true,
    rail: true,
    topbar: true,
    main: false,
  });
}

async function expectShellRestored(page: Page): Promise<void> {
  const state = await page.evaluate(() => ({
    skip:
      document.querySelector('.wc-skip-link')?.hasAttribute('inert') ?? false,
    rail:
      document.querySelector('.wc-shell__rail')?.hasAttribute('inert') ?? false,
    topbar:
      document.querySelector('.wc-topbar')?.hasAttribute('inert') ?? false,
  }));

  expect(state).toEqual({ skip: false, rail: false, topbar: false });
}

async function expectFocusInsideEditor(page: Page): Promise<void> {
  const inside = await page.evaluate(() => {
    const root = document.querySelector('.wc-map-editor');
    const active = document.activeElement;

    return root !== null && active !== null && root.contains(active);
  });

  expect(inside).toBe(true);
}

test('pantalla completa: menú, pendiente, foco, inert, aviso y layout en ambos temas', async ({
  electronApp,
  page,
}) => {
  // El menú por defecto de Electron capturaba F11 con `togglefullscreen`.
  expect(await hasApplicationMenu(electronApp)).toBe(false);
  expect(await isWindowFullscreen(electronApp)).toBe(false);

  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await openMap(page);

  const root = editorRoot(page);
  const toggle = page.locator('[data-fullscreen-toggle="true"]');
  const announcer = page.locator('#wc-map-editor-announcer');

  // Un punto y su selección: el modo no debe perder ni el documento ni el
  // estado de edición al entrar, cambiar de tamaño o salir.
  const box = await canvasBox(page);
  const point = at(box, 0.25, 0.7);

  await page.getByRole('button', { name: editor.toolbar.point }).click();
  await page.mouse.click(point.x, point.y);
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');

  await page.getByRole('button', { name: editor.toolbar.select }).click();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await page.mouse.click(point.x, point.y);
  await expect(root).toHaveAttribute('data-selection', 'feature');

  await makeNativeFullscreenPending(page);

  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toHaveAttribute('aria-label', editor.toolbar.fullscreen);

  // Entrada: primero se publica el estado pendiente y, a los 300 ms, el
  // timeout activa el modo de ventana.
  await toggle.click();

  await expect(root).toHaveAttribute('data-fullscreen-pending', 'true');
  await expect(toggle).toHaveAttribute('aria-busy', 'true');
  await expect(toggle).toBeDisabled();
  await expect(root).not.toHaveAttribute('aria-busy');
  await expect(announcer).toHaveText(editor.fullscreen.activating);
  await expect(root).toHaveAttribute('data-fullscreen', 'false');

  await expect(root).toHaveAttribute('data-fullscreen-mode', 'window');
  await expect(root).not.toHaveAttribute('data-fullscreen-pending');
  await expect(toggle).not.toHaveAttribute('aria-busy');
  await expect(root).not.toHaveAttribute('aria-busy');
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toHaveAttribute('aria-label', editor.toolbar.fullscreen);
  await expect(announcer).toHaveText(editor.fullscreen.windowFallback);

  // Aviso visible del respaldo, además del anuncio para lectores.
  const notice = page.locator('[data-fullscreen-notice="window"]');

  await expect(notice).toBeVisible();
  await expect(notice).toHaveText(editor.fullscreen.windowFallback);
  await expect(page.locator('.maplibregl-canvas-container')).toBeFocused();
  await expectEditorCoversWindow(page);
  await expectShellInert(page);
  // F11 no ha puesto la ventana en pantalla completa del sistema.
  expect(await isWindowFullscreen(electronApp)).toBe(false);

  // El estado del mapa sigue intacto al entrar.
  await expect(root).toHaveAttribute('data-selection', 'feature');
  await expect(root).toHaveAttribute('data-feature-count', '1');

  // El foco no escapa al rail ni a la barra superior: primer y último control.
  await page.getByRole('button', { name: editor.back }).first().focus();
  await page.keyboard.press('Shift+Tab');
  await expectFocusInsideEditor(page);

  const focusedLast = await page.evaluate(() => {
    const root = document.querySelector('.wc-map-editor');

    if (root === null) {
      return false;
    }

    const focusables = Array.from(
      root.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);
    const last = focusables.at(-1);

    last?.focus();

    return last !== undefined;
  });

  expect(focusedLast).toBe(true);
  await page.keyboard.press('Tab');
  await expectFocusInsideEditor(page);

  // Esc sale del primer modo y devuelve el foco al botón; después se repiten
  // las entradas dentro del bucle de ventana y temas.
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-fullscreen', 'false');
  await expect(toggle).toBeFocused();
  await expect(announcer).toHaveText(editor.fullscreen.exited);
  await expect(notice).toHaveCount(0);
  await expectShellRestored(page);

  // Ventana 1024/1280/1600 y los dos temas. El tema se cambia fuera de la
  // pantalla completa: el botón del shell queda cubierto por el editor.
  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);
    await toggle.click();
    await expect(root).toHaveAttribute('data-fullscreen', 'true');
    await expect(root).toHaveAttribute('data-fullscreen-mode', 'window');
    await expectShellInert(page);

    for (const [width, height] of [
      [1024, 700],
      [1280, 800],
      [1600, 900],
    ] as const) {
      await setViewport(electronApp, page, width, height);
      await expectNoOverflow(page);
      await expectEditorCoversWindow(page);

      // Con los paneles cerrados el lienzo ocupa el ancho completo sin
      // introducir scroll horizontal.
      if (width === 1024) {
        const panels = page.getByRole('button', {
          name: editor.toolbar.panels,
        });

        await panels.click();
        await expect(page.locator('.wc-map-editor__body')).toHaveAttribute(
          'data-panels',
          'closed',
        );
        await expectNoOverflow(page);
        await expectEditorCoversWindow(page);
        await panels.click();
        await expect(page.locator('.wc-map-editor__body')).toHaveAttribute(
          'data-panels',
          'open',
        );
      }

      const canvas = await page.evaluate(() => {
        const element = document.querySelector<HTMLElement>(
          '.wc-map-editor__stage .maplibregl-canvas',
        );

        return element === null
          ? null
          : {
              width: element.getBoundingClientRect().width,
              height: element.getBoundingClientRect().height,
            };
      });

      expect(canvas, `${width}px, tema ${theme}: lienzo`).not.toBeNull();
      expect(canvas?.width ?? 0, `${width}px, tema ${theme}`).toBeGreaterThan(
        0,
      );
      expect(canvas?.height ?? 0, `${width}px, tema ${theme}`).toBeGreaterThan(
        0,
      );

      await expectAxeClean(page, `pantalla completa ${width} ${theme}`);
    }

    // El estado de edición sobrevive a los cambios de tamaño y de tema.
    await expect(root).toHaveAttribute('data-selection', 'feature');
    await expect(root).toHaveAttribute('data-feature-count', '1');

    // Esc sale del modo de ventana y devuelve el foco al control de origen.
    await page.keyboard.press('Escape');
    await expect(root).toHaveAttribute('data-fullscreen', 'false');
    await expect(toggle).toBeFocused();
    await expect(announcer).toHaveText(editor.fullscreen.exited);
    await expect(root).toHaveAttribute('data-selection', 'feature');
    await expectShellRestored(page);
  }

  // F11 entra y sale sin tocar el documento ni la ventana del sistema.
  await page.keyboard.press('F11');
  await expect(root).toHaveAttribute('data-fullscreen', 'true');
  await expect(root).toHaveAttribute('data-fullscreen-mode', 'window');
  await expect(page.locator('.maplibregl-canvas-container')).toBeFocused();
  expect(await isWindowFullscreen(electronApp)).toBe(false);
  expect(await hasApplicationMenu(electronApp)).toBe(false);

  await page.keyboard.press('F11');
  await expect(root).toHaveAttribute('data-fullscreen', 'false');
  await expect(toggle).toBeFocused();
  await expect(root).toHaveAttribute('data-feature-count', '1');
  expect(await isWindowFullscreen(electronApp)).toBe(false);

  // Un menú abierto consume el primer Escape: la pantalla completa sigue. El
  // menú se comprueba al final porque su cierre también puede deseleccionar
  // (comportamiento previo del hook del mapa).
  await page.keyboard.press('F11');
  await expect(root).toHaveAttribute('data-fullscreen', 'true');
  await page
    .getByRole('button', { name: editor.toolbar.cartographyMenu })
    .click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(root).toHaveAttribute('data-fullscreen', 'true');
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-fullscreen', 'false');

  // La lista de capas sigue disponible tras el ciclo completo.
  await expect(layerRow(page, 'Lugares')).toBeVisible();
});
