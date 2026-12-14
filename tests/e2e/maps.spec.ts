import { es as messages } from '../../src/renderer/messages/es';

import { expect, test } from './fixtures/electron-app';
import {
  LONG_DESCRIPTION,
  LONG_NAME,
  MAP_NAME,
  createMap,
  createWorld,
  dismissToasts,
  expectAxeClean,
  expectNoOverflow,
  openMaps,
  openMapsFromWorlds,
  saveEvidence,
  setTheme,
  setViewport,
} from './fixtures/maps-fixtures';

/**
 * E2E de la lista de mapas: CRUD, papelera, búsqueda, axe y layout.
 *
 * Cubre el alta, edición, duplicado y borrado; la restauración desde la
 * papelera; la búsqueda desde la paleta; las capturas y axe en ambos temas y la
 * rejilla a 1024/1280/1600 con contenido largo. El editor vectorial se retiró
 * en #235; las pruebas del editor viven en los specs `map-editor-raster*`.
 */

test('CRUD de mapas, papelera, búsqueda y apertura del mapa', async ({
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

  // La búsqueda encuentra el mapa y lo abre.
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

test('axe y capturas estables de la lista en ambos temas', async ({ page }) => {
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
});

test('layout de lista a 1024, 1280 y 1600 con contenido largo', async ({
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
    columns: number;
  }[] = [
    { width: 1024, height: 700, columns: 2 },
    { width: 1280, height: 800, columns: 3 },
    { width: 1600, height: 900, columns: 4 },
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
  }
});
