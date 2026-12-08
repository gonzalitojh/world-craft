/**
 * Exportación PNG del documento raster v4 (#220).
 *
 * El módulo se prueba con un canvas y un renderer dobles: aquí interesa el
 * contrato (escena 1:1, fondo compuesto detrás, serialización y límites), no
 * volver a verificar el renderer de operaciones, que tiene su propia suite.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  exportRasterMapPng,
  exportRasterMapThumbnail,
} from '@/renderer/raster/export-png';
import type { RasterOperationsRenderer } from '@/renderer/raster/operations-renderer';
import {
  MAP_EXPORT_MAX_BYTES,
  MAP_THUMBNAIL_MAX_BYTES,
} from '@/shared/contracts/maps';
import {
  MAP_DOCUMENT_V4_BACKGROUND_COLOR,
  createEmptyMapDocumentV4,
} from '@/shared/maps/document-v4';

interface FakeContext {
  globalCompositeOperation: GlobalCompositeOperation;
  fillStyle: string;
  fillRect: ReturnType<typeof vi.fn>;
}

interface FakeCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly context: FakeContext;
}

function createFakeCanvas(
  options: {
    readonly context?: FakeContext | null;
    readonly toBlob?: (callback: BlobCallback) => void;
  } = {},
): FakeCanvas {
  const context: FakeContext =
    options.context === undefined
      ? {
          globalCompositeOperation: 'source-over',
          fillStyle: '#000000',
          fillRect: vi.fn(),
        }
      : (options.context as FakeContext);
  const toBlob =
    options.toBlob ??
    ((callback: BlobCallback): void => {
      callback(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]));
    });
  const canvas = {
    width: 0,
    height: 0,
    getContext: (kind: string): FakeContext | null =>
      kind === '2d' ? context : null,
    toBlob: (callback: BlobCallback): void => {
      toBlob(callback);
    },
  } as unknown as HTMLCanvasElement;

  return { canvas, context };
}

function createRendererDouble(): {
  readonly renderer: RasterOperationsRenderer;
  readonly draw: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
} {
  const draw = vi.fn();
  const dispose = vi.fn();

  return {
    draw,
    dispose,
    renderer: {
      resize: vi.fn(),
      draw,
      dispose,
    },
  };
}

describe('exportación PNG raster: composición', () => {
  it('dibuja a escala 1:1 y compone el fondo del documento detrás', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas();
    const renderer = createRendererDouble();
    const events: string[] = [];

    renderer.draw.mockImplementation(() => {
      events.push('draw');
    });
    canvas.context.fillRect.mockImplementation(() => {
      events.push('fill');
    });

    const result = await exportRasterMapPng(document, 'Costa norte', {
      createCanvas: () => canvas.canvas,
      createRenderer: () => renderer.renderer,
    });

    expect(result).toMatchObject({
      status: 'ready',
      suggestedName: 'Costa norte',
    });
    expect(canvas.canvas.width).toBe(document.canvas.width);
    expect(canvas.canvas.height).toBe(document.canvas.height);
    expect(renderer.draw).toHaveBeenCalledWith({
      camera: {
        centerX: document.canvas.width / 2,
        centerY: document.canvas.height / 2,
        scale: 1,
      },
      viewport: {
        width: document.canvas.width,
        height: document.canvas.height,
      },
      document,
    });
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(canvas.context.fillStyle).toBe(MAP_DOCUMENT_V4_BACKGROUND_COLOR);
    expect(canvas.context.fillRect).toHaveBeenCalledWith(
      0,
      0,
      document.canvas.width,
      document.canvas.height,
    );
    // El fondo se pinta después para no tapar las operaciones.
    expect(events).toEqual(['draw', 'fill']);
  });

  it('normaliza el nombre sugerido y devuelve los bytes del PNG', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas();
    const renderer = createRendererDouble();

    const result = await exportRasterMapPng(document, 'Costa/Norte', {
      createCanvas: () => canvas.canvas,
      createRenderer: () => renderer.renderer,
    });

    expect(result.status).toBe('ready');

    if (result.status !== 'ready') {
      throw new Error('La exportación debería estar lista.');
    }

    expect(result.suggestedName).toBe('Costa Norte');
    expect(Array.from(result.content)).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('devuelve «demasiado grande» sin tocar el documento por encima del máximo', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas({
      toBlob: (callback) => {
        callback({
          size: MAP_EXPORT_MAX_BYTES.png + 1,
          arrayBuffer: async () =>
            new ArrayBuffer(MAP_EXPORT_MAX_BYTES.png + 1),
        } as Blob);
      },
    });
    const renderer = createRendererDouble();

    const result = await exportRasterMapPng(document, 'Costa', {
      createCanvas: () => canvas.canvas,
      createRenderer: () => renderer.renderer,
    });

    expect(result).toEqual({ status: 'too-large' });
  });

  it('devuelve «no disponible» sin contexto 2D', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas({ context: null });
    const createRenderer = vi.fn();

    const result = await exportRasterMapPng(document, 'Costa', {
      createCanvas: () => canvas.canvas,
      createRenderer,
    });

    expect(result).toEqual({ status: 'unavailable' });
    expect(createRenderer).not.toHaveBeenCalled();
  });

  it('devuelve «no disponible» si el canvas no puede serializar el PNG', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas({
      toBlob: (callback) => {
        callback(null);
      },
    });
    const renderer = createRendererDouble();

    const result = await exportRasterMapPng(document, 'Costa', {
      createCanvas: () => canvas.canvas,
      createRenderer: () => renderer.renderer,
    });

    expect(result).toEqual({ status: 'unavailable' });
  });

  it('devuelve «no disponible» si el renderer no se puede crear', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas();

    const result = await exportRasterMapPng(document, 'Costa', {
      createCanvas: () => canvas.canvas,
      createRenderer: () => null,
    });

    expect(result).toEqual({ status: 'unavailable' });
  });
});

describe('exportación PNG raster: miniatura del mapa (#221)', () => {
  it('compone 960×540 con el documento centrado y escalado y el fondo detrás', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas();
    const renderer = createRendererDouble();
    const events: string[] = [];

    renderer.draw.mockImplementation(() => {
      events.push('draw');
    });
    canvas.context.fillRect.mockImplementation(() => {
      events.push('fill');
    });

    const result = await exportRasterMapThumbnail(document, {
      createCanvas: () => canvas.canvas,
      createRenderer: () => renderer.renderer,
    });

    expect(result.status).toBe('ready');
    expect(canvas.canvas.width).toBe(960);
    expect(canvas.canvas.height).toBe(540);
    expect(renderer.draw).toHaveBeenCalledWith({
      camera: {
        centerX: 1024,
        centerY: 576,
        scale: 0.46875,
      },
      viewport: { width: 960, height: 540 },
      document,
    });
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(canvas.context.globalCompositeOperation).toBe('source-over');
    expect(canvas.context.fillStyle).toBe(document.canvas.background);
    expect(canvas.context.fillRect).toHaveBeenCalledWith(0, 0, 960, 540);
    // El renderer pinta primero y el fondo se compone después por debajo.
    expect(events).toEqual(['draw', 'fill']);
  });

  it('devuelve «lista» con los bytes del PNG', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas();
    const renderer = createRendererDouble();

    const result = await exportRasterMapThumbnail(document, {
      createCanvas: () => canvas.canvas,
      createRenderer: () => renderer.renderer,
    });

    expect(result).toMatchObject({ status: 'ready' });

    if (result.status !== 'ready') {
      throw new Error('La miniatura debería estar lista.');
    }

    expect(Array.from(result.content)).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('devuelve «demasiado grande» por encima del máximo de miniaturas', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas({
      toBlob: (callback) => {
        callback({
          size: MAP_THUMBNAIL_MAX_BYTES + 1,
          arrayBuffer: async () => new ArrayBuffer(MAP_THUMBNAIL_MAX_BYTES + 1),
        } as Blob);
      },
    });
    const renderer = createRendererDouble();

    const result = await exportRasterMapThumbnail(document, {
      createCanvas: () => canvas.canvas,
      createRenderer: () => renderer.renderer,
    });

    expect(result).toEqual({ status: 'too-large' });
  });

  it('devuelve «no disponible» sin contexto 2D sin crear el renderer', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas({ context: null });
    const createRenderer = vi.fn();

    const result = await exportRasterMapThumbnail(document, {
      createCanvas: () => canvas.canvas,
      createRenderer,
    });

    expect(result).toEqual({ status: 'unavailable' });
    expect(createRenderer).not.toHaveBeenCalled();
  });

  it('devuelve «no disponible» si el renderer no se puede crear', async () => {
    const document = createEmptyMapDocumentV4();
    const canvas = createFakeCanvas();

    const result = await exportRasterMapThumbnail(document, {
      createCanvas: () => canvas.canvas,
      createRenderer: () => null,
    });

    expect(result).toEqual({ status: 'unavailable' });
  });
});
