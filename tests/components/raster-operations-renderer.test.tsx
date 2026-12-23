/**
 * Renderer Canvas2D de operaciones v4 (#204).
 *
 * La suite de componentes usa jsdom, pero no hay canvas real: los dobles de
 * `HTMLCanvasElement`/`CanvasRenderingContext2D` graban en orden cada método y
 * una foto de los estilos en el momento de la llamada, de modo que se puede
 * comprobar qué se pinta, en qué orden y con qué alfa sin rasterizar píxeles.
 */
import { describe, expect, it } from 'vitest';

import {
  createRasterOperationsRenderer,
  type RasterOperationsPreview,
  type RasterOperationsRenderer,
  type RasterOperationsScene,
} from '@/renderer/raster/operations-renderer';
import {
  type RasterCamera,
  type RasterViewport,
} from '@/renderer/raster/camera';
import { mapBrushDabs, type MapBrushDab } from '@/shared/maps/deterministic';
import {
  MAP_DOCUMENT_V4_LAYER_IDS,
  createEmptyMapDocumentV4,
  type MapDocumentV4,
  type MapV4BrushOperation,
  type MapV4LabelOperation,
  type MapV4Layer,
  type MapV4LayerId,
  type MapV4Operation,
  type MapV4PathOperation,
  type MapV4StampOperation,
} from '@/shared/maps/document-v4';
import {
  expandBoundsV4,
  operationBoundsV4,
  unionBoundsV4,
  type MapV4Rect,
} from '@/shared/maps/geometry-v4';

const VIEWPORT: RasterViewport = { width: 1_000, height: 600 };

/** Cámara que deja todo el lienzo dentro del viewport a escala 0,5. */
const FIT_CAMERA: RasterCamera = { centerX: 1_024, centerY: 576, scale: 0.5 };

const LABEL_FONT_FAMILY = "system-ui, 'Segoe UI', -apple-system, sans-serif";

const TWO_PI = Math.PI * 2;

type StyleState = {
  globalAlpha: number;
  fillStyle: string | CanvasPattern;
  strokeStyle: string | CanvasPattern;
  lineWidth: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
};

type StyleProperty = keyof StyleState;

const STYLE_PROPERTIES: readonly StyleProperty[] = [
  'globalAlpha',
  'fillStyle',
  'strokeStyle',
  'lineWidth',
  'font',
  'textAlign',
  'textBaseline',
  'lineJoin',
  'lineCap',
];

interface RecordedCall {
  readonly method: string;
  readonly args: readonly unknown[];
  readonly style: Readonly<StyleState>;
}

interface RecordedWrite {
  readonly property: StyleProperty;
  readonly value: unknown;
}

type RecordingContext = CanvasRenderingContext2D & {
  readonly calls: RecordedCall[];
  readonly writes: RecordedWrite[];
  readonly patterns: readonly CanvasPattern[];
  reset(): void;
};

interface RecordingContextOptions {
  /** Expone `createPattern` devolviendo un patrón centinela por llamada. */
  readonly textures?: boolean;
}

function defaultStyle(): StyleState {
  return {
    globalAlpha: 1,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    lineJoin: 'miter',
    lineCap: 'butt',
  };
}

/**
 * Contexto grabador: métodos en orden y estilos con pila de `save`/`restore`
 * como el contexto real. No modela la matriz de transformación porque los
 * argumentos se comparan en coordenadas del documento; basta con registrar las
 * llamadas.
 */
function createRecordingContext(
  options: RecordingContextOptions = {},
): RecordingContext {
  const calls: RecordedCall[] = [];
  const writes: RecordedWrite[] = [];
  const patterns: CanvasPattern[] = [];
  const style = defaultStyle();
  const stack: StyleState[] = [];
  const target: Record<string, unknown> = {};

  const record = (method: string, args: readonly unknown[]): void => {
    calls.push({ method, args, style: { ...style } });
  };

  for (const property of STYLE_PROPERTIES) {
    Object.defineProperty(target, property, {
      enumerable: true,
      configurable: true,
      get: () => style[property],
      set: (value: never) => {
        style[property] = value;
        writes.push({ property, value });
      },
    });
  }

  const methods: Record<string, (...args: never[]) => unknown> = {
    save: () => {
      record('save', []);
      stack.push({ ...style });
    },
    restore: () => {
      record('restore', []);
      const previous = stack.pop();

      if (previous !== undefined) {
        Object.assign(style, previous);
      }
    },
    translate: (...args) => record('translate', args),
    rotate: (...args) => record('rotate', args),
    scale: (...args) => record('scale', args),
    setTransform: (...args) => record('setTransform', args),
    clearRect: (...args) => record('clearRect', args),
    beginPath: (...args) => record('beginPath', args),
    rect: (...args) => record('rect', args),
    clip: (...args) => record('clip', args),
    drawImage: (...args) => record('drawImage', args),
    arc: (...args) => record('arc', args),
    fill: (...args) => record('fill', args),
    stroke: (...args) => record('stroke', args),
    fillText: (...args) => record('fillText', args),
    strokeText: (...args) => record('strokeText', args),
    moveTo: (...args) => record('moveTo', args),
    lineTo: (...args) => record('lineTo', args),
    closePath: (...args) => record('closePath', args),
  };

  if (options.textures === true) {
    methods['createPattern'] = (...args) => {
      record('createPattern', args);
      const pattern = { id: patterns.length } as unknown as CanvasPattern;

      patterns.push(pattern);

      return pattern;
    };
  }

  for (const [name, implementation] of Object.entries(methods)) {
    target[name] = implementation;
  }

  target['calls'] = calls;
  target['writes'] = writes;
  target['patterns'] = patterns;
  target['reset'] = (): void => {
    calls.length = 0;
    writes.length = 0;
  };

  return target as unknown as RecordingContext;
}

interface CanvasDouble {
  readonly canvas: HTMLCanvasElement;
  readonly context: RecordingContext;
}

function createCanvasDouble(
  options: RecordingContextOptions = {},
): CanvasDouble {
  const context = createRecordingContext(options);
  const canvas = {
    width: 0,
    height: 0,
    ownerDocument: null,
    getContext: (kind: string): CanvasRenderingContext2D | null =>
      kind === '2d' ? context : null,
  } as unknown as HTMLCanvasElement;

  return { canvas, context };
}

function createNullContextCanvas(): HTMLCanvasElement {
  return {
    width: 0,
    height: 0,
    ownerDocument: null,
    getContext: () => null,
  } as unknown as HTMLCanvasElement;
}

function createThrowingCanvas(): HTMLCanvasElement {
  return {
    width: 0,
    height: 0,
    ownerDocument: null,
    getContext: () => {
      throw new Error('contexto no disponible');
    },
  } as unknown as HTMLCanvasElement;
}

interface Harness {
  readonly renderer: RasterOperationsRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly context: RecordingContext;
  readonly offscreens: readonly CanvasDouble[];
}

function createHarness(options: RecordingContextOptions = {}): Harness {
  const main = createCanvasDouble();
  const offscreens: CanvasDouble[] = [];
  const renderer = createRasterOperationsRenderer(main.canvas, {
    createCanvas: () => {
      const offscreen = createCanvasDouble(options);

      offscreens.push(offscreen);

      return offscreen.canvas;
    },
  });

  if (renderer === null) {
    throw new Error(
      'El renderer Canvas2D no se creó en el doble de la prueba.',
    );
  }

  return {
    renderer,
    canvas: main.canvas,
    context: main.context,
    offscreens,
  };
}

function callsOf(
  context: RecordingContext,
  method: string,
): readonly RecordedCall[] {
  return context.calls.filter((call) => call.method === method);
}

function callIndex(
  context: RecordingContext,
  method: string,
  predicate?: (call: RecordedCall) => boolean,
): number {
  return context.calls.findIndex(
    (call) => call.method === method && (predicate?.(call) ?? true),
  );
}

/**
 * Comprueba el dibujo de cada dab comparando contra `mapBrushDabs`: sin
 * variación, un `arc` en coordenadas del documento; con variación,
 * `setTransform` con la matriz T(x, y)·R(rotación)·S(escala) y `arc` en el
 * origen.
 */
function expectDabDraws(
  context: RecordingContext,
  dabs: readonly MapBrushDab[],
): void {
  expect(callsOf(context, 'arc')).toHaveLength(dabs.length);

  let dabIndex = 0;
  let lastTransform: readonly unknown[] | null = null;

  for (const call of context.calls) {
    if (call.method === 'setTransform') {
      lastTransform = call.args;
      continue;
    }

    if (call.method !== 'arc') {
      continue;
    }

    const dab = dabs[dabIndex];

    if (dab === undefined) {
      throw new Error('arc inesperado: la prueba no tiene más dabs.');
    }

    dabIndex += 1;

    const rotation =
      dab.rotation !== undefined && Number.isFinite(dab.rotation)
        ? dab.rotation
        : 0;
    const scale =
      dab.scale !== undefined && Number.isFinite(dab.scale) && dab.scale > 0
        ? dab.scale
        : 1;

    if (rotation === 0 && scale === 1) {
      expect(call.args).toEqual([dab.x, dab.y, dab.radius, 0, TWO_PI]);
      continue;
    }

    expect(call.args).toEqual([0, 0, dab.radius, 0, TWO_PI]);

    const cos = Math.cos(rotation) * scale;
    const sin = Math.sin(rotation) * scale;
    const expected = [cos, sin, -sin, cos, dab.x, dab.y];
    const actual = lastTransform ?? [];

    expected.forEach((value, index) => {
      expect(actual[index]).toBeCloseTo(value, 9);
    });
  }

  expect(dabIndex).toBe(dabs.length);
}

