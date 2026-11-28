import { mkdir } from 'node:fs/promises';

import type { ElectronApplication, Page } from '@playwright/test';

import type { MapDocument } from '../../src/shared/maps/document';
import {
  createDefaultMapLayers,
  MAP_DOCUMENT_FORMAT,
  MAP_DOCUMENT_VERSION,
} from '../../src/shared/maps/document';
import { createDefaultMapStyle } from '../../src/shared/maps/style';
import { es as messages } from '../../src/renderer/messages/es';

import { analyzeWithAxe } from './fixtures/axe';
import { expect, test } from './fixtures/electron-app';

const WORLD_NAME = 'Las Mareas Grises';
const MAP_NAME = 'Costa norte';
const LONG_NAME = 'Costa'.repeat(24);
const LONG_DESCRIPTION = 'Bajíos,rutas,faros.'.repeat(60).slice(0, 1_000);
const QA_EVIDENCE_DIR = 'test-results/qa-153';

async function dismissToasts(page: Page): Promise<void> {
  const closeButtons = page.getByRole('button', { name: /^Cerrar aviso/ });

  while ((await closeButtons.count()) > 0) {
    await closeButtons.first().click();
  }
}

async function createWorld(page: Page): Promise<void> {
  await page.getByRole('button', { name: messages.home.emptyAction }).click();
  const dialog = page.getByRole('dialog');

  await dialog
    .getByLabel(messages.worlds.form.nameLabel, { exact: false })
    .fill(WORLD_NAME);
  await dialog
    .getByRole('button', { name: messages.worlds.form.submitCreate })
    .click();

  await expect(
    page.getByRole('heading', { level: 1, name: WORLD_NAME, exact: true }),
  ).toBeVisible();
  await dismissToasts(page);
}

async function goWorlds(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: messages.shell.navigationLabel })
    .getByRole('button', { name: messages.shell.views.worlds })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: messages.shell.views.worlds }),
  ).toBeVisible();
}

async function openWorld(page: Page): Promise<void> {
  await goWorlds(page);
  await page
    .getByRole('button', { name: messages.worlds.card.openNamed(WORLD_NAME) })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: WORLD_NAME, exact: true }),
  ).toBeVisible();
}

async function openMaps(page: Page): Promise<void> {
  await page
    .getByRole('navigation', {
      name: messages.worlds.detail.modules.label,
    })
    .getByRole('button', { name: messages.worlds.detail.modules.maps })
    .click();
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: messages.maps.list.title,
      exact: true,
    }),
  ).toBeVisible();
}

async function openMapsFromWorlds(page: Page): Promise<void> {
  await openWorld(page);
  await openMaps(page);
}

async function createMap(
  page: Page,
  name: string,
  description?: string,
): Promise<void> {
  await page
    .getByRole('button', { name: messages.maps.list.create })
    .first()
    .click();

  const dialog = page.getByRole('dialog', {
    name: messages.maps.form.createTitle,
  });
  const nameField = dialog.getByLabel(messages.maps.form.nameLabel, {
    exact: false,
  });

  await expect(nameField).toBeFocused();
  await nameField.fill(name);

  if (description !== undefined) {
    await dialog
      .getByLabel(messages.maps.form.descriptionLabel, { exact: false })
      .fill(description);
  }

  await dialog
    .getByRole('button', { name: messages.maps.form.createSubmit })
    .click();
  await expect(
    page.getByRole('heading', { level: 3, name, exact: true }),
  ).toBeVisible();
  await dismissToasts(page);
}

async function openMap(page: Page, name = MAP_NAME): Promise<void> {
  await page.getByRole('button', { name: messages.maps.card.openNamed(name) }).click();
  await expect(
    page.getByRole('heading', { level: 2, name, exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-map-ready="true"]')).toBeVisible({
    timeout: 30_000,
  });
}

