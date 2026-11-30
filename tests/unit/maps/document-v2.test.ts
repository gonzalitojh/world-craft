import { describe, expect, it } from 'vitest';

import {
  MAP_DOCUMENT_LIMITS,
  createEmptyMapDocument,
  parseMapDocument,
  parseMapDocumentJson,
  serializeMapDocument,
  validateMapDocument,
  type MapDocumentV1,
} from '@/shared/maps/document';

function buildV1Document(): MapDocumentV1 {
  return {
    format: 'world-craft-map',
    version: 1,
    layers: [
      { id: 'regions', name: 'Regiones', kind: 'region', visible: true },
      { id: 'paths', name: 'Caminos', kind: 'path', visible: false },
      { id: 'places', name: 'Lugares', kind: 'place', visible: true },
    ],
    features: [
      {
        id: 'faro',
        layerId: 'places',
        geometry: { type: 'Point', coordinates: [190, 95] },
        properties: { nombre: 'Faro' },
      },
      {
        id: 'costa',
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
  };
}

describe('documento v3: migración de lectura y validación', () => {
  it('lee v1 y devuelve v3 con place → point, locked:false y estilo nulo', () => {
    const result = parseMapDocumentJson(JSON.stringify(buildV1Document()));

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.document.version).toBe(3);
    expect(result.document.layers.map((layer) => layer.kind)).toEqual([
      'region',
      'path',
      'point',
    ]);
    expect(result.document.layers.map((layer) => layer.id)).toEqual([
      'regions',
      'paths',
      'places',
    ]);
    expect(result.document.layers.every((layer) => !layer.locked)).toBe(true);
    expect(
      result.document.layers.every(
        (layer) =>
          layer.style.fill === null &&
          layer.style.stroke === null &&
          layer.style.width === null &&
          layer.style.opacity === null,
      ),
    ).toBe(true);
    expect(result.document.features).toHaveLength(2);
    expect(result.document.features[0]?.layerId).toBe('places');
    expect(result.document.features[0]?.geometry).toEqual({
      type: 'Point',
      coordinates: [-170, 90],
    });
    expect(result.document.features[0]?.properties).toEqual({ nombre: 'Faro' });
  });

  it('acepta v1 como objeto y no reescribe el original', () => {
    const v1 = buildV1Document();
    const before = JSON.parse(JSON.stringify(v1)) as MapDocumentV1;
    const result = parseMapDocument(v1);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.document.version).toBe(3);
    }

    expect(v1).toEqual(before);
  });

  it('hace round-trip estable de un documento v3', () => {
    const document = createEmptyMapDocument();
    const text = serializeMapDocument(document);

    expect(text.endsWith('\n')).toBe(true);
    expect(parseMapDocumentJson(text)).toEqual({ ok: true, document });
    expect(parseMapDocument(document)).toEqual({ ok: true, document });
  });

  it('rechaza v1 en la puerta de escritura', () => {
    expect(validateMapDocument(buildV1Document())).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_INVALID' },
    });
  });

  it('devuelve UNSUPPORTED_VERSION para v4 o superior', () => {
    const future = {
      format: 'world-craft-map',
      version: 4,
      layers: [],
      features: [],
    };

    expect(validateMapDocument(future)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_UNSUPPORTED_VERSION' },
    });
    expect(parseMapDocument(future)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_UNSUPPORTED_VERSION' },
    });
    expect(parseMapDocumentJson(JSON.stringify(future))).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_UNSUPPORTED_VERSION' },
    });
  });

  it('mantiene los límites al leer v1 antes de migrar', () => {
    const tooManyLayers = {
      ...buildV1Document(),
      layers: Array.from(
        { length: MAP_DOCUMENT_LIMITS.maxLayers + 1 },
        (_, index) => ({
          id: `layer-${index}`,
          name: `Capa ${index}`,
          kind: 'region' as const,
          visible: true,
        }),
      ),
    };

    expect(parseMapDocument(tooManyLayers)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_TOO_MANY_LAYERS' },
    });

    const tooManyFeatures = {
      ...buildV1Document(),
      features: Array.from(
        { length: MAP_DOCUMENT_LIMITS.maxFeatures + 1 },
        (_, index) => ({
          id: `f-${index}`,
          layerId: 'places',
          geometry: { type: 'Point' as const, coordinates: [0, 0] as const },
          properties: {},
        }),
      ),
    };

    expect(parseMapDocument(tooManyFeatures)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_TOO_MANY_FEATURES' },
    });
  });

  it('migra y normaliza coordenadas, y rechaza anillos abiertos', () => {
    const v1 = buildV1Document();
    const openRing: MapDocumentV1 = {
      ...v1,
      features: [
        {
          id: 'abierto',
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
    };

    expect(parseMapDocument(openRing)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_INVALID' },
    });
  });

  it('mide el tamaño del texto antes de parsear', () => {
    const huge = 'x'.repeat(MAP_DOCUMENT_LIMITS.maxBytes + 1);

    expect(parseMapDocumentJson(huge)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_TOO_LARGE' },
    });
  });
});
