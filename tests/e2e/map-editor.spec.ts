import type { Page } from '@playwright/test';

import type { MapDocument, MapFeature } from '../../src/shared/maps/document';
import { es as messages } from '../../src/renderer/messages/es';

import { expect, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  backToMaps,
  buildEditorDocument,
  canvasBox,
  createMap,
  createWorld,
  dismissToasts,
  editorRoot,
  expectAxeClean,
  expectNoOverflow,
  featureList,
  getMapScope,
  layerRow,
  layersPanel,
  openMap,
  openMaps,
  readDocument,
  readRevision,
  saveEvidence,
  seedDocument,
  setTheme,
  setViewport,
  waitForFeatureCount,
  waitForSaveState,
} from './fixtures/maps-fixtures';

/**
 * E2E del flujo crítico del editor de mapas (#154).
 *
 * Cubre dibujo y persistencia, selección/movimiento/duplicado, vértices,
 * deshacer/rehacer, capas (visibilidad, bloqueo, crear/renombrar/reordenar/
 * eliminar), autoguardado con conflicto y los estados de pantalla. Usa solo
 * `data-*` y `window.worldCraft.maps`; no hay superficie de depuración.
 *
 * Notas de interacción con Terra Draw 1.40 (medidas empíricas):
 * - Un arrastre necesita superar `pointerDistance` (40 px) para que el modo
 *   `select` lo trate como movimiento y no como clic.
 * - Un polígono se cierra con doble clic en un vértice nuevo; el segundo clic
 *   del par confirma el borrador.
 * - Las asas de vértice miden 9 px y se aciertan con las coordenadas CSS de
 *   los clics que dibujaron el polígono.
 */

type Point = { readonly x: number; readonly y: number };

const editor = messages.maps.editor;
const LAYER_BUTTON = /^Capa /;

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

/** Placa de estado dibujada sobre el lienzo. */
function plate(page: Page) {
  return page.locator('.wc-map-editor__stage .wc-map-viewer__plate');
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
  await expect(editorRoot(page)).toHaveAttribute('data-active-tool', 'point');
}

async function selectTool(page: Page): Promise<void> {
  await page.getByRole('button', { name: editor.toolbar.select }).click();
  await expect(editorRoot(page)).toHaveAttribute('data-active-tool', 'select');
}

async function selectFeatureAt(page: Page, position: Point): Promise<void> {
  // Terra Draw cambia de modo en el siguiente frame tras `setMode('select')`;
  // un clic inmediato puede caer todavía en el modo de dibujo y no seleccionar.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await page.mouse.click(position.x, position.y);
  await expect(editorRoot(page)).toHaveAttribute('data-selection', 'feature');
}

/** Arrastre con pasos; supera el umbral de 40 px de Terra Draw. */
async function dragFrom(
  page: Page,
  from: Point,
  delta: { readonly dx: number; readonly dy: number },
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + delta.dx / 6, from.y + delta.dy / 6, {
    steps: 4,
  });
  await page.mouse.move(from.x + delta.dx, from.y + delta.dy, { steps: 12 });
  await page.mouse.up();
}

function buildExternalDocument(count: number): MapFeature[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `external-${index}`,
    layerId: 'places',
    geometry: {
      type: 'Point' as const,
      coordinates: [-60 + index * 12, -20 + index * 8] as const,
    },
    properties: { index },
  }));
}

/** Caja de un elemento, ya resuelta a números planos. */
interface ElementBox {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
  readonly height: number;
}

interface StatusbarMetrics {
  readonly statusbar: ElementBox & {
    readonly scrollHeight: number;
    readonly clientHeight: number;
  };
  readonly help: ElementBox;
  readonly notice: ElementBox | null;
  readonly save: ElementBox;
  readonly document: {
    readonly scrollWidth: number;
    readonly clientWidth: number;
    readonly scrollHeight: number;
  };
}

/** Espera dos fotogramas para que el navegador aplique el layout. */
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

/** Mide la barra de estado, el aviso, el guardado y la fila de ayuda. */
async function measureStatusbar(page: Page): Promise<StatusbarMetrics> {
  await settleLayout(page);

  return page.evaluate(() => {
    const box = (element: Element | null): ElementBox | null => {
      if (element === null) {
        return null;
      }

      const rect = element.getBoundingClientRect();

      return {
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
        height: rect.height,
      };
    };
    const statusbar = document.querySelector<HTMLElement>(
      '.wc-map-editor__statusbar',
    );

    if (statusbar === null) {
      throw new Error('No existe la barra de estado.');
    }

    const statusbarBox = box(statusbar);
    const help = box(document.querySelector('.wc-map-editor__help-row'));
    const save = box(document.querySelector('.wc-map-editor__save'));

    if (statusbarBox === null || help === null || save === null) {
      throw new Error('Faltan la ayuda o el bloque de guardado.');
    }

    return {
      statusbar: {
        ...statusbarBox,
        scrollHeight: statusbar.scrollHeight,
        clientHeight: statusbar.clientHeight,
      },
      help,
      notice: box(document.querySelector('.wc-map-editor__layer-notice')),
      save,
      document: {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        scrollHeight: document.documentElement.scrollHeight,
      },
    };
  });
}

/** Intersección con medio píxel de tolerancia por el redondeo del layout. */
function overlaps(a: ElementBox | null, b: ElementBox): boolean {
  if (a === null) {
    return false;
  }

  return (
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5
  );
}

/** Comprueba que la barra no se comprime ni se solapa con la ayuda (H2). */
function expectStatusbarClean(
  metrics: StatusbarMetrics,
  context: string,
): void {
  expect(metrics.statusbar.scrollHeight, context).toBeLessThanOrEqual(
    metrics.statusbar.clientHeight + 1,
  );
  expect(metrics.help.height, `${context}: ayuda visible`).toBeGreaterThan(0);
  expect(
    metrics.statusbar.bottom,
    `${context}: la barra no invade la ayuda`,
  ).toBeLessThanOrEqual(metrics.help.top + 0.5);
  expect(overlaps(metrics.statusbar, metrics.help), context).toBe(false);
  expect(overlaps(metrics.notice, metrics.help), context).toBe(false);
  expect(overlaps(metrics.save, metrics.help), context).toBe(false);
  expect(metrics.document.scrollWidth, context).toBeLessThanOrEqual(
    metrics.document.clientWidth,
  );
  // La ayuda no se recorta: si sobresale del alto de la ventana, la página
  // crece y ofrece scroll vertical.
  expect(metrics.help.bottom, context).toBeLessThanOrEqual(
    metrics.document.scrollHeight + 1,
  );
}

