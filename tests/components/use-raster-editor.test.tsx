import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren, ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import { useRasterEditor } from '@/renderer/hooks/use-raster-editor';
import type { MapAutosaveSnapshot } from '@/renderer/maps/editor/autosave';
import type { MapDetail } from '@/shared/contracts/maps';
import {
  MAP_DOCUMENT_V4_LAYER_IDS,
  createDefaultMapV4Layers,
  createEmptyMapDocumentV4,
} from '@/shared/maps/document-v4';
import { createDefaultMapStyle } from '@/shared/maps/style';

const BASE_DOCUMENT = createEmptyMapDocumentV4();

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
