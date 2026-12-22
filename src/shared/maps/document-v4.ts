/**
 * Documento de mapa v4 (`world-craft-map`).
 *
 * Módulo puro y autocontenido: no importa Electron, Node, React, el documento
 * v3 ni el prototipo del spike. Lo compartirán el proceso principal (lectura y
 * escritura), el worker de transferencia y el renderer (tipos y validación
 * previa).
 *
 * Forma del documento v4:
 * - Canvas configurable dentro de límites compartidos (2048×1152 por defecto)
 *   con fondo opaco y escala en metros por píxel.
 * - Seis capas canónicas exactamente una vez; el orden del array es el orden Z
 *   (de abajo arriba) y admite cualquier permutación de las seis IDs. El orden
 *   canónico es solo el valor por defecto de un documento recién creado.
 * - Operaciones planas con `layerId`, `seed` determinista e ID opaco único.
 * - `brush`, `stamp`, `path` y `label`; cada tipo vive en una capa cerrada y la
 *   `label` es una anotación editable de texto plano con halo opcional.
 *
 * El `bbox` de una operación nunca se serializa: se deriva en memoria con
 * `operationBoundsV4` (módulo `geometry-v4`). El esquema estricto rechaza
 * cualquier `bbox` o campo desconocido.
 *
 * Normalización estable:
 * - Coordenadas y medidas a 3 decimales; `rotation` a 6 decimales dentro de
 *   `[0, 2π)`; colores hexadecimales en minúsculas; `metersPerPixel` a 6
 *   decimales y siempre mayor que cero.
 * - Validar dos veces el mismo documento devuelve exactamente el mismo valor.
 *
 * Límites del ADR 0038 y D-062: 6 capas, 5.000 trazos, 10.000 sellos, 20.000
 * operaciones totales, 4.096 puntos por operación y 8 MiB de JSON compacto. Los
 * excesos devuelven un error tipado; nunca se recorta contenido en silencio.
 */
import { z } from 'zod';

/** Identificador del formato del documento v4. */
export const MAP_DOCUMENT_V4_FORMAT = 'world-craft-map' as const;

/** Versión del documento v4. Solo se acepta esta versión en la API v4. */
export const MAP_DOCUMENT_V4_VERSION = 4 as const;

/**
 * Capas canónicas de abajo arriba.
 *
 * Es el orden por defecto y el conjunto admitido; un documento puede guardar
 * cualquier permutación de estas seis IDs (sin duplicar ni omitir) para
 * recordar el orden Z elegido por el usuario.
 */
export const MAP_DOCUMENT_V4_LAYER_IDS = [
  'terrain',
  'water',
  'relief',
  'vegetation',
  'routes',
  'annotations',
] as const;

/** Identificador de una capa canónica. */
export type MapV4LayerId = (typeof MAP_DOCUMENT_V4_LAYER_IDS)[number];

/** Tipos de operación admitidos. */
export const MAP_DOCUMENT_V4_OPERATION_KINDS = [
  'brush',
  'stamp',
  'path',
  'label',
] as const;

/** Tipo de operación del documento. */
export type MapV4OperationKind =
  (typeof MAP_DOCUMENT_V4_OPERATION_KINDS)[number];

/** Sellos procedurales admitidos. */
export const MAP_DOCUMENT_V4_STAMP_KINDS = ['forest', 'mountain'] as const;

/** Tipo de sello procedural. */
export type MapV4StampKind = (typeof MAP_DOCUMENT_V4_STAMP_KINDS)[number];

/** Jerarquías de camino admitidas. */
export const MAP_DOCUMENT_V4_PATH_RANKS = ['primary', 'secondary'] as const;

/** Jerarquía de un camino. */
export type MapV4PathRank = (typeof MAP_DOCUMENT_V4_PATH_RANKS)[number];

/** Papeles de una anotación editable. */
export const MAP_DOCUMENT_V4_LABEL_ROLES = ['label', 'icon'] as const;

/** Papel de una anotación editable. */
export type MapV4LabelRole = (typeof MAP_DOCUMENT_V4_LABEL_ROLES)[number];

/** Fondo neutro por defecto del lienzo (contenido, no token de tema). */
export const MAP_DOCUMENT_V4_BACKGROUND_COLOR = '#fbfaf7' as const;

/**
 * Límites duros del canvas, compartidos por main, worker y renderer.
 *
 * El ancho y el alto son enteros dentro de este rango; el máximo mantiene el
 * coste de los buffers de raster del renderer acotado.
 */
