/**
 * Integración de las costas con el renderer de operaciones v4 (#469).
 *
 * Comprueba la composición real de `createRasterOperationsRenderer`: las costas
 * se blitean después del pincel de su capa, en el orden Z del documento y con
 * la opacidad de capa vigente, y una capa oculta no dibuja ni su pincel ni su
 * costa. Los dobles de canvas graban las llamadas, igual que la suite del
 * renderer de operaciones.
 */
import { describe, expect, it } from 'vitest';

import type { RasterCamera, RasterViewport } from '@/renderer/raster/camera';
import {
  createRasterOperationsRenderer,
  type RasterOperationsRenderer,
  type RasterOperationsScene,
} from '@/renderer/raster/operations-renderer';
import {
  MAP_DOCUMENT_V4_BASE_BACKGROUNDS,
  createDefaultMapV4Layers,
  createEmptyMapDocumentV4,
  type MapDocumentV4,
  type MapV4BrushOperation,
  type MapV4Layer,
  type MapV4LayerId,
} from '@/shared/maps/document-v4';

const VIEWPORT: RasterViewport = { width: 200, height: 200 };

/** Cámara que centra el documento de 128×96 en el viewport. */
const CAMERA: RasterCamera = { centerX: 64, centerY: 48, scale: 1 };

/** Llamada grabada con el `globalAlpha` vigente en ese instante. */
interface RecordedCall {
  readonly method: string;
  readonly args: readonly unknown[];
  readonly globalAlpha: number;
}

type RecordingContext = CanvasRenderingContext2D & {
  readonly calls: RecordedCall[];
  reset(): void;
};

interface CanvasDouble {
  readonly canvas: HTMLCanvasElement;
  readonly context: RecordingContext;
}

/**
 * Contexto grabador con pila de `globalAlpha` para `save`/`restore`.
 *
 * No modela la matriz de transformación: las llamadas se comparan por identidad
 * de la fuente y por el alfa vigente, que es lo que decide el orden y la
 * opacidad de la composición.
 */
function createRecordingContext(): RecordingContext {
  const calls: RecordedCall[] = [];
  const alphaStack: number[] = [];
  let globalAlpha = 1;
  const target: Record<string, unknown> = {};

  const record = (method: string, args: readonly unknown[]): void => {
    calls.push({ method, args, globalAlpha });
  };

  Object.defineProperty(target, 'globalAlpha', {
    enumerable: true,
    configurable: true,
    get: () => globalAlpha,
    set: (value: number) => {
      globalAlpha = value;
    },
  });

  const methods: Record<string, (...args: never[]) => unknown> = {
    save: () => {
      record('save', []);
      alphaStack.push(globalAlpha);
    },
    restore: () => {
      record('restore', []);
      globalAlpha = alphaStack.pop() ?? 1;
    },
    setTransform: (...args) => record('setTransform', args),
    clearRect: (...args) => record('clearRect', args),
    rect: (...args) => record('rect', args),
    clip: (...args) => record('clip', args),
    drawImage: (...args) => record('drawImage', args),
    beginPath: (...args) => record('beginPath', args),
    arc: (...args) => record('arc', args),
    fill: (...args) => record('fill', args),
    stroke: (...args) => record('stroke', args),
    fillText: (...args) => record('fillText', args),
    strokeText: (...args) => record('strokeText', args),
    moveTo: (...args) => record('moveTo', args),
    lineTo: (...args) => record('lineTo', args),
    closePath: (...args) => record('closePath', args),
    translate: (...args) => record('translate', args),
    rotate: (...args) => record('rotate', args),
    scale: (...args) => record('scale', args),
    createImageData: (width: number, height: number) =>
      ({
        data: new Uint8ClampedArray(width * height * 4),
        width,
        height,
      }) as unknown as ImageData,
    putImageData: (...args) => record('putImageData', args),
  };

  for (const [name, implementation] of Object.entries(methods)) {
    target[name] = implementation;
  }

  target['calls'] = calls;
  target['reset'] = (): void => {
    calls.length = 0;
  };

  return target as unknown as RecordingContext;
}

function createCanvasDouble(): CanvasDouble {
  const context = createRecordingContext();
  const canvas = {
    width: 0,
    height: 0,
    ownerDocument: null,
    getContext: (kind: string): CanvasRenderingContext2D | null =>
      kind === '2d' ? context : null,
  } as unknown as HTMLCanvasElement;

  return { canvas, context };
}

interface Harness {
  readonly renderer: RasterOperationsRenderer;
  readonly context: RecordingContext;
  readonly offscreens: CanvasDouble[];
}

