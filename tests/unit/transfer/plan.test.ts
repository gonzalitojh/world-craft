import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  createManifest,
  EMPTY_TRANSFER_COUNTS,
} from '@/main/transfer/format/manifest';
import { parseWorldTransfer } from '@/main/transfer/format/world';
import {
  createImportPlan,
  importPlanSchema,
  readImportPlan,
  writeImportPlan,
  type ImportPlan,
} from '@/main/transfer/import/plan';
import type { StagedImport } from '@/main/transfer/import/staging';
import {
  MAP_DOCUMENT_V4_LAYER_IDS,
  createEmptyMapDocumentV4,
  type MapDocumentV4,
  type MapV4Operation,
} from '@/shared/maps/document-v4';

const WORLD_ID = '018f1000-0000-7000-8000-000000000001';
const MISSING_TYPE_ENTITY_ID = '018f1000-0000-7000-8000-000000000401';
const VALID_ENTITY_ID = '018f1000-0000-7000-8000-000000000402';
const MAP_ID = '018f1000-0000-7000-8000-000000000501';
const MAP_THUMB_ASSET_ID = '018f1000-0000-7000-8000-000000000307';

const MAP_STYLE = {
  format: 'world-craft-map-style',
  version: 3,
  background: {
    assetId: MAP_THUMB_ASSET_ID,
    bounds: { west: -10, south: 0, east: -5, north: 5 },
    opacity: 0.5,
  },
  region: { fill: 'moss', stroke: 'moss', width: 1.5, opacity: 0.35 },
  path: { fill: null, stroke: null, width: 2, opacity: 0.9 },
  point: { fill: 'ochre', stroke: null, width: 2, opacity: 1 },
} as const;

const V4_OPERATIONS: readonly MapV4Operation[] = [
  {
    kind: 'brush',
    id: 'brush-original',
    layerId: 'terrain',
    seed: 111_111,
    points: [
      { x: 10, y: 20 },
      { x: 30.5, y: 40.25 },
    ],
    size: 12.5,
    opacity: 0.6,
    roughness: 0.4,
    density: 0.8,
    color: '#aabbcc',
    variant: 3,
  },
  {
    kind: 'stamp',
    id: 'stamp-original',
    layerId: 'vegetation',
    seed: 222_222,
    stamp: 'forest',
    x: 100,
    y: 200,
    size: 32,
    rotation: 1.234567,
    variant: 5,
  },
  {
    kind: 'path',
    id: 'path-original',
    layerId: 'routes',
    seed: 333_333,
    points: [
      { x: 1, y: 2 },
      { x: 3, y: 4 },
    ],
    width: 4.5,
    color: '#123456',
    rank: 'primary',
  },
  {
    kind: 'label',
    id: 'label-original',
    layerId: 'annotations',
    seed: 444_444,
    text: 'Faro norte',
    x: 500,
    y: 500,
    size: 24,
    color: '#654321',
    role: 'label',
    halo: '#ffffff',
  },
];

const V4_LAYERS = MAP_DOCUMENT_V4_LAYER_IDS.map((id, index) => ({
  id,
  visible: index !== 2,
  locked: index === 4,
  opacity: Number((1 - index * 0.1).toFixed(1)),
}));

function buildV4Document(): MapDocumentV4 {
  return createEmptyMapDocumentV4({
    canvas: { background: '#102030', metersPerPixel: 12.5 },
    layers: V4_LAYERS,
    operations: V4_OPERATIONS,
  });
}

const LEGACY_LAYER = {
  id: 'places',
  name: 'Lugares',
  kind: 'point',
  visible: true,
  locked: false,
  style: { fill: null, stroke: null, width: null, opacity: null },
};

const LEGACY_FEATURE = {
  id: 'place-1',
  layerId: 'places',
  geometry: { type: 'Point', coordinates: [1, 2] },
  properties: { nombre: 'Faro' },
};

const V1_DOCUMENT = {
  format: 'world-craft-map',
  version: 1,
  layers: [{ id: 'places', name: 'Lugares', kind: 'place', visible: true }],
  features: [LEGACY_FEATURE],
};

const V2_DOCUMENT = {
  format: 'world-craft-map',
  version: 2,
  layers: [LEGACY_LAYER],
  features: [LEGACY_FEATURE],
};

