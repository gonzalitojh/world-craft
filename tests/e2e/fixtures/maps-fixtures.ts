import { mkdir } from 'node:fs/promises';

import type { ElectronApplication, Page } from '@playwright/test';

import { es as messages } from '../../../src/renderer/messages/es';
import type { AnyMapDocument } from '../../../src/shared/maps/document-dispatch';
import {
  createDefaultMapStyle,
  type MapStyle,
} from '../../../src/shared/maps/style';

import { analyzeWithAxe } from './axe';
import { expect } from './electron-app';

/**
 * Helpers compartidos de los E2E de mapas (#153 y #235).
 *
 * Centraliza la navegación de escritorio (mundo → mapas), la siembra de
 * documentos por la API tipada para el editor raster y las comprobaciones de
 * tema, accesibilidad, ventana y lista. Los tests no dependen de rutas ni de
 * tiempos fijos: esperan atributos `data-*` estables.
 */

const WORLD_NAME = 'Las Mareas Grises';
export const MAP_NAME = 'Costa norte';
export const LONG_NAME = 'Costa'.repeat(24);
export const LONG_DESCRIPTION = 'Bajíos,rutas,faros.'
  .repeat(60)
  .slice(0, 1_000);
const QA_EVIDENCE_DIR = 'test-results/qa-154';

/** Ámbito de un mapa para sembrar documentos por IPC. */
interface MapScope {
  readonly worldId: string;
  readonly mapId: string;
  readonly revision: number;
}

/** Entrada de `seedDocument`; admite documentos v3 y v4. */
interface SeedDocumentInput {
  readonly document: AnyMapDocument;
  readonly style?: MapStyle;
  readonly mapName?: string;
}

export async function dismissToasts(page: Page): Promise<void> {
  const closeButtons = page.getByRole('button', { name: /^Cerrar aviso/ });

  while ((await closeButtons.count()) > 0) {
    await closeButtons.first().click();
  }
}

export async function createWorld(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: messages.worlds.actions.create })
    .first()
    .click();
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

export async function openMaps(page: Page): Promise<void> {
  await page
    .getByRole('navigation', {
      name: messages.shell.worldNav.label,
    })
    .getByRole('button', { name: messages.shell.worldNav.maps })
    .click();
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: messages.maps.list.title,
      exact: true,
    }),
  ).toBeVisible();
}

export async function openMapsFromWorlds(page: Page): Promise<void> {
  await openWorld(page);
  await openMaps(page);
}

/**
 * Crea un mapa v3 por API y refresca la lista.
 *
 * La UI crea siempre documentos v4 (#202) y el servicio no permite cambiar la
 * versión de un documento existente. Este helper sirve solo a los E2E de
 * lista/CRUD/papelera: el alta se hace por IPC; los E2E raster crean v4 desde
 * la interfaz.
 */
export async function createMap(
  page: Page,
  name: string,
  description?: string,
): Promise<void> {
  await page.evaluate(
    async ({ worldName, mapName, mapDescription }) => {
      const worlds = await window.worldCraft.worlds.list();

      if (!worlds.ok) {
        throw new Error('No se pudieron listar los mundos.');
      }

      const world = worlds.data.find((entry) => entry.name === worldName);

      if (world === undefined) {
        throw new Error(`No existe el mundo ${worldName}.`);
      }

      const created = await window.worldCraft.maps.create({
        worldId: world.id,
        name: mapName,
        description: mapDescription,
        documentVersion: 3,
      });

      if (!created.ok || created.data.status !== 'created') {
        throw new Error(`No se pudo crear el mapa: ${JSON.stringify(created)}`);
      }
    },
    {
      worldName: WORLD_NAME,
      mapName: name,
      mapDescription: description ?? null,
    },
  );

  await openMapsFromWorlds(page);
  await expect(
    page.getByRole('heading', { level: 3, name, exact: true }),
  ).toBeVisible();
}