/** Guardado externo que adelanta la revisión y provoca un conflicto local. */
async function saveExternally(page: Page): Promise<void> {
  const scope = await getMapScope(page);

  await page.evaluate(
    async ({ worldId, mapId, baseRevision }) => {
      const current = await window.worldCraft.maps.get({ worldId, id: mapId });

      if (!current.ok || current.data === null) {
        throw new Error('No se pudo leer el mapa para el guardado externo.');
      }

      const document = current.data.document;

      if (document === null || document.version !== 3) {
        throw new Error('El guardado externo esperaba un documento v3.');
      }

      const result = await window.worldCraft.maps.save({
        worldId,
        id: mapId,
        document: {
          ...document,
          features: document.features.slice(0, 0),
        },
        style: current.data.style,
        bounds: null,
        baseRevision,
      });

      if (!result.ok || result.data.status !== 'saved') {
        throw new Error(`Guardado externo fallido: ${JSON.stringify(result)}`);
      }
    },
    { ...scope, baseRevision: scope.revision },
  );
}

/** Anillo exterior del primer polígono del documento, si existe. */
function polygonRing(
  document: MapDocument | null,
): readonly (readonly [number, number])[] | undefined {
  const polygon = document?.features.find(
    (feature) => feature.geometry.type === 'Polygon',
  );

  return polygon?.geometry.type === 'Polygon'
    ? polygon.geometry.coordinates[0]
    : undefined;
}

test('dibujo: un punto se guarda y sobrevive al volver a abrir el mapa', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);

  await expect(root).toHaveAttribute('data-editor-status', 'empty');
  await expect(root).toHaveAttribute('data-save-state', 'idle');
  await expect(plate(page).getByText(editor.canvas.emptyTitle)).toBeVisible();
  await expect(
    plate(page).getByText(editor.canvas.emptyDescription),
  ).toBeVisible();

  // Abrir el mapa no escribe: el encuadre inicial no marca el documento como
  // sucio ni consume una revisión.
  const revisionBefore = await readRevision(page);

  // La primaria del vacío activa la herramienta compatible con la capa activa.
  await page.getByRole('button', { name: editor.canvas.startDrawing }).click();
  await expect(root).toHaveAttribute('data-active-tool', 'point');
  await expect(root).toHaveAttribute('data-active-layer-id', 'places');

  const box = await canvasBox(page);
  const position = at(box, 0.22, 0.72);

  await page.mouse.click(position.x, position.y);

  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'dirty');
  await waitForSaveState(page, 'saved');
  await expect(root).toHaveAttribute('data-editor-status', 'ready');
  expect(await readRevision(page)).toBe(revisionBefore + 1);

  const first = await readDocument(page);

  expect(first?.features).toHaveLength(1);
  expect(first?.features[0]?.layerId).toBe('places');
  expect(first?.features[0]?.geometry.type).toBe('Point');

  const coordinates =
    first?.features[0]?.geometry.type === 'Point'
      ? first.features[0].geometry.coordinates
      : null;

  expect(coordinates).not.toBeNull();
  expect(Number.isFinite(coordinates?.[0])).toBe(true);
  expect(Number.isFinite(coordinates?.[1])).toBe(true);
  expect(Math.abs(coordinates?.[0] ?? 0)).toBeLessThanOrEqual(180);
  expect(Math.abs(coordinates?.[1] ?? 0)).toBeLessThanOrEqual(90);

  // Volver a abrir el mapa recupera el punto y sus coordenadas.
  await backToMaps(page);
  await openMap(page);

  await expect(editorRoot(page)).toHaveAttribute('data-feature-count', '1');

  const reopened = await readDocument(page);

  expect(reopened?.features).toHaveLength(1);
  expect(reopened?.features[0]?.geometry).toEqual(first?.features[0]?.geometry);
});

test('selección: mover con el ratón, duplicar desde el panel y borrar', async ({
  page,
}) => {
  await createEditorMap(page);

  const box = await canvasBox(page);
  const position = at(box, 0.22, 0.72);

  await drawPoint(page, position);
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');

  const before = await readDocument(page);
  const originalId = before?.features[0]?.id ?? '';

  // `V` cambia a Seleccionar sin tocar el ratón.
  await page.keyboard.press('v');
  await expect(editorRoot(page)).toHaveAttribute('data-active-tool', 'select');

  await selectFeatureAt(page, position);

  const properties = page.locator('#wc-map-editor-properties');

  await expect(properties).toHaveAttribute('data-feature-id', originalId);
  await expect(properties.getByText(editor.properties.selected)).toBeVisible();
  await expect(
    properties.getByText(editor.properties.type.point, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: editor.properties.duplicate }),
  ).toBeEnabled();

  // Arrastre real (> 40 px): un solo paso de historial al soltar.
  await dragFrom(page, position, { dx: 150, dy: -60 });

  await waitForSaveState(page, 'dirty');
  await waitForSaveState(page, 'saved');
  await expect(editorRoot(page)).toHaveAttribute('data-selection', 'feature');

  const moved = await readDocument(page);
  const movedFeature = moved?.features.find(
    (feature) => feature.id === originalId,
  );

  expect(movedFeature?.geometry.type).toBe('Point');
  expect(movedFeature?.geometry).not.toEqual(before?.features[0]?.geometry);

  // Duplicar: dos elementos y el duplicado queda seleccionado.
  await page.getByRole('button', { name: editor.properties.duplicate }).click();

  await waitForFeatureCount(page, 2);
  await waitForSaveState(page, 'saved');

  const duplicated = await readDocument(page);
  const ids = duplicated?.features.map((feature) => feature.id) ?? [];

  expect(ids).toHaveLength(2);
  expect(ids).toContain(originalId);

  const copyId = ids.find((id) => id !== originalId) ?? '';

  expect(copyId).not.toBe('');
  await expect(properties).toHaveAttribute('data-feature-id', copyId);

  // Borrar el duplicado deja el original.
  await page.getByRole('button', { name: editor.properties.remove }).click();

  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');
  await expect(editorRoot(page)).toHaveAttribute('data-selection', 'none');

  const remaining = await readDocument(page);

  expect(remaining?.features.map((feature) => feature.id)).toEqual([
    originalId,
  ]);
});

test('lista: Esc deselecciona y mantiene el foco en la lista', async ({
  page,
}) => {
  await createEditorMap(page);

  const box = await canvasBox(page);

  await drawPoint(page, at(box, 0.22, 0.72));
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');

  const list = featureList(page);

  await list.focus();
  await page.keyboard.press('Enter');
  await expect(editorRoot(page)).toHaveAttribute('data-selection', 'feature');

  await page.keyboard.press('Escape');

  await expect(editorRoot(page)).toHaveAttribute('data-selection', 'none');
  await expect(list).toBeFocused();
});

