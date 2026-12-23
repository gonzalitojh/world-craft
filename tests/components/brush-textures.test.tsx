/**
 * Texturas procedurales de los pinceles raster (#466).
 *
 * Vive en la suite de componentes porque el catálogo usa tipos de Canvas2D y
 * `tsconfig.node.json` no incluye la lib DOM; no necesita jsdom ni Testing
 * Library. Sin canvas real, el contexto 2D se sustituye por un doble que graba
 * en orden cada método con una foto de los estilos en ese momento, igual que
 * hace la suite del renderer de operaciones. Así se puede comprobar el
 * determinismo, el tinte, la envoltura 3×3 y la caché de patrones sin
 * rasterizar píxeles.
 */
import { describe, expect, it } from 'vitest';

import {
  BRUSH_TEXTURE_TILE_SIZE,
  BRUSH_TEXTURE_VARIANTS,
  DEFAULT_BRUSH_TEXTURE_VARIANT,
  createBrushTexturePatternCache,
  paintBrushTexture,
  paintEraserTexture,
  resolveBrushTextureVariant,
  type BrushTexturePatternCache,
  type BrushTexturePatternRequest,
} from '@/renderer/raster/brush-textures';

/** Contexto que espera el módulo; los dobles se acotan a esta forma. */
type PaintContext = Parameters<typeof paintBrushTexture>[0];
type CacheOptions = NonNullable<
  Parameters<typeof createBrushTexturePatternCache>[0]
>;
type CanvasLike = ReturnType<NonNullable<CacheOptions['createCanvas']>>;
type Pattern = NonNullable<ReturnType<BrushTexturePatternCache['get']>>;

type StyleProperty =
  | 'fillStyle'
  | 'strokeStyle'
  | 'globalAlpha'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin';

const STYLE_PROPERTIES: readonly StyleProperty[] = [
  'fillStyle',
  'strokeStyle',
  'globalAlpha',
  'lineWidth',
  'lineCap',
  'lineJoin',
];

/** Llamada grabada con los estilos vigentes en ese instante. */
interface RecordedCall {
  readonly method: string;
  readonly args: readonly unknown[];
  readonly fillStyle: unknown;
  readonly strokeStyle: unknown;
  readonly globalAlpha: number;
}

/** Doble mínimo del contexto 2D que usan las texturas. */
interface RecordingContext {
  readonly calls: RecordedCall[];
  readonly patterns: Pattern[];
}

/** Opciones del doble: expone `createPattern` y controla su resultado. */
interface CreateContextOptions {
  readonly createPattern?: boolean;
  readonly patternResult?: 'sentinel' | 'null' | 'throw';
}

/**
 * Crea un contexto grabador con pila de estilos para `save`/`restore`.
 *
 * Solo implementa las primitivas que usan las texturas; no modela la matriz de
 * transformación porque las coordenadas se comparan tal cual.
 */
function createRecordingContext(
  options: CreateContextOptions = {},
): RecordingContext {
  const { createPattern = false, patternResult = 'sentinel' } = options;
  const calls: RecordedCall[] = [];
  const patterns: Pattern[] = [];
  const state: Record<StyleProperty, unknown> = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
  };
  const stack: Record<StyleProperty, unknown>[] = [];
  const target: Record<string, unknown> = {};

  const record = (method: string, args: readonly unknown[]): void => {
    calls.push({
      method,
      args,
      fillStyle: state.fillStyle,
      strokeStyle: state.strokeStyle,
      globalAlpha: state.globalAlpha as number,
    });
  };

  for (const property of STYLE_PROPERTIES) {
    Object.defineProperty(target, property, {
      enumerable: true,
      configurable: true,
      get: () => state[property],
      set: (value: unknown) => {
        state[property] = value;
      },
    });
  }

  const methods: Record<string, (...args: never[]) => unknown> = {
    save: () => {
      record('save', []);
      stack.push({ ...state });
    },
    restore: () => {
      record('restore', []);
      const previous = stack.pop();

      if (previous !== undefined) {
        Object.assign(state, previous);
      }
    },
    beginPath: (...args) => record('beginPath', args),
    arc: (...args) => record('arc', args),
    fill: (...args) => record('fill', args),
    moveTo: (...args) => record('moveTo', args),
    lineTo: (...args) => record('lineTo', args),
    stroke: (...args) => record('stroke', args),
    closePath: (...args) => record('closePath', args),
    rect: (...args) => record('rect', args),
  };

  if (createPattern) {
    methods['createPattern'] = (...args) => {
      record('createPattern', args);

      if (patternResult === 'throw') {
        throw new Error('createPattern no disponible');
      }

      if (patternResult === 'null') {
        return null;
      }

      const pattern = { id: patterns.length } as unknown as Pattern;

      patterns.push(pattern);

      return pattern;
    };
  }

  for (const [name, method] of Object.entries(methods)) {
    target[name] = method;
  }

  target['calls'] = calls;
  target['patterns'] = patterns;

  return target as unknown as RecordingContext;
}

