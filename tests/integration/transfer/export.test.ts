import { createHash } from 'node:crypto';
import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  readArchiveEntry,
  readArchiveIndex,
  type ArchiveLimits,
} from '@/main/transfer/archive/reader';
import { TransferError } from '@/main/transfer/errors';
import { parseManifestJson } from '@/main/transfer/format/manifest';
import {
  parseWorldTransferJson,
  type WorldTransfer,
} from '@/main/transfer/format/world';
import { exportWorld } from '@/main/transfer/export/service';
import {
  TRANSFER_SPACE_MARGIN_BYTES,
  type FreeSpaceProbe,
} from '@/main/transfer/fs';
import {
  closeDatabase,
  openDatabase,
  readUserVersion,
} from '@/main/db/connection';
import { createDatabaseClient } from '@/main/db/client';
import { entities } from '@/main/db/schema/entities';
import { maps } from '@/main/db/schema/maps';
import { createTrashService } from '@/main/trash/service';
import {
  createEmptyMapDocument,
  serializeMapDocument,
} from '@/shared/maps/document';
import {
  MAP_DOCUMENT_V4_LIMITS,
  createEmptyMapDocumentV4,
  serializeMapDocumentV4Compact,
  type MapV4Operation,
} from '@/shared/maps/document-v4';
import { createDefaultMapStyle, serializeMapStyle } from '@/shared/maps/style';
import {
  createTransferFixture,
  FIXTURE_ASSET_GALLERY_ONE_ID,
  FIXTURE_ASSET_MAP_THUMB_ID,
  FIXTURE_ENTITY_ARIA_ID,
  FIXTURE_ENTITY_DELETED_ID,
  FIXTURE_MAP_ID,
  FIXTURE_TRASHED_WORLD_ID,
  FIXTURE_WORLD_ID,
  insertAsset,
  type TransferFixture,
} from '../helpers/transfer-fixture';

let fixture: TransferFixture;
let destination: string;

beforeEach(async () => {
  fixture = await createTransferFixture();
  destination = join(fixture.rootDir, 'cronica.zip');
});

afterEach(async () => {
  fixture.close();
  await fixture.cleanup();
});

function exportOptions(
  overrides: {
    readonly file?: string;
    readonly signal?: AbortSignal;
    readonly readFreeSpace?: FreeSpaceProbe;
    readonly limits?: ArchiveLimits;
  } = {},
) {
  return {
    database: fixture.database,
    sqlite: fixture.sqlite,
    assetsDir: fixture.assetsDir,
    worldId: FIXTURE_WORLD_ID,
    destinationFile: overrides.file ?? destination,
    appVersion: '0.1.0',
    schemaVersion: fixture.schemaVersion,
    now: () => 1_800_000_000_000,
    ...(overrides.signal === undefined ? {} : { signal: overrides.signal }),
    ...(overrides.readFreeSpace === undefined
      ? {}
      : { readFreeSpace: overrides.readFreeSpace }),
    ...(overrides.limits === undefined ? {} : { limits: overrides.limits }),
  };
}

async function readWorldFromZip(file: string): Promise<WorldTransfer> {
  const buffer = await readArchiveEntry(file, 'world.json', 256 * 1024 ** 2);

  return parseWorldTransferJson(buffer.toString('utf8'));
}

const V4_OPERATIONS: readonly MapV4Operation[] = [
  {
    kind: 'brush',
    id: 'brush-1',
    layerId: 'terrain',
    seed: 42,
    points: [{ x: 100, y: 100 }],
    size: 24,
    opacity: 0.8,
    roughness: 0.3,
    density: 0.5,
    color: '#aabbcc',
    variant: 2,
  },
  {
    kind: 'stamp',
    id: 'stamp-1',
    layerId: 'vegetation',
    seed: 7,
    stamp: 'forest',
    x: 300,
    y: 200,
    size: 120,
    rotation: 0,
    variant: 3,
  },
  {
    kind: 'path',
    id: 'path-1',
    layerId: 'routes',
    seed: 11,
    points: [{ x: 100, y: 100 }],
    width: 6,
    color: '#8c6d2f',
    rank: 'primary',
  },
  {
    kind: 'label',
    id: 'label-1',
    layerId: 'annotations',
    seed: 13,
    text: 'Puerto Viejo',
    x: 400,
    y: 300,
    size: 20,
    color: '#222723',
    role: 'label',
    halo: '#fbfaf7',
  },
];

