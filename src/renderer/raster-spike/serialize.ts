/**
 * Serialización y validación del documento de laboratorio.
 *
 * - JSON compacto en UTF-8 con bytes reales (no estimaciones).
 * - Parser estricto sin dependencias: rechaza tamaños desconocidos, capas
 *   incompletas, operaciones incompatibles, coordenadas fuera del documento,
 *   campos desconocidos (incluido un `bbox` colado) y colores no válidos.
 * - SVG con `<text>` escapado e `<image>` limitado a data URLs PNG o WebP
 *   locales; sin HTML, sin DOCTYPE y sin recursos remotos.
 */
import {
  RASTER_DOCUMENT_LIMITS,
  RASTER_DOCUMENT_SCHEMA,
  RASTER_DOCUMENT_VERSION,
  RASTER_LAYER_IDS,
  isRasterDocumentSize,
  isRasterLayerId,
  type RasterBrushOperation,
  type RasterDocument,
  type RasterLabelOperation,
  type RasterLayer,
  type RasterLayerId,
  type RasterOperation,
  type RasterPathOperation,
  type RasterPoint,
  type RasterStampKind,
  type RasterStampOperation,
} from './contracts';
import {
  RASTER_BACKGROUND_COLOR,
  RASTER_LABEL_FONT_FAMILY,
  labelHaloWidth,
} from './paint';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

/** Problema de validación con la ruta del campo afectado. */
export interface RasterValidationIssue {
  readonly path: string;
  readonly message: string;
}

/** Resultado del parser estricto. */
export type RasterDocumentParseResult =
  | { readonly ok: true; readonly document: RasterDocument }
  | { readonly ok: false; readonly issues: readonly RasterValidationIssue[] };

/** Texto JSON compacto del documento. */
export function serializeDocumentText(document: RasterDocument): string {
  return JSON.stringify(document);
}

/** Bytes UTF-8 reales del documento compacto. */
export function serializeDocument(document: RasterDocument): Uint8Array {
  return encoder.encode(serializeDocumentText(document));
}

/** Longitud UTF-8 del documento sin conservar el buffer. */
export function documentByteLength(document: RasterDocument): number {
  return serializeDocument(document).byteLength;
}

class Validator {
  readonly issues: RasterValidationIssue[] = [];

  add(path: string, message: string): void {
    this.issues.push({ path, message });
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readObject(
  value: unknown,
  path: string,
  allowedKeys: readonly string[],
  validator: Validator,
): Readonly<Record<string, unknown>> | null {
  if (!isRecord(value)) {
    validator.add(path, 'Debe ser un objeto.');
    return null;
  }

  for (const key of Object.keys(value)) {
    if (!allowedKeys.includes(key)) {
      validator.add(`${path}.${key}`, 'Campo desconocido.');
    }
  }

  return value;
}

function readString(
  record: Readonly<Record<string, unknown>>,
  key: string,
  path: string,
  validator: Validator,
  options: {
    readonly minLength: number;
    readonly maxLength: number;
    readonly pattern?: RegExp;
  },
): string | null {
  const value = record[key];

  if (typeof value !== 'string') {
    validator.add(`${path}.${key}`, 'Debe ser una cadena.');
    return null;
  }

  if (value.length < options.minLength || value.length > options.maxLength) {
    validator.add(
      `${path}.${key}`,
      `Longitud fuera del rango ${options.minLength}..${options.maxLength}.`,
    );
    return null;
  }

  if (options.pattern !== undefined && !options.pattern.test(value)) {
    validator.add(`${path}.${key}`, 'Formato no válido.');
    return null;
  }

  return value;
}

function readFiniteNumber(
  record: Readonly<Record<string, unknown>>,
  key: string,
  path: string,
  validator: Validator,
  min: number,
  max: number,
): number | null {
  const value = record[key];

  if (typeof value !== 'number' || !Number.isFinite(value)) {
    validator.add(`${path}.${key}`, 'Debe ser un número finito.');
    return null;
  }

  if (value < min || value > max) {
    validator.add(`${path}.${key}`, `Fuera del rango ${min}..${max}.`);
    return null;
  }

  return value;
}

function readInteger(
  record: Readonly<Record<string, unknown>>,
  key: string,
  path: string,
  validator: Validator,
  min: number,
  max: number,
): number | null {
  const value = readFiniteNumber(record, key, path, validator, min, max);

  if (value === null) {
    return null;
  }

  if (!Number.isInteger(value)) {
    validator.add(`${path}.${key}`, 'Debe ser un entero.');
    return null;
  }

  return value;
}

function readBoolean(
  record: Readonly<Record<string, unknown>>,
  key: string,
  path: string,
  validator: Validator,
): boolean | null {
  const value = record[key];

  if (typeof value !== 'boolean') {
    validator.add(`${path}.${key}`, 'Debe ser un booleano.');
    return null;
  }

  return value;
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);

    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }

