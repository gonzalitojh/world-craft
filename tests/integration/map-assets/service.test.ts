/**
 * Servicio de importación y deduplicación de assets del editor de mapas.
 *
 * Se usa una base temporal real con las migraciones del repositorio y la
 * carpeta de assets del mismo `userData`: la importación escribe archivos de
 * verdad y la tabla `map_assets` los referencia. Los PNG/SVG se generan con
 * sharp en el directorio temporal de cada prueba.
 */
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { ASSET_MAX_FILE_BYTES } from '@/main/assets/constants';
import { closeDatabase, type SqliteDatabase } from '@/main/db/connection';
import { isUuidV7 } from '@/main/db/ids';
import { initializeDatabase } from '@/main/db/startup';
import {
  MapAssetInputError,
  createMapAssetsService,
  type MapAssetsService,
} from '@/main/map-assets/service';

import { createTestDatabase, type TempDatabase } from '../helpers/temp-db';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const OTHER_WORLD_ID = '01900000-0000-7000-8000-000000000002';
const DELETED_WORLD_ID = '01900000-0000-7000-8000-000000000003';
const MISSING_WORLD_ID = '01900000-0000-7000-8000-000000000004';

const VALID_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24" viewBox="0 0 32 24">
  <defs>
    <linearGradient id="mar">
      <stop offset="0" stop-color="#204060" />
      <stop offset="1" stop-color="#80a0c0" />
    </linearGradient>
  </defs>
  <rect width="32" height="24" fill="url(#mar)" />
  <circle cx="8" cy="8" r="4" />
</svg>`;

const UNSAFE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16">
  <script>alert(1)</script>
</svg>`;

interface Fixture {
  readonly test: TempDatabase;
  readonly sqlite: SqliteDatabase;
  readonly service: MapAssetsService;
  close(): Promise<void>;
}

async function createFixture(): Promise<Fixture> {
  const test = await createTestDatabase();
  const startup = await initializeDatabase({
    userDataDir: test.userDataDir,
    migrationsDir: test.migrationsDir,
  });

  if (startup.status !== 'ready') {
    await test.cleanup();
    throw new Error(`La base de prueba no arrancó: ${startup.code}.`);
  }

  let clock = 1_760_000_000_000;
  const service = createMapAssetsService({
    database: startup.client.orm,
    sqlite: startup.client.sqlite,
    userDataDir: test.userDataDir,
    now: () => (clock += 1),
  });

  return {
    test,
    sqlite: startup.client.sqlite,
    service,
    async close() {
      closeDatabase(startup.client.sqlite);
      await test.cleanup();
    },
  };
}

function insertWorld(
  sqlite: SqliteDatabase,
  id: string,
  name: string,
  slug: string,
): void {
  sqlite
    .prepare(
      `INSERT INTO worlds (id, name, slug, genres, status, language, settings, created_at, updated_at)
       VALUES (?, ?, ?, '[]', 'active', 'es', '{}', 1760000000000, 1760000000000)`,
    )
    .run(id, name, slug);
}

async function writePng(
  directory: string,
  name: string,
  width = 64,
  height = 48,
): Promise<string> {
  const path = join(directory, name);

  await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: '#336699',
    },
  })
    .png()
    .toFile(path);

  return path;
}

async function writeText(
  directory: string,
  name: string,
  content: string,
): Promise<string> {
  const path = join(directory, name);

  await writeFile(path, content, 'utf8');

  return path;
}

/** Número de archivos publicados para un mundo en `assets/worlds/<id>`. */
async function countAssetFiles(
  userDataDir: string,
  worldId: string,
): Promise<number> {
  try {
    return (await readdir(join(userDataDir, 'assets', 'worlds', worldId)))
      .length;
  } catch {
    return 0;
  }
}

function countMapAssets(sqlite: SqliteDatabase, worldId: string): number {
  const row = sqlite
    .prepare('SELECT count(*) AS total FROM map_assets WHERE world_id = ?')
    .get(worldId) as { readonly total: number };

  return row.total;
}

/** Primera salida de una importación, con el estrechamiento ya hecho. */
function firstOutcome(
  outcomes: Awaited<ReturnType<MapAssetsService['importFiles']>>,
): (typeof outcomes)[number] {
  const [first] = outcomes;

  if (first === undefined) {
    throw new Error('La importación no devolvió resultados.');
  }

  return first;
}

