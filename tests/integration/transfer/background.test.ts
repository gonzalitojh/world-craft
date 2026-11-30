import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { eq } from 'drizzle-orm';
import yazl from 'yazl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { assets } from '@/main/db/schema/assets';
import { maps } from '@/main/db/schema/maps';
import { worlds } from '@/main/db/schema/worlds';
import {
  readArchiveEntry,
  readArchiveIndex,
} from '@/main/transfer/archive/reader';
import { exportWorld } from '@/main/transfer/export/service';
import { parseManifestJson } from '@/main/transfer/format/manifest';
import {
  createImportService,
  type ImportService,
} from '@/main/transfer/import/service';
import { createDefaultMapStyle, serializeMapStyle } from '@/shared/maps/style';
import {
  createTransferFixture,
  FIXTURE_MAP_ID,
  FIXTURE_WORLD_ID,
  insertAsset,
  type TransferFixture,
} from '../helpers/transfer-fixture';

const IMPORT_TIME = 1_900_000_000_000;
const BACKGROUND_ASSET_ID = '018f1000-0000-7000-8000-000000000308';
const BACKGROUND_BOUNDS = {
  west: -12.5,
  south: 2.25,
  east: -3.75,
  north: 9.5,
};
const BACKGROUND_OPACITY = 0.65;

let fixture: TransferFixture;
let archive: string;
let backgroundAssetId: string;

beforeEach(async () => {
  fixture = await createTransferFixture();
  archive = join(fixture.rootDir, 'cronica.zip');

  const background = await insertAsset(
    fixture.database,
    fixture.assetsDir,
    FIXTURE_WORLD_ID,
    {
      id: BACKGROUND_ASSET_ID,
      kind: 'map',
      width: 320,
      height: 240,
      alt: null,
      createdAt: 1_700_000_000_100,
    },
  );

  backgroundAssetId = background.id;

  fixture.database
    .update(maps)
    .set({
      style: serializeMapStyle({
        ...createDefaultMapStyle(),
        background: {
          assetId: backgroundAssetId,
          bounds: BACKGROUND_BOUNDS,
          opacity: BACKGROUND_OPACITY,
        },
      }),
    })
    .where(eq(maps.id, FIXTURE_MAP_ID))
    .run();

  await exportWorld({
    database: fixture.database,
    sqlite: fixture.sqlite,
    assetsDir: fixture.assetsDir,
    worldId: FIXTURE_WORLD_ID,
    destinationFile: archive,
    appVersion: '0.1.0',
    schemaVersion: fixture.schemaVersion,
    now: () => 1_800_000_000_000,
  });
});

afterEach(async () => {
  fixture.close();
  await fixture.cleanup();
});

function createService(): ImportService {
  return createImportService({
    database: fixture.database,
    sqlite: fixture.sqlite,
    importsDir: fixture.importsDir,
    assetsDir: fixture.assetsDir,
    assetsWorldsDir: fixture.assetsWorldsDir,
    assetsTempDir: fixture.assetsTempDir,
    schemaVersion: fixture.schemaVersion,
    now: () => IMPORT_TIME,
  });
}

async function countWorlds(): Promise<number> {
  return fixture.database.select().from(worlds).all().length;
}

async function countMaps(): Promise<number> {
  return fixture.database.select().from(maps).all().length;
}

describe('transferencia del fondo raster', () => {
  it('importa el asset del fondo y remapea su referencia con bounds y opacidad', async () => {
    const result = await createService().importWorld(archive);

    expect(result.counts.assets).toBe(7);

    const importedMaps = fixture.database
      .select()
      .from(maps)
      .where(eq(maps.worldId, result.worldId))
      .all();

    expect(importedMaps).toHaveLength(1);

    const style = JSON.parse(importedMaps[0]?.style ?? '{}') as {
      version: number;
      background: {
        assetId: string;
        bounds: typeof BACKGROUND_BOUNDS;
        opacity: number;
      } | null;
    };

    expect(style.version).toBe(3);
    expect(style.background).not.toBeNull();
    expect(style.background?.assetId).not.toBe(backgroundAssetId);
    expect(style.background?.bounds).toEqual(BACKGROUND_BOUNDS);
    expect(style.background?.opacity).toBe(BACKGROUND_OPACITY);

    const importedAsset = fixture.database
      .select()
      .from(assets)
      .where(eq(assets.id, style.background?.assetId ?? ''))
      .get();

    expect(importedAsset?.worldId).toBe(result.worldId);
    expect(importedAsset?.kind).toBe('map');

    const file = join(
      fixture.assetsDir,
      ...(importedAsset?.relativePath ?? '').split('/'),
    );

    expect((await stat(file)).size).toBe(importedAsset?.size);
  });

  it('rechaza el paquete si el asset del fondo no viaja en el ZIP', async () => {
    const incomplete = join(fixture.rootDir, 'sin-fondo.zip');

    await removeAssetFromArchive(archive, incomplete, backgroundAssetId);

    const worldsBefore = await countWorlds();
    const mapsBefore = await countMaps();

    await expect(createService().importWorld(incomplete)).rejects.toMatchObject(
      { code: 'TRANSFER_ASSET_INVALID' },
    );

    expect(await countWorlds()).toBe(worldsBefore);
    expect(await countMaps()).toBe(mapsBefore);
    await expect(readdir(fixture.importsTempDir)).resolves.toEqual([]);
    expect((await readdir(fixture.assetsTempDir)).length).toBe(0);
  });

  it('rechaza el paquete si el fondo apunta a un asset de tipo imagen', async () => {
    const wrongKind = join(fixture.rootDir, 'fondo-imagen.zip');

    await rewriteWorld(archive, wrongKind, (world) => {
      const asset = world.assets.find(
        (entry) => entry.id === backgroundAssetId,
      );

      if (asset === undefined) {
        throw new Error('La prueba esperaba el asset del fondo.');
      }

      asset.kind = 'image';
    });

    const worldsBefore = await countWorlds();
    const mapsBefore = await countMaps();

    await expect(createService().importWorld(wrongKind)).rejects.toMatchObject({
      code: 'TRANSFER_ASSET_INVALID',
    });

    expect(await countWorlds()).toBe(worldsBefore);
    expect(await countMaps()).toBe(mapsBefore);
  });

  it('normaliza un estilo v2 del paquete v3 a v3 sin fondo', async () => {
    const legacyStyle = join(fixture.rootDir, 'estilo-v2.zip');

    await rewriteWorld(archive, legacyStyle, (world) => {
      world.maps[0]!.style = {
        format: 'world-craft-map-style',
        version: 2,
        background: null,
        region: { fill: null, stroke: null, width: 1.5, opacity: 1 },
        path: { fill: null, stroke: null, width: 2, opacity: 1 },
        point: { fill: null, stroke: null, width: 2, opacity: 1 },
      };
    });

    const result = await createService().importWorld(legacyStyle);
    const importedMaps = fixture.database
      .select()
      .from(maps)
      .where(eq(maps.worldId, result.worldId))
      .all();

    expect(importedMaps).toHaveLength(1);

    const style = JSON.parse(importedMaps[0]?.style ?? '{}') as {
      version: number;
      background: unknown;
    };

    expect(style.version).toBe(3);
    expect(style.background).toBeNull();
  });
});