async function getMapIds(
  page: Page,
  mapName = MAP_NAME,
): Promise<{ worldId: string; mapId: string; baseRevision: number }> {
  return page.evaluate(
    async ({ worldName, targetMapName }) => {
      const worlds = await window.worldCraft.worlds.list();

      if (!worlds.ok) {
        throw new Error('No se pudo listar los mundos.');
      }

      const world = worlds.data.find((entry) => entry.name === worldName);

      if (world === undefined) {
        throw new Error(`No existe el mundo ${worldName}.`);
      }

      const maps = await window.worldCraft.maps.list({
        worldId: world.id,
        limit: 200,
      });

      if (!maps.ok) {
        throw new Error('No se pudieron listar los mapas.');
      }

      const map = maps.data.items.find((entry) => entry.name === targetMapName);

      if (map === undefined) {
        throw new Error(`No existe el mapa ${targetMapName}.`);
      }

      const detail = await window.worldCraft.maps.get({
        worldId: world.id,
        id: map.id,
      });

      if (!detail.ok || detail.data === null) {
        throw new Error('No se pudo leer el detalle del mapa.');
      }

      return {
        worldId: world.id,
        mapId: map.id,
        baseRevision: detail.data.revision,
      };
    },
    { worldName: WORLD_NAME, targetMapName: mapName },
  );
}

function buildMapDocument(): MapDocument {
  const features: MapDocument['features'][number][] = [];

  for (let index = 0; index < 500; index += 1) {
    features.push({
      id: `place-${index}`,
      layerId: 'places',
      geometry: {
        type: 'Point',
        coordinates: [
          -20 + ((index % 25) / 25) * 40,
          -15 + (Math.floor(index / 25) / 20) * 30,
        ],
      },
      properties: { index },
    });
  }

  features.push(
    {
      id: 'region-norte',
      layerId: 'regions',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-24, 2],
            [8, 2],
            [8, 18],
            [-24, 2],
          ],
        ],
      },
      properties: { name: 'Región norte' },
    },
    {
      id: 'camino-uno',
      layerId: 'paths',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-20, -14],
          [-4, 0],
          [12, 14],
        ],
      },
      properties: { name: 'Camino de la costa' },
    },
  );

  return {
    format: MAP_DOCUMENT_FORMAT,
    version: MAP_DOCUMENT_VERSION,
    layers: createDefaultMapLayers(),
    features,
  };
}

async function seedFeatures(page: Page, mapName = MAP_NAME): Promise<void> {
  const ids = await getMapIds(page, mapName);

  await page.evaluate(
    async ({ worldId, mapId, baseRevision, document, style }) => {
      const result = await window.worldCraft.maps.save({
        worldId,
        id: mapId,
        document,
        style,
        bounds: null,
        baseRevision,
      });

      if (!result.ok || result.data.status !== 'saved') {
        throw new Error(`No se pudieron guardar las features: ${JSON.stringify(result)}`);
      }
    },
    {
      ...ids,
      document: buildMapDocument(),
      style: createDefaultMapStyle(),
    },
  );
}

async function setViewport(
  app: ElectronApplication,
  page: Page,
  width: number,
  height: number,
): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, size) => {
      const main = BrowserWindow.getAllWindows()[0];

      if (main === undefined) {
        throw new Error('No hay ventana principal.');
      }

      main.setContentSize(size.width, size.height);
    },
    { width, height },
  );
  await expect
    .poll(() => page.evaluate(() => window.innerWidth))
    .toBe(width);
}

async function expectNoOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
  }));

  expect(metrics.documentWidth, JSON.stringify(metrics)).toBeLessThanOrEqual(
    metrics.clientWidth,
  );
  expect(metrics.bodyWidth, JSON.stringify(metrics)).toBeLessThanOrEqual(
    metrics.clientWidth,
  );
}

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  if ((await page.locator('html').getAttribute('data-theme')) === theme) {
    return;
  }

  await page
    .getByRole('button', { name: /Cambiar el tema de la interfaz/ })
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function expectAxeClean(page: Page, label: string): Promise<void> {
  const axe = await analyzeWithAxe(page, {}, '#wc-main');
  const blocking = axe.violations.filter(
    (violation) =>
      violation.impact === 'critical' || violation.impact === 'serious',
  );

  expect(blocking, `${label}: ${JSON.stringify(blocking)}`).toEqual([]);
}