function buildLayers(
  order: readonly MapV4LayerId[] = MAP_DOCUMENT_V4_LAYER_IDS,
  overrides: Partial<
    Record<MapV4LayerId, Partial<Omit<MapV4Layer, 'id'>>>
  > = {},
): readonly MapV4Layer[] {
  return order.map((id) => ({
    id,
    visible: overrides[id]?.visible ?? true,
    locked: overrides[id]?.locked ?? false,
    opacity: overrides[id]?.opacity ?? 1,
  }));
}

function reorder(
  first: MapV4LayerId,
  second: MapV4LayerId,
): readonly MapV4LayerId[] {
  return [
    first,
    second,
    ...MAP_DOCUMENT_V4_LAYER_IDS.filter((id) => id !== first && id !== second),
  ];
}

function documentWith(
  operations: readonly MapV4Operation[],
  layers: readonly MapV4Layer[] = buildLayers(),
): MapDocumentV4 {
  return createEmptyMapDocumentV4({ operations, layers });
}

function brushOperation(
  overrides: Partial<MapV4BrushOperation> = {},
): MapV4BrushOperation {
  return {
    kind: 'brush',
    id: 'brush-1',
    layerId: 'terrain',
    seed: 11,
    points: [
      { x: 100, y: 200 },
      { x: 200, y: 220 },
    ],
    size: 20,
    opacity: 0.8,
    roughness: 0.3,
    density: 0.7,
    color: '#336699',
    variant: 1,
    ...overrides,
  };
}

function stampOperation(
  overrides: Partial<MapV4StampOperation> = {},
): MapV4StampOperation {
  return {
    kind: 'stamp',
    id: 'stamp-1',
    layerId: 'relief',
    seed: 21,
    stamp: 'mountain',
    x: 700,
    y: 400,
    size: 80,
    rotation: 0,
    variant: 0,
    ...overrides,
  };
}

function pathOperation(
  overrides: Partial<MapV4PathOperation> = {},
): MapV4PathOperation {
  return {
    kind: 'path',
    id: 'path-1',
    layerId: 'routes',
    seed: 31,
    points: [
      { x: 100, y: 400 },
      { x: 300, y: 420 },
      { x: 500, y: 410 },
    ],
    width: 8,
    color: '#884422',
    rank: 'primary',
    ...overrides,
  };
}

function labelOperation(
  overrides: Partial<MapV4LabelOperation> = {},
): MapV4LabelOperation {
  return {
    kind: 'label',
    id: 'label-1',
    layerId: 'annotations',
    seed: 41,
    text: 'Puerto',
    x: 700,
    y: 400,
    size: 24,
    color: '#223344',
    role: 'label',
    halo: null,
    ...overrides,
  };
}

function sceneWith(
  document: MapDocumentV4,
  camera: RasterCamera = FIT_CAMERA,
  viewport: RasterViewport = VIEWPORT,
): RasterOperationsScene {
  return { camera, viewport, document };
}

/**
 * Región sucia esperada del cache de pincel (#485): unión de los bboxes de las
 * operaciones afectadas, margen de antialias de 2 px y recorte a píxeles
 * enteros dentro del canvas del documento.
 */
function expectedDirtyRegion(
  operations: readonly MapV4Operation[],
  document: MapDocumentV4 = documentWith([]),
): MapV4Rect {
  let union: MapV4Rect | null = null;

  for (const operation of operations) {
    union = unionBoundsV4(union, operationBoundsV4(operation));
  }

  if (union === null) {
    throw new Error('La región sucia necesita al menos una operación.');
  }

  const expanded = expandBoundsV4(union, 2);
  const left = Math.max(0, Math.floor(expanded.x));
  const top = Math.max(0, Math.floor(expanded.y));
  const right = Math.min(
    document.canvas.width,
    Math.ceil(expanded.x + expanded.width),
  );
  const bottom = Math.min(
    document.canvas.height,
    Math.ceil(expanded.y + expanded.height),
  );

  return { x: left, y: top, width: right - left, height: bottom - top };
}

describe('renderer de operaciones: creación', () => {
  it('devuelve null si el contexto 2D no existe', () => {
    expect(
      createRasterOperationsRenderer(createNullContextCanvas()),
    ).toBeNull();
  });

  it('devuelve null si obtener el contexto lanza', () => {
    expect(createRasterOperationsRenderer(createThrowingCanvas())).toBeNull();
  });
});

describe('renderer de operaciones: resize', () => {
  it('ajusta el búfer a CSS × DPR y acota el DPR a 2', () => {
    const { renderer, canvas } = createHarness();

    renderer.resize(400, 300, 1);
    expect([canvas.width, canvas.height]).toEqual([400, 300]);

    renderer.resize(400, 300, 2);
    expect([canvas.width, canvas.height]).toEqual([800, 600]);

    renderer.resize(400, 300, 3);
    expect([canvas.width, canvas.height]).toEqual([800, 600]);

    renderer.resize(400, 300, 0);
    expect([canvas.width, canvas.height]).toEqual([400, 300]);

    renderer.resize(400, 300, Number.NaN);
    expect([canvas.width, canvas.height]).toEqual([400, 300]);
  });

  it('ignora tamaños o DPR no válidos sin tocar el búfer', () => {
    const { renderer, canvas } = createHarness();

    renderer.resize(400, 300, 1);

    for (const [width, height, dpr] of [
      [0, 300, 2],
      [400, 0, 2],
      [-10, 300, 2],
      [400, -1, 2],
      [Number.NaN, 300, 2],
      [400, Number.POSITIVE_INFINITY, 2],
    ] as const) {
      renderer.resize(width, height, dpr);
    }

    expect([canvas.width, canvas.height]).toEqual([400, 300]);
  });
});

describe('renderer de operaciones: limpieza y transformación', () => {
  it('limpia todo el búfer aunque el documento no tenga operaciones', () => {
    const { renderer, canvas, context } = createHarness();

    renderer.resize(320, 240, 2);
    renderer.draw(sceneWith(documentWith([])));

    const clears = callsOf(context, 'clearRect');

    expect(clears).toHaveLength(1);
    expect(clears[0]?.args).toEqual([0, 0, canvas.width, canvas.height]);
    expect(callsOf(context, 'fill')).toHaveLength(0);
    expect(callsOf(context, 'fillText')).toHaveLength(0);
    expect(callsOf(context, 'drawImage')).toHaveLength(0);
  });

  it('recorta al papel y aplica la transformación de cámara con el DPR', () => {
    const { renderer, context } = createHarness();
    const camera: RasterCamera = { centerX: 1_024, centerY: 576, scale: 2 };

    renderer.resize(1_000, 600, 2);
    renderer.draw(sceneWith(documentWith([]), camera));

    const rects = callsOf(context, 'rect');
    const transforms = callsOf(context, 'setTransform');
    const clips = callsOf(context, 'clip');

    // Papel: izquierda 500 − 1024·2, arriba 300 − 576·2, 2048·2 × 1152·2.
    expect(rects).toHaveLength(1);
    expect(rects[0]?.args).toEqual([-3_096, -1_704, 8_192, 4_608]);
    expect(clips).toHaveLength(1);
    expect(transforms).toHaveLength(2);
    expect(transforms[0]?.args).toEqual([1, 0, 0, 1, 0, 0]);
    expect(transforms[1]?.args).toEqual([4, 0, 0, 4, -3_096, -1_704]);
  });
});

