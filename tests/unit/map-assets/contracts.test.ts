import { describe, expect, it } from 'vitest';

import {
  MAP_ASSET_CATEGORIES,
  MAP_ASSET_PIVOT_MAX,
  MAP_ASSET_PIVOT_MIN,
  isMapAssetCategory,
  isMapAssetDeleteResult,
  isMapAssetImageMetadata,
  isMapAssetImportResult,
  isMapAssetList,
  isMapAssetPivot,
  isMapAssetSummary,
  isMapAssetUpdateResult,
  type MapAssetDeleteResult,
  type MapAssetImageMetadata,
  type MapAssetImportResult,
  type MapAssetSummary,
  type MapAssetUpdateResult,
  type WorldCraftMapAssetsApi,
} from '@/shared/contracts/map-assets';
import { ipcOk } from '@/shared/contracts/result';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const ASSET_ID = '01900000-0000-7000-8000-000000000002';
const OTHER_ASSET_ID = '01900000-0000-7000-8000-000000000003';
const THUMBNAIL_ASSET_ID = '01900000-0000-7000-8000-000000000004';

const VALID_IMAGE: MapAssetImageMetadata = {
  width: 512,
  height: 256,
  mimeType: 'image/png',
  byteSize: 2048,
};

function makeSummary(
  overrides: Partial<MapAssetSummary> = {},
): MapAssetSummary {
  return {
    id: ASSET_ID,
    worldId: WORLD_ID,
    name: 'Faro costero',
    category: 'stamp',
    pivot: { x: 0.5, y: 0.5 },
    thumbnailAssetId: THUMBNAIL_ASSET_ID,
    image: VALID_IMAGE,
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_001,
    ...overrides,
  };
}

describe('isMapAssetCategory', () => {
  it('acepta las categorías del catálogo cerrado', () => {
    expect(MAP_ASSET_CATEGORIES).toEqual(['stamp', 'texture', 'symbol']);

    for (const category of MAP_ASSET_CATEGORIES) {
      expect(isMapAssetCategory(category)).toBe(true);
    }
  });

  it('rechaza categorías desconocidas o valores que no son texto', () => {
    expect(isMapAssetCategory('other')).toBe(false);
    expect(isMapAssetCategory('')).toBe(false);
    expect(isMapAssetCategory(null)).toBe(false);
    expect(isMapAssetCategory(1)).toBe(false);
  });
});

describe('isMapAssetPivot', () => {
  it('acepta los bordes exactos 0 y 1 y valores intermedios', () => {
    expect(MAP_ASSET_PIVOT_MIN).toBe(0);
    expect(MAP_ASSET_PIVOT_MAX).toBe(1);
    expect(isMapAssetPivot({ x: 0, y: 0 })).toBe(true);
    expect(isMapAssetPivot({ x: 1, y: 1 })).toBe(true);
    expect(isMapAssetPivot({ x: 0, y: 1 })).toBe(true);
    expect(isMapAssetPivot({ x: 1, y: 0 })).toBe(true);
    expect(isMapAssetPivot({ x: 0.25, y: 0.75 })).toBe(true);
  });

  it('rechaza valores fuera de rango, no finitos o de otro tipo', () => {
    expect(isMapAssetPivot({ x: -0.01, y: 0.5 })).toBe(false);
    expect(isMapAssetPivot({ x: 0.5, y: -0.01 })).toBe(false);
    expect(isMapAssetPivot({ x: 1.01, y: 0.5 })).toBe(false);
    expect(isMapAssetPivot({ x: 0.5, y: 1.01 })).toBe(false);
    expect(isMapAssetPivot({ x: Number.NaN, y: 0.5 })).toBe(false);
    expect(isMapAssetPivot({ x: 0.5, y: Number.NaN })).toBe(false);
    expect(isMapAssetPivot({ x: Number.POSITIVE_INFINITY, y: 0.5 })).toBe(
      false,
    );
    expect(isMapAssetPivot({ x: 0.5, y: Number.NEGATIVE_INFINITY })).toBe(
      false,
    );
    expect(isMapAssetPivot({ x: '0.5', y: 0.5 })).toBe(false);
    expect(isMapAssetPivot({ x: 0.5, y: '0.5' })).toBe(false);
    expect(isMapAssetPivot('0.5')).toBe(false);
    expect(isMapAssetPivot({ x: 0.5 })).toBe(false);
    expect(isMapAssetPivot({ y: 0.5 })).toBe(false);
    expect(isMapAssetPivot(null)).toBe(false);
    expect(isMapAssetPivot([0.5, 0.5])).toBe(false);
  });
});