const V3_DOCUMENT = {
  format: 'world-craft-map',
  version: 3,
  layers: [LEGACY_LAYER],
  features: [
    {
      ...LEGACY_FEATURE,
      label: { text: 'Faro', size: 12, color: 'moss', halo: false },
    },
  ],
};

function staged(overrides: {
  readonly entities: readonly Record<string, unknown>[];
  readonly relations?: readonly Record<string, unknown>[];
  readonly slug?: string;
}): StagedImport {
  const world = parseWorldTransfer({
    format: 'world-craft-world',
    formatVersion: 1,
    world: {
      name: 'Mundo',
      slug: overrides.slug ?? 'mundo',
      summary: null,
      description: null,
      genres: [],
      language: 'es',
      createdAt: 1,
      updatedAt: 2,
    },
    entityTypes: { version: 1, types: [] },
    relationTypes: { version: 1, types: [] },
    tags: [],
    assets: [],
    entities: overrides.entities,
    relations: overrides.relations ?? [],
    coverAssetId: null,
  });
  if (world.formatVersion !== 3) {
    throw new Error('La prueba esperaba un mundo v3 normalizado.');
  }

  const manifest = createManifest({
    schemaVersion: 8,
    formatVersion: world.formatVersion,
    appVersion: '0.1.0',
    exportedAt: '2026-11-25T10:00:00.000Z',
    world: { sourceId: WORLD_ID, name: 'Mundo', slug: world.world.slug },
    counts: EMPTY_TRANSFER_COUNTS,
    files: [{ path: 'world.json', size: 1, sha256: 'a'.repeat(64) }],
    warnings: [],
  });

  return {
    operationId: '018f1000-0000-7000-8000-000000000900',
    stagingDir: 'C:\\tmp\\import',
    assetsDir: 'C:\\tmp\\import\\assets',
    manifest,
    world,
    assets: [],
    totalAssetBytes: 0,
  };
}

function stagedWithMap(options: {
  readonly document: unknown;
  readonly worldFormatVersion?: 3 | 4;
  readonly featureCount?: number;
  readonly bounds?: Record<string, unknown> | null;
  readonly thumbnailAssetId?: string | null;
}): StagedImport {
  const world = parseWorldTransfer({
    format: 'world-craft-world',
    formatVersion: options.worldFormatVersion ?? 4,
    world: {
      name: 'Mundo',
      slug: 'mundo',
      summary: null,
      description: null,
      genres: [],
      language: 'es',
      createdAt: 1,
      updatedAt: 2,
    },
    entityTypes: { version: 1, types: [] },
    relationTypes: { version: 1, types: [] },
    tags: [],
    assets:
      options.thumbnailAssetId === undefined ||
      options.thumbnailAssetId === null
        ? []
        : [
            {
              id: options.thumbnailAssetId,
              kind: 'map',
              alt: null,
              width: 960,
              height: 540,
              createdAt: 3,
            },
          ],
    entities: [],
    relations: [],
    maps: [
      {
        id: MAP_ID,
        name: 'Mapa',
        description: null,
        document: options.document,
        style: MAP_STYLE,
        bounds: options.bounds ?? null,
        revision: 1,
        featureCount: options.featureCount ?? 0,
        thumbnailAssetId: options.thumbnailAssetId ?? null,
        createdAt: 10,
        updatedAt: 11,
      },
    ],
    coverAssetId: null,
  });
  const manifest = createManifest({
    schemaVersion: 8,
    formatVersion: world.formatVersion,
    appVersion: '0.1.0',
    exportedAt: '2026-11-25T10:00:00.000Z',
    world: { sourceId: WORLD_ID, name: 'Mundo', slug: world.world.slug },
    counts: EMPTY_TRANSFER_COUNTS,
    files: [{ path: 'world.json', size: 1, sha256: 'a'.repeat(64) }],
    warnings: [],
  });
  const thumbnailAssetId = options.thumbnailAssetId ?? null;

  return {
    operationId: '018f1000-0000-7000-8000-000000000900',
    stagingDir: 'C:\\tmp\\import',
    assetsDir: 'C:\\tmp\\import\\assets',
    manifest,
    world,
    assets:
      thumbnailAssetId === null
        ? []
        : [
            {
              sourceId: thumbnailAssetId,
              assetFile: 'C:\\tmp\\import\\assets\\mapa.webp',
              thumbnailFile: 'C:\\tmp\\import\\assets\\mapa.thumb.webp',
              width: 960,
              height: 540,
              size: 120,
              hash: 'b'.repeat(64),
              thumbnailSize: 12,
              alt: null,
              kind: 'map',
              createdAt: 3,
            },
          ],
    totalAssetBytes: thumbnailAssetId === null ? 0 : 132,
  };
}