describe('renderer de operaciones: composición por capas', () => {
  it('respeta orden Z, oculta solo visible === false, dibuja bloqueadas y aplica opacidad', () => {
    const document = documentWith(
      [
        labelOperation({ id: 'label-1' }),
        pathOperation({ id: 'path-1' }),
        stampOperation({ id: 'stamp-1' }),
        stampOperation({
          id: 'stamp-forest-hidden',
          layerId: 'vegetation',
          stamp: 'forest',
          seed: 22,
        }),
        brushOperation({ id: 'brush-terrain' }),
        brushOperation({
          id: 'brush-water',
          layerId: 'water',
          seed: 12,
          color: '#225588',
        }),
      ],
      // Orden explícito para que el orden de las llamadas sea inequívoco:
      // etiqueta → camino → sello → pincel; vegetación y agua ocultas.
      buildLayers(
        ['annotations', 'routes', 'relief', 'vegetation', 'terrain', 'water'],
        {
          annotations: { opacity: 0.5 },
          routes: { opacity: 0.75, locked: true },
          relief: { opacity: 0.65 },
          vegetation: { visible: false },
          water: { visible: false },
          terrain: { opacity: 0.6 },
        },
      ),
    );
    const { renderer, context, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    const labelCall = callsOf(context, 'fillText')[0];
    const pathCall = callsOf(context, 'stroke').find(
      (call) => call.style.strokeStyle === '#884422',
    );
    const stampCall = callsOf(context, 'stroke').find(
      (call) => call.style.strokeStyle === '#6f6152',
    );
    const brushCalls = callsOf(context, 'drawImage');

    // El label anuncia, luego el camino y después el sello; el pincel de agua
    // oculto no crea siquiera su canvas offscreen.
    expect(labelCall).toBeDefined();
    expect(pathCall).toBeDefined();
    expect(stampCall).toBeDefined();
    expect(brushCalls).toHaveLength(1);
    expect(
      callIndex(context, 'fillText'),
      'orden: etiqueta antes que camino',
    ).toBeLessThan(
      callIndex(
        context,
        'stroke',
        (call) => call.style.strokeStyle === '#884422',
      ),
    );
    expect(
      callIndex(
        context,
        'stroke',
        (call) => call.style.strokeStyle === '#884422',
      ),
      'orden: camino antes que pincel',
    ).toBeLessThan(callIndex(context, 'drawImage'));

    // La opacidad de capa llega a stamp/path/label y al blit del pincel.
    expect(labelCall?.style.globalAlpha).toBe(0.5);
    expect(pathCall?.style.globalAlpha).toBe(0.75);
    expect(stampCall?.style.globalAlpha).toBe(0.65);
    expect(brushCalls[0]?.style.globalAlpha).toBe(0.6);

    // La capa bloqueada sí pinta; las ocultas no pintan ni crean pincel.
    // Solo hay una capa brush visible: su canvas de cache (`[0]`) y el buffer
    // reutilizable de operación (`[1]`).
    expect(offscreens).toHaveLength(2);

    const brushLayer = offscreens[0];
    const brushBuffer = offscreens[1];

    if (brushLayer === undefined || brushBuffer === undefined) {
      throw new Error('La capa brush no creó su canvas y buffer offscreen.');
    }

    // La composición buffer → capa usa la opacidad de la operación; la de capa
    // (0.6) solo se aplica en el blit final sobre el contexto principal.
    const bufferCompositions = callsOf(brushLayer.context, 'drawImage');

    expect(bufferCompositions).toHaveLength(1);
    expect(bufferCompositions[0]?.style.globalAlpha).toBeCloseTo(0.8, 9);
    expect(callsOf(context, 'arc')).toHaveLength(0);
    expect(
      callsOf(context, 'stroke').some(
        (call) => call.style.strokeStyle === '#4c6b45',
      ),
      'el sello de la capa de vegetación oculta no debe pintarse',
    ).toBe(false);
  });

  it('invierte el orden de pintado al cambiar el orden de document.layers', () => {
    const operations = [
      labelOperation({ id: 'label-1' }),
      pathOperation({ id: 'path-1' }),
    ];
    const annotationsFirst = documentWith(
      operations,
      buildLayers(reorder('annotations', 'routes')),
    );
    const routesFirst = documentWith(
      operations,
      buildLayers(reorder('routes', 'annotations')),
    );

    const first = createHarness();
    const second = createHarness();

    first.renderer.resize(1_000, 600, 1);
    first.renderer.draw(sceneWith(annotationsFirst));
    second.renderer.resize(1_000, 600, 1);
    second.renderer.draw(sceneWith(routesFirst));

    expect(callIndex(first.context, 'fillText')).toBeLessThan(
      callIndex(first.context, 'stroke'),
    );
    expect(callIndex(second.context, 'stroke')).toBeLessThan(
      callIndex(second.context, 'fillText'),
    );
  });
});

describe('renderer de operaciones: pincel', () => {
  it('compone cada grupo de pintura con su opacidad una sola vez', () => {
    const operation = brushOperation({ opacity: 0.5 });
    const dabs = mapBrushDabs(operation);
    const document = documentWith(
      [operation],
      buildLayers(MAP_DOCUMENT_V4_LAYER_IDS, { terrain: { opacity: 0.4 } }),
    );
    const { renderer, context, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    // `[0]` es el canvas de la capa y `[1]` el buffer reutilizable donde se
    // pintan los dabs de la operación.
    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó su canvas y buffer offscreen.');
    }

    const fills = callsOf(buffer.context, 'fill');

    expectDabDraws(buffer.context, dabs);
    expect(fills).toHaveLength(dabs.length);

    dabs.forEach((dab, index) => {
      expect(fills[index]?.style.fillStyle).toBe(operation.color);
      // El buffer solo cuece la variación del dab: la opacidad del grupo se
      // aplica una única vez al componerlo sobre la capa.
      expect(fills[index]?.style.globalAlpha).toBeCloseTo(
        Math.min(1, Math.max(0, dab.alpha)),
        9,
      );
    });

    // Exactamente un volcado del buffer sobre la capa, con la opacidad del
    // grupo (no la de capa, que va en el blit final).
    const compositions = callsOf(layerCanvas.context, 'drawImage');

    expect(compositions).toHaveLength(1);
    expect(compositions[0]?.args).toEqual([buffer.canvas, 0, 0]);
    expect(compositions[0]?.style.globalAlpha).toBeCloseTo(0.5, 9);

    // El blit de la capa sigue aplicando su propia opacidad.
    const layerBlits = callsOf(context, 'drawImage');

    expect(layerBlits).toHaveLength(1);
    expect(layerBlits[0]?.args).toEqual([layerCanvas.canvas, 0, 0]);
    expect(layerBlits[0]?.style.globalAlpha).toBe(0.4);
  });

  it('reutiliza el offscreen con la misma referencia de operations y repinta al cambiar una operación', () => {
    const operation = brushOperation();
    const document = documentWith([operation]);
    const dabs = mapBrushDabs(operation);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    const buffer = offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    const offscreenCount = offscreens.length;
    const bufferContext = buffer.context;

    expect(callsOf(bufferContext, 'arc')).toHaveLength(dabs.length);

    bufferContext.reset();
    renderer.draw(sceneWith(document));

    expect(callsOf(bufferContext, 'arc')).toHaveLength(0);

    // Otra referencia de array con el mismo contenido tampoco repinta: el
    // diff por identidad reconoce todas las operaciones y solo actualiza la
    // referencia del cache.
    const sameContent: MapDocumentV4 = {
      ...document,
      operations: [...document.operations],
    };

    renderer.draw(sceneWith(sameContent));

    expect(callsOf(bufferContext, 'arc')).toHaveLength(0);

    // La reconstrucción real se provoca cambiando una operación: se repintan
    // sus dabs dentro de la región sucia.
    const changed = brushOperation({ seed: 99 });

    bufferContext.reset();
    renderer.draw(sceneWith(documentWith([changed])));

    expect(callsOf(bufferContext, 'arc')).toHaveLength(
      mapBrushDabs(changed).length,
    );
    // Ni el canvas de capa ni el buffer se recrean: no aparecen offscreens
    // extra al reutilizar.
    expect(offscreens).toHaveLength(offscreenCount);
  });

  it('acumula dos operaciones brush de la misma capa y no reconstruye el cache', () => {
    const first = brushOperation({
      id: 'brush-a',
      seed: 101,
      color: '#112233',
      opacity: 0.5,
      points: [
        { x: 100, y: 200 },
        { x: 180, y: 210 },
      ],
    });
    const second = brushOperation({
      id: 'brush-b',
      seed: 202,
      color: '#445566',
      opacity: 0.9,
      points: [
        { x: 400, y: 500 },
        { x: 480, y: 510 },
      ],
    });
    const firstDabs = mapBrushDabs(first);
    const secondDabs = mapBrushDabs(second);
    const document = documentWith([first, second]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó su canvas y buffer offscreen.');
    }

    const bufferContext = buffer.context;
    const arcs = callsOf(bufferContext, 'arc');
    const fills = callsOf(bufferContext, 'fill');

    // El buffer acumula las dabs de las dos operaciones, en orden.
    expect(arcs).toHaveLength(firstDabs.length + secondDabs.length);
    expectDabDraws(bufferContext, [...firstDabs, ...secondDabs]);
    expect(
      fills
        .slice(0, firstDabs.length)
        .every((fill) => fill.style.fillStyle === first.color),
    ).toBe(true);
    expect(
      fills
        .slice(firstDabs.length)
        .every((fill) => fill.style.fillStyle === second.color),
    ).toBe(true);

    // El buffer se limpia y reencuadra antes de cada grupo de pintura, de modo
    // que un grupo no contamina al siguiente.
    expect(callsOf(bufferContext, 'clearRect')).toHaveLength(2);
    expect(
      callsOf(bufferContext, 'setTransform').length,
    ).toBeGreaterThanOrEqual(2);

    // La capa compone cada grupo una vez con su opacidad: no se multiplican
    // entre sí ni con dab.alpha.
    const compositions = callsOf(layerCanvas.context, 'drawImage');

    expect(compositions).toHaveLength(2);
    expect(compositions[0]?.args).toEqual([buffer.canvas, 0, 0]);
    expect(compositions[0]?.style.globalAlpha).toBeCloseTo(0.5, 9);
    expect(compositions[1]?.args).toEqual([buffer.canvas, 0, 0]);
    expect(compositions[1]?.style.globalAlpha).toBeCloseTo(0.9, 9);

    const totalArcs = arcs.length;

    bufferContext.reset();
    renderer.draw(sceneWith(document));

    // La misma referencia de operations reutiliza el offscreen: no repinta dabs.
    expect(totalArcs).toBeGreaterThan(0);
    expect(callsOf(bufferContext, 'arc')).toHaveLength(0);
  });

  it('funde en una sola composición las operaciones del mismo color y opacidad', () => {
    const horizontal = brushOperation({
      id: 'brush-horizontal',
      seed: 303,
      color: '#336699',
      opacity: 0.8,
      points: [
        { x: 300, y: 576 },
        { x: 700, y: 576 },
      ],
    });
    const vertical = brushOperation({
      id: 'brush-vertical',
      seed: 404,
      color: '#336699',
      opacity: 0.8,
      points: [
        { x: 500, y: 300 },
        { x: 500, y: 800 },
      ],
    });
    const horizontalDabs = mapBrushDabs(horizontal);
    const verticalDabs = mapBrushDabs(vertical);
    const document = documentWith([horizontal, vertical]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó su canvas y buffer offscreen.');
    }

    const bufferContext = buffer.context;

    // Mismo color y misma opacidad: un solo grupo. Las dabs de ambas
    // operaciones se pintan seguidas sobre un buffer que se limpia una vez.
    expect(callsOf(bufferContext, 'arc')).toHaveLength(
      horizontalDabs.length + verticalDabs.length,
    );
    expect(callsOf(bufferContext, 'clearRect')).toHaveLength(1);
    expect(
      callsOf(bufferContext, 'fill').every(
        (fill) => fill.style.fillStyle === horizontal.color,
      ),
    ).toBe(true);

    // El cruce se compone una sola vez: un único drawImage con la opacidad
    // del grupo, sin acumular alfa.
    const compositions = callsOf(layerCanvas.context, 'drawImage');

    expect(compositions).toHaveLength(1);
    expect(compositions[0]?.args).toEqual([buffer.canvas, 0, 0]);
    expect(compositions[0]?.style.globalAlpha).toBeCloseTo(0.8, 9);
  });

  it('compone un grupo por color y opacidad en orden de primera aparición', () => {
    const first = brushOperation({
      id: 'brush-a',
      seed: 501,
      color: '#111111',
      opacity: 0.5,
      points: [
        { x: 200, y: 300 },
        { x: 400, y: 320 },
      ],
    });
    const second = brushOperation({
      id: 'brush-b',
      seed: 502,
      color: '#222222',
      opacity: 0.9,
      points: [
        { x: 200, y: 600 },
        { x: 400, y: 580 },
      ],
    });
    const repeated = brushOperation({
      id: 'brush-a-again',
      seed: 503,
      color: '#111111',
      opacity: 0.5,
      points: [
        { x: 600, y: 300 },
        { x: 800, y: 320 },
      ],
    });
    const firstDabs = mapBrushDabs(first);
    const repeatedDabs = mapBrushDabs(repeated);
    const secondDabs = mapBrushDabs(second);
    const document = documentWith([first, second, repeated]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó su canvas y buffer offscreen.');
    }

    const bufferContext = buffer.context;
    const arcs = callsOf(bufferContext, 'arc');
    const fills = callsOf(bufferContext, 'fill');
    const firstGroupLength = firstDabs.length + repeatedDabs.length;

    // Dos grupos: A+A' (por primera aparición) y después B. El buffer se
    // limpia una vez por grupo y pinta las dabs de A, A' y B en ese orden.
    expect(callsOf(bufferContext, 'clearRect')).toHaveLength(2);
    expect(arcs).toHaveLength(firstGroupLength + secondDabs.length);
    expectDabDraws(bufferContext, [
      ...firstDabs,
      ...repeatedDabs,
      ...secondDabs,
    ]);
    expect(
      fills
        .slice(0, firstGroupLength)
        .every((fill) => fill.style.fillStyle === first.color),
    ).toBe(true);
    expect(
      fills
        .slice(firstGroupLength)
        .every((fill) => fill.style.fillStyle === second.color),
    ).toBe(true);

    // Una composición por grupo, en orden de primera aparición y con la
    // opacidad de cada grupo.
    const compositions = callsOf(layerCanvas.context, 'drawImage');

    expect(compositions).toHaveLength(2);
    expect(compositions[0]?.args).toEqual([buffer.canvas, 0, 0]);
    expect(compositions[0]?.style.globalAlpha).toBeCloseTo(0.5, 9);
    expect(compositions[1]?.args).toEqual([buffer.canvas, 0, 0]);
    expect(compositions[1]?.style.globalAlpha).toBeCloseTo(0.9, 9);
  });

  it('separa en dos grupos las operaciones del mismo color con distinta opacidad', () => {
    const faint = brushOperation({
      id: 'brush-faint',
      seed: 601,
      color: '#336699',
      opacity: 0.5,
      points: [
        { x: 200, y: 400 },
        { x: 500, y: 400 },
      ],
    });
    const strong = brushOperation({
      id: 'brush-strong',
      seed: 602,
      color: '#336699',
      opacity: 0.8,
      points: [
        { x: 200, y: 500 },
        { x: 500, y: 500 },
      ],
    });
    const document = documentWith([faint, strong]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó su canvas y buffer offscreen.');
    }

    // La opacidad forma parte de la clave: aunque el color coincida, hay dos
    // grupos y dos composiciones con su opacidad respectiva.
    expect(callsOf(buffer.context, 'clearRect')).toHaveLength(2);

    const compositions = callsOf(layerCanvas.context, 'drawImage');

    expect(compositions).toHaveLength(2);
    expect(compositions[0]?.args).toEqual([buffer.canvas, 0, 0]);
    expect(compositions[0]?.style.globalAlpha).toBeCloseTo(0.5, 9);
    expect(compositions[1]?.args).toEqual([buffer.canvas, 0, 0]);
    expect(compositions[1]?.style.globalAlpha).toBeCloseTo(0.8, 9);
  });

  it('comparte el buffer entre terrain y water sin contaminación', () => {
    const terrain = brushOperation({
      id: 'brush-terrain',
      layerId: 'terrain',
      seed: 111,
      color: '#224466',
      opacity: 0.6,
    });
    const water = brushOperation({
      id: 'brush-water',
      layerId: 'water',
      seed: 222,
      color: '#337799',
      opacity: 0.35,
    });
    const terrainDabs = mapBrushDabs(terrain);
    const waterDabs = mapBrushDabs(water);
    const document = documentWith([terrain, water]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    // El update de costas corre antes del bucle de capas y crea sus 2 canvas
    // efecto (terreno y agua) en cuanto la máscara mezcla tierra y agua; tras
    // ellos, orden canónico de capas: cache de terrain, buffer compartido y
    // cache de water. No se crea un segundo buffer de pintura.
    expect(offscreens).toHaveLength(5);

    const terrainLayer = offscreens[2];
    const buffer = offscreens[3];
    const waterLayer = offscreens[4];

    if (
      terrainLayer === undefined ||
      buffer === undefined ||
      waterLayer === undefined
    ) {
      throw new Error('Las capas brush no crearon sus offscreens.');
    }

    const bufferContext = buffer.context;
    const fills = callsOf(bufferContext, 'fill');

    // Un único buffer pinta las dabs de ambas operaciones, en orden, y se
    // limpia antes de cada grupo de pintura (uno por operación aquí).
    expect(callsOf(bufferContext, 'arc')).toHaveLength(
      terrainDabs.length + waterDabs.length,
    );
    expect(callsOf(bufferContext, 'clearRect')).toHaveLength(2);
    expect(
      fills
        .slice(0, terrainDabs.length)
        .every((fill) => fill.style.fillStyle === terrain.color),
    ).toBe(true);
    expect(
      fills
        .slice(terrainDabs.length)
        .every((fill) => fill.style.fillStyle === water.color),
    ).toBe(true);

    // La capa water solo compone su grupo, una vez y con su opacidad.
    const waterCompositions = callsOf(waterLayer.context, 'drawImage');

    expect(waterCompositions).toHaveLength(1);
    expect(waterCompositions[0]?.args).toEqual([buffer.canvas, 0, 0]);
    expect(waterCompositions[0]?.style.globalAlpha).toBeCloseTo(0.35, 9);

    // La capa terrain compone el suyo con su propia opacidad.
    const terrainCompositions = callsOf(terrainLayer.context, 'drawImage');

    expect(terrainCompositions).toHaveLength(1);
    expect(terrainCompositions[0]?.style.globalAlpha).toBeCloseTo(0.6, 9);
  });

  it('invalida el cache del pincel al cambiar el tamaño del documento', () => {
    const operation = brushOperation();
    const dabs = mapBrushDabs(operation);
    const document = documentWith([operation]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó su canvas y buffer offscreen.');
    }

    expect([layerCanvas.canvas.width, layerCanvas.canvas.height]).toEqual([
      2_048, 1_152,
    ]);

    buffer.context.reset();

    // Misma referencia de operations, pero otro tamaño del documento: el cast
    // salta los tipos literales del preset de canvas.
    const resized: MapDocumentV4 = {
      ...document,
      canvas: { ...document.canvas, width: 1_024, height: 576 },
    } as MapDocumentV4;

    renderer.draw(sceneWith(resized));

    // El tamaño forma parte de la clave del cache: se repintan los dabs...
    expect(callsOf(buffer.context, 'arc')).toHaveLength(dabs.length);
    // ...y el canvas de capa se ajusta al nuevo tamaño.
    expect([layerCanvas.canvas.width, layerCanvas.canvas.height]).toEqual([
      1_024, 576,
    ]);
  });

  it('cambiar solo la opacidad de capa no reconstruye el cache', () => {
    const operation = brushOperation();
    const document = documentWith([operation]);
    const { renderer, context, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    const buffer = offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    buffer.context.reset();
    context.reset();

    // Misma referencia de operations; solo cambian las capas.
    const retinted: MapDocumentV4 = {
      ...document,
      layers: buildLayers(MAP_DOCUMENT_V4_LAYER_IDS, {
        terrain: { opacity: 0.2 },
      }),
    };

    renderer.draw(sceneWith(retinted));

    // La opacidad de capa no forma parte de la clave del cache: no se
    // reconstruyen los dabs.
    expect(callsOf(buffer.context, 'arc')).toHaveLength(0);

    // Pero el blit final adopta la nueva opacidad de capa.
    const blits = callsOf(context, 'drawImage');

    expect(blits).toHaveLength(1);
    expect(blits[0]?.style.globalAlpha).toBeCloseTo(0.2, 9);
  });

  it('compone una sola vez los dabs solapados de un autocruce', () => {
    const operation = brushOperation({
      points: [
        { x: 100, y: 200 },
        { x: 400, y: 200 },
        { x: 100, y: 200 },
      ],
      density: 1,
    });
    const dabs = mapBrushDabs(operation);
    const document = documentWith([operation]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó su canvas y buffer offscreen.');
    }

    const fills = callsOf(buffer.context, 'fill');

    // El trazo se solapa consigo mismo: hay muchos dabs y se repintan.
    expect(dabs.length).toBeGreaterThan(operation.points.length);
    expect(fills).toHaveLength(dabs.length);

    // Cada dab cuece solo su alfa (≤ 1), nunca la opacidad de la operación.
    fills.forEach((fill, index) => {
      const dab = dabs[index];

      if (dab === undefined) {
        throw new Error('Falta el dab de la prueba.');
      }

      expect(fill.style.globalAlpha).toBeCloseTo(
        Math.min(1, Math.max(0, dab.alpha)),
        9,
      );
      expect(fill.style.globalAlpha).toBeLessThanOrEqual(1);
    });

    // Aunque los dabs se solapen, el buffer se vuelca una única vez sobre la
    // capa con la opacidad de la operación.
    const compositions = callsOf(layerCanvas.context, 'drawImage');

    expect(compositions).toHaveLength(1);
    expect(compositions[0]?.style.globalAlpha).toBeCloseTo(
      operation.opacity,
      9,
    );
  });

  it('sin rugosidad no emite setTransform en el bucle de dabs', () => {
    const operation = brushOperation({ roughness: 0 });
    const dabs = mapBrushDabs(operation);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([operation])));

    const buffer = offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    for (const dab of dabs) {
      expect(dab.rotation).toBeUndefined();
      expect(dab.scale).toBeUndefined();
    }

    // Solo la identidad que deja el buffer al empezar el grupo: ningún dab
    // cambia la matriz.
    const transforms = callsOf(buffer.context, 'setTransform');

    expect(transforms).toHaveLength(1);
    expect(transforms[0]?.args).toEqual([1, 0, 0, 1, 0, 0]);
    expectDabDraws(buffer.context, dabs);
  });

  it('con rugosidad aplica la matriz por dab y dibuja el arc en el origen', () => {
    const operation = brushOperation({ roughness: 1 });
    const dabs = mapBrushDabs(operation);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([operation])));

    const buffer = offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    const arcs = callsOf(buffer.context, 'arc');
    const varied = dabs.filter((dab) => {
      const rotation = dab.rotation ?? 0;
      const scale = dab.scale ?? 1;

      return !(rotation === 0 && scale === 1);
    });

    expect(varied.length).toBeGreaterThan(0);
    // Una matriz por dab variado, más la identidad inicial y la restauración
    // final del grupo.
    expect(
      callsOf(buffer.context, 'setTransform').length,
    ).toBeGreaterThanOrEqual(varied.length + 1);
    expect(
      arcs.filter((call) => call.args[0] === 0 && call.args[1] === 0),
    ).toHaveLength(varied.length);
    // El grupo termina sin dejar una matriz compuesta en el buffer.
    expect(callsOf(buffer.context, 'setTransform').at(-1)?.args).toEqual([
      1, 0, 0, 1, 0, 0,
    ]);
    expectDabDraws(buffer.context, dabs);
  });

  it('pinta los dabs con DPR 2 y la transformación de cámara escalada', () => {
    const operation = brushOperation();
    const dabs = mapBrushDabs(operation);
    const { renderer, canvas, context, offscreens } = createHarness();

    renderer.resize(1_000, 600, 2);
    renderer.draw(sceneWith(documentWith([operation])));

    expect([canvas.width, canvas.height]).toEqual([2_000, 1_200]);

    const transforms = callsOf(context, 'setTransform');

    expect(transforms).toHaveLength(2);
    expect(transforms[0]?.args).toEqual([1, 0, 0, 1, 0, 0]);
    // ratio 2 × escala 0,5 = 1; el centro de cámara se compensa en píxeles.
    expect(transforms[1]?.args).toEqual([1, 0, 0, 1, -24, 24]);

    const buffer = offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    expectDabDraws(buffer.context, dabs);
  });
});

