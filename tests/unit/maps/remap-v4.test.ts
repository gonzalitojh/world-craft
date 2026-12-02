import { describe, expect, it } from 'vitest';

import {
  MAP_DOCUMENT_V4_LAYER_IDS,
  createEmptyMapDocumentV4,
  mapDocumentV4Schema,
  type MapDocumentV4,
  type MapV4Layer,
  type MapV4Operation,
} from '@/shared/maps/document-v4';
import { remapMapDocumentV4 } from '@/shared/maps/remap-v4';

function createIdGenerator(): () => string {
  let counter = 0;

  return () => `new-${(counter += 1)}`;
}

const LAYERS: readonly MapV4Layer[] = MAP_DOCUMENT_V4_LAYER_IDS.map(
  (id, index) => ({
    id,
    visible: index !== 2,
    locked: index === 5,
    opacity: index === 1 ? 0.5 : 1,
  }),
);

const OPERATIONS: readonly MapV4Operation[] = [
  {
    kind: 'brush',
    id: 'brush-1',
    layerId: 'water',
    seed: 42,
    points: [
      { x: 10, y: 20 },
      { x: 11, y: 21 },
    ],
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
    rotation: 0.25,
    variant: 3,
  },
  {
    kind: 'path',
    id: 'path-1',
    layerId: 'routes',
    seed: 11,
    points: [
      { x: 100, y: 100 },
      { x: 120, y: 130 },
    ],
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

function createV4Document(): MapDocumentV4 {
  return createEmptyMapDocumentV4({
    canvas: { background: '#101010', metersPerPixel: 2.5 },
    layers: LAYERS,
    operations: OPERATIONS,
  });
}

describe('remapeo de IDs v4', () => {
  it('cambia solo los IDs de las operaciones y conserva el resto', () => {
    const document = createV4Document();
    const result = remapMapDocumentV4(document, createIdGenerator());

    expect(result.document.operations.map((operation) => operation.id)).toEqual(
      ['new-1', 'new-2', 'new-3', 'new-4'],
    );
    expect(new Set(result.document.operations.map((op) => op.id)).size).toBe(4);
    expect(result.operationIds.get('brush-1')).toBe('new-1');
    expect(result.operationIds.get('label-1')).toBe('new-4');

    expect(result.document.canvas).toEqual(document.canvas);
    expect(result.document.layers).toEqual(document.layers);
    expect(result.document.layers.map((layer) => layer.id)).toEqual(
      MAP_DOCUMENT_V4_LAYER_IDS,
    );

    // Cada operación conserva todos sus campos salvo el ID.
    for (const [index, source] of document.operations.entries()) {
      expect(result.document.operations[index]).toEqual({
        ...source,
        id: `new-${index + 1}`,
      });
    }

    expect(result.document.operations[0]).toMatchObject({
      seed: 42,
      color: '#aabbcc',
      points: [
        { x: 10, y: 20 },
        { x: 11, y: 21 },
      ],
    });
    expect(result.document.operations[3]).toMatchObject({
      text: 'Puerto Viejo',
      halo: '#fbfaf7',
      seed: 13,
    });
  });

  it('no muta el documento origen y valida el resultado final', () => {
    const document = createV4Document();

    remapMapDocumentV4(document, createIdGenerator());

    expect(document.operations.map((operation) => operation.id)).toEqual([
      'brush-1',
      'stamp-1',
      'path-1',
      'label-1',
    ]);
    expect(document.operations[0]?.seed).toBe(42);

    const result = remapMapDocumentV4(document, createIdGenerator());

    expect(mapDocumentV4Schema.safeParse(result.document).success).toBe(true);
  });

  it('no persiste IDs inválidos ni duplicados del generador', () => {
    const document = createV4Document();

    expect(() => remapMapDocumentV4(document, () => 'same')).toThrow();
    expect(() => remapMapDocumentV4(document, () => 'no vale')).toThrow();
    expect(document.operations[0]?.id).toBe('brush-1');
  });
});
