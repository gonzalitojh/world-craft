/**
 * Renderer de costas incrementales del raster v4 (#469).
 *
 * Vive en la suite de componentes porque usa tipos de Canvas2D; jsdom no tiene
 * canvas real, así que los dobles graban cada llamada (`clearRect`,
 * `drawImage`, `createImageData`, `putImageData`) y acumulan los píxeles
 * escritos para poder comparar el contenido final de cada canvas efecto sin
 * rasterizar.
 */
import { describe, expect, it } from 'vitest';

import {
  COAST_MAX_DISTANCE,
  createCoastRenderer,
  type CoastRenderer,
} from '@/renderer/raster/coast-renderer';
import {
  MAP_DOCUMENT_V4_BASE_BACKGROUNDS,
  createDefaultMapV4Layers,
  createEmptyMapDocumentV4,
  type MapDocumentV4,
  type MapV4BrushOperation,
  type MapV4Layer,
  type MapV4LayerId,
  type MapV4Operation,
} from '@/shared/maps/document-v4';
import {
  expandBoundsV4,
  operationBoundsV4,
  unionBoundsV4,
  type MapV4Rect,
} from '@/shared/maps/geometry-v4';

const CANVAS_WIDTH = 64;
const CANVAS_HEIGHT = 64;

/** RGB del borde y la sombra de tierra. */
const LAND_RGB = '74,60,38';

/** Colores del efecto de agua: contorno, espuma y las tres batimetrías. */
const WATER_RGB_LIST = [
  '22,60,80',
  '255,255,255',
  '86,150,176',
  '58,118,150',
  '34,86,122',
] as const;

const WATER_RGB = new Set<string>(WATER_RGB_LIST);

/** Resultado del `getContext` del canvas doble. */
type ContextResult = 'context' | 'null' | 'throw';

/** Rectángulo grabado por un `putImageData`. */
interface RecordedPut {
  readonly image: ImageData;
  readonly x: number;
  readonly y: number;
}

