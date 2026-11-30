import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { es as messages } from '../../src/renderer/messages/es';
import type { MapFeature } from '../../src/shared/maps/document';
import type { MapBackground } from '../../src/shared/maps/style';

import { expect, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  QA_155_EVIDENCE_DIR,
  backToMaps,
  buildEditorDocument,
  buildEditorStyle,
  createMap,
  createPngFile,
  createWorld,
  editorRoot,
  getMapScope,
  layerRow,
  openCartographyMenu,
  openMap,
  openMaps,
  patchBackgroundImportDialog,
  patchSaveDialog,
  readDocument,
  readMapDetail,
  restoreNativeDialogs,
  saveEvidence155,
  seedDocument,
  setRangeValue,
  waitForFeatureCount,
  waitForSaveState,
} from './fixtures/maps-fixtures';

/**
 * E2E del fondo raster del editor de mapas (#155, fase F6b, §7 y §10).
 *
 * El diálogo nativo se parchea solo en el proceso principal y la imagen vive en
 * una carpeta temporal de la prueba. Se comprueba el ciclo completo: importar,
 * persistir en `style.background` (UUID v7, bounds y opacidad), reflejar la
 * opacidad en `data-background-visible`, exportar SVG con el raster incrustado
 * y PNG con firma y dimensiones, y quitar la referencia. El estado `missing`
 * se siembra a propósito con un asset que no existe: el mapa sigue usable y el
 * guardado no se rompe.
 */

const editor = messages.maps.editor;
const backgroundCopy = editor.background;

/** UUID v7 sintácticamente válido que no existe como asset (estado missing). */
const MISSING_ASSET_ID = '018f1550-0000-7000-8000-00000000dead';

const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/** Carpetas que el fixture, Chromium y la aplicación usan en `userData`. */
const ALLOWED_USERDATA_PREFIXES = [
  'assets/',
  'data/',
  'logs/',
  'appdata/',
  'localappdata/',
  // Fixtures y exportaciones de la propia prueba (no son datos de producto).
  'qa-fixtures/',
  'qa-exports/',
] as const;

/**
 * Archivos y carpetas del perfil de Chromium dentro de `userData`.
 *
 * Electron usa la misma carpeta que los datos de la aplicación; estos archivos
 * no los crea el fondo raster y no cuentan como acumulación de la función.
 */
const CHROMIUM_PROFILE_PREFIXES = [
  'GrShaderCache/',
  'GraphiteDawnCache/',
  'Network/',
  'Code Cache/',
  'GPUCache/',
  'ShaderCache/',
  'DawnCache/',
  'DawnGraphiteCache/',
  'DawnWebGPUCache/',
  'blob_storage/',
  'Cache/',
  'Service Worker/',
  'Session Storage/',
  'Local Storage/',
  'IndexedDB/',
  'Shared Dictionary/',
  'Dictionaries/',
  'Crashpad/',
  'segmentation_platform/',
  'optimization_guide_model_store/',
  'Safe Browsing/',
  'component_crx_cache/',
  'extensions_crx_cache/',
] as const;

const CHROMIUM_PROFILE_FILES = new Set([
  'Local State',
  'Preferences',
  'Cookies',
  'Cookies-journal',
  'First Run',
  'SingletonCookie',
  'SingletonLock',
  'SingletonSocket',
  'TransportSecurity',
  '.updaterId',
]);

function buildBackgroundDocument(): ReturnType<typeof buildEditorDocument> {
  const features: MapFeature[] = [
    {
      id: 'faro-centro',
      layerId: 'places',
      geometry: { type: 'Point', coordinates: [0, 0] },
      properties: { name: 'Faro central' },
    },
  ];

  return buildEditorDocument({ features });
}

/** Lista recursiva de archivos con rutas relativas separadas por `/`. */
async function listFiles(root: string): Promise<readonly string[]> {
  const files: string[] = [];

  const walk = async (directory: string, prefix: string): Promise<void> => {
    let entries: Dirent[];

    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;

      if (entry.isDirectory()) {
        await walk(join(directory, entry.name), relative);
      } else {
        files.push(relative);
      }
    }
  };

  await walk(root, '');

  return files.sort();
}