  return false;
}

function readColor(
  record: Readonly<Record<string, unknown>>,
  key: string,
  path: string,
  validator: Validator,
  allowEmpty = false,
): string | null {
  const value = record[key];

  if (typeof value !== 'string') {
    validator.add(`${path}.${key}`, 'Debe ser un color hexadecimal.');
    return null;
  }

  if (allowEmpty && value === '') {
    return value;
  }

  if (!HEX_COLOR.test(value)) {
    validator.add(`${path}.${key}`, 'Color hexadecimal #rrggbb no válido.');
    return null;
  }

  return value;
}

function readPoint(
  value: unknown,
  path: string,
  validator: Validator,
  width: number,
  height: number,
): RasterPoint | null {
  const record = readObject(value, path, ['x', 'y'], validator);

  if (record === null) {
    return null;
  }

  const x = readFiniteNumber(record, 'x', path, validator, 0, width);
  const y = readFiniteNumber(record, 'y', path, validator, 0, height);

  if (x === null || y === null) {
    return null;
  }

  return { x, y };
}

function readPoints(
  record: Readonly<Record<string, unknown>>,
  key: string,
  path: string,
  validator: Validator,
  width: number,
  height: number,
): readonly RasterPoint[] | null {
  const value = record[key];

  if (!Array.isArray(value)) {
    validator.add(`${path}.${key}`, 'Debe ser una lista de puntos.');
    return null;
  }

  if (
    value.length < 1 ||
    value.length > RASTER_DOCUMENT_LIMITS.maxPointsPerOperation
  ) {
    validator.add(
      `${path}.${key}`,
      `Número de puntos fuera del rango 1..${RASTER_DOCUMENT_LIMITS.maxPointsPerOperation}.`,
    );
    return null;
  }

  const points: RasterPoint[] = [];

  for (let index = 0; index < value.length; index += 1) {
    const point = readPoint(
      value[index],
      `${path}.${key}[${index}]`,
      validator,
      width,
      height,
    );

    if (point === null) {
      return null;
    }

    points.push(point);
  }

  return points;
}

