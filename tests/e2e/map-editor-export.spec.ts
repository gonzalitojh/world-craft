import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import type { MapDocument, MapFeature } from '../../src/shared/maps/document';
import { es as messages } from '../../src/renderer/messages/es';

import { expect, test } from './fixtures/electron-app';
import {
  MAP_NAME,
  buildEditorDocument,
  createMap,
  createWorld,
  dismissToasts,
  editorRoot,
  layerRow,
  openMap,
  openMaps,
  patchOpenDialog,
  patchSaveDialog,
  readDocument,
  restoreNativeDialogs,
  seedDocument,
  waitForFeatureCount,
  waitForSaveState,
} from './fixtures/maps-fixtures';

/**
 * E2E de exportación e importación del editor (#154).
 *
 * El proceso principal abre el diálogo nativo; aquí se parchea desde
 * `electronApp.evaluate` y las rutas viven dentro de `userDataDir`, que el
 * fixture borra al terminar. El producto nunca recibe rutas del renderer.
 */

const editor = messages.maps.editor;

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function buildExportDocument(): MapDocument {
  const features: MapFeature[] = [
    {
      id: 'place-norte',
      layerId: 'places',
      geometry: { type: 'Point', coordinates: [-8, 12] },
      properties: { name: 'Faro norte' },
    },
    {
      id: 'place-sur',
      layerId: 'places',
      geometry: { type: 'Point', coordinates: [4, -6] },
      properties: { name: 'Faro sur' },
    },
    {
      id: 'camino-costa',
      layerId: 'paths',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-12, -4],
          [0, 2],
          [10, 6],
        ],
      },
      properties: { name: 'Camino de la costa' },
    },
    {
      id: 'region-bahia',
      layerId: 'regions',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-10, 4],
            [2, 4],
            [2, 14],
            [-10, 4],
          ],
        ],
      },
      properties: { name: 'Bahía' },
    },
  ];

  return buildEditorDocument({ features });
}

async function openExportDialog(page: Page) {
  await page.getByRole('button', { name: editor.toolbar.export }).click();

  return page.getByRole('dialog', { name: editor.export.title });
}

interface ExportOptions {
  readonly extent?: 'current' | 'full';
  readonly labels?: boolean;
  readonly scale?: boolean;
  readonly legend?: boolean;
}

async function applyExportOptions(
  dialog: Locator,
  options: ExportOptions,
): Promise<void> {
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
    ['labels', editor.export.includeLabels],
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
}