describe('isMapAssetImageMetadata', () => {
  it('acepta dimensiones y tamaño enteros positivos con mimeType no vacío', () => {
    expect(isMapAssetImageMetadata(VALID_IMAGE)).toBe(true);
    expect(
      isMapAssetImageMetadata({
        ...VALID_IMAGE,
        width: 1,
        height: 1,
        byteSize: 1,
      }),
    ).toBe(true);
  });

  it('rechaza ceros, negativos, decimales y mimeType vacío', () => {
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, width: 0 })).toBe(false);
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, height: 0 })).toBe(false);
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, byteSize: 0 })).toBe(
      false,
    );
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, width: -1 })).toBe(false);
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, height: -1 })).toBe(false);
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, byteSize: -1 })).toBe(
      false,
    );
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, width: 12.5 })).toBe(
      false,
    );
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, height: 0.5 })).toBe(
      false,
    );
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, byteSize: 1.5 })).toBe(
      false,
    );
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, width: Number.NaN })).toBe(
      false,
    );
    expect(
      isMapAssetImageMetadata({
        ...VALID_IMAGE,
        width: Number.POSITIVE_INFINITY,
      }),
    ).toBe(false);
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, mimeType: '' })).toBe(
      false,
    );
    expect(isMapAssetImageMetadata({ ...VALID_IMAGE, mimeType: 7 })).toBe(
      false,
    );
  });

  it('rechaza campos faltantes o valores que no son objetos', () => {
    expect(
      isMapAssetImageMetadata({ width: 10, height: 10, mimeType: 'image/png' }),
    ).toBe(false);
    expect(
      isMapAssetImageMetadata({
        width: 10,
        mimeType: 'image/png',
        byteSize: 10,
      }),
    ).toBe(false);
    expect(isMapAssetImageMetadata(null)).toBe(false);
    expect(isMapAssetImageMetadata('image/png')).toBe(false);
  });
});

describe('isMapAssetSummary', () => {
  it('acepta un resumen válido con y sin miniatura', () => {
    const summary = makeSummary();

    expect(isMapAssetSummary(summary)).toBe(true);
    expect(isMapAssetSummary({ ...summary, thumbnailAssetId: null })).toBe(
      true,
    );
    expect(isMapAssetSummary({ ...summary, category: 'texture' })).toBe(true);
  });

  it('rechaza categoría desconocida y punto de anclaje fuera de rango', () => {
    expect(isMapAssetSummary({ ...makeSummary(), category: 'other' })).toBe(
      false,
    );
    expect(
      isMapAssetSummary({ ...makeSummary(), pivot: { x: -0.01, y: 0.5 } }),
    ).toBe(false);
    expect(
      isMapAssetSummary({ ...makeSummary(), pivot: { x: 0.5, y: 1.01 } }),
    ).toBe(false);
  });

  it('rechaza timestamps no finitos o negativos', () => {
    expect(isMapAssetSummary({ ...makeSummary(), createdAt: Number.NaN })).toBe(
      false,
    );
    expect(
      isMapAssetSummary({
        ...makeSummary(),
        updatedAt: Number.POSITIVE_INFINITY,
      }),
    ).toBe(false);
    expect(isMapAssetSummary({ ...makeSummary(), createdAt: -1 })).toBe(false);
    expect(isMapAssetSummary({ ...makeSummary(), updatedAt: -0.5 })).toBe(
      false,
    );
  });

  it('rechaza metadatos de imagen inválidos', () => {
    expect(
      isMapAssetSummary({
        ...makeSummary(),
        image: { ...VALID_IMAGE, width: 0 },
      }),
    ).toBe(false);
    expect(
      isMapAssetSummary({
        ...makeSummary(),
        image: { ...VALID_IMAGE, mimeType: '' },
      }),
    ).toBe(false);
  });

  it('rechaza campos faltantes o mal tipados', () => {
    expect(isMapAssetSummary({ ...makeSummary(), id: 7 })).toBe(false);
    expect(isMapAssetSummary({ ...makeSummary(), worldId: null })).toBe(false);
    expect(isMapAssetSummary({ ...makeSummary(), name: 42 })).toBe(false);
    expect(isMapAssetSummary({ ...makeSummary(), thumbnailAssetId: 42 })).toBe(
      false,
    );
    expect(isMapAssetSummary({ ...makeSummary(), image: undefined })).toBe(
      false,
    );
    expect(isMapAssetSummary({ ...makeSummary(), pivot: undefined })).toBe(
      false,
    );
    expect(isMapAssetSummary({ id: ASSET_ID, worldId: WORLD_ID })).toBe(false);
    expect(isMapAssetSummary(null)).toBe(false);
    expect(isMapAssetSummary([])).toBe(false);
  });
});

describe('isMapAssetList', () => {
  it('acepta la lista vacía y listas de resúmenes válidos', () => {
    expect(isMapAssetList([])).toBe(true);
    expect(
      isMapAssetList([makeSummary(), makeSummary({ id: OTHER_ASSET_ID })]),
    ).toBe(true);
  });

  it('rechaza una lista con un elemento inválido y valores que no son listas', () => {
    expect(
      isMapAssetList([makeSummary(), { ...makeSummary(), category: 'other' }]),
    ).toBe(false);
    expect(isMapAssetList([null])).toBe(false);
    expect(isMapAssetList(null)).toBe(false);
    expect(isMapAssetList({ items: [] })).toBe(false);
    expect(isMapAssetList(makeSummary())).toBe(false);
  });
});