export const MAP_DOCUMENT_V4_CANVAS_LIMITS = {
  minWidth: 256,
  maxWidth: 2_048,
  minHeight: 256,
  maxHeight: 2_048,
} as const;

/** Presets de canvas publicados; el primero es el valor por defecto. */
export const MAP_DOCUMENT_V4_CANVAS_PRESETS = [
  {
    id: '2048x1152',
    width: 2_048,
    height: 1_152,
    background: MAP_DOCUMENT_V4_BACKGROUND_COLOR,
  },
  {
    id: '1024x576',
    width: 1_024,
    height: 576,
    background: MAP_DOCUMENT_V4_BACKGROUND_COLOR,
  },
  {
    id: '1024x1024',
    width: 1_024,
    height: 1_024,
    background: MAP_DOCUMENT_V4_BACKGROUND_COLOR,
  },
] as const;

/** Preset por defecto (2048×1152). */
export const MAP_DOCUMENT_V4_CANVAS_PRESET = MAP_DOCUMENT_V4_CANVAS_PRESETS[0];

/** Identificador de un preset publicado. */
export type MapV4CanvasPresetId =
  (typeof MAP_DOCUMENT_V4_CANVAS_PRESETS)[number]['id'];

/** Preset publicado de canvas. */
export type MapV4CanvasPreset = (typeof MAP_DOCUMENT_V4_CANVAS_PRESETS)[number];

/** Indica si un valor es un identificador de preset publicado. */
export function isMapV4CanvasPresetId(
  value: unknown,
): value is MapV4CanvasPresetId {
  return (
    typeof value === 'string' &&
    MAP_DOCUMENT_V4_CANVAS_PRESETS.some((preset) => preset.id === value)
  );
}

/** Busca un preset publicado por identificador; `null` si no existe. */
export function findMapV4CanvasPreset(id: string): MapV4CanvasPreset | null {
  return (
    MAP_DOCUMENT_V4_CANVAS_PRESETS.find((preset) => preset.id === id) ?? null
  );
}

/** Bases iniciales admitidas al crear un mapa. */
export const MAP_DOCUMENT_V4_BASE_KINDS = ['land', 'sea'] as const;

/** Base inicial del mapa: todo tierra (por defecto) o todo mar. */
export type MapV4BaseKind = (typeof MAP_DOCUMENT_V4_BASE_KINDS)[number];

/**
 * Fondo de cada base inicial.
 *
 * La base se materializa como fondo y capas por defecto, nunca como
 * operaciones: el resto de la base vive en `createDefaultMapV4Layers`.
 */
export const MAP_DOCUMENT_V4_BASE_BACKGROUNDS: Readonly<
  Record<MapV4BaseKind, string>
> = Object.freeze({
  land: MAP_DOCUMENT_V4_BACKGROUND_COLOR,
  sea: '#c9dfea',
});

/** Indica si un valor es una base inicial admitida. */
export function isMapV4BaseKind(value: unknown): value is MapV4BaseKind {
  return (
    typeof value === 'string' &&
    (MAP_DOCUMENT_V4_BASE_KINDS as readonly string[]).includes(value)
  );
}

/** Límites duros del documento, compartidos por main, worker y renderer. */
export const MAP_DOCUMENT_V4_LIMITS = {
  maxLayers: 6,
  maxBrushOperations: 5_000,
  maxStampOperations: 10_000,
  maxOperations: 20_000,
  maxPointsPerOperation: 4_096,
  maxBytes: 8 * 1024 * 1024,
  /**
   * Techo del texto JSON de entrada, antes de parsear.
   *
   * Es mayor que `maxBytes` porque la serialización legible (2 espacios) de un
   * documento compacto válido pesa varias veces más; 64 MiB dan margen de sobra
   * sin aceptar textos desmedidos. El límite real del documento sigue siendo
   * `maxBytes` sobre el JSON compacto ya normalizado.
   */
  maxInputBytes: 64 * 1024 * 1024,
  maxTextLength: 240,
  maxIdLength: 64,
} as const;

/** Decimales a los que se normalizan coordenadas y medidas. */
export const MAP_DOCUMENT_V4_COORDINATE_DECIMALS = 3;

/** Decimales a los que se normaliza la rotación. */
export const MAP_DOCUMENT_V4_ROTATION_DECIMALS = 6;

/** Decimales a los que se normaliza la escala del canvas. */
export const MAP_DOCUMENT_V4_SCALE_DECIMALS = 6;

/** Patrón de IDs opacos de operaciones. */
export const MAP_DOCUMENT_V4_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Punto en coordenadas del documento (píxeles, origen arriba a la izquierda). */
export interface MapV4Point {
  readonly x: number;
  readonly y: number;
}

