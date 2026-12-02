import { describe, expect, it } from 'vitest';

import {
  countWorldTransfer,
  parseWorldTransfer,
  parseWorldTransferJson,
  verifyWorldAgainstManifest,
} from '@/main/transfer/format/world';
import { createManifest } from '@/main/transfer/format/manifest';
import { TransferError } from '@/main/transfer/errors';
import { createEmptyMapDocument } from '@/shared/maps/document';
import {
  MAP_DOCUMENT_V4_LIMITS,
  createEmptyMapDocumentV4,
  type MapV4Operation,
} from '@/shared/maps/document-v4';
import { createDefaultMapStyle } from '@/shared/maps/style';

const ENTITY_ID = '018f1000-0000-7000-8000-000000000401';
const OTHER_ID = '018f1000-0000-7000-8000-000000000402';
const MAP_ID = '018f1000-0000-7000-8000-000000000501';
const OTHER_MAP_ID = '018f1000-0000-7000-8000-000000000502';

function errorCode(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return (error as { readonly code?: unknown }).code;
  }

  return undefined;
}

interface TestWorld {
  format: string;
  formatVersion: number;
  world: Record<string, unknown>;
  entityTypes: { version: number; types: unknown[] };
  relationTypes: { version: number; types: unknown[] };
  tags: unknown[];
  assets: unknown[];
  entities: Array<Record<string, unknown>>;
  relations: unknown[];
  coverAssetId: string | null;
}

function world(overrides: Partial<TestWorld> = {}): TestWorld {
  return {
    format: 'world-craft-world',
    formatVersion: 2,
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
    assets: [],
    entities: [
      {
        id: ENTITY_ID,
        typeKey: 'character',
        name: 'Aria',
        slug: 'aria',
        aliases: [],
        summary: null,
        description: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Hola.' }],
            },
          ],
        },
        attributes: { age: 34 },
        status: 'active',
        isFavorite: false,
        imageAssetId: null,
        gallery: [],
        tagNames: [],
        createdAt: 1,
        updatedAt: 2,
        versions: [],
      },
    ],
    relations: [],
    coverAssetId: null,
    ...overrides,
  };
}

function mapEntry(
  overrides: {
    readonly id?: string;
    readonly name?: string;
    readonly document?: unknown;
    readonly featureCount?: number;
    readonly bounds?: unknown;
  } = {},
) {
  return {
    id: overrides.id ?? MAP_ID,
    name: overrides.name ?? 'Costa',
    description: null,
    document: overrides.document ?? createEmptyMapDocument(),
    style: createDefaultMapStyle(),
    bounds: overrides.bounds ?? null,
    revision: 1,
    featureCount: overrides.featureCount ?? 0,
    thumbnailAssetId: null,
    createdAt: 1,
    updatedAt: 2,
  };
}

/** Documento v3 válido cuyo JSON legible supera 8 MiB. */
function oversizedV3Document() {
  const value = 'x'.repeat(2_000);

  return {
    format: 'world-craft-map',
    version: 3,
    layers: [
      {
        id: 'places',
        name: 'Lugares',
        kind: 'point',
        visible: true,
        locked: false,
        style: { fill: null, stroke: null, width: null, opacity: null },
      },
    ],
    features: Array.from({ length: 65 }, (_, index) => ({
      id: `place-${index}`,
      layerId: 'places',
      geometry: { type: 'Point', coordinates: [0, 0] },
      properties: Object.fromEntries(
        Array.from({ length: 64 }, (_, property) => [`p${property}`, value]),
      ),
    })),
  };
}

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

