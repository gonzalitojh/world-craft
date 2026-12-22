import { describe, expect, it } from 'vitest';

import {
  MAP_DOCUMENT_V4_BACKGROUND_COLOR,
  MAP_DOCUMENT_V4_BASE_BACKGROUNDS,
  MAP_DOCUMENT_V4_BASE_KINDS,
  MAP_DOCUMENT_V4_CANVAS_LIMITS,
  MAP_DOCUMENT_V4_CANVAS_PRESET,
  MAP_DOCUMENT_V4_CANVAS_PRESETS,
  MAP_DOCUMENT_V4_FORMAT,
  MAP_DOCUMENT_V4_LAYER_IDS,
  MAP_DOCUMENT_V4_LIMITS,
  MAP_DOCUMENT_V4_OPERATION_KINDS,
  MAP_DOCUMENT_V4_VERSION,
  byteLength,
  createDefaultMapV4Layers,
  createEmptyMapDocumentV4,
  findMapV4CanvasPreset,
  isMapV4BaseKind,
  isMapV4CanvasPresetId,
  isMapV4LayerPermutation,
  parseMapDocumentV4,
  parseMapDocumentV4Json,
  readMapDocumentVersion,
  serializeMapDocumentV4,
  serializeMapDocumentV4Compact,
  validateMapDocumentV4,
  type MapDocumentV4,
  type MapDocumentV4Result,
  type MapV4Operation,
} from '@/shared/maps/document-v4';
import {
  createEmptyMapDocument,
  serializeMapDocument,
  validateMapDocument,
} from '@/shared/maps/document';

function expectOk(result: MapDocumentV4Result): MapDocumentV4 {
  expect(result.ok).toBe(true);

  if (!result.ok) {
    throw new Error(`Se esperaba un documento válido: ${result.error.code}`);
  }

  return result.document;
}

function expectError(
  result: MapDocumentV4Result,
  code: string,
  path?: string,
): void {
  expect(result.ok).toBe(false);

  if (result.ok) {
    throw new Error('Se esperaba un error de validación.');
  }

  expect(result.error.code).toBe(code);

  if (path !== undefined) {
    expect(result.error.path).toBe(path);
  }
}

function withOperations(operations: readonly unknown[]): unknown {
  return { ...createEmptyMapDocumentV4(), operations };
}

function withCanvas(canvas: unknown): unknown {
  return { ...createEmptyMapDocumentV4(), canvas };
}

function withLayers(layers: readonly unknown[]): unknown {
  return { ...createEmptyMapDocumentV4(), layers };
}

function brushOperation(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    kind: 'brush',
    id: 'brush-1',
    layerId: 'terrain',
    seed: 42,
    points: [{ x: 100, y: 100 }],
    size: 24,
    opacity: 0.8,
    roughness: 0.3,
    density: 0.5,
    color: '#aabbcc',
    variant: 2,
    ...overrides,
  };
}

function stampOperation(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    kind: 'stamp',
    id: 'stamp-1',
    layerId: 'vegetation',
    seed: 7,
    stamp: 'forest',
    x: 300,
    y: 200,
    size: 120,
    rotation: 0,
    variant: 3,
    ...overrides,
  };
}

function pathOperation(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    kind: 'path',
    id: 'path-1',
    layerId: 'routes',
    seed: 11,
    points: [{ x: 100, y: 100 }],
    width: 6,
    color: '#8c6d2f',
    rank: 'primary',
    ...overrides,
  };
}

function labelOperation(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    kind: 'label',
    id: 'label-1',
    layerId: 'annotations',
    seed: 13,
    text: 'Puerto Viejo',
    x: 400,
    y: 300,
    size: 20,
    color: '#222723',
    role: 'label',
    halo: '#fbfaf7',
    ...overrides,
  };
}

function brushOperations(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, index) =>
    brushOperation({ id: `brush-${index}` }),
  );
}

function stampOperations(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, index) =>
    stampOperation({ id: `stamp-${index}` }),
  );
}

function pathOperations(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, index) =>
    pathOperation({ id: `path-${index}` }),
  );
}

function pointsWithinCanvas(count: number): { x: number; y: number }[] {
  return Array.from({ length: count }, (_, index) => ({
    x: index % 2_048,
    y: index % 1_152,
  }));
}

/**
 * Operaciones ya normalizadas para fixtures grandes.
 *
 * Se construyen directamente para no gastar una pasada de Zod antes de
 * serializar; los `parseMapDocumentV4Json` del test siguen validando.
 */
function typedLargePathOperations(
  count: number,
  pointCount: number,
): readonly MapV4Operation[] {
  return Array.from({ length: count }, (_, index) => ({
    kind: 'path' as const,
    id: `path-${index}`,
    layerId: 'routes' as const,
    seed: 11,
    points: pointsWithinCanvas(pointCount),
    width: 6,
    color: '#8c6d2f',
    rank: 'primary' as const,
  }));
}