/** Rectángulo grabado por un `clearRect`. */
interface RecordedClear {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Fuente y destino grabados por un `drawImage`. */
interface RecordedDraw {
  readonly source: unknown;
  readonly x: number;
  readonly y: number;
}

/** Escritura de una propiedad del contexto. */
interface RecordedWrite {
  readonly property: string;
  readonly value: unknown;
}

/** Canvas doble con su contexto grabador y los píxeles acumulados. */
interface RecordingSurface {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly puts: RecordedPut[];
  readonly clears: RecordedClear[];
  readonly draws: RecordedDraw[];
  readonly writes: RecordedWrite[];
  /** Píxeles RGBA acumulados tras `putImageData` y `clearRect`. */
  pixels(): Uint8ClampedArray;
}

/**
 * Crea un canvas doble con contexto grabador.
 *
 * El bitmap se modela como un búfer RGBA: asignar `width`/`height` lo reinicia
 * como el canvas real, `putImageData` copia la imagen y `clearRect` la pone a
 * cero. Con `contextResult` se simula un canvas sin contexto 2D o cuyo
 * `getContext` lanza.
 */
function createRecordingSurface(
  contextResult: ContextResult = 'context',
): RecordingSurface {
  const puts: RecordedPut[] = [];
  const clears: RecordedClear[] = [];
  const draws: RecordedDraw[] = [];
  const writes: RecordedWrite[] = [];
  let width = 0;
  let height = 0;
  let bitmap = new Uint8ClampedArray(0);

  const resize = (): void => {
    bitmap = new Uint8ClampedArray(width * height * 4);
  };

  const clearRegion = (x: number, y: number, w: number, h: number): void => {
    const left = Math.max(0, x);
    const right = Math.min(width, x + w);
    const top = Math.max(0, y);
    const bottom = Math.min(height, y + h);

    for (let row = top; row < bottom; row += 1) {
      if (right > left) {
        bitmap.fill(0, (row * width + left) * 4, (row * width + right) * 4);
      }
    }
  };

  const writeImage = (image: ImageData, x: number, y: number): void => {
    for (let row = 0; row < image.height; row += 1) {
      const targetY = y + row;

      if (targetY < 0 || targetY >= height) {
        continue;
      }

      for (let column = 0; column < image.width; column += 1) {
        const targetX = x + column;

        if (targetX < 0 || targetX >= width) {
          continue;
        }

        const source = (row * image.width + column) * 4;
        const target = (targetY * width + targetX) * 4;

        for (let channel = 0; channel < 4; channel += 1) {
          bitmap[target + channel] = image.data[source + channel] ?? 0;
        }
      }
    }
  };

  const target: Record<string, unknown> = {
    clearRect: (x: number, y: number, w: number, h: number): void => {
      clears.push({ x, y, width: w, height: h });
      clearRegion(x, y, w, h);
    },
    drawImage: (source: unknown, x: number, y: number): void => {
      draws.push({ source, x, y });
    },
    createImageData: (w: number, h: number): ImageData =>
      ({
        data: new Uint8ClampedArray(w * h * 4),
        width: w,
        height: h,
      }) as unknown as ImageData,
    putImageData: (image: ImageData, x: number, y: number): void => {
      puts.push({ image, x, y });
      writeImage(image, x, y);
    },
  };

  Object.defineProperty(target, 'globalAlpha', {
    enumerable: true,
    configurable: true,
    get: () => 1,
    set: (value: unknown) => {
      writes.push({ property: 'globalAlpha', value });
    },
  });

  const canvasTarget: Record<string, unknown> = {
    getContext: (kind: string): unknown => {
      if (kind !== '2d') {
        return null;
      }

      if (contextResult === 'throw') {
        throw new Error('contexto no disponible');
      }

      return contextResult === 'null' ? null : target;
    },
  };

  Object.defineProperty(canvasTarget, 'width', {
    enumerable: true,
    configurable: true,
    get: () => width,
    set: (value: number) => {
      width = value;
      resize();
    },
  });

  Object.defineProperty(canvasTarget, 'height', {
    enumerable: true,
    configurable: true,
    get: () => height,
    set: (value: number) => {
      height = value;
      resize();
    },
  });

  return {
    canvas: canvasTarget as unknown as HTMLCanvasElement,
    context: target as unknown as CanvasRenderingContext2D,
    puts,
    clears,
    draws,
    writes,
    pixels: () => bitmap,
  };
}

interface HarnessOptions {
  readonly contextResult?: ContextResult;
  readonly createCanvasThrows?: boolean;
  readonly pixelBudget?: number;
}

interface CoastHarness {
  readonly renderer: CoastRenderer;
  readonly surfaces: RecordingSurface[];
}

/** Crea el renderer con una fábrica doble que colecciona los canvas efecto. */
function createHarness(options: HarnessOptions = {}): CoastHarness {
  const surfaces: RecordingSurface[] = [];
  const renderer = createCoastRenderer({
    createCanvas: () => {
      if (options.createCanvasThrows === true) {
        throw new Error('sin canvas');
      }

      const surface = createRecordingSurface(
        options.contextResult ?? 'context',
      );

      surfaces.push(surface);

      return surface.canvas;
    },
    ...(options.pixelBudget === undefined
      ? {}
      : { pixelBudget: options.pixelBudget }),
  });

  return { renderer, surfaces };
}

/** Canvas efecto enésimo; falla si aún no se creó. */
function surfaceAt(harness: CoastHarness, index: number): RecordingSurface {
  const surface = harness.surfaces[index];

  if (surface === undefined) {
    throw new Error(`El canvas efecto ${index} no existe.`);
  }

  return surface;
}

/** Rectángulos escritos con `putImageData`. */
function putRects(surface: RecordingSurface): MapV4Rect[] {
  return surface.puts.map((put) => ({
    x: put.x,
    y: put.y,
    width: put.image.width,
    height: put.image.height,
  }));
}

/** Último `putImageData` de un canvas; falla si no hay ninguno. */
function lastPut(surface: RecordingSurface): RecordedPut {
  const put = surface.puts[surface.puts.length - 1];

  if (put === undefined) {
    throw new Error('El canvas no tiene putImageData.');
  }

  return put;
}

/** RGB (`r,g,b`) de cada píxel no transparente escrito. */
function paintedColors(puts: readonly RecordedPut[]): Set<string> {
  const colors = new Set<string>();

  for (const put of puts) {
    const data = put.image.data;

    for (let offset = 0; offset < data.length; offset += 4) {
      if ((data[offset + 3] ?? 0) === 0) {
        continue;
      }

      colors.add(
        `${data[offset] ?? 0},${data[offset + 1] ?? 0},${data[offset + 2] ?? 0}`,
      );
    }
  }

  return colors;
}

/** Indica si `inner` cabe dentro de `outer`. */
function contains(outer: MapV4Rect, inner: MapV4Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** Solape con área positiva entre dos rectángulos. */
function intersects(a: MapV4Rect, b: MapV4Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/** Compara bitmaps RGBA contando las diferencias para un fallo legible. */
function expectSamePixels(
  actual: Uint8ClampedArray,
  expected: Uint8ClampedArray,
): void {
  expect(actual.length).toBe(expected.length);

  const mismatches: number[] = [];

  for (let index = 0; index < expected.length; index += 1) {
    if (actual[index] !== expected[index]) {
      mismatches.push(index);
    }
  }

  expect(mismatches.slice(0, 8), 'píxeles distintos').toEqual([]);
}

/**
 * Actualiza el renderer.
 *
 * Sin debounce, un solo update procesa los cambios de un documento pequeño;
 * `times` se usa donde interesa comprobar que repetir no vuelve a pintar.
 */
function settle(
  renderer: CoastRenderer,
  document: MapDocumentV4,
  times = 1,
): void {
  for (let index = 0; index < times; index += 1) {
    renderer.update(document);
  }
}

/** Recorta un rectángulo a píxeles enteros dentro del canvas, como el renderer. */
function clipToCanvas(rect: MapV4Rect): MapV4Rect {
  const left = Math.max(0, Math.floor(rect.x));
  const top = Math.max(0, Math.floor(rect.y));
  const right = Math.min(CANVAS_WIDTH, Math.ceil(rect.x + rect.width));
  const bottom = Math.min(CANVAS_HEIGHT, Math.ceil(rect.y + rect.height));

  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

/** Rectángulo efecto que corresponde a un trozo de máscara. */
function effectRectOf(chunk: MapV4Rect): MapV4Rect {
  return clipToCanvas(expandBoundsV4(chunk, COAST_MAX_DISTANCE));
}

/**
 * Coste de un trozo según el contrato: área de máscara más área del efecto
 * ampliado y recortado al canvas.
 */
function bandCost(chunk: MapV4Rect): number {
  const effect = effectRectOf(chunk);

  return chunk.width * chunk.height + effect.width * effect.height;
}

/**
 * Plan de bandas esperado para un rect sucio: en cada paso, el máximo de filas
 * cuyo coste cabe en el presupuesto (mínimo una fila).
 *
 * Repite en la prueba la regla documentada del troceo para comprobar la
 * búsqueda binaria del renderer sin depender de sus números internos.
 */
function planBands(rect: MapV4Rect, budget: number): MapV4Rect[] {
  const bands: MapV4Rect[] = [];
  let remaining = rect;

  while (remaining.height > 0) {
    let rows = 1;

    for (let candidate = 2; candidate <= remaining.height; candidate += 1) {
      if (bandCost({ ...remaining, height: candidate }) > budget) {
        break;
      }

      rows = candidate;
    }

    bands.push({ ...remaining, height: rows });
    remaining = {
      x: remaining.x,
      y: remaining.y + rows,
      width: remaining.width,
      height: remaining.height - rows,
    };
  }

  return bands;
}

/** Rectángulo de un `putImageData`. */
function rectOfPut(put: RecordedPut): MapV4Rect {
  return {
    x: put.x,
    y: put.y,
    width: put.image.width,
    height: put.image.height,
  };
}

/** Rectángulo de un `clearRect`. */
function rectOfClear(clear: RecordedClear): MapV4Rect {
  return {
    x: clear.x,
    y: clear.y,
    width: clear.width,
    height: clear.height,
  };
}

/** Offset del primer píxel opaco dentro de un rectángulo; `null` si no hay. */
function firstPaintedOffset(
  bitmap: Uint8ClampedArray,
  rect: MapV4Rect,
): number | null {
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      const offset = (y * CANVAS_WIDTH + x) * 4 + 3;

      if ((bitmap[offset] ?? 0) > 0) {
        return offset;
      }
    }
  }

  return null;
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

/** Trazo de pincel determinista con radio y capa controlables. */
function brush(
  overrides: Partial<MapV4BrushOperation> = {},
): MapV4BrushOperation {
  return {
    kind: 'brush',
    id: 'brush-1',
    layerId: 'terrain',
    seed: 7,
    points: [{ x: 32, y: 32 }],
    size: 12,
    opacity: 1,
    roughness: 0,
    density: 1,
    color: '#336699',
    variant: 0,
    ...overrides,
  };
}

/** Documento de 64×64 con las operaciones y el fondo indicados. */
function documentWith(
  operations: readonly MapV4Operation[],
  options: {
    readonly background?: string;
    readonly layers?: readonly MapV4Layer[];
  } = {},
): MapDocumentV4 {
  return createEmptyMapDocumentV4({
    canvas: {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      background: options.background ?? MAP_DOCUMENT_V4_BASE_BACKGROUNDS.land,
    },
    ...(options.layers === undefined ? {} : { layers: options.layers }),
    operations,
  });
}

describe('renderer de costas: contextos ausentes', () => {
  it('no lanza ni pinta si createCanvas lanza', () => {
    const harness = createHarness({ createCanvasThrows: true });
    const target = createRecordingSurface();
    const document = documentWith([brush()], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });

    expect(() => settle(harness.renderer, document)).not.toThrow();
    expect(harness.surfaces).toHaveLength(0);
    expect(() =>
      harness.renderer.drawLayer(target.context, 'terrain'),
    ).not.toThrow();
    expect(target.draws).toHaveLength(0);

    harness.renderer.dispose();
  });

  it('no pinta ni lanza si falta el contexto 2D o getContext lanza', () => {
    const document = documentWith([brush()], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });

    for (const contextResult of ['null', 'throw'] as const) {
      const harness = createHarness({ contextResult });
      const target = createRecordingSurface();

      expect(() => settle(harness.renderer, document)).not.toThrow();

      for (const surface of harness.surfaces) {
        expect(surface.puts).toHaveLength(0);
      }

      expect(() =>
        harness.renderer.drawLayer(target.context, 'water'),
      ).not.toThrow();
      expect(target.draws).toHaveLength(0);

      harness.renderer.dispose();
    }
  });
});

describe('renderer de costas: máscara derivada', () => {
  it('deriva una isla con fondo mar y trazo de terreno', () => {
    const harness = createHarness();
    const document = documentWith([brush()], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });

    settle(harness.renderer, document);

    const terrainColors = paintedColors(surfaceAt(harness, 0).puts);
    const waterColors = paintedColors(surfaceAt(harness, 1).puts);

    // El borde y la sombra de tierra se pintan en el canvas de terreno.
    expect(terrainColors).toContain(LAND_RGB);

    // El contorno, la espuma y la batimetría se pintan en el canvas de agua.
    for (const color of WATER_RGB_LIST) {
      expect(waterColors, `color de agua ${color}`).toContain(color);
    }
  });

  it('separa por capa los colores de tierra y agua', () => {
    const harness = createHarness();
    const document = documentWith([brush()], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });

    settle(harness.renderer, document);

    const terrainColors = paintedColors(surfaceAt(harness, 0).puts);
    const waterColors = paintedColors(surfaceAt(harness, 1).puts);

    expect([...terrainColors].filter((color) => color !== LAND_RGB)).toEqual(
      [],
    );
    expect([...waterColors].filter((color) => !WATER_RGB.has(color))).toEqual(
      [],
    );
  });