describe('renderer de operaciones: pincel con texturas', () => {
  it('sin createPattern cae al color plano de la operación', () => {
    const operation = brushOperation();
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([operation])));

    const buffer = offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    const fills = callsOf(buffer.context, 'fill');

    expect(callsOf(buffer.context, 'createPattern')).toHaveLength(0);
    expect(fills.length).toBeGreaterThan(0);
    expect(
      fills.every((fill) => fill.style.fillStyle === operation.color),
    ).toBe(true);
  });

  it('rellena cada dab con el patrón de textura en vez del color plano', () => {
    const operation = brushOperation();
    const dabs = mapBrushDabs(operation);
    const { renderer, offscreens } = createHarness({ textures: true });

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([operation])));

    const buffer = offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    const fills = callsOf(buffer.context, 'fill');
    const pattern = buffer.context.patterns[0];

    expect(callsOf(buffer.context, 'createPattern')).toHaveLength(1);
    expect(pattern).toBeDefined();
    expect(fills).toHaveLength(dabs.length);
    expect(fills.every((fill) => fill.style.fillStyle === pattern)).toBe(true);
    expect(fills[0]?.style.fillStyle).not.toBe(operation.color);
  });

  it('genera un solo patrón por grupo aunque el trazo tenga muchos dabs', () => {
    const operation = brushOperation({
      density: 1,
      points: [
        { x: 100, y: 300 },
        { x: 900, y: 320 },
      ],
    });
    const dabs = mapBrushDabs(operation);
    const { renderer, offscreens } = createHarness({ textures: true });

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([operation])));

    const buffer = offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    expect(dabs.length).toBeGreaterThan(10);
    expect(callsOf(buffer.context, 'fill')).toHaveLength(dabs.length);
    expect(callsOf(buffer.context, 'createPattern')).toHaveLength(1);
  });

  it('no regenera el patrón al redibujar el mismo documento', () => {
    const operation = brushOperation();
    const document = documentWith([operation]);
    const { renderer, offscreens } = createHarness({ textures: true });

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));
    renderer.draw(sceneWith(document));

    const buffer = offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    expect(callsOf(buffer.context, 'createPattern')).toHaveLength(1);

    // Un documento equivalente con otra referencia de operations no repinta
    // (el diff por identidad no encuentra cambios) ni regenera el patrón: la
    // caché de texturas persiste entre fotogramas.
    const next: MapDocumentV4 = {
      ...document,
      operations: [...document.operations],
    };

    buffer.context.reset();
    renderer.draw(sceneWith(next));

    expect(callsOf(buffer.context, 'arc')).toHaveLength(0);
    expect(callsOf(buffer.context, 'createPattern')).toHaveLength(0);

    // Incluso cuando un cambio real repinta una región, el patrón del grupo ya
    // cacheado se reutiliza en vez de crearse de nuevo.
    const appended = brushOperation({
      id: 'brush-appended',
      seed: 77,
      points: [
        { x: 700, y: 500 },
        { x: 800, y: 520 },
      ],
    });

    buffer.context.reset();
    renderer.draw(sceneWith(documentWith([operation, appended])));

    expect(callsOf(buffer.context, 'arc').length).toBeGreaterThan(0);
    expect(callsOf(buffer.context, 'createPattern')).toHaveLength(0);
  });

  it('comparte el patrón dentro del grupo y lo separa al cambiar variante o color', () => {
    const shared = brushOperation({ id: 'brush-shared', seed: 11 });
    const sameGroup = brushOperation({
      id: 'brush-same',
      seed: 22,
      points: [
        { x: 400, y: 500 },
        { x: 480, y: 510 },
      ],
    });
    const otherVariant = brushOperation({
      id: 'brush-variant',
      seed: 33,
      variant: 2,
    });
    const otherColor = brushOperation({
      id: 'brush-color',
      seed: 44,
      color: '#884422',
    });
    const { renderer, offscreens } = createHarness({ textures: true });

    renderer.resize(1_000, 600, 1);
    renderer.draw(
      sceneWith(documentWith([shared, sameGroup, otherVariant, otherColor])),
    );

    const buffer = offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    const fills = callsOf(buffer.context, 'fill');
    const [sharedPattern, variantPattern, colorPattern] =
      buffer.context.patterns;

    // Mismo color+opacidad+variant ⇒ un patrón; distinta variant o color ⇒
    // patrones distintos.
    expect(callsOf(buffer.context, 'createPattern')).toHaveLength(3);
    expect(new Set([sharedPattern, variantPattern, colorPattern]).size).toBe(3);

    const sharedCount =
      mapBrushDabs(shared).length + mapBrushDabs(sameGroup).length;
    const variantCount = mapBrushDabs(otherVariant).length;

    expect(
      fills
        .slice(0, sharedCount)
        .every((fill) => fill.style.fillStyle === sharedPattern),
    ).toBe(true);
    expect(
      fills
        .slice(sharedCount, sharedCount + variantCount)
        .every((fill) => fill.style.fillStyle === variantPattern),
    ).toBe(true);
    expect(
      fills
        .slice(sharedCount + variantCount)
        .every((fill) => fill.style.fillStyle === colorPattern),
    ).toBe(true);
  });

  it('dispose libera también los tiles de textura cacheados', () => {
    const { renderer, offscreens } = createHarness({ textures: true });

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([brushOperation()])));

    // [0] canvas de capa, [1] buffer y [2] tile de la textura.
    const tile = offscreens[2];

    if (tile === undefined) {
      throw new Error('La caché de texturas no creó su tile.');
    }

    expect([tile.canvas.width, tile.canvas.height]).toEqual([64, 64]);

    renderer.dispose();

    expect([tile.canvas.width, tile.canvas.height]).toEqual([0, 0]);
  });
});

