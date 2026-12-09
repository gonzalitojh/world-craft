import { describe, expect, it } from 'vitest';

import {
  MAP_V3_TO_V4_BRUSH_MIN_SIZE,
  MAP_V3_TO_V4_BRUSH_PX_PER_WIDTH,
  MAP_V3_TO_V4_COLOR_HEX,
  MAP_V3_TO_V4_ICON_GLYPH,
  MAP_V3_TO_V4_ICON_SIZE,
  MAP_V3_TO_V4_LABEL_COLOR_HEX,
  convertMapV3ToV4,
  type ConvertMapV3ToV4Result,
  type MapV3ToV4GeoBounds,
} from '@/shared/maps/convert-v3-v4';
import {
  MAP_DOCUMENT_FORMAT,
  MAP_DOCUMENT_VERSION,
  type MapDocument,
  type MapFeature,
  type MapGeometry,
  type MapLabel,
  type MapLayer,
  type MapPosition,
} from '@/shared/maps/document';
import {
  MAP_DOCUMENT_V4_BACKGROUND_COLOR,
  type MapV4BrushOperation,
  type MapV4LabelOperation,
  type MapV4Operation,
  type MapV4PathOperation,
  type MapV4Point,
} from '@/shared/maps/document-v4';
import { hashMapString } from '@/shared/maps/deterministic';
import {
  MAP_DEFAULT_LAYER_COLORS,
  MAP_DEFAULT_LAYER_KIND_STYLE,
  createDefaultMapLayerStyle,
  type MapLayerKind,
  type MapLayerStyleSettings,
} from '@/shared/maps/kinds';

type SuccessfulConversion = Extract<
  ConvertMapV3ToV4Result,
  { readonly ok: true }
>;

const DEFAULT_BOUNDS: MapV3ToV4GeoBounds = {
  west: -2,
  south: -2,
  east: 2,
  north: 2,
};

function createIdGenerator(): () => string {
  let counter = 0;

  return () => `op-${(counter += 1)}`;
}

function layer(
  id: string,
  kind: MapLayerKind,
  overrides: Partial<Omit<MapLayer, 'id' | 'kind' | 'style'>> = {},
  style: Partial<MapLayerStyleSettings> = {},
): MapLayer {
  return {
    id,
    name: id,
    kind,
    visible: true,
    locked: false,
    style: { ...createDefaultMapLayerStyle(), ...style },
    ...overrides,
  };
}

function pointGeometry(coordinates: MapPosition): MapGeometry {
  return { type: 'Point', coordinates };
}

function lineGeometry(coordinates: readonly MapPosition[]): MapGeometry {
  return { type: 'LineString', coordinates };
}

function polygonGeometry(
  rings: readonly (readonly MapPosition[])[],
): MapGeometry {
  return { type: 'Polygon', coordinates: rings };
}

function feature(
  id: string,
  layerId: string,
  geometry: MapGeometry,
  label?: MapLabel,
): MapFeature {
  const base = { id, layerId, geometry, properties: {} };

  return label === undefined ? base : { ...base, label };
}

function mapLabel(text: string, overrides: Partial<MapLabel> = {}): MapLabel {
  return { text, size: 20, color: null, halo: false, ...overrides };
}

function makeDocument(
  layers: readonly MapLayer[],
  features: readonly MapFeature[],
): MapDocument {
  return {
    format: MAP_DOCUMENT_FORMAT,
    version: MAP_DOCUMENT_VERSION,
    layers,
    features,
  };
}

function convert(
  document: MapDocument,
  bounds: MapV3ToV4GeoBounds = DEFAULT_BOUNDS,
  generateId: () => string = createIdGenerator(),
): ConvertMapV3ToV4Result {
  return convertMapV3ToV4(document, { bounds, generateId });
}

function expectOk(result: ConvertMapV3ToV4Result): SuccessfulConversion {
  expect(result.ok).toBe(true);

  if (!result.ok) {
    throw new Error(`Se esperaba una conversión válida: ${result.error.code}`);
  }

  return result;
}