  it('deriva un lago con fondo tierra y trazo de agua', () => {
    const harness = createHarness();
    const document = documentWith([brush({ layerId: 'water', size: 16 })]);

    settle(harness.renderer, document);

    const terrainColors = paintedColors(surfaceAt(harness, 0).puts);
    const waterColors = paintedColors(surfaceAt(harness, 1).puts);

    expect(terrainColors).toContain(LAND_RGB);
    expect(waterColors).toContain('22,60,80');
    expect(waterColors).toContain('255,255,255');
  });

  it('no crea canvas efecto si la máscara no mezcla tierra y agua', () => {
    const cases: readonly MapDocumentV4[] = [
      // Todo tierra: base tierra y trazo de terreno.
      documentWith([brush()]),
      // Todo mar: base mar y trazo de agua.
      documentWith([brush({ layerId: 'water' })], {
        background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
      }),
    ];

    for (const document of cases) {
      const harness = createHarness();

      settle(harness.renderer, document);
      expect(harness.surfaces).toHaveLength(0);
    }
  });
});

describe('renderer de costas: incremental', () => {
  it('solo repinta el rectángulo sucio alrededor del trazo nuevo', () => {
    const island = brush({ id: 'isla', size: 12 });
    const initial = documentWith([island], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });
    const harness = createHarness();

    settle(harness.renderer, initial);

    const terrain = surfaceAt(harness, 0);
    const water = surfaceAt(harness, 1);
    const counts = [terrain.puts.length, water.puts.length];

    // Trazo pequeño en una esquina, lejos de la isla central.
    const added = brush({
      id: 'nueva',
      seed: 99,
      points: [{ x: 8, y: 8 }],
      size: 6,
    });
    const next: MapDocumentV4 = {
      ...initial,
      operations: [...initial.operations, added],
    };

    harness.renderer.update(next);

    const allowed = expandBoundsV4(
      expandBoundsV4(operationBoundsV4(added), COAST_MAX_DISTANCE + 2),
      COAST_MAX_DISTANCE,
    );
    const far: MapV4Rect = { x: 40, y: 40, width: 24, height: 24 };
    const newRects = [
      ...putRects(terrain).slice(counts[0]),
      ...putRects(water).slice(counts[1]),
    ];

    expect(newRects.length).toBeGreaterThan(0);

    for (const rect of newRects) {
      // El rect sucio se expande por el efecto (8) y 2 px de margen, y el
      // efecto por otros 8: nunca llega al canvas completo.
      expect(contains(allowed, rect), `rect ${JSON.stringify(rect)}`).toBe(
        true,
      );
      expect(intersects(rect, far)).toBe(false);
      expect(rect.width * rect.height).toBeLessThan(
        CANVAS_WIDTH * CANVAS_HEIGHT,
      );
    }
  });

  it('pinta el cambio en el mismo update y no repite', () => {
    const island = brush({ id: 'isla' });
    const initial = documentWith([island], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });
    const harness = createHarness();

    settle(harness.renderer, initial);

    const terrain = surfaceAt(harness, 0);
    const before = terrain.puts.length;
    const added = brush({ id: 'nueva', seed: 55, points: [{ x: 12, y: 12 }] });
    const next: MapDocumentV4 = {
      ...initial,
      operations: [...initial.operations, added],
    };

    // Sin debounce: el cambio se procesa en el mismo update.
    harness.renderer.update(next);
    expect(terrain.puts.length).toBeGreaterThan(before);

    // La cola queda vacía: otro update no vuelve a pintar.
    const afterChange = terrain.puts.length;

    harness.renderer.update(next);
    expect(terrain.puts.length).toBe(afterChange);
  });

  it('fusiona entradas solapadas en cola sin duplicar trabajo', () => {
    const budget = 2_000;
    const harness = createHarness({ pixelBudget: budget });
    const island = brush({ id: 'isla', size: 12 });
    const initial = documentWith([island], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });

    harness.renderer.update(initial);

    const terrain = surfaceAt(harness, 0);

    // Primer cambio: con el presupuesto justo deja un resto pendiente.
    const first = brush({
      id: 'a',
      seed: 71,
      points: [{ x: 16, y: 16 }],
      size: 8,
    });
    const withFirst: MapDocumentV4 = {
      ...initial,
      operations: [...initial.operations, first],
    };
    const firstRect = clipToCanvas(
      expandBoundsV4(operationBoundsV4(first), COAST_MAX_DISTANCE + 2),
    );
    const firstPlan = planBands(firstRect, budget);
    const firstBand = firstPlan[0];

    if (firstBand === undefined || firstPlan.length < 2) {
      throw new Error('La prueba necesita que el primer cambio deje resto.');
    }

    harness.renderer.update(withFirst);
    expect(rectOfPut(lastPut(terrain))).toEqual(effectRectOf(firstBand));

    const pending: MapV4Rect = {
      x: firstRect.x,
      y: firstRect.y + firstBand.height,
      width: firstRect.width,
      height: firstRect.height - firstBand.height,
    };

    // Segundo cambio solapado con el resto pendiente: se fusionan.
    const second = brush({
      id: 'b',
      seed: 72,
      points: [{ x: 16, y: 30 }],
      size: 8,
    });
    const withSecond: MapDocumentV4 = {
      ...withFirst,
      operations: [...withFirst.operations, second],
    };
    const secondRect = clipToCanvas(
      expandBoundsV4(operationBoundsV4(second), COAST_MAX_DISTANCE + 2),
    );
    const merged = unionBoundsV4(pending, secondRect);

    if (merged === null) {
      throw new Error('Los rects de la prueba deberían solaparse.');
    }

    const mergedPlan = planBands(merged, budget);
    const collected: MapV4Rect[] = [];
    let previousCount = terrain.puts.length;

    // Un update por banda hasta vaciar la cola fusionada.
    while (collected.length < mergedPlan.length) {
      harness.renderer.update(withSecond);
      expect(terrain.puts.length).toBe(previousCount + 1);
      previousCount = terrain.puts.length;
      collected.push(rectOfPut(lastPut(terrain)));
    }

    harness.renderer.update(withSecond);
    expect(terrain.puts.length).toBe(previousCount);

    // La primera banda parte del top de la unión, no del resto pendiente.
    expect(collected).toEqual(mergedPlan.map(effectRectOf));
    // Fusionado se procesa una vez la unión; sin fusión, el resto y el segundo
    // rect se procesarían por separado (más bandas).
    expect(mergedPlan.length).toBeLessThan(
      planBands(pending, budget).length + planBands(secondRect, budget).length,
    );
  });

  it('procesa por bandas un rect sucio grande pero parcial', () => {
    const budget = 2_000;
    const harness = createHarness({ pixelBudget: budget });
    const island = brush({ id: 'isla', size: 12 });
    const initial = documentWith([island], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });

    // La invalidación completa se procesa entera aunque supere el presupuesto:
    // es un coste único y la app no garantiza otro update posterior.
    harness.renderer.update(initial);

    const terrain = surfaceAt(harness, 0);
    const water = surfaceAt(harness, 1);

    expect(putRects(terrain)).toEqual([
      { x: 0, y: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT },
    ]);

    // Trazo grande pero no tanto como para que el rect sucio sea el canvas
    // completo: el troceo por bandas reparte el trabajo.
    const big = brush({
      id: 'grande',
      seed: 77,
      points: [
        { x: 20, y: 32 },
        { x: 36, y: 32 },
      ],
      size: 8,
    });
    const next: MapDocumentV4 = {
      ...initial,
      operations: [...initial.operations, big],
    };
    const dirty = clipToCanvas(
      expandBoundsV4(operationBoundsV4(big), COAST_MAX_DISTANCE + 2),
    );

    expect(dirty.width).toBeLessThan(CANVAS_WIDTH);
    expect(dirty.height).toBeLessThan(CANVAS_HEIGHT);

    const plan = planBands(dirty, budget);

    expect(plan.length).toBeGreaterThan(1);

    const collected: MapV4Rect[] = [];
    let previousCount = terrain.puts.length;

    while (collected.length < plan.length) {
      harness.renderer.update(next);
      expect(terrain.puts.length).toBe(previousCount + 1);
      previousCount = terrain.puts.length;
      collected.push(rectOfPut(lastPut(terrain)));
    }

    harness.renderer.update(next);
    expect(terrain.puts.length).toBe(previousCount);

    // Ninguna banda supera el presupuesto en coste (máscara más efecto).
    for (const band of plan) {
      expect(bandCost(band)).toBeLessThanOrEqual(budget);
    }

    // El renderer produce exactamente ese plan, en ambas capas.
    expect(collected).toEqual(plan.map(effectRectOf));
    expect(putRects(water).slice(-plan.length)).toEqual(collected);
  });
});