describe('world.json', () => {
  it('acepta un mundo mínimo y calcula sus recuentos', () => {
    const parsed = parseWorldTransfer(world());

    expect(parsed.entities).toHaveLength(1);
    expect(countWorldTransfer(parsed)).toEqual({
      entities: 1,
      entityTypes: 0,
      relationTypes: 0,
      tags: 0,
      relations: 0,
      versions: 0,
      assets: 0,
      maps: 0,
    });
  });

  it('normaliza la versión 2 sin mapas ni tipo de asset a la versión 3', () => {
    const parsed = parseWorldTransfer(
      world({
        assets: [
          {
            id: '018f1000-0000-7000-8000-000000000301',
            alt: null,
            width: 10,
            height: 10,
            createdAt: 1,
          },
        ],
      }),
    );

    expect(parsed.formatVersion).toBe(3);
    expect(parsed.maps).toEqual([]);
    expect(parsed.assets[0]).toMatchObject({ kind: 'image' });
  });

  it('lee la versión 1 y normaliza la descripción del mundo a documento', () => {
    const payload = {
      ...world(),
      formatVersion: 1,
      world: {
        ...world().world,
        description: 'Línea uno\nLínea dos',
      },
    };
    const parsed = parseWorldTransfer(payload);

    expect(parsed.formatVersion).toBe(3);
    expect(parsed.world.description).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Línea uno' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Línea dos' }],
        },
      ],
    });
  });

  it('rechaza campos desconocidos y estados no admitidos', () => {
    expect(() => parseWorldTransfer({ ...world(), extra: 1 })).toThrow(
      TransferError,
    );
    const payload = world();
    payload.entities[0] = { ...payload.entities[0], status: 'published' };
    expect(() => parseWorldTransfer(payload)).toThrow(TransferError);
  });

  it('rechaza IDs y slugs repetidos', () => {
    const payload = world();
    const duplicated = {
      ...payload.entities[0],
      name: 'Otra',
      slug: 'otra',
    };

    expect(() =>
      parseWorldTransfer({
        ...payload,
        entities: [payload.entities[0], duplicated],
      }),
    ).toThrow(TransferError);

    expect(() =>
      parseWorldTransfer({
        ...payload,
        entities: [
          payload.entities[0],
          { ...duplicated, id: OTHER_ID, slug: 'aria' },
        ],
      }),
    ).toThrow(TransferError);
  });

  it('valida la descripción enriquecida', () => {
    const payload = world();
    payload.entities[0] = {
      ...payload.entities[0],
      description: {
        type: 'doc',
        content: [
          {
            type: 'script',
            content: [{ type: 'text', text: 'alert(1)' }],
          },
        ],
      },
    };

    expect(() => parseWorldTransfer(payload)).toThrow(TransferError);
  });

  it('valida atributos, galería y etiquetas', () => {
    const payload = world();
    payload.entities[0] = {
      ...payload.entities[0],
      attributes: { 'clave con espacios': 'x' },
    };
    expect(() => parseWorldTransfer(payload)).toThrow(TransferError);

    const gallery = world();
    gallery.entities[0] = {
      ...gallery.entities[0],
      gallery: [{ assetId: ENTITY_ID }, { assetId: ENTITY_ID }],
    };
    expect(() => parseWorldTransfer(gallery)).toThrow(TransferError);

    const tags = world();
    tags.entities[0] = {
      ...tags.entities[0],
      tagNames: ['Mar', 'mar'],
    };
    expect(() => parseWorldTransfer(tags)).not.toThrow();

    const duplicates = world();
    duplicates.entities[0] = {
      ...duplicates.entities[0],
      tagNames: ['Mar', 'Mar'],
    };
    expect(() => parseWorldTransfer(duplicates)).toThrow(TransferError);
  });

  it('distingue una versión futura del formato', () => {
    const payload = world();

    expect(
      errorCode(() => parseWorldTransfer({ ...payload, formatVersion: 5 })),
    ).toBe('TRANSFER_FORMAT_UNSUPPORTED');
    expect(
      errorCode(() =>
        parseWorldTransferJson(
          JSON.stringify({ ...payload, formatVersion: 5 }),
        ),
      ),
    ).toBe('TRANSFER_FORMAT_UNSUPPORTED');
    expect(
      errorCode(() => parseWorldTransfer({ ...payload, format: 'otro' })),
    ).toBe('TRANSFER_WORLD_INVALID');
  });

  it('acepta un mundo v3 con documentos v3', () => {
    const parsed = parseWorldTransfer({
      ...world({ formatVersion: 3 }),
      maps: [mapEntry()],
    });

    expect(parsed.formatVersion).toBe(3);

    if (parsed.formatVersion !== 3) {
      throw new Error('La prueba esperaba un mundo v3.');
    }

    expect(parsed.maps[0]?.document.version).toBe(3);
  });

  it('acepta un mundo v4 con documentos v3 y v4 y conserva el v4', () => {
    const document = createEmptyMapDocumentV4();
    const parsed = parseWorldTransfer({
      ...world({ formatVersion: 4 }),
      maps: [
        mapEntry(),
        mapEntry({
          id: OTHER_MAP_ID,
          name: 'Bosque',
          document,
          featureCount: 3,
        }),
      ],
    });

    expect(parsed.formatVersion).toBe(4);

    if (parsed.formatVersion !== 4) {
      throw new Error('La prueba esperaba un mundo v4.');
    }

    expect(parsed.maps.map((map) => map.document.version)).toEqual([3, 4]);

    const v4Document = parsed.maps[1]?.document;

    expect(v4Document).toEqual(document);
    expect(v4Document?.version).toBe(4);

    if (v4Document?.version !== 4) {
      throw new Error('La prueba esperaba un documento v4.');
    }

    expect(v4Document.canvas).toEqual({
      width: 2_048,
      height: 1_152,
      background: '#fbfaf7',
      metersPerPixel: 1,
    });
    expect(countWorldTransfer(parsed).maps).toBe(2);
  });

  it('rechaza un documento v4 dentro de un mundo v3', () => {
    expect(
      errorCode(() =>
        parseWorldTransfer({
          ...world({ formatVersion: 3 }),
          maps: [mapEntry({ document: createEmptyMapDocumentV4() })],
        }),
      ),
    ).toBe('TRANSFER_WORLD_INVALID');
  });

  it('exige bounds nulos en documentos v4 y los conserva en v3', () => {
    const bounds = { west: -1, south: -1, east: 1, north: 1 };

    expect(
      errorCode(() =>
        parseWorldTransfer({
          ...world({ formatVersion: 4 }),
          maps: [mapEntry({ document: createEmptyMapDocumentV4(), bounds })],
        }),
      ),
    ).toBe('TRANSFER_WORLD_INVALID');

    // Un documento v3 dentro de un paquete v4 conserva sus bounds.
    expect(() =>
      parseWorldTransfer({
        ...world({ formatVersion: 4 }),
        maps: [mapEntry({ bounds })],
      }),
    ).not.toThrow();
  });

  it('mapea los límites de tamaño de v3 y v4 a TRANSFER_LIMIT_EXCEEDED', () => {
    expect(
      errorCode(() =>
        parseWorldTransfer({
          ...world({ formatVersion: 3 }),
          maps: [mapEntry({ document: oversizedV3Document() })],
        }),
      ),
    ).toBe('TRANSFER_LIMIT_EXCEEDED');

    expect(
      errorCode(() =>
        parseWorldTransfer({
          ...world({ formatVersion: 4 }),
          maps: [mapEntry({ document: oversizedV4Document() })],
        }),
      ),
    ).toBe('TRANSFER_LIMIT_EXCEEDED');
  });

  it('acepta un origen de versión futuro para sanearlo en el plan', () => {
    const payload = world();
    payload.entities[0] = {
      ...payload.entities[0],
      versions: [
        {
          description: null,
          label: null,
          origin: 'future-origin',
          createdAt: 1,
        },
      ],
    };

    expect(() => parseWorldTransfer(payload)).not.toThrow();
  });

  it('cruza el mundo con el manifiesto', () => {
    const parsed = parseWorldTransfer(world());
    const manifest = createManifest({
      schemaVersion: 8,
      formatVersion: parsed.formatVersion,
      appVersion: '0.1.0',
      exportedAt: '2026-11-25T10:00:00.000Z',
      world: {
        sourceId: '018f1000-0000-7000-8000-000000000001',
        name: 'Mundo',
        slug: 'mundo',
      },
      counts: countWorldTransfer(parsed),
      files: [
        {
          path: 'world.json',
          size: 10,
          sha256: 'a'.repeat(64),
        },
      ],
      warnings: [],
    });

    expect(() => verifyWorldAgainstManifest(parsed, manifest)).not.toThrow();
    expect(() =>
      verifyWorldAgainstManifest(parsed, {
        ...manifest,
        world: { ...manifest.world, name: 'Otro' },
      }),
    ).toThrow(TransferError);
  });

  it('exige que el manifiesto y el mundo declaren la misma versión', () => {
    const v3 = parseWorldTransfer(world());
    const v4 = parseWorldTransfer({
      ...world({ formatVersion: 4 }),
      maps: [],
    });
    const files = [{ path: 'world.json', size: 10, sha256: 'a'.repeat(64) }];
    const manifestV3 = createManifest({
      schemaVersion: 8,
      formatVersion: 3,
      appVersion: '0.1.0',
      exportedAt: '2026-11-25T10:00:00.000Z',
      world: { sourceId: ENTITY_ID, name: 'Mundo', slug: 'mundo' },
      counts: countWorldTransfer(v3),
      files,
      warnings: [],
    });
    const manifestV4 = createManifest({
      ...manifestV3,
      formatVersion: 4,
      counts: countWorldTransfer(v4),
    });

    expect(() => verifyWorldAgainstManifest(v3, manifestV3)).not.toThrow();
    expect(() => verifyWorldAgainstManifest(v4, manifestV4)).not.toThrow();
    // Un manifiesto antiguo (1 o 2) se normaliza al mundo v3.
    expect(() =>
      verifyWorldAgainstManifest(v3, { ...manifestV3, formatVersion: 2 }),
    ).not.toThrow();
    expect(() => verifyWorldAgainstManifest(v3, manifestV4)).toThrow(
      TransferError,
    );
    expect(() => verifyWorldAgainstManifest(v4, manifestV3)).toThrow(
      TransferError,
    );
  });

  it('normaliza el estilo v2 de un mapa de un paquete v3 a v3 sin fondo', () => {
    const parsed = parseWorldTransfer({
      ...world({ formatVersion: 3 }),
      maps: [
        {
          id: '018f1000-0000-7000-8000-000000000501',
          name: 'Costa',
          description: null,
          document: {
            format: 'world-craft-map',
            version: 3,
            layers: [],
            features: [],
          },
          style: {
            format: 'world-craft-map-style',
            version: 2,
            background: null,
            region: { fill: null, stroke: null, width: 1.5, opacity: 1 },
            path: { fill: null, stroke: null, width: 2, opacity: 1 },
            point: { fill: null, stroke: null, width: 2, opacity: 1 },
          },
          bounds: null,
          revision: 1,
          featureCount: 0,
          thumbnailAssetId: null,
          createdAt: 1,
          updatedAt: 2,
        },
      ],
    });

    expect(parsed.maps).toHaveLength(1);
    expect(parsed.maps[0]?.style).toMatchObject({
      format: 'world-craft-map-style',
      version: 3,
      background: null,
    });
  });
});