/** Canvas validado del documento v4. */
export interface MapV4Canvas {
  /** Entero entre los límites compartidos del canvas. */
  readonly width: number;
  /** Entero entre los límites compartidos del canvas. */
  readonly height: number;
  /** Fondo opaco `#rrggbb` en minúsculas. */
  readonly background: string;
  /** Metros por píxel, finito, mayor que cero y con 6 decimales. */
  readonly metersPerPixel: number;
}

/** Capa canónica del documento. */
export interface MapV4Layer {
  readonly id: MapV4LayerId;
  readonly visible: boolean;
  readonly locked: boolean;
  /** Opacidad de la capa entre 0 y 1, con 3 decimales. */
  readonly opacity: number;
}

interface MapV4OperationBase {
  readonly id: string;
  readonly layerId: MapV4LayerId;
  /** Semilla determinista de 32 bits. */
  readonly seed: number;
}

/** Trazo libre de terreno o agua. */
export interface MapV4BrushOperation extends MapV4OperationBase {
  readonly kind: 'brush';
  readonly layerId: 'terrain' | 'water';
  readonly points: readonly MapV4Point[];
  readonly size: number;
  readonly opacity: number;
  readonly roughness: number;
  readonly density: number;
  readonly color: string;
  readonly variant: number;
}

/** Sello de bosque o montaña. */
export interface MapV4StampOperation extends MapV4OperationBase {
  readonly kind: 'stamp';
  readonly layerId: 'relief' | 'vegetation';
  readonly stamp: MapV4StampKind;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  /** Rotación normalizada dentro de `[0, 2π)` con 6 decimales. */
  readonly rotation: number;
  readonly variant: number;
}

/** Camino primario o secundario. */
export interface MapV4PathOperation extends MapV4OperationBase {
  readonly kind: 'path';
  readonly layerId: 'routes';
  readonly points: readonly MapV4Point[];
  readonly width: number;
  readonly color: string;
  readonly rank: MapV4PathRank;
}

/** Etiqueta o icono editable sobre el raster. */
export interface MapV4LabelOperation extends MapV4OperationBase {
  readonly kind: 'label';
  readonly layerId: 'annotations';
  /** Texto plano normalizado; nunca es HTML. */
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly color: string;
  readonly role: MapV4LabelRole;
  /** Color del halo en `#rrggbb`, o `null` si no lleva halo. */
  readonly halo: string | null;
}

/** Operación determinista del documento. */
export type MapV4Operation =
  | MapV4BrushOperation
  | MapV4StampOperation
  | MapV4PathOperation
  | MapV4LabelOperation;

/** Documento de mapa v4 validado. */
export interface MapDocumentV4 {
  readonly format: typeof MAP_DOCUMENT_V4_FORMAT;
  readonly version: typeof MAP_DOCUMENT_V4_VERSION;
  readonly canvas: MapV4Canvas;
  readonly layers: readonly MapV4Layer[];
  readonly operations: readonly MapV4Operation[];
}

/**
 * Ajustes admitidos al crear un documento vacío.
 *
 * El canvas permite elegir tamaño dentro de los límites compartidos, fondo y
 * escala; sin tamaño explícito se usa el preset por defecto 2048×1152.
 */
export interface MapDocumentV4Overrides {
  readonly canvas?: Partial<
    Pick<MapV4Canvas, 'width' | 'height' | 'background' | 'metersPerPixel'>
  >;
  /** Base inicial: decide el fondo y el orden inicial de capas. */
  readonly base?: MapV4BaseKind;
  readonly layers?: readonly MapV4Layer[];
  readonly operations?: readonly MapV4Operation[];
}

/** Códigos estables de rechazo del documento v4. */
export type MapDocumentV4ErrorCode =
  | 'MAP_DOCUMENT_V4_INVALID'
  | 'MAP_DOCUMENT_V4_INVALID_JSON'
  | 'MAP_DOCUMENT_V4_TOO_LARGE'
  | 'MAP_DOCUMENT_V4_UNSUPPORTED_VERSION'
  | 'MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS'
  | 'MAP_DOCUMENT_V4_TOO_MANY_OPERATIONS'
  | 'MAP_DOCUMENT_V4_TOO_MANY_STROKES'
  | 'MAP_DOCUMENT_V4_TOO_MANY_STAMPS';

/** Error tipado de validación con la ruta opcional del campo afectado. */
export interface MapDocumentV4Error {
  readonly code: MapDocumentV4ErrorCode;
  readonly path?: string;
}

