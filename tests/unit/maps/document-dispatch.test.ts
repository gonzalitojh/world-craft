import { describe, expect, it } from 'vitest';

import {
  MAP_DOCUMENT_LIMITS,
  byteLength,
  createDefaultMapLayers,
  createEmptyMapDocument,
  serializeMapDocument,
  type MapDocument,
} from '@/shared/maps/document';
import {
  MAP_DOCUMENT_V4_LIMITS,
  createEmptyMapDocumentV4,
  serializeMapDocumentV4,
  serializeMapDocumentV4Compact,
  type MapDocumentV4,
  type MapV4Operation,
} from '@/shared/maps/document-v4';
import {
  anyMapDocumentSchema,
  countMapDocumentElements,
  parseAnyMapDocument,
  parseAnyMapDocumentJson,
  readMapDocumentVersion,
  serializeAnyMapDocument,
  serializeAnyMapDocumentCompact,
  validateAnyMapDocument,
  type AnyMapDocument,
  type AnyMapDocumentResult,
} from '@/shared/maps/document-dispatch';

function expectOk(result: AnyMapDocumentResult): AnyMapDocument {
  expect(result.ok).toBe(true);

  if (!result.ok) {
    throw new Error(`Se esperaba un documento válido: ${result.error.code}`);
  }

  return result.document;
}

function expectError(
  result: AnyMapDocumentResult,
  code: string,
  path?: string,
): void {
  expect(result.ok).toBe(false);

  if (result.ok) {
    throw new Error('Se esperaba un error de validación.');
  }

  expect(result.error.code).toBe(code);

  if (path === undefined) {
    // El despacho omite `path`; nunca lo materializa como `undefined`.
    expect(result.error).toStrictEqual({ code });
  } else {
    expect(result.error.path).toBe(path);
  }
}