function parseOperation(
  value: unknown,
  path: string,
  validator: Validator,
  width: number,
  height: number,
): RasterOperation | null {
  const preliminary = isRecord(value) ? value : null;

  if (preliminary === null) {
    validator.add(path, 'Debe ser un objeto.');
    return null;
  }

  const kind = preliminary['kind'];

  if (typeof kind !== 'string') {
    validator.add(`${path}.kind`, 'Tipo de operación no válido.');
    return null;
  }

  const baseKeys = ['kind', 'id', 'layerId', 'seed'] as const;
  const allowedByKind: Readonly<Record<string, readonly string[]>> = {
    brush: [
      ...baseKeys,
      'points',
      'size',
      'opacity',
      'roughness',
      'biomeColor',
    ],
    stamp: [...baseKeys, 'stamp', 'x', 'y', 'size', 'rotation', 'variant'],
    path: [...baseKeys, 'points', 'width', 'color', 'rank'],
    label: [...baseKeys, 'text', 'x', 'y', 'size', 'color', 'role', 'halo'],
  };
  const allowed = allowedByKind[kind];

  if (allowed === undefined) {
    validator.add(`${path}.kind`, 'Tipo de operación desconocido.');
    return null;
  }

  // Se vuelve a leer con la allowlist del tipo; así un `bbox` derivado o un
  // campo de otro tipo se rechazan en lugar de colarse en el documento.
  if (!isRecord(value)) {
    return null;
  }

  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      validator.add(`${path}.${key}`, 'Campo desconocido.');
    }
  }

  const record = value;
  const id = readString(record, 'id', path, validator, {
    minLength: 1,
    maxLength: RASTER_DOCUMENT_LIMITS.maxIdLength,
    pattern: ID_PATTERN,
  });
  const layerId = readString(record, 'layerId', path, validator, {
    minLength: 1,
    maxLength: 32,
    pattern: /^[a-z]+$/,
  });
  const seed = readInteger(record, 'seed', path, validator, 0, 0xffff_ffff);

  if (
    id === null ||
    layerId === null ||
    seed === null ||
    !isRasterLayerId(layerId)
  ) {
    return null;
  }

  const base = { id, layerId, seed };

  switch (kind) {
    case 'brush': {
      const points = readPoints(
        record,
        'points',
        path,
        validator,
        width,
        height,
      );
      const size = readFiniteNumber(
        record,
        'size',
        path,
        validator,
        0.5,
        RASTER_DOCUMENT_LIMITS.maxBrushSize,
      );
      const opacity = readFiniteNumber(
        record,
        'opacity',
        path,
        validator,
        0,
        1,
      );
      const roughness = readFiniteNumber(
        record,
        'roughness',
        path,
        validator,
        0,
        1,
      );
      const biomeColor = readColor(record, 'biomeColor', path, validator);

      if (
        points === null ||
        size === null ||
        opacity === null ||
        roughness === null ||
        biomeColor === null ||
        (layerId !== 'terrain' && layerId !== 'water')
      ) {
        if (layerId !== 'terrain' && layerId !== 'water') {
          validator.add(
            `${path}.layerId`,
            'El pincel solo pinta en terreno o agua.',
          );
        }
        return null;
      }

      const operation: RasterBrushOperation = {
        kind: 'brush',
        ...base,
        layerId,
        points,
        size,
        opacity,
        roughness,
        biomeColor,
      };
      return operation;
    }
    case 'stamp': {
      const stamp = record['stamp'];

      if (stamp !== 'forest' && stamp !== 'mountain') {
        validator.add(`${path}.stamp`, 'Sello desconocido.');
        return null;
      }

      const x = readFiniteNumber(record, 'x', path, validator, 0, width);
      const y = readFiniteNumber(record, 'y', path, validator, 0, height);
      const size = readFiniteNumber(
        record,
        'size',
        path,
        validator,
        1,
        RASTER_DOCUMENT_LIMITS.maxStampSize,
      );
      const rotation = readFiniteNumber(
        record,
        'rotation',
        path,
        validator,
        -1_000_000,
        1_000_000,
      );
      const variant = readInteger(record, 'variant', path, validator, 0, 2);
      const expectedLayer = stamp === 'forest' ? 'vegetation' : 'relief';

      if (
        x === null ||
        y === null ||
        size === null ||
        rotation === null ||
        variant === null ||
        layerId !== expectedLayer
      ) {
        if (layerId !== expectedLayer) {
          validator.add(
            `${path}.layerId`,
            'La capa no corresponde al tipo de sello.',
          );
        }
        return null;
      }

      const operation: RasterStampOperation = {
        kind: 'stamp',
        ...base,
        layerId: stamp === 'forest' ? 'vegetation' : 'relief',
        stamp: stamp as RasterStampKind,
        x,
        y,
        size,
        rotation,
        variant,
      };
      return operation;
    }
    case 'path': {
      const points = readPoints(
        record,
        'points',
        path,
        validator,
        width,
        height,
      );
      const pathWidth = readFiniteNumber(
        record,
        'width',
        path,
        validator,
        0.5,
        RASTER_DOCUMENT_LIMITS.maxPathWidth,
      );
      const color = readColor(record, 'color', path, validator);
      const rank = record['rank'];

      if (rank !== 'primary' && rank !== 'secondary') {
        validator.add(`${path}.rank`, 'Jerarquía de camino desconocida.');
        return null;
      }

      if (
        points === null ||
        pathWidth === null ||
        color === null ||
        layerId !== 'routes'
      ) {
        if (layerId !== 'routes') {
          validator.add(`${path}.layerId`, 'El camino solo vive en rutas.');
        }
        return null;
      }

      const operation: RasterPathOperation = {
        kind: 'path',
        ...base,
        layerId,
        points,
        width: pathWidth,
        color,
        rank,
      };
      return operation;
    }
    case 'label': {
      const text = readString(record, 'text', path, validator, {
        minLength: 1,
        maxLength: RASTER_DOCUMENT_LIMITS.maxTextLength,
      });

      if (text === null || hasControlCharacters(text)) {
        if (text !== null) {
          validator.add(
            `${path}.text`,
            'El texto contiene caracteres de control.',
          );
        }
        return null;
      }

      const x = readFiniteNumber(record, 'x', path, validator, 0, width);
      const y = readFiniteNumber(record, 'y', path, validator, 0, height);
      const size = readFiniteNumber(
        record,
        'size',
        path,
        validator,
        1,
        RASTER_DOCUMENT_LIMITS.maxLabelSize,
      );
      const color = readColor(record, 'color', path, validator);
      const role = record['role'];
      const halo = readColor(record, 'halo', path, validator, true);

      if (role !== 'label' && role !== 'icon') {
        validator.add(`${path}.role`, 'Papel de anotación desconocido.');
        return null;
      }

      if (
        x === null ||
        y === null ||
        size === null ||
        color === null ||
        halo === null ||
        layerId !== 'annotations'
      ) {
        if (layerId !== 'annotations') {
          validator.add(
            `${path}.layerId`,
            'La etiqueta solo vive en anotaciones.',
          );
        }
        return null;
      }

      const operation: RasterLabelOperation = {
        kind: 'label',
        ...base,
        layerId,
        text,
        x,
        y,
        size,
        color,
        role,
        halo,
      };
      return operation;
    }
    default:
      return null;
  }
}