describe('renderer de costas: visibilidad', () => {
  it('ocultar water invalida todo sin reescribir su canvas y al mostrarla coincide con uno fresco', () => {
    const island = brush({ id: 'isla', size: 16 });
    const document = documentWith([island], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });
    const harness = createHarness();

    settle(harness.renderer, document);

    const terrain = surfaceAt(harness, 0);
    const water = surfaceAt(harness, 1);

    expect(water.puts.length).toBeGreaterThan(0);

    const hidden: MapDocumentV4 = {
      ...document,
      layers: layersWith({ water: { visible: false } }),
    };
    const terrainCount = terrain.puts.length;
    const waterCount = water.puts.length;

    settle(harness.renderer, hidden);

    const repaint = lastPut(terrain);

    // Invalidación completa: el canvas de terreno se reescribe entero.
    expect([repaint.x, repaint.y]).toEqual([0, 0]);
    expect([repaint.image.width, repaint.image.height]).toEqual([
      CANVAS_WIDTH,
      CANVAS_HEIGHT,
    ]);
    expect(terrain.puts.length).toBeGreaterThan(terrainCount);
    // El canvas de agua no recibe ninguna escritura mientras está oculta.
    expect(water.puts.length).toBe(waterCount);

    // Al volver a mostrarla, el contenido acumulado coincide con un renderer
    // fresco sobre el mismo documento.
    settle(harness.renderer, document);

    const fresh = createHarness();

    settle(fresh.renderer, document);

    expectSamePixels(water.pixels(), surfaceAt(fresh, 1).pixels());
    expectSamePixels(terrain.pixels(), surfaceAt(fresh, 0).pixels());
  });
});

