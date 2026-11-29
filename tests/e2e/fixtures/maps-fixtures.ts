import { mkdir } from 'node:fs/promises';

import type { ElectronApplication, Page } from '@playwright/test';

import { es as messages } from '../../../src/renderer/messages/es';
import type { MapDetail } from '../../../src/shared/contracts/maps';
import {
  MAP_DOCUMENT_FORMAT,
  MAP_DOCUMENT_VERSION,
  createDefaultMapLayers,
  type MapDocument,
  type MapFeature,
  type MapLayer,
} from '../../../src/shared/maps/document';
import {
  createDefaultMapStyle,
  type MapStyle,
} from '../../../src/shared/maps/style';

import { analyzeWithAxe } from './axe';
import { expect } from './electron-app';

/**
 * Helpers compartidos de los E2E de mapas (#153 y #154).
 *
 * Centraliza la navegación de escritorio (mundo → mapas → editor), la siembra y
 * lectura de documentos por la API tipada, la geometría del lienzo y las
 * comprobaciones de tema, accesibilidad, ventana y guardado. Los tests no
 * dependen de rutas ni de tiempos fijos: esperan atributos `data-*` estables.
 */

export const WORLD_NAME = 'Las Mareas Grises';
export const MAP_NAME = 'Costa norte';
export const LONG_NAME = 'Costa'.repeat(24);
export const LONG_DESCRIPTION = 'Bajíos,rutas,faros.'
  .repeat(60)
  .slice(0, 1_000);
export const QA_EVIDENCE_DIR = 'test-results/qa-154';

/** Estado de guardado publicado por el editor. */
export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/** Ámbito de un mapa para sembrar documentos por IPC. */
export interface MapScope {
  readonly worldId: string;
  readonly mapId: string;
  readonly revision: number;
}

/** Entrada de `seedDocument`. */
export interface SeedDocumentInput {
  readonly document: MapDocument;
  readonly style?: MapStyle;
  readonly mapName?: string;
}

/** Constructor de documentos v2 con las capas por defecto. */
export function buildEditorDocument(
  options: {
    readonly layers?: readonly MapLayer[];
    readonly features?: readonly MapFeature[];
  } = {},
): MapDocument {
  return {
    format: MAP_DOCUMENT_FORMAT,
    version: MAP_DOCUMENT_VERSION,
    layers: options.layers ?? createDefaultMapLayers(),
    features: options.features ?? [],
  };
}

export async function dismissToasts(page: Page): Promise<void> {
  const closeButtons = page.getByRole('button', { name: /^Cerrar aviso/ });

  while ((await closeButtons.count()) > 0) {
    await closeButtons.first().click();
  }
}

export async function createWorld(page: Page): Promise<void> {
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

export async function goWorlds(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: messages.shell.navigationLabel })
    .getByRole('button', { name: messages.shell.views.worlds })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: messages.shell.views.worlds }),
  ).toBeVisible();
}

export async function openWorld(page: Page): Promise<void> {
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

export async function openMapsFromWorlds(page: Page): Promise<void> {
  await openWorld(page);
  await openMaps(page);
}

export async function createMap(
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

/** Raíz del editor con sus atributos estables. */
export function editorRoot(page: Page) {
  return page.locator('.wc-map-editor');
}

/** Panel derecho de capas y propiedades. */
export function editorPanel(page: Page) {
  return page.locator('#wc-map-editor-panel');
}

/** Sección de capas. */
export function layersPanel(page: Page) {
  return page.locator('#wc-map-editor-layers');
}

/** Lienzo de MapLibre (el elemento con la clase de la vista). */
export function mapCanvas(page: Page) {
  return page.locator('.wc-map-editor__stage .maplibregl-canvas');
}

/** Marco del lienzo; conserva la clase de #153. */
export function canvasFrame(page: Page) {
  return page.locator('.wc-map-editor__stage .wc-map-viewer__canvas-frame');
}

/**
 * Abre un mapa desde la lista y espera a que el motor esté listo.
 *
 * `data-map-ready` se publica cuando MapLibre, Terra Draw y el documento están
 * montados; en ese momento el lienzo ya acepta clics.
 */
export async function openMap(page: Page, name = MAP_NAME): Promise<void> {
  await page
    .getByRole('button', { name: messages.maps.card.openNamed(name) })
    .click();
  await expect(
    page.getByRole('heading', { level: 2, name, exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-map-ready="true"]')).toBeVisible({
    timeout: 30_000,
  });
}

/** Vuelve a la lista de mapas desde el editor. */
export async function backToMaps(page: Page): Promise<void> {
  const root = editorRoot(page);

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
export async function getMapScope(
  page: Page,
  mapName = MAP_NAME,
): Promise<MapScope> {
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
        revision: detail.data.revision,
      };
    },
    { worldName: WORLD_NAME, targetMapName: mapName },
  );
}

