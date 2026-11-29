import { describe, expect, it } from 'vitest';

import {
  isMapDetail,
  isMapExportResult,
  isMapImportGeoJsonResult,
  isMapPage,
  isMapSummary,
  isMapThumbnailResult,
  type MapDetail,
} from '@/shared/contracts/maps';
import { createEmptyMapDocument } from '@/shared/maps/document';
import { createDefaultMapStyle } from '@/shared/maps/style';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const MAP_ID = '01900000-0000-7000-8000-000000000010';

function makeDetail(): MapDetail {
  return {
    id: MAP_ID,
    worldId: WORLD_ID,
    name: 'Costa norte',
    description: null,
    layerCount: 3,
    featureCount: 0,
    thumbnailAssetId: null,
    revision: 1,
    createdAt: 1,
    updatedAt: 2,
    document: createEmptyMapDocument(),
    documentError: null,
    style: createDefaultMapStyle(),
    bounds: null,
  };
}

describe('guardas de forma del preload para mapas', () => {
  it('acepta un resumen, una página y un detalle válidos', () => {
    const detail = makeDetail();

    expect(
      isMapSummary({
        id: detail.id,
        worldId: detail.worldId,
        name: detail.name,
        description: detail.description,
        layerCount: detail.layerCount,
        featureCount: detail.featureCount,
        thumbnailAssetId: detail.thumbnailAssetId,
        revision: detail.revision,
        createdAt: detail.createdAt,
        updatedAt: detail.updatedAt,
      }),
    ).toBe(true);
    expect(
      isMapPage({
        items: [detail],
        nextCursor: null,
        available: true,
      }),
    ).toBe(true);
    expect(isMapDetail(detail)).toBe(true);
    expect(
      isMapDetail({
        ...detail,
        bounds: {
          west: -10,
          south: -5,
          east: 10,
          north: 5,
          zoom: 3,
        },
      }),
    ).toBe(true);
  });

  it('rechaza documentos, estilos y bounds con forma inválida', () => {
    const detail = makeDetail();

    expect(
      isMapDetail({
        ...detail,
        document: {
          ...createEmptyMapDocument(),
          layers: [{ id: 'rota' }],
        },
      }),
    ).toBe(false);
    expect(
      isMapDetail({
        ...detail,
        document: { ...createEmptyMapDocument(), version: 1 },
      }),
    ).toBe(false);
    expect(
      isMapDetail({
        ...detail,
        document: {
          ...createEmptyMapDocument(),
          layers: [
            {
              id: 'regions',
              name: 'Regiones',
              kind: 'region',
              visible: true,
            },
          ],
        },
      }),
    ).toBe(false);
    expect(
      isMapDetail({
        ...detail,
        style: { ...createDefaultMapStyle(), background: '#fff' },
      }),
    ).toBe(false);
    expect(
      isMapDetail({
        ...detail,
        style: {
          ...createDefaultMapStyle(),
          point: { fill: '#ff0000', stroke: null, width: 2, opacity: 1 },
        },
      }),
    ).toBe(false);
    expect(
      isMapDetail({
        ...detail,
        bounds: { west: 10, south: -5, east: -10, north: 5, zoom: 3 },
      }),
    ).toBe(false);
    expect(
      isMapDetail({
        ...detail,
        bounds: { west: -10, south: -5, east: 10, north: 5, zoom: null },
      }),
    ).toBe(true);
  });

  it('rechaza una miniatura sin resumen', () => {
    expect(
      isMapThumbnailResult({
        status: 'saved',
        map: { ...makeDetail(), revision: 0 },
      }),
    ).toBe(false);
    expect(isMapThumbnailResult({ status: 'not-found' })).toBe(true);
  });

  it('valida el resultado de exportación y no acepta rutas', () => {
    expect(
      isMapExportResult({ status: 'saved', fileName: 'costa-norte.geojson' }),
    ).toBe(true);
    expect(isMapExportResult({ status: 'cancelled' })).toBe(true);
    expect(
      isMapExportResult({
        status: 'saved',
        fileName: 'C:\\mapas\\costa.geojson',
      }),
    ).toBe(false);
    expect(isMapExportResult({ status: 'saved', fileName: '' })).toBe(false);
    expect(isMapExportResult({ status: 'failed' })).toBe(false);
  });

  it('valida el resultado de importación GeoJSON', () => {
    expect(isMapImportGeoJsonResult({ status: 'cancelled' })).toBe(true);
    expect(
      isMapImportGeoJsonResult({
        status: 'invalid',
        reason: 'MAP_GEOJSON_TOO_LARGE',
      }),
    ).toBe(true);
    expect(
      isMapImportGeoJsonResult({
        status: 'invalid',
        reason: 'MAP_GEOJSON_MULTI_GEOMETRY',
      }),
    ).toBe(true);
    expect(
      isMapImportGeoJsonResult({
        status: 'invalid',
        reason: 'OTRO_CODIGO',
      }),
    ).toBe(false);
    expect(
      isMapImportGeoJsonResult({
        status: 'imported',
        fileName: 'costa.geojson',
        layerId: 'places',
        features: [
          {
            id: 'f1',
            layerId: 'places',
            geometry: { type: 'Point', coordinates: [0, 0] },
            properties: {},
          },
        ],
      }),
    ).toBe(true);
    expect(
      isMapImportGeoJsonResult({
        status: 'imported',
        fileName: '../costa.geojson',
        layerId: 'places',
        features: [],
      }),
    ).toBe(false);
  });
});