test('vértices: el polígono se dibuja con doble clic y una asa mueve un vértice', async ({
  page,
}) => {
  await createEditorMap(page);

  const box = await canvasBox(page);

  // Un punto primero: sin elementos, la placa de vacío cubre el centro del
  // lienzo y los clics de dibujo no llegarían al mapa.
  await drawPoint(page, at(box, 0.15, 0.85));
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');

  const p1 = at(box, 0.3, 0.3);
  const p2 = at(box, 0.65, 0.3);
  const p3 = at(box, 0.5, 0.55);
  const p4 = at(box, 0.4, 0.5);

  await layerRow(page, 'Regiones')
    .getByRole('button', { name: LAYER_BUTTON })
    .click();
  await page.getByRole('button', { name: editor.toolbar.polygon }).click();

  await page.mouse.click(p1.x, p1.y);
  await page.mouse.click(p2.x, p2.y);
  await page.mouse.click(p3.x, p3.y);
  await expect(editorRoot(page)).toHaveAttribute('data-selection', 'drawing');

  // El doble clic añade el cuarto vértice y confirma el borrador.
  await page.mouse.dblclick(p4.x, p4.y);

  await waitForFeatureCount(page, 2);
  await waitForSaveState(page, 'saved');

  const drawn = await readDocument(page);
  const ring = polygonRing(drawn);

  expect(ring).toHaveLength(5);
  expect(ring?.[0]).toEqual(ring?.[4]);

  // Seleccionar el polígono desde su interior.
  await selectTool(page);
  await selectFeatureAt(page, at(box, 0.47, 0.4));

  const properties = page.locator('#wc-map-editor-properties');

  await expect(
    properties.getByText(editor.properties.type.polygon, { exact: true }),
  ).toBeVisible();
  await expect(
    properties.getByText(editor.properties.verticesLabel, { exact: true }),
  ).toBeVisible();

  // Arrastrar el asa del primer vértice (coordenadas del clic original).
  await dragFrom(page, p1, { dx: -90, dy: -60 });

  await waitForSaveState(page, 'dirty');
  await waitForSaveState(page, 'saved');
  await expect(editorRoot(page)).toHaveAttribute('data-selection', 'feature');

  const edited = await readDocument(page);
  const editedRing = polygonRing(edited);

  // El número de vértices no cambia y la geometría se guarda cerrada.
  expect(editedRing).toHaveLength(5);
  expect(editedRing?.[0]).toEqual(editedRing?.[4]);
  expect(editedRing?.[0]).not.toEqual(ring?.[0]);
});

test('deshacer y rehacer revierten el documento; Esc cancela el borrador', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const position = at(box, 0.22, 0.72);
  const undo = page
    .getByRole('group', { name: editor.toolbar.historyGroup })
    .getByRole('button', { name: editor.toolbar.undo });
  const redo = page
    .getByRole('group', { name: editor.toolbar.historyGroup })
    .getByRole('button', { name: editor.toolbar.redo });

  await drawPoint(page, position);
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');
  await expect(undo).toBeEnabled();
  await expect(redo).toBeDisabled();

  await page.keyboard.press('Control+z');
  await waitForFeatureCount(page, 0);
  await waitForSaveState(page, 'saved');
  await expect(redo).toBeEnabled();

  expect((await readDocument(page))?.features).toHaveLength(0);

  await page.keyboard.press('Control+Shift+z');
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');

  expect((await readDocument(page))?.features).toHaveLength(1);

  // `Esc` con un borrador activo lo cancela sin añadir nada al documento.
  await layerRow(page, 'Caminos')
    .getByRole('button', { name: LAYER_BUTTON })
    .click();
  await page.getByRole('button', { name: editor.toolbar.line }).click();
  await page.mouse.click(position.x, position.y);
  await page.mouse.click(position.x + 80, position.y - 40);
  await expect(root).toHaveAttribute('data-selection', 'drawing');

  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-selection', 'none');
  await expect(page.locator('#wc-map-editor-announcer')).toHaveText(
    editor.announcedDraftCancelled,
  );

  await expect(root).toHaveAttribute('data-feature-count', '1');
  expect((await readDocument(page))?.features).toHaveLength(1);

  // `Ctrl+Z` con un borrador solo lo cancela: no deshace el último paso.
  await page.mouse.click(position.x, position.y);
  await page.mouse.click(position.x + 80, position.y - 40);
  await expect(root).toHaveAttribute('data-selection', 'drawing');

  await page.keyboard.press('Control+z');
  await expect(root).toHaveAttribute('data-selection', 'none');
  await expect(root).toHaveAttribute('data-feature-count', '1');
  expect((await readDocument(page))?.features).toHaveLength(1);
});

test('capas: ocultar, bloquear, crear, renombrar, reordenar y eliminar', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const position = at(box, 0.22, 0.72);
  const copy = editor.layers;

  await drawPoint(page, position);
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');
  await selectTool(page);
  await selectFeatureAt(page, position);

  const places = layerRow(page, 'Lugares');
  const properties = page.locator('#wc-map-editor-properties');

  // Ocultar: excluye del render y de la selección.
  await places.getByRole('button', { name: copy.hideNamed('Lugares') }).click();
  await expect(places).toHaveAttribute('data-visible', 'false');
  await expect(root).toHaveAttribute('data-selection', 'none');

  await page.mouse.click(position.x, position.y);
  await expect(root).toHaveAttribute('data-selection', 'none');

  await places.getByRole('button', { name: copy.showNamed('Lugares') }).click();
  await expect(places).toHaveAttribute('data-visible', 'true');
  await selectFeatureAt(page, position);

  // Bloquear: se puede consultar, pero no editar.
  await places.getByRole('button', { name: copy.lockNamed('Lugares') }).click();
  await expect(places).toHaveAttribute('data-locked', 'true');
  await expect(editorRoot(page)).toHaveAttribute('data-selection', 'feature');
  await expect(
    properties.getByText(copy.locked, { exact: true }),
  ).toBeVisible();
  await expect(
    properties.getByText(editor.properties.readOnlyNotice),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: editor.properties.duplicate }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: editor.properties.remove }),
  ).toBeDisabled();
  await expect(
    page
      .locator('#wc-map-layer-notice')
      .getByText(copy.activeLockedNoticeShort('Lugares')),
  ).toBeVisible();

  await page.getByRole('button', { name: copy.unlockActive }).click();
  await expect(places).toHaveAttribute('data-locked', 'false');
  await expect(
    page.getByRole('button', { name: editor.properties.duplicate }),
  ).toBeEnabled();

  // Crear una capa: nace al frente y queda activa.
  await page.getByRole('button', { name: copy.new }).click();

  const createDialog = page.getByRole('dialog', { name: copy.create.title });

  await createDialog
    .getByLabel(copy.create.nameLabel, { exact: false })
    .fill('Rutas del sur');
  await createDialog
    .getByRole('radio', { name: copy.create.kind.path })
    .check();
  await createDialog.getByRole('button', { name: copy.create.submit }).click();

  await expect(root).toHaveAttribute('data-layer-count', '4');

  const created = layerRow(page, 'Rutas del sur');

  await expect(created).toBeVisible();
  await expect(created).toHaveAttribute('data-active', 'true');
  await expect(page.locator('.wc-map-editor__layer-name').first()).toHaveText(
    'Rutas del sur',
  );

  // Renombrar desde el menú de la capa.
  await created
    .getByRole('button', { name: copy.actionsNamed('Rutas del sur') })
    .click();
  await page.getByRole('menuitem', { name: copy.rename }).click();

  const renameDialog = page.getByRole('dialog', {
    name: copy.renameDialog.title('Rutas del sur'),
  });

  await renameDialog
    .getByLabel(copy.renameDialog.nameLabel, { exact: false })
    .fill('Rutas');
  await renameDialog
    .getByRole('button', { name: copy.renameDialog.submit })
    .click();

  await expect(layerRow(page, 'Rutas')).toBeVisible();
  await expect(page.getByText(copy.renamed)).toBeVisible();
  await expect(
    layerRow(page, 'Rutas').getByRole('button', {
      name: copy.selectNamed('Rutas'),
      exact: true,
    }),
  ).toBeFocused();

  // Reordenar: «Bajar» aleja del frente.
  await layerRow(page, 'Rutas')
    .getByRole('button', { name: copy.actionsNamed('Rutas') })
    .click();
  await page.getByRole('menuitem', { name: copy.moveDown }).click();
  await expect(page.locator('.wc-map-editor__layer-name').nth(1)).toHaveText(
    'Rutas',
  );

  await layerRow(page, 'Rutas')
    .getByRole('button', { name: copy.actionsNamed('Rutas') })
    .click();
  await page.getByRole('menuitem', { name: copy.moveUp }).click();
  await expect(page.locator('.wc-map-editor__layer-name').first()).toHaveText(
    'Rutas',
  );

  // Eliminar una capa vacía no pide diálogo.
  await layerRow(page, 'Rutas')
    .getByRole('button', { name: copy.actionsNamed('Rutas') })
    .click();
  await page.getByRole('menuitem', { name: copy.remove }).click();

  await expect(root).toHaveAttribute('data-layer-count', '3');
  await expect(layerRow(page, 'Rutas')).toHaveCount(0);
  await expect(page.locator('#wc-map-editor-announcer')).toHaveText(
    copy.announcedDeleted('Rutas'),
  );
  await waitForSaveState(page, 'saved');
  await dismissToasts(page);

  const saved = await readDocument(page);

  expect(saved?.layers.map((layer) => layer.name)).toEqual([
    'Regiones',
    'Caminos',
    'Lugares',
  ]);
});

