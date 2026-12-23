import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren, ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import {
  RASTER_BRUSH_PRESET,
  RASTER_SMOOTH_BRUSH_OPACITY,
  RASTER_SMOOTH_BRUSH_SIZE,
  useRasterEditor,
  type RasterAreaBrushConfig,
  type RasterEditorController,
  type RasterStrokeMode,
} from '@/renderer/hooks/use-raster-editor';
import type { MapAutosaveSnapshot } from '@/renderer/maps/editor/autosave';
import { exportRasterMapThumbnail } from '@/renderer/raster/export-png';
import type { MapDetail } from '@/shared/contracts/maps';
import {
  MAP_DOCUMENT_V4_CANVAS_PRESET,
  MAP_DOCUMENT_V4_LIMITS,
  MAP_DOCUMENT_V4_LAYER_IDS,
  createDefaultMapV4Layers,
  createEmptyMapDocumentV4,
  type MapDocumentV4,
  type MapV4BrushOperation,
  type MapV4LayerId,
  type MapV4PathOperation,
  type MapV4Point,
  type MapV4StampOperation,
} from '@/shared/maps/document-v4';
import {
  MAP_V4_BRUSH_MAX_DABS,
  hashMapString,
  mapBrushDabs,
} from '@/shared/maps/deterministic';
import { scatterMapV4Stamps } from '@/shared/maps/scatter-v4';
import { createDefaultMapStyle } from '@/shared/maps/style';

const BASE_DOCUMENT = createEmptyMapDocumentV4();

vi.mock('@/renderer/raster/export-png', () => ({
  exportRasterMapThumbnail: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(exportRasterMapThumbnail).mockReset();
  vi.mocked(exportRasterMapThumbnail).mockResolvedValue({
    status: 'ready',
    content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  });
});

/** Documento válido con trazos sintéticos para situar el consumo de cuotas. */
function documentWithBrushOperations(count: number): MapDocumentV4 {
  const operations: MapV4BrushOperation[] = Array.from(
    { length: count },
    (_, index) => ({
      kind: 'brush',
      id: `brush-${index}`,
      layerId: 'terrain',
      seed: index,
      points: [
        {
          x: index % MAP_DOCUMENT_V4_CANVAS_PRESET.width,
          y: index % MAP_DOCUMENT_V4_CANVAS_PRESET.height,
        },
      ],
      ...RASTER_BRUSH_PRESET,
    }),
  );

  return createEmptyMapDocumentV4({ operations });
}

/** Documento válido con sellos sintéticos para situar la cuota de sellos. */
function documentWithStampOperations(count: number): MapDocumentV4 {
  const operations: MapV4StampOperation[] = Array.from(
    { length: count },
    (_, index) => ({
      kind: 'stamp',
      id: `stamp-${index}`,
      layerId: 'vegetation',
      seed: index,
      stamp: 'forest',
      x: index % MAP_DOCUMENT_V4_CANVAS_PRESET.width,
      y: index % MAP_DOCUMENT_V4_CANVAS_PRESET.height,
      size: 64,
      rotation: 0,
      variant: 0,
    }),
  );

  return createEmptyMapDocumentV4({ operations });
}

/** Documento con muchos puntos por camino para agotar la cuota de bytes. */
function documentWithLongPaths(count: number): MapDocumentV4 {
  const points: MapV4Point[] = Array.from(
    { length: MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation },
    (_, index) => ({
      x: index % MAP_DOCUMENT_V4_CANVAS_PRESET.width,
      y: index % MAP_DOCUMENT_V4_CANVAS_PRESET.height,
    }),
  );
  const operations: MapV4PathOperation[] = Array.from(
    { length: count },
    (_, index) => ({
      kind: 'path',
      id: `path-${index}`,
      layerId: 'routes',
      seed: index,
      points,
      width: 4,
      color: '#2e5b45',
      rank: 'primary',
    }),
  );

  return createEmptyMapDocumentV4({ operations });
}

function wrapper({ children }: PropsWithChildren): ReactElement {
  return <I18nProvider locale="es">{children}</I18nProvider>;
}

function options(
  overrides: Record<string, unknown> = {},
): Parameters<typeof useRasterEditor>[0] {
  return {
    worldId: 'world-1',
    mapId: 'map-1',
    mapName: 'Costa raster',
    initialDocument: BASE_DOCUMENT,
    initialRevision: 1,
    style: createDefaultMapStyle(),
    ...overrides,
  };
}

function makeSavedDetail(revision: number): MapDetail {
  return {
    id: 'map-1',
    worldId: 'world-1',
    name: 'Costa raster',
    description: null,
    layerCount: 6,
    featureCount: 0,
    thumbnailAssetId: null,
    revision,
    createdAt: 1,
    updatedAt: 1,
    document: BASE_DOCUMENT,
    documentError: null,
    style: createDefaultMapStyle(),
    bounds: null,
  };
}

describe('hook del editor raster', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        maps: {
          save: vi.fn(async () => ({
            ok: true,
            data: { status: 'saved', map: makeSavedDetail(2) },
          })),
          get: vi.fn(async () => ({
            ok: true,
            data: makeSavedDetail(2),
          })),
          create: vi.fn(async () => ({
            ok: true,
            data: { status: 'created', map: makeSavedDetail(1) },
          })),
          setThumbnail: vi.fn(async () => ({
            ok: true,
            data: { status: 'saved', map: makeSavedDetail(2) },
          })),
        },
      },
    });
  });

  it('guarda con bounds nulo y solo anuncia cuando hay una escritura', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });
    // Sin cambios no hay escritura.
    expect(window.worldCraft.maps.save).not.toHaveBeenCalled();

    act(() => {
      result.current.actions.setMetersPerPixel(2);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });

    expect(window.worldCraft.maps.save).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(window.worldCraft.maps.save).mock.calls[0]?.[0],
    ).toMatchObject({
      bounds: null,
      baseRevision: 1,
      document: { canvas: { metersPerPixel: 2 } },
    });
    expect(result.current.state.announcement).toBe('Cambios guardados.');
  });

  it('bloquea el cierre de la ventana con cambios sin guardar', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setMetersPerPixel(2);
    });

    await waitFor(() => {
      expect(result.current.state.save.dirty).toBe(true);
    });

    const event = new Event('beforeunload', { cancelable: true });

    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('un conflicto no vuelve a escribir y la copia usa bounds nulo', async () => {
    window.worldCraft.maps.save = vi.fn(async () => ({
      ok: true,
      data: { status: 'conflict', revision: 5 },
    })) as never;

    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setMetersPerPixel(2);
    });

    let snapshot: MapAutosaveSnapshot | undefined;

    await act(async () => {
      snapshot = await result.current.actions.saveNow();
    });

    expect(snapshot).toMatchObject({ state: 'conflict', revision: 5 });
    expect(window.worldCraft.maps.save).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.actions.saveNow();
    });
    expect(window.worldCraft.maps.save).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.actions.saveAsCopy('Copia');
    });

    expect(window.worldCraft.maps.create).toHaveBeenCalledWith({
      worldId: 'world-1',
      name: 'Copia',
      documentVersion: 4,
    });
    expect(window.worldCraft.maps.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ bounds: null, baseRevision: 1 }),
    );
  });

  it('autoguarda tras el debounce y confirma la persistencia', async () => {
    vi.useFakeTimers();

    try {
      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        result.current.actions.setMetersPerPixel(2);
      });

      expect(window.worldCraft.maps.save).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_200);
      });

      expect(window.worldCraft.maps.save).toHaveBeenCalledTimes(1);
      expect(result.current.state.save.state).toBe('saved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('recarga tras conflicto y limpia la revisión local', async () => {
    window.worldCraft.maps.save = vi.fn(async () => ({
      ok: true,
      data: { status: 'conflict', revision: 7 },
    })) as never;

    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setMetersPerPixel(2);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });
    expect(result.current.state.conflictRevision).toBe(7);

    await act(async () => {
      await result.current.actions.reloadAfterConflict();
    });

    expect(result.current.state.conflictRevision).toBeNull();
    expect(result.current.state.save.revision).toBe(2);
    expect(result.current.state.document.canvas.metersPerPixel).toBe(1);
  });

  it('no duplica puntos de medida ni acepta puntos fuera del papel', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.toggleMeasure();
      result.current.actions.addMeasurePoint({ x: 10, y: 10 });
      result.current.actions.addMeasurePoint({ x: 10.4, y: 10.4 });
      result.current.actions.addMeasurePoint({ x: -5, y: 10 });
      result.current.actions.addMeasurePoint({ x: 2_100, y: 10 });
    });

    expect(result.current.state.measure.points).toEqual([{ x: 10, y: 10 }]);
  });

  it('empieza en terrain y selecciona cualquier capa sin tocar el documento', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    expect(result.current.state.activeLayerId).toBe('terrain');
    expect(result.current.state.activeLayerStatus).toBe('editable');

    const document = result.current.state.document;

    for (const layerId of MAP_DOCUMENT_V4_LAYER_IDS) {
      act(() => {
        result.current.actions.setActiveLayer(layerId);
      });

      expect(result.current.state.activeLayerId).toBe(layerId);
      expect(result.current.state.document).toBe(document);
      expect(result.current.state.save.dirty).toBe(false);
    }

    await act(async () => {
      await result.current.actions.saveNow();
    });

    expect(window.worldCraft.maps.save).not.toHaveBeenCalled();
  });

  it('deriva oculta, bloqueada y oculta y bloqueada sin perder la selección', () => {
    const layers = createDefaultMapV4Layers().map((layer) =>
      layer.id === 'water' ? { ...layer, visible: false } : layer,
    );
    const document = createEmptyMapDocumentV4({ layers });
    const { result } = renderHook(
      () => useRasterEditor(options({ initialDocument: document })),
      { wrapper },
    );

    act(() => {
      result.current.actions.setActiveLayer('water');
    });
    expect(result.current.state.activeLayerStatus).toBe('hidden');

    act(() => {
      result.current.actions.setLayerLocked('water', true);
    });
    expect(result.current.state.activeLayerId).toBe('water');
    expect(result.current.state.activeLayerStatus).toBe('hidden-locked');

    act(() => {
      result.current.actions.setLayerVisible('water', true);
    });
    expect(result.current.state.activeLayerId).toBe('water');
    expect(result.current.state.activeLayerStatus).toBe('locked');

    act(() => {
      result.current.actions.setLayerLocked('water', false);
    });
    expect(result.current.state.activeLayerId).toBe('water');
    expect(result.current.state.activeLayerStatus).toBe('editable');
  });

  it('no adopta un documento nuevo mientras hay cambios locales', async () => {
    const next = createEmptyMapDocumentV4({
      canvas: { metersPerPixel: 9 },
    });
    const { result, rerender } = renderHook(
      (initialDocument) => useRasterEditor(options({ initialDocument })),
      { wrapper, initialProps: BASE_DOCUMENT },
    );

    act(() => {
      result.current.actions.setMetersPerPixel(2);
    });

    rerender(next);

    expect(result.current.state.document.canvas.metersPerPixel).toBe(2);
  });
});