function expectError(
  result: ConvertMapV3ToV4Result,
  code: string,
  path?: string,
): void {
  expect(result.ok).toBe(false);

  if (result.ok) {
    throw new Error('Se esperaba un error de conversión.');
  }

  expect(result.error.code).toBe(code);

  if (path !== undefined) {
    expect(result.error.path).toBe(path);
  }
}

function operationAt(
  operations: readonly MapV4Operation[],
  index: number,
): MapV4Operation {
  const operation = operations[index];

  if (operation === undefined) {
    throw new Error(`Falta la operación ${index}.`);
  }

  return operation;
}

function expectBrush(operation: MapV4Operation): MapV4BrushOperation {
  if (operation.kind !== 'brush') {
    throw new Error('Se esperaba una operación brush.');
  }

  return operation;
}

function expectPath(operation: MapV4Operation): MapV4PathOperation {
  if (operation.kind !== 'path') {
    throw new Error('Se esperaba una operación path.');
  }

  return operation;
}

function expectLabel(operation: MapV4Operation): MapV4LabelOperation {
  if (operation.kind !== 'label') {
    throw new Error('Se esperaba una operación label.');
  }

  return operation;
}

function expectInsideCanvas(point: MapV4Point): void {
  expect(point.x).toBeGreaterThanOrEqual(0);
  expect(point.x).toBeLessThanOrEqual(2_048);
  expect(point.y).toBeGreaterThanOrEqual(0);
  expect(point.y).toBeLessThanOrEqual(1_152);
}

function snapshot(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    const record = value as unknown as Record<string, unknown>;

    for (const key of Object.keys(record)) {
      deepFreeze(record[key]);
    }

    Object.freeze(value);
  }

  return value;
}