describe('documento v4: constantes y documento por defecto', () => {
  it('expone formato, versión, capas canónicas y tipos de operación', () => {
    expect(MAP_DOCUMENT_V4_FORMAT).toBe('world-craft-map');
    expect(MAP_DOCUMENT_V4_VERSION).toBe(4);
    expect(MAP_DOCUMENT_V4_LAYER_IDS).toEqual([
      'terrain',
      'water',
      'relief',
      'vegetation',
      'routes',
      'annotations',
    ]);
    expect(MAP_DOCUMENT_V4_OPERATION_KINDS).toEqual([
      'brush',
      'stamp',
      'path',
      'label',
    ]);
    expect(MAP_DOCUMENT_V4_LIMITS).toMatchObject({
      maxLayers: 6,
      maxBrushOperations: 5_000,
      maxStampOperations: 10_000,
      maxOperations: 20_000,
      maxPointsPerOperation: 4_096,
      maxBytes: 8 * 1024 * 1024,
      maxInputBytes: 64 * 1024 * 1024,
      maxTextLength: 240,
      maxIdLength: 64,
    });
  });

  it('publica presets de canvas dentro de los límites y mantiene 2048×1152', () => {
    expect(MAP_DOCUMENT_V4_CANVAS_PRESET).toBe(
      MAP_DOCUMENT_V4_CANVAS_PRESETS[0],
    );
    expect(MAP_DOCUMENT_V4_CANVAS_PRESET).toMatchObject({
      width: 2_048,
      height: 1_152,
    });
    expect(MAP_DOCUMENT_V4_BACKGROUND_COLOR).toBe('#fbfaf7');
    expect(MAP_DOCUMENT_V4_CANVAS_PRESETS.length).toBeGreaterThan(1);

    for (const preset of MAP_DOCUMENT_V4_CANVAS_PRESETS) {
      expect(isMapV4CanvasPresetId(preset.id)).toBe(true);
      expect(preset.width).toBeGreaterThanOrEqual(
        MAP_DOCUMENT_V4_CANVAS_LIMITS.minWidth,
      );
      expect(preset.width).toBeLessThanOrEqual(
        MAP_DOCUMENT_V4_CANVAS_LIMITS.maxWidth,
      );
      expect(preset.height).toBeGreaterThanOrEqual(
        MAP_DOCUMENT_V4_CANVAS_LIMITS.minHeight,
      );
      expect(preset.height).toBeLessThanOrEqual(
        MAP_DOCUMENT_V4_CANVAS_LIMITS.maxHeight,
      );
      expect(findMapV4CanvasPreset(preset.id)).toBe(preset);
    }

    expect(isMapV4CanvasPresetId('2048')).toBe(false);
    expect(isMapV4CanvasPresetId(2_048)).toBe(false);
    expect(findMapV4CanvasPreset('desconocido')).toBeNull();
  });

  it('declara las bases iniciales con fondos estables', () => {
    expect(MAP_DOCUMENT_V4_BASE_KINDS).toEqual(['land', 'sea']);

    for (const base of MAP_DOCUMENT_V4_BASE_KINDS) {
      expect(isMapV4BaseKind(base)).toBe(true);
      expect(MAP_DOCUMENT_V4_BASE_BACKGROUNDS[base]).toMatch(/^#[0-9a-f]{6}$/);
    }

    expect(MAP_DOCUMENT_V4_BASE_BACKGROUNDS.land).toBe(
      MAP_DOCUMENT_V4_BACKGROUND_COLOR,
    );
    expect(MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea).not.toBe(
      MAP_DOCUMENT_V4_BASE_BACKGROUNDS.land,
    );
    expect(isMapV4BaseKind('water')).toBe(false);
    expect(isMapV4BaseKind(null)).toBe(false);
  });

  it('materializa la base mar como fondo y capas iniciales, sin operaciones', () => {
    const sea = createEmptyMapDocumentV4({ base: 'sea' });
    const land = createEmptyMapDocumentV4({ base: 'land' });

    expect(sea.canvas.background).toBe(MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea);
    expect(land.canvas.background).toBe(MAP_DOCUMENT_V4_BASE_BACKGROUNDS.land);
    expect(sea.operations).toEqual([]);
    expect(land.operations).toEqual([]);
    expect(sea.layers.map((layer) => layer.id)).toEqual([
      'water',
      'terrain',
      ...MAP_DOCUMENT_V4_LAYER_IDS.slice(2),
    ]);
    expect(land.layers.map((layer) => layer.id)).toEqual([
      ...MAP_DOCUMENT_V4_LAYER_IDS,
    ]);
    expect(sea.layers).toHaveLength(MAP_DOCUMENT_V4_LAYER_IDS.length);
    expectOk(validateMapDocumentV4(sea));
    expectOk(validateMapDocumentV4(land));
  });

  it('crea un documento vacío válido con seis capas por defecto', () => {
    const document = createEmptyMapDocumentV4();

    expect(document.format).toBe('world-craft-map');
    expect(document.version).toBe(4);
    expect(document.canvas).toEqual({
      width: 2_048,
      height: 1_152,
      background: '#fbfaf7',
      metersPerPixel: 1,
    });
    expect(document.layers.map((layer) => layer.id)).toEqual([
      ...MAP_DOCUMENT_V4_LAYER_IDS,
    ]);
    expect(
      document.layers.every(
        (layer) => layer.visible && !layer.locked && layer.opacity === 1,
      ),
    ).toBe(true);
    expect(document.operations).toEqual([]);
    expect(createDefaultMapV4Layers()).toEqual(document.layers);
    expectOk(validateMapDocumentV4(document));
  });

  it('permite ajustar el canvas al crear el documento', () => {
    const document = createEmptyMapDocumentV4({
      canvas: {
        width: 1_536,
        height: 864,
        background: '#112233',
        metersPerPixel: 12.5,
      },
    });

    expect(document.canvas).toEqual({
      width: 1_536,
      height: 864,
      background: '#112233',
      metersPerPixel: 12.5,
    });
    expectOk(validateMapDocumentV4(document));
  });

  it('usa el tamaño mínimo y máximo compartidos al crear el documento', () => {
    const limits = MAP_DOCUMENT_V4_CANVAS_LIMITS;
    const smallest = createEmptyMapDocumentV4({
      canvas: { width: limits.minWidth, height: limits.minHeight },
    });
    const largest = createEmptyMapDocumentV4({
      canvas: { width: limits.maxWidth, height: limits.maxHeight },
    });

    expectOk(validateMapDocumentV4(smallest));
    expectOk(validateMapDocumentV4(largest));
  });
});

describe('documento v4: canvas', () => {
  it('normaliza el fondo a minúsculas y la escala a seis decimales', () => {
    const result = validateMapDocumentV4(
      withCanvas({
        width: 2_048,
        height: 1_152,
        background: '#FBFaf7',
        metersPerPixel: 0.1234567,
      }),
    );
    const document = expectOk(result);

    expect(document.canvas.background).toBe('#fbfaf7');
    expect(document.canvas.metersPerPixel).toBe(0.123457);
  });

  it.each([
    [4_096, 2_304],
    [3_072, 1_728],
    [2_049, 1_152],
    [1_024, 2_049],
    [255, 576],
    [1_024, 255],
    [1_024.5, 576],
    [-1, 1_152],
    [2_048, 0],
  ])('rechaza el tamaño %i×%i como canvas no soportado', (width, height) => {
    const result = validateMapDocumentV4(
      withCanvas({
        width,
        height,
        background: '#fbfaf7',
        metersPerPixel: 1,
      }),
    );

    expectError(result, 'MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS');
  });

  it.each([
    [2_048, 1_152],
    [256, 256],
    [2_048, 2_048],
    [1_536, 864],
  ])('acepta el tamaño %i×%i dentro de los límites', (width, height) => {
    const document = expectOk(
      validateMapDocumentV4(
        withCanvas({
          width,
          height,
          background: '#fbfaf7',
          metersPerPixel: 1,
        }),
      ),
    );

    expect(document.canvas.width).toBe(width);
    expect(document.canvas.height).toBe(height);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rechaza una dimensión no finita: %s',
    (value) => {
      expectError(
        validateMapDocumentV4(
          withCanvas({
            width: value,
            height: 576,
            background: '#fbfaf7',
            metersPerPixel: 1,
          }),
        ),
        'MAP_DOCUMENT_V4_INVALID',
        'canvas.width',
      );
    },
  );

  it('sigue validando un documento antiguo con el preset 2048×1152', () => {
    const legacy = JSON.stringify({
      ...createEmptyMapDocumentV4(),
      canvas: {
        width: 2_048,
        height: 1_152,
        background: '#fbfaf7',
        metersPerPixel: 1,
      },
    });

    expectOk(parseMapDocumentV4Json(legacy));
  });

  it('rechaza coordenadas fuera de un canvas menor que el máximo', () => {
    const small = createEmptyMapDocumentV4({
      canvas: { width: 512, height: 512 },
    });

    expectError(
      validateMapDocumentV4({
        ...small,
        operations: [stampOperation({ x: 513, y: 10 })],
      }),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[0].x',
    );
    expectError(
      validateMapDocumentV4({
        ...small,
        operations: [brushOperation({ points: [{ x: 10, y: 513 }] })],
      }),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[0].points[0].y',
    );
    expectOk(
      validateMapDocumentV4({
        ...small,
        operations: [stampOperation({ x: 512, y: 512 })],
      }),
    );
  });

  it('señala el campo del canvas que no coincide con el preset', () => {
    expectError(
      validateMapDocumentV4(
        withCanvas({
          width: 4_096,
          height: 2_304,
          background: '#fbfaf7',
          metersPerPixel: 1,
        }),
      ),
      'MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS',
      'canvas.width',
    );
    expectError(
      validateMapDocumentV4(
        withCanvas({
          width: 2_048,
          height: 0,
          background: '#fbfaf7',
          metersPerPixel: 1,
        }),
      ),
      'MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS',
      'canvas.height',
    );
  });

  it.each([
    0,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    1e308,
    Number.MAX_VALUE,
  ])('rechaza metersPerPixel no válido: %s', (metersPerPixel) => {
    expectError(
      validateMapDocumentV4(
        withCanvas({
          width: 2_048,
          height: 1_152,
          background: '#fbfaf7',
          metersPerPixel,
        }),
      ),
      'MAP_DOCUMENT_V4_INVALID',
      'canvas.metersPerPixel',
    );
  });

  it('rechaza una escala positiva que se redondearía a cero', () => {
    expectError(
      validateMapDocumentV4(
        withCanvas({
          width: 2_048,
          height: 1_152,
          background: '#fbfaf7',
          metersPerPixel: 1e-9,
        }),
      ),
      'MAP_DOCUMENT_V4_INVALID',
      'canvas.metersPerPixel',
    );
  });

  it('acepta una escala grande finita y la normaliza a seis decimales', () => {
    const document = expectOk(
      validateMapDocumentV4(
        withCanvas({
          width: 2_048,
          height: 1_152,
          background: '#fbfaf7',
          metersPerPixel: 123_456_789.1234567,
        }),
      ),
    );

    expect(document.canvas.metersPerPixel).toBe(123_456_789.123457);
    expect(
      expectOk(validateMapDocumentV4(document)).canvas.metersPerPixel,
    ).toBe(123_456_789.123457);
  });

  it('rechaza un fondo que no es hexadecimal opaco de seis dígitos', () => {
    for (const background of ['#fff', 'red', '#GGGGGG', '#1234567', '']) {
      expectError(
        validateMapDocumentV4(
          withCanvas({
            width: 2_048,
            height: 1_152,
            background,
            metersPerPixel: 1,
          }),
        ),
        'MAP_DOCUMENT_V4_INVALID',
        'canvas.background',
      );
    }
  });

  it('rechaza un canvas con forma no admitida', () => {
    expectError(
      validateMapDocumentV4(
        withCanvas({
          width: '2048',
          height: 1_152,
          background: '#fbfaf7',
          metersPerPixel: 1,
        }),
      ),
      'MAP_DOCUMENT_V4_INVALID',
    );
    expectError(
      validateMapDocumentV4({ ...createEmptyMapDocumentV4(), canvas: null }),
      'MAP_DOCUMENT_V4_INVALID',
    );
    expectError(
      validateMapDocumentV4(
        withCanvas({
          width: 2_048,
          height: 1_152,
          background: '#fbfaf7',
          metersPerPixel: 1,
          bbox: { x: 0, y: 0, width: 1, height: 1 },
        }),
      ),
      'MAP_DOCUMENT_V4_INVALID',
    );
  });
});

describe('documento v4: capas', () => {
  it('exige exactamente seis capas', () => {
    expectError(
      validateMapDocumentV4(withLayers(createDefaultMapV4Layers().slice(0, 5))),
      'MAP_DOCUMENT_V4_INVALID',
      'layers',
    );
    expectError(
      validateMapDocumentV4(
        withLayers([
          ...createDefaultMapV4Layers(),
          { id: 'terrain', visible: true, locked: false, opacity: 1 },
        ]),
      ),
      'MAP_DOCUMENT_V4_INVALID',
      'layers',
    );
  });

  it('acepta una permutación de las capas y conserva el orden', () => {
    const layers = [
      'annotations',
      'terrain',
      'routes',
      'water',
      'vegetation',
      'relief',
    ] as const;
    const document = expectOk(
      validateMapDocumentV4(
        withLayers(
          layers.map((id) => ({
            id,
            visible: true,
            locked: false,
            opacity: 1,
          })),
        ),
      ),
    );

    expect(document.layers.map((layer) => layer.id)).toEqual([...layers]);
    expect(isMapV4LayerPermutation(document.layers)).toBe(true);
    expect(
      isMapV4LayerPermutation([
        { id: 'terrain' },
        { id: 'water' },
        { id: 'relief' },
        { id: 'vegetation' },
        { id: 'routes' },
        { id: 'annotations' },
      ]),
    ).toBe(true);
    expect(
      isMapV4LayerPermutation([
        { id: 'terrain' },
        { id: 'terrain' },
        { id: 'relief' },
        { id: 'vegetation' },
        { id: 'routes' },
        { id: 'annotations' },
      ]),
    ).toBe(false);
    expect(isMapV4LayerPermutation([{ id: 'terrain' }])).toBe(false);
    expect(
      isMapV4LayerPermutation([
        null,
        ...document.layers.slice(1).map((l) => l.id),
      ]),
    ).toBe(false);
  });

  it('rechaza capas duplicadas aunque la longitud sea seis', () => {
    const layers = createDefaultMapV4Layers().map((layer, index) =>
      index === 1 ? { ...layer, id: 'terrain' } : { ...layer },
    );

    expectError(
      validateMapDocumentV4(withLayers(layers)),
      'MAP_DOCUMENT_V4_INVALID',
      'layers[1].id',
    );
  });

  it('normaliza la opacidad a tres decimales', () => {
    const layers = createDefaultMapV4Layers().map((layer, index) =>
      index === 0 ? { ...layer, opacity: 0.33333 } : { ...layer },
    );
    const document = expectOk(validateMapDocumentV4(withLayers(layers)));

    expect(document.layers[0]?.opacity).toBe(0.333);
  });

  it.each([-0.1, 1.1])('rechaza una opacidad fuera de rango: %s', (opacity) => {
    const layers = createDefaultMapV4Layers().map((layer, index) =>
      index === 0 ? { ...layer, opacity } : { ...layer },
    );

    expectError(
      validateMapDocumentV4(withLayers(layers)),
      'MAP_DOCUMENT_V4_INVALID',
      'layers[0].opacity',
    );
  });

  it('rechaza locked no booleano y campos extra de capa', () => {
    const layers = createDefaultMapV4Layers().map((layer, index) =>
      index === 0 ? { ...layer, locked: 'yes' } : { ...layer },
    );

    expectError(
      validateMapDocumentV4(withLayers(layers)),
      'MAP_DOCUMENT_V4_INVALID',
    );

    expectError(
      validateMapDocumentV4(
        withLayers(
          createDefaultMapV4Layers().map((layer, index) =>
            index === 0 ? { ...layer, name: 'Terreno' } : { ...layer },
          ),
        ),
      ),
      'MAP_DOCUMENT_V4_INVALID',
    );
  });

  it('rechaza un identificador de capa desconocido', () => {
    const layers = createDefaultMapV4Layers().map((layer, index) =>
      index === 0 ? { ...layer, id: 'buildings' } : { ...layer },
    );

    expectError(
      validateMapDocumentV4(withLayers(layers)),
      'MAP_DOCUMENT_V4_INVALID',
      'layers[0].id',
    );
  });
});

describe('documento v4: operaciones válidas', () => {
  it('acepta un trazo de terreno y normaliza puntos, medidas y color', () => {
    const document = expectOk(
      validateMapDocumentV4(
        withOperations([
          brushOperation({
            points: [{ x: 10.12345, y: 20.98765 }],
            size: 24.98765,
            opacity: 0.33333,
            roughness: 0.66666,
            density: 0.12345,
            color: '#AABBCC',
            variant: 7,
          }),
        ]),
      ),
    );
    const operation = document.operations[0];

    expect(operation).toMatchObject({
      kind: 'brush',
      layerId: 'terrain',
      seed: 42,
      points: [{ x: 10.123, y: 20.988 }],
      size: 24.988,
      opacity: 0.333,
      roughness: 0.667,
      density: 0.123,
      color: '#aabbcc',
      variant: 7,
    });
  });

  it('acepta un trazo de agua en los límites de tamaño y semilla', () => {
    expectOk(
      validateMapDocumentV4(
        withOperations([
          brushOperation({
            layerId: 'water',
            seed: 0,
            size: 0.5,
            density: 0.1,
            opacity: 0,
            roughness: 0,
            variant: 0,
          }),
          brushOperation({
            id: 'brush-2',
            layerId: 'water',
            seed: 0xffff_ffff,
            size: 1_024,
            density: 1,
            opacity: 1,
            roughness: 1,
            variant: 7,
          }),
        ]),
      ),
    );
  });

  it('acepta los dos sellos en su capa y normaliza la rotación', () => {
    const document = expectOk(
      validateMapDocumentV4(
        withOperations([
          stampOperation({
            layerId: 'vegetation',
            stamp: 'forest',
            x: 500.1234,
            y: 400.9876,
            size: 120.5555,
            rotation: 7,
            variant: 0,
          }),
          stampOperation({
            id: 'stamp-2',
            layerId: 'relief',
            stamp: 'mountain',
            rotation: -Math.PI / 2,
            variant: 7,
          }),
        ]),
      ),
    );

    expect(document.operations[0]).toMatchObject({
      kind: 'stamp',
      layerId: 'vegetation',
      stamp: 'forest',
      x: 500.123,
      y: 400.988,
      size: 120.556,
      rotation: 0.716815,
      variant: 0,
    });
    expect(document.operations[1]).toMatchObject({
      kind: 'stamp',
      layerId: 'relief',
      stamp: 'mountain',
      rotation: 4.712389,
      variant: 7,
    });
  });

  it('acepta un camino con un solo punto y en los límites de ancho', () => {
    expectOk(
      validateMapDocumentV4(
        withOperations([
          pathOperation({ width: 0.5, rank: 'secondary' }),
          pathOperation({ id: 'path-2', width: 512, rank: 'primary' }),
        ]),
      ),
    );
  });

  it('acepta una etiqueta y normaliza el texto sin controles', () => {
    const document = expectOk(
      validateMapDocumentV4(
        withOperations([
          labelOperation({
            text: '  Faro\tViejo\n del   norte  ',
            x: 100.1234,
            y: 50.9876,
            size: 22.9876,
            color: '#ABCDEF',
            halo: null,
          }),
        ]),
      ),
    );

    expect(document.operations[0]).toMatchObject({
      kind: 'label',
      layerId: 'annotations',
      text: 'Faro Viejo del norte',
      x: 100.123,
      y: 50.988,
      size: 22.988,
      color: '#abcdef',
      role: 'label',
      halo: null,
    });
  });

  it('acepta un icono de anotación con halo hexadecimal', () => {
    const document = expectOk(
      validateMapDocumentV4(
        withOperations([
          labelOperation({ role: 'icon', halo: '#FFFFFF', size: 1 }),
          labelOperation({ id: 'label-2', role: 'label', halo: '#000000' }),
        ]),
      ),
    );

    expect(document.operations[0]).toMatchObject({
      role: 'icon',
      halo: '#ffffff',
      size: 1,
    });
    expect(document.operations[1]).toMatchObject({ role: 'label' });
  });
});

describe('documento v4: operaciones inválidas', () => {
  it('rechaza un tipo de operación desconocido', () => {
    expectError(
      validateMapDocumentV4(
        withOperations([
          {
            kind: 'polygon',
            id: 'polygon-1',
            layerId: 'terrain',
            seed: 1,
          },
        ]),
      ),
      'MAP_DOCUMENT_V4_INVALID',
    );
  });

  it('rechaza capas incompatibles con el tipo de operación', () => {
    const cases: readonly (readonly [Record<string, unknown>, string])[] = [
      [brushOperation({ layerId: 'relief' }), 'brush'],
      [stampOperation({ layerId: 'relief', stamp: 'forest' }), 'stamp'],
      [pathOperation({ layerId: 'annotations' }), 'path'],
      [labelOperation({ layerId: 'routes' }), 'label'],
    ];

    for (const [operation] of cases) {
      expectError(
        validateMapDocumentV4(withOperations([operation])),
        'MAP_DOCUMENT_V4_INVALID',
        'operations[0].layerId',
      );
    }
  });

  it('rechaza campos extra y un bbox colado en la operación', () => {
    expectError(
      validateMapDocumentV4(
        withOperations([
          brushOperation({ bbox: { x: 0, y: 0, width: 10, height: 10 } }),
        ]),
      ),
      'MAP_DOCUMENT_V4_INVALID',
    );
    expectError(
      validateMapDocumentV4(
        withOperations([brushOperation({ biomeColor: '#112233' })]),
      ),
      'MAP_DOCUMENT_V4_INVALID',
    );
  });

  it('rechaza un bbox en la raíz del documento', () => {
    expectError(
      validateMapDocumentV4({
        ...createEmptyMapDocumentV4(),
        bbox: { x: 0, y: 0, width: 2_048, height: 1_152 },
      }),
      'MAP_DOCUMENT_V4_INVALID',
    );
  });

  it.each(['', '-bad', 'has space', 'a'.repeat(65)])(
    'rechaza el identificador de operación %j',
    (id) => {
      expectError(
        validateMapDocumentV4(withOperations([brushOperation({ id })])),
        'MAP_DOCUMENT_V4_INVALID',
      );
    },
  );

  it('rechaza identificadores de operación duplicados', () => {
    expectError(
      validateMapDocumentV4(
        withOperations([
          brushOperation({ id: 'same' }),
          stampOperation({ id: 'same' }),
        ]),
      ),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[1].id',
    );
  });

  it.each([-1, 4_294_967_296, 1.5, Number.NaN])(
    'rechaza la semilla %s',
    (seed) => {
      expectError(
        validateMapDocumentV4(withOperations([brushOperation({ seed })])),
        'MAP_DOCUMENT_V4_INVALID',
        'operations[0].seed',
      );
    },
  );

  it.each([-1, 8, 1.5])('rechaza la variante %s', (variant) => {
    expectError(
      validateMapDocumentV4(withOperations([brushOperation({ variant })])),
      'MAP_DOCUMENT_V4_INVALID',
    );
  });

  it('acepta exactamente 4.096 puntos por operación', () => {
    const document = expectOk(
      validateMapDocumentV4(
        withOperations([
          pathOperation({
            points: pointsWithinCanvas(
              MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation,
            ),
          }),
        ]),
      ),
    );

    const operation = document.operations[0];

    expect(operation?.kind).toBe('path');

    if (operation?.kind !== 'path') {
      throw new Error('Se esperaba una operación de camino.');
    }

    expect(operation.points).toHaveLength(
      MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation,
    );
    expect(operation.points[0]).toEqual({ x: 0, y: 0 });
  });

  it('rechaza listas de puntos vacías o por encima del límite', () => {
    expectError(
      validateMapDocumentV4(withOperations([brushOperation({ points: [] })])),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[0].points',
    );
    expectError(
      validateMapDocumentV4(
        withOperations([
          pathOperation({
            points: pointsWithinCanvas(
              MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation + 1,
            ),
          }),
        ]),
      ),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[0].points',
    );
  });

  it('rechaza puntos fuera del canvas', () => {
    const cases: readonly (readonly [number, number])[] = [
      [2_048.001, 10],
      [-0.001, 10],
      [10, 1_152.001],
      [10, -0.001],
    ];

    for (const [x, y] of cases) {
      expectError(
        validateMapDocumentV4(
          withOperations([brushOperation({ points: [{ x, y }] })]),
        ),
        'MAP_DOCUMENT_V4_INVALID',
      );
    }

    expectError(
      validateMapDocumentV4(
        withOperations([
          brushOperation({ points: [{ x: Number.NaN, y: 10 }] }),
        ]),
      ),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[0].points[0].x',
    );
  });

  it('acepta coordenadas que redondeadas caen dentro del borde', () => {
    const document = expectOk(
      validateMapDocumentV4(
        withOperations([
          brushOperation({
            points: [
              { x: 2_047.9996, y: 1_151.9996 },
              { x: 0.0004, y: 0.0004 },
            ],
          }),
        ]),
      ),
    );

    expect(document.operations[0]).toMatchObject({
      points: [
        { x: 2_048, y: 1_152 },
        { x: 0, y: 0 },
      ],
    });
  });

  it.each(['blue', '#abc', '#GGGGGG', '#1234567'])(
    'rechaza el color %j',
    (color) => {
      expectError(
        validateMapDocumentV4(withOperations([brushOperation({ color })])),
        'MAP_DOCUMENT_V4_INVALID',
        'operations[0].color',
      );
    },
  );

  it.each([
    ['size', 0.4],
    ['size', 1_024.001],
    ['opacity', -0.01],
    ['opacity', 1.01],
    ['roughness', -0.01],
    ['roughness', 1.01],
    ['density', 0.09],
    ['density', 1.01],
  ])('rechaza el trazo con %s = %s', (key, value) => {
    expectError(
      validateMapDocumentV4(withOperations([brushOperation({ [key]: value })])),
      'MAP_DOCUMENT_V4_INVALID',
    );
  });

  it('rechaza sellos con tamaño, rotación o sello no válidos', () => {
    for (const overrides of [
      { size: 0.9 },
      { size: 4_096.001 },
      { rotation: Number.NaN },
      { stamp: 'swamp' },
    ]) {
      expectError(
        validateMapDocumentV4(withOperations([stampOperation(overrides)])),
        'MAP_DOCUMENT_V4_INVALID',
      );
    }
  });

  it('rechaza caminos con ancho o jerarquía no válidos', () => {
    for (const overrides of [
      { width: 0.4 },
      { width: 512.001 },
      { rank: 'tertiary' },
    ]) {
      expectError(
        validateMapDocumentV4(withOperations([pathOperation(overrides)])),
        'MAP_DOCUMENT_V4_INVALID',
      );
    }
  });

  it('acepta un texto de 240 caracteres y lo normaliza', () => {
    const rawText = ` ${'b'.repeat(MAP_DOCUMENT_V4_LIMITS.maxTextLength)}\n`;
    const document = expectOk(
      validateMapDocumentV4(
        withOperations([labelOperation({ text: rawText })]),
      ),
    );
    const operation = document.operations[0];

    expect(operation?.kind).toBe('label');

    if (operation?.kind !== 'label') {
      throw new Error('Se esperaba una operación de etiqueta.');
    }

    expect(operation.text).toBe(
      'b'.repeat(MAP_DOCUMENT_V4_LIMITS.maxTextLength),
    );
    expect(operation.text).toHaveLength(MAP_DOCUMENT_V4_LIMITS.maxTextLength);
  });

  it('rechaza etiquetas con tamaño, rol, halo o texto no válidos', () => {
    for (const overrides of [
      { size: 0 },
      { size: 513 },
      { role: 'badge' },
      { halo: '' },
      { halo: '#fff' },
      { text: 'a'.repeat(241) },
      { text: '\u0000\u0007' },
    ]) {
      expectError(
        validateMapDocumentV4(withOperations([labelOperation(overrides)])),
        'MAP_DOCUMENT_V4_INVALID',
      );
    }
  });

  it('rechaza operaciones incompletas', () => {
    const withoutSeed: Record<string, unknown> = { ...brushOperation() };
    delete withoutSeed['seed'];

    expectError(
      validateMapDocumentV4(withOperations([withoutSeed])),
      'MAP_DOCUMENT_V4_INVALID',
    );

    const withoutPoints: Record<string, unknown> = { ...pathOperation() };
    delete withoutPoints['points'];

    expectError(
      validateMapDocumentV4(withOperations([withoutPoints])),
      'MAP_DOCUMENT_V4_INVALID',
    );
  });

  it('rechaza puntos con campos extra', () => {
    expectError(
      validateMapDocumentV4(
        withOperations([
          brushOperation({ points: [{ x: 10, y: 10, pressure: 1 }] }),
        ]),
      ),
      'MAP_DOCUMENT_V4_INVALID',
    );
  });
});

describe('documento v4: límites', () => {
  it('acepta 5.000 trazos y rechaza 5.001', () => {
    const allowed = expectOk(
      validateMapDocumentV4(
        withOperations(
          brushOperations(MAP_DOCUMENT_V4_LIMITS.maxBrushOperations),
        ),
      ),
    );

    expect(allowed.operations).toHaveLength(5_000);
    expect(byteLength(serializeMapDocumentV4Compact(allowed))).toBeLessThan(
      MAP_DOCUMENT_V4_LIMITS.maxBytes,
    );

    expectError(
      validateMapDocumentV4(
        withOperations(
          brushOperations(MAP_DOCUMENT_V4_LIMITS.maxBrushOperations + 1),
        ),
      ),
      'MAP_DOCUMENT_V4_TOO_MANY_STROKES',
      'operations',
    );
  }, 30_000);

  it('acepta 10.000 sellos y rechaza 10.001', () => {
    const allowed = expectOk(
      validateMapDocumentV4(
        withOperations(
          stampOperations(MAP_DOCUMENT_V4_LIMITS.maxStampOperations),
        ),
      ),
    );

    expect(allowed.operations).toHaveLength(10_000);
    expect(byteLength(serializeMapDocumentV4Compact(allowed))).toBeLessThan(
      MAP_DOCUMENT_V4_LIMITS.maxBytes,
    );

    expectError(
      validateMapDocumentV4(
        withOperations(
          stampOperations(MAP_DOCUMENT_V4_LIMITS.maxStampOperations + 1),
        ),
      ),
      'MAP_DOCUMENT_V4_TOO_MANY_STAMPS',
      'operations',
    );
  }, 30_000);

  it('acepta 20.000 operaciones mixtas y rechaza 20.001', () => {
    const operations = [
      ...brushOperations(MAP_DOCUMENT_V4_LIMITS.maxBrushOperations),
      ...stampOperations(MAP_DOCUMENT_V4_LIMITS.maxStampOperations),
      ...pathOperations(5_000),
    ];

    expect(operations).toHaveLength(20_000);

    const allowed = expectOk(validateMapDocumentV4(withOperations(operations)));

    expect(allowed.operations).toHaveLength(20_000);
    expect(byteLength(serializeMapDocumentV4Compact(allowed))).toBeLessThan(
      MAP_DOCUMENT_V4_LIMITS.maxBytes,
    );

    expectError(
      validateMapDocumentV4(
        withOperations([...operations, pathOperation({ id: 'path-extra' })]),
      ),
      'MAP_DOCUMENT_V4_TOO_MANY_OPERATIONS',
      'operations',
    );
  }, 30_000);

  it('acepta documentos de 2.000, 5.000 y 10.000 operaciones dentro de 8 MiB', () => {
    for (const count of [2_000, 5_000, 10_000]) {
      const document = expectOk(
        validateMapDocumentV4(withOperations(pathOperations(count))),
      );

      expect(document.operations).toHaveLength(count);
      expect(byteLength(serializeMapDocumentV4Compact(document))).toBeLessThan(
        MAP_DOCUMENT_V4_LIMITS.maxBytes,
      );
    }
  }, 30_000);

  it('rechaza un documento válido cuyo JSON compacto supera 8 MiB', () => {
    const heavyText = 'á'.repeat(MAP_DOCUMENT_V4_LIMITS.maxTextLength);
    const labels = Array.from({ length: 15_000 }, (_, index) =>
      labelOperation({ id: `label-${index}`, text: heavyText }),
    );
    const document = {
      ...createEmptyMapDocumentV4(),
      operations: labels,
    };

    expectError(validateMapDocumentV4(document), 'MAP_DOCUMENT_V4_TOO_LARGE');
  }, 30_000);

  it('rechaza un texto JSON de más de maxInputBytes antes de parsearlo', () => {
    const oversized = 'x'.repeat(MAP_DOCUMENT_V4_LIMITS.maxInputBytes + 1);

    expectError(parseMapDocumentV4Json(oversized), 'MAP_DOCUMENT_V4_TOO_LARGE');
  });

  it('no rechaza por tamaño un texto entre maxBytes y maxInputBytes', () => {
    const text = 'x'.repeat(MAP_DOCUMENT_V4_LIMITS.maxBytes + 1);

    expectError(parseMapDocumentV4Json(text), 'MAP_DOCUMENT_V4_INVALID_JSON');
  });

  it('acepta el JSON bonito de un documento cuyo compacto cabe en 8 MiB', () => {
    const document = createEmptyMapDocumentV4({
      operations: typedLargePathOperations(36, 4_096),
    });
    const compact = serializeMapDocumentV4Compact(document);
    const pretty = serializeMapDocumentV4(document);

    expect(byteLength(compact)).toBeLessThan(MAP_DOCUMENT_V4_LIMITS.maxBytes);
    expect(byteLength(pretty)).toBeGreaterThan(MAP_DOCUMENT_V4_LIMITS.maxBytes);
    expect(byteLength(pretty)).toBeLessThan(
      MAP_DOCUMENT_V4_LIMITS.maxInputBytes,
    );

    // La serialización canónica evita comparar 147k puntos objeto a objeto.
    expect(
      serializeMapDocumentV4Compact(expectOk(parseMapDocumentV4Json(compact))),
    ).toBe(compact);
    expect(
      serializeMapDocumentV4Compact(expectOk(parseMapDocumentV4Json(pretty))),
    ).toBe(compact);
  }, 60_000);
});

describe('documento v4: serialización, versión y compatibilidad', () => {
  it('serializa con sangría de dos espacios y salto final', () => {
    const document = createEmptyMapDocumentV4();
    const pretty = serializeMapDocumentV4(document);
    const compact = serializeMapDocumentV4Compact(document);

    expect(pretty.startsWith('{\n  "format": "world-craft-map"')).toBe(true);
    expect(pretty.endsWith('\n')).toBe(true);
    expect(compact.includes('\n')).toBe(false);
    expect(byteLength(compact)).toBeLessThanOrEqual(byteLength(pretty));
  });

  it('hace round-trip conservando la normalización', () => {
    const raw = {
      ...createEmptyMapDocumentV4(),
      canvas: {
        width: 2_048,
        height: 1_152,
        background: '#FBFaf7',
        metersPerPixel: 2.1234567,
      },
      operations: [
        {
          ...brushOperation({
            points: [{ x: 10.12345, y: 20.98765 }],
            color: '#AABBCC',
            size: 24.98765,
          }),
        },
        stampOperation({ rotation: 8.4 }),
      ],
    };
    const document = expectOk(validateMapDocumentV4(raw));
    const parsed = expectOk(
      parseMapDocumentV4Json(serializeMapDocumentV4(document)),
    );

    expect(parsed).toEqual(document);
    expect(parsed.canvas.background).toBe('#fbfaf7');
    expect(parsed.canvas.metersPerPixel).toBe(2.123457);
    expect(parsed.operations[1]).toMatchObject({ rotation: 2.116815 });
  });

  it('hace round-trip de un documento grande dentro de 8 MiB en compacto y bonito', () => {
    const document = createEmptyMapDocumentV4({
      operations: typedLargePathOperations(500, 64),
    });
    const compact = serializeMapDocumentV4Compact(document);
    const pretty = serializeMapDocumentV4(document);

    expect(byteLength(compact)).toBeLessThan(MAP_DOCUMENT_V4_LIMITS.maxBytes);
    expect(byteLength(pretty)).toBeLessThan(MAP_DOCUMENT_V4_LIMITS.maxBytes);
    expect(
      serializeMapDocumentV4Compact(expectOk(parseMapDocumentV4Json(compact))),
    ).toBe(compact);
    expect(
      serializeMapDocumentV4Compact(expectOk(parseMapDocumentV4Json(pretty))),
    ).toBe(compact);
  }, 30_000);

  it('es estable al validar dos veces el mismo documento', () => {
    const first = expectOk(
      validateMapDocumentV4(
        withOperations([stampOperation({ rotation: -12.3456789 })]),
      ),
    );
    const second = expectOk(validateMapDocumentV4(first));
    const third = expectOk(validateMapDocumentV4(second));

    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });

  it('lee la versión sin validar el resto del documento', () => {
    expect(readMapDocumentVersion({ version: 1 })).toBe(1);
    expect(readMapDocumentVersion({ version: 2 })).toBe(2);
    expect(readMapDocumentVersion({ version: 3 })).toBe(3);
    expect(readMapDocumentVersion({ version: 4 })).toBe(4);
    expect(readMapDocumentVersion({ version: 5 })).toBeNull();
    expect(readMapDocumentVersion({ version: '4' })).toBeNull();
    expect(readMapDocumentVersion({ version: 4.5 })).toBeNull();
    expect(readMapDocumentVersion({ version: 4, operations: 'x' })).toBe(4);
    expect(readMapDocumentVersion(null)).toBeNull();
    expect(readMapDocumentVersion([])).toBeNull();
  });

  it('rechaza una versión futura con código estable', () => {
    expectError(
      validateMapDocumentV4({
        ...createEmptyMapDocumentV4(),
        version: 5,
      }),
      'MAP_DOCUMENT_V4_UNSUPPORTED_VERSION',
      'version',
    );
    expectError(
      parseMapDocumentV4Json('{"version":5}'),
      'MAP_DOCUMENT_V4_UNSUPPORTED_VERSION',
      'version',
    );
  });

  it('rechaza versiones anteriores en la API v4', () => {
    expectError(
      validateMapDocumentV4({
        ...createEmptyMapDocumentV4(),
        version: 3,
      }),
      'MAP_DOCUMENT_V4_INVALID',
    );
    expectError(
      parseMapDocumentV4({ version: 3, layers: [], features: [] }),
      'MAP_DOCUMENT_V4_INVALID',
    );
  });

  it('distingue JSON inválido de datos no admitidos', () => {
    expectError(parseMapDocumentV4Json('{'), 'MAP_DOCUMENT_V4_INVALID_JSON');
    expectError(parseMapDocumentV4Json('null'), 'MAP_DOCUMENT_V4_INVALID');
    expectError(parseMapDocumentV4Json('[]'), 'MAP_DOCUMENT_V4_INVALID');
    expectError(parseMapDocumentV4Json('42'), 'MAP_DOCUMENT_V4_INVALID');
    expectError(parseMapDocumentV4Json('"texto"'), 'MAP_DOCUMENT_V4_INVALID');
  });

  it('no incluye path cuando el fallo es de raíz', () => {
    const result = validateMapDocumentV4('no es un documento');

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.error.code).toBe('MAP_DOCUMENT_V4_INVALID');
      expect(result.error.path).toBeUndefined();
      expect('path' in result.error).toBe(false);
    }
  });

  it('convive con v3: v3 sigue válido y v4 no se acepta como v3', () => {
    const legacy = createEmptyMapDocument();

    expect(validateMapDocument(legacy).ok).toBe(true);
    expect(validateMapDocument(createEmptyMapDocumentV4()).ok).toBe(false);
    expect(readMapDocumentVersion(legacy)).toBe(3);
    expect(readMapDocumentVersion(createEmptyMapDocumentV4())).toBe(4);

    const legacyJson = serializeMapDocument(legacy);
    const parsedLegacy = validateMapDocument(legacy);

    expect(parsedLegacy.ok).toBe(true);

    if (parsedLegacy.ok) {
      expect(parsedLegacy.document).toEqual(legacy);
    }

    expect(parseMapDocumentV4Json(legacyJson).ok).toBe(false);
    expect(
      parseMapDocumentV4Json(serializeMapDocumentV4(createEmptyMapDocumentV4()))
        .ok,
    ).toBe(true);
  });
});
