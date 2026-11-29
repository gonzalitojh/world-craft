import { describe, expect, it } from 'vitest';

import {
  MAP_DOCUMENT_LIMITS,
  countMapGeometryVertices,
  createDefaultMapLayers,
  createEmptyMapDocument,
  normalizeMapLongitude,
  parseMapDocumentJson,
  serializeMapDocument,
  validateMapDocument,
  type MapDocument,
} from '@/shared/maps/document';

const point = {
  type: 'Point' as const,
  coordinates: [10, 20] as const,
};

function buildDocument(overrides: Partial<MapDocument> = {}): MapDocument {
  return {
    ...createEmptyMapDocument(),
    ...overrides,
  };
}

describe('documento de mapa v2', () => {
  it('crea un documento vacío con tres capas ordenadas, desbloqueadas y con estilo heredado', () => {
    const layers = createDefaultMapLayers();

    expect(layers.map((layer) => layer.id)).toEqual([
      'regions',
      'paths',
      'places',
    ]);
    expect(layers.map((layer) => layer.kind)).toEqual([
      'region',
      'path',
      'point',
    ]);
    expect(layers.every((layer) => layer.visible)).toBe(true);
    expect(layers.every((layer) => layer.locked === false)).toBe(true);
    expect(
      layers.every(
        (layer) =>
          layer.style.fill === null &&
          layer.style.stroke === null &&
          layer.style.width === null &&
          layer.style.opacity === null,
      ),
    ).toBe(true);

    const document = createEmptyMapDocument();

    expect(validateMapDocument(document)).toEqual({ ok: true, document });
  });

  it('acepta Point, LineString y Polygon sin agujeros ni coordenadas extra', () => {
    const document = buildDocument({
      features: [
        { id: 'f1', layerId: 'places', geometry: point, properties: {} },
        {
          id: 'f2',
          layerId: 'paths',
          geometry: {
            type: 'LineString',
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
          properties: { kind: 'camino' },
        },
        {
          id: 'f3',
          layerId: 'regions',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [2, 0],
                [2, 2],
                [0, 0],
              ],
            ],
          },
          properties: {},
        },
      ],
    });

    expect(validateMapDocument(document)).toEqual({ ok: true, document });
  });

  it('normaliza longitudes y latitudes y redondea a siete decimales', () => {
    expect(normalizeMapLongitude(190)).toBe(-170);
    expect(normalizeMapLongitude(-190)).toBe(170);
    expect(normalizeMapLongitude(180)).toBe(180);
    expect(normalizeMapLongitude(0.123456789)).toBe(0.1234568);

    const document = buildDocument({
      features: [
        {
          id: 'f1',
          layerId: 'places',
          geometry: { type: 'Point', coordinates: [190, 95] },
          properties: {},
        },
      ],
    });
    const result = validateMapDocument(document);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.document.features[0]?.geometry).toEqual({
        type: 'Point',
        coordinates: [-170, 90],
      });
    }
  });

  it('rechaza formatos, versiones y geometrías desconocidas', () => {
    for (const value of [
      {},
      { ...buildDocument(), format: 'otro' },
      { ...buildDocument(), version: 1 },
      {
        ...buildDocument(),
        features: [
          {
            id: 'f1',
            layerId: 'places',
            geometry: { type: 'MultiPoint', coordinates: [[0, 0]] },
            properties: {},
          },
        ],
      },
      {
        ...buildDocument(),
        features: [
          {
            id: 'f1',
            layerId: 'places',
            geometry: { type: 'Point', coordinates: [0, 0], extra: true },
            properties: {},
          },
        ],
      },
    ]) {
      expect(validateMapDocument(value).ok).toBe(false);
    }

    expect(validateMapDocument({ ...buildDocument(), version: 3 })).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_UNSUPPORTED_VERSION' },
    });
  });

  it('rechaza IDs repetidos y features sin capa', () => {
    const duplicated = buildDocument({
      features: [
        { id: 'same', layerId: 'places', geometry: point, properties: {} },
        { id: 'same', layerId: 'places', geometry: point, properties: {} },
      ],
    });
    expect(validateMapDocument(duplicated).ok).toBe(false);

    const missingLayer = buildDocument({
      features: [
        { id: 'f1', layerId: 'no-existe', geometry: point, properties: {} },
      ],
    });
    expect(validateMapDocument(missingLayer).ok).toBe(false);
  });

  it('rechaza propiedades reservadas, demasiadas propiedades y cadenas enormes', () => {
    const reserved = buildDocument({
      features: [
        {
          id: 'f1',
          layerId: 'places',
          geometry: point,
          properties: Object.fromEntries([['__proto__', 'x']]),
        },
      ],
    });
    expect(validateMapDocument(reserved).ok).toBe(false);

    const tooMany = Object.fromEntries(
      Array.from({ length: MAP_DOCUMENT_LIMITS.maxProperties + 1 }, (_, i) => [
        `k${i}`,
        i,
      ]),
    );
    const tooManyDocument = buildDocument({
      features: [
        { id: 'f1', layerId: 'places', geometry: point, properties: tooMany },
      ],
    });
    expect(validateMapDocument(tooManyDocument).ok).toBe(false);

    const longString = buildDocument({
      features: [
        {
          id: 'f1',
          layerId: 'places',
          geometry: point,
          properties: { note: 'x'.repeat(2_001) },
        },
      ],
    });
    expect(validateMapDocument(longString).ok).toBe(false);
  });

  it('rechaza más de 64 capas y más de 2.000 features antes de validar', () => {
    const layers = Array.from(
      { length: MAP_DOCUMENT_LIMITS.maxLayers + 1 },
      (_, index) => ({
        id: `layer-${index}`,
        name: `Capa ${index}`,
        kind: 'region' as const,
        visible: true,
        locked: false,
        style: { fill: null, stroke: null, width: null, opacity: null },
      }),
    );
    expect(validateMapDocument(buildDocument({ layers }))).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_TOO_MANY_LAYERS' },
    });

    const features = Array.from(
      { length: MAP_DOCUMENT_LIMITS.maxFeatures + 1 },
      (_, index) => ({
        id: `f-${index}`,
        layerId: 'places',
        geometry: point,
        properties: {},
      }),
    );
    expect(validateMapDocument(buildDocument({ features }))).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_TOO_MANY_FEATURES' },
    });
  });

  it('rechaza más de 10.000 vértices en una feature y anillos abiertos', () => {
    const line = {
      type: 'LineString' as const,
      coordinates: Array.from(
        { length: MAP_DOCUMENT_LIMITS.maxVerticesPerFeature + 1 },
        (_, index) => [index % 170, 0] as const,
      ),
    };
    expect(countMapGeometryVertices(line)).toBe(
      MAP_DOCUMENT_LIMITS.maxVerticesPerFeature + 1,
    );
    expect(
      validateMapDocument(
        buildDocument({
          features: [
            { id: 'f1', layerId: 'paths', geometry: line, properties: {} },
          ],
        }),
      ).ok,
    ).toBe(false);

    const openRing = buildDocument({
      features: [
        {
          id: 'f1',
          layerId: 'regions',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
              ],
            ],
          },
          properties: {},
        },
      ],
    });
    expect(validateMapDocument(openRing).ok).toBe(false);
  });

  it('distingue JSON ilegible y documento desmedido', () => {
    expect(parseMapDocumentJson('{')).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_INVALID_JSON' },
    });

    const huge = 'x'.repeat(MAP_DOCUMENT_LIMITS.maxBytes + 1);
    expect(parseMapDocumentJson(huge)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_TOO_LARGE' },
    });
  });

  it('serializa el documento de forma estable', () => {
    const document = createEmptyMapDocument();
    const text = serializeMapDocument(document);

    expect(text.endsWith('\n')).toBe(true);
    expect(parseMapDocumentJson(text)).toEqual({ ok: true, document });
  });
});
