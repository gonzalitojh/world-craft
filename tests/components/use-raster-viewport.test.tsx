import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useRasterViewport } from '@/renderer/raster/use-raster-viewport';
import type { RasterWebglRenderer } from '@/renderer/raster/webgl2-renderer';
import {
  createEmptyMapDocumentV4,
  type MapDocumentV4,
} from '@/shared/maps/document-v4';

const DOCUMENT = createEmptyMapDocumentV4();

const UPDATED_DOCUMENT: MapDocumentV4 = {
  ...DOCUMENT,
  layers: DOCUMENT.layers.map((layer) =>
    layer.id === 'terrain' ? { ...layer, visible: false } : layer,
  ),
};

function makeRenderer(): RasterWebglRenderer {
  return {
    resize: vi.fn(),
    draw: vi.fn(),
    dispose: vi.fn(),
  };
}

function makeContainer(): HTMLDivElement {
  const container = document.createElement('div');

  container.getBoundingClientRect = () =>
    ({
      width: 1_000,
      height: 600,
      top: 0,
      left: 0,
      right: 1_000,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;

  return container;
}

describe('viewport raster: pérdida de contexto y reintento', () => {
  it('pasa a lost al perder WebGL y permite recuperarse con recheck', async () => {
    const renderer = makeRenderer();
    const createRenderer = vi.fn(() => renderer);
    const probe = vi.fn(() => true);
    const canvas = document.createElement('canvas');

    const { result, unmount } = renderHook(() =>
      useRasterViewport({
        document: DOCUMENT,
        probe,
        createRenderer,
      }),
    );

    act(() => {
      result.current.setCanvasRef(canvas);
    });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    act(() => {
      canvas.dispatchEvent(new Event('webglcontextlost'));
    });

    expect(result.current.status).toBe('lost');
    expect(renderer.dispose).toHaveBeenCalled();

    // La vista desmonta el canvas y la recuperación es manual: si la sonda
    // vuelve a fallar, se queda en unsupported.
    probe.mockReturnValue(false);
    act(() => {
      result.current.actions.recheck();
    });

    await waitFor(() => {
      expect(result.current.status).toBe('unsupported');
    });

    probe.mockReturnValue(true);
    act(() => {
      result.current.actions.recheck();
    });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });
    expect(createRenderer).toHaveBeenCalledTimes(2);

    unmount();
  });
});

describe('viewport raster: documento vivo', () => {
  it('repinta al cambiar el documento sin recrear WebGL2 ni la cámara', async () => {
    const renderer = makeRenderer();
    const createRenderer = vi.fn(() => renderer);
    const probe = vi.fn(() => true);
    const canvas = document.createElement('canvas');
    const container = makeContainer();
    let resizeCallback: ResizeObserverCallback | null = null;

    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          resizeCallback = callback;
        }

        observe(): void {}
        disconnect(): void {}
      },
    );

    const { result, rerender, unmount } = renderHook(
      ({ document }: { document: MapDocumentV4 }) =>
        useRasterViewport({ document, probe, createRenderer }),
      { initialProps: { document: DOCUMENT } },
    );

    act(() => {
      result.current.setCanvasRef(canvas);
      result.current.setContainerRef(container);
    });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
      expect(result.current.viewport).toEqual({ width: 1_000, height: 600 });
    });
    expect(resizeCallback).not.toBeNull();
    expect(renderer.draw).toHaveBeenCalled();

    const cameraBefore = result.current.camera;
    const rendererDraw = vi.mocked(renderer.draw);

    rendererDraw.mockClear();

    rerender({ document: UPDATED_DOCUMENT });

    expect(rendererDraw).toHaveBeenCalledTimes(1);
    expect(rendererDraw.mock.calls[0]?.[0]).toMatchObject({
      viewportWidth: 1_000,
      viewportHeight: 600,
    });
    expect(createRenderer).toHaveBeenCalledTimes(1);
    expect(result.current.camera).toBe(cameraBefore);

    unmount();
    vi.unstubAllGlobals();
  });
});