/** Modo del `getContext` del canvas doble. */
type CanvasContextMode = 'recording' | 'null' | 'throw';

interface CanvasDouble {
  readonly canvas: CanvasLike;
  readonly context: RecordingContext;
}

/** Canvas doble: contexto grabador, `null` o que lanza. */
function createCanvasDouble(
  mode: CanvasContextMode = 'recording',
): CanvasDouble {
  const context = createRecordingContext();
  const canvas = {
    width: 0,
    height: 0,
    getContext: (kind: string) => {
      if (kind !== '2d') {
        return null;
      }

      if (mode === 'throw') {
        throw new Error('contexto 2D no disponible');
      }

      if (mode === 'null') {
        return null;
      }

      return context;
    },
  } as unknown as CanvasLike;

  return { canvas, context };
}

interface CacheHarness {
  readonly cache: BrushTexturePatternCache;
  readonly canvases: CanvasDouble[];
}

/** Caché con fábrica de canvas instrumentada. */
function createCacheHarness(
  options: {
    readonly contextMode?: CanvasContextMode;
    readonly factoryThrows?: boolean;
  } = {},
): CacheHarness {
  const canvases: CanvasDouble[] = [];
  const cache = createBrushTexturePatternCache({
    createCanvas: () => {
      if (options.factoryThrows === true) {
        throw new Error('sin canvas');
      }

      const created = createCanvasDouble(options.contextMode ?? 'recording');

      canvases.push(created);

      return created.canvas;
    },
  });

  return { cache, canvases };
}

/** Petición de patrón con valores por defecto válidos. */
function patternRequest(
  context: RecordingContext,
  overrides: Partial<Omit<BrushTexturePatternRequest, 'context'>> = {},
): BrushTexturePatternRequest {
  return {
    context: context as unknown as PaintContext,
    variant: 0,
    color: '#123456',
    opacity: 1,
    ...overrides,
  };
}

function callsOf(
  context: RecordingContext,
  method: string,
): readonly RecordedCall[] {
  return context.calls.filter((call) => call.method === method);
}

/** Pinta una variante sobre un contexto limpio y devuelve lo grabado. */
function paintInto(variant: number, color = '#336699'): RecordingContext {
  const context = createRecordingContext();

  paintBrushTexture(context as unknown as PaintContext, variant, color);

  return context;
}

/** Residuo positivo de una coordenada dentro del tile, redondeado a 1e-6. */
function residue(value: number, size: number): number {
  const wrapped = ((value % size) + size) % size;
  const rounded = Math.round(wrapped * 1e6) / 1e6;

  return rounded >= size ? 0 : rounded;
}

/**
 * Agrupa puntos por su residuo dentro del tile.
 *
 * Las dos primeras componentes son coordenadas y se envuelven; el resto
 * (radio, etc.) se conserva redondeado para no mezclar motivos distintos.
 */
function groupPoints(
  points: readonly (readonly number[])[],
  size: number,
): Map<string, number> {
  const groups = new Map<string, number>();

  for (const point of points) {
    const [x, y, ...rest] = point;

    if (x === undefined || y === undefined) {
      continue;
    }

    const key = [
      residue(x, size),
      residue(y, size),
      ...rest.map((value) => Math.round(value * 1e6) / 1e6),
    ].join('\u0000');

    groups.set(key, (groups.get(key) ?? 0) + 1);
  }

  return groups;
}

/** Variantes basadas en puntos/discos: grano, arena, nieve y humedal. */
const DOT_VARIANTS = [0, 4, 6, 7] as const;

/** Variantes basadas en polilíneas: hierba, bosque, agua, roca y humedal. */
const POLYLINE_VARIANTS = [1, 2, 3, 5, 7] as const;

