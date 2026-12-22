import { describe, expect, it } from 'vitest';

import {
  isMapConvertResult,
  isMapDetail,
  isMapDocument,
  isMapExportResult,
  isMapImportBackgroundResult,
  isMapImportGeoJsonResult,
  isMapPage,
  isMapReadBackgroundResult,
  isMapSummary,
  isMapThumbnailResult,
  type MapCreateInput,
  type MapDetail,
} from '@/shared/contracts/maps';
import { createEmptyMapDocument } from '@/shared/maps/document';
import {
  createEmptyMapDocumentV4,
  MAP_DOCUMENT_V4_CANVAS_LIMITS,
  MAP_DOCUMENT_V4_CANVAS_PRESETS,
  MAP_DOCUMENT_V4_LAYER_IDS,
  type MapV4Operation,
} from '@/shared/maps/document-v4';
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
  it('transporta preset o dimensiones y base en la creación', () => {
    const withPreset: MapCreateInput = {
      worldId: WORLD_ID,
      name: 'Mapa',
      documentVersion: 4,
      canvas: { preset: '2048x1152' },
      base: 'sea',
    };
    const withDimensions: MapCreateInput = {
      worldId: WORLD_ID,
      name: 'Mapa',
      documentVersion: 4,
      canvas: { width: 1_024, height: 576 },
      base: 'land',
    };

    expect(withPreset.canvas).toEqual({ preset: '2048x1152' });
    expect(withDimensions.canvas).toEqual({ width: 1_024, height: 576 });
  });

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

  it('acepta un detalle con documento v4 y rechaza v1, v2 y v5', () => {
    const detail = makeDetail();
    const brush = {
      kind: 'brush' as const,
      id: 'brush-1',
      layerId: 'terrain' as const,
      seed: 42,
      points: [{ x: 100, y: 100 }],
      size: 24,
      opacity: 0.8,
      roughness: 0.3,
      density: 0.5,
      color: '#aabbcc',
      variant: 2,
    };
    const v4 = createEmptyMapDocumentV4({ operations: [brush] });

    expect(isMapDocument(createEmptyMapDocument())).toBe(true);
    expect(isMapDocument(v4)).toBe(true);
    expect(isMapDetail({ ...detail, document: v4 })).toBe(true);

    expect(isMapDocument({ ...v4, version: 5 })).toBe(false);
    expect(
      isMapDocument({ ...v4, canvas: { ...v4.canvas, width: 4_096 } }),
    ).toBe(false);
    expect(
      isMapDocument({
        ...v4,
        operations: [{ ...brush, kind: 'unknown' }],
      }),
    ).toBe(false);
    expect(isMapDocument({ ...createEmptyMapDocument(), version: 2 })).toBe(
      false,
    );
    expect(isMapDetail({ ...detail, document: { ...v4, version: 5 } })).toBe(
      false,
    );
    expect(
      isMapDetail({
        ...detail,
        document: { ...v4, canvas: { ...v4.canvas, width: 4_096 } },
      }),
    ).toBe(false);
  });

  it('acepta un canvas v4 dentro de los límites y rechaza fuera de rango', () => {
    const base = createEmptyMapDocumentV4();
    const limits = MAP_DOCUMENT_V4_CANVAS_LIMITS;
    const withSize = (width: number, height: number): unknown => ({
      ...base,
      canvas: { ...base.canvas, width, height },
    });

    // Presets y límites vienen de `document-v4`: si la copia del preload
    // divergiera, alguna de estas guardas fallaría.
    for (const preset of MAP_DOCUMENT_V4_CANVAS_PRESETS) {
      expect(isMapDocument(withSize(preset.width, preset.height))).toBe(true);
    }

    expect(isMapDocument(withSize(limits.minWidth, limits.minHeight))).toBe(
      true,
    );
    expect(isMapDocument(withSize(limits.maxWidth, limits.maxHeight))).toBe(
      true,
    );
    expect(isMapDocument(withSize(limits.minWidth - 1, 576))).toBe(false);
    expect(isMapDocument(withSize(limits.maxWidth + 1, 576))).toBe(false);
    expect(isMapDocument(withSize(576, limits.minHeight - 1))).toBe(false);
    expect(isMapDocument(withSize(576, limits.maxHeight + 1))).toBe(false);
    expect(isMapDocument(withSize(1_024.5, 576))).toBe(false);
  });

  it('acepta una permutación de capas v4 y rechaza duplicadas, omitidas o desconocidas', () => {
    const operations: readonly MapV4Operation[] = [
      {
        kind: 'brush',
        id: 'brush-1',
        layerId: 'terrain',
        seed: 1,
        points: [{ x: 1, y: 1 }],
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
        seed: 2,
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
        seed: 3,
        points: [{ x: 1, y: 1 }],
        width: 6,
        color: '#8c6d2f',
        rank: 'primary',
      },
      {
        kind: 'label',
        id: 'label-1',
        layerId: 'annotations',
        seed: 4,
        text: 'Puerto',
        x: 400,
        y: 300,
        size: 20,
        color: '#222723',
        role: 'label',
        halo: '#fbfaf7',
      },
    ];
    const layers = MAP_DOCUMENT_V4_LAYER_IDS.map((id) => ({
      id,
      visible: true,
      locked: false,
      opacity: 1,
    }));
    const document = createEmptyMapDocumentV4({ layers, operations });

    // Las capas se construyen con las constantes reales de `document-v4`: si la
    // lista duplicada del preload divergiera, esta guarda rechazaría el
    // documento y el test fallaría.
    expect(isMapDocument(document)).toBe(true);
    expect(isMapDetail({ ...makeDetail(), document })).toBe(true);

    const [firstId, secondId, ...restIds] = MAP_DOCUMENT_V4_LAYER_IDS;
    const swapped = [secondId, firstId, ...restIds].map((id) => ({
      id,
      visible: true,
      locked: false,
      opacity: 1,
    }));

    expect(isMapDocument({ ...document, layers: swapped })).toBe(true);

    const duplicated = [firstId, firstId, ...restIds].map((id) => ({
      id,
      visible: true,
      locked: false,
      opacity: 1,
    }));

    expect(isMapDocument({ ...document, layers: duplicated })).toBe(false);
    expect(
      isMapDocument({ ...document, layers: document.layers.slice(0, 5) }),
    ).toBe(false);
    expect(
      isMapDocument({
        ...document,
        layers: document.layers.map((layer, index) =>
          index === 0 ? { ...layer, id: 'buildings' } : layer,
        ),
      }),
    ).toBe(false);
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

  it('valida el resultado de convertir', () => {
    expect(isMapConvertResult({ status: 'created', map: makeDetail() })).toBe(
      true,
    );
    expect(isMapConvertResult({ status: 'name-taken' })).toBe(true);
    expect(isMapConvertResult({ status: 'not-found' })).toBe(true);
    expect(isMapConvertResult({ status: 'document-invalid' })).toBe(true);

    expect(isMapConvertResult(null)).toBe(false);
    expect(isMapConvertResult({})).toBe(false);
    expect(isMapConvertResult({ status: 'otro' })).toBe(false);
    expect(isMapConvertResult({ status: 'created' })).toBe(false);
    expect(isMapConvertResult({ status: 'created', map: {} })).toBe(false);
    expect(isMapConvertResult({ status: 'saved', map: makeDetail() })).toBe(
      false,
    );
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
