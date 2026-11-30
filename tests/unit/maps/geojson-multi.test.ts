import { describe, expect, it } from 'vitest';

import {
  MAP_GEOJSON_MAX_FEATURES,
  parseMapGeoJson,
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

describe('importación GeoJSON con geometrías múltiples y agujeros', () => {
  it('aplana MultiPoint en N Point con IDs nuevos y cuenta la feature de entrada', () => {
    const text = collection([
      feature(
        {
          type: 'MultiPoint',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
        { nombre: 'Faro' },
      ),
    ]);
    const result = parseMapGeoJson(text, options());

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.data.flattened).toBe(1);
    expect(result.data.features).toHaveLength(2);
    expect(result.data.features.map((item) => item.id)).toEqual(['f1', 'f2']);
    expect(result.data.features.map((item) => item.geometry)).toEqual([
      { type: 'Point', coordinates: [0, 0] },
      { type: 'Point', coordinates: [1, 1] },
    ]);
    expect(
      result.data.features.every((item) => item.layerId === 'places'),
    ).toBe(true);
    expect(result.data.features[0]?.properties).toEqual({ nombre: 'Faro' });
  });

  it('aplana MultiLineString en N LineString', () => {
    const text = collection([
      feature({
        type: 'MultiLineString',
        coordinates: [
          [
            [0, 0],
            [1, 1],
          ],
          [
            [2, 2],
            [3, 3],
          ],
        ],
      }),
    ]);
    const result = parseMapGeoJson(text, options());

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.data.flattened).toBe(1);
    expect(result.data.features.map((item) => item.geometry)).toEqual([
      {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      },
      {
        type: 'LineString',
        coordinates: [
          [2, 2],
          [3, 3],
        ],
      },
    ]);
  });

  it('aplana MultiPolygon en N Polygon conservando los anillos de cada parte', () => {
    const text = collection([
      feature({
        type: 'MultiPolygon',
        coordinates: [
          [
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
          [
            [
              [5, 5],
              [6, 5],
              [6, 6],
              [5, 5],
            ],
          ],
        ],
      }),
    ]);
    const result = parseMapGeoJson(text, options());

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.data.flattened).toBe(1);
    expect(result.data.features).toHaveLength(2);
    expect(result.data.features[0]?.geometry).toEqual({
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
    });
    expect(result.data.features[1]?.geometry).toEqual({
      type: 'Polygon',
      coordinates: [
        [
          [5, 5],
          [6, 5],
          [6, 6],
          [5, 5],
        ],
      ],
    });
  });

  it('acepta polígonos con agujeros y no los marca como error', () => {
    const text = collection([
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
    const result = parseMapGeoJson(text, options());

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.data.flattened).toBe(0);
      expect(result.data.features).toHaveLength(1);
      expect(result.data.features[0]?.geometry.type).toBe('Polygon');
    }
  });

  it('rechaza GeometryCollection con un código propio', () => {
    expect(
      parseMapGeoJson(
        collection([feature({ type: 'GeometryCollection', geometries: [] })]),
        options(),
      ),
    ).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_GEOMETRY_COLLECTION' },
    });

    // Las geometrías no admitidas siguen teniendo su propio código.
    expect(
      parseMapGeoJson(
        collection([feature({ type: 'CircularString', coordinates: [] })]),
        options(),
      ),
    ).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_UNSUPPORTED_GEOMETRY' },
    });
  });

  it('cuenta una feature de entrada aplanada por cada Multi*', () => {
    const text = collection([
      feature({
        type: 'MultiPoint',
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      }),
      feature({ type: 'Point', coordinates: [2, 2] }),
      feature({
        type: 'MultiLineString',
        coordinates: [
          [
            [0, 0],
            [1, 1],
          ],
        ],
      }),
    ]);
    const result = parseMapGeoJson(text, options());

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.data.flattened).toBe(2);
      expect(result.data.features).toHaveLength(4);
    }
  });

  it('es atómica: una parte inválida de un MultiPolygon invalida todo el lote', () => {
    const text = collection([
      feature({
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [0, 0],
              [2, 0],
              [2, 2],
              [0, 0],
            ],
          ],
          [
            [
              [3, 3],
              [5, 3],
              [5, 5],
              [3, 5],
            ],
          ],
        ],
      }),
    ]);

    expect(parseMapGeoJson(text, options())).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_INVALID_GEOMETRY' },
    });
  });

  it('aplica el límite de 2.000 al resultado del aplanado', () => {
    const text = collection(
      Array.from({ length: MAP_GEOJSON_MAX_FEATURES / 2 + 1 }, () =>
        feature({
          type: 'MultiPoint',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        }),
      ),
    );

    expect(parseMapGeoJson(text, options())).toEqual({
      ok: false,
      error: { code: 'MAP_GEOJSON_TOO_MANY_FEATURES' },
    });
  });

  it('no exporta etiquetas en GeoJSON', () => {
    const text = serializeMapFeaturesGeoJson([
      {
        id: 'f1',
        layerId: 'places',
        geometry: { type: 'Point', coordinates: [1, 2] },
        properties: { nombre: 'Faro' },
        label: { text: 'Faro', size: 14, color: null, halo: true },
      },
    ]);
    const value = JSON.parse(text) as {
      features: Record<string, unknown>[];
    };

    expect(value.features[0]).not.toHaveProperty('label');
  });
});
