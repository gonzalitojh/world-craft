import { describe, expect, it } from 'vitest';

import {
  isMapDetail,
  isMapExportResult,
  isMapImportBackgroundResult,
  isMapImportGeoJsonResult,
  isMapPage,
  isMapReadBackgroundResult,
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
        document: { ...createEmptyMapDocument(), version: 2 },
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

  it('acepta etiquetas de feature y fondos raster válidos en las guardas', () => {
    const detail = makeDetail();
    const labeled = {
      ...createEmptyMapDocument(),
      features: [
        {
          id: 'f1',
          layerId: 'places',
          geometry: { type: 'Point' as const, coordinates: [0, 0] as const },
          properties: {},
          label: { text: 'Faro', size: 14, color: 'moss', halo: true },
        },
      ],
    };

    expect(isMapDetail({ ...detail, document: labeled })).toBe(true);
    expect(
      isMapDetail({
        ...detail,
        document: {
          ...labeled,
          features: [
            {
              ...labeled.features[0],
              label: { text: 'Faro', size: 14, color: 'red', halo: true },
            },
          ],
        },
      }),
    ).toBe(false);
    expect(
      isMapDetail({
        ...detail,
        document: {
          ...labeled,
          features: [{ ...labeled.features[0], label: null }],
        },
      }),
    ).toBe(false);

    const background = {
      assetId: '0190a5c4-0000-7000-8000-000000000000',
      bounds: { west: -10, south: 35, east: 10, north: 44 },
      opacity: 0.8,
    };

    expect(
      isMapDetail({
        ...detail,
        style: { ...createDefaultMapStyle(), background },
      }),
    ).toBe(true);
    expect(
      isMapDetail({
        ...detail,
        style: {
          ...createDefaultMapStyle(),
          background: { ...background, assetId: 'no-es-uuid' },
        },
      }),
    ).toBe(false);
    expect(
      isMapDetail({
        ...detail,
        style: {
          ...createDefaultMapStyle(),
          background: {
            ...background,
            bounds: { west: 10, south: 35, east: -10, north: 44 },
          },
        },
      }),
    ).toBe(false);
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

  it('valida los resultados de importación y lectura del fondo raster', () => {
    expect(
      isMapImportBackgroundResult({
        status: 'imported',
        asset: {
          id: '0190a5c4-0000-7000-8000-000000000000',
          worldId: WORLD_ID,
          width: 1024,
          height: 768,
          alt: null,
          createdAt: 1_760_000_000_000,
        },
      }),
    ).toBe(true);
    expect(isMapImportBackgroundResult({ status: 'cancelled' })).toBe(true);
    expect(isMapImportBackgroundResult({ status: 'not-found' })).toBe(true);
    expect(isMapImportBackgroundResult({ status: 'invalid' })).toBe(true);
    expect(
      isMapImportBackgroundResult({
        status: 'imported',
        asset: { id: 'no-es-uuid', worldId: WORLD_ID },
      }),
    ).toBe(false);
    expect(isMapImportBackgroundResult({ status: 'saved' })).toBe(false);
    expect(isMapImportBackgroundResult(null)).toBe(false);

    expect(
      isMapReadBackgroundResult({
        status: 'ok',
        content: new Uint8Array([1, 2, 3]),
        mime: 'image/webp',
      }),
    ).toBe(true);
    expect(isMapReadBackgroundResult({ status: 'not-found' })).toBe(true);
    expect(
      isMapReadBackgroundResult({
        status: 'ok',
        content: new Uint8Array(),
        mime: 'image/webp',
      }),
    ).toBe(false);
    expect(
      isMapReadBackgroundResult({
        status: 'ok',
        content: [1, 2, 3],
        mime: 'image/webp',
      }),
    ).toBe(false);
    expect(
      isMapReadBackgroundResult({
        status: 'ok',
        content: new Uint8Array([1]),
        mime: 'image/png',
      }),
    ).toBe(false);
    expect(isMapReadBackgroundResult({ status: 'ok' })).toBe(false);
    expect(isMapReadBackgroundResult({ status: 'invalid' })).toBe(false);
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
        reason: 'MAP_GEOJSON_GEOMETRY_COLLECTION',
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
        flattened: 1,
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
        fileName: 'costa.geojson',
        layerId: 'places',
        features: [],
      }),
    ).toBe(false);
    expect(
      isMapImportGeoJsonResult({
        status: 'imported',
        fileName: '../costa.geojson',
        layerId: 'places',
        flattened: 0,
        features: [],
      }),
    ).toBe(false);
  });
});