function createHarness(): Harness {
  const main = createCanvasDouble();
  const offscreens: CanvasDouble[] = [];
  const renderer = createRasterOperationsRenderer(main.canvas, {
    createCanvas: () => {
      const offscreen = createCanvasDouble();

      offscreens.push(offscreen);

      return offscreen.canvas;
    },
  });

  if (renderer === null) {
    throw new Error(
      'El renderer Canvas2D no se creó en el doble de la prueba.',
    );
  }

  return { renderer, context: main.context, offscreens };
}

/** Canvas offscreen enésimo; falla si aún no se creó. */
function offscreenAt(harness: Harness, index: number): CanvasDouble {
  const offscreen = harness.offscreens[index];

  if (offscreen === undefined) {
    throw new Error(`El offscreen ${index} no existe.`);
  }

  return offscreen;
}

function callsOf(
  context: RecordingContext,
  method: string,
): readonly RecordedCall[] {
  return context.calls.filter((call) => call.method === method);
}

/** Capas canónicas con overrides por capa. */
function layersWith(
  overrides: Partial<
    Record<MapV4LayerId, Partial<Omit<MapV4Layer, 'id'>>>
  > = {},
): readonly MapV4Layer[] {
  return createDefaultMapV4Layers().map((layer) => ({
    ...layer,
    ...overrides[layer.id],
  }));
}

const TERRAIN_STROKE: MapV4BrushOperation = {
  kind: 'brush',
  id: 'terrain-1',
  layerId: 'terrain',
  seed: 11,
  points: [{ x: 64, y: 48 }],
  size: 24,
  opacity: 1,
  roughness: 0,
  density: 1,
  color: '#336699',
  variant: 0,
};

const WATER_STROKE: MapV4BrushOperation = {
  ...TERRAIN_STROKE,
  id: 'water-1',
  layerId: 'water',
  seed: 12,
  size: 8,
  color: '#225588',
};

/** Documento pequeño para que el relleno de costas quepa en un update. */
function documentWith(layers: readonly MapV4Layer[]): MapDocumentV4 {
  return createEmptyMapDocumentV4({
    canvas: {
      width: 128,
      height: 96,
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    },
    layers,
    operations: [TERRAIN_STROKE, WATER_STROKE],
  });
}

function sceneWith(document: MapDocumentV4): RasterOperationsScene {
  return { camera: CAMERA, viewport: VIEWPORT, document };
}

describe('costas integradas en el renderer de operaciones', () => {
  it('blitea las costas tras el pincel de su capa, en orden Z y con su opacidad', () => {
    const document = documentWith(
      layersWith({ terrain: { opacity: 0.7 }, water: { opacity: 0.5 } }),
    );
    const harness = createHarness();

    harness.renderer.resize(200, 200, 1);
    harness.renderer.draw(sceneWith(document));

    // El update de costas corre antes del bucle de capas: [0] costa de
    // terreno, [1] costa de agua, [2] cache del pincel de terreno, [3] buffer
    // de pintura y [4] cache del pincel de agua.
    const terrainCoast = offscreenAt(harness, 0);
    const waterCoast = offscreenAt(harness, 1);
    const terrainBrush = offscreenAt(harness, 2);
    const waterBrush = offscreenAt(harness, 4);

    const blits = callsOf(harness.context, 'drawImage');

    expect(blits.map((call) => call.args[0])).toEqual([
      terrainBrush.canvas,
      terrainCoast.canvas,
      waterBrush.canvas,
      waterCoast.canvas,
    ]);
    // La opacidad de capa está vigente al blitear la costa de cada capa.
    expect(blits[1]?.globalAlpha).toBe(0.7);
    expect(blits[3]?.globalAlpha).toBe(0.5);
  });

  it('ocultar la capa de agua no dibuja su pincel ni su costa', () => {
    const document = documentWith(layersWith());
    const harness = createHarness();

    harness.renderer.resize(200, 200, 1);
    harness.renderer.draw(sceneWith(document));

    const waterBrush = offscreenAt(harness, 4);
    const terrainCoast = offscreenAt(harness, 0);
    const waterCoast = offscreenAt(harness, 1);
    const hidden: MapDocumentV4 = {
      ...document,
      layers: layersWith({ water: { visible: false } }),
    };

    harness.context.reset();
    harness.renderer.draw(sceneWith(hidden));

    const sources = callsOf(harness.context, 'drawImage').map(
      (call) => call.args[0],
    );

    expect(sources).toContain(terrainCoast.canvas);
    expect(sources).not.toContain(waterCoast.canvas);
    expect(sources).not.toContain(waterBrush.canvas);
  });

  it('draw no muta el documento', () => {
    const document = documentWith(layersWith());
    const harness = createHarness();
    const operations = document.operations;
    const layers = document.layers;
    const before = JSON.stringify(document);

    harness.renderer.resize(200, 200, 1);
    harness.renderer.draw(sceneWith(document));

    expect(document.operations).toBe(operations);
    expect(document.layers).toBe(layers);
    expect(JSON.stringify(document)).toBe(before);
  });
});