describe('trazo de pincel', () => {
  function documentWithTerrain(
    terrain: Partial<{ visible: boolean; locked: boolean }>,
  ) {
    return createEmptyMapDocumentV4({
      layers: createDefaultMapV4Layers().map((layer) =>
        layer.id === 'terrain' ? { ...layer, ...terrain } : layer,
      ),
    });
  }

  it('confirma una única operación brush con el preset y puntos normalizados', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const initialDocument = result.current.state.document;

    act(() => {
      result.current.actions.beginStroke({ x: 10.12345, y: 20.67891 });
    });
    act(() => {
      result.current.actions.addStrokePoint({ x: 30.9999, y: 40.0004 });
    });

    expect(result.current.state.stroke.active).toBe(true);
    expect(result.current.state.stroke.layerId).toBe('terrain');
    // El gesto no modifica el documento ni ensucia el guardado.
    expect(result.current.state.document).toBe(initialDocument);
    expect(result.current.state.save.dirty).toBe(false);

    act(() => {
      result.current.actions.commitStroke();
    });

    expect(result.current.state.stroke.active).toBe(false);

    const operations = result.current.state.document.operations;

    expect(operations).toHaveLength(1);

    const operation = operations[0];

    if (operation === undefined || operation.kind !== 'brush') {
      throw new Error('La operación confirmada no es un trazo de pincel.');
    }

    expect(operation).toMatchObject({
      kind: 'brush',
      layerId: 'terrain',
      ...RASTER_BRUSH_PRESET,
    });
    expect(operation.points).toEqual([
      { x: 10.123, y: 20.679 },
      { x: 31, y: 40 },
    ]);
    expect(operation.seed).toBe(hashMapString(operation.id));

    await waitFor(() => {
      expect(result.current.state.save.dirty).toBe(true);
    });
  });

  it('no inicia trazo con terrain oculto ni bloqueado', () => {
    const hidden = renderHook(
      () =>
        useRasterEditor(
          options({ initialDocument: documentWithTerrain({ visible: false }) }),
        ),
      { wrapper },
    );

    act(() => {
      hidden.result.current.actions.beginStroke({ x: 10, y: 10 });
    });
    expect(hidden.result.current.state.stroke.active).toBe(false);
    hidden.unmount();

    const locked = renderHook(
      () =>
        useRasterEditor(
          options({ initialDocument: documentWithTerrain({ locked: true }) }),
        ),
      { wrapper },
    );

    act(() => {
      locked.result.current.actions.beginStroke({ x: 10, y: 10 });
    });
    expect(locked.result.current.state.stroke.active).toBe(false);
    locked.unmount();
  });

  it('no inicia trazo en una capa que no admite pincel', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setActiveLayer('relief');
    });
    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
    });

    expect(result.current.state.stroke.active).toBe(false);
  });

  it('permite pintar y deshacer en un paso sobre una capa con opacidad cero', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setLayerOpacity('terrain', 0);
    });
    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
      result.current.actions.addStrokePoint({ x: 40, y: 50 });
      result.current.actions.commitStroke();
    });

    const operations = result.current.state.document.operations;

    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({ kind: 'brush', layerId: 'terrain' });
    expect(result.current.state.canUndo).toBe(true);

    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.document.operations).toHaveLength(0);
  });

  it('no confirma si la capa capturada se bloquea u oculta durante el gesto', () => {
    const locked = renderHook(() => useRasterEditor(options()), { wrapper });

    act(() => {
      locked.result.current.actions.beginStroke({ x: 10, y: 10 });
    });
    act(() => {
      locked.result.current.actions.setLayerLocked('terrain', true);
    });
    act(() => {
      locked.result.current.actions.commitStroke();
    });

    expect(locked.result.current.state.stroke.active).toBe(false);
    expect(locked.result.current.state.document.operations).toHaveLength(0);
    locked.unmount();

    const hidden = renderHook(() => useRasterEditor(options()), { wrapper });

    act(() => {
      hidden.result.current.actions.beginStroke({ x: 10, y: 10 });
    });
    act(() => {
      hidden.result.current.actions.setLayerVisible('terrain', false);
    });
    act(() => {
      hidden.result.current.actions.commitStroke();
    });

    expect(hidden.result.current.state.stroke.active).toBe(false);
    expect(hidden.result.current.state.document.operations).toHaveLength(0);
    hidden.unmount();
  });

  it('guarda en la capa capturada aunque cambie la capa activa', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.beginStroke({ x: 12, y: 14 });
    });
    act(() => {
      result.current.actions.setActiveLayer('water');
    });
    act(() => {
      result.current.actions.commitStroke();
    });

    const operation = result.current.state.document.operations[0];

    if (operation === undefined || operation.kind !== 'brush') {
      throw new Error('La operación confirmada no es un trazo de pincel.');
    }

    expect(operation.layerId).toBe('terrain');
    expect(result.current.state.activeLayerId).toBe('water');
  });

  it(
    'rechaza puntos inválidos y no añade más allá del máximo por operación',
    () => {
      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        result.current.actions.beginStroke({ x: -1, y: 10 });
      });
      expect(result.current.state.stroke.active).toBe(false);

      act(() => {
        result.current.actions.beginStroke({ x: Number.NaN, y: 10 });
      });
      expect(result.current.state.stroke.active).toBe(false);

      act(() => {
        result.current.actions.beginStroke({ x: 1, y: 1 });
      });
      act(() => {
        result.current.actions.addStrokePoint({ x: 2_100, y: 10 });
      });
      act(() => {
        result.current.actions.addStrokePoint({
          x: Number.POSITIVE_INFINITY,
          y: 10,
        });
      });

      expect(result.current.state.stroke.points).toEqual([{ x: 1, y: 1 }]);

      act(() => {
        for (
          let index = 1;
          index <= MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation;
          index += 1
        ) {
          result.current.actions.addStrokePoint({
            x: index % MAP_DOCUMENT_V4_CANVAS_PRESET.width,
            y: Math.floor(index / MAP_DOCUMENT_V4_CANVAS_PRESET.width),
          });
        }
      });

      expect(result.current.state.stroke.points).toHaveLength(
        MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation,
      );

      act(() => {
        result.current.actions.commitStroke();
      });

      const operation = result.current.state.document.operations[0];

      if (operation === undefined || operation.kind !== 'brush') {
        throw new Error('La operación confirmada no es un trazo de pincel.');
      }

      expect(operation.points).toHaveLength(
        MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation,
      );
    },
    // El bucle encadena 4 096 actualizaciones de estado del trazo.
    30_000,
  );

  it('addStrokePoints filtra inválidos y preserva el orden en una sola actualización', () => {
    let renders = 0;
    const { result } = renderHook(
      () => {
        renders += 1;

        return useRasterEditor(options());
      },
      { wrapper },
    );

    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
    });

    const rendersBefore = renders;

    act(() => {
      result.current.actions.addStrokePoints([
        { x: Number.NaN, y: 20 },
        { x: -1, y: 20 },
        { x: 30, y: 40 },
        { x: 2_100, y: 40 },
        { x: 50, y: Number.POSITIVE_INFINITY },
        { x: 60, y: 70 },
      ]);
    });

    expect(result.current.state.stroke.points).toEqual([
      { x: 10, y: 10 },
      { x: 30, y: 40 },
      { x: 60, y: 70 },
    ]);
    // Un lote válido produce un único render, no uno por muestra.
    expect(renders - rendersBefore).toBe(1);
  });

  it('addStrokePoints deduplica contra el último punto aceptado y dentro del lote', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
    });
    act(() => {
      result.current.actions.addStrokePoints([
        // A menos de 0,5 px del punto inicial: descartado.
        { x: 10.2, y: 10.2 },
        // A exactamente 0,5 px del inicial: aceptado.
        { x: 10.5, y: 10 },
        // A menos de 0,5 px del anterior aceptado: descartado.
        { x: 10.7, y: 10 },
        { x: 30, y: 40 },
        { x: 30.1, y: 40.1 },
        { x: 60, y: 70 },
      ]);
    });

    expect(result.current.state.stroke.points).toEqual([
      { x: 10, y: 10 },
      { x: 10.5, y: 10 },
      { x: 30, y: 40 },
      { x: 60, y: 70 },
    ]);

    act(() => {
      result.current.actions.addStrokePoints([
        // La deduplicación también cruza el límite entre lotes.
        { x: 60.2, y: 70.2 },
        { x: 90, y: 100 },
      ]);
    });

    expect(result.current.state.stroke.points).toEqual([
      { x: 10, y: 10 },
      { x: 10.5, y: 10 },
      { x: 30, y: 40 },
      { x: 60, y: 70 },
      { x: 90, y: 100 },
    ]);
  });

  it('addStrokePoints respeta el máximo por operación en un solo lote', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const max = MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation;

    act(() => {
      result.current.actions.beginStroke({ x: 0, y: 0 });
    });

    const batch: { x: number; y: number }[] = [];

    for (let index = 1; index <= max + 10; index += 1) {
      batch.push({
        x: index % MAP_DOCUMENT_V4_CANVAS_PRESET.width,
        y: Math.floor(index / MAP_DOCUMENT_V4_CANVAS_PRESET.width),
      });
    }

    act(() => {
      result.current.actions.addStrokePoints(batch);
    });

    expect(result.current.state.stroke.points).toHaveLength(max);

    const strokeAfterLimit = result.current.state.stroke;

    act(() => {
      result.current.actions.addStrokePoints([{ x: 500, y: 500 }]);
    });

    // Con el límite alcanzado no se publica ningún estado nuevo.
    expect(result.current.state.stroke).toBe(strokeAfterLimit);
  });

  it('addStrokePoints no publica estado sin trazo activo, con lote vacío o sin puntos válidos', () => {
    let renders = 0;
    const { result } = renderHook(
      () => {
        renders += 1;

        return useRasterEditor(options());
      },
      { wrapper },
    );

    const rendersBefore = renders;

    act(() => {
      result.current.actions.addStrokePoints([{ x: 30, y: 40 }]);
    });

    expect(result.current.state.stroke.active).toBe(false);
    expect(result.current.state.stroke.points).toEqual([]);
    expect(renders).toBe(rendersBefore);

    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
    });

    const stroke = result.current.state.stroke;
    const rendersAfterBegin = renders;

    act(() => {
      result.current.actions.addStrokePoints([]);
      result.current.actions.addStrokePoints([
        { x: Number.NaN, y: 1 },
        { x: -3, y: 4 },
        { x: 10.2, y: 10.2 },
      ]);
    });

    expect(result.current.state.stroke).toBe(stroke);
    expect(renders).toBe(rendersAfterBegin);
  });

  it('addStrokePoints conserva la capa capturada aunque cambie la capa activa', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.beginStroke({ x: 12, y: 14 });
    });
    act(() => {
      result.current.actions.setActiveLayer('water');
    });
    act(() => {
      result.current.actions.addStrokePoints([
        { x: 40, y: 50 },
        { x: 80, y: 90 },
      ]);
    });

    expect(result.current.state.stroke.layerId).toBe('terrain');

    act(() => {
      result.current.actions.commitStroke();
    });

    const operation = result.current.state.document.operations[0];

    if (operation === undefined || operation.kind !== 'brush') {
      throw new Error('La operación confirmada no es un trazo de pincel.');
    }

    expect(operation.layerId).toBe('terrain');
    expect(operation.points).toEqual([
      { x: 12, y: 14 },
      { x: 40, y: 50 },
      { x: 80, y: 90 },
    ]);
  });

  it('addStrokePoints copia las muestras y no muta los objetos de entrada', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
    });

    // Congelados: cualquier mutación de la entrada lanzaría en modo estricto.
    const input = [
      Object.freeze({ x: 30, y: 40 }),
      Object.freeze({ x: 60, y: 70 }),
    ];

    act(() => {
      result.current.actions.addStrokePoints(input);
    });

    const points = result.current.state.stroke.points;

    expect(points).toEqual([
      { x: 10, y: 10 },
      { x: 30, y: 40 },
      { x: 60, y: 70 },
    ]);
    expect(points[1]).not.toBe(input[0]);
    expect(points[2]).not.toBe(input[1]);
    expect(input).toEqual([
      { x: 30, y: 40 },
      { x: 60, y: 70 },
    ]);
  });

  it('cancelStroke descarta el trazo sin tocar el documento ni ensuciar el guardado', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const document = result.current.state.document;

    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
      result.current.actions.addStrokePoint({ x: 40, y: 50 });
    });

    expect(result.current.state.stroke.active).toBe(true);

    act(() => {
      result.current.actions.cancelStroke();
    });

    expect(result.current.state.stroke).toEqual({
      active: false,
      layerId: null,
      mode: null,
      brush: null,
      points: [],
    });
    expect(result.current.state.document).toBe(document);
    expect(result.current.state.save.dirty).toBe(false);
  });
});

describe('commit del trazo en varios trozos', () => {
  /** Zigzag dentro del canvas que supera varias veces el presupuesto de un trozo. */
  const LONG_STROKE_POINTS: readonly MapV4Point[] = [
    { x: 1_000, y: 500 },
    { x: 10, y: 500 },
    { x: 1_000, y: 10 },
    { x: 10, y: 10 },
    { x: 1_000, y: 500 },
    { x: 10, y: 500 },
  ];

  /** Operaciones brush del documento en el orden en que se crearon. */
  function brushOperations(result: {
    current: RasterEditorController;
  }): MapV4BrushOperation[] {
    return result.current.state.document.operations.filter(
      (operation): operation is MapV4BrushOperation =>
        operation.kind === 'brush',
    );
  }

  it('no parte un trazo normal con el pincel por defecto', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
      result.current.actions.addStrokePoints([
        { x: 500, y: 300 },
        { x: 900, y: 100 },
      ]);
      result.current.actions.commitStroke();
    });

    expect(brushOperations(result)).toHaveLength(1);
  });

  it('parte un trazo largo con pincel pequeño en varias operaciones agrupadas en un paso de historial', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushSize(1);
    });
    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
      result.current.actions.addStrokePoints(LONG_STROKE_POINTS);
      result.current.actions.commitStroke();
    });

    const operations = brushOperations(result);

    expect(operations.length).toBeGreaterThan(1);

    // Todas las operaciones del gesto comparten la instantánea del pincel.
    for (const operation of operations) {
      expect(operation).toMatchObject({
        kind: 'brush',
        layerId: 'terrain',
        size: 1,
        opacity: RASTER_BRUSH_PRESET.opacity,
        roughness: RASTER_BRUSH_PRESET.roughness,
        density: RASTER_BRUSH_PRESET.density,
        color: RASTER_BRUSH_PRESET.color,
        variant: RASTER_BRUSH_PRESET.variant,
      });
      expect(operation.points.length).toBeLessThanOrEqual(
        MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation,
      );
    }

    // Los trozos consecutivos comparten el punto de corte.
    for (let index = 1; index < operations.length; index += 1) {
      const previous = operations[index - 1];
      const current = operations[index];

      if (previous === undefined || current === undefined) {
        throw new Error('operación inesperada fuera de rango');
      }

      expect(current.points[0]).toEqual(
        previous.points[previous.points.length - 1],
      );
    }

    // Cada operación respeta el tope de dabs y sus discos se solapan.
    for (const operation of operations) {
      const dabs = mapBrushDabs(operation);
      const radius = operation.size / 2;

      expect(dabs.length).toBeLessThanOrEqual(MAP_V4_BRUSH_MAX_DABS);

      for (let index = 1; index < dabs.length; index += 1) {
        const previous = dabs[index - 1];
        const current = dabs[index];

        if (previous === undefined || current === undefined) {
          throw new Error('dab inesperado fuera de rango');
        }

        const gap = Math.hypot(current.x - previous.x, current.y - previous.y);

        // Sin huecos: la distancia entre dabs queda por debajo del diámetro.
        expect(gap).toBeLessThan(2 * radius);
      }
    }

    // Un único undo revierte todas las operaciones del gesto.
    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.canRedo).toBe(true);

    // Y un único redo las restaura todas.
    act(() => {
      result.current.actions.redo();
    });

    expect(brushOperations(result)).toEqual(operations);
  });

  it('deja el autosave dirty tras el commit múltiple', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushSize(1);
    });
    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
      result.current.actions.addStrokePoints(LONG_STROKE_POINTS);
      result.current.actions.commitStroke();
    });

    expect(brushOperations(result).length).toBeGreaterThan(1);

    await waitFor(() => {
      expect(result.current.state.save.dirty).toBe(true);
    });
  });
});