async function saveEvidence(
  page: Page,
  name: string,
  fullPage = false,
): Promise<void> {
  await page.screenshot({
    path: `${QA_EVIDENCE_DIR}/${name}.png`,
    fullPage,
  });
}

test('CRUD de mapas, papelera, búsqueda y apertura del visor', async ({
  page,
}) => {
  await createWorld(page);
  await openMaps(page);

  await expect(
    page.getByRole('heading', {
      level: 2,
      name: messages.maps.list.emptyTitle,
    }),
  ).toBeVisible();

  await createMap(page, MAP_NAME, 'Costa y bajíos del norte.');

  // Editar datos sin mover la tarjeta.
  await page
    .getByRole('button', {
      name: messages.maps.card.actionsNamed(MAP_NAME),
    })
    .click();
  await page.getByRole('menuitem', { name: messages.maps.card.edit }).click();

  const editDialog = page.getByRole('dialog', {
    name: messages.maps.form.editTitle,
  });
  const editName = editDialog.getByLabel(messages.maps.form.nameLabel, {
    exact: false,
  });

  await expect(editName).toHaveValue(MAP_NAME);
  await editName.fill('Costa este');
  await editDialog
    .getByRole('button', { name: messages.maps.form.editSubmit })
    .click();
  await expect(
    page.getByRole('heading', { level: 3, name: 'Costa este' }),
  ).toBeVisible();
  await dismissToasts(page);

  // Duplicar.
  await page
    .getByRole('button', {
      name: messages.maps.card.actionsNamed('Costa este'),
    })
    .click();
  await page
    .getByRole('menuitem', { name: messages.maps.card.duplicate })
    .click();

  const duplicateDialog = page.getByRole('dialog', {
    name: messages.maps.duplicate.title('Costa este'),
  });

  await expect(
    duplicateDialog.getByLabel(messages.maps.duplicate.nameLabel, {
      exact: false,
    }),
  ).toHaveValue(messages.maps.duplicate.defaultName('Costa este'));
  await duplicateDialog
    .getByRole('button', { name: messages.maps.duplicate.submit })
    .click();
  await expect(
    page.getByRole('heading', {
      level: 3,
      name: messages.maps.duplicate.defaultName('Costa este'),
    }),
  ).toBeVisible();
  await dismissToasts(page);

  // Eliminar la copia deja intacta la original.
  await page
    .getByRole('button', {
      name: messages.maps.card.actionsNamed(
        messages.maps.duplicate.defaultName('Costa este'),
      ),
    })
    .click();
  await page.getByRole('menuitem', { name: messages.maps.card.delete }).click();
  const deleteDialog = page.getByRole('dialog', {
    name: messages.maps.delete.title(
      messages.maps.duplicate.defaultName('Costa este'),
    ),
  });

  await deleteDialog
    .getByRole('button', { name: messages.maps.delete.submit })
    .click();
  await expect(
    page.getByRole('heading', { level: 3, name: 'Costa este', exact: true }),
  ).toBeVisible();
  await dismissToasts(page);

  // Papelera: aparece el grupo de mapas y se puede restaurar.
  await page
    .getByRole('navigation', { name: messages.shell.navigationLabel })
    .getByRole('button', { name: messages.shell.views.trash })
    .click();

  const mapTrashGroup = page.locator('[data-trash-group="maps"]');

  await expect(mapTrashGroup).toBeVisible();
  await expect(
    mapTrashGroup.getByText(messages.maps.duplicate.defaultName('Costa este')),
  ).toBeVisible();
  await page
    .getByRole('button', {
      name: messages.trash.row.restoreNamed(
        messages.maps.duplicate.defaultName('Costa este'),
      ),
    })
    .click();
  await expect(
    page.getByText(
      messages.trash.row.restored(
        messages.maps.duplicate.defaultName('Costa este'),
      ),
    ),
  ).toBeVisible();
  await dismissToasts(page);

  // La restauración devuelve el mapa a la lista.
  await openMapsFromWorlds(page);
  await expect(
    page.getByRole('heading', {
      level: 3,
      name: messages.maps.duplicate.defaultName('Costa este'),
    }),
  ).toBeVisible();

  // La búsqueda encuentra el mapa y lo abre en el visor tras abrir el mundo.
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: messages.palette.title });

  await palette
    .getByRole('option', { name: new RegExp(messages.palette.commands.search) })
    .click();

  const searchInput = page.getByRole('searchbox', {
    name: messages.search.inputLabel,
  });

  await searchInput.fill(messages.maps.duplicate.defaultName('Costa este'));
  const hit = page
    .locator('.wc-search-hit')
    .filter({ hasText: messages.maps.duplicate.defaultName('Costa este') });

  await expect(hit.first()).toBeVisible();
  await hit.first().click();
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: messages.maps.duplicate.defaultName('Costa este'),
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('[data-map-ready="true"]')).toBeVisible({
    timeout: 30_000,
  });

  const axe = await analyzeWithAxe(page, {}, '#wc-main');
  const blocking = axe.violations.filter(
    (violation) =>
      violation.impact === 'critical' || violation.impact === 'serious',
  );

  expect(blocking, JSON.stringify(blocking)).toEqual([]);
});