describe('renderer de operaciones: rectángulo sucio del cache de pincel (#485)', () => {
  it('al añadir una operación brush limpia y repinta solo su región', () => {
    const far = brushOperation({
      id: 'brush-far',
      seed: 71,
      points: [
        { x: 100, y: 200 },
        { x: 200, y: 220 },
      ],
    });
    const appended = brushOperation({
      id: 'brush-appended',
      seed: 72,
      points: [
        { x: 700, y: 500 },
        { x: 800, y: 520 },
      ],
    });
    const appendedDabs = mapBrushDabs(appended);
    const first = documentWith([far]);
    const next = documentWith([far, appended]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(first));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó sus offscreens.');
    }

    layerCanvas.context.reset();
    buffer.context.reset();

    renderer.draw(sceneWith(next));

    const region = expectedDirtyRegion([appended], next);
    const clears = callsOf(layerCanvas.context, 'clearRect');

    // Solo se limpia la región de la operación añadida, nunca el canvas entero.
    expect(clears).toHaveLength(1);
    expect(clears[0]?.args).toEqual([
      region.x,
      region.y,
      region.width,
      region.height,
    ]);
    expect(clears[0]?.args).not.toEqual([
      0,
      0,
      layerCanvas.canvas.width,
      layerCanvas.canvas.height,
    ]);

    // El volcado a la capa es un drawImage de 9 argumentos limitado a la
    // región.
    const blits = callsOf(layerCanvas.context, 'drawImage');

    expect(blits).toHaveLength(1);
    expect(blits[0]?.args).toEqual([
      buffer.canvas,
      region.x,
      region.y,
      region.width,
      region.height,
      region.x,
      region.y,
      region.width,
      region.height,
    ]);

    // Solo se repintan los dabs de la operación que toca la región: la
    // operación lejana no aporta ningún arc.
    expectDabDraws(buffer.context, appendedDabs);
  });

  it('un cambio en otra capa brush no repinta la capa cacheada', () => {
    const terrain = brushOperation({
      id: 'brush-terrain',
      layerId: 'terrain',
      seed: 111,
      color: '#224466',
      opacity: 0.6,
    });
    const water = brushOperation({
      id: 'brush-water',
      layerId: 'water',
      seed: 222,
      color: '#337799',
      opacity: 0.35,
    });
    const changedWater = brushOperation({
      id: 'brush-water',
      layerId: 'water',
      seed: 333,
      color: '#337799',
      opacity: 0.35,
    });
    const first = documentWith([terrain, water]);
    const next = documentWith([terrain, changedWater]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(first));

    // Mismo reparto que el test del buffer compartido: costas, cache de
    // terrain, buffer y cache de water.
    const terrainLayer = offscreens[2];
    const buffer = offscreens[3];
    const waterLayer = offscreens[4];

    if (
      terrainLayer === undefined ||
      buffer === undefined ||
      waterLayer === undefined
    ) {
      throw new Error('Las capas brush no crearon sus offscreens.');
    }

    terrainLayer.context.reset();
    buffer.context.reset();
    waterLayer.context.reset();

    renderer.draw(sceneWith(next));

    // El cambio es de water: la capa terrain no se limpia ni se repinta.
    expect(terrainLayer.context.calls).toHaveLength(0);

    // water sí se repinta, solo su región, y el buffer pinta sus dabs.
    expect(callsOf(waterLayer.context, 'clearRect')).toHaveLength(1);
    expect(callsOf(buffer.context, 'arc')).toHaveLength(
      mapBrushDabs(changedWater).length,
    );
  });

  it('al deshacer limpia la región de la operación eliminada sin repintar el resto', () => {
    const kept = brushOperation({
      id: 'brush-kept',
      seed: 81,
      points: [
        { x: 100, y: 200 },
        { x: 200, y: 220 },
      ],
    });
    const removed = brushOperation({
      id: 'brush-removed',
      seed: 82,
      points: [
        { x: 700, y: 500 },
        { x: 800, y: 520 },
      ],
    });
    const withBoth = documentWith([kept, removed]);
    const undone = documentWith([kept]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(withBoth));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó sus offscreens.');
    }

    layerCanvas.context.reset();
    buffer.context.reset();

    renderer.draw(sceneWith(undone));

    const region = expectedDirtyRegion([removed], undone);
    const clears = callsOf(layerCanvas.context, 'clearRect');

    // Solo se limpia la región del trazo eliminado: el resto del canvas de la
    // capa conserva lo ya pintado para las demás operaciones.
    expect(clears).toHaveLength(1);
    expect(clears[0]?.args).toEqual([
      region.x,
      region.y,
      region.width,
      region.height,
    ]);
    // Nada vuelve a pintarse en esa región (la operación restante está lejos),
    // así que no queda contenido previo bajo ella.
    expect(callsOf(layerCanvas.context, 'drawImage')).toHaveLength(0);
    expect(callsOf(buffer.context, 'arc')).toHaveLength(0);
  });

  it('si la región sucia supera la mitad del canvas repinta la capa completa', () => {
    const small = brushOperation({ id: 'brush-small', seed: 91 });
    const huge = brushOperation({
      id: 'brush-huge',
      seed: 92,
      size: 400,
      points: [
        { x: 100, y: 100 },
        { x: 1_900, y: 1_000 },
      ],
    });
    const first = documentWith([small]);
    const next = documentWith([small, huge]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(first));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó sus offscreens.');
    }

    // La región de la operación enorme cubre todo el canvas, así que el
    // repintado por región se descarta.
    const region = expectedDirtyRegion([small, huge], next);

    expect(region).toEqual({
      x: 0,
      y: 0,
      width: layerCanvas.canvas.width,
      height: layerCanvas.canvas.height,
    });

    layerCanvas.context.reset();

    renderer.draw(sceneWith(next));

    const clears = callsOf(layerCanvas.context, 'clearRect');

    // Fallback: se limpia el canvas entero y se compone con el blit completo
    // de 3 argumentos.
    expect(clears).toHaveLength(1);
    expect(clears[0]?.args).toEqual([
      0,
      0,
      layerCanvas.canvas.width,
      layerCanvas.canvas.height,
    ]);

    const blits = callsOf(layerCanvas.context, 'drawImage');

    expect(blits).toHaveLength(1);
    expect(blits[0]?.args).toEqual([buffer.canvas, 0, 0]);
  });

  it('cierra la región sobre las operaciones solapadas antes de repintar', () => {
    const first = brushOperation({
      id: 'brush-first',
      seed: 61,
      points: [
        { x: 100, y: 200 },
        { x: 200, y: 220 },
      ],
    });
    const second = brushOperation({
      id: 'brush-second',
      seed: 62,
      points: [
        { x: 180, y: 210 },
        { x: 280, y: 230 },
      ],
    });
    const firstDabs = mapBrushDabs(first);
    const secondDabs = mapBrushDabs(second);
    const initial = documentWith([first]);
    const next = documentWith([first, second]);
    const { renderer, offscreens } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(initial));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    if (layerCanvas === undefined || buffer === undefined) {
      throw new Error('La capa brush no creó sus offscreens.');
    }

    layerCanvas.context.reset();
    buffer.context.reset();

    renderer.draw(sceneWith(next));

    // La región cerrada cubre la unión de ambas bboxes (margen incluido), no
    // solo la de la operación nueva.
    const region = expectedDirtyRegion([first, second], next);
    const clears = callsOf(layerCanvas.context, 'clearRect');

    expect(clears).toHaveLength(1);
    expect(clears[0]?.args).toEqual([
      region.x,
      region.y,
      region.width,
      region.height,
    ]);

    // Al cubrir la región de ambas operaciones se repintan también los dabs
    // de la operación antigua que la cruza.
    expectDabDraws(buffer.context, [...firstDabs, ...secondDabs]);
  });
});