describe('submodos Tierra/Mar/Suavizar', () => {
  /** Punto de inicio seguro dentro del canvas. */
  const POINT = { x: 10, y: 10 };

  /** Primera operación del documento, exigida de tipo pincel. */
  function firstBrushOperation(result: {
    current: RasterEditorController;
  }): MapV4BrushOperation {
    const operation = result.current.state.document.operations[0];

    if (operation === undefined || operation.kind !== 'brush') {
      throw new Error('La operación confirmada no es un trazo de pincel.');
    }

    return operation;
  }

  it('Tierra pinta en terrain y se deshace en un solo paso', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.beginStroke(POINT, 'land');
    });

    expect(result.current.state.stroke.active).toBe(true);
    expect(result.current.state.stroke.layerId).toBe('terrain');
    expect(result.current.state.stroke.mode).toBe('land');

    act(() => {
      result.current.actions.addStrokePoint({ x: 40, y: 50 });
      result.current.actions.commitStroke();
    });

    const operation = firstBrushOperation(result);

    expect(operation.layerId).toBe('terrain');
    expect(result.current.state.canUndo).toBe(true);

    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.canRedo).toBe(true);

    act(() => {
      result.current.actions.redo();
    });

    expect(result.current.state.document.operations).toEqual([operation]);
  });

  it('Tierra se rechaza con la capa activa Mar', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setActiveLayer('water');
    });
    act(() => {
      result.current.actions.beginStroke(POINT, 'land');
    });

    expect(result.current.state.stroke.active).toBe(false);
    expect(result.current.state.stroke.mode).toBeNull();

    act(() => {
      result.current.actions.commitStroke();
    });

    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.canUndo).toBe(false);
  });

  it('Mar pinta en water y se rechaza con la capa activa Tierra', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setActiveLayer('water');
    });
    act(() => {
      result.current.actions.beginStroke(POINT, 'sea');
    });

    expect(result.current.state.stroke.active).toBe(true);
    expect(result.current.state.stroke.layerId).toBe('water');
    expect(result.current.state.stroke.mode).toBe('sea');

    act(() => {
      result.current.actions.commitStroke();
    });

    expect(firstBrushOperation(result).layerId).toBe('water');

    act(() => {
      result.current.actions.setActiveLayer('terrain');
    });
    act(() => {
      result.current.actions.beginStroke({ x: 20, y: 20 }, 'sea');
    });

    expect(result.current.state.stroke.active).toBe(false);
  });

  it('Suavizar captura el pincel suave sin mutar el compartido y se deshace en un paso', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    // Preset de partida: 24 / 0.8.
    expect(result.current.state.brush).toEqual(RASTER_BRUSH_PRESET);

    act(() => {
      result.current.actions.beginStroke(POINT, 'smooth');
    });

    expect(result.current.state.stroke.mode).toBe('smooth');
    expect(result.current.state.stroke.brush).toEqual({
      ...RASTER_BRUSH_PRESET,
      size: RASTER_SMOOTH_BRUSH_SIZE,
      opacity: RASTER_SMOOTH_BRUSH_OPACITY,
    });
    // El pincel público de la sesión no se toca.
    expect(result.current.state.brush).toEqual(RASTER_BRUSH_PRESET);

    act(() => {
      result.current.actions.addStrokePoint({ x: 40, y: 50 });
      result.current.actions.commitStroke();
    });

    const operation = firstBrushOperation(result);

    expect(operation.size).toBe(RASTER_SMOOTH_BRUSH_SIZE);
    expect(operation.opacity).toBe(RASTER_SMOOTH_BRUSH_OPACITY);

    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.document.operations).toHaveLength(0);
  });

  it('Suavizar conserva un tamaño previo mayor que el mínimo', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushSize(300);
    });
    act(() => {
      result.current.actions.beginStroke(POINT, 'smooth');
    });

    expect(result.current.state.stroke.brush?.size).toBe(300);
    expect(result.current.state.stroke.brush?.opacity).toBe(
      RASTER_SMOOTH_BRUSH_OPACITY,
    );
  });

  it('Suavizar se rechaza en una capa que no admite pincel', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setActiveLayer('relief');
    });
    act(() => {
      result.current.actions.beginStroke(POINT, 'smooth');
    });

    expect(result.current.state.stroke.active).toBe(false);
  });

  it.each(['land', 'sea', 'smooth'] as const)(
    'con la capa de %s bloqueada u oculta no inicia trazo',
    (mode: RasterStrokeMode) => {
      const layerId = mode === 'sea' ? 'water' : 'terrain';
      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        result.current.actions.setActiveLayer(layerId);
      });
      act(() => {
        result.current.actions.setLayerLocked(layerId, true);
      });
      act(() => {
        result.current.actions.beginStroke(POINT, mode);
      });

      expect(result.current.state.stroke.active).toBe(false);

      act(() => {
        result.current.actions.setLayerLocked(layerId, false);
      });
      act(() => {
        result.current.actions.setLayerVisible(layerId, false);
      });
      act(() => {
        result.current.actions.beginStroke(POINT, mode);
      });

      expect(result.current.state.stroke.active).toBe(false);
    },
  );

  it('cancelar tras varios puntos deja documento e historial intactos', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const document = result.current.state.document;

    act(() => {
      result.current.actions.beginStroke(POINT, 'land');
      result.current.actions.addStrokePoint({ x: 40, y: 50 });
      result.current.actions.addStrokePoint({ x: 80, y: 90 });
    });

    expect(result.current.state.stroke.active).toBe(true);
    expect(result.current.state.stroke.points).toHaveLength(3);

    act(() => {
      result.current.actions.cancelStroke();
    });

    expect(result.current.state.stroke.active).toBe(false);
    expect(result.current.state.stroke.points).toEqual([]);
    expect(result.current.state.document).toBe(document);
    expect(result.current.state.canUndo).toBe(false);
    expect(result.current.state.canRedo).toBe(false);
  });

  it('Tierra conserva la capa capturada si la selección cambia durante el gesto', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.beginStroke({ x: 12, y: 14 }, 'land');
    });
    act(() => {
      result.current.actions.setActiveLayer('water');
    });
    act(() => {
      result.current.actions.commitStroke();
    });

    expect(firstBrushOperation(result).layerId).toBe('terrain');
    expect(result.current.state.activeLayerId).toBe('water');
  });

  it('addStrokePoints descarta puntos fuera del canvas durante un submodo', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setActiveLayer('water');
    });
    act(() => {
      result.current.actions.beginStroke(POINT, 'sea');
    });
    act(() => {
      result.current.actions.addStrokePoints([
        { x: -1, y: 10 },
        { x: 30, y: 40 },
        { x: 2_100, y: 40 },
        { x: 60, y: Number.POSITIVE_INFINITY },
      ]);
    });

    expect(result.current.state.stroke.points).toEqual([
      { x: 10, y: 10 },
      { x: 30, y: 40 },
    ]);
  });
});

describe('configuración del pincel', () => {
  it('arranca con el preset y cambiarlo no ensucia el guardado', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const document = result.current.state.document;

    expect(result.current.state.brush).toEqual(RASTER_BRUSH_PRESET);

    act(() => {
      result.current.actions.setBrushSize(48);
      result.current.actions.setBrushColor('#ff8800');
      result.current.actions.setBrushOpacity(0.35);
    });

    expect(result.current.state.brush).toEqual({
      ...RASTER_BRUSH_PRESET,
      size: 48,
      color: '#ff8800',
      opacity: 0.35,
    });
    expect(result.current.state.document).toBe(document);
    expect(result.current.state.save.dirty).toBe(false);
  });

  it('actualiza tamaño y opacidad redondeando a 3 decimales y acepta los límites', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushSize(12.34567);
      result.current.actions.setBrushOpacity(0.123456);
    });

    expect(result.current.state.brush.size).toBe(12.346);
    expect(result.current.state.brush.opacity).toBe(0.123);

    act(() => {
      result.current.actions.setBrushSize(0.5);
      result.current.actions.setBrushOpacity(0);
    });

    expect(result.current.state.brush.size).toBe(0.5);
    expect(result.current.state.brush.opacity).toBe(0);

    act(() => {
      result.current.actions.setBrushSize(1024);
      result.current.actions.setBrushOpacity(1);
    });

    expect(result.current.state.brush.size).toBe(1024);
    expect(result.current.state.brush.opacity).toBe(1);
  });

  it('normaliza el color a minúsculas y recorta los espacios', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushColor('  #AABBCC  ');
    });

    expect(result.current.state.brush.color).toBe('#aabbcc');
  });

  it('ignora entradas inválidas de tamaño, opacidad y color', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      for (const size of [0, -1, 1025, Number.NaN, Number.POSITIVE_INFINITY]) {
        result.current.actions.setBrushSize(size);
      }

      for (const opacity of [-0.1, 1.1, Number.NaN]) {
        result.current.actions.setBrushOpacity(opacity);
      }

      for (const color of ['rojo', '#abc', '#GGGGGG']) {
        result.current.actions.setBrushColor(color);
      }
    });

    expect(result.current.state.brush).toEqual(RASTER_BRUSH_PRESET);
  });

  it('confirma con la instantánea del inicio del gesto y el siguiente trazo usa la configuración nueva', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
    });
    act(() => {
      result.current.actions.setBrushSize(64);
      result.current.actions.setBrushColor('#ff0000');
      result.current.actions.setBrushOpacity(0.2);
    });

    // La configuración cambia en sesión, pero el trazo conserva la suya.
    expect(result.current.state.stroke.brush).toEqual(RASTER_BRUSH_PRESET);

    act(() => {
      result.current.actions.addStrokePoint({ x: 30, y: 40 });
    });
    act(() => {
      result.current.actions.commitStroke();
    });

    const first = result.current.state.document.operations[0];

    if (first === undefined || first.kind !== 'brush') {
      throw new Error('La operación confirmada no es un trazo de pincel.');
    }

    expect(first).toMatchObject({
      layerId: 'terrain',
      ...RASTER_BRUSH_PRESET,
    });

    act(() => {
      result.current.actions.beginStroke({ x: 50, y: 60 });
    });
    act(() => {
      result.current.actions.commitStroke();
    });

    const second = result.current.state.document.operations[1];

    if (second === undefined || second.kind !== 'brush') {
      throw new Error('La operación confirmada no es un trazo de pincel.');
    }

    expect(second).toMatchObject({
      size: 64,
      color: '#ff0000',
      opacity: 0.2,
    });
  });

  it('un trazo con configuración válida crea la operación en la capa capturada', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushSize(48);
      result.current.actions.setBrushColor('#123456');
      result.current.actions.setBrushOpacity(0.5);
    });
    act(() => {
      result.current.actions.beginStroke({ x: 12, y: 14 });
    });
    act(() => {
      result.current.actions.setActiveLayer('water');
    });
    act(() => {
      result.current.actions.commitStroke();
    });

    const operation = result.current.state.document.operations[0];

    if (operation === undefined || operation.kind !== 'brush') {
      throw new Error('La operación confirmada no es un trazo de pincel.');
    }

    expect(operation).toMatchObject({
      kind: 'brush',
      layerId: 'terrain',
      size: 48,
      color: '#123456',
      opacity: 0.5,
    });
  });
});