interface TestWorld {
  assets: { id: string; kind: string }[];
  maps: { style: unknown }[];
}

/** Reescribe `world.json` de un paquete y actualiza su checksum. */
async function rewriteWorld(
  source: string,
  destination: string,
  mutate: (world: TestWorld) => void,
): Promise<void> {
  const index = await readArchiveIndex(source);
  const manifest = parseManifestJson(
    (await readArchiveEntry(source, 'manifest.json', 16 * 1024 ** 2)).toString(
      'utf8',
    ),
  );
  const worldBuffer = await readArchiveEntry(
    source,
    'world.json',
    256 * 1024 ** 2,
  );
  const world = JSON.parse(worldBuffer.toString('utf8')) as TestWorld;

  mutate(world);

  await writeArchive({
    source,
    destination,
    index,
    manifest,
    world,
    excludedAssetPath: null,
  });
}

/**
 * Quita un asset de `world.json`, del manifiesto y del ZIP.
 *
 * El paquete resultante sigue siendo coherente a nivel de manifiesto; es el
 * plan de importación el que debe detectar que el estilo lo referencia.
 */
async function removeAssetFromArchive(
  source: string,
  destination: string,
  assetId: string,
): Promise<void> {
  const index = await readArchiveIndex(source);
  const manifest = parseManifestJson(
    (await readArchiveEntry(source, 'manifest.json', 16 * 1024 ** 2)).toString(
      'utf8',
    ),
  );
  const worldBuffer = await readArchiveEntry(
    source,
    'world.json',
    256 * 1024 ** 2,
  );
  const world = JSON.parse(worldBuffer.toString('utf8')) as TestWorld;
  const assetPath = `assets/${assetId}.webp`;

  world.assets = world.assets.filter((asset) => asset.id !== assetId);

  await writeArchive({
    source,
    destination,
    index,
    manifest: {
      ...manifest,
      counts: { ...manifest.counts, assets: manifest.counts.assets - 1 },
    },
    world,
    excludedAssetPath: assetPath,
  });
}

interface WriteArchiveInput {
  readonly source: string;
  readonly destination: string;
  readonly index: Awaited<ReturnType<typeof readArchiveIndex>>;
  readonly manifest: ReturnType<typeof parseManifestJson>;
  readonly world: TestWorld;
  readonly excludedAssetPath: string | null;
}

async function writeArchive(input: WriteArchiveInput): Promise<void> {
  const worldBuffer = Buffer.from(
    `${JSON.stringify(input.world, null, 2)}\n`,
    'utf8',
  );
  const files = input.manifest.files
    .filter((file) => file.path !== input.excludedAssetPath)
    .map((file) =>
      file.path === 'world.json'
        ? {
            path: file.path,
            size: worldBuffer.byteLength,
            sha256: createHash('sha256').update(worldBuffer).digest('hex'),
          }
        : file,
    );
  const manifest = { ...input.manifest, files };
  const zip = new yazl.ZipFile();

  zip.addBuffer(
    Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`),
    'manifest.json',
    {
      mtime: new Date('1980-01-01T00:00:00.000Z'),
      mode: 0o644,
      compress: true,
    },
  );
  zip.addBuffer(worldBuffer, 'world.json', {
    mtime: new Date('1980-01-01T00:00:00.000Z'),
    mode: 0o644,
    compress: true,
  });

  for (const entry of input.index.entries) {
    if (
      entry.parsed.kind !== 'asset' ||
      entry.path === input.excludedAssetPath
    ) {
      continue;
    }

    zip.addBuffer(
      await readArchiveEntry(input.source, entry.path, 25 * 1024 * 1024),
      entry.path,
      {
        mtime: new Date('1980-01-01T00:00:00.000Z'),
        mode: 0o644,
        compress: false,
      },
    );
  }

  zip.end();
  await pipeline(zip.outputStream, createWriteStream(input.destination));
}
