import { describe, expect, it } from 'vitest';

import {
  MAP_GEOJSON_MAX_FEATURES,
  parseMapGeoJson,
  parseMapGeoJsonAuto,
  serializeMapFeaturesGeoJson,
  type MapGeoJsonImportOptions,
} from '@/shared/maps/geojson';

function createIdGenerator(prefix = 'f'): () => string {
  let counter = 0;

  return () => `${prefix}${(counter += 1)}`;
}

function options(): MapGeoJsonImportOptions {
  return { layerId: 'places', generateId: createIdGenerator() };
}

function feature(geometry: unknown, properties: unknown = {}): unknown {
  return { type: 'Feature', geometry, properties };
}

function collection(features: readonly unknown[]): string {
  return JSON.stringify({ type: 'FeatureCollection', features });
}

describe('importación GeoJSON', () => {
  it('importa Point, LineString y Polygon con IDs nuevos y propiedades saneadas', () => {
    const text = collection([
      feature(
        { type: 'Point', coordinates: [190, 95] },
        {
          name: 'Faro',
          weight: 3,
          visible: true,
          ignored: null,
          nested: { a: 1 },
          __proto__: 'x',
          long: 'x'.repeat(3_000),
        },
      ),
      feature({
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      }),
      feature({
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 0],
          ],
        ],
      }),
    ]);
    const result = parseMapGeoJson(text, options());

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.data.features.map((item) => item.id)).toEqual([
      'f1',
      'f2',
      'f3',
    ]);
    expect(result.data.features[0]?.geometry).toEqual({
      type: 'Point',
      coordinates: [-170, 90],
    });
    expect(result.data.features[0]?.properties).toEqual({
      name: 'Faro',
      weight: 3,
      visible: true,
      long: 'x'.repeat(2_000),
    });
    expect(
      result.data.features.every((item) => item.layerId === 'places'),
    ).toBe(true);
  });

  it('distingue geometrías múltiples de geometrías no admitidas', () => {
    for (const type of [
      'MultiPoint',
      'MultiLineString',
      'MultiPolygon',
      'GeometryCollection',
    ]) {
      expect(
        parseMapGeoJson(
          collection([feature({ type, coordinates: [] })]),
          options(),
        ),
      ).toEqual({
        ok: false,
        error: { code: 'MAP_GEOJSON_MULTI_GEOMETRY' },
      });
    }

    expect(
      parseMapGeoJson(
        collection([feature({ type: 'CircularString', coordinates: [] })]),
        options(),
      ),
    ).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_UNSUPPORTED_GEOMETRY' },
    });

    // `GeometryCollection` llega sin `coordinates`, como en GeoJSON real.
    expect(
      parseMapGeoJson(
        collection([feature({ type: 'GeometryCollection', geometries: [] })]),
        options(),
      ),
    ).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_MULTI_GEOMETRY' },
    });

    expect(
      parseMapGeoJson(
        collection([{ type: 'Feature', geometry: null }]),
        options(),
      ),
    ).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_INVALID_GEOMETRY' },
    });
  });

  it('rechaza polígonos con agujeros y anillos abiertos', () => {
    const withHole = collection([
      feature({
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 0],
          ],
          [
            [1, 1],
            [2, 1],
            [2, 2],
            [1, 1],
          ],
        ],
      }),
    ]);
    expect(parseMapGeoJson(withHole, options())).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_POLYGON_HOLES' },
    });

    const openRing = collection([
      feature({
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 2],
          ],
        ],
      }),
    ]);
    expect(parseMapGeoJson(openRing, options())).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_INVALID_GEOMETRY' },
    });
  });

  it('es atómica: una feature inválida invalida todo el lote', () => {
    const text = collection([
      feature({ type: 'Point', coordinates: [0, 0] }),
      feature({ type: 'Point', coordinates: ['x', 0] }),
    ]);
    expect(parseMapGeoJson(text, options())).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_INVALID_GEOMETRY' },
    });
  });

  it('rechaza lotes desmedidos, JSON ilegible y capas incoherentes', () => {
    expect(parseMapGeoJson('{', options())).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_INVALID_JSON' },
    });

    expect(parseMapGeoJson('{}', options())).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_INVALID_COLLECTION' },
    });

    const tooMany = collection(
      Array.from({ length: MAP_GEOJSON_MAX_FEATURES + 1 }, () =>
        feature({ type: 'Point', coordinates: [0, 0] }),
      ),
    );
    expect(parseMapGeoJson(tooMany, options())).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_TOO_MANY_FEATURES' },
    });

    expect(
      parseMapGeoJson(
        collection([
          feature(
            { type: 'Point', coordinates: [0, 0] },
            { worldCraftLayerId: 'paths' },
          ),
        ]),
        options(),
      ),
    ).toEqual({ ok: false, error: { code: 'MAP_GEOJSON_LAYER_MISMATCH' } });
  });

  it('importa automáticamente usando la capa de cada feature', () => {
    const text = collection([
      feature(
        { type: 'Point', coordinates: [0, 0] },
        { worldCraftLayerId: 'paths' },
      ),
      feature(
        { type: 'Point', coordinates: [1, 1] },
        { worldCraftLayerId: 'places' },
      ),
    ]);
    const result = parseMapGeoJsonAuto(text, {
      generateId: createIdGenerator('auto'),
    });

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.data.features.map((item) => item.layerId)).toEqual([
        'paths',
        'places',
      ]);
    }

    const missingLayer = parseMapGeoJsonAuto(
      collection([feature({ type: 'Point', coordinates: [0, 0] })]),
      { generateId: createIdGenerator() },
    );
    expect(missingLayer).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_INVALID_LAYER' },
    });
  });

  it('descarta worldCraftLayerId de las propiedades importadas', () => {
    const text = collection([
      feature(
        { type: 'Point', coordinates: [0, 0] },
        { worldCraftLayerId: 'places', nombre: 'Faro' },
      ),
    ]);
    const targeted = parseMapGeoJson(text, options());

    expect(targeted.ok).toBe(true);

    if (targeted.ok) {
      expect(targeted.data.features[0]?.properties).toEqual({ nombre: 'Faro' });
    }

    const automatic = parseMapGeoJsonAuto(text, {
      generateId: createIdGenerator(),
    });

    expect(automatic.ok).toBe(true);

    if (automatic.ok) {
      expect(automatic.data.features[0]?.layerId).toBe('places');
      expect(automatic.data.features[0]?.properties).toEqual({
        nombre: 'Faro',
      });
    }
  });

  it('exporta una colección determinista que conserva la capa y las propiedades', () => {
    const text = serializeMapFeaturesGeoJson([
      {
        id: 'f1',
        layerId: 'paths',
        geometry: { type: 'Point', coordinates: [1, 2] },
        properties: { nombre: 'Puente' },
      },
    ]);
    const value = JSON.parse(text) as {
      features: { properties: Record<string, unknown> }[];
    };

    expect(value.features[0]?.properties).toEqual({
      nombre: 'Puente',
      worldCraftLayerId: 'paths',
    });
  });
});