describe('deshacer y rehacer', () => {
  /** Confirma un trazo de pincel de dos puntos en la capa terrain. */
  function commitStroke(
    result: { current: RasterEditorController },
    point: MapV4Point,
  ): void {
    act(() => {
      result.current.actions.beginStroke(point);
      result.current.actions.addStrokePoint({
        x: point.x + 20,
        y: point.y + 20,
      });
      result.current.actions.commitStroke();
    });
  }

  it('deshacer elimina la última operación confirmada y programa el autoguardado', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 10, y: 10 });
    commitStroke(result, { x: 100, y: 100 });

    const before = result.current.state.document.operations;

    expect(before).toHaveLength(2);
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(false);

    act(() => {
      result.current.actions.undo();
    });

    // Solo desaparece la última operación; la primera queda intacta.
    expect(result.current.state.document.operations).toEqual([before[0]]);
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(true);
    expect(result.current.state.announcement).toBe('Cambio deshecho.');

    await waitFor(() => {
      expect(result.current.state.save.dirty).toBe(true);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });

    expect(window.worldCraft.maps.save).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(window.worldCraft.maps.save).mock.calls[0]?.[0],
    ).toMatchObject({
      bounds: null,
      document: { operations: [before[0]] },
    });
    expect(result.current.state.save.state).toBe('saved');
  });

  it('rehacer restaura exactamente la misma operación y pasa la validación', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 30, y: 40 });

    const operation = result.current.state.document.operations[0];

    expect(operation).toBeDefined();

    act(() => {
      result.current.actions.undo();
    });
    expect(result.current.state.document.operations).toHaveLength(0);

    act(() => {
      result.current.actions.redo();
    });

    const restored = result.current.state.document.operations;

    expect(restored).toHaveLength(1);
    // Mismo id y mismo contenido: la operación vuelve a entrar validada.
    expect(restored[0]?.id).toBe(operation?.id);
    expect(restored).toEqual([operation]);
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(false);
    expect(result.current.state.announcement).toBe('Cambio rehecho.');

    await waitFor(() => {
      expect(result.current.state.save.dirty).toBe(true);
    });
  });

  it('un nuevo trazo tras deshacer vacía la pila de rehacer', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 10, y: 10 });
    commitStroke(result, { x: 100, y: 100 });

    const first = result.current.state.document.operations[0];

    act(() => {
      result.current.actions.undo();
    });
    expect(result.current.state.canRedo).toBe(true);

    commitStroke(result, { x: 300, y: 300 });

    expect(result.current.state.canRedo).toBe(false);

    const operations = result.current.state.document.operations;

    expect(operations).toHaveLength(2);
    expect(operations[0]?.id).toBe(first?.id);

    const document = result.current.state.document;

    act(() => {
      result.current.actions.redo();
    });

    // Rehacer ya no tiene nada que restaurar.
    expect(result.current.state.document).toBe(document);
    expect(result.current.state.canRedo).toBe(false);
  });

  it('undo y redo no hacen nada con un trazo activo', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 10, y: 10 });
    commitStroke(result, { x: 100, y: 100 });

    act(() => {
      result.current.actions.undo();
    });
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(true);

    const document = result.current.state.document;

    act(() => {
      result.current.actions.beginStroke({ x: 50, y: 50 });
    });
    act(() => {
      result.current.actions.undo();
      result.current.actions.redo();
    });

    expect(result.current.state.stroke.active).toBe(true);
    expect(result.current.state.document).toBe(document);
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(true);

    // Al terminar el gesto el historial vuelve a responder.
    act(() => {
      result.current.actions.cancelStroke();
    });
    act(() => {
      result.current.actions.undo();
    });
    expect(result.current.state.document.operations).toHaveLength(0);
  });

  it('undo y redo no hacen nada mientras el guardado está en conflicto', async () => {
    window.worldCraft.maps.save = vi.fn(async () => ({
      ok: true,
      data: { status: 'conflict', revision: 5 },
    })) as never;

    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 10, y: 10 });
    commitStroke(result, { x: 100, y: 100 });

    act(() => {
      result.current.actions.undo();
    });
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(true);

    await act(async () => {
      await result.current.actions.saveNow();
    });
    expect(result.current.state.save.state).toBe('conflict');

    const document = result.current.state.document;

    act(() => {
      result.current.actions.undo();
      result.current.actions.redo();
    });

    expect(result.current.state.document).toBe(document);
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(true);
  });

  it(
    'conserva como máximo 100 operaciones deshacibles',
    () => {
      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        for (let index = 0; index < 101; index += 1) {
          result.current.actions.beginStroke({ x: index + 1, y: 10 });
          result.current.actions.commitStroke();
        }
      });

      const operations = result.current.state.document.operations;

      expect(operations).toHaveLength(101);

      const oldest = operations[0];

      act(() => {
        for (let index = 0; index < 100; index += 1) {
          result.current.actions.undo();
        }
      });

      // La operación más antigua quedó fuera del historial: no se puede deshacer.
      expect(result.current.state.canUndo).toBe(false);
      expect(result.current.state.document.operations).toEqual([oldest]);

      act(() => {
        result.current.actions.undo();
      });
      expect(result.current.state.document.operations).toEqual([oldest]);
      expect(result.current.state.canRedo).toBe(true);
    },
    // 101 commits y 101 undo encadenan actualizaciones de estado y validaciones.
    30_000,
  );

  it.each(['discardChanges', 'reloadAfterConflict'] as const)(
    '%s recarga el documento y vacía el historial',
    async (action) => {
      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      commitStroke(result, { x: 10, y: 10 });
      commitStroke(result, { x: 100, y: 100 });

      act(() => {
        result.current.actions.undo();
      });
      expect(result.current.state.canUndo).toBe(true);
      expect(result.current.state.canRedo).toBe(true);

      await act(async () => {
        await result.current.actions[action]();
      });

      expect(window.worldCraft.maps.get).toHaveBeenCalled();
      expect(result.current.state.document.operations).toHaveLength(0);
      expect(result.current.state.canUndo).toBe(false);
      expect(result.current.state.canRedo).toBe(false);
      expect(result.current.state.save.revision).toBe(2);
      expect(result.current.state.save.dirty).toBe(false);
    },
  );

  it('adoptar un documento nuevo vacía el historial de la sesión anterior', async () => {
    const next = createEmptyMapDocumentV4({
      canvas: { metersPerPixel: 9 },
    });
    const { result, rerender } = renderHook(
      (props: { document: MapDocumentV4; revision: number }) =>
        useRasterEditor(
          options({
            initialDocument: props.document,
            initialRevision: props.revision,
          }),
        ),
      { wrapper, initialProps: { document: BASE_DOCUMENT, revision: 1 } },
    );

    commitStroke(result, { x: 10, y: 10 });

    await act(async () => {
      await result.current.actions.saveNow();
    });
    expect(result.current.state.canUndo).toBe(true);

    rerender({ document: next, revision: 2 });

    expect(result.current.state.document).toBe(next);
    expect(result.current.state.canUndo).toBe(false);
    expect(result.current.state.canRedo).toBe(false);
  });
});

describe('borrado por capa', () => {
  /** Confirma un trazo de pincel de dos puntos en la capa activa. */
  function commitStroke(
    result: { current: RasterEditorController },
    point: MapV4Point,
  ): void {
    act(() => {
      result.current.actions.beginStroke(point);
      result.current.actions.addStrokePoint({
        x: point.x + 20,
        y: point.y + 20,
      });
      result.current.actions.commitStroke();
    });
  }

  /** Recorre un gesto de borrado completo sobre la capa activa. */
  function eraseGesture(
    result: { current: RasterEditorController },
    points: readonly MapV4Point[],
  ): void {
    const [first, ...rest] = points;

    if (first === undefined) {
      return;
    }

    act(() => {
      result.current.actions.beginErase(first);

      if (rest.length > 0) {
        result.current.actions.addErasePoints(rest);
      }

      result.current.actions.commitErase();
    });
  }

  it('borra solo las operaciones de la capa activa que intersectan el gesto', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 100, y: 100 });

    act(() => {
      result.current.actions.setActiveLayer('water');
    });
    commitStroke(result, { x: 100, y: 100 });

    act(() => {
      result.current.actions.setActiveLayer('terrain');
    });

    expect(result.current.state.document.operations).toHaveLength(2);

    eraseGesture(result, [{ x: 110, y: 110 }]);

    const operations = result.current.state.document.operations;

    expect(operations).toHaveLength(1);
    expect(operations[0]?.layerId).toBe('water');
  });

  it('agrupa el borrado de varias operaciones en un único paso de undo/redo', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 100, y: 100 });
    commitStroke(result, { x: 200, y: 200 });
    commitStroke(result, { x: 320, y: 100 });

    expect(result.current.state.document.operations).toHaveLength(3);

    eraseGesture(result, [
      { x: 90, y: 90 },
      { x: 210, y: 210 },
    ]);

    expect(result.current.state.document.operations).toHaveLength(1);
    expect(result.current.state.canUndo).toBe(true);

    act(() => {
      result.current.actions.undo();
    });

    // Un solo Ctrl+Z devuelve las dos operaciones borradas por el gesto.
    expect(result.current.state.document.operations).toHaveLength(3);
    expect(result.current.state.canRedo).toBe(true);

    act(() => {
      result.current.actions.redo();
    });

    expect(result.current.state.document.operations).toHaveLength(1);
  });

  it('no borra en capa oculta o bloqueada y sí con opacidad cero', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 100, y: 100 });

    act(() => {
      result.current.actions.setLayerLocked('terrain', true);
    });
    eraseGesture(result, [{ x: 110, y: 110 }]);
    expect(result.current.state.document.operations).toHaveLength(1);

    act(() => {
      result.current.actions.setLayerLocked('terrain', false);
      result.current.actions.setLayerVisible('terrain', false);
    });
    eraseGesture(result, [{ x: 110, y: 110 }]);
    expect(result.current.state.document.operations).toHaveLength(1);

    act(() => {
      result.current.actions.setLayerVisible('terrain', true);
      result.current.actions.setLayerOpacity('terrain', 0);
    });
    eraseGesture(result, [{ x: 110, y: 110 }]);
    expect(result.current.state.document.operations).toHaveLength(0);
  });

  it('un gesto sin intersecciones no modifica el documento', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 100, y: 100 });

    const document = result.current.state.document;

    eraseGesture(result, [{ x: 900, y: 900 }]);

    expect(result.current.state.document).toBe(document);
  });

  it('borra sellos de su capa sin tocar operaciones de otras capas', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.placeStamp('forest', { x: 100, y: 100 });
      result.current.actions.placeStamp('mountain', { x: 100, y: 100 });
    });

    expect(result.current.state.document.operations).toHaveLength(2);

    act(() => {
      result.current.actions.setActiveLayer('vegetation');
    });
    eraseGesture(result, [{ x: 100, y: 100 }]);

    const operations = result.current.state.document.operations;

    expect(operations).toHaveLength(1);
    expect(operations[0]?.layerId).toBe('relief');
  });

  it('acumula las operaciones intersectadas durante el gesto sin tocar el documento', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 100, y: 100 });
    commitStroke(result, { x: 300, y: 300 });

    const document = result.current.state.document;

    act(() => {
      result.current.actions.beginErase({ x: 101, y: 101 });
    });

    expect(result.current.state.erase.active).toBe(true);
    expect(result.current.state.erase.operations).toHaveLength(1);

    act(() => {
      result.current.actions.addErasePoints([{ x: 301, y: 301 }]);
    });

    // El gesto acumula ambas operaciones y el documento sigue intacto hasta
    // que el borrador se confirma.
    expect(result.current.state.erase.operations).toHaveLength(2);
    expect(result.current.state.document).toBe(document);
  });

  it('cancelar el borrador no modifica el documento ni el historial', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 100, y: 100 });

    const document = result.current.state.document;
    const canUndo = result.current.state.canUndo;

    act(() => {
      result.current.actions.beginErase({ x: 101, y: 101 });
      result.current.actions.addErasePoints([{ x: 111, y: 111 }]);
      // Con el gesto activo, undo no toca el historial.
      result.current.actions.undo();
    });

    expect(result.current.state.document.operations).toHaveLength(1);

    act(() => {
      result.current.actions.cancelErase();
    });

    expect(result.current.state.erase.active).toBe(false);
    expect(result.current.state.document).toBe(document);
    expect(result.current.state.canUndo).toBe(canUndo);

    // Un commit posterior no resucita el borrador cancelado.
    act(() => {
      result.current.actions.commitErase();
    });

    expect(result.current.state.document).toBe(document);
  });

  it('cambiar de capa no rompe undo/redo', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 100, y: 100 });

    act(() => {
      result.current.actions.setActiveLayer('water');
    });
    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.canRedo).toBe(true);

    act(() => {
      result.current.actions.redo();
    });

    expect(result.current.state.document.operations).toHaveLength(1);
  });

  it('mutar visibilidad, bloqueo, opacidad u orden conserva operaciones e historial', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitStroke(result, { x: 100, y: 100 });

    const operation = result.current.state.document.operations[0];

    act(() => {
      result.current.actions.setLayerVisible('terrain', false);
      result.current.actions.setLayerLocked('terrain', true);
      result.current.actions.setLayerOpacity('terrain', 0.25);
      result.current.actions.moveLayer('terrain', 'up');
    });

    expect(result.current.state.document.operations).toEqual([operation]);
    expect(result.current.state.canUndo).toBe(true);

    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.document.operations).toHaveLength(0);
  });
});