describe('renderer de operaciones: sellos deterministas', () => {
  function drawStamp(seed: number, stamp: 'forest' | 'mountain'): Harness {
    const document = documentWith([
      stampOperation({
        seed,
        stamp,
        layerId: stamp === 'forest' ? 'vegetation' : 'relief',
      }),
    ]);
    const harness = createHarness();

    harness.renderer.resize(1_000, 600, 1);
    harness.renderer.draw(sceneWith(document));

    return harness;
  }

  function stampSequence(seed: number, stamp: 'forest' | 'mountain') {
    return drawStamp(seed, stamp)
      .context.calls.filter((call) => call.method !== 'clearRect')
      .map((call) => [call.method, call.args] as const);
  }

  it('pinta montaña y bosque con su tinta', () => {
    const mountain = callsOf(drawStamp(21, 'mountain').context, 'stroke');
    const forest = callsOf(drawStamp(22, 'forest').context, 'stroke');

    expect(mountain.length).toBeGreaterThan(0);
    expect(forest.length).toBeGreaterThan(0);
    expect(mountain.every((call) => call.style.strokeStyle === '#6f6152')).toBe(
      true,
    );
    expect(forest.every((call) => call.style.strokeStyle === '#4c6b45')).toBe(
      true,
    );
  });

  it('con la misma semilla repite exactamente la secuencia de llamadas', () => {
    expect(stampSequence(77, 'mountain')).toEqual(
      stampSequence(77, 'mountain'),
    );
    expect(stampSequence(78, 'forest')).toEqual(stampSequence(78, 'forest'));
  });
});