describe('renderer de costas: drawLayer y dispose', () => {
  it('solo blitea terrain y water y no toca globalAlpha', () => {
    const harness = createHarness();

    settle(
      harness.renderer,
      documentWith([brush()], {
        background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
      }),
    );

    const terrain = surfaceAt(harness, 0);
    const water = surfaceAt(harness, 1);
    const target = createRecordingSurface();
    const otherLayers: readonly MapV4LayerId[] = [
      'relief',
      'vegetation',
      'routes',
      'annotations',
    ];

    for (const layerId of otherLayers) {
      harness.renderer.drawLayer(target.context, layerId);
    }

    expect(target.draws).toHaveLength(0);

    harness.renderer.drawLayer(target.context, 'terrain');
    harness.renderer.drawLayer(target.context, 'water');

    expect(target.draws).toHaveLength(2);
    expect(target.draws[0]?.source).toBe(terrain.canvas);
    expect(target.draws[1]?.source).toBe(water.canvas);
    expect(target.writes).toHaveLength(0);
    expect(target.clears).toHaveLength(0);
    expect(target.puts).toHaveLength(0);
  });

  it('no blitea el efecto de una capa oculta', () => {
    const harness = createHarness();
    const document = documentWith([brush()], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });

    settle(harness.renderer, document);
    settle(harness.renderer, {
      ...document,
      layers: layersWith({ water: { visible: false } }),
    });

    const target = createRecordingSurface();

    harness.renderer.drawLayer(target.context, 'water');
    expect(target.draws).toHaveLength(0);
  });

  it('dispose es idempotente y deja el renderer inerte', () => {
    const harness = createHarness();
    const document = documentWith([brush()], {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });

    settle(harness.renderer, document);

    const terrain = surfaceAt(harness, 0);
    const water = surfaceAt(harness, 1);
    const target = createRecordingSurface();

    harness.renderer.dispose();

    expect([terrain.canvas.width, terrain.canvas.height]).toEqual([0, 0]);
    expect([water.canvas.width, water.canvas.height]).toEqual([0, 0]);
    expect(() => harness.renderer.dispose()).not.toThrow();

    const puts = [terrain.puts.length, water.puts.length];
    const draws = target.draws.length;

    harness.renderer.update(document);
    harness.renderer.update(document);
    harness.renderer.drawLayer(target.context, 'terrain');
    harness.renderer.drawLayer(target.context, 'water');

    expect([terrain.puts.length, water.puts.length]).toEqual(puts);
    expect(target.draws.length).toBe(draws);
  });
});

