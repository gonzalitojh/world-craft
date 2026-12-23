import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  RasterOperationsPreview,
  RasterOperationsRenderer,
} from '@/renderer/raster/operations-renderer';
import { useRasterViewport } from '@/renderer/raster/use-raster-viewport';
import type { RasterWebglRenderer } from '@/renderer/raster/webgl2-renderer';
import {
  createEmptyMapDocumentV4,
  type MapDocumentV4,
} from '@/shared/maps/document-v4';

afterEach(() => {
  vi.unstubAllGlobals();
});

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

function makeOperationsRenderer(): RasterOperationsRenderer {
  return {
    resize: vi.fn(),
    draw: vi.fn(),
    dispose: vi.fn(),
  };
}

function stubResizeObserver(): {
  readonly callback: () => ResizeObserverCallback | null;
} {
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

  return { callback: () => resizeCallback };
}

function resizeEntry(
  width: number,
  height: number,
): readonly ResizeObserverEntry[] {
  return [
    {
      contentRect: { width, height },
    } as ResizeObserverEntry,
  ];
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

describe('viewport raster: overlay Canvas2D de operaciones', () => {
  it('crea el overlay al montar y lo redimensiona con viewport y DPR', async () => {
    stubResizeObserver();
    const renderer = makeRenderer();
    const operations = makeOperationsRenderer();
    const createOperationsRenderer = vi.fn(() => operations);
    const canvas = document.createElement('canvas');
    const operationsCanvas = document.createElement('canvas');
    const container = makeContainer();

    const { result, unmount } = renderHook(() =>
      useRasterViewport({
        document: DOCUMENT,
        probe: vi.fn(() => true),
        createRenderer: vi.fn(() => renderer),
        createOperationsRenderer,
      }),
    );

    act(() => {
      result.current.setCanvasRef(canvas);
      result.current.setOperationsCanvasRef(operationsCanvas);
      result.current.setContainerRef(container);
    });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
      expect(result.current.viewport).toEqual({ width: 1_000, height: 600 });
    });

    expect(createOperationsRenderer).toHaveBeenCalledTimes(1);
    expect(createOperationsRenderer).toHaveBeenCalledWith(operationsCanvas);
    expect(operations.resize).toHaveBeenCalledTimes(1);
    expect(operations.resize).toHaveBeenCalledWith(
      1_000,
      600,
      window.devicePixelRatio,
    );

    await waitFor(() => {
      expect(operations.draw).toHaveBeenCalled();
    });
    expect(operations.draw).toHaveBeenLastCalledWith({
      camera: result.current.camera,
      viewport: { width: 1_000, height: 600 },
      document: DOCUMENT,
      preview: null,
    });

    unmount();
  });

  it('pasa la preview del trazo al overlay y repinta al cambiarla', async () => {
    stubResizeObserver();
    const operations = makeOperationsRenderer();
    const operationsDraw = vi.mocked(operations.draw);
    const createOperationsRenderer = vi.fn(() => operations);
    const canvas = document.createElement('canvas');
    const operationsCanvas = document.createElement('canvas');
    const container = makeContainer();
    const preview: RasterOperationsPreview = {
      layerId: 'terrain',
      points: [
        { x: 10, y: 20 },
        { x: 30, y: 40 },
      ],
      size: 128,
      opacity: 0.2,
      roughness: 0.3,
      density: 0.5,
      color: '#2e5b45',
      variant: 0,
    };

    const { result, rerender, unmount } = renderHook(
      ({ current }: { current: RasterOperationsPreview | null }) =>
        useRasterViewport({
          document: DOCUMENT,
          preview: current,
          probe: vi.fn(() => true),
          createRenderer: vi.fn(() => makeRenderer()),
          createOperationsRenderer,
        }),
      { initialProps: { current: preview } },
    );

    act(() => {
      result.current.setCanvasRef(canvas);
      result.current.setOperationsCanvasRef(operationsCanvas);
      result.current.setContainerRef(container);
    });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
      expect(result.current.viewport).toEqual({ width: 1_000, height: 600 });
    });
    await waitFor(() => {
      expect(operationsDraw).toHaveBeenLastCalledWith({
        camera: result.current.camera,
        viewport: { width: 1_000, height: 600 },
        document: DOCUMENT,
        preview,
      });
    });

    const next: RasterOperationsPreview = { ...preview, opacity: 0.5 };

    operationsDraw.mockClear();
    rerender({ current: next });

    expect(operationsDraw).toHaveBeenLastCalledWith({
      camera: result.current.camera,
      viewport: { width: 1_000, height: 600 },
      document: DOCUMENT,
      preview: next,
    });

    unmount();
  });

  it('repinta el overlay al cambiar el documento y la cámara', async () => {
    stubResizeObserver();
    const operations = makeOperationsRenderer();
    const operationsDraw = vi.mocked(operations.draw);
    const createOperationsRenderer = vi.fn(() => operations);
    const canvas = document.createElement('canvas');
    const operationsCanvas = document.createElement('canvas');
    const container = makeContainer();

    const { result, rerender, unmount } = renderHook(
      ({ document }: { document: MapDocumentV4 }) =>
        useRasterViewport({
          document,
          probe: vi.fn(() => true),
          createRenderer: vi.fn(() => makeRenderer()),
          createOperationsRenderer,
        }),
      { initialProps: { document: DOCUMENT } },
    );

    act(() => {
      result.current.setCanvasRef(canvas);
      result.current.setOperationsCanvasRef(operationsCanvas);
      result.current.setContainerRef(container);
    });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
      expect(result.current.viewport).toEqual({ width: 1_000, height: 600 });
    });
    await waitFor(() => {
      expect(operationsDraw).toHaveBeenCalled();
    });

    const cameraBefore = result.current.camera;

    operationsDraw.mockClear();
    rerender({ document: UPDATED_DOCUMENT });

    expect(operationsDraw).toHaveBeenCalledTimes(1);
    expect(operationsDraw).toHaveBeenLastCalledWith({
      camera: cameraBefore,
      viewport: { width: 1_000, height: 600 },
      document: UPDATED_DOCUMENT,
      preview: null,
    });

    // A encuadre completo el papel cabe en el viewport y el centro está fijado;
    // al 100 % hay margen real de paneo.
    act(() => {
      result.current.actions.actualSize();
    });

    const cameraBeforePan = result.current.camera;

    operationsDraw.mockClear();
    act(() => {
      result.current.actions.pan(40, 20);
    });

    expect(result.current.camera.centerX).not.toBe(cameraBeforePan.centerX);
    expect(operationsDraw).toHaveBeenCalledTimes(1);
    expect(operationsDraw).toHaveBeenLastCalledWith({
      camera: result.current.camera,
      viewport: { width: 1_000, height: 600 },
      document: UPDATED_DOCUMENT,
      preview: null,
    });

    unmount();
  });

  it('redimensiona y repinta el overlay con el contenedor y el evento resize del DPR', async () => {
    const observer = stubResizeObserver();
    const operations = makeOperationsRenderer();
    const operationsResize = vi.mocked(operations.resize);
    const operationsDraw = vi.mocked(operations.draw);
    const createOperationsRenderer = vi.fn(() => operations);
    const canvas = document.createElement('canvas');
    const operationsCanvas = document.createElement('canvas');
    const container = makeContainer();

    const { result, unmount } = renderHook(() =>
      useRasterViewport({
        document: DOCUMENT,
        probe: vi.fn(() => true),
        createRenderer: vi.fn(() => makeRenderer()),
        createOperationsRenderer,
      }),
    );

    act(() => {
      result.current.setCanvasRef(canvas);
      result.current.setOperationsCanvasRef(operationsCanvas);
      result.current.setContainerRef(container);
    });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
      expect(result.current.viewport).toEqual({ width: 1_000, height: 600 });
    });

    const callback = observer.callback();

    expect(callback).not.toBeNull();

    act(() => {
      callback?.(resizeEntry(800, 500), {} as ResizeObserver);
    });

    await waitFor(() => {
      expect(result.current.viewport).toEqual({ width: 800, height: 500 });
    });
    expect(operationsResize).toHaveBeenLastCalledWith(
      800,
      500,
      window.devicePixelRatio,
    );

    operationsDraw.mockClear();
    vi.stubGlobal('devicePixelRatio', 2);

    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    expect(operationsResize).toHaveBeenLastCalledWith(800, 500, 2);
    expect(operationsDraw).toHaveBeenCalledTimes(1);
    expect(operationsDraw).toHaveBeenLastCalledWith({
      camera: result.current.camera,
      viewport: { width: 800, height: 500 },
      document: DOCUMENT,
      preview: null,
    });

    unmount();
  });

  it('al desmontar libera el overlay y deja de repintar', async () => {
    stubResizeObserver();
    const operations = makeOperationsRenderer();
    const operationsDraw = vi.mocked(operations.draw);
    const operationsResize = vi.mocked(operations.resize);
    const createOperationsRenderer = vi.fn(() => operations);
    const canvas = document.createElement('canvas');
    const operationsCanvas = document.createElement('canvas');
    const container = makeContainer();

    const { result, unmount } = renderHook(() =>
      useRasterViewport({
        document: DOCUMENT,
        probe: vi.fn(() => true),
        createRenderer: vi.fn(() => makeRenderer()),
        createOperationsRenderer,
      }),
    );

    act(() => {
      result.current.setCanvasRef(canvas);
      result.current.setOperationsCanvasRef(operationsCanvas);
      result.current.setContainerRef(container);
    });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
      expect(operationsDraw).toHaveBeenCalled();
    });

    unmount();

    expect(operations.dispose).toHaveBeenCalledTimes(1);

    const drawCalls = operationsDraw.mock.calls.length;
    const resizeCalls = operationsResize.mock.calls.length;

    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    expect(operationsDraw).toHaveBeenCalledTimes(drawCalls);
    expect(operationsResize).toHaveBeenCalledTimes(resizeCalls);
  });

  it('si la fábrica devuelve null el hook sigue funcionando sin overlay', async () => {
    stubResizeObserver();
    const renderer = makeRenderer();
    const createOperationsRenderer = vi.fn(() => null);
    const canvas = document.createElement('canvas');
    const operationsCanvas = document.createElement('canvas');
    const container = makeContainer();

    const { result, unmount } = renderHook(() =>
      useRasterViewport({
        document: DOCUMENT,
        probe: vi.fn(() => true),
        createRenderer: vi.fn(() => renderer),
        createOperationsRenderer,
      }),
    );

    act(() => {
      result.current.setCanvasRef(canvas);
      result.current.setOperationsCanvasRef(operationsCanvas);
      result.current.setContainerRef(container);
    });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
      expect(result.current.viewport).toEqual({ width: 1_000, height: 600 });
    });

    expect(createOperationsRenderer).toHaveBeenCalledWith(operationsCanvas);

    const scaleBefore = result.current.camera.scale;

    act(() => {
      result.current.actions.zoomIn();
    });

    expect(result.current.camera.scale).toBeGreaterThan(scaleBefore);
    expect(renderer.draw).toHaveBeenCalled();

    unmount();
  });
});