describe('sellos', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        maps: {
          save: vi.fn(async () => ({
            ok: true,
            data: { status: 'saved', map: makeSavedDetail(2) },
          })),
          get: vi.fn(async () => ({
            ok: true,
            data: makeSavedDetail(2),
          })),
          create: vi.fn(async () => ({
            ok: true,
            data: { status: 'created', map: makeSavedDetail(1) },
          })),
          setThumbnail: vi.fn(async () => ({
            ok: true,
            data: { status: 'saved', map: makeSavedDetail(2) },
          })),
        },
      },
    });
  });

  /** Documento con una capa concreta oculta y/o bloqueada. */
  function documentWithLayer(
    layerId: MapV4LayerId,
    overrides: Partial<{ visible: boolean; locked: boolean }>,
  ): MapDocumentV4 {
    return createEmptyMapDocumentV4({
      layers: createDefaultMapV4Layers().map((layer) =>
        layer.id === layerId ? { ...layer, ...overrides } : layer,
      ),
    });
  }

  it('coloca un sello de bosque en vegetation con el preset fijo', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const initialDocument = result.current.state.document;

    act(() => {
      result.current.actions.placeStamp('forest', { x: 120, y: 240 });
    });

    expect(result.current.state.document).not.toBe(initialDocument);

    const operations = result.current.state.document.operations;

    expect(operations).toHaveLength(1);

    const operation = operations[0];

    if (operation === undefined || operation.kind !== 'stamp') {
      throw new Error('La operación creada no es un sello.');
    }

    expect(operation).toMatchObject({
      kind: 'stamp',
      layerId: 'vegetation',
      stamp: 'forest',
      x: 120,
      y: 240,
      size: 64,
      rotation: 0,
      variant: 0,
    });
    expect(operation.seed).toBe(hashMapString(operation.id));
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(false);

    await waitFor(() => {
      expect(result.current.state.save.dirty).toBe(true);
    });
  });

  it('coloca un sello de montaña en relief con el preset fijo', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.placeStamp('mountain', { x: 300, y: 400 });
    });

    const operation = result.current.state.document.operations[0];

    if (operation === undefined || operation.kind !== 'stamp') {
      throw new Error('La operación creada no es un sello.');
    }

    expect(operation).toMatchObject({
      kind: 'stamp',
      layerId: 'relief',
      stamp: 'mountain',
      x: 300,
      y: 400,
      size: 64,
      rotation: 0,
      variant: 0,
    });
    expect(operation.seed).toBe(hashMapString(operation.id));
  });

  it('no coloca el sello si la capa destino está oculta, bloqueada o ambas', () => {
    for (const overrides of [
      { visible: false },
      { locked: true },
      { visible: false, locked: true },
    ]) {
      const document = documentWithLayer('vegetation', overrides);
      const { result, unmount } = renderHook(
        () => useRasterEditor(options({ initialDocument: document })),
        { wrapper },
      );

      act(() => {
        result.current.actions.placeStamp('forest', { x: 10, y: 10 });
      });

      // Sin efectos: misma referencia de documento y sin historial ni guardado.
      expect(result.current.state.document).toBe(document);
      expect(result.current.state.document.operations).toHaveLength(0);
      expect(result.current.state.canUndo).toBe(false);
      expect(result.current.state.canRedo).toBe(false);
      expect(result.current.state.save.dirty).toBe(false);
      unmount();
    }
  });

  it('la guarda usa la capa destino del sello, no la capa activa', () => {
    const document = documentWithLayer('relief', { locked: true });
    const { result } = renderHook(
      () => useRasterEditor(options({ initialDocument: document })),
      { wrapper },
    );

    act(() => {
      result.current.actions.setActiveLayer('relief');
    });
    act(() => {
      result.current.actions.placeStamp('mountain', { x: 10, y: 10 });
    });

    // Relief bloqueado rechaza la montaña aunque sea la capa activa.
    expect(result.current.state.document).toBe(document);
    expect(result.current.state.document.operations).toHaveLength(0);

    act(() => {
      result.current.actions.placeStamp('forest', { x: 20, y: 20 });
    });

    // Vegetation editable acepta el bosque aunque relief siga siendo la activa.
    const operation = result.current.state.document.operations[0];

    if (operation === undefined || operation.kind !== 'stamp') {
      throw new Error('La operación creada no es un sello.');
    }

    expect(operation.layerId).toBe('vegetation');
    expect(result.current.state.activeLayerId).toBe('relief');
    expect(result.current.state.canUndo).toBe(true);
  });

  it('ignora puntos fuera del canvas sin tocar el documento ni el historial', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const document = result.current.state.document;
    const { width, height } = MAP_DOCUMENT_V4_CANVAS_PRESET;

    act(() => {
      for (const point of [
        { x: -1, y: 10 },
        { x: width + 1, y: 10 },
        { x: 10, y: -1 },
        { x: 10, y: height + 1 },
        { x: Number.NaN, y: 10 },
        { x: 10, y: Number.POSITIVE_INFINITY },
        { x: Number.NEGATIVE_INFINITY, y: 10 },
      ]) {
        result.current.actions.placeStamp('forest', point);
      }
    });

    expect(result.current.state.document).toBe(document);
    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.canUndo).toBe(false);
    expect(result.current.state.canRedo).toBe(false);
    expect(result.current.state.save.dirty).toBe(false);
  });

  it('ignora un tipo de sello desconocido', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const document = result.current.state.document;

    act(() => {
      result.current.actions.placeStamp('river' as never, { x: 10, y: 10 });
    });

    expect(result.current.state.document).toBe(document);
    expect(result.current.state.canUndo).toBe(false);
    expect(result.current.state.save.dirty).toBe(false);
  });

  it('deshacer elimina el sello y rehacer lo restaura', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.placeStamp('forest', { x: 10, y: 10 });
    });

    const operation = result.current.state.document.operations[0];

    expect(operation).toBeDefined();
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(false);

    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.canUndo).toBe(false);
    expect(result.current.state.canRedo).toBe(true);
    expect(result.current.state.announcement).toBe('Cambio deshecho.');

    act(() => {
      result.current.actions.redo();
    });

    const restored = result.current.state.document.operations;

    expect(restored).toEqual([operation]);
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(false);
    expect(result.current.state.announcement).toBe('Cambio rehecho.');
  });

  it('un sello tras deshacer vacía la pila de rehacer', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.placeStamp('forest', { x: 10, y: 10 });
      result.current.actions.placeStamp('mountain', { x: 100, y: 100 });
    });

    const first = result.current.state.document.operations[0];

    act(() => {
      result.current.actions.undo();
    });
    expect(result.current.state.canRedo).toBe(true);

    act(() => {
      result.current.actions.placeStamp('forest', { x: 300, y: 300 });
    });

    expect(result.current.state.canRedo).toBe(false);

    const operations = result.current.state.document.operations;

    expect(operations).toHaveLength(2);
    expect(operations[0]?.id).toBe(first?.id);

    const document = result.current.state.document;

    act(() => {
      result.current.actions.redo();
    });

    // Rehacer ya no tiene nada que restaurar.
    expect(result.current.state.document).toBe(document);
    expect(result.current.state.canRedo).toBe(false);
  });

  it('autoguarda el documento con el sello tras el debounce', async () => {
    vi.useFakeTimers();

    try {
      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        result.current.actions.placeStamp('forest', { x: 64, y: 64 });
      });

      expect(window.worldCraft.maps.save).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_200);
      });

      expect(window.worldCraft.maps.save).toHaveBeenCalledTimes(1);
      expect(result.current.state.save.state).toBe('saved');
      expect(
        vi.mocked(window.worldCraft.maps.save).mock.calls[0]?.[0],
      ).toMatchObject({
        bounds: null,
        baseRevision: 1,
        document: {
          operations: [
            expect.objectContaining({
              kind: 'stamp',
              layerId: 'vegetation',
              stamp: 'forest',
              x: 64,
              y: 64,
            }),
          ],
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('brocha de área', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        maps: {
          save: vi.fn(async () => ({
            ok: true,
            data: { status: 'saved', map: makeSavedDetail(2) },
          })),
          get: vi.fn(async () => ({
            ok: true,
            data: makeSavedDetail(2),
          })),
          create: vi.fn(async () => ({
            ok: true,
            data: { status: 'created', map: makeSavedDetail(1) },
          })),
          setThumbnail: vi.fn(async () => ({
            ok: true,
            data: { status: 'saved', map: makeSavedDetail(2) },
          })),
        },
      },
    });
  });

  /** Configuración fija del gesto: radio 16 expande el bbox 16 px por lado. */
  const AREA_CONFIG: RasterAreaBrushConfig = {
    stamp: 'forest',
    density: 0.4,
    radius: 16,
    minScale: 0.75,
    maxScale: 1.25,
    minSeparation: 10,
    seed: 42,
  };

  /** Documento con una capa concreta oculta y/o bloqueada. */
  function documentWithLayer(
    layerId: MapV4LayerId,
    overrides: Partial<{ visible: boolean; locked: boolean }>,
  ): MapDocumentV4 {
    return createEmptyMapDocumentV4({
      layers: createDefaultMapV4Layers().map((layer) =>
        layer.id === layerId ? { ...layer, ...overrides } : layer,
      ),
    });
  }

  /** Redondeo a 3 decimales que el hook aplica al tamaño del sello de área. */
  function roundAreaStampSize(value: number): number {
    const rounded = Math.round(value * 1_000) / 1_000;

    return rounded === 0 ? 0 : rounded;
  }

  /** Recorre un gesto de área completo sobre vegetation y lo confirma. */
  function commitAreaGesture(
    result: { current: RasterEditorController },
    points: readonly MapV4Point[],
  ): void {
    const [first, ...rest] = points;

    if (first === undefined) {
      return;
    }

    act(() => {
      result.current.actions.beginArea(AREA_CONFIG, first);

      if (rest.length > 0) {
        result.current.actions.addAreaPoints(rest);
      }

      result.current.actions.commitArea();
    });
  }

  it('confirma varios sellos dispersos en un único paso de historial', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const initialDocument = result.current.state.document;

    act(() => {
      result.current.actions.beginArea(AREA_CONFIG, { x: 100, y: 100 });
    });

    expect(result.current.state.area).toEqual({
      active: true,
      layerId: 'vegetation',
      brush: AREA_CONFIG,
      points: [{ x: 100, y: 100 }],
    });
    expect(result.current.state.document).toBe(initialDocument);

    act(() => {
      result.current.actions.addAreaPoints([
        { x: 300, y: 100 },
        { x: 300, y: 300 },
      ]);
    });

    expect(result.current.state.area.points).toEqual([
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 300 },
    ]);
    // El gesto no modifica el documento hasta confirmar.
    expect(result.current.state.document).toBe(initialDocument);

    act(() => {
      result.current.actions.commitArea();
    });

    expect(result.current.state.area.active).toBe(false);

    const operations = result.current.state.document.operations;
    // bbox de los puntos (100..300) expandido por el radio y sin recorte.
    const expected = scatterMapV4Stamps({
      area: { x: 84, y: 84, width: 232, height: 232 },
      ...AREA_CONFIG,
    });

    expect(expected.stamps.length).toBeGreaterThan(1);
    expect(operations).toHaveLength(expected.stamps.length);

    operations.forEach((operation, index) => {
      const scattered = expected.stamps[index];

      if (operation.kind !== 'stamp' || scattered === undefined) {
        throw new Error(
          'El lote confirmado no coincide con el reparto esperado.',
        );
      }

      expect(operation).toMatchObject({
        kind: 'stamp',
        layerId: 'vegetation',
        stamp: 'forest',
        x: scattered.x,
        y: scattered.y,
        rotation: scattered.rotation,
        variant: scattered.variant,
      });
      expect(operation.size).toBe(
        roundAreaStampSize(2 * AREA_CONFIG.radius * scattered.scale),
      );
    });

    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(false);
  });

  it('captura la configuración al iniciar y no la relee durante el gesto', () => {
    // Configuración mutable: simula que la vista cambia la selección de la
    // brocha mientras el gesto sigue activo.
    type MutableAreaConfig = {
      -readonly [Key in keyof RasterAreaBrushConfig]: RasterAreaBrushConfig[Key];
    };

    const config: MutableAreaConfig = { ...AREA_CONFIG };
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.beginArea(config, { x: 100, y: 100 });
      result.current.actions.addAreaPoints([
        { x: 300, y: 100 },
        { x: 300, y: 300 },
      ]);
    });

    config.seed = 7;
    config.radius = 4;

    // El gesto conserva la instantánea del inicio, no la configuración mutada.
    expect(result.current.state.area.brush).toEqual(AREA_CONFIG);

    act(() => {
      result.current.actions.commitArea();
    });

    const operations = result.current.state.document.operations;
    // El reparto esperado usa la semilla y el radio ORIGINALES (42 y 16).
    const expected = scatterMapV4Stamps({
      area: { x: 84, y: 84, width: 232, height: 232 },
      ...AREA_CONFIG,
    });

    expect(operations).toHaveLength(expected.stamps.length);
    operations.forEach((operation, index) => {
      const scattered = expected.stamps[index];

      if (operation.kind !== 'stamp' || scattered === undefined) {
        throw new Error(
          'El lote confirmado no coincide con el reparto esperado.',
        );
      }

      expect(operation).toMatchObject({
        x: scattered.x,
        y: scattered.y,
        rotation: scattered.rotation,
        variant: scattered.variant,
      });
      expect(operation.size).toBe(
        roundAreaStampSize(2 * AREA_CONFIG.radius * scattered.scale),
      );
    });
  });

  it('un Ctrl+Z retira todo el lote y rehacer lo restaura', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitAreaGesture(result, [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 300 },
    ]);

    const operations = result.current.state.document.operations;

    expect(operations.length).toBeGreaterThan(1);
    expect(result.current.state.canUndo).toBe(true);

    act(() => {
      result.current.actions.undo();
    });

    // Un solo Ctrl+Z retira el lote completo del gesto.
    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.canRedo).toBe(true);

    act(() => {
      result.current.actions.redo();
    });

    const restored = result.current.state.document.operations;

    // Rehacer devuelve exactamente los mismos sellos, IDs incluidos.
    expect(restored.map((operation) => operation.id)).toEqual(
      operations.map((operation) => operation.id),
    );
    expect(restored).toEqual(operations);
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(false);
  });

  it('redo con un gesto de área activo no toca el historial', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    commitAreaGesture(result, [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 300 },
    ]);

    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.canRedo).toBe(true);

    const document = result.current.state.document;

    act(() => {
      result.current.actions.beginArea(AREA_CONFIG, { x: 500, y: 500 });
      result.current.actions.addAreaPoints([{ x: 700, y: 700 }]);
    });

    expect(result.current.state.area.active).toBe(true);

    act(() => {
      // Con el gesto activo, redo tampoco toca el historial.
      result.current.actions.redo();
    });

    expect(result.current.state.document).toBe(document);
    expect(result.current.state.canRedo).toBe(true);

    act(() => {
      result.current.actions.cancelArea();
    });
  });

  it('cancelar no toca documento ni historial', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    // Un primer gesto confirmado deja historial disponible.
    commitAreaGesture(result, [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 300 },
    ]);

    expect(result.current.state.canUndo).toBe(true);

    const document = result.current.state.document;
    const operations = document.operations;
    const canUndo = result.current.state.canUndo;

    act(() => {
      result.current.actions.beginArea(AREA_CONFIG, { x: 500, y: 500 });
      result.current.actions.addAreaPoints([{ x: 700, y: 500 }]);
    });

    expect(result.current.state.area.active).toBe(true);

    act(() => {
      // Con el gesto activo, undo no toca el historial.
      result.current.actions.undo();
    });

    expect(result.current.state.document).toBe(document);
    expect(result.current.state.document.operations).toBe(operations);
    expect(result.current.state.canUndo).toBe(canUndo);

    act(() => {
      result.current.actions.cancelArea();
    });

    expect(result.current.state.area).toEqual({
      active: false,
      layerId: null,
      brush: null,
      points: [],
    });
    expect(result.current.state.document).toBe(document);
    expect(result.current.state.canUndo).toBe(canUndo);

    // Un commit posterior no resucita el gesto cancelado.
    act(() => {
      result.current.actions.commitArea();
    });

    expect(result.current.state.document).toBe(document);
    expect(result.current.state.document.operations).toBe(operations);
  });

  it('capa oculta o bloqueada no inicia el gesto', () => {
    for (const overrides of [
      { visible: false },
      { locked: true },
      { visible: false, locked: true },
    ]) {
      const document = documentWithLayer('vegetation', overrides);
      const { result, unmount } = renderHook(
        () => useRasterEditor(options({ initialDocument: document })),
        { wrapper },
      );

      act(() => {
        result.current.actions.beginArea(AREA_CONFIG, { x: 100, y: 100 });
      });

      expect(result.current.state.area.active).toBe(false);

      act(() => {
        result.current.actions.commitArea();
      });

      // Sin efectos: misma referencia de documento y sin historial.
      expect(result.current.state.document).toBe(document);
      expect(result.current.state.document.operations).toHaveLength(0);
      expect(result.current.state.area.active).toBe(false);
      expect(result.current.state.canUndo).toBe(false);
      expect(result.current.state.canRedo).toBe(false);
      unmount();
    }
  });

  it('beginArea con un punto fuera del canvas no inicia el gesto', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const document = result.current.state.document;
    const { width } = MAP_DOCUMENT_V4_CANVAS_PRESET;

    act(() => {
      for (const point of [
        { x: -1, y: 10 },
        { x: 10, y: -1 },
        { x: Number.NaN, y: 10 },
        { x: width + 1, y: 10 },
      ]) {
        result.current.actions.beginArea(AREA_CONFIG, point);
      }
    });

    expect(result.current.state.area.active).toBe(false);

    act(() => {
      result.current.actions.commitArea();
    });

    expect(result.current.state.document).toBe(document);
    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.canUndo).toBe(false);
  });

  it('bloquear u ocultar la capa durante el gesto lo descarta', () => {
    const locked = renderHook(() => useRasterEditor(options()), { wrapper });

    act(() => {
      locked.result.current.actions.beginArea(AREA_CONFIG, { x: 100, y: 100 });
      locked.result.current.actions.addAreaPoints([{ x: 300, y: 300 }]);
    });

    expect(locked.result.current.state.area.active).toBe(true);

    act(() => {
      locked.result.current.actions.setLayerLocked('vegetation', true);
    });

    expect(locked.result.current.state.area.active).toBe(false);

    const lockedDocument = locked.result.current.state.document;

    act(() => {
      locked.result.current.actions.commitArea();
    });

    expect(locked.result.current.state.document).toBe(lockedDocument);
    expect(locked.result.current.state.document.operations).toHaveLength(0);
    locked.unmount();

    const hidden = renderHook(() => useRasterEditor(options()), { wrapper });

    act(() => {
      hidden.result.current.actions.beginArea(AREA_CONFIG, { x: 100, y: 100 });
      hidden.result.current.actions.addAreaPoints([{ x: 300, y: 300 }]);
    });

    expect(hidden.result.current.state.area.active).toBe(true);

    act(() => {
      hidden.result.current.actions.setLayerVisible('vegetation', false);
    });

    expect(hidden.result.current.state.area.active).toBe(false);

    const hiddenDocument = hidden.result.current.state.document;

    act(() => {
      hidden.result.current.actions.commitArea();
    });

    expect(hidden.result.current.state.document).toBe(hiddenDocument);
    expect(hidden.result.current.state.document.operations).toHaveLength(0);
    hidden.unmount();
  });

  it('cambiar de capa activa durante el gesto lo descarta', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const document = result.current.state.document;

    act(() => {
      result.current.actions.beginArea(AREA_CONFIG, { x: 100, y: 100 });
      result.current.actions.addAreaPoints([
        { x: 300, y: 100 },
        { x: 300, y: 300 },
      ]);
    });

    expect(result.current.state.area.active).toBe(true);

    act(() => {
      result.current.actions.setActiveLayer('water');
    });

    expect(result.current.state.area.active).toBe(false);

    act(() => {
      result.current.actions.commitArea();
    });

    expect(result.current.state.document).toBe(document);
    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.canUndo).toBe(false);
  });

  it('adoptar otro documento descarta el gesto de área en curso', () => {
    const next = createEmptyMapDocumentV4({
      canvas: { metersPerPixel: 9 },
    });
    const { result, rerender } = renderHook(
      (initialDocument) => useRasterEditor(options({ initialDocument })),
      { wrapper, initialProps: BASE_DOCUMENT },
    );

    act(() => {
      result.current.actions.beginArea(AREA_CONFIG, { x: 100, y: 100 });
      result.current.actions.addAreaPoints([
        { x: 300, y: 100 },
        { x: 300, y: 300 },
      ]);
    });

    expect(result.current.state.area.active).toBe(true);

    // Sin cambios locales pendientes, la página adopta el documento nuevo.
    rerender(next);

    expect(result.current.state.document).toBe(next);
    expect(result.current.state.area.active).toBe(false);

    act(() => {
      result.current.actions.commitArea();
    });

    // El gesto descartado no añade nada sobre el documento adoptado.
    expect(result.current.state.document).toBe(next);
    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.canUndo).toBe(false);
  });

  it('un lote rechazado no modifica documento ni historial', () => {
    const initialDocument = documentWithStampOperations(
      MAP_DOCUMENT_V4_LIMITS.maxStampOperations - 1,
    );
    const { result } = renderHook(
      () => useRasterEditor(options({ initialDocument })),
      { wrapper },
    );

    act(() => {
      result.current.actions.beginArea(AREA_CONFIG, { x: 100, y: 100 });
      result.current.actions.addAreaPoints([
        { x: 300, y: 100 },
        { x: 300, y: 300 },
      ]);
    });

    expect(result.current.state.area.active).toBe(true);

    const document = result.current.state.document;
    const operations = document.operations;

    act(() => {
      result.current.actions.commitArea();
    });

    // El reparto supera la cuota de sellos: se rechaza el lote entero.
    expect(result.current.state.area.active).toBe(false);
    expect(result.current.state.document).toBe(document);
    expect(result.current.state.document.operations).toBe(operations);
    expect(result.current.state.document.operations).toHaveLength(
      MAP_DOCUMENT_V4_LIMITS.maxStampOperations - 1,
    );
    expect(result.current.state.canUndo).toBe(false);
  });

  it('ignora puntos fuera del canvas y recorta el área a sus límites', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });
    const { width, height } = MAP_DOCUMENT_V4_CANVAS_PRESET;

    act(() => {
      result.current.actions.beginArea(AREA_CONFIG, { x: 4, y: 4 });
      result.current.actions.addAreaPoints([
        { x: -10, y: 50 },
        { x: 50, y: -10 },
        { x: width + 10, y: 50 },
        { x: 50, y: height + 10 },
        { x: Number.NaN, y: 10 },
        { x: 10, y: Number.POSITIVE_INFINITY },
        { x: 100, y: 100 },
      ]);
    });

    // Solo se acumulan los puntos finitos dentro del canvas.
    expect(result.current.state.area.points).toEqual([
      { x: 4, y: 4 },
      { x: 100, y: 100 },
    ]);

    act(() => {
      result.current.actions.commitArea();
    });

    const operations = result.current.state.document.operations;

    expect(operations.length).toBeGreaterThan(0);

    for (const operation of operations) {
      if (operation.kind !== 'stamp') {
        throw new Error('El lote confirmado contiene una operación no sello.');
      }

      expect(operation.x).toBeGreaterThanOrEqual(0);
      expect(operation.y).toBeGreaterThanOrEqual(0);
      expect(operation.x).toBeLessThanOrEqual(width);
      expect(operation.y).toBeLessThanOrEqual(height);
    }

    // bbox (4..100) expandido por el radio y recortado al canvas: 0..116.
    const expected = scatterMapV4Stamps({
      area: { x: 0, y: 0, width: 116, height: 116 },
      ...AREA_CONFIG,
    });

    expect(operations).toHaveLength(expected.stamps.length);
    operations.forEach((operation, index) => {
      const scattered = expected.stamps[index];

      if (operation.kind !== 'stamp' || scattered === undefined) {
        throw new Error(
          'El lote confirmado no coincide con el reparto esperado.',
        );
      }

      expect(operation.x).toBe(scattered.x);
      expect(operation.y).toBe(scattered.y);
    });

    expect(result.current.state.canUndo).toBe(true);
  });
});