describe('servicio de assets de mapas', () => {
  it('importa un PNG válido, lo publica en assets y guarda source y thumbnail', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, WORLD_ID, 'Las Mareas Grises', 'mareas');
      const png = await writePng(fixture.test.rootDir, 'faro.png');

      const outcome = firstOutcome(
        await fixture.service.importFiles({
          worldId: WORLD_ID,
          category: 'stamp',
          paths: [png],
        }),
      );

      expect(outcome.status).toBe('imported');

      if (outcome.status !== 'imported') {
        throw new Error(`Se esperaba imported y llegó ${outcome.status}.`);
      }

      expect(outcome.fileName).toBe('faro.png');
      expect(outcome.asset.worldId).toBe(WORLD_ID);
      expect(outcome.asset.name).toBe('faro');
      expect(outcome.asset.category).toBe('stamp');
      expect(outcome.asset.pivot).toEqual({ x: 0.5, y: 0.5 });
      expect(isUuidV7(outcome.asset.id)).toBe(true);
      expect(isUuidV7(outcome.asset.thumbnailAssetId)).toBe(true);
      expect(outcome.asset.image).toMatchObject({
        width: 64,
        height: 48,
        mimeType: 'image/webp',
      });
      expect(outcome.asset.image.byteSize).toBeGreaterThan(0);
      expect(outcome.asset.updatedAt).toBeGreaterThanOrEqual(
        outcome.asset.createdAt,
      );

      const row = fixture.sqlite
        .prepare(
          'SELECT source_asset_id, thumbnail_asset_id, content_hash FROM map_assets WHERE id = ?',
        )
        .get(outcome.asset.id) as {
        readonly source_asset_id: string | null;
        readonly thumbnail_asset_id: string | null;
        readonly content_hash: string;
      };

      expect(isUuidV7(row.source_asset_id)).toBe(true);
      expect(isUuidV7(row.thumbnail_asset_id)).toBe(true);
      expect(row.source_asset_id).not.toBe(row.thumbnail_asset_id);
      expect(row.content_hash).toMatch(/^[0-9a-f]{64}$/);
      // Cada importación publica el archivo principal y su miniatura.
      expect(await countAssetFiles(fixture.test.userDataDir, WORLD_ID)).toBe(4);
    } finally {
      await fixture.close();
    }
  });

  it('importa varios PNG y SVG en orden y lista el catálogo del mundo', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, WORLD_ID, 'Las Mareas Grises', 'mareas');
      const png = await writePng(fixture.test.rootDir, 'barca.png', 40, 30);
      const svg = await writeText(fixture.test.rootDir, 'ola.svg', VALID_SVG);

      const outcomes = await fixture.service.importFiles({
        worldId: WORLD_ID,
        category: 'texture',
        paths: [png, svg],
      });

      expect(outcomes.map((outcome) => outcome.status)).toEqual([
        'imported',
        'imported',
      ]);
      expect(outcomes.map((outcome) => outcome.fileName)).toEqual([
        'barca.png',
        'ola.svg',
      ]);

      const svgOutcome = outcomes[1];

      if (svgOutcome?.status !== 'imported') {
        throw new Error('El SVG no se importó.');
      }

      expect(svgOutcome.asset.image.mimeType).toBe('image/webp');
      expect(svgOutcome.asset.image.width).toBe(32);
      expect(svgOutcome.asset.image.height).toBe(24);

      const list = fixture.service.list(WORLD_ID);

      expect(list).toHaveLength(2);
      expect(list.map((asset) => asset.id).sort()).toEqual(
        outcomes
          .flatMap((outcome) =>
            outcome.status === 'imported' ? [outcome.asset.id] : [],
          )
          .sort(),
      );
      expect(countMapAssets(fixture.sqlite, WORLD_ID)).toBe(2);
    } finally {
      await fixture.close();
    }
  });

  it('un duplicado devuelve el asset existente sin crear fila ni archivo', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, WORLD_ID, 'Las Mareas Grises', 'mareas');
      insertWorld(fixture.sqlite, OTHER_WORLD_ID, 'El Faro Seco', 'faro');
      const png = await writePng(fixture.test.rootDir, 'faro.png');

      const first = firstOutcome(
        await fixture.service.importFiles({
          worldId: WORLD_ID,
          category: 'stamp',
          paths: [png],
        }),
      );

      if (first.status !== 'imported') {
        throw new Error('La primera importación falló.');
      }

      const filesAfterFirst = await countAssetFiles(
        fixture.test.userDataDir,
        WORLD_ID,
      );
      const second = firstOutcome(
        await fixture.service.importFiles({
          worldId: WORLD_ID,
          category: 'symbol',
          paths: [png],
        }),
      );

      expect(second.status).toBe('duplicate');

      if (second.status !== 'duplicate') {
        throw new Error('Se esperaba duplicate.');
      }

      expect(second.asset.id).toBe(first.asset.id);
      expect(second.asset.category).toBe('stamp');
      expect(countMapAssets(fixture.sqlite, WORLD_ID)).toBe(1);
      expect(await countAssetFiles(fixture.test.userDataDir, WORLD_ID)).toBe(
        filesAfterFirst,
      );

      // El mismo contenido en otro mundo sí es un asset nuevo.
      const otherWorld = firstOutcome(
        await fixture.service.importFiles({
          worldId: OTHER_WORLD_ID,
          category: 'stamp',
          paths: [png],
        }),
      );

      expect(otherWorld.status).toBe('imported');
    } finally {
      await fixture.close();
    }
  });

  it('deduplica dos archivos iguales dentro de la misma tanda', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, WORLD_ID, 'Las Mareas Grises', 'mareas');
      const png = await writePng(fixture.test.rootDir, 'sello.png');

      const outcomes = await fixture.service.importFiles({
        worldId: WORLD_ID,
        category: 'stamp',
        paths: [png, png],
      });

      expect(outcomes.map((outcome) => outcome.status)).toEqual([
        'imported',
        'duplicate',
      ]);

      const first = firstOutcome(outcomes);

      if (first.status !== 'imported') {
        throw new Error('La primera importación falló.');
      }

      expect(outcomes[1]).toMatchObject({
        status: 'duplicate',
        asset: { id: first.asset.id },
      });
      expect(countMapAssets(fixture.sqlite, WORLD_ID)).toBe(1);
      expect(await countAssetFiles(fixture.test.userDataDir, WORLD_ID)).toBe(4);
    } finally {
      await fixture.close();
    }
  });

  it('rechaza por tamaño y dimensiones sin escribir fila ni archivo', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, WORLD_ID, 'Las Mareas Grises', 'mareas');
      const huge = join(fixture.test.rootDir, 'enorme.png');

      await writeFile(huge, Buffer.alloc(ASSET_MAX_FILE_BYTES + 1));
      const wide = await writePng(fixture.test.rootDir, 'ancho.png', 8193, 1);

      const outcomes = await fixture.service.importFiles({
        worldId: WORLD_ID,
        category: 'stamp',
        paths: [huge, wide],
      });

      expect(outcomes.map((outcome) => outcome.status)).toEqual([
        'failed',
        'failed',
      ]);
      expect(outcomes[0]).toMatchObject({ code: 'too-large' });
      expect(outcomes[1]).toMatchObject({ code: 'dimensions-too-large' });
      expect(countMapAssets(fixture.sqlite, WORLD_ID)).toBe(0);
      expect(await countAssetFiles(fixture.test.userDataDir, WORLD_ID)).toBe(0);
    } finally {
      await fixture.close();
    }
  });

  it('un archivo inválido se informa y no cancela los demás', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, WORLD_ID, 'Las Mareas Grises', 'mareas');
      const corrupt = await writeText(
        fixture.test.rootDir,
        'roto.png',
        'no soy un png',
      );
      const valid = await writePng(fixture.test.rootDir, 'valido.png');
      const unsafe = await writeText(
        fixture.test.rootDir,
        'peligroso.svg',
        UNSAFE_SVG,
      );
      const wrongExtension = await writePng(fixture.test.rootDir, 'imagen.jpg');

      const outcomes = await fixture.service.importFiles({
        worldId: WORLD_ID,
        category: 'stamp',
        paths: [corrupt, valid, unsafe, wrongExtension],
      });

      expect(outcomes.map((outcome) => outcome.status)).toEqual([
        'failed',
        'imported',
        'failed',
        'failed',
      ]);
      expect(outcomes[0]).toMatchObject({ code: 'invalid-png' });
      expect(outcomes[2]).toMatchObject({ code: 'unsafe-svg' });
      expect(outcomes[3]).toMatchObject({ code: 'unsupported-extension' });
      expect(countMapAssets(fixture.sqlite, WORLD_ID)).toBe(1);
    } finally {
      await fixture.close();
    }
  });

  it('rechaza un SVG con recurso externo sin escribir fila ni archivo', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, WORLD_ID, 'Las Mareas Grises', 'mareas');
      const external = await writeText(
        fixture.test.rootDir,
        'externo.svg',
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="16" height="16">
           <use xlink:href="http://example.com/icon.svg#x" />
         </svg>`,
      );

      const outcome = firstOutcome(
        await fixture.service.importFiles({
          worldId: WORLD_ID,
          category: 'symbol',
          paths: [external],
        }),
      );

      expect(outcome).toMatchObject({ status: 'failed', code: 'unsafe-svg' });
      expect(countMapAssets(fixture.sqlite, WORLD_ID)).toBe(0);
      expect(await countAssetFiles(fixture.test.userDataDir, WORLD_ID)).toBe(0);
    } finally {
      await fixture.close();
    }
  });

  it('actualiza nombre, categoría y pivot y valida sus límites', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, WORLD_ID, 'Las Mareas Grises', 'mareas');
      const png = await writePng(fixture.test.rootDir, 'sello.png');
      const imported = firstOutcome(
        await fixture.service.importFiles({
          worldId: WORLD_ID,
          category: 'stamp',
          paths: [png],
        }),
      );

      if (imported.status !== 'imported') {
        throw new Error('La importación falló.');
      }

      const updated = fixture.service.update({
        worldId: WORLD_ID,
        id: imported.asset.id,
        name: '  Puerto Viejo  ',
        category: 'symbol',
        pivot: { x: 0, y: 1 },
      });

      expect(updated).toMatchObject({
        status: 'updated',
        asset: {
          id: imported.asset.id,
          name: 'Puerto Viejo',
          category: 'symbol',
          pivot: { x: 0, y: 1 },
        },
      });
      expect(
        fixture.service.update({
          worldId: WORLD_ID,
          id: '01900000-0000-7000-8000-0000000000ff',
          name: 'Otro',
        }),
      ).toEqual({ status: 'not-found' });

      for (const pivot of [
        { x: -0.1, y: 0.5 },
        { x: 0.5, y: 1.1 },
        { x: Number.NaN, y: 0.5 },
      ]) {
        expect(() =>
          fixture.service.update({
            worldId: WORLD_ID,
            id: imported.asset.id,
            pivot,
          }),
        ).toThrow(MapAssetInputError);
      }

      expect(() =>
        fixture.service.update({
          worldId: WORLD_ID,
          id: imported.asset.id,
          category: 'icon' as never,
        }),
      ).toThrow(MapAssetInputError);
      expect(() =>
        fixture.service.update({
          worldId: WORLD_ID,
          id: imported.asset.id,
          name: '   ',
        }),
      ).toThrow(MapAssetInputError);
    } finally {
      await fixture.close();
    }
  });

  it('elimina un asset del catálogo y responde not-found al repetir', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, WORLD_ID, 'Las Mareas Grises', 'mareas');
      const png = await writePng(fixture.test.rootDir, 'sello.png');
      const imported = firstOutcome(
        await fixture.service.importFiles({
          worldId: WORLD_ID,
          category: 'stamp',
          paths: [png],
        }),
      );

      if (imported.status !== 'imported') {
        throw new Error('La importación falló.');
      }

      expect(
        fixture.service.remove({ worldId: WORLD_ID, id: imported.asset.id }),
      ).toEqual({ status: 'deleted' });
      expect(fixture.service.list(WORLD_ID)).toEqual([]);
      expect(countMapAssets(fixture.sqlite, WORLD_ID)).toBe(0);
      expect(
        fixture.service.remove({ worldId: WORLD_ID, id: imported.asset.id }),
      ).toEqual({ status: 'not-found' });
    } finally {
      await fixture.close();
    }
  });

  it('un mundo inexistente o eliminado no importa ni actualiza y lista vacío', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, DELETED_WORLD_ID, 'Borrado', 'borrado');
      fixture.sqlite
        .prepare('UPDATE worlds SET deleted_at = ? WHERE id = ?')
        .run(1_760_000_000_000, DELETED_WORLD_ID);
      const png = await writePng(fixture.test.rootDir, 'sello.png');

      for (const worldId of [MISSING_WORLD_ID, DELETED_WORLD_ID]) {
        expect(fixture.service.list(worldId)).toEqual([]);
        await expect(
          fixture.service.importFiles({
            worldId,
            category: 'stamp',
            paths: [png],
          }),
        ).rejects.toBeInstanceOf(MapAssetInputError);
        expect(
          fixture.service.update({ worldId, id: 'x', name: 'Nombre' }),
        ).toEqual({ status: 'not-found' });
        expect(fixture.service.remove({ worldId, id: 'x' })).toEqual({
          status: 'not-found',
        });
      }

      expect(
        await countAssetFiles(fixture.test.userDataDir, DELETED_WORLD_ID),
      ).toBe(0);
    } finally {
      await fixture.close();
    }
  });

  it('rechaza una categoría desconocida antes de escribir nada', async () => {
    const fixture = await createFixture();

    try {
      insertWorld(fixture.sqlite, WORLD_ID, 'Las Mareas Grises', 'mareas');
      const png = await writePng(fixture.test.rootDir, 'sello.png');

      await expect(
        fixture.service.importFiles({
          worldId: WORLD_ID,
          category: 'icon' as never,
          paths: [png],
        }),
      ).rejects.toMatchObject({ code: 'MAP_ASSET_CATEGORY_INVALID' });
      expect(countMapAssets(fixture.sqlite, WORLD_ID)).toBe(0);
    } finally {
      await fixture.close();
    }
  });
});