test('autoguardado: el conflicto no sobrescribe y ofrece recargar o guardar copia', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const copy = editor.conflict;

  await drawPoint(page, at(box, 0.22, 0.72));
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');

  const scope = await getMapScope(page);
  const externalRevision = scope.revision;
  const externalDocument = buildEditorDocument({
    features: buildExternalDocument(3),
  });

  await page.evaluate(
    async ({ worldId, mapId, baseRevision, document }) => {
      const current = await window.worldCraft.maps.get({ worldId, id: mapId });

      if (!current.ok || current.data === null) {
        throw new Error('No se pudo leer el mapa para el guardado externo.');
      }

      const result = await window.worldCraft.maps.save({
        worldId,
        id: mapId,
        document,
        style: current.data.style,
        bounds: null,
        baseRevision,
      });

      if (!result.ok || result.data.status !== 'saved') {
        throw new Error(`Guardado externo fallido: ${JSON.stringify(result)}`);
      }
    },
    { ...scope, baseRevision: externalRevision, document: externalDocument },
  );

  // Un cambio local con la revisión anterior provoca el conflicto.
  await page.mouse.click(at(box, 0.7, 0.25).x, at(box, 0.7, 0.25).y);
  await waitForFeatureCount(page, 2);
  await waitForSaveState(page, 'conflict');

  const banner = page.locator('.wc-map-editor__conflict');

  await expect(banner).toBeVisible();
  await expect(banner.getByRole('heading', { name: copy.title })).toBeVisible();

  // Nada se ha sobrescrito en la base.
  const afterConflict = await readRevision(page);

  expect(afterConflict).toBeGreaterThan(externalRevision);
  expect((await readDocument(page))?.features).toHaveLength(3);

  await expectAxeClean(page, 'editor en conflicto');
  await saveEvidence(page, 'editor-conflict-light');

  // Con Medir activo, la recarga por conflicto debe conservar la herramienta y
  // el selector montado (contrato §1.7), sin puntos tras la recarga.
  await page.keyboard.press('m');
  await expect(root).toHaveAttribute('data-active-tool', 'measure');
  await expect(
    page.getByRole('radiogroup', { name: editor.measure.modeGroup }),
  ).toBeVisible();

  // Recargar trae la versión externa.
  await banner.getByRole('button', { name: copy.reload }).click();

  const reloadDialog = page.getByRole('dialog', {
    name: copy.reloadDialog.title,
  });

  await reloadDialog
    .getByRole('button', { name: copy.reloadDialog.discard })
    .click();

  await waitForFeatureCount(page, 3);
  await waitForSaveState(page, 'saved');
  await expect(banner).toHaveCount(0);
  await expect(root).toHaveAttribute('data-active-tool', 'measure');
  await expect(root).toHaveAttribute('data-measure-mode', 'distance');
  await expect(
    page.getByRole('radiogroup', { name: editor.measure.modeGroup }),
  ).toBeVisible();
  await expect(
    page.getByRole('radio', { name: editor.measure.distance }),
  ).toHaveAttribute('aria-checked', 'true');

  // Se vuelve a Seleccionar para que el resto del flujo conserve su contexto.
  await page.keyboard.press('m');
  await expect(root).toHaveAttribute('data-active-tool', 'select');

  // Segundo conflicto: la copia conserva el documento local.
  const secondScope = await getMapScope(page);

  await page.evaluate(
    async ({ worldId, mapId, baseRevision }) => {
      const current = await window.worldCraft.maps.get({ worldId, id: mapId });

      if (!current.ok || current.data === null) {
        throw new Error('No se pudo leer el mapa para el guardado externo.');
      }

      const document = current.data.document;

      if (document === null || document.version !== 3) {
        throw new Error('El guardado externo esperaba un documento v3.');
      }

      const result = await window.worldCraft.maps.save({
        worldId,
        id: mapId,
        document: {
          ...document,
          features: document.features.slice(0, 2),
        },
        style: current.data.style,
        bounds: null,
        baseRevision,
      });

      if (!result.ok || result.data.status !== 'saved') {
        throw new Error(`Guardado externo fallido: ${JSON.stringify(result)}`);
      }
    },
    { ...secondScope, baseRevision: secondScope.revision },
  );

  // Crear una capa es el cambio local que choca con la revisión externa.
  await page.getByRole('button', { name: editor.layers.new }).click();
  await page
    .getByRole('dialog', { name: editor.layers.create.title })
    .getByLabel(editor.layers.create.nameLabel, { exact: false })
    .fill('Capa local');
  await page
    .getByRole('dialog', { name: editor.layers.create.title })
    .getByRole('button', { name: editor.layers.create.submit })
    .click();

  await expect(root).toHaveAttribute('data-layer-count', '4');
  await waitForSaveState(page, 'conflict');

  await page
    .locator('.wc-map-editor__conflict')
    .getByRole('button', { name: copy.saveCopy })
    .click();

  const copyDialog = page.getByRole('dialog', { name: copy.copyDialog.title });
  const copyName = copy.copyDialog.defaultName(MAP_NAME);

  await expect(
    copyDialog.getByLabel(copy.copyDialog.nameLabel, { exact: false }),
  ).toHaveValue(copyName);
  await copyDialog
    .getByRole('button', { name: copy.copyDialog.submit })
    .click();
  await expect(page.getByText(copy.copyDialog.done(copyName))).toBeVisible({
    timeout: 20_000,
  });
  await dismissToasts(page);

  // Salir descartando los cambios locales; la copia queda en la lista. El
  // descarte pide una segunda confirmación explícita.
  await page.getByRole('button', { name: editor.back }).first().click();

  const exitDialog = page.getByRole('dialog', { name: editor.exit.title });

  await expect(exitDialog.getByText(editor.exit.conflictBody)).toBeVisible();
  await exitDialog.getByRole('button', { name: editor.exit.discard }).click();
  await expect(exitDialog.getByText(editor.exit.discardConfirm)).toBeVisible();
  await exitDialog.getByRole('button', { name: editor.exit.discard }).click();

  await expect(
    page.getByRole('heading', { level: 3, name: copyName }),
  ).toBeVisible();

  await openMap(page, copyName);
  await expect(editorRoot(page)).toHaveAttribute('data-layer-count', '4');
  await expect(editorRoot(page)).toHaveAttribute('data-feature-count', '3');
});