const SQUARE: readonly MapPosition[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

describe('conversión v3 → v4: estructura y capas', () => {
  it('convierte polígono, línea y punto en brush, path e icono sin avisos', () => {
    const document = makeDocument(
      [
        layer('regions', 'region'),
        layer('paths', 'path'),
        layer('places', 'point'),
      ],
      [
        feature('f-region', 'regions', polygonGeometry([SQUARE])),
        feature(
          'f-path',
          'paths',
          lineGeometry([
            [-1.5, 0],
            [1.5, 0.5],
          ]),
        ),
        feature('f-point', 'places', pointGeometry([0.25, 0.25])),
      ],
    );

    const { document: v4, warnings } = expectOk(convert(document));

    expect(v4.layers.map((item) => item.id)).toEqual([
      'terrain',
      'routes',
      'annotations',
      'water',
      'relief',
      'vegetation',
    ]);
    expect(v4.operations.map((item) => item.kind)).toEqual([
      'brush',
      'path',
      'label',
    ]);
    expect(operationAt(v4.operations, 0)).toMatchObject({
      kind: 'brush',
      layerId: 'terrain',
    });
    expect(operationAt(v4.operations, 1)).toMatchObject({
      kind: 'path',
      layerId: 'routes',
    });
    expect(operationAt(v4.operations, 2)).toMatchObject({
      kind: 'label',
      layerId: 'annotations',
      role: 'icon',
      text: MAP_V3_TO_V4_ICON_GLYPH,
    });
    expect(warnings).toEqual({
      aggregatedLayers: 0,
      clampedCoordinates: 0,
      droppedRings: 0,
      mismatchedLayerKinds: 0,
      convertedLabels: 0,
    });
  });

  it('deriva el orden Z de la primera aparición y completa las capas ausentes', () => {
    const document = makeDocument([layer('places', 'point')], []);

    const { document: v4 } = expectOk(convert(document));

    expect(v4.layers.map((item) => item.id)).toEqual([
      'annotations',
      'terrain',
      'water',
      'relief',
      'vegetation',
      'routes',
    ]);
  });

  it('agrega dos capas region con visibilidad AND, bloqueo OR y opacidad mínima', () => {
    const document = makeDocument(
      [
        layer('regions-a', 'region', {}, { opacity: 0.8 }),
        layer(
          'regions-b',
          'region',
          { visible: false, locked: true },
          { opacity: null },
        ),
      ],
      [],
    );

    const { document: v4, warnings } = expectOk(convert(document));
    const terrain = v4.layers.find((item) => item.id === 'terrain');

    expect(terrain).toEqual({
      id: 'terrain',
      visible: false,
      locked: true,
      opacity: MAP_DEFAULT_LAYER_KIND_STYLE.region.opacity,
    });
    expect(warnings.aggregatedLayers).toBe(1);
  });

  it('usa la opacidad explícita cuando es menor que la heredada', () => {
    const document = makeDocument(
      [
        layer('regions-a', 'region', {}, { opacity: 0.2 }),
        layer('regions-b', 'region', {}, { opacity: null }),
      ],
      [],
    );

    const { document: v4 } = expectOk(convert(document));

    expect(v4.layers.find((item) => item.id === 'terrain')?.opacity).toBe(0.2);
  });
});

describe('conversión v3 → v4: etiquetas', () => {
  it('conserva texto y tamaño de la etiqueta de un punto y añade su icono', () => {
    const label = mapLabel('Puerto Viejo', { size: 32, halo: true });
    const document = makeDocument(
      [layer('places', 'point')],
      [feature('f-point', 'places', pointGeometry([0, 0]), label)],
    );

    const { document: v4, warnings } = expectOk(convert(document));
    const icon = expectLabel(operationAt(v4.operations, 0));
    const annotation = expectLabel(operationAt(v4.operations, 1));

    expect(v4.operations).toHaveLength(2);
    expect(icon).toMatchObject({
      text: MAP_V3_TO_V4_ICON_GLYPH,
      role: 'icon',
      size: 32,
      x: 1_024,
      y: 576,
    });
    expect(annotation).toMatchObject({
      text: 'Puerto Viejo',
      role: 'label',
      size: 32,
      x: 1_024,
      y: 576,
    });
    expect(warnings.convertedLabels).toBe(1);
  });

  it('aplica halo solo cuando la etiqueta lo pide', () => {
    for (const halo of [true, false]) {
      const label = mapLabel('Puerto', { halo });
      const document = makeDocument(
        [layer('places', 'point')],
        [feature('f-point', 'places', pointGeometry([0, 0]), label)],
      );

      const { document: v4 } = expectOk(convert(document));

      for (const operation of v4.operations) {
        expect(expectLabel(operation).halo).toBe(
          halo ? MAP_DOCUMENT_V4_BACKGROUND_COLOR : null,
        );
      }
    }
  });

  it('traduce todos los roles de color de etiqueta, incluido null como ink', () => {
    const roles = ['ink', 'moss', 'ochre', 'prussian', 'danger', null] as const;

    for (const role of roles) {
      const document = makeDocument(
        [layer('places', 'point')],
        [
          feature(
            'f-point',
            'places',
            pointGeometry([0, 0]),
            mapLabel('Puerto', { color: role }),
          ),
        ],
      );

      const { document: v4 } = expectOk(convert(document));
      const expected = MAP_V3_TO_V4_LABEL_COLOR_HEX[role ?? 'ink'];

      expect(expectLabel(operationAt(v4.operations, 0)).color).toBe(expected);
      expect(expectLabel(operationAt(v4.operations, 1)).color).toBe(expected);
    }
  });

  it('usa el color de la capa y el tamaño por defecto en puntos sin etiqueta', () => {
    const document = makeDocument(
      [layer('places', 'point', {}, { fill: 'ochre' })],
      [feature('f-point', 'places', pointGeometry([0, 0]))],
    );

    const { document: v4, warnings } = expectOk(convert(document));
    const icon = expectLabel(operationAt(v4.operations, 0));

    expect(icon).toMatchObject({
      text: MAP_V3_TO_V4_ICON_GLYPH,
      role: 'icon',
      size: MAP_V3_TO_V4_ICON_SIZE,
      color: MAP_V3_TO_V4_COLOR_HEX.ochre,
      halo: null,
    });
    expect(warnings.convertedLabels).toBe(0);
  });

  it('conserva las etiquetas de líneas y polígonos en su punto de anclaje', () => {
    const document = makeDocument(
      [layer('paths', 'path'), layer('regions', 'region')],
      [
        feature(
          'f-path',
          'paths',
          lineGeometry([
            [-1, -1],
            [0, 0],
            [1, 1],
          ]),
          mapLabel('Camino', { size: 12 }),
        ),
        feature(
          'f-region',
          'regions',
          polygonGeometry([SQUARE]),
          mapLabel('Bosque', { size: 16 }),
        ),
      ],
    );

    const { document: v4, warnings } = expectOk(convert(document));
    const pathLabel = expectLabel(operationAt(v4.operations, 1));
    const polygonLabel = expectLabel(operationAt(v4.operations, 3));

    expect(pathLabel).toMatchObject({
      text: 'Camino',
      size: 12,
      role: 'label',
      x: 1_024,
      y: 576,
    });
    expect(polygonLabel).toMatchObject({
      text: 'Bosque',
      size: 16,
      role: 'label',
      x: 1_024,
      y: 576,
    });
    expect(warnings.convertedLabels).toBe(2);
  });
});

describe('conversión v3 → v4: colores y grosores', () => {
  it('traduce el rol de relleno de cada capa al hexadecimal correspondiente', () => {
    const roles = ['moss', 'ochre', 'prussian', 'danger'] as const;

    for (const role of roles) {
      const document = makeDocument(
        [
          layer('regions', 'region', {}, { fill: role }),
          layer('paths', 'path', {}, { fill: role }),
        ],
        [
          feature('f-region', 'regions', polygonGeometry([SQUARE])),
          feature(
            'f-path',
            'paths',
            lineGeometry([
              [-1, 0],
              [1, 1],
            ]),
          ),
        ],
      );

      const { document: v4 } = expectOk(convert(document));

      expect(expectBrush(operationAt(v4.operations, 0)).color).toBe(
        MAP_V3_TO_V4_COLOR_HEX[role],
      );
      expect(expectPath(operationAt(v4.operations, 1)).color).toBe(
        MAP_V3_TO_V4_COLOR_HEX[role],
      );
    }
  });

  it('hereda el rol por defecto con fill null y no traduce stroke', () => {
    const document = makeDocument(
      [
        layer('regions', 'region', {}, { fill: null, stroke: 'danger' }),
        layer('paths', 'path', {}, { fill: null, stroke: 'prussian' }),
      ],
      [
        feature('f-region', 'regions', polygonGeometry([SQUARE])),
        feature(
          'f-path',
          'paths',
          lineGeometry([
            [-1, 0],
            [1, 1],
          ]),
        ),
      ],
    );

    const { document: v4 } = expectOk(convert(document));

    expect(expectBrush(operationAt(v4.operations, 0)).color).toBe(
      MAP_V3_TO_V4_COLOR_HEX[MAP_DEFAULT_LAYER_COLORS.region],
    );
    expect(expectPath(operationAt(v4.operations, 1)).color).toBe(
      MAP_V3_TO_V4_COLOR_HEX[MAP_DEFAULT_LAYER_COLORS.path],
    );
  });

  it('conserva el ancho de path y acota el tamaño de brush a [6, 1024]', () => {
    const document = makeDocument(
      [
        layer('regions-thin', 'region', {}, { width: 0.5 }),
        layer('regions-thick', 'region', {}, { width: 8 }),
        layer('paths-thin', 'path', {}, { width: 0.5 }),
        layer('paths-thick', 'path', {}, { width: 8 }),
      ],
      [
        feature('f-region-thin', 'regions-thin', polygonGeometry([SQUARE])),
        feature('f-region-thick', 'regions-thick', polygonGeometry([SQUARE])),
        feature(
          'f-path-thin',
          'paths-thin',
          lineGeometry([
            [-1, 0],
            [1, 0],
          ]),
        ),
        feature(
          'f-path-thick',
          'paths-thick',
          lineGeometry([
            [-1, 0],
            [1, 0],
          ]),
        ),
      ],
    );

    const { document: v4 } = expectOk(convert(document));
    const brushes = [0, 1].map((index) =>
      expectBrush(operationAt(v4.operations, index)),
    );
    const paths = [2, 3].map((index) =>
      expectPath(operationAt(v4.operations, index)),
    );

    expect(brushes.map((item) => item.size)).toEqual([
      MAP_V3_TO_V4_BRUSH_MIN_SIZE,
      8 * MAP_V3_TO_V4_BRUSH_PX_PER_WIDTH,
    ]);
    expect(paths.map((item) => item.width)).toEqual([0.5, 8]);

    for (const path of paths) {
      expect(path.width).toBeGreaterThanOrEqual(0.5);
      expect(path.width).toBeLessThanOrEqual(512);
    }
  });
});

describe('conversión v3 → v4: proyección', () => {
  it('proyecta (west, north) a (0, 0) y (east, south) a (2048, 1152)', () => {
    const document = makeDocument(
      [layer('paths', 'path')],
      [
        feature(
          'f-path',
          'paths',
          lineGeometry([
            [-10, 40],
            [10, -40],
          ]),
        ),
      ],
    );

    const { document: v4, warnings } = expectOk(
      convert(document, {
        west: -10,
        south: -40,
        east: 10,
        north: 40,
      }),
    );
    const path = expectPath(operationAt(v4.operations, 0));

    expect(path.points).toEqual([
      { x: 0, y: 0 },
      { x: 2_048, y: 1_152 },
    ]);
    expect(warnings.clampedCoordinates).toBe(0);
  });

  it('no lanza con encuadres invertidos o degenerados y acota al canvas', () => {
    const document = makeDocument(
      [layer('paths', 'path'), layer('places', 'point')],
      [
        feature(
          'f-path',
          'paths',
          lineGeometry([
            [-1, -1],
            [1, 1],
          ]),
        ),
        feature('f-point', 'places', pointGeometry([0, 0])),
      ],
    );
    const invalidBounds: readonly MapV3ToV4GeoBounds[] = [
      { west: 2, south: -2, east: -2, north: 2 },
      { west: -2, south: 2, east: 2, north: 2 },
      { west: -2, south: 2, east: 2, north: -2 },
      { west: 2, south: -2, east: 2, north: 2 },
    ];

    for (const bounds of invalidBounds) {
      const { document: v4 } = expectOk(convert(document, bounds));

      for (const operation of v4.operations) {
        if (operation.kind === 'path' || operation.kind === 'brush') {
          for (const point of operation.points) {
            expectInsideCanvas(point);
          }
        } else {
          expectInsideCanvas(operation);
        }
      }
    }
  });

  it('usa la extensión de las features con margen cuando faltan bounds', () => {
    const document = makeDocument(
      [layer('paths', 'path')],
      [
        feature(
          'f-path',
          'paths',
          lineGeometry([
            [-1, -1],
            [1, 1],
          ]),
        ),
      ],
    );

    const { document: v4, warnings } = expectOk(
      convertMapV3ToV4(document, { generateId: createIdGenerator() }),
    );
    const path = expectPath(operationAt(v4.operations, 0));
    const first = path.points[0];
    const second = path.points[1];

    if (first === undefined || second === undefined) {
      throw new Error('Se esperaban dos puntos proyectados.');
    }

    expect(first.x).toBeCloseTo((0.1 / 2.2) * 2_048, 3);
    expect(first.y).toBeCloseTo((2.1 / 2.2) * 1_152, 3);
    expect(second.x).toBeCloseTo((2.1 / 2.2) * 2_048, 3);
    expect(second.y).toBeCloseTo((0.1 / 2.2) * 1_152, 3);
    expectInsideCanvas(first);
    expectInsideCanvas(second);
    expect(warnings.clampedCoordinates).toBe(0);
  });

  it('centra solo el eje degenerado y conserva la variación del otro', () => {
    const document = makeDocument(
      [layer('paths', 'path')],
      [
        feature(
          'f-horizontal',
          'paths',
          lineGeometry([
            [-1, 0],
            [1, 0],
          ]),
        ),
        feature(
          'f-vertical',
          'paths',
          lineGeometry([
            [0, -1],
            [0, 1],
          ]),
        ),
      ],
    );

    const { document: v4 } = expectOk(
      convertMapV3ToV4(document, { generateId: createIdGenerator() }),
    );
    const horizontal = expectPath(operationAt(v4.operations, 0)).points;
    const vertical = expectPath(operationAt(v4.operations, 1)).points;
    const [horizontalStart, horizontalEnd] = horizontal;
    const [verticalStart, verticalEnd] = vertical;

    if (
      horizontalStart === undefined ||
      horizontalEnd === undefined ||
      verticalStart === undefined ||
      verticalEnd === undefined
    ) {
      throw new Error('Se esperaban dos puntos por línea.');
    }

    expect(horizontalStart.x).toBeLessThan(horizontalEnd.x);
    expect(horizontalStart.y).toBe(576);
    expect(horizontalEnd.y).toBe(576);
    expect(verticalStart.y).toBeGreaterThan(verticalEnd.y);
    expect(verticalStart.x).toBe(1_024);
    expect(verticalEnd.x).toBe(1_024);
  });

  it('centra una extensión degenerada sin lanzar', () => {
    const degenerate: readonly MapDocument[] = [
      makeDocument(
        [layer('places', 'point')],
        [feature('f-point', 'places', pointGeometry([10, 20]))],
      ),
      makeDocument(
        [layer('places', 'point')],
        [0, 1, 2].map((index) =>
          feature(`f-${index}`, 'places', pointGeometry([10, 20])),
        ),
      ),
    ];

    for (const document of degenerate) {
      const { document: v4, warnings } = expectOk(
        convertMapV3ToV4(document, { generateId: createIdGenerator() }),
      );

      for (const operation of v4.operations) {
        expect(expectLabel(operation)).toMatchObject({ x: 1_024, y: 576 });
      }

      expect(warnings.clampedCoordinates).toBe(0);
    }
  });

  it('acota las posiciones fuera del encuadre y las cuenta', () => {
    const document = makeDocument(
      [layer('paths', 'path')],
      [
        feature(
          'f-path',
          'paths',
          lineGeometry([
            [-2, 0],
            [0, 0],
            [2, 0],
            [0, 2],
          ]),
        ),
      ],
    );

    const { document: v4, warnings } = expectOk(
      convert(document, {
        west: -1,
        south: -1,
        east: 1,
        north: 1,
      }),
    );
    const path = expectPath(operationAt(v4.operations, 0));

    expect(path.points).toEqual([
      { x: 0, y: 576 },
      { x: 1_024, y: 576 },
      { x: 2_048, y: 576 },
      { x: 1_024, y: 0 },
    ]);
    expect(warnings.clampedCoordinates).toBe(3);
  });
});

describe('conversión v3 → v4: determinismo e inmutabilidad', () => {
  function deterministicDocument(): MapDocument {
    return makeDocument(
      [
        layer('regions', 'region'),
        layer('paths', 'path'),
        layer('places', 'point'),
      ],
      [
        feature('f-region', 'regions', polygonGeometry([SQUARE])),
        feature(
          'f-path',
          'paths',
          lineGeometry([
            [-1, 0],
            [1, 1],
          ]),
        ),
        feature(
          'f-point',
          'places',
          pointGeometry([0, 0]),
          mapLabel('Puerto', { size: 18, halo: true }),
        ),
      ],
    );
  }

  it('repite el documento y las semillas con la misma secuencia de IDs', () => {
    const document = deterministicDocument();
    const first = expectOk(convert(document));
    const second = expectOk(convert(document));

    expect(second).toEqual(first);
    expect(first.document.operations.map((item) => item.id)).toEqual([
      'op-1',
      'op-2',
      'op-3',
      'op-4',
    ]);

    for (const operation of first.document.operations) {
      expect(operation.seed).toBe(hashMapString(operation.id));
    }
  });

  it('devuelve el mismo resultado al reiniciar un mismo generador', () => {
    let calls = 0;
    const generateId = () => `id-${(calls += 1)}`;
    const document = deterministicDocument();
    const first = expectOk(convert(document, DEFAULT_BOUNDS, generateId));
    calls = 0;
    const second = expectOk(convert(document, DEFAULT_BOUNDS, generateId));

    expect(second).toEqual(first);
  });

  it('no muta un documento de entrada congelado en profundidad', () => {
    const document = deepFreeze(deterministicDocument());
    const before = snapshot(document);

    expectOk(convert(document));

    expect(snapshot(document)).toEqual(before);
  });
});

describe('conversión v3 → v4: límites y entradas inválidas', () => {
  function closedRing(vertices: number): readonly MapPosition[] {
    const positions: MapPosition[] = Array.from(
      { length: vertices },
      (_, index) => [-2 + index / 1_000, 0] as const,
    );

    return [...positions, positions[0] ?? [0, 0]];
  }

  it('acepta 4096 puntos de brush y rechaza 4097 sin recortar', () => {
    const accepted = makeDocument(
      [layer('regions', 'region')],
      [feature('f-region', 'regions', polygonGeometry([closedRing(4_096)]))],
    );

    expect(
      expectBrush(
        operationAt(expectOk(convert(accepted)).document.operations, 0),
      ).points,
    ).toHaveLength(4_096);

    const rejected = makeDocument(
      [layer('regions', 'region')],
      [feature('f-region', 'regions', polygonGeometry([closedRing(4_097)]))],
    );
    const result = convert(rejected);

    expectError(result, 'MAP_DOCUMENT_V4_INVALID', 'operations[0].points');
    expect(result).not.toHaveProperty('document');
    expect(rejected.features[0]?.geometry.type).toBe('Polygon');
    if (rejected.features[0]?.geometry.type === 'Polygon') {
      expect(rejected.features[0].geometry.coordinates[0]).toHaveLength(4_098);
    }
  });

  it('devuelve un error tipado antes de generar más de 20000 operaciones', () => {
    // Un v3 válido permite como máximo 2000 features y 500 etiquetas, es decir
    // 2500 operaciones v4: el tope de 20000 no es alcanzable por esta API.
    const features = Array.from({ length: 2_001 }, (_, index) =>
      feature(`f-${index}`, 'places', pointGeometry([0, 0])),
    );
    const document = makeDocument([layer('places', 'point')], features);

    expectError(convert(document), 'MAP_DOCUMENT_V4_INVALID', 'document');
  });

  it('rechaza un generador que repite IDs sin lanzar', () => {
    const document = makeDocument(
      [layer('places', 'point')],
      [
        feature('f-one', 'places', pointGeometry([-1, 0])),
        feature('f-two', 'places', pointGeometry([1, 0])),
      ],
    );

    const result = convert(document, DEFAULT_BOUNDS, () => 'repeated');

    expectError(result, 'MAP_DOCUMENT_V4_INVALID', 'operations[1].id');
    expect(result).not.toHaveProperty('document');
  });

  it('devuelve MAP_DOCUMENT_V4_INVALID para un documento inválido', () => {
    const invalid: readonly unknown[] = [
      null,
      {},
      { format: MAP_DOCUMENT_FORMAT, version: 4, layers: [], features: [] },
      makeDocument(
        [layer('places', 'point')],
        [feature('f-one', 'missing', pointGeometry([0, 0]))],
      ),
    ];

    for (const value of invalid) {
      const result = convertMapV3ToV4(value as MapDocument, {
        generateId: createIdGenerator(),
      });

      expectError(result, 'MAP_DOCUMENT_V4_INVALID', 'document');
    }
  });
});

describe('conversión v3 → v4: anillos y desajustes de capa', () => {
  it('descarta el anillo interior y cuenta droppedRings', () => {
    const document = makeDocument(
      [layer('regions', 'region')],
      [
        feature(
          'f-region',
          'regions',
          polygonGeometry([
            SQUARE,
            [
              [-0.5, -0.5],
              [0.5, -0.5],
              [0.5, 0.5],
              [-0.5, 0.5],
              [-0.5, -0.5],
            ],
          ]),
        ),
      ],
    );

    const { document: v4, warnings } = expectOk(convert(document));

    expect(expectBrush(operationAt(v4.operations, 0)).points).toHaveLength(4);
    expect(warnings.droppedRings).toBe(1);
  });

  it('convierte igualmente una geometría que no corresponde a la capa y lo cuenta', () => {
    const document = makeDocument(
      [layer('paths', 'path'), layer('regions', 'region')],
      [
        feature('f-polygon', 'paths', polygonGeometry([SQUARE])),
        feature('f-point', 'regions', pointGeometry([0, 0])),
      ],
    );

    const { document: v4, warnings } = expectOk(convert(document));
    const brush = expectBrush(operationAt(v4.operations, 0));
    const icon = expectLabel(operationAt(v4.operations, 1));

    expect(brush.layerId).toBe('terrain');
    expect(icon.role).toBe('icon');
    expect(warnings.mismatchedLayerKinds).toBe(2);
  });
});