/** Lee el detalle completo del mapa por la API tipada. */
export async function readMapDetail(
  page: Page,
  mapName = MAP_NAME,
): Promise<MapDetail> {
  return page.evaluate(
    async ({ worldName, targetMapName }) => {
      const worlds = await window.worldCraft.worlds.list();

      if (!worlds.ok) {
        throw new Error('No se pudo listar los mundos.');
      }

      const world = worlds.data.find((entry) => entry.name === worldName);
      const maps =
        world === undefined
          ? null
          : await window.worldCraft.maps.list({
              worldId: world.id,
              limit: 200,
            });

      if (world === undefined || maps === null || !maps.ok) {
        throw new Error('No se pudo localizar el mundo o el mapa.');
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

      return detail.data;
    },
    { worldName: WORLD_NAME, targetMapName: mapName },
  );
}

/** Documento guardado del mapa (o `null` si no se pudo validar). */
export async function readDocument(
  page: Page,
  mapName = MAP_NAME,
): Promise<MapDocument | null> {
  const detail = await readMapDetail(page, mapName);

  return detail.document;
}

/** Revisión actual guardada en la base. */
export async function readRevision(
  page: Page,
  mapName = MAP_NAME,
): Promise<number> {
  const detail = await readMapDetail(page, mapName);

  return detail.revision;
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

/** Espera a que el editor publique un estado de guardado. */
export async function waitForSaveState(
  page: Page,
  state: string,
): Promise<void> {
  await expect(editorRoot(page)).toHaveAttribute('data-save-state', state, {
    timeout: 20_000,
  });
}

/** Espera a un recuento de elementos del documento en memoria. */
export async function waitForFeatureCount(
  page: Page,
  count: number,
): Promise<void> {
  await expect(editorRoot(page)).toHaveAttribute(
    'data-feature-count',
    String(count),
  );
}

/** Fila de capa por nombre exacto. */
export function layerRow(page: Page, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return page.locator('li.wc-map-editor__layer').filter({
    has: page
      .locator('.wc-map-editor__layer-name')
      .filter({ hasText: new RegExp(`^${escaped}$`) }),
  });
}

/** Caja del lienzo en píxeles de página. */
export async function canvasBox(
  page: Page,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await mapCanvas(page).boundingBox();

  if (box === null) {
    throw new Error('El lienzo del editor no tiene caja visible.');
  }

  return box;
}

/** Centro del lienzo en píxeles de página. */
export async function canvasCenter(
  page: Page,
): Promise<{ x: number; y: number }> {
  const box = await canvasBox(page);

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Clic en una posición absoluta de la página (p. ej. el lienzo). */
export async function clickAt(
  page: Page,
  position: { readonly x: number; readonly y: number },
): Promise<void> {
  await page.mouse.click(position.x, position.y);
}

/** Arrastre sintético con pasos intermedios. */
export async function dragBy(
  page: Page,
  from: { readonly x: number; readonly y: number },
  delta: { readonly dx: number; readonly dy: number },
  steps = 10,
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + delta.dx, from.y + delta.dy, { steps });
  await page.mouse.up();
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

/**
 * Parchea el diálogo nativo de guardado del proceso principal.
 *
 * Se usa solo en E2E: el producto sigue abriendo el diálogo real. Devuelve una
 * función para restaurar el comportamiento original.
 */
export async function patchSaveDialog(
  app: ElectronApplication,
  filePath: string | null,
): Promise<void> {
  await app.evaluate(({ dialog }, target) => {
    const scope = globalThis as {
      __wcOriginalSaveDialog?: typeof dialog.showSaveDialog;
    };

    scope.__wcOriginalSaveDialog ??= dialog.showSaveDialog;
    dialog.showSaveDialog = (async () =>
      target === null
        ? { canceled: true, filePath: '' }
        : {
            canceled: false,
            filePath: target,
          }) as typeof dialog.showSaveDialog;
  }, filePath);
}

/** Parchea el diálogo nativo de apertura; `null` simula cancelar. */
export async function patchOpenDialog(
  app: ElectronApplication,
  filePath: string | null,
): Promise<void> {
  await app.evaluate(({ dialog }, target) => {
    const scope = globalThis as {
      __wcOriginalOpenDialog?: typeof dialog.showOpenDialog;
    };

    scope.__wcOriginalOpenDialog ??= dialog.showOpenDialog;
    dialog.showOpenDialog = (async () =>
      target === null
        ? { canceled: true, filePaths: [] }
        : {
            canceled: false,
            filePaths: [target],
          }) as typeof dialog.showOpenDialog;
  }, filePath);
}

/** Restaura los diálogos nativos a su implementación real. */
export async function restoreNativeDialogs(
  app: ElectronApplication,
): Promise<void> {
  await app.evaluate(({ dialog }) => {
    const scope = globalThis as {
      __wcOriginalSaveDialog?: typeof dialog.showSaveDialog;
      __wcOriginalOpenDialog?: typeof dialog.showOpenDialog;
    };

    if (scope.__wcOriginalSaveDialog !== undefined) {
      dialog.showSaveDialog = scope.__wcOriginalSaveDialog;
    }

    if (scope.__wcOriginalOpenDialog !== undefined) {
      dialog.showOpenDialog = scope.__wcOriginalOpenDialog;
    }
  });
}