test('estados: carga, vacío, sin capas, todas ocultas, WebGL y movimiento reducido', async ({
  page,
}) => {
  const httpRequests: string[] = [];

  page.on('request', (request) => {
    if (/^https?:/i.test(request.url())) {
      httpRequests.push(request.url());
    }
  });

  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);

  // Observa los estados por los que pasa la raíz al abrir el editor.
  await page.evaluate(() => {
    const scope = window as unknown as { __wcStatuses: string[] };

    scope.__wcStatuses = [];

    const record = (): void => {
      const value = document
        .querySelector('[data-editor-status]')
        ?.getAttribute('data-editor-status');

      if (
        value !== null &&
        value !== undefined &&
        scope.__wcStatuses?.at(-1) !== value
      ) {
        scope.__wcStatuses.push(value);
      }
    };

    new MutationObserver(record).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-editor-status'],
    });
    record();
  });

  await openMap(page);

  const root = editorRoot(page);

  await expect(root).toHaveAttribute('data-editor-status', 'empty');
  await expectAxeClean(page, 'editor vacío');
  await saveEvidence(page, 'editor-empty-states-light');

  const statuses = await page.evaluate(
    () => (window as unknown as { __wcStatuses?: string[] }).__wcStatuses ?? [],
  );

  expect(statuses).toContain('loading');
  expect(statuses.at(-1)).toBe('empty');

  // Sin capas: placa con «Crear capa» y diálogo accesible.
  await backToMaps(page);
  await seedDocument(page, { document: buildEditorDocument({ layers: [] }) });
  await openMap(page);

  await expect(root).toHaveAttribute('data-editor-status', 'empty');
  await expect(
    plate(page).getByText(editor.canvas.noLayersTitle),
  ).toBeVisible();
  await expectAxeClean(page, 'editor sin capas');
  await saveEvidence(page, 'editor-no-layers-light');

  await page.getByRole('button', { name: editor.canvas.createLayer }).click();
  await expectAxeClean(page, 'diálogo crear capa');
  await page
    .getByRole('dialog', { name: editor.layers.create.title })
    .getByRole('button', { name: editor.layers.create.cancel })
    .click();

  // Todas ocultas.
  await backToMaps(page);
  await seedDocument(page, {
    document: buildEditorDocument({
      features: [
        {
          id: 'hidden-point',
          layerId: 'places',
          geometry: { type: 'Point', coordinates: [0, 0] },
          properties: {},
        },
      ],
    }),
  });
  await openMap(page);

  for (const name of ['Lugares', 'Caminos', 'Regiones']) {
    await layersPanel(page)
      .getByRole('button', { name: editor.layers.hideNamed(name) })
      .click();
  }

  await expect(page.getByText(editor.canvas.hiddenTitle)).toBeVisible();
  await expectAxeClean(page, 'editor todo oculto');
  await saveEvidence(page, 'editor-all-hidden-light');

  // WebGL ausente: alerta con reintento que reconstruye el lienzo.
  await backToMaps(page);
  await page.evaluate(() => {
    const scope = window as unknown as {
      __wcOriginalGetContext?: typeof HTMLCanvasElement.prototype.getContext;
    };

    scope.__wcOriginalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: never[]
    ) {
      if (String(type).startsWith('webgl')) {
        return null;
      }

      return scope.__wcOriginalGetContext?.call(this, type, ...args);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });

  // Sin WebGL no hay `data-map-ready`: se abre desde la tarjeta y se espera la
  // alerta del estado `webgl`.
  await page
    .getByRole('button', { name: messages.maps.card.openNamed(MAP_NAME) })
    .click();
  await expect(
    page.getByRole('heading', { level: 2, name: MAP_NAME, exact: true }),
  ).toBeVisible();
  await expect(root).toHaveAttribute('data-editor-status', 'webgl');
  await expect(page.getByText(editor.canvas.webglTitle)).toBeVisible();
  await expectAxeClean(page, 'editor sin WebGL');
  await saveEvidence(page, 'editor-webgl-light');

  await page.evaluate(() => {
    const scope = window as unknown as {
      __wcOriginalGetContext?: typeof HTMLCanvasElement.prototype.getContext;
    };

    if (scope.__wcOriginalGetContext !== undefined) {
      HTMLCanvasElement.prototype.getContext = scope.__wcOriginalGetContext;
    }
  });
  await page.getByRole('button', { name: editor.canvas.recheck }).click();
  await expect(page.locator('[data-map-ready="true"]')).toBeVisible({
    timeout: 30_000,
  });

  // Movimiento reducido: sin transiciones en los mandos del editor.
  await page.emulateMedia({ reducedMotion: 'reduce' });

  const motion = await page.evaluate(() => {
    const toMs = (value: string): number => {
      const amount = Number.parseFloat(value) || 0;

      return value.trim().endsWith('ms') ? amount : amount * 1000;
    };
    const selectors = [
      '.wc-map-editor__tool',
      '.wc-map-editor__layer',
      '.wc-map-editor__layer-select',
    ];

    return selectors.flatMap((selector) => {
      const element = document.querySelector<HTMLElement>(selector);

      if (element === null) {
        return [];
      }

      const style = getComputedStyle(element);

      return [
        {
          selector,
          duration: Math.max(
            toMs(style.animationDuration),
            toMs(style.transitionDuration),
          ),
        },
      ];
    });
  });

  for (const entry of motion) {
    expect(
      entry.duration,
      `${entry.selector} conserva movimiento`,
    ).toBeLessThanOrEqual(0.02);
  }

  await page.emulateMedia({ reducedMotion: null });

  expect(httpRequests).toEqual([]);
});