function entity(id: string, typeKey: string, name: string, slug: string) {
  return {
    id,
    typeKey,
    name,
    slug,
    aliases: [],
    summary: null,
    description: null,
    attributes: {},
    status: 'active',
    isFavorite: false,
    imageAssetId: null,
    gallery: [],
    tagNames: [],
    createdAt: 1,
    updatedAt: 2,
    versions: [],
  };
}

describe('plan de importación', () => {
  it('rechaza un plan sobredimensionado antes de leerlo o escribirlo', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'world-craft-plan-'));
    const file = join(directory, 'plan.json');

    try {
      await writeFile(file, JSON.stringify({ contenido: 'x'.repeat(100) }));

      await expect(readImportPlan(file, 10)).rejects.toMatchObject({
        code: 'TRANSFER_LIMIT_EXCEEDED',
      });
      await expect(
        writeImportPlan(directory, {} as ImportPlan, 2),
      ).rejects.toMatchObject({ code: 'TRANSFER_LIMIT_EXCEEDED' });

      expect((await stat(file)).size).toBeGreaterThan(10);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('descarta fichas con tipo ausente y sus relaciones con aviso', () => {
    const plan = createImportPlan({
      staged: staged({
        entities: [
          entity(MISSING_TYPE_ENTITY_ID, 'missing-type', 'Rota', 'rota'),
          entity(VALID_ENTITY_ID, 'character', 'Aria', 'aria'),
        ],
        relations: [
          {
            sourceId: VALID_ENTITY_ID,
            targetId: MISSING_TYPE_ENTITY_ID,
            typeKey: 'related-to',
            label: null,
            inverseLabel: null,
            notes: null,
            strength: 1,
            metadata: {},
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      }),
      existingSlugs: new Set(['mundo']),
    });

    expect(plan.entities).toHaveLength(1);
    expect(plan.entities[0]?.name).toBe('Aria');
    expect(plan.entities[0]?.id).not.toBe(VALID_ENTITY_ID);
    expect(plan.relations).toHaveLength(0);
    expect(plan.world.slug).toBe('mundo-2');
    expect(plan.slugAdjusted).toBe(true);
    expect(plan.warnings).toEqual([
      { code: 'missing-entity-type', count: 1 },
      { code: 'broken-relation-endpoint', count: 1 },
    ]);
  });

  it('sanea un origen de versión desconocido a auto', () => {
    const plan = createImportPlan({
      staged: staged({
        entities: [
          {
            ...entity(VALID_ENTITY_ID, 'character', 'Aria', 'aria'),
            versions: [
              {
                description: null,
                label: null,
                origin: 'future',
                createdAt: 1,
              },
            ],
          },
        ],
      }),
      existingSlugs: new Set(),
    });

    expect(plan.versions).toHaveLength(1);
    expect(plan.slugAdjusted).toBe(false);
    expect(plan.versions[0]?.origin).toBe('auto');
    expect(plan.warnings).toEqual([
      { code: 'unknown-version-origin', count: 1 },
    ]);
    expect(plan.counts.versions).toBe(1);
  });

  it('remapea las operaciones de un mapa v4 sin mutar el original', () => {
    const document = buildV4Document();
    const snapshot = JSON.stringify(document);
    const plan = createImportPlan({
      staged: stagedWithMap({
        document,
        featureCount: 999,
        thumbnailAssetId: MAP_THUMB_ASSET_ID,
      }),
      existingSlugs: new Set(),
    });

    const map = plan.maps[0];

    if (map === undefined) {
      throw new Error('La prueba esperaba un mapa importado.');
    }

    expect(plan.assets).toHaveLength(1);
    expect(plan.assets[0]?.kind).toBe('map');
    expect(map.bounds).toBeNull();
    expect(map.revision).toBe(1);
    expect(map.featureCount).toBe(V4_OPERATIONS.length);
    expect(map.thumbnailAssetId).toBe(plan.assets[0]?.id);
    expect(map.thumbnailAssetId).not.toBe(MAP_THUMB_ASSET_ID);
    expect(map.style.background?.assetId).toBe(plan.assets[0]?.id);

    const remapped = map.document;

    expect(remapped.version).toBe(4);

    if (remapped.version !== 4) {
      throw new Error('La prueba esperaba un documento v4.');
    }

    expect(remapped.canvas).toEqual(document.canvas);
    expect(remapped.layers).toEqual(document.layers);
    expect(remapped.operations.map((operation) => operation.kind)).toEqual([
      'brush',
      'stamp',
      'path',
      'label',
    ]);
    expect(remapped.operations).toEqual(
      document.operations.map((operation) => ({
        ...operation,
        id: expect.any(String),
      })),
    );

    for (const [index, operation] of remapped.operations.entries()) {
      expect(operation.id).not.toBe(document.operations[index]?.id);
    }

    expect(JSON.stringify(document)).toBe(snapshot);
  });

  it('rechaza un plan v4 con bounds no nulo o featureCount incoherente', () => {
    const plan = createImportPlan({
      staged: stagedWithMap({
        document: buildV4Document(),
        thumbnailAssetId: MAP_THUMB_ASSET_ID,
      }),
      existingSlugs: new Set(),
    });
    const map = plan.maps[0];

    if (map === undefined) {
      throw new Error('La prueba esperaba un mapa importado.');
    }

    const withBounds = importPlanSchema.safeParse({
      ...plan,
      maps: [
        {
          ...map,
          bounds: { west: -10, south: 0, east: -5, north: 5, zoom: 4 },
        },
      ],
    });
    const withWrongCount = importPlanSchema.safeParse({
      ...plan,
      maps: [{ ...map, featureCount: map.featureCount + 1 }],
    });

    expect(withBounds.success).toBe(false);
    expect(withWrongCount.success).toBe(false);
  });

  it('acepta documentos v1, v2 y v3 en plan.json y los normaliza a v3', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'world-craft-plan-v3-'));

    try {
      const plan = createImportPlan({
        staged: stagedWithMap({
          document: V3_DOCUMENT,
          worldFormatVersion: 3,
          featureCount: 1,
          thumbnailAssetId: MAP_THUMB_ASSET_ID,
        }),
        existingSlugs: new Set(),
      });

      for (const [version, document] of [
        [1, V1_DOCUMENT],
        [2, V2_DOCUMENT],
        [3, V3_DOCUMENT],
      ] as const) {
        const raw = JSON.parse(JSON.stringify(plan)) as Record<string, unknown>;
        const maps = raw['maps'] as Record<string, unknown>[];

        maps[0]!['document'] = document;
        maps[0]!['featureCount'] = 1;

        const file = join(directory, `plan-v${version}.json`);

        await writeFile(file, JSON.stringify(raw), 'utf8');

        const parsed = await readImportPlan(file);

        expect(parsed.maps[0]?.document.version).toBe(3);
        expect(parsed.maps[0]?.featureCount).toBe(1);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('escribe compacto si hay un documento v4 y legible si no', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'world-craft-plan-write-'));

    try {
      const v4Plan = createImportPlan({
        staged: stagedWithMap({
          document: buildV4Document(),
          thumbnailAssetId: MAP_THUMB_ASSET_ID,
        }),
        existingSlugs: new Set(),
      });
      const v4File = await writeImportPlan(directory, v4Plan);
      const v4Text = await readFile(v4File, 'utf8');

      expect(v4Text).toBe(JSON.stringify(v4Plan));
      expect(v4Text.includes('\n')).toBe(false);
      await expect(readImportPlan(v4File)).resolves.toEqual(v4Plan);

      const v3Plan = createImportPlan({
        staged: stagedWithMap({
          document: V3_DOCUMENT,
          worldFormatVersion: 3,
          featureCount: 1,
          thumbnailAssetId: MAP_THUMB_ASSET_ID,
        }),
        existingSlugs: new Set(),
      });
      const v3File = await writeImportPlan(directory, v3Plan);
      const v3Text = await readFile(v3File, 'utf8');

      expect(v3Text).toBe(`${JSON.stringify(v3Plan, null, 2)}\n`);
      expect(v3Text).toContain('\n  "formatVersion"');
      await expect(readImportPlan(v3File)).resolves.toEqual(v3Plan);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