describe('renderer de operaciones: profundidad de sellos', () => {
  it('pinta delante el sello con mayor Y aunque se creara antes', () => {
    const far = stampOperation({ id: 'stamp-far', y: 200, seed: 1 });
    const near = stampOperation({ id: 'stamp-near', y: 500, seed: 2 });
    const document = documentWith([near, far]);
    const { renderer, context } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    expect(callsOf(context, 'translate').map((call) => call.args)).toEqual([
      [far.x, far.y],
      [near.x, near.y],
    ]);
  });

  it('desempata por id los sellos con la misma Y', () => {
    const second = stampOperation({ id: 'stamp-b', x: 800, y: 300, seed: 2 });
    const first = stampOperation({ id: 'stamp-a', x: 500, y: 300, seed: 1 });
    const document = documentWith([second, first]);
    const { renderer, context } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    expect(callsOf(context, 'translate').map((call) => call.args)).toEqual([
      [first.x, first.y],
      [second.x, second.y],
    ]);
  });

  it('ordena cada capa por separado sin mutar el documento', () => {
    const operations: MapV4Operation[] = [
      stampOperation({
        id: 'forest-high',
        layerId: 'vegetation',
        stamp: 'forest',
        y: 500,
        seed: 4,
      }),
      stampOperation({
        id: 'mountain-high',
        layerId: 'relief',
        y: 500,
        seed: 2,
      }),
      stampOperation({
        id: 'forest-low',
        layerId: 'vegetation',
        stamp: 'forest',
        y: 100,
        seed: 3,
      }),
      stampOperation({ id: 'mountain-low', layerId: 'relief', y: 100, seed: 1 }),
    ];
    const document = documentWith(operations);
    const { renderer, context } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    // Orden canónico de capas: relieve antes que vegetación; dentro de cada
    // capa, de menor a mayor Y (el de mayor Y queda delante).
    expect(callsOf(context, 'translate').map((call) => call.args[1])).toEqual([
      100, 500, 100, 500,
    ]);
    // El Y-sort es solo de render: la lista original conserva su orden.
    expect(operations.map((operation) => operation.id)).toEqual([
      'forest-high',
      'mountain-high',
      'forest-low',
      'mountain-low',
    ]);
  });

  it('mantiene el orden de caminos y etiquetas', () => {
    const firstPath = pathOperation({
      id: 'path-a',
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
    });
    const secondPath = pathOperation({
      id: 'path-b',
      points: [
        { x: 300, y: 300 },
        { x: 400, y: 300 },
      ],
    });
    const document = documentWith([secondPath, firstPath]);
    const { renderer, context } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(document));

    expect(callsOf(context, 'moveTo').map((call) => call.args)).toEqual([
      [300, 300],
      [100, 100],
    ]);
  });
});

describe('renderer de operaciones: caminos', () => {
  it('pinta una polilínea con moveTo/lineTo y trazo', () => {
    const operation = pathOperation();
    const { renderer, context } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([operation])));

    const moveTos = callsOf(context, 'moveTo');
    const lineTos = callsOf(context, 'lineTo');
    const strokes = callsOf(context, 'stroke');

    expect(moveTos[0]?.args).toEqual([100, 400]);
    expect(lineTos.map((call) => call.args)).toEqual([
      [300, 420],
      [500, 410],
    ]);
    expect(strokes).toHaveLength(1);
    expect(strokes[0]?.style.strokeStyle).toBe(operation.color);
    expect(strokes[0]?.style.lineWidth).toBe(operation.width);
    expect(strokes[0]?.style.lineJoin).toBe('round');
    expect(strokes[0]?.style.lineCap).toBe('round');
    expect(callsOf(context, 'fill')).toHaveLength(0);
  });

  it('con un solo punto pinta un disco del ancho del trazo', () => {
    const operation = pathOperation({
      points: [{ x: 700, y: 400 }],
      width: 10,
    });
    const { renderer, context } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([operation])));

    const arcs = callsOf(context, 'arc');

    expect(arcs).toHaveLength(1);
    expect(arcs[0]?.args).toEqual([700, 400, 5, 0, TWO_PI]);
    expect(callsOf(context, 'fill')).toHaveLength(1);
    expect(callsOf(context, 'stroke')).toHaveLength(0);
  });
});

describe('renderer de operaciones: anotaciones', () => {
  it('usa la fuente y el tamaño del rol label, y pinta el halo antes del relleno', () => {
    const operation = labelOperation({ halo: '#ffffff', size: 24 });
    const { renderer, context } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([operation])));

    const strokeTexts = callsOf(context, 'strokeText');
    const fillTexts = callsOf(context, 'fillText');

    expect(strokeTexts).toHaveLength(1);
    expect(fillTexts).toHaveLength(1);
    expect(strokeTexts[0]?.args).toEqual(['Puerto', 700, 400]);
    expect(fillTexts[0]?.args).toEqual(['Puerto', 700, 400]);
    expect(callIndex(context, 'strokeText')).toBeLessThan(
      callIndex(context, 'fillText'),
    );

    const fill = fillTexts[0];

    expect(fill?.style.font).toBe(`24px ${LABEL_FONT_FAMILY}`);
    expect(fill?.style.textAlign).toBe('center');
    expect(fill?.style.textBaseline).toBe('middle');
    expect(fill?.style.fillStyle).toBe(operation.color);
    expect(strokeTexts[0]?.style.strokeStyle).toBe('#ffffff');
    expect(strokeTexts[0]?.style.lineWidth).toBeCloseTo(2.88, 9);
  });

  it('con rol icon escala la fuente y sin halo no llama a strokeText', () => {
    const operation = labelOperation({
      role: 'icon',
      halo: null,
      size: 20,
    });
    const { renderer, context } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([operation])));

    const fillTexts = callsOf(context, 'fillText');

    expect(fillTexts).toHaveLength(1);
    expect(fillTexts[0]?.style.font).toBe(`22px ${LABEL_FONT_FAMILY}`);
    expect(callsOf(context, 'strokeText')).toHaveLength(0);
  });
});