async function exportAs(
  page: Page,
  format: 'GeoJSON' | 'SVG' | 'PNG',
  options: ExportOptions = {},
): Promise<void> {
  const dialog = await openExportDialog(page);

  await dialog.getByRole('radio', { name: format, exact: true }).check();
  await applyExportOptions(dialog, options);
  await dialog.getByRole('button', { name: editor.export.submit }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
}

test('GeoJSON, SVG y PNG: contenido, determinismo y capas ocultas', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedDocument(page, { document: buildExportDocument() });
  await openMap(page);

  await expect(editorRoot(page)).toHaveAttribute('data-feature-count', '4');

  try {
    // GeoJSON: FeatureCollection con las cuatro features y su capa.
    const geojsonPath = join(userDataDir, 'qa-mapa');

    await patchSaveDialog(electronApp, geojsonPath);
    await exportAs(page, 'GeoJSON');

    const geojsonText = await readFile(`${geojsonPath}.geojson`, 'utf8');
    const geojson = JSON.parse(geojsonText) as {
      readonly type: string;
      readonly features: readonly {
        readonly geometry: { readonly type: string };
        readonly properties: Readonly<Record<string, unknown>>;
      }[];
    };

    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.features).toHaveLength(4);
    expect(
      new Set(
        geojson.features.map((feature) => feature.properties.worldCraftLayerId),
      ),
    ).toEqual(new Set(['places', 'paths', 'regions']));

    // Ocultar Lugares: sus puntos no se exportan.
    await layerRow(page, 'Lugares')
      .getByRole('button', { name: editor.layers.hideNamed('Lugares') })
      .click();
    await waitForSaveState(page, 'saved');

    const hiddenPath = join(userDataDir, 'qa-mapa-visible');

    await patchSaveDialog(electronApp, hiddenPath);
    await exportAs(page, 'GeoJSON');

    const hiddenText = await readFile(`${hiddenPath}.geojson`, 'utf8');
    const hidden = JSON.parse(hiddenText) as {
      readonly features: readonly {
        readonly geometry: { readonly type: string };
      }[];
    };

    expect(hidden.features).toHaveLength(2);
    expect(
      hidden.features.every((feature) => feature.geometry.type !== 'Point'),
    ).toBe(true);

    // SVG: dos exportaciones idénticas, vectoriales y sin etiquetas. La escala y
    // la leyenda se desmarcan para que el documento no tenga ningún `<text>`:
    // las casillas de #155 se prueban en `map-editor-export-extent`.
    const svgOne = join(userDataDir, 'qa-mapa-uno');
    const svgTwo = join(userDataDir, 'qa-mapa-dos');

    await patchSaveDialog(electronApp, svgOne);
    await exportAs(page, 'SVG', { scale: false, legend: false });
    await patchSaveDialog(electronApp, svgTwo);
    await exportAs(page, 'SVG', { scale: false, legend: false });

    const svgFirst = await readFile(`${svgOne}.svg`, 'utf8');
    const svgSecond = await readFile(`${svgTwo}.svg`, 'utf8');

    expect(svgSecond).toBe(svgFirst);

    // El SVG puede empezar por la declaración XML; la raíz es `<svg`.
    const svgBody = svgFirst
      .replace(/^\uFEFF/, '')
      .replace(/^\s*<\?xml[\s\S]*?\?>/, '')
      .trimStart();

    expect(svgBody.startsWith('<svg')).toBe(true);
    expect(svgFirst).not.toContain('<text');
    expect(svgFirst).not.toContain('data-layer="labels"');
    expect(svgFirst).toMatch(/viewBox="0 0 \d+(\.\d+)? \d+(\.\d+)?"/);

    const moss = await page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue('--entity-moss')
        .trim(),
    );

    expect(moss.length).toBeGreaterThan(0);
    expect(svgFirst.toLowerCase()).toContain(moss.toLowerCase());

    // PNG: firma válida y al menos 1.920 px de ancho.
    const pngPath = join(userDataDir, 'qa-mapa-png');

    await patchSaveDialog(electronApp, pngPath);
    await exportAs(page, 'PNG');

    const png = await readFile(`${pngPath}.png`);

    expect([...png.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(1_920);
    expect(png.readUInt32BE(20)).toBeGreaterThan(0);
    expect(png.byteLength).toBeLessThan(32 * 1024 * 1024);
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});

test('importar: lote válido, geometrías no admitidas y catálogo de errores', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedDocument(page, { document: buildEditorDocument() });
  await openMap(page);

  const root = editorRoot(page);
  const validPath = join(userDataDir, 'qa-import.geojson');
  const multiPath = join(userDataDir, 'qa-multi.geojson');
  const collectionPath = join(userDataDir, 'qa-collection.geojson');
  const holesPath = join(userDataDir, 'qa-holes.geojson');
  const brokenPath = join(userDataDir, 'qa-broken.geojson');

  await writeFile(
    validPath,
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Delta' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [4, 0],
                [4, 4],
                [0, 0],
              ],
            ],
          },
        },
        {
          type: 'Feature',
          properties: { name: 'Ensenada' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [6, 6],
                [10, 6],
                [10, 10],
                [6, 6],
              ],
            ],
          },
        },
      ],
    }),
    'utf8',
  );
  await writeFile(
    multiPath,
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'MultiPolygon',
            coordinates: [
              [
                [
                  [0, 0],
                  [1, 0],
                  [1, 1],
                  [0, 0],
                ],
              ],
            ],
          },
        },
      ],
    }),
    'utf8',
  );
  await writeFile(
    collectionPath,
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'GeometryCollection', geometries: [] },
        },
      ],
    }),
    'utf8',
  );
  await writeFile(
    holesPath,
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [10, 0],
                [10, 10],
                [0, 0],
              ],
              [
                [2, 2],
                [4, 2],
                [4, 4],
                [2, 2],
              ],
            ],
          },
        },
      ],
    }),
    'utf8',
  );
  await writeFile(brokenPath, '{ "type": "FeatureCollection", ', 'utf8');

  try {
    // La capa activa debe admitir polígonos.
    await layerRow(page, 'Regiones')
      .getByRole('button', { name: /^Capa / })
      .click();

    // Importación válida: un solo paso, recuento y selección.
    await patchOpenDialog(electronApp, validPath);
    await page.getByRole('button', { name: editor.toolbar.import }).click();
    await waitForFeatureCount(page, 2);
    await waitForSaveState(page, 'saved');

    await expect(
      page.getByText(editor.import.success('2 elementos', 'Regiones')),
    ).toBeVisible();
    await expect(root).toHaveAttribute('data-selection', 'feature');

    const imported = await readDocument(page);

    expect(imported?.features).toHaveLength(2);
    expect(
      imported?.features.every((feature) => feature.layerId === 'regions'),
    ).toBe(true);
    expect(
      imported?.features.every(
        (feature) => feature.geometry.type === 'Polygon',
      ),
    ).toBe(true);

    await dismissToasts(page);

    // `Multi*` se aplana en elementos individuales: el MultiPolygon de una sola
    // parte entra como un Polygon más y el recuento lo refleja.
    await patchOpenDialog(electronApp, multiPath);
    await page.getByRole('button', { name: editor.toolbar.import }).click();
    await waitForFeatureCount(page, 3);
    await waitForSaveState(page, 'saved');

    await expect(
      page.getByText(editor.import.success('1 elemento', 'Regiones')),
    ).toBeVisible();
    await expect(root).toHaveAttribute('data-selection', 'feature');

    const flattened = await readDocument(page);

    expect(flattened?.features).toHaveLength(3);
    expect(
      flattened?.features.every(
        (feature) => feature.geometry.type === 'Polygon',
      ),
    ).toBe(true);

    await dismissToasts(page);

    // Los agujeros dejan de ser un error: el polígono se importa con sus dos
    // anillos y queda en solo lectura (el aviso de Propiedades se prueba en
    // `map-editor-multi-holes`).
    await patchOpenDialog(electronApp, holesPath);
    await page.getByRole('button', { name: editor.toolbar.import }).click();
    await waitForFeatureCount(page, 4);
    await waitForSaveState(page, 'saved');

    await expect(
      page.getByText(editor.import.success('1 elemento', 'Regiones')),
    ).toBeVisible();

    const holed = await readDocument(page);
    const holedFeature = holed?.features.at(-1);

    expect(holedFeature?.geometry.type).toBe('Polygon');
    expect(
      holedFeature?.geometry.type === 'Polygon'
        ? holedFeature.geometry.coordinates
        : [],
    ).toHaveLength(2);

    await dismissToasts(page);

    const failures: readonly {
      readonly path: string;
      readonly message: string | RegExp;
    }[] = [{ path: brokenPath, message: editor.import.errors.invalidJson }];

    for (const failure of failures) {
      await patchOpenDialog(electronApp, failure.path);
      await page.getByRole('button', { name: editor.toolbar.import }).click();

      await expect(root).toHaveAttribute('data-import-status', 'error');
      await expect(page.getByText(failure.message)).toBeVisible();

      // Nada cambia: ni el documento en pantalla ni el guardado.
      await expect(root).toHaveAttribute('data-feature-count', '4');
      expect((await readDocument(page))?.features).toHaveLength(4);

      await dismissToasts(page);
    }

    // `GeometryCollection` se rechaza sin tocar el documento. El texto nuevo
    // («colección de geometrías») está cubierto en `map-editor-multi-holes`
    // como fallo esperado B1: la UI aún traduce el código a un mensaje genérico.
    await patchOpenDialog(electronApp, collectionPath);
    await page.getByRole('button', { name: editor.toolbar.import }).click();

    await expect(root).toHaveAttribute('data-import-status', 'error');
    await expect(root).toHaveAttribute('data-feature-count', '4');
    expect((await readDocument(page))?.features).toHaveLength(4);
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});

test('cancelar el diálogo nativo no escribe ni cierra el diálogo de la aplicación', async ({
  electronApp,
  page,
  userDataDir,
}) => {
  await createWorld(page);
  await openMaps(page);
  await createMap(page, MAP_NAME);
  await seedDocument(page, { document: buildExportDocument() });
  await openMap(page);

  const target = join(userDataDir, 'qa-cancelado');

  try {
    await patchSaveDialog(electronApp, null);

    const dialog = await openExportDialog(page);

    await dialog.getByRole('radio', { name: 'GeoJSON', exact: true }).check();
    await dialog.getByRole('button', { name: editor.export.submit }).click();

    // La exportación termina en `cancelled`: el diálogo sigue abierto y no hay
    // aviso de éxito ni archivo.
    await expect(editorRoot(page)).toHaveAttribute(
      'data-export-status',
      'idle',
    );
    await expect(dialog).toBeVisible();
    await expect(page.getByText(/Mapa exportado como/)).toHaveCount(0);
    expect(await fileExists(`${target}.geojson`)).toBe(false);

    await dialog.getByRole('button', { name: editor.export.cancel }).click();
    await expect(dialog).toHaveCount(0);
  } finally {
    await restoreNativeDialogs(electronApp);
  }
});