/** Resultado tipado de una validación de documento v4. */
export type MapDocumentV4Result =
  | { readonly ok: true; readonly document: MapDocumentV4 }
  | { readonly ok: false; readonly error: MapDocumentV4Error };

const encoder = new TextEncoder();

const TWO_PI = Math.PI * 2;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/**
 * Redondea a un número fijo de decimales.
 *
 * El producto por el factor puede desbordar a `Infinity` con valores finitos
 * enormes. Los campos acotados no llegan a ese extremo; la escala, que no tiene
 * tope superior, vuelve a comprobar la finitud después del transform para no
 * serializar `null`.
 */
function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;

  // `-0` no aporta nada y complica las comparaciones de round-trip.
  return rounded === 0 ? 0 : rounded;
}

const roundCoordinate = (value: number): number =>
  roundTo(value, MAP_DOCUMENT_V4_COORDINATE_DECIMALS);

/**
 * Normaliza una rotación a `[0, 2π)` y la redondea a 6 decimales.
 *
 * El redondeo nunca devuelve `2π`: si el valor redondeado alcanza el límite se
 * envuelve a `0`, de modo que la operación es idempotente.
 */
export function normalizeMapV4Rotation(value: number): number {
  const wrapped = ((value % TWO_PI) + TWO_PI) % TWO_PI;
  const rounded = roundTo(wrapped, MAP_DOCUMENT_V4_ROTATION_DECIMALS);

  return rounded >= TWO_PI ? 0 : rounded;
}

/**
 * Normaliza el texto de una etiqueta v4.
 *
 * Los caracteres de control, los tabuladores y los saltos de línea se
 * convierten en un espacio; después se colapsan los espacios y se recorta.
 * Nunca se interpreta como HTML: el render debe escapar o usar `textContent`.
 */
export function normalizeMapV4Text(raw: string): string {
  return raw.replace(/[\p{Cc}\s]+/gu, ' ').trim();
}

const idSchema = z
  .string()
  .min(1)
  .max(MAP_DOCUMENT_V4_LIMITS.maxIdLength)
  .regex(MAP_DOCUMENT_V4_ID_PATTERN);

const seedSchema = z.number().int().min(0).max(0xffff_ffff);

const variantSchema = z.number().int().min(0).max(7);

const colorSchema = z
  .string()
  .regex(HEX_COLOR_PATTERN)
  .transform((value) => value.toLowerCase());

const unitSchema = z.number().finite().min(0).max(1).transform(roundCoordinate);

const measureSchema = (min: number, max: number) =>
  z.number().finite().min(min).max(max).transform(roundCoordinate);

const xSchema = z
  .number()
  .finite()
  .min(0)
  .max(MAP_DOCUMENT_V4_CANVAS_LIMITS.maxWidth)
  .transform(roundCoordinate);

const ySchema = z
  .number()
  .finite()
  .min(0)
  .max(MAP_DOCUMENT_V4_CANVAS_LIMITS.maxHeight)
  .transform(roundCoordinate);

const pointSchema = z.strictObject({
  x: xSchema,
  y: ySchema,
});

const pointsSchema = z
  .array(pointSchema)
  .min(1)
  .max(MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation);

const rotationSchema = z.number().finite().transform(normalizeMapV4Rotation);

const metersPerPixelSchema = z
  .number()
  .finite()
  .positive()
  .transform((value) => roundTo(value, MAP_DOCUMENT_V4_SCALE_DECIMALS))
  .refine((value) => Number.isFinite(value) && value > 0, {
    message:
      'La escala debe ser finita, positiva y no desbordar al normalizarse.',
  });

const canvasDimensionSchema = (min: number, max: number) =>
  z.number().int().min(min).max(max);

const canvasSchema = z.strictObject({
  width: canvasDimensionSchema(
    MAP_DOCUMENT_V4_CANVAS_LIMITS.minWidth,
    MAP_DOCUMENT_V4_CANVAS_LIMITS.maxWidth,
  ),
  height: canvasDimensionSchema(
    MAP_DOCUMENT_V4_CANVAS_LIMITS.minHeight,
    MAP_DOCUMENT_V4_CANVAS_LIMITS.maxHeight,
  ),
  background: colorSchema,
  metersPerPixel: metersPerPixelSchema,
});

const layerSchema = z.strictObject({
  id: z.enum(MAP_DOCUMENT_V4_LAYER_IDS),
  visible: z.boolean(),
  locked: z.boolean(),
  opacity: unitSchema,
});

