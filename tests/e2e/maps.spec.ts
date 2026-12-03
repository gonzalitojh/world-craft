import type { Page } from '@playwright/test';

import type { MapDocument } from '../../src/shared/maps/document';
import {
  MAP_DOCUMENT_FORMAT,
  MAP_DOCUMENT_VERSION,
  createDefaultMapLayers,
} from '../../src/shared/maps/document';
import { es as messages } from '../../src/renderer/messages/es';

import { expect, test } from './fixtures/electron-app';
import {
  LONG_DESCRIPTION,
  LONG_NAME,
  MAP_NAME,
  backToMaps,
  canvasFrame,
  createMap,
  createWorld,
  dismissToasts,
  editorPanel,
  editorRoot,
  expectAxeClean,
  expectNoOverflow,
  layersPanel,
  openMap,
  openMaps,
  openMapsFromWorlds,
  saveEvidence,
  seedDocument,
  setTheme,
  setViewport,
} from './fixtures/maps-fixtures';
import { analyzeWithAxe } from './fixtures/axe';

/**
 * E2E de mapas: lista, CRUD, papelera, búsqueda y editor (#153 → #154).
 *
 * Los flujos de lista y papelera de #153 se conservan. Las pruebas que
 * ejercitaban el visor de solo lectura se reescriben contra el editor: capas
 * editables, panel plegable, miniatura explícita, temas, 500 elementos, layout
 * de escritorio y accesibilidad.
 */