function pointFeature(
  id: string,
  layerId = 'places',
): MapDocument['features'][number] {
  return {
    id,
    layerId,
    geometry: { type: 'Point', coordinates: [0, 0] },
    properties: {},
  };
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

function createV4Document(): MapDocumentV4 {
  return createEmptyMapDocumentV4({ operations: V4_OPERATIONS });
}

function createV1Document(): unknown {
  return {
    format: 'world-craft-map',
    version: 1,
    layers: [{ id: 'regions', name: 'Regiones', kind: 'place', visible: true }],
    features: [pointFeature('f1', 'regions')],
  };
}

function createV2Document(): unknown {
  return {
    format: 'world-craft-map',
    version: 2,
    layers: createDefaultMapLayers(),
    features: [pointFeature('f1')],
  };
}

/**
 * JSON v3 compacto entre 8 MiB y 64 MiB.
 *
 * Usa los límites superiores de propiedades (64 claves de 2.000 caracteres) en
 * 70 features. Se construye y valida en milisegundos y el validador v3 lo
 * rechaza por tamaño tras el despacho.
 */
function oversizedV3Json(): string {
  const value = 'x'.repeat(MAP_DOCUMENT_LIMITS.maxPropertyStringLength);
  const properties = Object.fromEntries(
    Array.from({ length: MAP_DOCUMENT_LIMITS.maxProperties }, (_, index) => [
      `k${index}`,
      value,
    ]),
  );
  const features = Array.from({ length: 70 }, (_, index) => ({
    id: `f${index}`,
    layerId: 'places',
    geometry: { type: 'Point', coordinates: [0, 0] },
    properties,
  }));

  return JSON.stringify({
    ...createEmptyMapDocument(),
    features,
  });
}

/** Documento v4 válido cuyo JSON compacto supera 8 MiB. */
function oversizedV4Document(): MapDocumentV4 {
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

describe('documento: despacho por versión', () => {
  it('parsea v3 y conserva el documento normalizado', () => {
    const document = {
      ...createEmptyMapDocument(),
      features: [pointFeature('f1')],
    };
    const parsed = expectOk(parseAnyMapDocument(document));

    expect(parsed.version).toBe(3);
    expect(parsed).toEqual(document);
  });

  it('migra v1 y v2 a v3', () => {
    const v1 = expectOk(parseAnyMapDocument(createV1Document()));

    expect(v1.version).toBe(3);

    if (v1.version !== 3) {
      throw new Error('La migración de v1 debía producir v3.');
    }

    expect(v1.layers).toEqual([
      {
        id: 'regions',
        name: 'Regiones',
        kind: 'point',
        visible: true,
        locked: false,
        style: {
          fill: null,
          stroke: null,
          width: null,
          opacity: null,
        },
      },
    ]);

    const v2 = expectOk(parseAnyMapDocument(createV2Document()));

    expect(v2.version).toBe(3);
    expect(v2.layers.map((layer) => layer.id)).toEqual([
      'regions',
      'paths',
      'places',
    ]);
  });

  it('mantiene v4 sin migrar y valida sus operaciones', () => {
    const document = createV4Document();
    const parsed = expectOk(parseAnyMapDocument(document));

    expect(parsed.version).toBe(4);

    if (parsed.version !== 4) {
      throw new Error('v4 no debía migrarse.');
    }

    expect(parsed.operations).toHaveLength(4);
    expect(parsed.layers).toHaveLength(6);
    expect(parsed).toEqual(document);
  });

  it('rechaza v5 o superior con un código estable y sin path', () => {
    expectError(
      parseAnyMapDocument({ ...createV4Document(), version: 5 }),
      'MAP_DOCUMENT_UNSUPPORTED_VERSION',
    );
    expectError(
      parseAnyMapDocument({ ...createEmptyMapDocument(), version: 9 }),
      'MAP_DOCUMENT_UNSUPPORTED_VERSION',
    );
  });

  it('rechaza una versión desconocida como inválida', () => {
    for (const version of [0, -1, 2.5, '3', null]) {
      expectError(
        parseAnyMapDocument({ format: 'world-craft-map', version }),
        'MAP_DOCUMENT_INVALID',
      );
    }
  });

  it('no lanza con entradas que no son documentos', () => {
    for (const value of [undefined, null, 42, 'mapa', [], {}]) {
      expectError(parseAnyMapDocument(value), 'MAP_DOCUMENT_INVALID');
    }
  });
});

describe('documento: JSON y límites', () => {
  it('hace round-trip de v3 y v4 con el serializador de su versión', () => {
    const v3 = {
      ...createEmptyMapDocument(),
      features: [pointFeature('f1')],
    };

    expect(parseAnyMapDocumentJson(serializeAnyMapDocument(v3))).toEqual({
      ok: true,
      document: v3,
    });
    expect(serializeAnyMapDocumentCompact(v3)).toBe(JSON.stringify(v3));

    const v4 = createV4Document();

    expect(serializeAnyMapDocument(v4)).toBe(serializeMapDocumentV4(v4));
    expect(serializeAnyMapDocumentCompact(v4)).toBe(
      serializeMapDocumentV4Compact(v4),
    );
    expect(
      serializeAnyMapDocumentCompact(
        expectOk(parseAnyMapDocumentJson(serializeMapDocumentV4(v4))),
      ),
    ).toBe(serializeMapDocumentV4Compact(v4));
  });

  it('rechaza JSON roto', () => {
    expectError(parseAnyMapDocumentJson('{'), 'MAP_DOCUMENT_INVALID_JSON');
    expectError(parseAnyMapDocumentJson('null'), 'MAP_DOCUMENT_INVALID');
  });

  it('rechaza un texto por encima del techo de entrada antes de parsearlo', () => {
    const oversized = 'x'.repeat(MAP_DOCUMENT_V4_LIMITS.maxInputBytes + 1);

    expectError(parseAnyMapDocumentJson(oversized), 'MAP_DOCUMENT_TOO_LARGE');
  });

  it('rechaza un JSON v3 de más de 8 MiB tras el despacho', () => {
    const text = oversizedV3Json();

    expect(byteLength(text)).toBeGreaterThan(MAP_DOCUMENT_LIMITS.maxBytes);
    expect(byteLength(text)).toBeLessThan(MAP_DOCUMENT_V4_LIMITS.maxInputBytes);
    expectError(parseAnyMapDocumentJson(text), 'MAP_DOCUMENT_TOO_LARGE');
  }, 15_000);

  it('rechaza un documento v4 cuyo JSON compacto supera 8 MiB', () => {
    const document = oversizedV4Document();
    const compact = serializeMapDocumentV4Compact(document);

    expect(byteLength(compact)).toBeGreaterThan(
      MAP_DOCUMENT_V4_LIMITS.maxBytes,
    );
    expect(byteLength(compact)).toBeLessThan(
      MAP_DOCUMENT_V4_LIMITS.maxInputBytes,
    );
    expectError(parseAnyMapDocument(document), 'MAP_DOCUMENT_V4_TOO_LARGE');
  }, 30_000);

  it('aplica los límites propios de cada versión', () => {
    expectError(
      parseAnyMapDocument({
        format: 'world-craft-map',
        version: 3,
        layers: Array.from(
          { length: MAP_DOCUMENT_LIMITS.maxLayers + 1 },
          () => ({}),
        ),
        features: [],
      }),
      'MAP_DOCUMENT_TOO_MANY_LAYERS',
    );

    expectError(
      parseAnyMapDocument({
        ...createV4Document(),
        canvas: { ...createV4Document().canvas, width: 3_072 },
      }),
      'MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS',
      'canvas.width',
    );
  });
});

describe('documento: escritura, serialización y recuento', () => {
  it('validateAnyMapDocument acepta v3 y v4 y rechaza el resto', () => {
    expect(validateAnyMapDocument(createEmptyMapDocument()).ok).toBe(true);
    expect(validateAnyMapDocument(createV4Document()).ok).toBe(true);

    for (const version of [1, 2, 5, 9]) {
      expectError(
        validateAnyMapDocument({ format: 'world-craft-map', version }),
        'MAP_DOCUMENT_UNSUPPORTED_VERSION',
      );
    }

    expectError(validateAnyMapDocument(null), 'MAP_DOCUMENT_INVALID');
  });

  it('serializa con el serializador de la versión', () => {
    const v3 = createEmptyMapDocument();
    const v4 = createV4Document();

    expect(serializeAnyMapDocument(v3)).toBe(serializeMapDocument(v3));
    expect(serializeAnyMapDocumentCompact(v3)).toBe(JSON.stringify(v3));
    expect(serializeAnyMapDocument(v4)).toBe(serializeMapDocumentV4(v4));
  });

  it('cuenta features en v3 y operaciones en v4', () => {
    const v3 = {
      ...createEmptyMapDocument(),
      features: [pointFeature('f1'), pointFeature('f2')],
    };

    expect(countMapDocumentElements(v3)).toBe(2);
    expect(countMapDocumentElements(createV4Document())).toBe(4);
  });

  it('expone un esquema de unión discriminada por versión', () => {
    expect(
      anyMapDocumentSchema.safeParse(createEmptyMapDocument()).success,
    ).toBe(true);
    expect(anyMapDocumentSchema.safeParse(createV4Document()).success).toBe(
      true,
    );
    expect(
      anyMapDocumentSchema.safeParse({
        ...createV4Document(),
        version: 5,
      }).success,
    ).toBe(false);
  });

  it('reexporta readMapDocumentVersion', () => {
    expect(readMapDocumentVersion(createEmptyMapDocument())).toBe(3);
    expect(readMapDocumentVersion(createV4Document())).toBe(4);
    expect(readMapDocumentVersion({ version: 9 })).toBeNull();
    expect(readMapDocumentVersion(null)).toBeNull();
  });
});