const brushOperationSchema = z.strictObject({
  kind: z.literal('brush'),
  id: idSchema,
  layerId: z.enum(['terrain', 'water']),
  seed: seedSchema,
  points: pointsSchema,
  size: measureSchema(0.5, 1_024),
  opacity: unitSchema,
  roughness: unitSchema,
  density: z.number().finite().min(0.1).max(1).transform(roundCoordinate),
  color: colorSchema,
  variant: variantSchema,
});

const stampOperationSchema = z.strictObject({
  kind: z.literal('stamp'),
  id: idSchema,
  layerId: z.enum(['relief', 'vegetation']),
  seed: seedSchema,
  stamp: z.enum(MAP_DOCUMENT_V4_STAMP_KINDS),
  x: xSchema,
  y: ySchema,
  size: measureSchema(1, 4_096),
  rotation: rotationSchema,
  variant: variantSchema,
});

const pathOperationSchema = z.strictObject({
  kind: z.literal('path'),
  id: idSchema,
  layerId: z.literal('routes'),
  seed: seedSchema,
  points: pointsSchema,
  width: measureSchema(0.5, 512),
  color: colorSchema,
  rank: z.enum(MAP_DOCUMENT_V4_PATH_RANKS),
});

const labelOperationSchema = z.strictObject({
  kind: z.literal('label'),
  id: idSchema,
  layerId: z.literal('annotations'),
  seed: seedSchema,
  text: z
    .string()
    .transform(normalizeMapV4Text)
    .refine(
      (text) =>
        text.length >= 1 && text.length <= MAP_DOCUMENT_V4_LIMITS.maxTextLength,
      { message: 'El texto de la anotación no tiene una longitud admitida.' },
    ),
  x: xSchema,
  y: ySchema,
  size: measureSchema(1, 512),
  color: colorSchema,
  role: z.enum(MAP_DOCUMENT_V4_LABEL_ROLES),
  halo: colorSchema.nullable(),
});

const operationSchema = z.discriminatedUnion('kind', [
  brushOperationSchema,
  stampOperationSchema,
  pathOperationSchema,
  labelOperationSchema,
]);

interface MapV4RefinableDocument {
  readonly canvas: { readonly width: number; readonly height: number };
  readonly layers: readonly { readonly id: MapV4LayerId }[];
  readonly operations: readonly MapV4Operation[];
}

/** Ruta relativa de la primera coordenada de una operación fuera del canvas. */
type MapV4OperationFieldPath = readonly (string | number)[];

/**
 * Primera coordenada de la operación que cae fuera del canvas, si la hay.
 *
 * El esquema ya acota cada coordenada contra los límites globales y la
 * normaliza; aquí solo se comprueba el tamaño real del documento, que puede ser
 * menor que el máximo compartido.
 */
function firstMapV4CoordinateOutsideCanvas(
  operation: MapV4Operation,
  canvas: { readonly width: number; readonly height: number },
): MapV4OperationFieldPath | null {
  switch (operation.kind) {
    case 'brush':
    case 'path':
      for (const [index, point] of operation.points.entries()) {
        if (point.x > canvas.width) {
          return ['points', index, 'x'];
        }

        if (point.y > canvas.height) {
          return ['points', index, 'y'];
        }
      }

      return null;
    case 'stamp':
    case 'label':
      if (operation.x > canvas.width) {
        return ['x'];
      }

      if (operation.y > canvas.height) {
        return ['y'];
      }

      return null;
  }
}

function mapV4LayerIdOf(layer: unknown): unknown {
  return typeof layer === 'object' && layer !== null && 'id' in layer
    ? (layer as { readonly id: unknown }).id
    : undefined;
}

/**
 * Devuelve el índice de la primera capa cuyo identificador ya había aparecido,
 * o `null` si todas son únicas. Tolera elementos que no son objetos.
 */
export function findRepeatedMapV4LayerIdIndex(
  layers: readonly unknown[],
): number | null {
  if (!Array.isArray(layers)) {
    return null;
  }

  const seen = new Set<unknown>();

  for (const [index, layer] of layers.entries()) {
    const id = mapV4LayerIdOf(layer);

    if (seen.has(id)) {
      return index;
    }

    seen.add(id);
  }

  return null;
}

/**
 * Indica si las capas son exactamente las seis IDs canónicas, en cualquier
 * orden, sin duplicar ni omitir ninguna.
 *
 * Tolera elementos que no son objetos. La usan las pruebas de compatibilidad;
 * el refinamiento usa `findRepeatedMapV4LayerIdIndex` para señalar la ruta
 * exacta del duplicado.
 */