function addedFiles(
  before: readonly string[],
  after: readonly string[],
): readonly string[] {
  const known = new Set(before);

  return after.filter((file) => !known.has(file));
}

async function openBackgroundDialog(page: Page): Promise<Locator> {
  await openCartographyMenu(page);
  await page
    .getByRole('menuitem', { name: editor.cartography.background })
    .click();

  return page.getByRole('dialog', { name: backgroundCopy.title });
}

async function closeBackgroundDialog(dialog: Locator): Promise<void> {
  await dialog
    .getByRole('button', {
      name: messages.components.dialog.close,
      exact: true,
    })
    .last()
    .click();
  await expect(dialog).toHaveCount(0);
}

interface ExportOptions {
  readonly extent?: 'current' | 'full';
  readonly scale?: boolean;
  readonly legend?: boolean;
}

async function exportAs(
  page: Page,
  format: 'SVG' | 'PNG',
  options: ExportOptions = {},
): Promise<void> {
  await page.getByRole('button', { name: editor.toolbar.export }).click();

  const dialog = page.getByRole('dialog', { name: editor.export.title });

  await dialog.getByRole('radio', { name: format, exact: true }).check();

  if (options.extent !== undefined) {
    await dialog
      .getByRole('radio', {
        name:
          options.extent === 'full'
            ? editor.export.extent.full.label
            : editor.export.extent.current.label,
        exact: true,
      })
      .check();
  }

  for (const [key, label] of [
    ['scale', editor.export.includeScale],
    ['legend', editor.export.includeLegend],
  ] as const) {
    const value = options[key];

    if (value === undefined) {
      continue;
    }

    const checkbox = dialog.getByRole('checkbox', { name: label });

    if (value) {
      await checkbox.check();
    } else {
      await checkbox.uncheck();
    }
  }

  await dialog.getByRole('button', { name: editor.export.submit }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
}

/** Espera a que el estilo guardado tenga un fondo concreto. */
async function expectStoredBackground(
  page: Page,
  predicate: (background: MapBackground) => boolean,
  description: string,
): Promise<MapBackground> {
  let stored: MapBackground | null = null;

  await expect
    .poll(
      async () => {
        stored = (await readMapDetail(page)).style.background;

        return stored !== null ? predicate(stored) : false;
      },
      { timeout: 20_000, message: description },
    )
    .toBe(true);

  if (stored === null) {
    throw new Error(`No hay fondo guardado: ${description}`);
  }

  return stored;
}

function pngHeader(bytes: Uint8Array): {
  readonly signature: readonly number[];
  readonly width: number;
  readonly height: number;
} {
  return {
    signature: [...bytes.subarray(0, 8)],
    width: new DataView(bytes.buffer, bytes.byteOffset).getUint32(16, false),
    height: new DataView(bytes.buffer, bytes.byteOffset).getUint32(20, false),
  };
}

function svgBackgroundIndex(svg: string): number {
  return svg.indexOf('href="data:image/webp;base64,');
}

test('B5: importar deja data-background="ready" tras persistir el estilo', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  test.setTimeout(120_000);

  const image = await createPngFile(join(userDataDir, 'qa-fixtures'), 'b5.png');

  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedDocument(page, {
    document: buildBackgroundDocument(),
    style: buildEditorStyle(null),
  });
  await openMap(page);

  const root = editorRoot(page);

  await expect(root).toHaveAttribute('data-background', 'none');

  try {
    await patchBackgroundImportDialog(electronApp, image);

    const dialog = await openBackgroundDialog(page);

    await dialog.getByRole('button', { name: backgroundCopy.choose }).click();

    const saved = await expectStoredBackground(
      page,
      (background) => background.opacity > 0,
      'el asset y el estilo se guardan pese al estado missing',
    );
    const scope = await getMapScope(page);
    const read = await page.evaluate(
      async ({ worldId, mapId, assetId }) =>
        window.worldCraft.maps.readBackground({ worldId, mapId, assetId }),
      { worldId: scope.worldId, mapId: scope.mapId, assetId: saved.assetId },
    );
    const readStatus = read.ok ? read.data.status : read.error.code;
    const status = await root.getAttribute('data-background');

    console.log(
      `B5: asset ${saved.assetId} guardado · readBackground=${readStatus} · data-background=${status}`,
    );

    expect(saved.assetId).toMatch(UUID_V7);
    expect(readStatus).toBe('ok');

    await mkdir(QA_155_EVIDENCE_DIR, { recursive: true });
    await writeFile(
      `${QA_155_EVIDENCE_DIR}/background-import-bug.json`,
      `${JSON.stringify(
        {
          issue: 155,
          bug: 'B5',
          capturedAt: new Date().toISOString(),
          dataBackground: status,
          persistedAssetId: saved.assetId,
          readBackgroundStatus: readStatus,
          expected: 'ready',
        },
        null,
        2,
      )}\n`,
      'utf8',
    );

    // B5 corregido: el estilo se persiste antes de leer el asset, así que el
    // estado pasa a `ready` sin cerrar y reabrir el mapa.
    await expect(root).toHaveAttribute('data-background', 'ready', {
      timeout: 5_000,
    });
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});

test('fondo persistido: vista previa, opacidad, límites, SVG/PNG y quitar', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  test.setTimeout(180_000);

  const fixtureDirectory = join(userDataDir, 'qa-fixtures');
  const image = await createPngFile(fixtureDirectory);

  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedDocument(page, {
    document: buildBackgroundDocument(),
    style: buildEditorStyle(null),
  });
  await openMap(page);
  await waitForFeatureCount(page, 1);

  const root = editorRoot(page);

  await expect(root).toHaveAttribute('data-background', 'none');
  await expect(root).toHaveAttribute('data-background-visible', 'false');

  const beforeImport = await listFiles(userDataDir);

  try {
    // Cancelar el diálogo nativo no es error ni cambia el estado (§7.1).
    await patchBackgroundImportDialog(electronApp, null);

    let dialog = await openBackgroundDialog(page);

    await expect(dialog.getByText(backgroundCopy.emptyTitle)).toBeVisible();
    await dialog.getByRole('button', { name: backgroundCopy.choose }).click();
    await expect(root).toHaveAttribute('data-background', 'none');
    await expect(page.getByText(backgroundCopy.errorImport)).toHaveCount(0);

    // Importar la imagen: el asset y el estilo se guardan; el flush del estilo
    // permite leer el fondo sin reabrir (B5 cubierto en el primer caso).
    await patchBackgroundImportDialog(electronApp, image);
    await dialog.getByRole('button', { name: backgroundCopy.choose }).click();

    await expect(root).toHaveAttribute('data-background', 'ready', {
      timeout: 30_000,
    });

    await expectStoredBackground(
      page,
      (background) => background.opacity > 0,
      'el fondo importado se guarda en style.background',
    );

    // Se cierra y se reabre el mapa para comprobar que el estilo persiste y se
    // recarga desde la base como en un reinicio del editor.
    await closeBackgroundDialog(dialog);
    await backToMaps(page);
    await openMap(page);
    await expect(root).toHaveAttribute('data-background', 'ready', {
      timeout: 30_000,
    });
    await expect(root).toHaveAttribute('data-background-visible', 'true');

    dialog = await openBackgroundDialog(page);

    await expect(dialog.getByAltText(backgroundCopy.previewAlt)).toBeVisible();
    await expect(
      dialog.getByRole('slider', { name: backgroundCopy.opacityLabel }),
    ).toBeVisible();

    const imported = await expectStoredBackground(
      page,
      (background) => background.opacity > 0,
      'el fondo persistido se lee al reabrir',
    );

    expect(imported.assetId).toMatch(UUID_V7);
    expect(imported.opacity).toBeCloseTo(0.8, 5);
    for (const [key, value] of Object.entries(imported.bounds)) {
      expect(Number.isFinite(value), `${key} debe ser finito`).toBe(true);
    }
    expect(imported.bounds.west).toBeLessThan(imported.bounds.east);
    expect(imported.bounds.south).toBeLessThan(imported.bounds.north);

    // Ninguna ruta del proceso principal llega a la interfaz.
    expect(await page.locator('body').innerText()).not.toContain(userDataDir);
    expect(await page.content()).not.toContain(userDataDir);

    await saveEvidence155(page, 'fondo-importado-claro');

    // Opacidad desde el diálogo: persiste y `data-background-visible` la sigue.
    const slider = dialog.getByRole('slider', {
      name: backgroundCopy.opacityLabel,
    });

    await setRangeValue(slider, 40);
    await expectStoredBackground(
      page,
      (background) => Math.abs(background.opacity - 0.4) < 0.001,
      'la opacidad al 40 % se guarda',
    );
    await expect(root).toHaveAttribute('data-background-visible', 'true');

    // Límites desde el diálogo: se aplican al confirmar el último campo.
    const nextBounds = { west: -10, south: -6, east: 12, north: 9 };

    await dialog
      .getByLabel(backgroundCopy.bounds.west, { exact: true })
      .fill(String(nextBounds.west));
    await dialog
      .getByLabel(backgroundCopy.bounds.south, { exact: true })
      .fill(String(nextBounds.south));
    await dialog
      .getByLabel(backgroundCopy.bounds.east, { exact: true })
      .fill(String(nextBounds.east));

    const northField = dialog.getByLabel(backgroundCopy.bounds.north, {
      exact: true,
    });

    await northField.fill(String(nextBounds.north));
    await northField.press('Enter');

    await expectStoredBackground(
      page,
      (background) =>
        background.bounds.west === nextBounds.west &&
        background.bounds.south === nextBounds.south &&
        background.bounds.east === nextBounds.east &&
        background.bounds.north === nextBounds.north,
      'los bounds se guardan al confirmar',
    );

    await waitForSaveState(page, 'saved');
    await closeBackgroundDialog(dialog);

    // SVG: el raster va antes de los vectores y se incrusta como WebP base64.
    const exportDirectory = join(userDataDir, 'qa-exports');
    const svgPath = join(exportDirectory, 'qa-fondo-svg');

    await mkdir(exportDirectory, { recursive: true });
    await patchSaveDialog(electronApp, svgPath);
    await exportAs(page, 'SVG', { scale: false, legend: false });

    const svg = await readFile(`${svgPath}.svg`, 'utf8');
    const imageIndex = svgBackgroundIndex(svg);
    const firstCircle = svg.indexOf('<circle');

    expect(imageIndex, 'el SVG incrusta el fondo WebP').toBeGreaterThan(-1);
    expect(firstCircle, 'el SVG conserva los vectores').toBeGreaterThan(-1);
    expect(imageIndex, 'el raster va debajo de los vectores').toBeLessThan(
      firstCircle,
    );
    await expect(page.getByText(/El fondo no cabía/u)).toHaveCount(0);

    // PNG: firma válida y dimensiones del contrato.
    const pngPath = join(exportDirectory, 'qa-fondo-png');

    await patchSaveDialog(electronApp, pngPath);
    await exportAs(page, 'PNG', { scale: false, legend: false });

    const pngBytes = await readFile(`${pngPath}.png`);
    const png = pngHeader(pngBytes);

    expect(png.signature).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(png.width).toBeGreaterThanOrEqual(1_920);
    expect(png.height).toBeGreaterThan(0);
    expect(pngBytes.byteLength).toBeLessThan(32 * 1024 * 1024);

    // Opacidad 0: el fondo sigue referenciado pero no se ve.
    dialog = await openBackgroundDialog(page);
    await setRangeValue(
      dialog.getByRole('slider', { name: backgroundCopy.opacityLabel }),
      0,
    );
    await expectStoredBackground(
      page,
      (background) => background.opacity === 0,
      'la opacidad 0 % se guarda sin quitar el fondo',
    );
    await expect(root).toHaveAttribute('data-background', 'ready');
    await expect(root).toHaveAttribute('data-background-visible', 'false');

    // Quitar: confirmación explícita y `background: null` persistido.
    await dialog.getByRole('button', { name: backgroundCopy.remove }).click();

    const confirm = page.getByRole('dialog', {
      name: backgroundCopy.removeDialog.title,
    });

    await expect(confirm).toBeVisible();
    await confirm
      .getByRole('button', { name: backgroundCopy.removeDialog.confirm })
      .click();

    await expect(root).toHaveAttribute('data-background', 'none');
    await expect(root).toHaveAttribute('data-background-visible', 'false');
    await expect
      .poll(async () => (await readMapDetail(page)).style.background, {
        timeout: 20_000,
      })
      .toBeNull();

    await waitForSaveState(page, 'saved');

    const afterRemove = await listFiles(userDataDir);
    const added = addedFiles(beforeImport, afterRemove);
    const isAllowed = (file: string): boolean =>
      ALLOWED_USERDATA_PREFIXES.some((prefix) => file.startsWith(prefix)) ||
      CHROMIUM_PROFILE_PREFIXES.some((prefix) => file.startsWith(prefix)) ||
      CHROMIUM_PROFILE_FILES.has(file);
    const unexpected = added.filter((file) => !isAllowed(file));
    const leftoverTemp = added.filter((file) =>
      file.startsWith('assets/.tmp/'),
    );
    const productStray = added.filter(
      (file) =>
        file.startsWith('exports/') ||
        file.startsWith('imports/') ||
        file.startsWith('backups/'),
    );

    await mkdir(QA_155_EVIDENCE_DIR, { recursive: true });
    await writeFile(
      `${QA_155_EVIDENCE_DIR}/background.json`,
      `${JSON.stringify(
        {
          issue: 155,
          capturedAt: new Date().toISOString(),
          imported: {
            assetId: imported.assetId,
            bounds: imported.bounds,
            opacity: imported.opacity,
          },
          storedBounds: nextBounds,
          svg: {
            embeddedWebp: imageIndex > -1,
            rasterBeforeVectors: imageIndex < firstCircle,
          },
          png: {
            width: png.width,
            height: png.height,
            bytes: pngBytes.byteLength,
          },
          userData: { added, unexpected, leftoverTemp, productStray },
          missingAsset: 'probado en el tercer caso',
          regression: {
            id: 'B5',
            summary:
              'importBackground espera al flush del estilo y deja data-background=ready sin reabrir el mapa',
          },
        },
        null,
        2,
      )}\n`,
      'utf8',
    );

    expect(
      unexpected,
      `archivos inesperados en userData: ${unexpected.join(', ')}`,
    ).toEqual([]);
    expect(leftoverTemp, 'assets/.tmp queda limpio').toEqual([]);
    expect(productStray, 'sin archivos en exports/imports/backups').toEqual([]);
    expect(
      added.some((file) => file.startsWith('assets/worlds/')),
      'el raster se guarda dentro de assets/worlds',
    ).toBe(true);
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});

test('asset ausente: estado missing, mapa usable y guardado intacto', async ({
  page,
  userDataDir,
}) => {
  test.setTimeout(120_000);

  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedDocument(page, {
    document: buildBackgroundDocument(),
    style: buildEditorStyle({
      assetId: MISSING_ASSET_ID,
      bounds: { west: -20, south: -10, east: 20, north: 10 },
      opacity: 0.8,
    }),
  });
  await openMap(page);

  const root = editorRoot(page);

  await expect(root).toHaveAttribute('data-background', 'missing', {
    timeout: 30_000,
  });
  await waitForFeatureCount(page, 1);

  // El mapa sigue visible y editable: el raster falta, no el resto.
  await expect(
    page.locator('.wc-map-editor__stage .maplibregl-canvas'),
  ).toBeVisible();

  const dialog = await openBackgroundDialog(page);

  await expect(dialog.getByText(backgroundCopy.missingTitle)).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: backgroundCopy.chooseOther }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: backgroundCopy.removeReference }),
  ).toBeVisible();

  // Ni una ruta del asset ni del perfil llega a la interfaz.
  expect(await page.locator('body').innerText()).not.toContain(userDataDir);
  expect(await page.content()).not.toContain(MISSING_ASSET_ID);

  await saveEvidence155(page, 'fondo-ausente-claro');

  await closeBackgroundDialog(dialog);

  // Guardar sigue funcionando: ocultar Lugares se persiste sin tocar el fondo.
  await layerRow(page, 'Lugares')
    .getByRole('button', { name: editor.layers.hideNamed('Lugares') })
    .click();

  await expect
    .poll(
      async () => {
        const document = await readDocument(page);

        return document?.layers.find((layer) => layer.id === 'places')?.visible;
      },
      { timeout: 20_000 },
    )
    .toBe(false);

  await waitForSaveState(page, 'saved');

  // El estilo del fondo ausente no se reescribe al guardar el documento.
  const detail = await readMapDetail(page);

  expect(detail.style.background?.assetId).toBe(MISSING_ASSET_ID);
});