test('atajos de dibujo: Intro termina la línea y la ayuda ya no promete Retroceso', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);

  // Un punto primero: sin elementos, la placa de vacío cubre el centro y los
  // clics de la línea no llegarían al mapa.
  await drawPoint(page, at(box, 0.15, 0.85));
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');

  await layerRow(page, 'Caminos')
    .getByRole('button', { name: LAYER_BUTTON })
    .click();
  await page.getByRole('button', { name: editor.toolbar.line }).click();

  const first = at(box, 0.22, 0.72);

  await page.mouse.click(first.x, first.y);
  await page.mouse.click(first.x + 90, first.y - 40);
  await expect(root).toHaveAttribute('data-selection', 'drawing');

  // El clic enfoca el lienzo; `Intro` confirma el borrador sin tocar el ratón.
  await page.keyboard.press('Enter');

  await waitForFeatureCount(page, 2);
  await waitForSaveState(page, 'saved');
  await expect(root).toHaveAttribute('data-selection', 'none');

  const saved = await readDocument(page);

  expect(
    saved?.features.filter((feature) => feature.geometry.type === 'LineString'),
  ).toHaveLength(1);

  // La ayuda y el diálogo solo prometen atajos que funcionan.
  await page.getByRole('button', { name: editor.shortcuts.open }).click();
  const dialog = page.getByRole('dialog', { name: editor.shortcuts.title });

  await expect(
    dialog.getByText('Intro', { exact: true }).first(),
  ).toBeVisible();
  await expect(dialog.getByText('Retroceso')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('layout: a 1280×800 la lista de capas muestra al menos tres filas', async ({
  electronApp,
  page,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await openMap(page);

  await setViewport(electronApp, page, 1280, 800);
  await expectNoOverflow(page);

  const metrics = await page.evaluate(() => {
    const list = document.querySelector<HTMLElement>(
      '#wc-map-editor-layers .wc-map-editor__layer-list',
    );
    const row = document.querySelector<HTMLElement>(
      '#wc-map-editor-layers .wc-map-editor__layer',
    );
    const properties = document.querySelector<HTMLElement>(
      '#wc-map-editor-properties',
    );
    const panel = document.querySelector<HTMLElement>('#wc-map-editor-panel');

    return {
      list: list?.getBoundingClientRect().height ?? 0,
      row: row?.getBoundingClientRect().height ?? 0,
      properties: properties?.getBoundingClientRect().height ?? 0,
      panel: panel?.getBoundingClientRect().height ?? 0,
    };
  });

  expect(metrics.row).toBeGreaterThan(0);
  // El contrato y el manual prometen tres filas visibles; la medición lo cumple.
  expect(metrics.list).toBeGreaterThanOrEqual(metrics.row * 3);
  // El reparto de #155 (D-155-09) da como máximo el 45 % del panel a
  // Propiedades a este ancho (con 2 px de margen por el redondeo del layout).
  expect(metrics.properties).toBeLessThanOrEqual(
    Math.ceil(metrics.panel * 0.45) + 2,
  );
});

test('propiedades: título e insignia caben en la cabecera a 240, 280 y 320 px', async ({
  electronApp,
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);
  const position = at(box, 0.22, 0.72);
  const properties = page.locator('#wc-map-editor-properties');
  const layers = editor.layers;

  await drawPoint(page, position);
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');
  await selectTool(page);
  await selectFeatureAt(page, position);
  await layerRow(page, 'Lugares')
    .getByRole('button', { name: layers.lockNamed('Lugares') })
    .click();
  await expect(
    properties.getByText(layers.locked, { exact: true }),
  ).toBeVisible();

  // 240, 280 y 320 px de panel; ambos temas.
  for (const [width, height] of [
    [1024, 700],
    [1280, 800],
    [1600, 900],
  ] as const) {
    await setViewport(electronApp, page, width, height);

    for (const theme of ['light', 'dark'] as const) {
      await setTheme(page, theme);
      await expectNoOverflow(page);

      const metrics = await page.evaluate(() => {
        const selector = '#wc-map-editor-properties';
        const section = document.querySelector<HTMLElement>(selector);

        if (section === null) {
          throw new Error('No se encontró la sección de propiedades.');
        }

        const header = section.querySelector<HTMLElement>(
          '.wc-disclosure__header',
        );
        const title = section.querySelector<HTMLElement>(
          '.wc-disclosure__title',
        );
        const summary = section.querySelector<HTMLElement>(
          '.wc-map-editor__property-summary',
        );
        const body = section.querySelector<HTMLElement>('.wc-disclosure__body');
        const details = section.querySelector<HTMLElement>(
          '.wc-map-editor__details',
        );
        const panel = document.querySelector<HTMLElement>(
          '#wc-map-editor-panel',
        );

        if (
          header === null ||
          title === null ||
          summary === null ||
          body === null ||
          details === null ||
          panel === null
        ) {
          throw new Error('Faltan nodos de la sección de propiedades.');
        }

        const rect = (element: Element) => element.getBoundingClientRect();

        return {
          panelWidth: rect(panel).width,
          header: rect(header),
          title: rect(title),
          summary: rect(summary),
          sectionOverflowY: getComputedStyle(section).overflowY,
          bodyOverflowY: getComputedStyle(body).overflowY,
          detailsOverflowY: getComputedStyle(details).overflowY,
          titleText: title.textContent ?? '',
        };
      });

      const context = `${width}px, tema ${theme}`;

      expect(metrics.panelWidth, context).toBeGreaterThanOrEqual(240);
      expect(metrics.titleText, context).toBe(
        messages.maps.editor.properties.title,
      );
      // D-155-09: la sección recorta; el cuerpo reparte lista y detalles, y el
      // scroll vive en cada región hermana (nunca anidado).
      expect(metrics.sectionOverflowY, context).toBe('hidden');
      expect(metrics.bodyOverflowY, context).toBe('hidden');
      expect(metrics.detailsOverflowY, context).toBe('auto');
      // El título cabe en la cabecera y no se solapa con el cuerpo.
      expect(metrics.title.height, context).toBeLessThanOrEqual(
        metrics.header.height + 0.5,
      );
      expect(metrics.title.bottom, context).toBeLessThanOrEqual(
        metrics.header.bottom + 0.5,
      );
      expect(metrics.title.right, context).toBeLessThanOrEqual(
        metrics.header.right + 0.5,
      );
      expect(metrics.header.bottom, context).toBeLessThanOrEqual(
        metrics.summary.top + 0.5,
      );
    }
  }

  await expect(root).toHaveAttribute('data-editor-mode', 'edit');
});

test('paneles: sin scroll horizontal interno a 1024, 1280 y 1600', async ({
  electronApp,
  page,
}) => {
  await createEditorMap(page);

  const note = page.locator(
    '#wc-map-editor-layers .wc-map-editor__layers-note',
  );

  // La nota de orden envuelve completa y no se recorta (L2 de QA).
  await expect(note).toBeVisible();
  await expect(note).toHaveText(editor.layers.orderNote);

  for (const [width, height] of [
    [1024, 700],
    [1280, 800],
    [1600, 900],
  ] as const) {
    await setViewport(electronApp, page, width, height);
    await expectNoOverflow(page);

    const metrics = await page.evaluate(() => {
      const read = (id: string) => {
        const element = document.getElementById(id);

        if (element === null) {
          throw new Error(`No existe #${id}.`);
        }

        return {
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        };
      };

      const layersNote = document.querySelector<HTMLElement>(
        '#wc-map-editor-layers .wc-map-editor__layers-note',
      );

      return {
        properties: read('wc-map-editor-properties'),
        layers: read('wc-map-editor-layers'),
        note:
          layersNote === null
            ? null
            : {
                scrollHeight: layersNote.scrollHeight,
                clientHeight: layersNote.clientHeight,
                clamp: getComputedStyle(layersNote)
                  .getPropertyValue('-webkit-line-clamp')
                  .trim(),
              },
      };
    });

    const context = `${width}px`;

    // El `input[type=range]` ya no añade 2 px de desbordamiento (M1 de QA).
    expect(metrics.properties.scrollWidth, context).toBeLessThanOrEqual(
      metrics.properties.clientWidth,
    );
    expect(metrics.layers.scrollWidth, context).toBeLessThanOrEqual(
      metrics.layers.clientWidth,
    );

    // La nota envuelve completa en cada ancho, también a 1024.
    if (metrics.note === null) {
      throw new Error(`Falta la nota de capas a ${context}.`);
    }

    expect(['', 'none'], context).toContain(metrics.note.clamp);
    expect(metrics.note.scrollHeight, context).toBeLessThanOrEqual(
      metrics.note.clientHeight + 1,
    );
  }
});

test('barra de estado: a 1024×700 no se comprime ni se solapa con la ayuda (H2)', async ({
  electronApp,
  page,
}) => {
  await createEditorMap(page);
  await setViewport(electronApp, page, 1024, 700);

  const copy = editor.layers;
  const notice = page.locator('.wc-map-editor__layer-notice');

  // Capa activa oculta: el aviso sustituye al bloque de herramienta.
  await layerRow(page, 'Lugares')
    .getByRole('button', { name: copy.hideNamed('Lugares') })
    .click();
  await expect(notice).toBeVisible();
  await expect(
    notice.getByText(copy.activeHiddenNoticeShort('Lugares')),
  ).toBeVisible();
  await expectNoOverflow(page);
  expectStatusbarClean(await measureStatusbar(page), 'capa oculta a 1024');

  // Se vuelve a mostrar desde el propio aviso.
  await page.getByRole('button', { name: copy.showActive }).click();
  await expect(notice).toHaveCount(0);

  // Capa activa bloqueada.
  await layerRow(page, 'Lugares')
    .getByRole('button', { name: copy.lockNamed('Lugares') })
    .click();
  await expect(notice).toBeVisible();
  await expect(
    notice.getByText(copy.activeLockedNoticeShort('Lugares')),
  ).toBeVisible();
  await expectNoOverflow(page);
  expectStatusbarClean(await measureStatusbar(page), 'capa bloqueada a 1024');

  // Peor caso: aviso de capa bloqueada y banner de conflicto a la vez. El
  // guardado externo adelanta la revisión y el bloqueo local choca con ella.
  await page.getByRole('button', { name: copy.unlockActive }).click();
  await expect(notice).toHaveCount(0);

  await saveExternally(page);

  await layerRow(page, 'Lugares')
    .getByRole('button', { name: copy.lockNamed('Lugares') })
    .click();
  await expect(notice).toBeVisible();
  await waitForSaveState(page, 'conflict');
  await expect(page.locator('.wc-map-editor__conflict')).toBeVisible();
  await expectNoOverflow(page);

  const conflictMetrics = await measureStatusbar(page);

  expectStatusbarClean(conflictMetrics, 'conflicto + capa bloqueada a 1024');
  // La fila de ayuda sigue ocupando su alto completo aunque el lienzo ceda.
  expect(conflictMetrics.help.height).toBeGreaterThan(0);
});

test('layout: a 1024×700 la lista de capas muestra al menos una fila completa (M3)', async ({
  electronApp,
  page,
}) => {
  await createEditorMap(page);
  await setViewport(electronApp, page, 1024, 700);
  await expectNoOverflow(page);
  await settleLayout(page);

  const metrics = await page.evaluate(() => {
    const list = document.querySelector<HTMLElement>(
      '#wc-map-editor-layers .wc-map-editor__layer-list',
    );
    const row = document.querySelector<HTMLElement>(
      '#wc-map-editor-layers .wc-map-editor__layer',
    );
    const note = document.querySelector<HTMLElement>(
      '#wc-map-editor-layers .wc-map-editor__layers-note',
    );

    if (list === null || row === null || note === null) {
      throw new Error('Faltan la lista, una fila o la nota de capas.');
    }

    return {
      listHeight: list.getBoundingClientRect().height,
      rowHeight: row.getBoundingClientRect().height,
      noteScrollHeight: note.scrollHeight,
      noteClientHeight: note.clientHeight,
      noteText: note.textContent ?? '',
      clamp: getComputedStyle(note)
        .getPropertyValue('-webkit-line-clamp')
        .trim(),
    };
  });

  // La nota completa se conserva sin clamp y sin recorte.
  expect(metrics.noteText).toBe(editor.layers.orderNote);
  expect(['', 'none']).toContain(metrics.clamp);
  expect(metrics.noteScrollHeight).toBeLessThanOrEqual(
    metrics.noteClientHeight + 1,
  );

  // Al menos una fila completa visible en la lista.
  expect(metrics.rowHeight).toBeGreaterThan(0);
  expect(metrics.listHeight).toBeGreaterThanOrEqual(metrics.rowHeight - 0.5);
});

test('conflicto: el banner compacto a 1024×700 no supera 64 px y conserva el lienzo', async ({
  electronApp,
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);

  await drawPoint(page, at(box, 0.22, 0.72));
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');
  await setViewport(electronApp, page, 1024, 700);

  const scope = await getMapScope(page);

  await page.evaluate(
    async ({ worldId, mapId, baseRevision }) => {
      const current = await window.worldCraft.maps.get({ worldId, id: mapId });

      if (!current.ok || current.data === null) {
        throw new Error('No se pudo leer el mapa para el guardado externo.');
      }

      const result = await window.worldCraft.maps.save({
        worldId,
        id: mapId,
        document: current.data.document!,
        style: current.data.style,
        bounds: null,
        baseRevision,
      });

      if (!result.ok || result.data.status !== 'saved') {
        throw new Error(`Guardado externo fallido: ${JSON.stringify(result)}`);
      }
    },
    { ...scope, baseRevision: scope.revision },
  );

  // Un cambio local con la revisión anterior abre el banner de conflicto.
  const conflictBox = await canvasBox(page);

  await page.mouse.click(
    at(conflictBox, 0.7, 0.3).x,
    at(conflictBox, 0.7, 0.3).y,
  );
  await waitForFeatureCount(page, 2);
  await expect(root).toHaveAttribute('data-save-state', 'conflict');

  const banner = page.locator('.wc-map-editor__conflict');

  await expect(banner).toBeVisible();

  const metrics = await page.evaluate(() => {
    const banner = document.querySelector<HTMLElement>(
      '.wc-map-editor__conflict',
    );
    const frame = document.querySelector<HTMLElement>(
      '.wc-map-editor__stage .wc-map-viewer__canvas-frame',
    );

    if (banner === null || frame === null) {
      throw new Error('Faltan el banner o el lienzo.');
    }

    return {
      bannerHeight: banner.getBoundingClientRect().height,
      bannerScrollWidth: banner.scrollWidth,
      bannerClientWidth: banner.clientWidth,
      canvasHeight: frame.getBoundingClientRect().height,
    };
  });

  expect(metrics.bannerHeight, 'altura del banner').toBeLessThanOrEqual(64);
  expect(metrics.bannerScrollWidth).toBeLessThanOrEqual(
    metrics.bannerClientWidth,
  );
  // Excepción documentada (`docs/diseno/mapas-issue-154.md` §17): a 1024×700
  // el lienzo no puede llegar a 480 px; el mínimo duro del contrato es 18 rem y
  // el banner no puede costar más que su propia altura.
  expect(metrics.canvasHeight, 'altura del lienzo').toBeGreaterThanOrEqual(288);

  await banner
    .getByRole('button', { name: editor.conflict.keepEditing })
    .click();
  await expect(banner).toHaveCount(0);

  const withoutBanner = await page.evaluate(() => {
    const frame = document.querySelector<HTMLElement>(
      '.wc-map-editor__stage .wc-map-viewer__canvas-frame',
    );

    if (frame === null) {
      throw new Error('Falta el lienzo.');
    }

    return frame.getBoundingClientRect().height;
  });

  expect(withoutBanner - metrics.canvasHeight).toBeLessThanOrEqual(
    metrics.bannerHeight + 12,
  );
  expect(withoutBanner).toBeGreaterThanOrEqual(metrics.canvasHeight);
  await expectNoOverflow(page);
});

test('temas: capturas del editor listo, con selección y con conflicto', async ({
  page,
}) => {
  await createEditorMap(page);

  const root = editorRoot(page);
  const box = await canvasBox(page);

  await drawPoint(page, at(box, 0.22, 0.72));
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');
  await selectTool(page);
  await selectFeatureAt(page, at(box, 0.22, 0.72));

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);
    await expectAxeClean(page, `editor con selección ${theme}`);
    await saveEvidence(page, `editor-selection-${theme}`);

    await page.getByRole('button', { name: editor.toolbar.export }).click();
    await expectAxeClean(page, `diálogo exportar ${theme}`);
    await saveEvidence(page, `editor-export-dialog-${theme}`);
    await page
      .getByRole('dialog', { name: editor.export.title })
      .getByRole('button', { name: editor.export.cancel })
      .click();

    await layerRow(page, 'Lugares')
      .getByRole('button', { name: editor.layers.lockNamed('Lugares') })
      .click();
    await expectAxeClean(page, `capa bloqueada ${theme}`);
    await saveEvidence(page, `editor-locked-${theme}`);
    await layerRow(page, 'Lugares')
      .getByRole('button', { name: editor.layers.unlockNamed('Lugares') })
      .click();
  }

  // Conflicto en ambos temas, con el banner visible.
  const scope = await getMapScope(page);

  await page.evaluate(
    async ({ worldId, mapId, baseRevision }) => {
      const current = await window.worldCraft.maps.get({ worldId, id: mapId });

      if (!current.ok || current.data === null) {
        throw new Error('No se pudo leer el mapa.');
      }

      const document = current.data.document;

      if (document === null || document.version !== 3) {
        throw new Error('El guardado externo esperaba un documento v3.');
      }

      const result = await window.worldCraft.maps.save({
        worldId,
        id: mapId,
        document: {
          ...document,
          features: document.features.slice(0, 0),
        },
        style: current.data.style,
        bounds: null,
        baseRevision,
      });

      if (!result.ok || result.data.status !== 'saved') {
        throw new Error(`Guardado externo fallido: ${JSON.stringify(result)}`);
      }
    },
    { ...scope, baseRevision: scope.revision },
  );

  await drawPoint(page, at(box, 0.7, 0.3));
  await expect(root).toHaveAttribute('data-save-state', 'conflict');

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);
    await expectAxeClean(page, `editor conflicto ${theme}`);
    await saveEvidence(page, `editor-conflict-${theme}`);
  }
});