/** Documento v4 válido cuyo JSON compacto supera 8 MiB. */
function oversizedV4Document() {
  const text = 'á'.repeat(MAP_DOCUMENT_V4_LIMITS.maxTextLength);

  return createEmptyMapDocumentV4({
    operations: Array.from({ length: 15_000 }, (_, index): MapV4Operation => ({
      kind: 'label',
      id: `label-${index}`,
      layerId: 'annotations',
      seed: 13,
      text,
      x: 400,
      y: 300,
      size: 20,
      color: '#222723',
      role: 'label',
      halo: '#fbfaf7',
    })),
  });
}

describe('exportación de un mundo', () => {
  it('rechaza la exportación sin espacio antes de escribir', async () => {
    await expect(
      exportWorld({
        ...exportOptions(),
        readFreeSpace: async () => 0,
      }),
    ).rejects.toMatchObject({ code: 'TRANSFER_NO_SPACE' });

    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('suma el destino existente al espacio requerido', async () => {
    const baseline = join(fixture.rootDir, 'base.zip');
    let baseRequired = 0;

    await exportWorld({
      ...exportOptions({ file: baseline }),
      readFreeSpace: async (_directory, requiredBytes) => {
        baseRequired = requiredBytes;
        return Number.MAX_SAFE_INTEGER;
      },
    });

    const existingSize = 1024;

    await writeFile(destination, Buffer.alloc(existingSize, 1));

    let requiredWithExisting = 0;

    await expect(
      exportWorld({
        ...exportOptions(),
        readFreeSpace: async (_directory, requiredBytes) => {
          requiredWithExisting = requiredBytes;
          return baseRequired + TRANSFER_SPACE_MARGIN_BYTES + existingSize - 1;
        },
      }),
    ).rejects.toMatchObject({ code: 'TRANSFER_NO_SPACE' });

    expect(requiredWithExisting - baseRequired).toBe(existingSize);
  });

  it('exporta y verifica un world.json muy comprimible', async () => {
    const text = 'A'.repeat(50_000);
    const description = JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text }],
        },
      ],
    });
    const aria = fixture.database
      .select()
      .from(entities)
      .where(eq(entities.id, FIXTURE_ENTITY_ARIA_ID))
      .get();

    if (aria === undefined) {
      throw new Error('La prueba esperaba la ficha Aria.');
    }

    fixture.database
      .update(entities)
      .set({ description, descriptionText: text })
      .where(eq(entities.worldId, FIXTURE_WORLD_ID))
      .run();
    fixture.database
      .insert(entities)
      .values(
        Array.from({ length: 6 }, (_, index) => ({
          id: `018f1000-0000-7000-8000-00000000060${index}`,
          worldId: FIXTURE_WORLD_ID,
          typeId: aria.typeId,
          name: `Relleno ${index}`,
          slug: `relleno-${index}`,
          aliases: '[]',
          summary: null,
          description,
          descriptionText: text,
          imageAssetId: null,
          attributes: '{}',
          status: 'active',
          isFavorite: 0,
          createdAt: 1_800_000_000_000 + index,
          updatedAt: 1_800_000_000_000 + index,
          deletedAt: null,
        })),
      )
      .run();

    await exportWorld(exportOptions());

    const index = await readArchiveIndex(destination, {
      maxCompressionRatio: Number.POSITIVE_INFINITY,
    });
    const worldEntry = index.entries.find(
      (entry) => entry.parsed.kind === 'world',
    );

    expect(worldEntry).toBeDefined();
    expect(worldEntry?.compressedSize).toBeGreaterThan(0);
    expect(
      (worldEntry?.uncompressedSize ?? 0) / (worldEntry?.compressedSize ?? 1),
    ).toBeGreaterThan(50);
  });

  it('exporta solo contenido vivo con assets y un mundo coherente', async () => {
    const result = await exportWorld(exportOptions());

    expect(result.worldId).toBe(FIXTURE_WORLD_ID);
    expect(result.worldName).toBe('Crónica de las Mareas');
    expect(result.fileName).toBe('cronica.zip');
    expect(result.size).toBeGreaterThan(0);
    expect(result.counts).toEqual({
      entities: 2,
      entityTypes: 1,
      relationTypes: 1,
      tags: 2,
      relations: 3,
      versions: 2,
      assets: 6,
      maps: 1,
    });
    expect(result.warnings).toEqual([]);

    const index = await readArchiveIndex(destination);

    expect(index.entries).toHaveLength(8);
    expect(
      index.entries.filter((entry) => entry.parsed.kind === 'asset'),
    ).toHaveLength(6);

    const manifest = parseManifestJson(
      (
        await readArchiveEntry(destination, 'manifest.json', 16 * 1024 ** 2)
      ).toString('utf8'),
    );

    expect(manifest.format).toBe('world-craft-world');
    expect(manifest.formatVersion).toBe(3);
    expect(manifest.assetsIncluded).toBe(true);
    expect(manifest.world.name).toBe('Crónica de las Mareas');
    expect(manifest.files).toHaveLength(7);
    expect(manifest.counts).toEqual(result.counts);

    const world = await readWorldFromZip(destination);

    expect(world.formatVersion).toBe(3);
    expect(world.entities.map((entity) => entity.name)).toEqual([
      'Aria',
      'Orden del Faro',
    ]);
    expect(world.entities.some((entity) => entity.name === 'Eco')).toBe(false);
    expect(world.coverAssetId).not.toBeNull();
    expect(world.tags.map((tag) => tag.name)).toEqual(['Mar', 'Norte']);
    expect(world.relations).toHaveLength(3);
    expect(world.entityTypes.types).toHaveLength(1);
    expect(world.relationTypes.types).toHaveLength(1);

    expect(world.maps).toHaveLength(1);

    const map = world.maps[0];

    expect(map?.name).toBe('Costa norte');
    expect(map?.description).toBe('Mapa de la costa y el faro.');
    expect(map?.document.layers).toHaveLength(3);
    expect(map?.document.version).toBe(3);

    if (map?.document.version !== 3) {
      throw new Error('La prueba esperaba un documento v3.');
    }

    expect(map.document.features).toHaveLength(2);
    expect(map?.featureCount).toBe(2);
    expect(map?.revision).toBe(3);
    expect(map?.style.format).toBe('world-craft-map-style');
    expect(map?.style.version).toBe(3);
    expect(map?.bounds).toEqual({
      west: -10,
      south: 0,
      east: -5,
      north: 5,
      zoom: 4,
    });
    expect(map?.thumbnailAssetId).toBe(FIXTURE_ASSET_MAP_THUMB_ID);
    expect(
      world.assets.find((asset) => asset.id === FIXTURE_ASSET_MAP_THUMB_ID)
        ?.kind,
    ).toBe('map');
    expect(world.maps.some((entry) => entry.name === 'Mapa en papelera')).toBe(
      false,
    );

    const aria = world.entities.find((entity) => entity.name === 'Aria');

    expect(aria?.versions).toHaveLength(2);
    expect(aria?.gallery).toHaveLength(2);
    expect(aria?.tagNames).toEqual(['Mar', 'Norte']);
    expect(aria?.attributes).toMatchObject({ age: 34, status: 'alive' });

    const order = world.entities.find(
      (entity) => entity.name === 'Orden del Faro',
    );
    expect(order?.attributes.leader).toBeDefined();
    expect(order?.description).not.toBeNull();

    // La actividad no viaja dentro de ningún bloque.
    expect(JSON.stringify(world)).not.toContain('activity_log');
    expect(JSON.stringify(world)).not.toContain('"world.updated"');

    expect(readUserVersion(fixture.sqlite)).toBe(11);
  });

  it('exporta un mundo v4 con el documento compacto y checksums coherentes', async () => {
    const document = createEmptyMapDocumentV4({ operations: V4_OPERATIONS });

    fixture.database
      .update(maps)
      .set({
        document: serializeMapDocumentV4Compact(document),
        featureCount: document.operations.length,
        bounds: null,
        revision: 4,
      })
      .where(eq(maps.id, FIXTURE_MAP_ID))
      .run();

    const result = await exportWorld(exportOptions());

    expect(result.counts).toEqual({
      entities: 2,
      entityTypes: 1,
      relationTypes: 1,
      tags: 2,
      relations: 3,
      versions: 2,
      assets: 6,
      maps: 1,
    });
    expect(result.warnings).toEqual([]);

    const manifest = parseManifestJson(
      (
        await readArchiveEntry(destination, 'manifest.json', 16 * 1024 ** 2)
      ).toString('utf8'),
    );

    expect(manifest.formatVersion).toBe(4);

    const worldBuffer = await readArchiveEntry(
      destination,
      'world.json',
      256 * 1024 ** 2,
    );
    const worldText = worldBuffer.toString('utf8');
    const world = parseWorldTransferJson(worldText);

    expect(world.formatVersion).toBe(4);
    // v4 se escribe compacto: el JSON reparado es idéntico al archivo.
    expect(worldText).toBe(JSON.stringify(world));

    const worldFile = manifest.files.find((file) => file.path === 'world.json');

    expect(worldFile?.size).toBe(worldBuffer.byteLength);
    expect(createHash('sha256').update(worldBuffer).digest('hex')).toBe(
      worldFile?.sha256,
    );

    const map = world.maps[0];

    expect(map?.document.version).toBe(4);

    if (map?.document.version !== 4) {
      throw new Error('La prueba esperaba un documento v4.');
    }

    expect(map.document.canvas).toEqual({
      width: 2_048,
      height: 1_152,
      background: '#fbfaf7',
      metersPerPixel: 1,
    });
    expect(map.document.layers).toHaveLength(6);
    expect(map.document.operations).toHaveLength(4);
    expect(map.document.operations.map((operation) => operation.seed)).toEqual([
      42, 7, 11, 13,
    ]);
    expect(
      map.document.operations.find((operation) => operation.kind === 'label'),
    ).toMatchObject({ text: 'Puerto Viejo', halo: '#fbfaf7' });
    expect(map.featureCount).toBe(4);
    expect(map.thumbnailAssetId).toBe(FIXTURE_ASSET_MAP_THUMB_ID);
    expect(map.style.version).toBe(3);
    expect(map.bounds).toBeNull();
    expect(
      world.assets.find((asset) => asset.id === FIXTURE_ASSET_MAP_THUMB_ID)
        ?.kind,
    ).toBe('map');
  });

  it('rechaza un mapa v4 de más de 8 MiB sin dejar paquete ni .partial', async () => {
    const document = oversizedV4Document();

    expect(Buffer.byteLength(JSON.stringify(document), 'utf8')).toBeGreaterThan(
      MAP_DOCUMENT_V4_LIMITS.maxBytes,
    );

    fixture.database
      .update(maps)
      .set({ document: serializeMapDocumentV4Compact(document) })
      .where(eq(maps.id, FIXTURE_MAP_ID))
      .run();

    await expect(exportWorld(exportOptions())).rejects.toMatchObject({
      code: 'TRANSFER_LIMIT_EXCEEDED',
    });
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(
      (await readdir(fixture.rootDir)).filter((file) =>
        file.endsWith('.partial'),
      ),
    ).toEqual([]);
  });

  it('rechaza un world.json que supera el límite antes de escribir', async () => {
    await expect(
      exportWorld({ ...exportOptions(), limits: { maxWorldBytes: 64 } }),
    ).rejects.toMatchObject({ code: 'TRANSFER_LIMIT_EXCEEDED' });

    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(
      (await readdir(fixture.rootDir)).filter((file) =>
        file.endsWith('.partial'),
      ),
    ).toEqual([]);
  });

  it('exporta el fondo raster y remapea su referencia sin perder bounds ni opacidad', async () => {
    const background = await insertAsset(
      fixture.database,
      fixture.assetsDir,
      FIXTURE_WORLD_ID,
      {
        id: '018f1000-0000-7000-8000-000000000308',
        kind: 'map',
        width: 320,
        height: 240,
        alt: null,
        createdAt: 1_700_000_000_100,
      },
    );
    const backgroundBounds = {
      west: -12.5,
      south: 2.25,
      east: -3.75,
      north: 9.5,
    };
    const style = {
      ...createDefaultMapStyle(),
      background: {
        assetId: background.id,
        bounds: backgroundBounds,
        opacity: 0.65,
      },
    };

    fixture.database
      .update(maps)
      .set({ style: serializeMapStyle(style) })
      .where(eq(maps.id, FIXTURE_MAP_ID))
      .run();

    const result = await exportWorld(exportOptions());

    expect(result.counts.assets).toBe(7);

    const world = await readWorldFromZip(destination);
    const map = world.maps[0];

    expect(map?.style.version).toBe(3);
    expect(map?.style.background).toEqual({
      assetId: background.id,
      bounds: backgroundBounds,
      opacity: 0.65,
    });
    expect(world.assets.find((asset) => asset.id === background.id)?.kind).toBe(
      'map',
    );

    const index = await readArchiveIndex(destination);

    expect(
      index.entries.some(
        (entry) => entry.path === `assets/${background.id}.webp`,
      ),
    ).toBe(true);
  });

  it('falla si el estilo del mapa no valida en vez de exportar un mapa roto', async () => {
    const style = {
      ...createDefaultMapStyle(),
      background: {
        assetId: '018f1000-0000-7000-8000-000000000309',
        bounds: { west: 0, south: 0, east: 1, north: 1 },
        opacity: 2,
      },
    };

    fixture.database
      .update(maps)
      .set({ style: serializeMapStyle(style) })
      .where(eq(maps.id, FIXTURE_MAP_ID))
      .run();

    await expect(exportWorld(exportOptions())).rejects.toMatchObject({
      code: 'TRANSFER_WORLD_INVALID',
    });
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('falla si el asset del fondo no existe en el mundo', async () => {
    const style = {
      ...createDefaultMapStyle(),
      background: {
        assetId: '018f1000-0000-7000-8000-000000000309',
        bounds: { west: 0, south: 0, east: 1, north: 1 },
        opacity: 0.5,
      },
    };

    fixture.database
      .update(maps)
      .set({ style: serializeMapStyle(style) })
      .where(eq(maps.id, FIXTURE_MAP_ID))
      .run();

    await expect(exportWorld(exportOptions())).rejects.toMatchObject({
      code: 'TRANSFER_ASSET_INVALID',
    });
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('la exportación v3 sigue funcionando tras rechazar restaurar un mapa homónimo', async () => {
    const deletedId = '018f1000-0000-7000-8000-000000000599';

    fixture.database
      .insert(maps)
      .values({
        id: deletedId,
        worldId: FIXTURE_WORLD_ID,
        name: 'Costa norte',
        description: null,
        document: serializeMapDocument(createEmptyMapDocument()),
        style: serializeMapStyle(createDefaultMapStyle()),
        bounds: null,
        thumbnailAssetId: null,
        revision: 1,
        featureCount: 0,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
        deletedAt: 1_700_000_000_100,
      })
      .run();

    const trash = createTrashService({
      database: fixture.database,
      sqlite: fixture.sqlite,
    });

    expect(trash.restore({ kind: 'map', id: deletedId })).toEqual({
      restored: false,
      reason: 'name-taken',
    });

    await exportWorld(exportOptions());

    const world = await readWorldFromZip(destination);
    const liveMaps = world.maps.filter((map) => map.name === 'Costa norte');

    expect(liveMaps).toHaveLength(1);
    expect(liveMaps[0]?.id).not.toBe(deletedId);
  });

  it('sanea enlaces y referencias rotas con avisos', async () => {
    fixture.database
      .update(entities)
      .set({
        description: JSON.stringify({
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Eco',
                  marks: [
                    {
                      type: 'link',
                      attrs: {
                        href: `wc-entity://${FIXTURE_ENTITY_DELETED_ID}`,
                      },
                    },
                  ],
                },
              ],
            },
          ],
        }),
        attributes: JSON.stringify({
          age: 34,
          affiliation: FIXTURE_ENTITY_DELETED_ID,
        }),
      })
      .where(eq(entities.id, FIXTURE_ENTITY_ARIA_ID))
      .run();

    const result = await exportWorld(exportOptions());

    expect(result.warnings).toEqual([
      { code: 'broken-entity-link', count: 1 },
      { code: 'broken-reference-attribute', count: 1 },
    ]);

    const world = await readWorldFromZip(destination);
    const aria = world.entities.find((entity) => entity.name === 'Aria');

    expect(aria?.description).not.toContain(FIXTURE_ENTITY_DELETED_ID);
    expect(aria?.attributes.affiliation).toBeUndefined();
  });

  it('exporta desde una conexión de solo lectura como el worker', async () => {
    const sqlite = openDatabase({
      file: fixture.databaseFile,
      readonly: true,
    });
    const database = createDatabaseClient(sqlite);

    try {
      const result = await exportWorld({
        ...exportOptions(),
        database: database.orm,
        sqlite: database.sqlite,
      });

      expect(result.counts.entities).toBe(2);
      expect((await stat(destination)).size).toBeGreaterThan(0);
    } finally {
      closeDatabase(sqlite);
    }
  });

  it('produce un paquete determinista con el mismo reloj', async () => {
    const second = join(fixture.rootDir, 'cronica-2.zip');

    await exportWorld(exportOptions());
    await exportWorld(exportOptions({ file: second }));

    const firstManifest = await readArchiveEntry(
      destination,
      'manifest.json',
      16 * 1024 ** 2,
    );
    const secondManifest = await readArchiveEntry(
      second,
      'manifest.json',
      16 * 1024 ** 2,
    );
    const firstWorld = await readArchiveEntry(
      destination,
      'world.json',
      256 * 1024 ** 2,
    );
    const secondWorld = await readArchiveEntry(
      second,
      'world.json',
      256 * 1024 ** 2,
    );

    expect(firstManifest.equals(secondManifest)).toBe(true);
    expect(firstWorld.equals(secondWorld)).toBe(true);
  });

  it('aborta y limpia el .partial si falta un asset', async () => {
    await rm(
      join(
        fixture.assetsDir,
        'worlds',
        FIXTURE_WORLD_ID,
        `${FIXTURE_ASSET_GALLERY_ONE_ID}.webp`,
      ),
    );
    await writeFile(destination, 'anterior', 'utf8');

    await expect(exportWorld(exportOptions())).rejects.toMatchObject({
      code: 'TRANSFER_ASSET_INVALID',
    });

    expect((await stat(destination)).size).toBe('anterior'.length);
    expect(
      (await readdir(fixture.rootDir)).filter((file) =>
        file.endsWith('.partial'),
      ),
    ).toEqual([]);
  });

  it('aborta si el hash del asset no coincide con la base', async () => {
    const file = join(
      fixture.assetsDir,
      'worlds',
      FIXTURE_WORLD_ID,
      `${FIXTURE_ASSET_GALLERY_ONE_ID}.webp`,
    );
    const original = await readFile(file);

    await writeFile(file, Buffer.concat([original, Buffer.from([1, 2, 3])]));

    await expect(exportWorld(exportOptions())).rejects.toMatchObject({
      code: 'TRANSFER_ASSET_INVALID',
    });
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rechaza un mundo en papelera', async () => {
    await expect(
      exportWorld({ ...exportOptions(), worldId: FIXTURE_TRASHED_WORLD_ID }),
    ).rejects.toMatchObject({ code: 'TRANSFER_SOURCE_NOT_FOUND' });
  });

  it('respeta una cancelación previa sin dejar archivos', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      exportWorld(exportOptions({ signal: controller.signal })),
    ).rejects.toMatchObject({ code: 'TRANSFER_CANCELLED' });
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(
      (await readdir(fixture.rootDir)).filter((file) =>
        file.endsWith('.partial'),
      ),
    ).toEqual([]);
  });

  it('normaliza el error de un destino inexistente', async () => {
    await expect(
      exportWorld(
        exportOptions({ file: join(fixture.rootDir, 'no-existe', 'x.zip') }),
      ),
    ).rejects.toBeInstanceOf(TransferError);
  });
});
