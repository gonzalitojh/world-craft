import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useRasterViewport } from '@/renderer/raster/use-raster-viewport';
import type { RasterWebglRenderer } from '@/renderer/raster/webgl2-renderer';
import { createEmptyMapDocumentV4 } from '@/shared/maps/document-v4';

const DOCUMENT = createEmptyMapDocumentV4();

function makeRenderer(): RasterWebglRenderer {
  return {
    resize: vi.fn(),
    draw: vi.fn(),
    dispose: vi.fn(),
  };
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