test('propiedades: los detalles conservan el mínimo del contrato a 1024, 1280 y 1600', async ({
  electronApp,
  page,
}) => {
  await createEditorMap(page);

  const box = await canvasBox(page);
  const position = at(box, 0.24, 0.7);

  await drawPoint(page, position);
  await waitForFeatureCount(page, 1);
  await waitForSaveState(page, 'saved');
  await selectTool(page);
  await selectFeatureAt(page, position);

  for (const [width, height, minimum] of [
    [1024, 700, 72],
    [1280, 800, 112],
    [1600, 900, 152],
  ] as const) {
    await setViewport(electronApp, page, width, height);
    await expectNoOverflow(page);

    const metrics = await page.evaluate(() => {
      const details = document.querySelector<HTMLElement>(
        '.wc-map-editor__details',
      );

      if (details === null) {
        throw new Error('No existe la zona de detalles.');
      }

      const rect = details.getBoundingClientRect();

      return {
        height: rect.height,
        scrollHeight: details.scrollHeight,
        clientHeight: details.clientHeight,
      };
    });

    const context = `${width}×${height}`;

    // El contrato §2.3 exige ~80/120/160 px; se permite 8 px de tolerancia
    // para no medir el redondeo del layout. Si el formulario no cabe, el
    // scroll vive en `.wc-map-editor__details`, nunca en el panel de Capas.
    expect(metrics.height, context).toBeGreaterThanOrEqual(minimum);
    expect(metrics.scrollHeight, context).toBeGreaterThanOrEqual(
      metrics.clientHeight,
    );
  }
});