function parseLayer(
  value: unknown,
  index: number,
  validator: Validator,
): RasterLayer | null {
  const path = `$.layers[${index}]`;
  const record = readObject(
    value,
    path,
    ['id', 'opacity', 'visible'],
    validator,
  );

  if (record === null) {
    return null;
  }

  const id = readString(record, 'id', path, validator, {
    minLength: 1,
    maxLength: 32,
  });
  const opacity = readFiniteNumber(record, 'opacity', path, validator, 0, 1);
  const visible = readBoolean(record, 'visible', path, validator);
  const expected = RASTER_LAYER_IDS[index];

  if (id !== expected) {
    validator.add(`${path}.id`, `Se esperaba la capa ${String(expected)}.`);
    return null;
  }

  if (opacity === null || visible === null || !isRasterLayerId(id)) {
    return null;
  }

  return { id, opacity, visible };
}

function parseDocumentValue(
  value: unknown,
  validator: Validator,
): RasterDocument | null {
  const record = readObject(
    value,
    '$',
    [
      'schema',
      'version',
      'id',
      'name',
      'width',
      'height',
      'layers',
      'operations',
    ],
    validator,
  );

  if (record === null) {
    return null;
  }

  if (record['schema'] !== RASTER_DOCUMENT_SCHEMA) {
    validator.add('$.schema', 'Esquema no soportado.');
  }

  if (record['version'] !== RASTER_DOCUMENT_VERSION) {
    validator.add('$.version', 'Versión no soportada.');
  }

  const id = readString(record, 'id', '$', validator, {
    minLength: 1,
    maxLength: RASTER_DOCUMENT_LIMITS.maxIdLength,
    pattern: ID_PATTERN,
  });
  const name = readString(record, 'name', '$', validator, {
    minLength: 1,
    maxLength: RASTER_DOCUMENT_LIMITS.maxNameLength,
  });
  const width = readInteger(record, 'width', '$', validator, 1, 16_384);
  const height = readInteger(record, 'height', '$', validator, 1, 16_384);

  if (id === null || name === null || width === null || height === null) {
    return null;
  }

  if (hasControlCharacters(name)) {
    validator.add('$.name', 'El nombre contiene caracteres de control.');
  }

  if (!isRasterDocumentSize(width, height)) {
    validator.add('$.width', 'Tamaño de documento no admitido.');
  }

  const layersValue = record['layers'];

  if (!Array.isArray(layersValue) || layersValue.length !== 6) {
    validator.add('$.layers', 'Deben existir exactamente seis capas.');
    return null;
  }

  const layers: RasterLayer[] = [];

  for (let index = 0; index < layersValue.length; index += 1) {
    const layer = parseLayer(layersValue[index], index, validator);

    if (layer === null) {
      return null;
    }

    layers.push(layer);
  }

  const operationsValue = record['operations'];

  if (
    !Array.isArray(operationsValue) ||
    operationsValue.length > RASTER_DOCUMENT_LIMITS.maxOperations
  ) {
    validator.add(
      '$.operations',
      `La lista de operaciones supera ${RASTER_DOCUMENT_LIMITS.maxOperations}.`,
    );
    return null;
  }

  const operations: RasterOperation[] = [];
  const ids = new Set<string>();
  let operationFailure = false;

  for (let index = 0; index < operationsValue.length; index += 1) {
    const path = `$.operations[${index}]`;
    const operation = parseOperation(
      operationsValue[index],
      path,
      validator,
      width,
      height,
    );

    if (operation === null) {
      operationFailure = true;
      continue;
    }

    if (ids.has(operation.id)) {
      validator.add(`${path}.id`, 'Identificador de operación duplicado.');
      operationFailure = true;
      continue;
    }

    ids.add(operation.id);
    operations.push(operation);
  }

  if (operationFailure || validator.issues.length > 0) {
    return null;
  }

  return {
    schema: RASTER_DOCUMENT_SCHEMA,
    version: RASTER_DOCUMENT_VERSION,
    id,
    name,
    width,
    height,
    layers,
    operations,
  };
}

