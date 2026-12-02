import { describe, expect, it, vi } from 'vitest';

import type { WorldSnapshot } from '@/main/transfer/export/snapshot';
import { createDefaultMapStyle, serializeMapStyle } from '@/shared/maps/style';

/**
 * El parser real solo devuelve `MAP_DOCUMENT_TOO_LARGE` con una entrada de más
 * de 64 MiB. Se mockea el módulo de despacho para cubrir el mapeo del error sin
 * reservar ese volumen en la prueba.
 */
const dispatch = vi.hoisted(() => ({
  parseAnyMapDocumentJson: vi.fn(),
}));

vi.mock('@/shared/maps/document-dispatch', () => ({
  parseAnyMapDocumentJson: dispatch.parseAnyMapDocumentJson,
  countMapDocumentElements: () => 0,
}));

import { buildWorldDataset } from '@/main/transfer/export/dataset';

function snapshot(): WorldSnapshot {
  return {
    world: {
      id: '018f1000-0000-7000-8000-000000000001',
      name: 'Mundo',
      slug: 'mundo',
      summary: null,
      description: null,
      descriptionText: null,
      genres: [],
      language: 'es',
      status: 'active',
      coverAssetId: null,
      createdAt: 1,
      updatedAt: 2,
    },
    entityTypes: [],
    relationTypes: [],
    tags: [],
    entities: [],
    gallery: [],
    entityTagNames: new Map<string, readonly string[]>(),
    versions: [],
    relations: [],
    assets: [],
    maps: [
      {
        id: '018f1000-0000-7000-8000-000000000501',
        name: 'Mapa',
        description: null,
        document: '{}',
        style: serializeMapStyle(createDefaultMapStyle()),
        bounds: null,
        thumbnailAssetId: null,
        revision: 1,
        featureCount: 0,
        createdAt: 1,
        updatedAt: 2,
      },
    ],
  };
}

function errorCode(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return (error as { readonly code?: unknown }).code;
  }

  return undefined;
}

describe('dataset de exportación', () => {
  it('mapea el texto crudo desmedido a TRANSFER_LIMIT_EXCEEDED', () => {
    dispatch.parseAnyMapDocumentJson.mockReturnValue({
      ok: false,
      error: { code: 'MAP_DOCUMENT_TOO_LARGE' },
    });

    expect(errorCode(() => buildWorldDataset(snapshot()))).toBe(
      'TRANSFER_LIMIT_EXCEEDED',
    );
  });
});