export function isMapV4LayerPermutation(layers: readonly unknown[]): boolean {
  if (
    !Array.isArray(layers) ||
    layers.length !== MAP_DOCUMENT_V4_LAYER_IDS.length
  ) {
    return false;
  }

  const canonical: readonly unknown[] = MAP_DOCUMENT_V4_LAYER_IDS;

  for (const layer of layers) {
    if (!canonical.includes(mapV4LayerIdOf(layer))) {
      return false;
    }
  }

  return findRepeatedMapV4LayerIdIndex(layers) === null;
}

/** Indica si la capa de una operación corresponde a su tipo. */
function isOperationLayerCompatible(operation: MapV4Operation): boolean {
  switch (operation.kind) {
    case 'brush':
      return operation.layerId === 'terrain' || operation.layerId === 'water';
    case 'stamp':
      return operation.stamp === 'forest'
        ? operation.layerId === 'vegetation'
        : operation.layerId === 'relief';
    case 'path':
      return operation.layerId === 'routes';
    case 'label':
      return operation.layerId === 'annotations';
  }
}

function refineMapDocumentV4(
  document: MapV4RefinableDocument,
  context: z.RefinementCtx,
): void {
  const repeatedLayerIndex = findRepeatedMapV4LayerIdIndex(document.layers);

  if (repeatedLayerIndex !== null) {
    context.addIssue({
      code: 'custom',
      message: 'El documento repite el identificador de una capa.',
      path: ['layers', repeatedLayerIndex, 'id'],
    });
  }

  const seenIds = new Set<string>();

  for (const [index, operation] of document.operations.entries()) {
    if (seenIds.has(operation.id)) {
      context.addIssue({
        code: 'custom',
        message: 'El documento repite el identificador de una operación.',
        path: ['operations', index, 'id'],
      });
    }

    seenIds.add(operation.id);

    if (!isOperationLayerCompatible(operation)) {
      context.addIssue({
        code: 'custom',
        message: 'La capa no corresponde al tipo de operación.',
        path: ['operations', index, 'layerId'],
      });
    }

    const outsideCanvas = firstMapV4CoordinateOutsideCanvas(
      operation,
      document.canvas,
    );

    if (outsideCanvas !== null) {
      context.addIssue({
        code: 'custom',
        message: 'La operación queda fuera del canvas.',
        path: ['operations', index, ...outsideCanvas],
      });
    }
  }
}

/** Esquema estricto del documento v4; es la puerta de escritura. */
export const mapDocumentV4Schema = z
  .strictObject({
    format: z.literal(MAP_DOCUMENT_V4_FORMAT),
    version: z.literal(MAP_DOCUMENT_V4_VERSION),
    canvas: canvasSchema,
    layers: z.array(layerSchema).length(MAP_DOCUMENT_V4_LIMITS.maxLayers),
    operations: z
      .array(operationSchema)
      .max(MAP_DOCUMENT_V4_LIMITS.maxOperations),
  })
  .superRefine(refineMapDocumentV4);

/**
 * Capas por defecto de un mapa v4 recién creado.
 *
 * La base decide el orden inicial de las dos primeras capas: en tierra el agua
 * se dibuja sobre el terreno (ríos y lagos visibles) y en mar el terreno se
 * dibuja sobre el agua (islas visibles). El resto conserva el orden canónico.
 */
export function createDefaultMapV4Layers(
  base: MapV4BaseKind = 'land',
): readonly MapV4Layer[] {
  const ids: readonly MapV4LayerId[] =
    base === 'sea'
      ? ['water', 'terrain', ...MAP_DOCUMENT_V4_LAYER_IDS.slice(2)]
      : MAP_DOCUMENT_V4_LAYER_IDS;

  return ids.map((id) => ({
    id,
    visible: true,
    locked: false,
    opacity: 1,
  }));
}

/**
 * Documento vacío v4 con el canvas por defecto (2048×1152) y las seis capas
 * canónicas.
 *
 * La escala por defecto es `1` metro por píxel hasta que el usuario la ajuste.
 * La base inicial elige el fondo y el orden inicial de capas; los overrides
 * explícitos de canvas y capas tienen prioridad.
 */