test('restaurar un mapa homónimo avisa, conserva la fila y devuelve el foco', async ({
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);

  // Elimina el primer mapa y crea otro con el mismo nombre: se permite porque
  // el borrado lógico queda fuera de `findByName`.
  await page
    .getByRole('button', {
      name: messages.maps.card.actionsNamed(MAP_NAME),
    })
    .click();
  await page.getByRole('menuitem', { name: messages.maps.card.delete }).click();
  await page
    .getByRole('dialog', { name: messages.maps.delete.title(MAP_NAME) })
    .getByRole('button', { name: messages.maps.delete.submit })
    .click();
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: messages.maps.list.emptyTitle,
    }),
  ).toBeVisible();
  await dismissToasts(page);

  await createMap(page, MAP_NAME);

  await page
    .getByRole('navigation', { name: messages.shell.navigationLabel })
    .getByRole('button', { name: messages.shell.views.trash })
    .click();

  const row = page
    .locator('[data-trash-kind="map"]')
    .filter({ hasText: MAP_NAME });
  const restore = row.getByRole('button', {
    name: messages.trash.row.restoreNamed(MAP_NAME),
  });

  await expect(row).toBeVisible();
  await restore.click();

  await expect(row.getByText(messages.trash.row.nameTaken)).toBeVisible();
  await expect(row).toBeVisible();
  await expect(restore).toBeFocused();
  await expect(
    page.getByText(messages.trash.row.restored(MAP_NAME)),
  ).toHaveCount(0);

  // La lista del mundo sigue mostrando un único «Costa norte» vivo.
  await openMapsFromWorlds(page);
  await expect(
    page.getByRole('heading', {
      level: 3,
      name: MAP_NAME,
      exact: true,
    }),
  ).toHaveCount(1);
});