describe('renderer de operaciones: descarte fuera del viewport', () => {
  it('no genera llamadas de dibujo para una operación fuera de la vista', () => {
    const operation = stampOperation({ x: 10, y: 10, size: 8 });
    const camera: RasterCamera = { centerX: 1_024, centerY: 576, scale: 2 };
    const { renderer, context } = createHarness();

    renderer.resize(1_000, 600, 1);
    renderer.draw(sceneWith(documentWith([operation]), camera));

    expect(callsOf(context, 'translate')).toHaveLength(0);
    expect(callsOf(context, 'moveTo')).toHaveLength(0);
    expect(callsOf(context, 'lineTo')).toHaveLength(0);
    expect(callsOf(context, 'stroke')).toHaveLength(0);
    expect(callsOf(context, 'fillText')).toHaveLength(0);
  });
});

describe('renderer de operaciones: dispose', () => {
  it('deja draw/resize como no-op y libera los offscreen', () => {
    const { renderer, canvas, context, offscreens } = createHarness();

    renderer.resize(100, 100, 1);
    renderer.draw(sceneWith(documentWith([brushOperation()])));

    const layerCanvas = offscreens[0];
    const buffer = offscreens[1];

    expect(layerCanvas).toBeDefined();
    expect(buffer).toBeDefined();
    expect(layerCanvas?.canvas.width).toBe(2_048);
    expect(buffer?.canvas.width).toBe(2_048);

    renderer.dispose();
    context.reset();

    renderer.draw(sceneWith(documentWith([brushOperation()])));
    renderer.resize(200, 200, 2);

    expect(context.calls).toHaveLength(0);
    expect([canvas.width, canvas.height]).toEqual([100, 100]);
    // Se liberan los dos canvas offscreen: el cache de capa y el buffer.
    expect([layerCanvas?.canvas.width, layerCanvas?.canvas.height]).toEqual([
      0, 0,
    ]);
    expect([buffer?.canvas.width, buffer?.canvas.height]).toEqual([0, 0]);
  });
});

describe('renderer de operaciones: preview del trazo', () => {
  function previewWith(
    overrides: Partial<RasterOperationsPreview> = {},
  ): RasterOperationsPreview {
    return {
      layerId: 'terrain',
      points: [
        { x: 100, y: 200 },
        { x: 300, y: 220 },
      ],
      size: 80,
      opacity: 0.5,
      roughness: 0.3,
      density: 0.7,
      color: '#336699',
      variant: 1,
      ...overrides,
    };
  }

  /** Redimensiona y dibuja la escena con la preview indicada. */
  function drawPreview(
    harness: Harness,
    preview: RasterOperationsPreview,
    document: MapDocumentV4 = documentWith([]),
  ): void {
    harness.renderer.resize(1_000, 600, 1);
    harness.renderer.draw({ ...sceneWith(document), preview });
  }

  it('pinta los dabs en el buffer y los compone una vez tras las capas', () => {
    const harness = createHarness();
    const document = documentWith([labelOperation()]);

    drawPreview(harness, previewWith(), document);

    const { context, offscreens } = harness;
    const buffer = offscreens[0];

    if (buffer === undefined) {
      throw new Error('La preview no creó su buffer de pintura.');
    }

    const bufferArcs = callsOf(buffer.context, 'arc');
    const bufferFills = callsOf(buffer.context, 'fill');

    // Los dabs se pintan en el buffer con su alfa, no en el contexto principal.
    expect(bufferArcs.length).toBeGreaterThan(0);
    expect(bufferFills).toHaveLength(bufferArcs.length);
    expect(callsOf(context, 'arc')).toHaveLength(0);
    expect(callsOf(context, 'fill')).toHaveLength(0);

    // Una única composición sobre el lienzo y después de la etiqueta del
    // documento.
    const compositions = callsOf(context, 'drawImage').filter(
      (call) => call.args[0] === buffer.canvas,
    );

    expect(compositions).toHaveLength(1);
    expect(callIndex(context, 'drawImage')).toBeGreaterThan(
      callIndex(context, 'fillText'),
    );
    // La preview se dibuja fuera del documento: no añade operaciones.
    expect(document.operations).toHaveLength(1);
  });

  it('aplica la opacidad una sola vez al componer y conserva el alfa por dab en el buffer', () => {
    const harness = createHarness();
    const preview = previewWith({ roughness: 0.5 });

    drawPreview(harness, { ...preview, opacity: 1 });

    const buffer = harness.offscreens[0];

    if (buffer === undefined) {
      throw new Error('La preview no creó su buffer de pintura.');
    }

    const reference = callsOf(buffer.context, 'fill').map(
      (call) => call.style.globalAlpha,
    );

    expect(reference.length).toBeGreaterThan(0);
    // La rugosidad varía el alfa por dab: hay valores por debajo de 1.
    expect(reference.some((alpha) => alpha < 1)).toBe(true);
    // Con opacidad 1 el blit no altera el alfa.
    expect(callsOf(harness.context, 'drawImage')[0]?.style.globalAlpha).toBe(1);

    buffer.context.reset();
    harness.context.reset();
    drawPreview(harness, { ...preview, opacity: 0.5 });

    // El buffer solo conoce el alfa por dab: no se reparte la opacidad.
    expect(
      callsOf(buffer.context, 'fill').map((call) => call.style.globalAlpha),
    ).toEqual(reference);

    // La opacidad del conjunto se aplica una única vez en la composición.
    const blits = callsOf(harness.context, 'drawImage');

    expect(blits).toHaveLength(1);
    expect(blits[0]?.style.globalAlpha).toBe(0.5);
  });

  it.each([
    ['sin puntos', previewWith({ points: [] })],
    ['tamaño no finito', previewWith({ size: Number.NaN })],
    ['opacidad cero', previewWith({ opacity: 0 })],
  ])('una preview inválida (%s) no rompe ni dibuja', (_label, preview) => {
    const harness = createHarness();

    harness.renderer.resize(1_000, 600, 1);

    expect(() => {
      harness.renderer.draw({ ...sceneWith(documentWith([])), preview });
    }).not.toThrow();

    expect(callsOf(harness.context, 'arc')).toHaveLength(0);
    expect(callsOf(harness.context, 'fill')).toHaveLength(0);
    expect(callsOf(harness.context, 'drawImage')).toHaveLength(0);
    // Una preview inválida ni siquiera crea el buffer de pintura.
    expect(harness.offscreens).toHaveLength(0);
  });

  it('no contamina: la misma escena repite llamadas y el documento no cambia', () => {
    const harness = createHarness();
    const document = documentWith([pathOperation()]);
    const preview = previewWith();

    harness.renderer.resize(1_000, 600, 1);
    harness.renderer.draw({ ...sceneWith(document), preview });

    const firstPass = harness.context.calls.map((call) => ({
      method: call.method,
      args: call.args,
    }));

    harness.context.reset();
    harness.renderer.draw({ ...sceneWith(document), preview });

    const secondPass = harness.context.calls.map((call) => ({
      method: call.method,
      args: call.args,
    }));

    // Determinista entre fotogramas: misma secuencia exacta de llamadas.
    expect(secondPass).toEqual(firstPass);
    // El documento de entrada conserva sus operaciones intactas.
    expect(document.operations).toHaveLength(1);
  });

  it('pinta todos sus dabs sin filtro de región y no toca el documento', () => {
    const operation = brushOperation({ id: 'brush-doc', seed: 51 });
    const document = documentWith([operation]);
    const preview = previewWith();
    const harness = createHarness();

    harness.renderer.resize(1_000, 600, 1);
    harness.renderer.draw(sceneWith(document));

    const buffer = harness.offscreens[1];

    if (buffer === undefined) {
      throw new Error('La capa brush no creó su buffer offscreen.');
    }

    // Referencia: la misma preview sin documento, donde no existe ninguna
    // región sucia que pueda filtrar dabs.
    const isolated = createHarness();

    isolated.renderer.resize(1_000, 600, 1);
    isolated.renderer.draw({ ...sceneWith(documentWith([])), preview });

    const isolatedBuffer = isolated.offscreens[0];

    if (isolatedBuffer === undefined) {
      throw new Error('La preview no creó su buffer de pintura.');
    }

    buffer.context.reset();
    harness.renderer.draw({ ...sceneWith(document), preview });

    const arcs = callsOf(buffer.context, 'arc');

    expect(arcs.length).toBeGreaterThan(0);
    expect(arcs.map((call) => call.args)).toEqual(
      callsOf(isolatedBuffer.context, 'arc').map((call) => call.args),
    );

    // Ni el documento ni la referencia del cache cambian: el siguiente
    // fotograma sin preview no repinta la capa.
    expect(document.operations).toHaveLength(1);
    expect(document.operations[0]).toBe(operation);

    buffer.context.reset();
    harness.renderer.draw(sceneWith(document));

    expect(callsOf(buffer.context, 'arc')).toHaveLength(0);
  });

  it('tras dispose el draw con preview es no-op', () => {
    const harness = createHarness();

    harness.renderer.resize(1_000, 600, 1);
    harness.renderer.dispose();
    harness.context.reset();

    harness.renderer.draw({
      ...sceneWith(documentWith([])),
      preview: previewWith(),
    });

    expect(harness.context.calls).toHaveLength(0);
    expect(callsOf(harness.context, 'arc')).toHaveLength(0);
    expect(callsOf(harness.context, 'drawImage')).toHaveLength(0);
  });
});