export function createEmptyMapDocumentV4(
  overrides: MapDocumentV4Overrides = {},
): MapDocumentV4 {
  const canvas = overrides.canvas ?? {};
  const base = overrides.base ?? 'land';

  return {
    format: MAP_DOCUMENT_V4_FORMAT,
    version: MAP_DOCUMENT_V4_VERSION,
    canvas: {
      width: canvas.width ?? MAP_DOCUMENT_V4_CANVAS_PRESET.width,
      height: canvas.height ?? MAP_DOCUMENT_V4_CANVAS_PRESET.height,
      background: canvas.background ?? MAP_DOCUMENT_V4_BASE_BACKGROUNDS[base],
      metersPerPixel: canvas.metersPerPixel ?? 1,
    },
    layers: overrides.layers ?? createDefaultMapV4Layers(base),
    operations: overrides.operations ?? [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Comprueba la capa declarada de una operación en bruto.
 *
 * Devuelve `false` si la capa no es de texto o si el tipo no la restringe; en
 * ese caso Zod produce el error con su propia ruta.
 */
function rawOperationLayerMismatch(
  operation: Record<string, unknown>,
): boolean {
  const kind = operation['kind'];
  const layerId = operation['layerId'];

  if (typeof layerId !== 'string') {
    return false;
  }

  switch (kind) {
    case 'brush':
      return layerId !== 'terrain' && layerId !== 'water';
    case 'stamp': {
      const stamp = operation['stamp'];

      if (stamp === 'forest') {
        return layerId !== 'vegetation';
      }

      if (stamp === 'mountain') {
        return layerId !== 'relief';
      }

      return false;
    }
    case 'path':
      return layerId !== 'routes';
    case 'label':
      return layerId !== 'annotations';
    default:
      return false;
  }
}

interface MapDocumentV4PreflightError {
  readonly code: MapDocumentV4ErrorCode;
  readonly path?: string;
}

/**
 * Indica si un número es una dimensión de canvas admitida.
 *
 * Entero, finito y dentro del rango compartido; los decimales se rechazan igual
 * que los valores fuera de rango.
 */
function isMapV4CanvasDimension(
  value: number,
  min: number,
  max: number,
): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

/**
 * Comprobaciones baratas antes de Zod.
 *
 * Detecta versiones futuras, canvas no soportados, operaciones incompatibles y
 * excesos de operaciones sin asignar el documento completo. Es la primera
 * barrera para un JSON enorme o mal formado.
 */
function preflightMapDocumentV4(
  value: unknown,
): MapDocumentV4PreflightError | null {
  if (!isRecord(value)) {
    return null;
  }

  const version = value['version'];

  if (
    typeof version === 'number' &&
    Number.isInteger(version) &&
    version >= MAP_DOCUMENT_V4_VERSION + 1
  ) {
    return {
      code: 'MAP_DOCUMENT_V4_UNSUPPORTED_VERSION',
      path: 'version',
    };
  }

  const canvas = value['canvas'];

  if (isRecord(canvas)) {
    const width = canvas['width'];
    const height = canvas['height'];
    const limits = MAP_DOCUMENT_V4_CANVAS_LIMITS;

    if (
      typeof width === 'number' &&
      Number.isFinite(width) &&
      !isMapV4CanvasDimension(width, limits.minWidth, limits.maxWidth)
    ) {
      return {
        code: 'MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS',
        path: 'canvas.width',
      };
    }

    if (
      typeof height === 'number' &&
      Number.isFinite(height) &&
      !isMapV4CanvasDimension(height, limits.minHeight, limits.maxHeight)
    ) {
      return {
        code: 'MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS',
        path: 'canvas.height',
      };
    }
  }

  const operations = value['operations'];

  if (Array.isArray(operations)) {
    if (operations.length > MAP_DOCUMENT_V4_LIMITS.maxOperations) {
      return {
        code: 'MAP_DOCUMENT_V4_TOO_MANY_OPERATIONS',
        path: 'operations',
      };
    }

    let brushCount = 0;
    let stampCount = 0;

    for (const [index, operation] of operations.entries()) {
      if (!isRecord(operation)) {
        continue;
      }

      const kind = operation['kind'];

      if (kind === 'brush') {
        brushCount += 1;

        if (brushCount > MAP_DOCUMENT_V4_LIMITS.maxBrushOperations) {
          return {
            code: 'MAP_DOCUMENT_V4_TOO_MANY_STROKES',
            path: 'operations',
          };
        }
      } else if (kind === 'stamp') {
        stampCount += 1;

        if (stampCount > MAP_DOCUMENT_V4_LIMITS.maxStampOperations) {
          return {
            code: 'MAP_DOCUMENT_V4_TOO_MANY_STAMPS',
            path: 'operations',
          };
        }
      }

      if (rawOperationLayerMismatch(operation)) {
        return {
          code: 'MAP_DOCUMENT_V4_INVALID',
          path: `operations[${index}].layerId`,
        };
      }
    }
  }

  return null;
}

function formatMapV4IssuePath(
  path: readonly PropertyKey[],
): string | undefined {
  if (path.length === 0) {
    return undefined;
  }

  let formatted = '';

  for (const segment of path) {
    if (typeof segment === 'number') {
      formatted += `[${segment}]`;
      continue;
    }

    const text = String(segment);
    formatted += formatted === '' ? text : `.${text}`;
  }

  return formatted;
}

function failMapDocumentV4(
  code: MapDocumentV4ErrorCode,
  path?: string,
): MapDocumentV4Result {
  return path === undefined
    ? { ok: false, error: { code } }
    : { ok: false, error: { code, path } };
}

/**
 * Valida un documento v4 ya deserializado para **escritura**.
 *
 * Solo acepta v4; una versión 3 o anterior devuelve
 * `MAP_DOCUMENT_V4_INVALID` y una versión 5 o superior
 * `MAP_DOCUMENT_V4_UNSUPPORTED_VERSION`. Devuelve códigos estables y nunca
 * lanza por datos del usuario. El tamaño se comprueba sobre el JSON compacto
 * ya normalizado.
 */
export function validateMapDocumentV4(value: unknown): MapDocumentV4Result {
  const preflight = preflightMapDocumentV4(value);

  if (preflight !== null) {
    return failMapDocumentV4(preflight.code, preflight.path);
  }

  let parsed;

  try {
    parsed = mapDocumentV4Schema.safeParse(value);
  } catch {
    return failMapDocumentV4('MAP_DOCUMENT_V4_INVALID');
  }

  if (!parsed.success) {
    const issue = parsed.error.issues[0];

    return failMapDocumentV4(
      'MAP_DOCUMENT_V4_INVALID',
      issue === undefined ? undefined : formatMapV4IssuePath(issue.path),
    );
  }

  if (
    byteLength(serializeMapDocumentV4Compact(parsed.data)) >
    MAP_DOCUMENT_V4_LIMITS.maxBytes
  ) {
    return failMapDocumentV4('MAP_DOCUMENT_V4_TOO_LARGE');
  }

  return { ok: true, document: parsed.data };
}

/**
 * Valida y normaliza un documento v4 ya deserializado.
 *
 * Es un sinónimo de `validateMapDocumentV4` para la API de lectura de la
 * rebanada 2: devuelve siempre v4 y nunca migra versiones anteriores.
 */
export function parseMapDocumentV4(value: unknown): MapDocumentV4Result {
  return validateMapDocumentV4(value);
}

/**
 * Valida un documento v4 desde JSON.
 *
 * El texto crudo se acota con `maxInputBytes`, que cubre la serialización
 * legible de un documento compacto válido; tras parsear, la validación mide el
 * compacto normalizado contra `maxBytes`. Un JSON mal formado devuelve
 * `MAP_DOCUMENT_V4_INVALID_JSON`; un valor que no es un objeto v4 devuelve
 * `MAP_DOCUMENT_V4_INVALID`.
 */
export function parseMapDocumentV4Json(text: string): MapDocumentV4Result {
  if (typeof text !== 'string') {
    return failMapDocumentV4('MAP_DOCUMENT_V4_INVALID');
  }

  if (byteLength(text) > MAP_DOCUMENT_V4_LIMITS.maxInputBytes) {
    return failMapDocumentV4('MAP_DOCUMENT_V4_TOO_LARGE');
  }

  let value: unknown;

  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return failMapDocumentV4('MAP_DOCUMENT_V4_INVALID_JSON');
  }

  return parseMapDocumentV4(value);
}

/** Serializa un documento v4 con formato estable e inspeccionable. */
export function serializeMapDocumentV4(document: MapDocumentV4): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

/** Serializa sin indentación para medir el tamaño mínimo real. */
export function serializeMapDocumentV4Compact(document: MapDocumentV4): string {
  return JSON.stringify(document);
}

/** Cuenta bytes UTF-8 sin depender de Node. */
export function byteLength(text: string): number {
  return encoder.encode(text).byteLength;
}

/**
 * Lee la versión del documento sin validar el resto.
 *
 * Devuelve `1`, `2`, `3` o `4` para un documento conocido y `null` para
 * cualquier otro valor; la rebanada 2 lo usa para distinguir v3 de v4 antes de
 * elegir el validador.
 */
export function readMapDocumentVersion(value: unknown): 1 | 2 | 3 | 4 | null {
  if (!isRecord(value)) {
    return null;
  }

  const version = value['version'];

  if (version === 1 || version === 2 || version === 3 || version === 4) {
    return version;
  }

  return null;
}