test('el panel de capas se pliega, se despliega y el lienzo crece', async ({
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await openMap(page);

  const panel = page.locator('#wc-map-layers');
  const toggle = page.getByRole('button', {
    name: messages.maps.viewer.layersToggle,
    exact: true,
  });
  const frame = page.locator('.wc-map-viewer__canvas-frame');

  await expect(panel).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  const openWidth = await frame.evaluate(
    (element) => element.getBoundingClientRect().width,
  );

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(panel).toHaveAttribute('hidden', '');
  await expect(panel).toBeHidden();

  const closedWidth = await frame.evaluate(
    (element) => element.getBoundingClientRect().width,
  );

  expect(closedWidth).toBeGreaterThan(openWidth + 100);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toBeVisible();

  const restoredWidth = await frame.evaluate(
    (element) => element.getBoundingClientRect().width,
  );

  expect(Math.abs(restoredWidth - openWidth)).toBeLessThanOrEqual(2);
});

test('mostrar todas las capas con el panel cerrado abre el panel y enfoca la primera capa', async ({
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedFeatures(page);
  await openMap(page);

  const panel = page.locator('#wc-map-layers');
  const toggle = page.getByRole('button', {
    name: messages.maps.viewer.layersToggle,
    exact: true,
  });
  const checkboxes = panel.getByRole('checkbox');

  for (let index = 0; index < 3; index += 1) {
    await checkboxes.nth(index).uncheck();
  }

  await expect(
    page.getByText(messages.maps.viewer.allHiddenTitle),
  ).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(panel).toBeHidden();

  await page
    .getByRole('button', { name: messages.maps.viewer.showAllLayers })
    .click();

  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toBeVisible();
  await expect(checkboxes.nth(0)).toBeFocused();
  await expect(checkboxes.nth(0)).toBeChecked();
  await expect(
    page.getByText(messages.maps.viewer.allHiddenTitle),
  ).toHaveCount(0);
});

test('visor: 500 elementos, capas, teclado, temas, miniatura y sin red', async ({
  page,
}) => {
  const httpRequests: string[] = [];
  const pageErrors: string[] = [];

  page.on('request', (request) => {
    if (/^https?:/i.test(request.url())) {
      httpRequests.push(request.url());
    }
  });
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedFeatures(page);
  await openMap(page);

  await expect(page.locator('.maplibregl-canvas')).toHaveCount(1);
  await page.waitForTimeout(500);

  const workers = page.workers().map((worker) => worker.url());

  expect(
    workers.some((url) => /maplibregl-gl-worker-[\w-]+\.js$|maplibre-gl-worker-[\w-]+\.js$/.test(url)),
  ).toBe(true);

  // Panel y resumen de capas.
  const layers = page.locator('#wc-map-layers');

  await expect(layers).toBeVisible();
  await expect(
    layers.getByText(messages.maps.viewer.layerSummary('3', '3')),
  ).toBeVisible();
  await expect(layers.getByText(messages.maps.viewer.layersNote)).toBeVisible();

  // Zoom con botón y encuadre con «0» desde el lienzo.
  const zoomStatus = page.locator('.wc-map-viewer__status');
  const initialZoom = await zoomStatus.textContent();

  await page.getByRole('button', { name: messages.maps.viewer.zoomIn }).click();
  await expect
    .poll(() => zoomStatus.textContent())
    .not.toBe(initialZoom);

  await page.locator('.maplibregl-canvas').click();
  await page.evaluate(() => {
    document
      .querySelector<HTMLElement>('.maplibregl-canvas-container')
      ?.focus();
  });
  await expect(page.locator('.maplibregl-canvas-container')).toHaveAttribute(
    'role',
    'application',
  );
  await expect(page.locator('.maplibregl-canvas-container')).toHaveAttribute(
    'aria-keyshortcuts',
    'ArrowUp ArrowDown ArrowLeft ArrowRight + - 0',
  );
  await page.keyboard.press('0');
  await expect
    .poll(() => zoomStatus.textContent())
    .not.toBe(initialZoom);

  // Todas ocultas y mostrar todas.
  const checkboxes = layers.getByRole('checkbox');

  for (let index = 0; index < 3; index += 1) {
    await checkboxes.nth(index).uncheck();
  }

  await expect(
    page.getByText(messages.maps.viewer.allHiddenTitle),
  ).toBeVisible();
  await page
    .getByRole('button', { name: messages.maps.viewer.showAllLayers })
    .click();
  await expect(
    page.getByText(messages.maps.viewer.allHiddenTitle),
  ).toHaveCount(0);
  await expect(checkboxes.nth(0)).toBeFocused();

  // El cambio de tema no recrea el mapa ni mueve la cámara.
  const canvasMarked = await page.evaluate(() => {
    const canvas = document.querySelector('.maplibregl-canvas');

    if (canvas === null) {
      return false;
    }

    (canvas as HTMLElement & { __wcMarker?: string }).__wcMarker = 'vivo';
    return true;
  });

  expect(canvasMarked).toBe(true);
  await page
    .getByRole('button', { name: /Cambiar el tema de la interfaz/ })
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(1);
  expect(
    await page.evaluate(
      () =>
        (
          document.querySelector('.maplibregl-canvas') as
            | (HTMLElement & { __wcMarker?: string })
            | null
        )?.__wcMarker ?? null,
    ),
  ).toBe('vivo');

  const axe = await analyzeWithAxe(page, {}, '#wc-main');
  const blocking = axe.violations.filter(
    (violation) =>
      violation.impact === 'critical' || violation.impact === 'serious',
  );

  expect(blocking, JSON.stringify(blocking)).toEqual([]);

  // Miniatura explícita desde el menú. Se repite cinco veces para comprobar
  // que no quedan contextos WebGL vivos ni contenedores huérfanos.
  for (let capture = 0; capture < 5; capture += 1) {
    await page
      .getByRole('button', { name: messages.maps.viewer.thumbnail.menuLabel })
      .click();
    await page
      .getByRole('menuitem', { name: messages.maps.viewer.thumbnail.action })
      .click();
    await expect(
      page.getByText(messages.maps.viewer.thumbnail.success),
    ).toBeVisible({ timeout: 30_000 });
    await dismissToasts(page);
  }

  await page
    .getByRole('button', { name: messages.maps.viewer.back })
    .click();
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: messages.maps.list.title,
      exact: true,
    }),
  ).toBeVisible();

  const thumbnail = page.locator('.wc-map-card__image');

  await expect(thumbnail).toBeVisible();
  await expect(thumbnail).toHaveAttribute(
    'src',
    /^wc-asset:\/\/thumb\//,
  );

  // Recarga: la miniatura sigue guardada.
  await page.reload();
  await expect(
    page.getByRole('heading', { level: 1, name: messages.shell.views.home }),
  ).toBeVisible();
  await openMapsFromWorlds(page);
  await expect(page.locator('.wc-map-card__image')).toBeVisible();

  expect(httpRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('axe y capturas estables de lista y visor en ambos temas', async ({
  page,
}) => {
  await mkdir(QA_EVIDENCE_DIR, { recursive: true });

  await createWorld(page);
  await openMaps(page);

  // Lista vacía · Claro y Oscuro.
  await setTheme(page, 'light');
  await expectAxeClean(page, 'lista vacía Claro');
  await saveEvidence(page, 'list-empty-light', true);

  await setTheme(page, 'dark');
  await expectAxeClean(page, 'lista vacía Oscuro');
  await saveEvidence(page, 'list-empty-dark', true);

  // Lista llena · Claro y Oscuro.
  await setTheme(page, 'light');
  await createMap(page, MAP_NAME);
  await expectAxeClean(page, 'lista llena Claro');
  await saveEvidence(page, 'list-full-light', true);

  await setTheme(page, 'dark');
  await expectAxeClean(page, 'lista llena Oscuro');
  await saveEvidence(page, 'list-full-dark', true);

  // Visor vacío · Claro y Oscuro.
  await setTheme(page, 'light');
  await openMap(page);
  await expectAxeClean(page, 'visor vacío Claro');
  await saveEvidence(page, 'viewer-empty-light');

  await setTheme(page, 'dark');
  await page.waitForTimeout(300);
  await expectAxeClean(page, 'visor vacío Oscuro');
  await saveEvidence(page, 'viewer-empty-dark');

  await setTheme(page, 'light');
  await page
    .getByRole('button', { name: messages.maps.viewer.back })
    .click();
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: messages.maps.list.title,
      exact: true,
    }),
  ).toBeVisible();

  // Visor listo y todo oculto · Claro y Oscuro.
  await seedFeatures(page);
  await openMap(page);
  await expectAxeClean(page, 'visor listo Claro');
  await saveEvidence(page, 'viewer-ready-light');

  await setTheme(page, 'dark');
  await page.waitForTimeout(300);
  await expectAxeClean(page, 'visor listo Oscuro');
  await saveEvidence(page, 'viewer-ready-dark');

  const layers = page.locator('#wc-map-layers');
  const checkboxes = layers.getByRole('checkbox');

  for (let index = 0; index < 3; index += 1) {
    await checkboxes.nth(index).uncheck();
  }

  await expect(
    page.getByText(messages.maps.viewer.allHiddenTitle),
  ).toBeVisible();
  await expectAxeClean(page, 'visor todo oculto Oscuro');
  await saveEvidence(page, 'viewer-hidden-dark');

  await setTheme(page, 'light');
  await page.waitForTimeout(300);
  await expectAxeClean(page, 'visor todo oculto Claro');
  await saveEvidence(page, 'viewer-hidden-light');
});