describe('isMapAssetImportResult', () => {
  it('acepta la importación con asset y la cancelación', () => {
    expect(
      isMapAssetImportResult({ status: 'imported', asset: makeSummary() }),
    ).toBe(true);
    expect(isMapAssetImportResult({ status: 'cancelled' })).toBe(true);
  });

  it('rechaza imported sin asset válido y estados desconocidos', () => {
    expect(isMapAssetImportResult({ status: 'imported' })).toBe(false);
    expect(
      isMapAssetImportResult({
        status: 'imported',
        asset: { ...makeSummary(), category: 'other' },
      }),
    ).toBe(false);
    expect(
      isMapAssetImportResult({ status: 'updated', asset: makeSummary() }),
    ).toBe(false);
    expect(isMapAssetImportResult({ status: 'other' })).toBe(false);
    expect(isMapAssetImportResult({})).toBe(false);
    expect(isMapAssetImportResult(null)).toBe(false);
    expect(isMapAssetImportResult('cancelled')).toBe(false);
  });
});

describe('isMapAssetUpdateResult', () => {
  it('acepta la actualización con asset y el no encontrado', () => {
    expect(
      isMapAssetUpdateResult({ status: 'updated', asset: makeSummary() }),
    ).toBe(true);
    expect(isMapAssetUpdateResult({ status: 'not-found' })).toBe(true);
  });

  it('rechaza updated con asset inválido y estados desconocidos', () => {
    expect(isMapAssetUpdateResult({ status: 'updated' })).toBe(false);
    expect(
      isMapAssetUpdateResult({
        status: 'updated',
        asset: { ...makeSummary(), pivot: { x: 2, y: 0 } },
      }),
    ).toBe(false);
    expect(
      isMapAssetUpdateResult({ status: 'imported', asset: makeSummary() }),
    ).toBe(false);
    expect(isMapAssetUpdateResult({ status: 'deleted' })).toBe(false);
    expect(isMapAssetUpdateResult(null)).toBe(false);
  });
});

describe('isMapAssetDeleteResult', () => {
  it('acepta el borrado y el no encontrado', () => {
    expect(isMapAssetDeleteResult({ status: 'deleted' })).toBe(true);
    expect(isMapAssetDeleteResult({ status: 'not-found' })).toBe(true);
  });

  it('rechaza otros estados y formas incompletas', () => {
    expect(isMapAssetDeleteResult({ status: 'updated' })).toBe(false);
    expect(isMapAssetDeleteResult({ status: 'cancelled' })).toBe(false);
    expect(isMapAssetDeleteResult({ status: '' })).toBe(false);
    expect(isMapAssetDeleteResult({})).toBe(false);
    expect(isMapAssetDeleteResult('deleted')).toBe(false);
    expect(isMapAssetDeleteResult(null)).toBe(false);
  });
});

describe('WorldCraftMapAssetsApi', () => {
  it('implementa listar, importar, actualizar y borrar con las firmas del contrato', async () => {
    const api: WorldCraftMapAssetsApi = {
      list: async (worldId) => ipcOk([makeSummary({ worldId })]),
      import: async (input) =>
        ipcOk<MapAssetImportResult>({
          status: 'imported',
          asset: makeSummary({
            worldId: input.worldId,
            category: input.category,
          }),
        }),
      update: async (input) =>
        ipcOk<MapAssetUpdateResult>(
          input.id === OTHER_ASSET_ID
            ? { status: 'not-found' }
            : {
                status: 'updated',
                asset: makeSummary({
                  id: input.id,
                  worldId: input.worldId,
                }),
              },
        ),
      delete: async (input) =>
        ipcOk<MapAssetDeleteResult>(
          input.id === ASSET_ID
            ? { status: 'deleted' }
            : { status: 'not-found' },
        ),
    };

    const listed = await api.list(WORLD_ID);

    expect(listed).toEqual(ipcOk([makeSummary()]));

    const imported = await api.import({
      worldId: WORLD_ID,
      category: 'symbol',
    });

    expect(imported.ok && imported.data.status).toBe('imported');

    const updated = await api.update({
      worldId: WORLD_ID,
      id: ASSET_ID,
      name: 'Faro norte',
      pivot: { x: 0, y: 1 },
    });

    expect(updated.ok && updated.data.status).toBe('updated');

    const missing = await api.update({ worldId: WORLD_ID, id: OTHER_ASSET_ID });

    expect(missing).toEqual(ipcOk({ status: 'not-found' }));

    const deleted = await api.delete({ worldId: WORLD_ID, id: ASSET_ID });

    expect(deleted).toEqual(ipcOk({ status: 'deleted' }));

    const notDeleted = await api.delete({
      worldId: WORLD_ID,
      id: OTHER_ASSET_ID,
    });

    expect(notDeleted).toEqual(ipcOk({ status: 'not-found' }));
  });
});