function buildEditorDocument500(): MapDocument {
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

async function seedFeatures(page: Page): Promise<void> {
  await seedDocument(page, { document: buildEditorDocument500() });
}

test('CRUD de mapas, papelera, búsqueda y apertura del editor', async ({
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

  // La búsqueda encuentra el mapa y lo abre en el editor.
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
  await expect(editorRoot(page)).toHaveAttribute('data-editor-status', 'empty');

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

  const panel = editorPanel(page);
  const toggle = page.getByRole('button', {
    name: messages.maps.editor.toolbar.panels,
    exact: true,
  });
  const body = page.locator('.wc-map-editor__body');
  const frame = canvasFrame(page);

  await expect(panel).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(body).toHaveAttribute('data-panels', 'open');

  const openWidth = await frame.evaluate(
    (element) => element.getBoundingClientRect().width,
  );

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(body).toHaveAttribute('data-panels', 'closed');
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

test('capas: ocultar todas, aviso en el lienzo y volver a mostrar', async ({
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedFeatures(page);
  await openMap(page);

  const layers = layersPanel(page);
  const copy = messages.maps.editor.layers;

  await expect(layers.getByText(copy.summary('3', '3'))).toBeVisible();
  await expect(layers.getByText(copy.orderNote)).toBeVisible();

  for (const name of ['Lugares', 'Caminos', 'Regiones']) {
    await layers.getByRole('button', { name: copy.hideNamed(name) }).click();
    await expect(
      page.locator(`li.wc-map-editor__layer[data-visible="false"]`),
    ).toHaveCount(name === 'Lugares' ? 1 : name === 'Caminos' ? 2 : 3);
  }

  await expect(
    page.getByText(messages.maps.editor.canvas.hiddenTitle),
  ).toBeVisible();

  await page
    .getByRole('button', { name: messages.maps.editor.canvas.showAll })
    .click();

  await expect(
    page.getByText(messages.maps.editor.canvas.hiddenTitle),
  ).toHaveCount(0);
  await expect(page.locator('li.wc-map-editor__layer')).toHaveCount(3);
  await expect(
    page.locator('li.wc-map-editor__layer[data-visible="false"]'),
  ).toHaveCount(0);
  await expect(layers.getByText(copy.summary('3', '3'))).toBeVisible();
});

test('editor: 500 elementos, worker local, temas y miniatura sin red', async ({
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

  const root = editorRoot(page);

  await expect(root).toHaveAttribute('data-editor-status', 'ready');
  await expect(root).toHaveAttribute('data-feature-count', '502');
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(1);

  // Worker local de MapLibre: el editor no pide nada a la red.
  await expect
    .poll(
      () =>
        page
          .workers()
          .some((worker) =>
            /maplibre-gl-worker-[\w-]+\.js$/.test(worker.url()),
          ),
      { timeout: 30_000 },
    )
    .toBe(true);

  // Panel y resumen de capas.
  const layers = layersPanel(page);
  const copy = messages.maps.editor.layers;

  await expect(layers.getByText(copy.summary('3', '3'))).toBeVisible();
  await expect(layers.getByText(copy.orderNote)).toBeVisible();

  // Lienzo accesible con atajos.
  const canvasContainer = page.locator('.maplibregl-canvas-container');

  await expect(canvasContainer).toHaveAttribute('role', 'application');
  await expect(canvasContainer).toHaveAttribute(
    'aria-keyshortcuts',
    /Control\+Z/,
  );

  // Todas ocultas y mostrar todas.
  for (const name of ['Lugares', 'Caminos', 'Regiones']) {
    await layers.getByRole('button', { name: copy.hideNamed(name) }).click();
  }

  await expect(
    page.getByText(messages.maps.editor.canvas.hiddenTitle),
  ).toBeVisible();
  await page
    .getByRole('button', { name: messages.maps.editor.canvas.showAll })
    .click();
  await expect(
    page.getByText(messages.maps.editor.canvas.hiddenTitle),
  ).toHaveCount(0);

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
            (HTMLElement & { __wcMarker?: string }) | null
        )?.__wcMarker ?? null,
    ),
  ).toBe('vivo');
  await expect(root).toHaveAttribute('data-map-ready', 'true');

  await expectAxeClean(page, 'editor 500 elementos Oscuro');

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

  await backToMaps(page);

  const thumbnail = page.locator('.wc-map-card__image');

  await expect(thumbnail).toBeVisible();
  await expect(thumbnail).toHaveAttribute('src', /^wc-asset:\/\/thumb\//);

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

test('axe y capturas estables de lista y editor en ambos temas', async ({
  page,
}) => {
  // Con movimiento reducido, las transiciones de color de tema son
  // instantáneas: axe no mide un color intermedio de la animación.
  await page.emulateMedia({ reducedMotion: 'reduce' });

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

  // Editor vacío · Claro y Oscuro.
  await setTheme(page, 'light');
  await openMap(page);
  await expect(editorRoot(page)).toHaveAttribute('data-editor-status', 'empty');
  await expectAxeClean(page, 'editor vacío Claro');
  await saveEvidence(page, 'editor-empty-light');

  await setTheme(page, 'dark');
  await expectAxeClean(page, 'editor vacío Oscuro');
  await saveEvidence(page, 'editor-empty-dark');

  await setTheme(page, 'light');
  await backToMaps(page);

  // Editor listo y todo oculto · Claro y Oscuro.
  await seedFeatures(page);
  await openMap(page);
  await expect(editorRoot(page)).toHaveAttribute('data-editor-status', 'ready');
  await expectAxeClean(page, 'editor listo Claro');
  await saveEvidence(page, 'editor-ready-light');

  await setTheme(page, 'dark');
  await expectAxeClean(page, 'editor listo Oscuro');
  await saveEvidence(page, 'editor-ready-dark');

  for (const name of ['Lugares', 'Caminos', 'Regiones']) {
    await layersPanel(page)
      .getByRole('button', {
        name: messages.maps.editor.layers.hideNamed(name),
      })
      .click();
  }

  await expect(
    page.getByText(messages.maps.editor.canvas.hiddenTitle),
  ).toBeVisible();
  await expectAxeClean(page, 'editor todo oculto Oscuro');
  await saveEvidence(page, 'editor-hidden-dark');

  await setTheme(page, 'light');
  await expectAxeClean(page, 'editor todo oculto Claro');
  await saveEvidence(page, 'editor-hidden-light');
});

test('layout de lista y editor a 1024, 1280 y 1600 con contenido largo', async ({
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
  await expect(page.locator('.wc-map-card__description')).toHaveAttribute(
    'title',
    LONG_DESCRIPTION,
  );

  const plan: readonly {
    width: number;
    height: number;
    panel: number;
    columns: number;
  }[] = [
    { width: 1024, height: 700, panel: 240, columns: 2 },
    { width: 1280, height: 800, panel: 280, columns: 3 },
    { width: 1600, height: 900, panel: 320, columns: 4 },
  ];

  for (const entry of plan) {
    await setViewport(electronApp, page, entry.width, entry.height);
    await expectNoOverflow(page);

    const gridColumns = await page.evaluate(() => {
      const grid = document.querySelector<HTMLElement>('.wc-map-grid');

      return grid === null
        ? 0
        : getComputedStyle(grid)
            .gridTemplateColumns.split(' ')
            .filter((track) => track.trim().length > 0).length;
    });

    expect(gridColumns, `${entry.width}: columnas de la rejilla`).toBe(
      entry.columns,
    );

    await openMap(page, LONG_NAME);
    await expectNoOverflow(page);
    await expect(editorRoot(page)).toHaveAttribute(
      'data-editor-status',
      'empty',
    );

    const metrics = await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>(
        '.wc-map-viewer__canvas-frame',
      );
      const panel = document.querySelector<HTMLElement>('#wc-map-editor-panel');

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

    // Evidencia de los dos temas en cada ancho de ventana.
    await saveEvidence(page, `editor-layout-${entry.width}-light`);
    await setTheme(page, 'dark');
    await saveEvidence(page, `editor-layout-${entry.width}-dark`);
    await setTheme(page, 'light');

    await backToMaps(page);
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