test('layout de lista y visor a 1024, 1280 y 1600 con contenido largo', async ({
  electronApp,
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, LONG_NAME, LONG_DESCRIPTION);

  await expectNoOverflow(page);

  const card = page.getByRole('heading', { level: 3, name: LONG_NAME });

  await expect(card).toBeVisible();
  expect((await card.textContent())?.length).toBe(LONG_NAME.length);
  await expect(
    page.locator('.wc-map-card__description'),
  ).toHaveAttribute('title', LONG_DESCRIPTION);

  const plan: readonly { width: number; height: number; panel: number }[] = [
    { width: 1024, height: 700, panel: 240 },
    { width: 1280, height: 800, panel: 280 },
    { width: 1600, height: 900, panel: 280 },
  ];

  for (const entry of plan) {
    await setViewport(electronApp, page, entry.width, entry.height);
    await expectNoOverflow(page);

    const gridColumns = await page.evaluate(() => {
      const grid = document.querySelector<HTMLElement>('.wc-map-grid');

      return grid === null
        ? 0
        : getComputedStyle(grid).gridTemplateColumns
            .split(' ')
            .filter((track) => track.trim().length > 0).length;
    });
    const expectedColumns = entry.width === 1024 ? 2 : entry.width === 1280 ? 3 : 4;

    expect(gridColumns, `${entry.width}: columnas de la rejilla`).toBe(
      expectedColumns,
    );

    await openMap(page, LONG_NAME);
    await expectNoOverflow(page);

    const metrics = await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>(
        '.wc-map-viewer__canvas-frame',
      );
      const panel = document.querySelector<HTMLElement>('#wc-map-layers');

      return {
        canvas: frame?.getBoundingClientRect().width ?? 0,
        panel: panel?.getBoundingClientRect().width ?? 0,
      };
    });

    expect(metrics.canvas, `${entry.width}: lienzo`).toBeGreaterThanOrEqual(
      480,
    );
    expect(
      Math.abs(metrics.panel - entry.panel),
      `${entry.width}: panel`,
    ).toBeLessThanOrEqual(1);

    await page
      .getByRole('button', { name: messages.maps.viewer.back })
      .click();
    await expect(
      page.getByRole('heading', {
      level: 2,
      name: messages.maps.list.title,
      exact: true,
    }),
    ).toBeVisible();
  }

  // El rail plegado a 1024 amplía el lienzo sin recortar la página.
  await setViewport(electronApp, page, 1024, 700);
  await page.getByRole('button', { name: messages.shell.collapse }).click();
  await openMap(page, LONG_NAME);
  await expectNoOverflow(page);
  expect(
    await page.evaluate(
      () =>
        document
          .querySelector<HTMLElement>('.wc-map-viewer__canvas-frame')
          ?.getBoundingClientRect().width ?? 0,
    ),
  ).toBeGreaterThanOrEqual(480);
});