describe('caminos', () => {
  /** Documento con la capa routes en el estado indicado. */
  function documentWithRoutes(
    overrides: Partial<{ visible: boolean; locked: boolean }>,
  ): MapDocumentV4 {
    return createEmptyMapDocumentV4({
      layers: createDefaultMapV4Layers().map((layer) =>
        layer.id === 'routes' ? { ...layer, ...overrides } : layer,
      ),
    });
  }

  it('inicia el borrador en routes y captura color y ancho del pincel', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushColor('#112233');
      result.current.actions.setBrushSize(36);
    });

    act(() => {
      result.current.actions.startPath();
    });

    expect(result.current.state.path).toEqual({
      active: true,
      points: [],
      color: '#112233',
      width: 36,
    });
    expect(result.current.state.activeLayerId).toBe('routes');
    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.save.dirty).toBe(false);
  });

  it('acota el ancho del camino al rango v4', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushSize(1_024);
    });

    act(() => {
      result.current.actions.startPath();
    });

    expect(result.current.state.path.width).toBe(512);
  });

  it('no inicia el borrador con routes oculta o bloqueada', () => {
    for (const overrides of [
      { visible: false },
      { locked: true },
      { visible: false, locked: true },
    ]) {
      const document = documentWithRoutes(overrides);
      const { result, unmount } = renderHook(
        () => useRasterEditor(options({ initialDocument: document })),
        { wrapper },
      );

      act(() => {
        result.current.actions.startPath();
      });

      expect(result.current.state.path.active).toBe(false);
      expect(result.current.state.activeLayerId).toBe('terrain');

      unmount();
    }
  });

  it('ignora puntos fuera del canvas y duplicados', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.startPath();
    });

    act(() => {
      result.current.actions.addPathPoint({ x: 100, y: 100 });
      result.current.actions.addPathPoint({ x: 100, y: 100 });
      result.current.actions.addPathPoint({ x: -10, y: 50 });
      result.current.actions.addPathPoint({ x: 50, y: 9_999 });
      result.current.actions.addPathPoint({ x: 200, y: 120 });
    });

    expect(result.current.state.path.points).toEqual([
      { x: 100, y: 100 },
      { x: 200, y: 120 },
    ]);
  });

  it('no guarda puntos mientras routes deja de ser editable', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.startPath();
      result.current.actions.addPathPoint({ x: 100, y: 100 });
      result.current.actions.setLayerVisible('routes', false);
    });

    // Ocultar la capa cancela el borrador por completo.
    expect(result.current.state.path.active).toBe(false);
    expect(result.current.state.path.points).toHaveLength(0);
  });

  it('confirma un camino primario con el color y ancho capturados', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushColor('#112233');
      result.current.actions.setBrushSize(30);
    });

    act(() => {
      result.current.actions.startPath();
      result.current.actions.addPathPoint({ x: 10, y: 20 });
      result.current.actions.addPathPoint({ x: 110, y: 220 });
    });

    expect(result.current.state.path.active).toBe(true);
    expect(result.current.state.document.operations).toHaveLength(0);

    act(() => {
      result.current.actions.commitPath();
    });

    const operations = result.current.state.document.operations;

    expect(operations).toHaveLength(1);

    const operation = operations[0];

    if (operation === undefined || operation.kind !== 'path') {
      throw new Error('La operación creada no es un camino.');
    }

    expect(operation).toMatchObject({
      kind: 'path',
      layerId: 'routes',
      rank: 'primary',
      color: '#112233',
      width: 30,
      points: [
        { x: 10, y: 20 },
        { x: 110, y: 220 },
      ],
    });
    expect(operation.seed).toBe(hashMapString(operation.id));
    expect(result.current.state.path.active).toBe(false);
    // Confirmar devuelve la capa previa para no dejar el pincel sin destino.
    expect(result.current.state.activeLayerId).toBe('terrain');
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(false);

    await waitFor(() => {
      expect(result.current.state.save.dirty).toBe(true);
    });
  });

  it('Enter con menos de dos puntos no crea la operación ni cierra el borrador', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.startPath();
      result.current.actions.addPathPoint({ x: 10, y: 20 });
    });

    act(() => {
      result.current.actions.commitPath();
    });

    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.path.active).toBe(true);
    expect(result.current.state.path.points).toHaveLength(1);
    expect(result.current.state.save.dirty).toBe(false);
  });

  it('cancelar descarta el borrador y restaura la capa anterior', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setActiveLayer('water');
      result.current.actions.startPath();
      result.current.actions.addPathPoint({ x: 10, y: 20 });
    });

    expect(result.current.state.activeLayerId).toBe('routes');

    act(() => {
      result.current.actions.cancelPath();
    });

    expect(result.current.state.path.active).toBe(false);
    expect(result.current.state.activeLayerId).toBe('water');
    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.save.dirty).toBe(false);
  });

  it('cambiar de capa durante el borrador lo cancela sin persistir', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.startPath();
      result.current.actions.addPathPoint({ x: 10, y: 20 });
      result.current.actions.addPathPoint({ x: 60, y: 80 });
    });

    act(() => {
      result.current.actions.setActiveLayer('terrain');
    });

    expect(result.current.state.path.active).toBe(false);
    expect(result.current.state.path.points).toHaveLength(0);
    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.save.dirty).toBe(false);
  });

  it('deshacer con un borrador activo no toca el historial', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.placeStamp('forest', { x: 10, y: 10 });
    });

    const before = result.current.state.document;

    act(() => {
      result.current.actions.startPath();
      result.current.actions.undo();
    });

    expect(result.current.state.document).toBe(before);
    expect(result.current.state.canUndo).toBe(true);
  });

  it('un camino confirmado tras deshacer vacía la pila de rehacer', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.placeStamp('forest', { x: 10, y: 10 });
    });

    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.canRedo).toBe(true);

    act(() => {
      result.current.actions.startPath();
      result.current.actions.addPathPoint({ x: 10, y: 20 });
      result.current.actions.addPathPoint({ x: 60, y: 80 });
      result.current.actions.commitPath();
    });

    expect(result.current.state.canRedo).toBe(false);
    expect(result.current.state.document.operations).toHaveLength(1);
  });

  it('autoguarda el camino confirmado tras el debounce', async () => {
    vi.useFakeTimers();

    try {
      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        result.current.actions.startPath();
        result.current.actions.addPathPoint({ x: 10, y: 20 });
        result.current.actions.addPathPoint({ x: 60, y: 80 });
        result.current.actions.commitPath();
      });

      expect(window.worldCraft.maps.save).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_200);
      });

      expect(window.worldCraft.maps.save).toHaveBeenCalledTimes(1);
      expect(result.current.state.save.state).toBe('saved');
      expect(
        vi.mocked(window.worldCraft.maps.save).mock.calls[0]?.[0],
      ).toMatchObject({
        bounds: null,
        baseRevision: 1,
        document: {
          operations: [
            expect.objectContaining({
              kind: 'path',
              layerId: 'routes',
              rank: 'primary',
            }),
          ],
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('etiquetas', () => {
  /** Documento con la capa annotations en el estado indicado. */
  function documentWithAnnotations(
    overrides: Partial<{ visible: boolean; locked: boolean }>,
  ): MapDocumentV4 {
    return createEmptyMapDocumentV4({
      layers: createDefaultMapV4Layers().map((layer) =>
        layer.id === 'annotations' ? { ...layer, ...overrides } : layer,
      ),
    });
  }

  it('coloca una etiqueta validada con el color y el tamaño del pincel', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushColor('#112233');
      result.current.actions.setBrushSize(36);
    });

    act(() => {
      result.current.actions.placeLabel('  Hola   mundo\n ', {
        x: 100,
        y: 200,
      });
    });

    const operations = result.current.state.document.operations;

    expect(operations).toHaveLength(1);

    const operation = operations[0];

    if (operation === undefined || operation.kind !== 'label') {
      throw new Error('La operación creada no es una etiqueta.');
    }

    expect(operation).toMatchObject({
      kind: 'label',
      layerId: 'annotations',
      text: 'Hola mundo',
      x: 100,
      y: 200,
      size: 36,
      color: '#112233',
      role: 'label',
      halo: null,
    });
    expect(operation.seed).toBe(hashMapString(operation.id));
    expect(result.current.state.canUndo).toBe(true);
    expect(result.current.state.canRedo).toBe(false);

    await waitFor(() => {
      expect(result.current.state.save.dirty).toBe(true);
    });
  });

  it('acota el tamaño de la etiqueta al rango v4', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setBrushSize(1_024);
      result.current.actions.placeLabel('Grande', { x: 10, y: 10 });
    });

    act(() => {
      result.current.actions.setBrushSize(0.5);
      result.current.actions.placeLabel('Pequeña', { x: 20, y: 20 });
    });

    const operations = result.current.state.document.operations;
    const sizes = operations.map((operation) =>
      operation.kind === 'label' ? operation.size : null,
    );

    expect(sizes).toEqual([512, 1]);
  });

  it('ignora texto vacío, texto demasiado largo y puntos fuera del canvas', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.placeLabel('   \n\t ', { x: 10, y: 10 });
      result.current.actions.placeLabel(
        'x'.repeat(MAP_DOCUMENT_V4_LIMITS.maxTextLength + 1),
        { x: 10, y: 10 },
      );
      result.current.actions.placeLabel('Fuera', { x: -1, y: 10 });
      result.current.actions.placeLabel('Fuera', {
        x: 10,
        y: MAP_DOCUMENT_V4_CANVAS_PRESET.height + 1,
      });
      result.current.actions.placeLabel('Infinito', {
        x: Number.NaN,
        y: 10,
      });
    });

    expect(result.current.state.document.operations).toHaveLength(0);
    expect(result.current.state.save.dirty).toBe(false);
  });

  it('no crea etiquetas con annotations oculta o bloqueada', () => {
    for (const overrides of [
      { visible: false },
      { locked: true },
      { visible: false, locked: true },
    ]) {
      const document = documentWithAnnotations(overrides);
      const { result, unmount } = renderHook(
        () => useRasterEditor(options({ initialDocument: document })),
        { wrapper },
      );

      act(() => {
        result.current.actions.placeLabel('Sin capa', { x: 10, y: 10 });
      });

      expect(result.current.state.document.operations).toHaveLength(0);
      // La herramienta no modifica las propiedades de la capa.
      const annotations = result.current.state.document.layers.find(
        (layer) => layer.id === 'annotations',
      );

      expect(annotations?.visible).toBe(overrides.visible ?? true);
      expect(annotations?.locked).toBe(overrides.locked ?? false);

      unmount();
    }
  });

  it('permite colocar varias etiquetas con el mismo texto y deshacerlas', () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.placeLabel('Aldea', { x: 100, y: 100 });
      result.current.actions.placeLabel('Aldea', { x: 300, y: 200 });
    });

    expect(result.current.state.document.operations).toHaveLength(2);

    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.document.operations).toHaveLength(1);
    expect(result.current.state.canRedo).toBe(true);

    act(() => {
      result.current.actions.redo();
    });

    expect(result.current.state.document.operations).toHaveLength(2);
  });

  it('autoguarda la etiqueta colocada tras el debounce', async () => {
    vi.useFakeTimers();

    try {
      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        result.current.actions.placeLabel('Puerto', { x: 10, y: 20 });
      });

      expect(window.worldCraft.maps.save).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_200);
      });

      expect(window.worldCraft.maps.save).toHaveBeenCalledTimes(1);
      expect(result.current.state.save.state).toBe('saved');
      expect(
        vi.mocked(window.worldCraft.maps.save).mock.calls[0]?.[0],
      ).toMatchObject({
        bounds: null,
        baseRevision: 1,
        document: {
          operations: [
            expect.objectContaining({
              kind: 'label',
              layerId: 'annotations',
              text: 'Puerto',
            }),
          ],
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('capacidad del documento', () => {
  it('distingue ok, warning y full con la cuota más restrictiva', () => {
    const warningCount = Math.ceil(
      MAP_DOCUMENT_V4_LIMITS.maxBrushOperations * 0.9,
    );
    const cases = [
      { count: 0, level: 'ok' as const },
      { count: warningCount - 1, level: 'ok' as const },
      { count: warningCount, level: 'warning' as const },
      {
        count: MAP_DOCUMENT_V4_LIMITS.maxBrushOperations,
        level: 'full' as const,
      },
    ];

    for (const testCase of cases) {
      const initialDocument = documentWithBrushOperations(testCase.count);
      const { result, unmount } = renderHook(
        () => useRasterEditor(options({ initialDocument })),
        { wrapper },
      );

      expect(result.current.state.capacity.level).toBe(testCase.level);

      if (testCase.level !== 'ok') {
        expect(result.current.state.capacity).toMatchObject({
          quota: 'strokes',
          used: testCase.count,
          limit: MAP_DOCUMENT_V4_LIMITS.maxBrushOperations,
        });
      }

      unmount();
    }
  });

  it('elige la cuota de bytes cuando es la más restrictiva', () => {
    const initialDocument = documentWithLongPaths(130);
    const { result } = renderHook(
      () => useRasterEditor(options({ initialDocument })),
      { wrapper },
    );

    expect(result.current.state.capacity.quota).toBe('bytes');
    expect(result.current.state.capacity.level).toBe('full');
    expect(result.current.state.capacity.used).toBeGreaterThan(
      MAP_DOCUMENT_V4_LIMITS.maxBytes,
    );
  });

  it('permite seguir pintando en warning y recalcula al añadir el trazo', () => {
    const warningCount = Math.ceil(
      MAP_DOCUMENT_V4_LIMITS.maxBrushOperations * 0.9,
    );
    const initialDocument = documentWithBrushOperations(warningCount);
    const { result } = renderHook(
      () => useRasterEditor(options({ initialDocument })),
      { wrapper },
    );

    expect(result.current.state.capacity.level).toBe('warning');

    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
    });
    act(() => {
      result.current.actions.addStrokePoint({ x: 20, y: 20 });
    });
    act(() => {
      result.current.actions.commitStroke();
    });

    expect(result.current.state.document.operations).toHaveLength(
      warningCount + 1,
    );
    expect(result.current.state.capacity).toMatchObject({
      level: 'warning',
      quota: 'strokes',
      used: warningCount + 1,
    });
  });

  it('con full bloquea trazos, sellos, etiquetas y caminos al abrir', () => {
    const initialDocument = documentWithBrushOperations(
      MAP_DOCUMENT_V4_LIMITS.maxBrushOperations,
    );
    const { result } = renderHook(
      () => useRasterEditor(options({ initialDocument })),
      { wrapper },
    );
    const initialOperations = result.current.state.document.operations.length;

    expect(result.current.state.capacity.level).toBe('full');

    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
      result.current.actions.placeStamp('forest', { x: 100, y: 100 });
      result.current.actions.placeLabel('Puerto', { x: 100, y: 100 });
      result.current.actions.startPath();
    });

    expect(result.current.state.stroke.active).toBe(false);
    expect(result.current.state.path.active).toBe(false);
    expect(result.current.state.document.operations).toHaveLength(
      initialOperations,
    );
  });

  it('deshacer al alcanzar full devuelve warning y rehacer vuelve a full', () => {
    const initialDocument = documentWithBrushOperations(
      MAP_DOCUMENT_V4_LIMITS.maxBrushOperations - 1,
    );
    const { result } = renderHook(
      () => useRasterEditor(options({ initialDocument })),
      { wrapper },
    );

    expect(result.current.state.capacity.level).toBe('warning');

    act(() => {
      result.current.actions.beginStroke({ x: 10, y: 10 });
    });
    act(() => {
      result.current.actions.addStrokePoint({ x: 20, y: 20 });
    });
    act(() => {
      result.current.actions.commitStroke();
    });

    expect(result.current.state.capacity.level).toBe('full');

    act(() => {
      result.current.actions.undo();
    });

    expect(result.current.state.capacity.level).toBe('warning');
    expect(result.current.state.capacity.used).toBe(
      MAP_DOCUMENT_V4_LIMITS.maxBrushOperations - 1,
    );

    act(() => {
      result.current.actions.redo();
    });

    expect(result.current.state.capacity.level).toBe('full');
    expect(result.current.state.capacity.used).toBe(
      MAP_DOCUMENT_V4_LIMITS.maxBrushOperations,
    );
  });

  it('si se agota la cuota durante un camino, commitPath descarta el borrador', () => {
    const initialDocument = documentWithStampOperations(
      MAP_DOCUMENT_V4_LIMITS.maxStampOperations - 1,
    );
    const { result } = renderHook(
      () => useRasterEditor(options({ initialDocument })),
      { wrapper },
    );

    expect(result.current.state.capacity.level).toBe('warning');

    act(() => {
      result.current.actions.startPath();
    });
    act(() => {
      result.current.actions.addPathPoint({ x: 10, y: 10 });
      result.current.actions.addPathPoint({ x: 60, y: 60 });
    });
    expect(result.current.state.path.active).toBe(true);

    // Un sello externo al borrador agota la cuota de sellos sin cancelarlo.
    act(() => {
      result.current.actions.placeStamp('forest', { x: 100, y: 100 });
    });

    expect(result.current.state.path.active).toBe(true);
    expect(result.current.state.capacity.level).toBe('full');
    const operations = result.current.state.document.operations;
    expect(operations).toHaveLength(MAP_DOCUMENT_V4_LIMITS.maxStampOperations);

    act(() => {
      result.current.actions.commitPath();
    });

    expect(result.current.state.path.active).toBe(false);
    expect(result.current.state.document.operations).toBe(operations);
    expect(
      result.current.state.document.operations.some(
        (operation) => operation.kind === 'path',
      ),
    ).toBe(false);
  });
});