/** Decodifica y valida un documento; nunca lanza por datos del usuario. */
export function parseRasterDocument(
  input: string | Uint8Array,
): RasterDocumentParseResult {
  let text: string;

  try {
    text = typeof input === 'string' ? input : decoder.decode(input);
  } catch {
    return {
      ok: false,
      issues: [{ path: '$', message: 'El contenido no es UTF-8 válido.' }],
    };
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      ok: false,
      issues: [{ path: '$', message: 'El contenido no es JSON válido.' }],
    };
  }

  const validator = new Validator();
  const document = parseDocumentValue(parsed, validator);

  if (document === null || validator.issues.length > 0) {
    return { ok: false, issues: validator.issues };
  }

  return { ok: true, document };
}

/* -------------------------------------------------------------------------- */
/* SVG                                                                        */
/* -------------------------------------------------------------------------- */

const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
const WEBP_DATA_URL = /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/;

/** Comprueba que una URL es un PNG local en data URL (nunca remota). */
export function isPngDataUrl(value: string): boolean {
  return PNG_DATA_URL.test(value);
}

/** Comprueba que una URL es un WebP local en data URL (nunca remota). */
export function isWebpDataUrl(value: string): boolean {
  return WEBP_DATA_URL.test(value);
}

/** Comprueba que una URL es un raster local PNG o WebP (nunca remota). */
export function isRasterDataUrl(value: string): boolean {
  return isPngDataUrl(value) || isWebpDataUrl(value);
}

/** Escapa texto y atributos XML. */
export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function svgNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new Error('Número SVG no finito.');
  }

  return String(Math.round(value * 100) / 100);
}

/** Imagen raster de una capa para el SVG. */
export interface SvgLayerImage {
  readonly layerId: RasterLayerId;
  readonly dataUrl: string;
  readonly opacity?: number;
}

/** Opciones de construcción de un SVG del spike. */
export interface SvgBuildOptions {
  readonly width: number;
  readonly height: number;
  readonly images: readonly SvgLayerImage[];
  readonly labels: readonly RasterLabelOperation[];
  readonly title: string | null;
  readonly background: string | null;
}