describe('catálogo de texturas de pincel', () => {
  it('expone las 8 variantes 0..7 en orden con la 0 por defecto', () => {
    expect(BRUSH_TEXTURE_TILE_SIZE).toBe(64);
    expect(BRUSH_TEXTURE_VARIANTS).toHaveLength(8);
    expect(BRUSH_TEXTURE_VARIANTS.map((entry) => entry.variant)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(DEFAULT_BRUSH_TEXTURE_VARIANT).toBe(0);
  });

  it('usa ids únicos y nombres no vacíos', () => {
    const ids = BRUSH_TEXTURE_VARIANTS.map((entry) => entry.id);

    expect(new Set(ids).size).toBe(ids.length);

    for (const entry of BRUSH_TEXTURE_VARIANTS) {
      expect(entry.name.trim().length).toBeGreaterThan(0);
    }

    // La variante por defecto es el grano: los documentos antiguos siguen
    // renderizando con ella.
    expect(BRUSH_TEXTURE_VARIANTS[0]?.id).toBe('grain');
  });

  it('dedica las 8 variantes a pintar: el borrador no es una variante', () => {
    // El borrador no crea operaciones (#467): su damero de transparencia vive
    // en `paintEraserTexture` y nunca se guarda como variant del documento.
    expect(BRUSH_TEXTURE_VARIANTS[7]?.id).toBe('swamp');
    expect(BRUSH_TEXTURE_VARIANTS).toHaveLength(8);
  });
});

describe('resolución de variantes', () => {
  it('devuelve la entrada del catálogo para cada variante válida', () => {
    for (const entry of BRUSH_TEXTURE_VARIANTS) {
      expect(resolveBrushTextureVariant(entry.variant)).toBe(entry);
    }
  });

  it.each([8, 99, -1, 2.7, Number.NaN, Number.POSITIVE_INFINITY])(
    'cae a la variante 0 con %s',
    (variant) => {
      expect(resolveBrushTextureVariant(variant)).toBe(
        BRUSH_TEXTURE_VARIANTS[0],
      );
    },
  );
});

describe('pintado del tile', () => {
  it('es determinista: dos ejecuciones de cada variante coinciden', () => {
    for (const entry of BRUSH_TEXTURE_VARIANTS) {
      const first = paintInto(entry.variant);
      const second = paintInto(entry.variant);

      expect(first.calls.length).toBeGreaterThan(0);
      expect(second.calls).toEqual(first.calls);
    }
  });

  it('cada variante pinta y tiñe sus rellenos y trazos con el color recibido', () => {
    const color = '#0f6f3a';

    for (const entry of BRUSH_TEXTURE_VARIANTS) {
      const context = paintInto(entry.variant, color);
      const fills = callsOf(context, 'fill');
      const strokes = callsOf(context, 'stroke');

      expect(fills.length + strokes.length).toBeGreaterThan(0);
      expect(fills.every((call) => call.fillStyle === color)).toBe(true);
      expect(strokes.every((call) => call.strokeStyle === color)).toBe(true);
    }
  });

  it.each(DOT_VARIANTS)(
    'repite los discos de la variante %i en la malla de envoltura 3×3',
    (variant) => {
      const size = BRUSH_TEXTURE_TILE_SIZE;
      const context = paintInto(variant);
      const centers = callsOf(context, 'arc').map((call) => [
        call.args[0] as number,
        call.args[1] as number,
        call.args[2] as number,
      ]);

      expect(centers.length).toBeGreaterThan(0);

      for (const copies of groupPoints(centers, size).values()) {
        expect(copies).toBe(9);
      }
    },
  );

  it.each(POLYLINE_VARIANTS)(
    'repite las polilíneas de la variante %i en offsets múltiplos de la malla',
    (variant) => {
      const size = BRUSH_TEXTURE_TILE_SIZE;
      const context = paintInto(variant);
      const starts = callsOf(context, 'moveTo').map((call) => [
        call.args[0] as number,
        call.args[1] as number,
      ]);

      expect(starts.length).toBeGreaterThanOrEqual(9);

      for (const copies of groupPoints(starts, size).values()) {
        expect(copies % 9).toBe(0);
        expect(copies).toBeGreaterThanOrEqual(9);
      }
    },
  );

  it('cubre el tile del borrador con celdas de damero sin huecos ni solapes', () => {
    const size = BRUSH_TEXTURE_TILE_SIZE;
    const color = '#334155';
    const context = createRecordingContext();

    paintEraserTexture(context as unknown as PaintContext, color);

    const cells = callsOf(context, 'rect').map((call) => ({
      x: call.args[0] as number,
      y: call.args[1] as number,
      width: call.args[2] as number,
      height: call.args[3] as number,
    }));

    expect(cells.length).toBeGreaterThan(0);
    expect(
      callsOf(context, 'fill').every((call) => call.fillStyle === color),
    ).toBe(true);

    // Número par de celdas: el damero cierra al repetirse como patrón.
    const columns = new Set(cells.map((cell) => cell.x));

    expect(columns.size % 2).toBe(0);

    let area = 0;

    for (const cell of cells) {
      expect(cell.x).toBeGreaterThanOrEqual(0);
      expect(cell.y).toBeGreaterThanOrEqual(0);
      expect(cell.x + cell.width).toBeLessThanOrEqual(size + 1e-9);
      expect(cell.y + cell.height).toBeLessThanOrEqual(size + 1e-9);
      area += cell.width * cell.height;
    }

    // Área completa + sin solapes ⇒ cubre todo el tile sin huecos.
    expect(area).toBeCloseTo(size * size, 9);

    for (const [firstIndex, first] of cells.entries()) {
      for (const [secondIndex, second] of cells.entries()) {
        if (secondIndex <= firstIndex) {
          continue;
        }

        const overlapWidth = Math.max(
          0,
          Math.min(first.x + first.width, second.x + second.width) -
            Math.max(first.x, second.x),
        );
        const overlapHeight = Math.max(
          0,
          Math.min(first.y + first.height, second.y + second.height) -
            Math.max(first.y, second.y),
        );

        expect(
          overlapWidth * overlapHeight,
          `solape entre las celdas ${firstIndex} y ${secondIndex}`,
        ).toBe(0);
      }
    }
  });

  it.each([0, Number.NaN, -5, Number.POSITIVE_INFINITY])(
    'no dibuja nada con tamaño %s',
    (size) => {
      for (const entry of BRUSH_TEXTURE_VARIANTS) {
        const context = createRecordingContext();

        paintBrushTexture(
          context as unknown as PaintContext,
          entry.variant,
          '#123456',
          size,
        );

        expect(context.calls).toHaveLength(0);
      }
    },
  );
});

describe('caché de patrones de textura', () => {
  it('devuelve null sin tocar la fábrica si el contexto no expone createPattern', () => {
    const { cache, canvases } = createCacheHarness();
    const context = createRecordingContext();

    expect(cache.get(patternRequest(context))).toBeNull();
    expect(canvases).toHaveLength(0);
    expect(cache.size()).toBe(0);
  });

  it('crea el patrón una vez con un tile de 64×64 y lo reutiliza', () => {
    const { cache, canvases } = createCacheHarness();
    const context = createRecordingContext({ createPattern: true });

    const first = cache.get(patternRequest(context));
    const second = cache.get(patternRequest(context));

    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(cache.size()).toBe(1);
    expect(canvases).toHaveLength(1);

    const patternCalls = callsOf(context, 'createPattern');

    expect(patternCalls).toHaveLength(1);
    expect(patternCalls[0]?.args[1]).toBe('repeat');

    const tile = patternCalls[0]?.args[0] as CanvasLike;

    expect([tile.width, tile.height]).toEqual([64, 64]);

    // El tile se pinta con la variante resuelta y el color pedidos.
    const painted = canvases[0];

    if (painted === undefined) {
      throw new Error('La caché no creó el canvas del tile.');
    }

    expect(painted.canvas).toBe(tile);
    expect(painted.context.calls).toEqual(paintInto(0, '#123456').calls);
  });

  it('separa entradas por color, variante y opacidad', () => {
    const { cache, canvases } = createCacheHarness();
    const context = createRecordingContext({ createPattern: true });
    const base = cache.get(patternRequest(context));
    const otherColor = cache.get(patternRequest(context, { color: '#445566' }));
    const otherVariant = cache.get(patternRequest(context, { variant: 2 }));
    const otherOpacity = cache.get(patternRequest(context, { opacity: 0.4 }));

    expect(new Set([base, otherColor, otherVariant, otherOpacity]).size).toBe(
      4,
    );
    expect(cache.size()).toBe(4);
    expect(canvases).toHaveLength(4);
  });

  it('comparte entrada entre una variante desconocida y la 0', () => {
    const { cache, canvases } = createCacheHarness();
    const context = createRecordingContext({ createPattern: true });
    const base = cache.get(patternRequest(context, { variant: 0 }));
    const unknown = cache.get(patternRequest(context, { variant: 99 }));

    expect(unknown).toBe(base);
    expect(cache.size()).toBe(1);
    expect(canvases).toHaveLength(1);
  });

  it('aísla los patrones por contexto 2D', () => {
    const { cache } = createCacheHarness();
    const first = createRecordingContext({ createPattern: true });
    const second = createRecordingContext({ createPattern: true });
    const firstPattern = cache.get(patternRequest(first));
    const secondPattern = cache.get(patternRequest(second));

    // Un CanvasPattern solo es válido en el contexto que lo creó: la misma
    // petición en otro contexto genera su propio patrón.
    expect(firstPattern).not.toBeNull();
    expect(secondPattern).not.toBeNull();
    expect(secondPattern).not.toBe(firstPattern);
    expect(cache.size()).toBe(2);
  });

  it('normaliza la opacidad a [0,1] con 3 decimales', () => {
    const { cache } = createCacheHarness();
    const context = createRecordingContext({ createPattern: true });

    // 0.5004 y 0.5 redondean a la misma clave.
    const rounded = cache.get(patternRequest(context, { opacity: 0.5004 }));

    expect(cache.get(patternRequest(context, { opacity: 0.5 }))).toBe(rounded);

    // 2 se acota a 1.
    const full = cache.get(patternRequest(context, { opacity: 2 }));

    expect(cache.get(patternRequest(context, { opacity: 1 }))).toBe(full);

    // NaN cae a 0.
    const zero = cache.get(patternRequest(context, { opacity: Number.NaN }));

    expect(cache.get(patternRequest(context, { opacity: 0 }))).toBe(zero);
    expect(cache.size()).toBe(3);
  });

  it('clear libera los tiles y vacía la caché', () => {
    const { cache, canvases } = createCacheHarness();
    const context = createRecordingContext({ createPattern: true });

    cache.get(patternRequest(context));
    cache.get(patternRequest(context, { color: '#445566' }));

    expect(cache.size()).toBe(2);
    expect(canvases).toHaveLength(2);

    cache.clear();

    expect(cache.size()).toBe(0);

    for (const { canvas } of canvases) {
      expect([canvas.width, canvas.height]).toEqual([0, 0]);
    }

    // Tras el clear, la siguiente petición vuelve a crear el tile.
    expect(cache.get(patternRequest(context))).not.toBeNull();
    expect(cache.size()).toBe(1);
    expect(canvases).toHaveLength(3);
  });

  it('devuelve null si la fábrica de canvas lanza', () => {
    const { cache } = createCacheHarness({ factoryThrows: true });
    const context = createRecordingContext({ createPattern: true });

    expect(cache.get(patternRequest(context))).toBeNull();
    expect(cache.size()).toBe(0);
  });

  it('devuelve null y libera el canvas si no hay contexto 2D', () => {
    for (const contextMode of ['null', 'throw'] as const) {
      const { cache, canvases } = createCacheHarness({ contextMode });
      const context = createRecordingContext({ createPattern: true });

      expect(cache.get(patternRequest(context))).toBeNull();
      expect(cache.size()).toBe(0);

      const created = canvases[0];

      if (created === undefined) {
        throw new Error('La caché no intentó crear el tile.');
      }

      expect([created.canvas.width, created.canvas.height]).toEqual([0, 0]);
    }
  });

  it('devuelve null y libera el tile si createPattern falla', () => {
    for (const patternResult of ['null', 'throw'] as const) {
      const { cache, canvases } = createCacheHarness();
      const context = createRecordingContext({
        createPattern: true,
        patternResult,
      });

      expect(cache.get(patternRequest(context))).toBeNull();
      expect(cache.size()).toBe(0);

      const created = canvases[0];

      if (created === undefined) {
        throw new Error('La caché no creó el tile.');
      }

      expect([created.canvas.width, created.canvas.height]).toEqual([0, 0]);
    }
  });
});
