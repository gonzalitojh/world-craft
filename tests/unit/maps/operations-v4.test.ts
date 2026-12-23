import { describe, expect, it, vi } from 'vitest';

import {
  MAP_DOCUMENT_V4_LIMITS,
  createEmptyMapDocumentV4,
  type MapDocumentV4,
  type MapDocumentV4Result,
  type MapV4BrushOperation,
  type MapV4LabelOperation,
  type MapV4Operation,
  type MapV4PathOperation,
  type MapV4StampOperation,
} from '@/shared/maps/document-v4';
import { hashMapString } from '@/shared/maps/deterministic';
import {
  addMapV4Operation,
  addMapV4Operations,
  createMapV4Operation,
  removeMapV4Operation,
  type MapV4OperationInput,
  type MapV4OperationResult,
} from '@/shared/maps/operations-v4';

type BrushInput = Omit<MapV4BrushOperation, 'id' | 'seed'>;
type StampInput = Omit<MapV4StampOperation, 'id' | 'seed'>;
type PathInput = Omit<MapV4PathOperation, 'id' | 'seed'>;
type LabelInput = Omit<MapV4LabelOperation, 'id' | 'seed'>;

function brushInput(overrides: Partial<BrushInput> = {}): BrushInput {
  return {
    kind: 'brush',
    layerId: 'terrain',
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

function stampInput(overrides: Partial<StampInput> = {}): StampInput {
  return {
    kind: 'stamp',
    layerId: 'vegetation',
    stamp: 'forest',
    x: 300,
    y: 200,
    size: 120,
    rotation: 0,
    variant: 3,
    ...overrides,
  };
}

function pathInput(overrides: Partial<PathInput> = {}): PathInput {
  return {
    kind: 'path',
    layerId: 'routes',
    points: [{ x: 100, y: 100 }],
    width: 6,
    color: '#8c6d2f',
    rank: 'primary',
    ...overrides,
  };
}

function labelInput(overrides: Partial<LabelInput> = {}): LabelInput {
  return {
    kind: 'label',
    layerId: 'annotations',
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

function brushOperation(
  id: string,
  overrides: Partial<Omit<MapV4BrushOperation, 'id'>> = {},
): MapV4BrushOperation {
  return {
    kind: 'brush',
    id,
    layerId: 'terrain',
    seed: hashMapString(id),
    points: [{ x: 10, y: 10 }],
    size: 1,
    opacity: 1,
    roughness: 0,
    density: 0.1,
    color: '#000000',
    variant: 0,
    ...overrides,
  };
}

function stampOperation(
  id: string,
  overrides: Partial<Omit<MapV4StampOperation, 'id'>> = {},
): MapV4StampOperation {
  return {
    kind: 'stamp',
    id,
    layerId: 'vegetation',
    seed: hashMapString(id),
    stamp: 'forest',
    x: 10,
    y: 10,
    size: 1,
    rotation: 0,
    variant: 0,
    ...overrides,
  };
}

function brushOperations(count: number): MapV4BrushOperation[] {
  return Array.from({ length: count }, (_, index) =>
    brushOperation(`brush-${index}`),
  );
}

function stampOperations(count: number): MapV4StampOperation[] {
  return Array.from({ length: count }, (_, index) =>
    stampOperation(`stamp-${index}`),
  );
}

function pathOperation(
  id: string,
  overrides: Partial<Omit<MapV4PathOperation, 'id'>> = {},
): MapV4PathOperation {
  return {
    kind: 'path',
    id,
    layerId: 'routes',
    seed: hashMapString(id),
    points: [{ x: 10, y: 10 }],
    width: 1,
    color: '#000000',
    rank: 'primary',
    ...overrides,
  };
}

function pathOperations(count: number): MapV4PathOperation[] {
  return Array.from({ length: count }, (_, index) =>
    pathOperation(`path-${index}`),
  );
}

/**
 * Operaciones de 4.096 puntos que, agrupadas, superan de largo los 8 MiB.
 *
 * Cada punto serializa 27 bytes (28 con la coma separadora); 90 operaciones
 * rondan los 10 MiB, con margen holgado sobre el límite compartido y sin
 * alcanzar los topes por clase.
 */
function largeBrushOperations(count: number): MapV4BrushOperation[] {
  const points = Array.from({ length: 4_096 }, () => ({
    x: 2_047.999,
    y: 1_151.999,
  }));

  return Array.from({ length: count }, (_, index) =>
    brushOperation(`bytes-${index}`, { points }),
  );
}

function expectOperationOk(result: MapV4OperationResult): MapV4Operation {
  expect(result.ok).toBe(true);

  if (!result.ok) {
    throw new Error(`Se esperaba una operación válida: ${result.error.code}`);
  }

  return result.operation;
}

function expectOperationError(
  result: MapV4OperationResult,
  code: string,
  path?: string,
): void {
  expect(result.ok).toBe(false);

  if (result.ok) {
    throw new Error('Se esperaba un error al crear la operación.');
  }

  expect(result.error.code).toBe(code);

  if (path !== undefined) {
    expect(result.error.path).toBe(path);
  }
}

function expectDocumentOk(result: MapDocumentV4Result): MapDocumentV4 {
  expect(result.ok).toBe(true);

  if (!result.ok) {
    throw new Error(`Se esperaba un documento válido: ${result.error.code}`);
  }

  return result.document;
}

function expectDocumentError(
  result: MapDocumentV4Result,
  code: string,
  path?: string,
): void {
  expect(result.ok).toBe(false);

  if (result.ok) {
    throw new Error('Se esperaba un error de documento.');
  }

  expect(result.error.code).toBe(code);

  if (path !== undefined) {
    expect(result.error.path).toBe(path);
  }
}

function expectBrush(operation: MapV4Operation): MapV4BrushOperation {
  if (operation.kind !== 'brush') {
    throw new Error('Se esperaba una operación brush.');
  }

  return operation;
}

function expectStamp(operation: MapV4Operation): MapV4StampOperation {
  if (operation.kind !== 'stamp') {
    throw new Error('Se esperaba una operación stamp.');
  }

  return operation;
}

function expectLabel(operation: MapV4Operation): MapV4LabelOperation {
  if (operation.kind !== 'label') {
    throw new Error('Se esperaba una operación label.');
  }

  return operation;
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

describe('operaciones v4: creación', () => {
  it('crea las cuatro clases con ID inyectado y semilla derivada', () => {
    const cases: readonly {
      readonly id: string;
      readonly input: MapV4OperationInput;
    }[] = [
      { id: 'brush-001', input: brushInput() },
      { id: 'stamp-001', input: stampInput() },
      { id: 'path-001', input: pathInput() },
      { id: 'label-001', input: labelInput() },
    ];

    for (const { id, input } of cases) {
      const generateId = vi.fn(() => id);
      const operation = expectOperationOk(
        createMapV4Operation(input, generateId),
      );

      expect(operation.id).toBe(id);
      expect(operation.kind).toBe(input.kind);
      expect(operation.seed).toBe(hashMapString(id));
      expect(generateId).toHaveBeenCalledTimes(1);
    }
  });

  it('normaliza color, coordenadas, rotación y texto de etiqueta', () => {
    const brush = expectBrush(
      expectOperationOk(
        createMapV4Operation(
          brushInput({
            points: [{ x: 12.3456, y: 7.8912 }],
            size: 24.123456,
            color: '#AABBCC',
          }),
          () => 'brush-normalized',
        ),
      ),
    );

    expect(brush.points).toEqual([{ x: 12.346, y: 7.891 }]);
    expect(brush.size).toBe(24.123);
    expect(brush.color).toBe('#aabbcc');

    const stamp = expectStamp(
      expectOperationOk(
        createMapV4Operation(
          stampInput({ rotation: 7 }),
          () => 'stamp-normalized',
        ),
      ),
    );

    expect(stamp.rotation).toBe(0.716815);

    const label = expectLabel(
      expectOperationOk(
        createMapV4Operation(
          labelInput({ text: '  Puerto\n\tViejo  ', color: '#FBFaf7' }),
          () => 'label-normalized',
        ),
      ),
    );

    expect(label.text).toBe('Puerto Viejo');
    expect(label.color).toBe('#fbfaf7');
  });

  it('reproduce la misma semilla para el mismo ID', () => {
    const first = expectOperationOk(
      createMapV4Operation(brushInput(), () => 'stable-id'),
    );
    const second = expectOperationOk(
      createMapV4Operation(
        brushInput({ points: [{ x: 1, y: 2 }], color: '#ffffff' }),
        () => 'stable-id',
      ),
    );

    expect(first.id).toBe('stable-id');
    expect(second.id).toBe('stable-id');
    expect(first.seed).toBe(hashMapString('stable-id'));
    expect(second.seed).toBe(first.seed);
  });

  it('prevalece sobre id y seed inyectados en tiempo de ejecución', () => {
    // Los tipos no admiten id/seed, pero un objeto externo podría traerlos.
    const input = {
      ...brushInput(),
      id: 'hijacked-id',
      seed: 123,
    } as unknown as MapV4OperationInput;
    const operation = expectOperationOk(
      createMapV4Operation(input, () => 'generated-id'),
    );

    expect(operation.id).toBe('generated-id');
    expect(operation.id).not.toBe('hijacked-id');
    expect(operation.seed).toBe(hashMapString('generated-id'));
    expect(operation.seed).not.toBe(123);
  });
});

describe('operaciones v4: creación inválida', () => {
  it('rechaza IDs inválidos del generador sin lanzar ni mutar la entrada', () => {
    for (const id of ['bad id!', '', 'x'.repeat(65)]) {
      const input = brushInput();
      const before = snapshot(input);
      const result = createMapV4Operation(input, () => id);

      expectOperationError(
        result,
        'MAP_DOCUMENT_V4_INVALID',
        'operations[0].id',
      );
      expect(input).toEqual(before);
    }
  });

  it('rechaza una capa incompatible con el tipo', () => {
    const input: MapV4OperationInput = stampInput({ layerId: 'relief' });
    const before = snapshot(input);

    expectOperationError(
      createMapV4Operation(input, () => 'stamp-relief'),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[0].layerId',
    );
    expect(input).toEqual(before);
  });

  it('rechaza campos fuera de rango sin lanzar ni mutar la entrada', () => {
    const cases: readonly {
      readonly input: MapV4OperationInput;
      readonly path: string;
    }[] = [
      { input: brushInput({ size: 0 }), path: 'operations[0].size' },
      { input: brushInput({ points: [] }), path: 'operations[0].points' },
      { input: labelInput({ text: '   ' }), path: 'operations[0].text' },
    ];

    for (const { input, path } of cases) {
      const before = snapshot(input);

      expectOperationError(
        createMapV4Operation(input, () => 'invalid-range'),
        'MAP_DOCUMENT_V4_INVALID',
        path,
      );
      expect(input).toEqual(before);
    }
  });
});

describe('operaciones v4: add', () => {
  it('añade al final y devuelve un documento nuevo sin mutar entradas', () => {
    const existing = stampOperation('existing');
    const document = createEmptyMapDocumentV4({
      operations: [existing],
    });
    const operation = brushOperation('added-1');
    const documentBefore = snapshot(document);
    const operationBefore = snapshot(operation);
    const operationsRef = document.operations;

    const added = expectDocumentOk(addMapV4Operation(document, operation));

    expect(added).not.toBe(document);
    expect(added.operations).not.toBe(operationsRef);
    expect(added.operations.map((item) => item.id)).toEqual([
      'existing',
      'added-1',
    ]);
    expect(added.operations[1]).toEqual(operation);
    expect(added.operations[1]).not.toBe(operation);
    expect(document.operations).toBe(operationsRef);
    expect(document.operations).toHaveLength(1);
    expect(document).toEqual(documentBefore);
    expect(operation).toEqual(operationBefore);
  });

  it('rechaza un ID duplicado y señala la operación repetida', () => {
    const document = createEmptyMapDocumentV4({
      operations: [brushOperation('same-id')],
    });
    const before = snapshot(document);

    expectDocumentError(
      addMapV4Operation(document, brushOperation('same-id')),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[1].id',
    );
    expect(document).toEqual(before);
  });

  it('rechaza una operación cuya capa no corresponde al tipo', () => {
    const document = createEmptyMapDocumentV4({
      operations: [brushOperation('existing')],
    });
    const incompatible: MapV4StampOperation = {
      ...stampOperation('forest-on-relief'),
      layerId: 'relief',
    };
    const before = snapshot(document);

    expectDocumentError(
      addMapV4Operation(document, incompatible),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[1].layerId',
    );
    expect(document).toEqual(before);
  });

  it('rechaza una operación con datos fuera de rango sin mutar el documento', () => {
    const document = createEmptyMapDocumentV4({
      operations: [brushOperation('existing')],
    });
    const before = snapshot(document);

    expectDocumentError(
      addMapV4Operation(document, brushOperation('out-of-range', { size: 0 })),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[1].size',
    );
    expect(document).toEqual(before);
  });

  it('normaliza la operación añadida en el documento devuelto', () => {
    const document = createEmptyMapDocumentV4();
    const operation = brushOperation('normalized-add', {
      points: [{ x: 12.3456, y: 7.8912 }],
      color: '#AABBCC',
    });

    const added = expectDocumentOk(addMapV4Operation(document, operation));
    const stored = added.operations[0];

    if (stored === undefined) {
      throw new Error('Se esperaba una operación añadida.');
    }

    const brush = expectBrush(stored);

    expect(brush.color).toBe('#aabbcc');
    expect(brush.points).toEqual([{ x: 12.346, y: 7.891 }]);
  });

  it('acepta justo el máximo de trazos y rechaza uno más', () => {
    const belowLimit = createEmptyMapDocumentV4({
      operations: brushOperations(
        MAP_DOCUMENT_V4_LIMITS.maxBrushOperations - 1,
      ),
    });

    const added = expectDocumentOk(
      addMapV4Operation(belowLimit, brushOperation('brush-last')),
    );

    expect(added.operations).toHaveLength(
      MAP_DOCUMENT_V4_LIMITS.maxBrushOperations,
    );

    const atLimit = createEmptyMapDocumentV4({
      operations: brushOperations(MAP_DOCUMENT_V4_LIMITS.maxBrushOperations),
    });
    const before = snapshot(atLimit.canvas);

    expectDocumentError(
      addMapV4Operation(atLimit, brushOperation('brush-extra')),
      'MAP_DOCUMENT_V4_TOO_MANY_STROKES',
      'operations',
    );
    expect(atLimit.operations).toHaveLength(
      MAP_DOCUMENT_V4_LIMITS.maxBrushOperations,
    );
    expect(atLimit.canvas).toEqual(before);
  }, 30_000);

  it('rechaza superar el máximo de sellos', () => {
    const document = createEmptyMapDocumentV4({
      operations: stampOperations(MAP_DOCUMENT_V4_LIMITS.maxStampOperations),
    });

    expectDocumentError(
      addMapV4Operation(document, stampOperation('stamp-extra')),
      'MAP_DOCUMENT_V4_TOO_MANY_STAMPS',
      'operations',
    );
    expect(document.operations).toHaveLength(
      MAP_DOCUMENT_V4_LIMITS.maxStampOperations,
    );
  });

  it('acepta justo el máximo global de operaciones y rechaza una más', () => {
    const belowLimit = createEmptyMapDocumentV4({
      operations: pathOperations(MAP_DOCUMENT_V4_LIMITS.maxOperations - 1),
    });

    const added = expectDocumentOk(
      addMapV4Operation(belowLimit, pathOperation('path-last')),
    );

    expect(added.operations).toHaveLength(MAP_DOCUMENT_V4_LIMITS.maxOperations);

    const atLimit = createEmptyMapDocumentV4({
      operations: pathOperations(MAP_DOCUMENT_V4_LIMITS.maxOperations),
    });
    const before = snapshot(atLimit.canvas);

    expectDocumentError(
      addMapV4Operation(atLimit, pathOperation('path-extra')),
      'MAP_DOCUMENT_V4_TOO_MANY_OPERATIONS',
      'operations',
    );
    expect(atLimit.operations).toHaveLength(
      MAP_DOCUMENT_V4_LIMITS.maxOperations,
    );
    expect(atLimit.canvas).toEqual(before);
  }, 30_000);

  it('rechaza un documento que supera el tamaño máximo sin truncarlo', () => {
    const operations = largeBrushOperations(90);
    const document = createEmptyMapDocumentV4({ operations });
    const operationsRef = document.operations;
    const firstPointsRef = operations[0]?.points;

    expectDocumentError(
      addMapV4Operation(document, brushOperation('bytes-extra')),
      'MAP_DOCUMENT_V4_TOO_LARGE',
    );
    expect(document.operations).toBe(operationsRef);
    expect(document.operations).toHaveLength(90);
    expect(operations[0]?.points).toBe(firstPointsRef);
    expect(operations[0]?.points).toHaveLength(4_096);
  }, 30_000);
});

describe('operaciones v4: add en lote', () => {
  it('devuelve el mismo documento cuando el lote está vacío', () => {
    const document = createEmptyMapDocumentV4({
      operations: [brushOperation('existing')],
    });
    const before = snapshot(document);

    const unchanged = expectDocumentOk(addMapV4Operations(document, []));

    expect(unchanged).toBe(document);
    expect(unchanged.operations).toBe(document.operations);
    expect(document).toEqual(before);
  });

  it('añade el lote al final en orden sin mutar documento ni operaciones', () => {
    const document = createEmptyMapDocumentV4({
      operations: [stampOperation('existing')],
    });
    const batch: MapV4Operation[] = [
      brushOperation('batch-brush'),
      stampOperation('batch-stamp'),
      pathOperation('batch-path'),
    ];
    const documentBefore = snapshot(document);
    const batchBefore = snapshot(batch);
    const operationsRef = document.operations;

    const added = expectDocumentOk(addMapV4Operations(document, batch));

    expect(added).not.toBe(document);
    expect(added.operations).not.toBe(operationsRef);
    expect(added.operations).not.toBe(batch);
    expect(added.operations.map((item) => item.id)).toEqual([
      'existing',
      'batch-brush',
      'batch-stamp',
      'batch-path',
    ]);
    expect(added.operations.slice(1).map((item) => item.kind)).toEqual([
      'brush',
      'stamp',
      'path',
    ]);
    expect(added.operations[1]).not.toBe(batch[0]);
    expect(document.operations).toBe(operationsRef);
    expect(document).toEqual(documentBefore);
    expect(batch).toEqual(batchBefore);
  });

  it('rechaza el lote entero si una operación intermedia es inválida', () => {
    const document = createEmptyMapDocumentV4();
    const before = snapshot(document);

    expectDocumentError(
      addMapV4Operations(document, [
        brushOperation('batch-ok-1'),
        stampOperation('batch-ok-2'),
        brushOperation('batch-bad', { size: 0 }),
        pathOperation('batch-ok-4'),
      ]),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[2].size',
    );
    expect(document).toEqual(before);
  });

  it('rechaza un ID duplicado dentro del lote y señala la operación repetida', () => {
    const document = createEmptyMapDocumentV4();
    const before = snapshot(document);

    expectDocumentError(
      addMapV4Operations(document, [
        brushOperation('repeated-id'),
        stampOperation('unique-id'),
        pathOperation('repeated-id'),
      ]),
      'MAP_DOCUMENT_V4_INVALID',
      'operations[2].id',
    );
    expect(document).toEqual(before);
  });

  it('rechaza un lote que supera el máximo de sellos sin añadir nada', () => {
    const document = createEmptyMapDocumentV4({
      operations: stampOperations(MAP_DOCUMENT_V4_LIMITS.maxStampOperations),
    });
    const operationsRef = document.operations;

    expectDocumentError(
      addMapV4Operations(document, [stampOperation('stamp-extra')]),
      'MAP_DOCUMENT_V4_TOO_MANY_STAMPS',
      'operations',
    );
    expect(document.operations).toBe(operationsRef);
    expect(document.operations).toHaveLength(
      MAP_DOCUMENT_V4_LIMITS.maxStampOperations,
    );
  });

  it('llena el máximo global de operaciones con el lote y rechaza una más', () => {
    const belowLimit = createEmptyMapDocumentV4({
      operations: pathOperations(MAP_DOCUMENT_V4_LIMITS.maxOperations - 1),
    });

    const filled = expectDocumentOk(
      addMapV4Operations(belowLimit, [pathOperation('path-last')]),
    );

    expect(filled.operations).toHaveLength(MAP_DOCUMENT_V4_LIMITS.maxOperations);

    const atLimit = createEmptyMapDocumentV4({
      operations: pathOperations(MAP_DOCUMENT_V4_LIMITS.maxOperations),
    });
    const operationsRef = atLimit.operations;

    expectDocumentError(
      addMapV4Operations(atLimit, [pathOperation('path-extra')]),
      'MAP_DOCUMENT_V4_TOO_MANY_OPERATIONS',
      'operations',
    );
    expect(atLimit.operations).toBe(operationsRef);
    expect(atLimit.operations).toHaveLength(
      MAP_DOCUMENT_V4_LIMITS.maxOperations,
    );
  }, 30_000);

  it('normaliza todas las operaciones del lote en el documento devuelto', () => {
    const document = createEmptyMapDocumentV4();

    const added = expectDocumentOk(
      addMapV4Operations(document, [
        brushOperation('normalized-brush', {
          points: [{ x: 12.3456, y: 7.8912 }],
          color: '#AABBCC',
        }),
        stampOperation('normalized-stamp', {
          x: 300.1234,
          y: 199.9876,
          rotation: 7,
        }),
        pathOperation('normalized-path', {
          points: [{ x: 1.2345, y: 2.3456 }],
          color: '#8C6D2F',
        }),
      ]),
    );
    const brushStored = added.operations[0];
    const stampStored = added.operations[1];
    const pathStored = added.operations[2];

    if (
      brushStored === undefined ||
      stampStored === undefined ||
      pathStored === undefined
    ) {
      throw new Error('Se esperaban tres operaciones añadidas.');
    }

    const brush = expectBrush(brushStored);
    const stamp = expectStamp(stampStored);

    if (pathStored.kind !== 'path') {
      throw new Error('Se esperaba una operación path.');
    }

    expect(brush.points).toEqual([{ x: 12.346, y: 7.891 }]);
    expect(brush.color).toBe('#aabbcc');
    expect(stamp.x).toBe(300.123);
    expect(stamp.y).toBe(199.988);
    expect(stamp.rotation).toBe(0.716815);
    expect(pathStored.points).toEqual([{ x: 1.235, y: 2.346 }]);
    expect(pathStored.color).toBe('#8c6d2f');
  });
});

describe('operaciones v4: remove', () => {
  it('elimina por ID y devuelve un documento nuevo sin mutar el original', () => {
    const first = brushOperation('first');
    const second = stampOperation('second');
    const document = createEmptyMapDocumentV4({
      operations: [first, second],
    });
    const before = snapshot(document);
    const secondBefore = snapshot(second);

    const removed = removeMapV4Operation(document, 'first');

    expect(removed).not.toBe(document);
    expect(removed.operations).not.toBe(document.operations);
    expect(removed.operations.map((item) => item.id)).toEqual(['second']);
    expect(removed.operations[0]).toBe(second);
    expect(document.operations).toHaveLength(2);
    expect(document).toEqual(before);
    expect(second).toEqual(secondBefore);
  });

  it('devuelve la misma referencia cuando el ID no existe', () => {
    const document = createEmptyMapDocumentV4({
      operations: [brushOperation('first')],
    });
    const before = snapshot(document);

    const removed = removeMapV4Operation(document, 'missing');

    expect(removed).toBe(document);
    expect(removed.operations).toBe(document.operations);
    expect(removed).toEqual(before);
  });
});

describe('operaciones v4: inmutabilidad con entradas congeladas', () => {
  it('no muta documentos, operaciones ni entradas congeladas', () => {
    const frozenInput = deepFreeze(brushInput());
    const created = expectOperationOk(
      createMapV4Operation(frozenInput, () => 'frozen-input'),
    );

    expect(created.id).toBe('frozen-input');
    expect(frozenInput).toEqual(brushInput());

    const document = deepFreeze(
      createEmptyMapDocumentV4({
        operations: [brushOperation('frozen-keep')],
      }),
    );
    const operation = deepFreeze(brushOperation('frozen-add'));
    const added = expectDocumentOk(addMapV4Operation(document, operation));

    expect(added.operations.map((item) => item.id)).toEqual([
      'frozen-keep',
      'frozen-add',
    ]);
    expect(document.operations).toHaveLength(1);

    const frozenAdded = deepFreeze(added);
    const removed = removeMapV4Operation(frozenAdded, 'frozen-add');

    expect(removed.operations.map((item) => item.id)).toEqual(['frozen-keep']);
    expect(frozenAdded.operations).toHaveLength(2);
  });
});