describe('renderer de costas: eliminación y undo', () => {
  /**
   * Comprueba que quitar una operación limpia su zona.
   *
   * Verifica que el rect procesado cubre el bbox eliminado (por
   * `putImageData` o `clearRect`), que un píxel antes pintado deja de estarlo y
   * que el canvas acumulado coincide con un renderer fresco del documento sin
   * la operación.
   */
  function expectRemovalCleans(
    operations: readonly MapV4Operation[],
    removedIndex: number,
  ): void {
    const harness = createHarness();
    const document = documentWith(operations, {
      background: MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea,
    });

    settle(harness.renderer, document);

    const terrain = surfaceAt(harness, 0);
    const water = surfaceAt(harness, 1);
    const removed = operations[removedIndex];

    if (removed === undefined) {
      throw new Error('La prueba debe indicar una operación existente.');
    }

    const bbox = operationBoundsV4(removed);
    const before = terrain.pixels().slice();
    const putCount = terrain.puts.length;
    const clearCount = terrain.clears.length;
    const without: MapDocumentV4 = {
      ...document,
      operations: document.operations.filter(
        (operation) => operation !== removed,
      ),
    };

    harness.renderer.update(without);

    // El rect sucio procesado cubre el bbox de la operación eliminada.
    const touched = [
      ...terrain.puts.slice(putCount).map(rectOfPut),
      ...terrain.clears.slice(clearCount).map(rectOfClear),
    ];

    expect(
      touched.some((rect) => contains(rect, bbox)),
      `ningún rect cubre ${JSON.stringify(bbox)}: ${JSON.stringify(touched)}`,
    ).toBe(true);

    // Un píxel antes pintado en la zona deja de estarlo.
    const offset = firstPaintedOffset(before, bbox);

    expect(offset).not.toBeNull();

    if (offset !== null) {
      expect(terrain.pixels()[offset] ?? 0).toBe(0);
    }

    // El resultado coincide con un renderer fresco del documento sin la op.
    const fresh = createHarness();

    settle(fresh.renderer, without);

    expectSamePixels(terrain.pixels(), surfaceAt(fresh, 0).pixels());
    expectSamePixels(water.pixels(), surfaceAt(fresh, 1).pixels());
  }

  it('borrar la última operación limpia su zona', () => {
    expectRemovalCleans(
      [
        brush({ id: 'lejana', seed: 5, points: [{ x: 54, y: 54 }], size: 12 }),
        brush({ id: 'borrada', seed: 9, points: [{ x: 10, y: 10 }], size: 6 }),
      ],
      1,
    );
  });

  it('undo de una operación intermedia (rama sufijo) limpia su zona', () => {
    expectRemovalCleans(
      [
        brush({ id: 'primera', seed: 5, points: [{ x: 54, y: 54 }], size: 12 }),
        brush({ id: 'borrada', seed: 9, points: [{ x: 10, y: 10 }], size: 6 }),
        brush({ id: 'última', seed: 13, points: [{ x: 54, y: 10 }], size: 12 }),
      ],
      1,
    );
  });
});