/** Vuelve a la lista de mapas desde el editor. */
export async function backToMaps(page: Page): Promise<void> {
  const root = page.locator('.wc-map-editor');

  // El autoguardado puede estar en vuelo al salir: se espera a que el estado
  // se estabilice para que «Volver» no abra el diálogo de descarte.
  if ((await root.count()) > 0) {
    await expect
      .poll(() => root.getAttribute('data-save-state'), { timeout: 20_000 })
      .toMatch(/^(idle|saved)$/);
  }

  const listTitle = page.getByRole('heading', {
    level: 2,
    name: messages.maps.list.title,
    exact: true,
  });
  const exitDialog = page.getByRole('dialog', {
    name: messages.maps.editor.exit.title,
  });

  await page
    .getByRole('button', { name: messages.maps.editor.back })
    .first()
    .click();

  // Si el estado seguía sucio (por ejemplo, un encuadre recién paneado), el
  // editor pide confirmación: se descarta con la doble confirmación del
  // contrato (§6.4) y se sigue a la lista.
  await Promise.race([
    listTitle.waitFor({ state: 'visible', timeout: 20_000 }),
    exitDialog.waitFor({ state: 'visible', timeout: 20_000 }),
  ]);

  if (await exitDialog.isVisible()) {
    const discard = exitDialog.getByRole('button', {
      name: messages.maps.editor.exit.discard,
    });

    await discard.click();
    await expect(
      exitDialog.getByText(messages.maps.editor.exit.discardConfirm),
    ).toBeVisible();
    await discard.click();
  }

  await expect(listTitle).toBeVisible();
}

/** Lee el ámbito (mundo/mapa/revisión) por la API tipada. */
async function getMapScope(page: Page, mapName = MAP_NAME): Promise<MapScope> {
  return page.evaluate(
    async ({ worldName, targetMapName }) => {
      const worlds = await window.worldCraft.worlds.list();

      if (!worlds.ok) {
        throw new Error('No se pudieron listar los mundos.');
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
        revision: detail.data.revision,
      };
    },
    { worldName: WORLD_NAME, targetMapName: mapName },
  );
}

/** Siembra un documento por la API y devuelve la revisión resultante. */
export async function seedDocument(
  page: Page,
  input: SeedDocumentInput,
): Promise<number> {
  const scope = await getMapScope(page, input.mapName ?? MAP_NAME);

  return page.evaluate(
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
        throw new Error(
          `No se pudo sembrar el documento: ${JSON.stringify(result)}`,
        );
      }

      return result.data.map.revision;
    },
    {
      ...scope,
      baseRevision: scope.revision,
      document: input.document,
      style: input.style ?? createDefaultMapStyle(),
    },
  );
}

export async function setViewport(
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
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
}

export async function expectNoOverflow(page: Page): Promise<void> {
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

export async function setTheme(
  page: Page,
  theme: 'light' | 'dark',
): Promise<void> {
  if ((await page.locator('html').getAttribute('data-theme')) === theme) {
    return;
  }

  await page
    .getByRole('button', { name: /Cambiar el tema de la interfaz/ })
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

export async function expectAxeClean(page: Page, label: string): Promise<void> {
  const axe = await analyzeWithAxe(page, {}, '#wc-main');
  const blocking = axe.violations.filter(
    (violation) =>
      violation.impact === 'critical' || violation.impact === 'serious',
  );

  expect(blocking, `${label}: ${JSON.stringify(blocking)}`).toEqual([]);
}

/** Captura de evidencia; `test-results/` está en `.gitignore`. */
export async function saveEvidence(
  page: Page,
  name: string,
  fullPage = false,
): Promise<void> {
  await mkdir(QA_EVIDENCE_DIR, { recursive: true });
  await page.screenshot({
    path: `${QA_EVIDENCE_DIR}/${name}.png`,
    fullPage,
  });
}
