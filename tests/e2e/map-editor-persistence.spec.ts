import type { ElectronApplication } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';

import { expect, launchElectronApp, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  canvasBox,
  createMap,
  createWorld,
  editorRoot,
  openMap,
  openMaps,
  openWorld,
  readDocument,
  readRevision,
  waitForFeatureCount,
  waitForSaveState,
} from './fixtures/maps-fixtures';

/**
 * Preservación de mapas al reiniciar la aplicación (#154).
 *
 * Cierra Electron y lo relanza sobre el **mismo** `userDataDir`, sin borrar nada
 * entre arranques: el documento y la revisión deben sobrevivir al reinicio,
 * igual que en la prueba de preferencias. «Funciona en mi máquina» no cuenta;
 * esta es la evidencia de la DoD.
 */

const running = new Set<ElectronApplication>();

test.afterEach(async () => {
  for (const application of running) {
    running.delete(application);
    await application.close().catch(() => {});
  }
});

async function launch(userDataDir: string) {
  const launched = await launchElectronApp(userDataDir);

  running.add(launched.electronApp);

  return launched;
}

async function stop(application: ElectronApplication): Promise<void> {
  running.delete(application);
  await application.close();
}

test('el documento y la revisión sobreviven a un reinicio de la aplicación', async ({
  userDataDir,
}) => {
  test.setTimeout(180_000);

  // --- Arranque 1: crear mundo, mapa y dibujar un punto -------------------
  const first = await launch(userDataDir);
  const page = first.page;

  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await openMap(page);

  const box = await canvasBox(page);

  await page
    .getByRole('button', { name: messages.maps.editor.toolbar.point })
    .click();
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.7);

  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');

  const savedDocument = await readDocument(page);
  const savedRevision = await readRevision(page);

  expect(savedDocument?.features).toHaveLength(1);
  expect(savedDocument?.features[0]?.geometry.type).toBe('Point');
  expect(savedRevision).toBeGreaterThanOrEqual(1);

  // El estado `saved` no deja `beforeunload` armado: cerrar es seguro.
  await stop(first.electronApp);

  // --- Arranque 2: mismo userData, sin borrar nada -----------------------
  const second = await launch(userDataDir);
  const reloaded = second.page;

  await openWorld(reloaded);
  await openMaps(reloaded);
  await openMap(reloaded);

  await expect(editorRoot(reloaded)).toHaveAttribute('data-feature-count', '1');
  await expect(editorRoot(reloaded)).toHaveAttribute('data-save-state', 'idle');

  const reopenedDocument = await readDocument(reloaded);
  const reopenedRevision = await readRevision(reloaded);

  expect(reopenedRevision).toBe(savedRevision);
  expect(reopenedDocument?.features).toHaveLength(1);
  expect(reopenedDocument?.features[0]?.id).toBe(
    savedDocument?.features[0]?.id,
  );
  expect(reopenedDocument?.features[0]?.geometry).toEqual(
    savedDocument?.features[0]?.geometry,
  );

  // La capa y su estilo siguen intactos tras el reinicio.
  expect(reopenedDocument?.layers.map((layer) => layer.id)).toEqual(
    savedDocument?.layers.map((layer) => layer.id),
  );

  await stop(second.electronApp);
});