function buildLabelElement(label: RasterLabelOperation): string {
  const halo =
    label.halo === ''
      ? ''
      : ` stroke="${escapeXml(label.halo)}" stroke-width="${svgNumber(
          labelHaloWidth(label.size),
        )}" stroke-linejoin="round" paint-order="stroke"`;

  return `<text x="${svgNumber(label.x)}" y="${svgNumber(label.y)}" font-size="${svgNumber(
    label.size,
  )}" font-family="${escapeXml(RASTER_LABEL_FONT_FAMILY)}" text-anchor="middle" dominant-baseline="middle" fill="${escapeXml(
    label.color,
  )}"${halo}>${escapeXml(label.text)}</text>`;
}

/**
 * Construye un SVG con las capas raster y las etiquetas editables.
 *
 * Los `<image>` solo admiten data URLs locales PNG o WebP; cualquier href
 * remoto o de otro MIME lanza un error de programación (los datos de usuario ya
 * se validan antes). No se emite DOCTYPE ni HTML.
 */
export function buildSvg(options: SvgBuildOptions): string {
  if (!(options.width > 0) || !(options.height > 0)) {
    throw new Error('El tamaño del SVG debe ser positivo.');
  }

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgNumber(
      options.width,
    )}" height="${svgNumber(options.height)}" viewBox="0 0 ${svgNumber(
      options.width,
    )} ${svgNumber(options.height)}">`,
  ];

  if (options.title !== null && options.title.trim() !== '') {
    parts.push(`<title>${escapeXml(options.title)}</title>`);
  }

  if (options.background !== null) {
    parts.push(
      `<rect x="0" y="0" width="${svgNumber(options.width)}" height="${svgNumber(
        options.height,
      )}" fill="${escapeXml(options.background)}"/>`,
    );
  }

  for (const image of options.images) {
    if (!isRasterDataUrl(image.dataUrl)) {
      throw new Error(
        'Solo se admiten imágenes raster locales PNG o WebP en data URL.',
      );
    }

    const content = `<image href="${image.dataUrl}" x="0" y="0" width="${svgNumber(
      options.width,
    )}" height="${svgNumber(options.height)}" preserveAspectRatio="none"/>`;
    const opacity = image.opacity ?? 1;

    parts.push(
      opacity < 1
        ? `<g opacity="${svgNumber(opacity)}">${content}</g>`
        : content,
    );
  }

  for (const label of options.labels) {
    parts.push(buildLabelElement(label));
  }

  parts.push('</svg>');
  return parts.join('');
}

/**
 * SVG de un documento a partir de las imágenes de sus capas.
 *
 * La capa de anotaciones no se rasteriza: sus etiquetas e iconos se emiten como
 * `<text>` para conservar nitidez y accesibilidad del texto exportado.
 */
export function renderDocumentSvg(
  document: RasterDocument,
  images: readonly SvgLayerImage[],
  background: string | null = RASTER_BACKGROUND_COLOR,
): string {
  const byLayer = new Map<RasterLayerId, SvgLayerImage>();

  for (const image of images) {
    if (byLayer.has(image.layerId)) {
      throw new Error('Hay más de una imagen para la misma capa.');
    }

    byLayer.set(image.layerId, image);
  }

  const orderedImages: SvgLayerImage[] = [];
  const labels: RasterLabelOperation[] = [];

  for (const layer of document.layers) {
    if (!layer.visible) {
      continue;
    }

    if (layer.id === 'annotations') {
      for (const operation of document.operations) {
        if (operation.kind === 'label') {
          labels.push(operation);
        }
      }

      continue;
    }

    const image = byLayer.get(layer.id);

    if (image === undefined) {
      throw new Error(`Falta la imagen raster de la capa ${layer.id}.`);
    }

    orderedImages.push({
      layerId: layer.id,
      dataUrl: image.dataUrl,
      opacity: layer.opacity,
    });
  }

  return buildSvg({
    width: document.width,
    height: document.height,
    images: orderedImages,
    labels,
    title: document.name,
    background,
  });
}

/** Bytes UTF-8 de un SVG ya construido. */
export function svgByteLength(svg: string): number {
  return encoder.encode(svg).byteLength;
}