describe('miniatura del mapa (#221)', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        maps: {
          save: vi.fn(async () => ({
            ok: true,
            data: { status: 'saved', map: makeSavedDetail(2) },
          })),
          get: vi.fn(async () => ({ ok: true, data: makeSavedDetail(2) })),
          setThumbnail: vi.fn(async () => ({
            ok: true,
            data: { status: 'saved', map: makeSavedDetail(2) },
          })),
        },
      },
    });
  });

  type ThumbnailExportResult = Awaited<
    ReturnType<typeof exportRasterMapThumbnail>
  >;

  const READY_THUMBNAIL: ThumbnailExportResult = {
    status: 'ready',
    content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  };

  interface Deferred<T> {
    readonly promise: Promise<T>;
    readonly resolve: (value: T) => void;
  }

  /** Promesa controlada para mantener una captura en vuelo dentro del test. */
  function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((promiseResolve) => {
      resolve = promiseResolve;
    });

    return { promise, resolve };
  }

  it('una petición durante la captura en vuelo relanza solo la última y una vez', async () => {
    const first = deferred<ThumbnailExportResult>();
    const second = deferred<ThumbnailExportResult>();

    vi.mocked(exportRasterMapThumbnail)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setMetersPerPixel(2);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });

    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.actions.setMetersPerPixel(3);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });

    act(() => {
      result.current.actions.setMetersPerPixel(4);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });

    // La primera captura sigue en vuelo: las peticiones solo quedan en cola.
    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(1);

    await act(async () => {
      first.resolve(READY_THUMBNAIL);
      await first.promise;
    });

    // Exactamente una captura extra y con el último documento (no dos).
    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(2);
    expect(
      vi.mocked(exportRasterMapThumbnail).mock.calls[1]?.[0],
    ).toMatchObject({ canvas: { metersPerPixel: 4 } });

    await act(async () => {
      second.resolve(READY_THUMBNAIL);
      await second.promise;
    });

    await waitFor(() => {
      expect(result.current.state.thumbnail).toBe('success');
    });

    // Sin cambios en el documento no se vuelve a capturar.
    act(() => {
      result.current.actions.captureThumbnail();
    });

    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(2);
  });

  it('un resultado de un documento anterior no marca success ni bloquea el estado', async () => {
    const first = deferred<ThumbnailExportResult>();

    vi.mocked(exportRasterMapThumbnail).mockReturnValueOnce(first.promise);

    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setMetersPerPixel(2);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });

    // El documento cambia mientras la captura del anterior sigue en vuelo.
    act(() => {
      result.current.actions.setMetersPerPixel(3);
    });

    await act(async () => {
      first.resolve(READY_THUMBNAIL);
      await first.promise;
    });

    // El resultado obsoleto se descarta: ni éxito ni cerrojo tomado.
    expect(result.current.state.thumbnail).toBe('idle');

    act(() => {
      result.current.actions.captureThumbnail();
    });

    await waitFor(() => {
      expect(result.current.state.thumbnail).toBe('success');
    });

    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(2);
    expect(
      vi.mocked(exportRasterMapThumbnail).mock.calls[1]?.[0],
    ).toMatchObject({ canvas: { metersPerPixel: 3 } });
  });

  it('un pendiente que falla no se re-encola en bucle', async () => {
    const first = deferred<ThumbnailExportResult>();

    vi.mocked(exportRasterMapThumbnail)
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ status: 'unavailable' });

    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setMetersPerPixel(2);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });

    act(() => {
      result.current.actions.setMetersPerPixel(3);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });

    await act(async () => {
      first.resolve(READY_THUMBNAIL);
      await first.promise;
    });

    await waitFor(() => {
      expect(result.current.state.thumbnail).toBe('error');
    });

    // El pendiente se intenta una vez: no hay reintento automático en bucle.
    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(2);

    await act(async () => {
      await Promise.resolve();
    });

    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(2);
  });

  it.each(['discardChanges', 'reloadAfterConflict'] as const)(
    '%s reinicia el estado de la miniatura y un guardado posterior vuelve a capturar',
    async (action) => {
      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        result.current.actions.setMetersPerPixel(2);
      });

      await act(async () => {
        await result.current.actions.saveNow();
      });

      await waitFor(() => {
        expect(result.current.state.thumbnail).toBe('success');
      });
      expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(1);
      expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalledTimes(1);

      await act(async () => {
        await result.current.actions[action]();
      });

      expect(result.current.state.thumbnail).toBe('idle');

      act(() => {
        result.current.actions.setMetersPerPixel(4);
      });

      await act(async () => {
        await result.current.actions.saveNow();
      });

      await waitFor(() => {
        expect(result.current.state.thumbnail).toBe('success');
      });
      expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(2);
      expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalledTimes(2);
    },
  );

  it.each(['discardChanges', 'reloadAfterConflict'] as const)(
    '%s con una captura en vuelo no libera el cerrojo ni inicia una captura concurrente',
    async (action) => {
      const first = deferred<ThumbnailExportResult>();
      const second = deferred<ThumbnailExportResult>();

      vi.mocked(exportRasterMapThumbnail)
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);

      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        result.current.actions.setMetersPerPixel(2);
      });

      await act(async () => {
        await result.current.actions.saveNow();
      });
      expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(1);

      // Recarga desde el servidor mientras la captura sigue en vuelo.
      await act(async () => {
        await result.current.actions[action]();
      });

      // El cerrojo se conserva: la vista sigue en `pending`, no en `idle`.
      expect(result.current.state.thumbnail).toBe('pending');

      act(() => {
        result.current.actions.setMetersPerPixel(5);
      });

      await act(async () => {
        await result.current.actions.saveNow();
      });

      // La petición del guardado queda en cola: no hay captura concurrente.
      expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(1);

      await act(async () => {
        first.resolve(READY_THUMBNAIL);
        await first.promise;
      });

      // La captura vieja se descarta y se ejecuta como máximo una extra,
      // con el documento más reciente.
      expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(2);
      expect(
        vi.mocked(exportRasterMapThumbnail).mock.calls[1]?.[0],
      ).toMatchObject({ canvas: { metersPerPixel: 5 } });

      await act(async () => {
        second.resolve(READY_THUMBNAIL);
        await second.promise;
      });

      await waitFor(() => {
        expect(result.current.state.thumbnail).toBe('success');
      });
    },
  );

  it('captura el documento guardado tras un guardado explícito', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setMetersPerPixel(2);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });

    await waitFor(() => {
      expect(result.current.state.thumbnail).toBe('success');
    });

    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(exportRasterMapThumbnail).mock.calls[0]?.[0],
    ).toMatchObject({ canvas: { metersPerPixel: 2 } });
    expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalledWith({
      worldId: 'world-1',
      id: 'map-1',
      content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });
    expect(result.current.state.save.state).toBe('saved');
  });

  it('un fallo de composición o de la API deja error sin perder el guardado', async () => {
    for (const scenario of ['composition', 'api'] as const) {
      if (scenario === 'composition') {
        vi.mocked(exportRasterMapThumbnail).mockResolvedValueOnce({
          status: 'unavailable',
        });
      } else {
        window.worldCraft.maps.setThumbnail = vi.fn(async () => ({
          ok: false,
          error: { code: 'write-failed', message: 'No se pudo guardar' },
        })) as never;
      }

      const { result, unmount } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        result.current.actions.setMetersPerPixel(3);
      });

      await act(async () => {
        await result.current.actions.saveNow();
      });

      await waitFor(() => {
        expect(result.current.state.thumbnail).toBe('error');
      });

      expect(result.current.state.save.state).toBe('saved');
      expect(result.current.state.document.canvas.metersPerPixel).toBe(3);

      unmount();
    }
  });

  it('guardados explícitos consecutivos sin cambios no duplican la miniatura', async () => {
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.setMetersPerPixel(2);
    });

    await act(async () => {
      await result.current.actions.saveNow();
    });

    await waitFor(() => {
      expect(result.current.state.thumbnail).toBe('success');
    });
    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(1);
    expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.actions.saveNow();
    });

    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(1);
    expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalledTimes(1);
  });

  it('el autoguardado no genera miniatura', async () => {
    vi.useFakeTimers();

    try {
      const { result } = renderHook(() => useRasterEditor(options()), {
        wrapper,
      });

      act(() => {
        result.current.actions.setMetersPerPixel(2);
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_200);
      });

      expect(window.worldCraft.maps.save).toHaveBeenCalledTimes(1);
      expect(result.current.state.save.state).toBe('saved');
      expect(exportRasterMapThumbnail).not.toHaveBeenCalled();
      expect(window.worldCraft.maps.setThumbnail).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('captureThumbnail regenera explícitamente y reintenta tras un error', async () => {
    vi.mocked(exportRasterMapThumbnail).mockResolvedValueOnce({
      status: 'unavailable',
    });
    const { result } = renderHook(() => useRasterEditor(options()), {
      wrapper,
    });

    act(() => {
      result.current.actions.captureThumbnail();
    });

    await waitFor(() => {
      expect(result.current.state.thumbnail).toBe('error');
    });
    expect(window.worldCraft.maps.setThumbnail).not.toHaveBeenCalled();

    act(() => {
      result.current.actions.captureThumbnail();
    });

    await waitFor(() => {
      expect(result.current.state.thumbnail).toBe('success');
    });
    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(2);
    expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalledTimes(1);
  });
});
