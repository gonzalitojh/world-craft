/**
 * Costas texturizadas incrementales del raster v4 (#469).
 *
 * Mantiene una máscara tierra/agua del documento y dos canvas efecto fuera del
 * DOM (uno por capa `terrain` y `water`) con el borde de costa, la espuma y las
 * bandas de batimetría. La máscara no se recalcula entera en cada fotograma:
 * `update` compara `document.operations` por identidad, encola el rectángulo
 * afectado y lo procesa por trozos con un presupuesto de píxeles. Los cambios
 * pendientes se fusionan antes de procesarse (debounce por fotograma), de modo
 * que un arrastre continuo acumula un único rectángulo por zona. La
 * invalidación completa se resuelve entera en el mismo `update`: la app solo
 * redibuja ante cambios y dejar trabajo pendiente lo perdería hasta la
 * siguiente interacción.
 *
 * La máscara se compone en el orden Z de `document.layers` (de abajo arriba,
 * como el renderer de operaciones): dentro de cada capa brush visible, sus
 * operaciones se pintan en orden del array, así que la capa superior decide en
 * los solapes.
 *
 * Las distancias al agua y a la tierra se aproximan con chamfer de 8 vecinos
 * (pesos 1 y √2) sobre una región ampliada por `COAST_MAX_DISTANCE`; el umbral
 * binario solo construye esos campos. El alfa de cada banda se reparte por la
 * cobertura fraccional de la máscara, de modo que la transición entre tierra y
 * mar es complementaria: sin escalera, sin hueco y sin que una capa se derrame
 * fuera de su cobertura. Cada capa efecto se reescribe por bandas de color y
 * los píxeles se escriben completos (incluida la transparencia) para no dejar
 * contenido viejo.
 *
 * Módulo puramente 2D, sin React ni IPC. Nunca lanza por datos del usuario ni
 * por contextos ausentes: si no puede crear un canvas efecto, esa capa
 * simplemente no pinta.
 */
import {
  MAP_DOCUMENT_V4_BASE_BACKGROUNDS,
  type MapDocumentV4,
  type MapV4BrushOperation,
  type MapV4Layer,
  type MapV4LayerId,
  type MapV4Operation,
} from '../../shared/maps/document-v4';
import {
  mapBrushDabs,
  type MapBrushDab,
} from '../../shared/maps/deterministic';
import {
  expandBoundsV4,
  operationBoundsV4,
  unionBoundsV4,
  type MapV4Rect,
} from '../../shared/maps/geometry-v4';

/** Distancia máxima, en píxeles, del efecto de costa respecto a la máscara. */
export const COAST_MAX_DISTANCE = 8;

/** Presupuesto de píxeles por fotograma del procesamiento incremental. */
export const COAST_DEFAULT_PIXEL_BUDGET = 96_000;

/** Dependencias inyectables del renderer de costas. */
export interface CoastRendererDeps {
  /** Fábrica de canvas offscreen; por defecto usa el documento global. */
  readonly createCanvas?: () => HTMLCanvasElement;
  /** Presupuesto de píxeles por fotograma; por defecto 96 000. */
  readonly pixelBudget?: number;
}

/** Renderer de costas; nunca es `null`, como mucho no pinta. */
export interface CoastRenderer {
  /** Recalcula la máscara y los efectos pendientes del documento. */
  update(document: MapDocumentV4): void;
  /** Blitea el efecto de una capa brush; ignora las demás capas. */
  drawLayer(context: CanvasRenderingContext2D, layerId: MapV4LayerId): void;
  /** Libera canvas y estado; idempotente. */
  dispose(): void;
}

/** Color RGBA con alfa en 0..255. */
interface CoastColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/** Canvas efecto de una capa brush con su contexto 2D. */
interface EffectSurface {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
}

/** Peso del vecino diagonal en el chamfer (√2). */
const DIAGONAL_WEIGHT = Math.SQRT2;

/** Valor de la máscara a partir del cual un píxel cuenta como tierra. */
const LAND_THRESHOLD = 128;

/** Valor de máscara donde arranca la cobertura fraccional de tierra. */
const LAND_COVERAGE_MIN = 64;

/** Valor de máscara donde la cobertura fraccional de tierra llega a 1. */
const LAND_COVERAGE_MAX = 192;

/** Distancia al agua que marca el borde exterior de la tierra. */
const LAND_EDGE_DISTANCE = 1.5;

/** Distancia al agua que marca la sombra interior de la tierra. */
const LAND_SHADOW_DISTANCE = 3;

/** Distancia a la tierra que marca la línea de costa. */
const COAST_LINE_DISTANCE = 1.5;

/** Distancia a la tierra que marca la espuma. */
const COAST_FOAM_DISTANCE = 3;

/** Distancia a la tierra de la primera banda de batimetría. */
const COAST_BATHY_1_DISTANCE = 4.5;

/** Distancia a la tierra de la segunda banda de batimetría. */
const COAST_BATHY_2_DISTANCE = 6;

/** Distancia a la tierra de la tercera banda de batimetría. */
const COAST_BATHY_3_DISTANCE = COAST_MAX_DISTANCE;

/** Borde de tierra: `rgba(74, 60, 38, 0.5)`. */
const LAND_EDGE_COLOR: CoastColor = { r: 74, g: 60, b: 38, a: 128 };

/** Sombra interior de la tierra: `rgba(74, 60, 38, 0.2)`. */
const LAND_SHADOW_COLOR: CoastColor = { r: 74, g: 60, b: 38, a: 51 };

/** Línea de costa: `rgba(22, 60, 80, 0.5)`. */
const COAST_LINE_COLOR: CoastColor = { r: 22, g: 60, b: 80, a: 128 };

/** Espuma: `rgba(255, 255, 255, 0.45)`. */
const COAST_FOAM_COLOR: CoastColor = { r: 255, g: 255, b: 255, a: 115 };

/** Batimetría 1: `rgba(86, 150, 176, 0.18)`. */
const COAST_BATHY_1_COLOR: CoastColor = { r: 86, g: 150, b: 176, a: 46 };

/** Batimetría 2: `rgba(58, 118, 150, 0.26)`. */
const COAST_BATHY_2_COLOR: CoastColor = { r: 58, g: 118, b: 150, a: 66 };

/** Batimetría 3: `rgba(34, 86, 122, 0.32)`. */
const COAST_BATHY_3_COLOR: CoastColor = { r: 34, g: 86, b: 122, a: 82 };

/** Acota un valor a `[0, 1]`; cualquier valor no finito cae a 0. */
function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.min(1, Math.max(0, value));
}

/** Solape con área positiva entre dos rectángulos. */
function overlaps(a: MapV4Rect, b: MapV4Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/**
 * Recorta un rectángulo a píxeles enteros dentro del canvas.
 *
 * Devuelve `null` si no queda área o si el rectángulo no es finito.
 */
function clipRect(
  rect: MapV4Rect,
  width: number,
  height: number,
): MapV4Rect | null {
  if (
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height)
  ) {
    return null;
  }

  const left = Math.max(0, Math.floor(rect.x));
  const top = Math.max(0, Math.floor(rect.y));
  const right = Math.min(width, Math.ceil(rect.x + rect.width));
  const bottom = Math.min(height, Math.ceil(rect.y + rect.height));

  if (right <= left || bottom <= top) {
    return null;
  }

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Indica si una capa se pinta: ausente o con `visible !== false`. */
function isLayerVisible(
  layers: readonly MapV4Layer[],
  id: MapV4LayerId,
): boolean {
  const layer = layers.find((candidate) => candidate.id === id);

  return layer === undefined || layer.visible !== false;
}

/**
 * Orden Z de las capas brush del documento, de abajo arriba.
 *
 * Recorre `layers` en su orden (el mismo que usa el renderer de operaciones) y
 * completa con las capas brush ausentes en orden canónico: una capa ausente se
 * trata como visible, igual que `isLayerVisible`. Las IDs repetidas se ignoran.
 */
function brushLayerOrderOf(
  layers: readonly MapV4Layer[],
): readonly MapV4BrushOperation['layerId'][] {
  const order: MapV4BrushOperation['layerId'][] = [];

  for (const layer of layers) {
    if (
      (layer.id === 'terrain' || layer.id === 'water') &&
      !order.includes(layer.id)
    ) {
      order.push(layer.id);
    }
  }

  for (const layerId of ['terrain', 'water'] as const) {
    if (!order.includes(layerId)) {
      order.push(layerId);
    }
  }

  return order;
}

/** Dimensión de canvas utilizable: entero positivo, o 0 si no lo es. */
function sanitizeDimension(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }

  return Math.floor(value);
}

/** Clasifica un píxel de tierra por su distancia al agua. */
function classifyLand(distance: number): CoastColor | null {
  if (distance <= LAND_EDGE_DISTANCE) {
    return LAND_EDGE_COLOR;
  }

  if (distance <= LAND_SHADOW_DISTANCE) {
    return LAND_SHADOW_COLOR;
  }

  return null;
}

/** Clasifica un píxel de agua por su distancia a la tierra. */
function classifyWater(distance: number): CoastColor | null {
  if (distance <= COAST_LINE_DISTANCE) {
    return COAST_LINE_COLOR;
  }

  if (distance <= COAST_FOAM_DISTANCE) {
    return COAST_FOAM_COLOR;
  }

  if (distance <= COAST_BATHY_1_DISTANCE) {
    return COAST_BATHY_1_COLOR;
  }

  if (distance <= COAST_BATHY_2_DISTANCE) {
    return COAST_BATHY_2_COLOR;
  }

  if (distance <= COAST_BATHY_3_DISTANCE) {
    return COAST_BATHY_3_COLOR;
  }

  return null;
}

/**
 * Cobertura fraccional de tierra de un valor de máscara, en `[0, 1]`.
 *
 * Suaviza el borde con un smoothstep entre `LAND_COVERAGE_MIN` y
 * `LAND_COVERAGE_MAX`: el umbral binario sigue decidiendo los campos de
 * distancia, pero el alfa de las bandas se reparte según esta cobertura para
 * que tierra y agua se complementen en la transición.
 */
function landCoverage(value: number): number {
  const t = clamp01(
    (value - LAND_COVERAGE_MIN) / (LAND_COVERAGE_MAX - LAND_COVERAGE_MIN),
  );

  return t * t * (3 - 2 * t);
}

/**
 * Transformada de distancia chamfer de 8 vecinos, in situ.
 *
 * Una pasada forward (arriba-izquierda → abajo-derecha) y otra backward
 * propagan los mínimos con peso 1 en ortogonales y √2 en diagonales. Aproxima
 * la distancia euclídea con el error octogonal clásico, suficiente para las
 * bandas de costa.
 */
function chamferDistances(
  field: Float32Array,
  width: number,
  height: number,
): void {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      let value = field[index] ?? Number.POSITIVE_INFINITY;

      if (x > 0) {
        const left = field[index - 1] ?? Number.POSITIVE_INFINITY;

        if (left + 1 < value) {
          value = left + 1;
        }
      }

      if (y > 0) {
        const up = field[index - width] ?? Number.POSITIVE_INFINITY;

        if (up + 1 < value) {
          value = up + 1;
        }

        if (x > 0) {
          const upLeft = field[index - width - 1] ?? Number.POSITIVE_INFINITY;

          if (upLeft + DIAGONAL_WEIGHT < value) {
            value = upLeft + DIAGONAL_WEIGHT;
          }
        }

        if (x < width - 1) {
          const upRight = field[index - width + 1] ?? Number.POSITIVE_INFINITY;

          if (upRight + DIAGONAL_WEIGHT < value) {
            value = upRight + DIAGONAL_WEIGHT;
          }
        }
      }

      field[index] = value;
    }
  }

  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const index = y * width + x;
      let value = field[index] ?? Number.POSITIVE_INFINITY;

      if (x < width - 1) {
        const right = field[index + 1] ?? Number.POSITIVE_INFINITY;

        if (right + 1 < value) {
          value = right + 1;
        }
      }

      if (y < height - 1) {
        const down = field[index + width] ?? Number.POSITIVE_INFINITY;

        if (down + 1 < value) {
          value = down + 1;
        }

        if (x < width - 1) {
          const downRight =
            field[index + width + 1] ?? Number.POSITIVE_INFINITY;

          if (downRight + DIAGONAL_WEIGHT < value) {
            value = downRight + DIAGONAL_WEIGHT;
          }
        }

        if (x > 0) {
          const downLeft = field[index + width - 1] ?? Number.POSITIVE_INFINITY;

          if (downLeft + DIAGONAL_WEIGHT < value) {
            value = downLeft + DIAGONAL_WEIGHT;
          }
        }
      }

      field[index] = value;
    }
  }
}

/**
 * Crea el renderer de costas incrementales.
 *
 * Nunca devuelve `null`: si el entorno no ofrece canvas o contexto 2D, las
 * capas efecto quedan ausentes y `drawLayer` no pinta nada. El estado vive en
 * el cierre y `dispose` lo libera de forma idempotente.
 */
export function createCoastRenderer(deps?: CoastRendererDeps): CoastRenderer {
  const createCanvas =
    deps?.createCanvas ??
    ((): HTMLCanvasElement => document.createElement('canvas'));
  const requestedBudget = deps?.pixelBudget;
  const pixelBudget =
    requestedBudget !== undefined &&
    Number.isFinite(requestedBudget) &&
    requestedBudget > 0
      ? Math.max(1, Math.floor(requestedBudget))
      : COAST_DEFAULT_PIXEL_BUDGET;

  let disposed = false;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let visibilitySignature = '';
  let baseMaskValue = 255;
  let terrainVisible = true;
  let waterVisible = true;
  let brushLayerOrder: readonly MapV4BrushOperation['layerId'][] = [];
  let mask = new Uint8Array(0);
  let operations: readonly MapV4Operation[] = [];
  let dabCache = new WeakMap<MapV4Operation, readonly MapBrushDab[]>();
  let boundsCache = new WeakMap<MapV4Operation, MapV4Rect>();
  let distanceToWater = new Float32Array(0);
  let distanceToLand = new Float32Array(0);
  let terrainEffect: EffectSurface | null = null;
  let waterEffect: EffectSurface | null = null;
  const dirty: MapV4Rect[] = [];

  /** Indica si se pinta una capa brush según la visibilidad actual. */
  const isBrushVisible = (layerId: MapV4BrushOperation['layerId']): boolean =>
    layerId === 'terrain' ? terrainVisible : waterVisible;

  /** Reinicia la máscara completa al valor base del documento actual. */
  const resetMask = (): void => {
    const length = canvasWidth * canvasHeight;

    if (mask.length !== length) {
      mask = new Uint8Array(length);
    }

    mask.fill(baseMaskValue);
  };

  /**
   * Encola un rectángulo sucio y lo fusiona con los pendientes que solape.
   *
   * La fusión es el debounce: varios cambios del mismo fotograma (o de
   * fotogramas sin procesar) acaban en un único rectángulo por zona.
   */
  const enqueue = (rect: MapV4Rect | null): void => {
    if (rect === null) {
      return;
    }

    const clipped = clipRect(rect, canvasWidth, canvasHeight);

    if (clipped === null) {
      return;
    }

    let merged = clipped;
    const remaining: MapV4Rect[] = [];

    for (const pending of dirty) {
      if (!overlaps(pending, merged)) {
        remaining.push(pending);
        continue;
      }

      merged = unionBoundsV4(pending, merged) ?? merged;
    }

    remaining.push(merged);
    dirty.length = 0;

    for (const entry of remaining) {
      dirty.push(entry);
    }
  };

  /** Dabs de una operación, cacheados por identidad. */
  const dabsFor = (operation: MapV4BrushOperation): readonly MapBrushDab[] => {
    const cached = dabCache.get(operation);

    if (cached !== undefined) {
      return cached;
    }

    const dabs = mapBrushDabs(operation);

    dabCache.set(operation, dabs);

    return dabs;
  };

  /** Bbox en memoria de una operación, cacheado por identidad. */
  const boundsFor = (operation: MapV4Operation): MapV4Rect => {
    const cached = boundsCache.get(operation);

    if (cached !== undefined) {
      return cached;
    }

    const bounds = operationBoundsV4(operation);

    boundsCache.set(operation, bounds);

    return bounds;
  };

  /**
   * Mezcla un dab sobre la máscara del trozo con cobertura por píxel.
   *
   * La cobertura usa el centro del píxel: `min(1, r + 0.5 − dist)` suaviza el
   * borde del disco en un píxel y se multiplica por el alfa del dab.
   */
  const paintDab = (
    chunk: MapV4Rect,
    dab: MapBrushDab,
    target: number,
  ): void => {
    const radius = dab.radius;
    const alpha = clamp01(dab.alpha);

    if (
      !Number.isFinite(dab.x) ||
      !Number.isFinite(dab.y) ||
      !Number.isFinite(radius) ||
      radius <= 0 ||
      alpha <= 0
    ) {
      return;
    }

    const left = Math.max(chunk.x, Math.floor(dab.x - radius - 1));
    const right = Math.min(
      chunk.x + chunk.width,
      Math.ceil(dab.x + radius + 1),
    );
    const top = Math.max(chunk.y, Math.floor(dab.y - radius - 1));
    const bottom = Math.min(
      chunk.y + chunk.height,
      Math.ceil(dab.y + radius + 1),
    );

    for (let y = top; y < bottom; y += 1) {
      const deltaY = y + 0.5 - dab.y;
      const rowStart = y * canvasWidth;

      for (let x = left; x < right; x += 1) {
        const deltaX = x + 0.5 - dab.x;
        const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        const coverage = Math.min(1, radius + 0.5 - distance);

        if (coverage <= 0) {
          continue;
        }

        const step = clamp01(coverage) * alpha;

        if (step <= 0) {
          continue;
        }

        const index = rowStart + x;
        const current = mask[index] ?? 0;

        mask[index] = Math.round(current + (target - current) * step);
      }
    }
  };

  /**
   * Reconstruye la máscara de un trozo desde la base y las operaciones brush
   * de capas visibles, en orden Z del documento.
   *
   * Las capas se recorren de abajo arriba (`brushLayerOrder`) y, dentro de cada
   * una, sus operaciones en orden del array: la capa visible superior pinta
   * encima, como en el renderer de operaciones. La máscara es una aproximación
   * de cobertura: usa el alfa de cada dab pero ignora `operation.opacity` y
   * solo cuenta operaciones brush, no sellos ni etiquetas.
   */
  const rebuildChunkMask = (chunk: MapV4Rect): void => {
    for (let y = chunk.y; y < chunk.y + chunk.height; y += 1) {
      const start = y * canvasWidth + chunk.x;

      mask.fill(baseMaskValue, start, start + chunk.width);
    }

    for (const layerId of brushLayerOrder) {
      if (!isBrushVisible(layerId)) {
        continue;
      }

      const target = layerId === 'terrain' ? 255 : 0;

      for (const operation of operations) {
        if (operation.kind !== 'brush' || operation.layerId !== layerId) {
          continue;
        }

        if (!overlaps(boundsFor(operation), chunk)) {
          continue;
        }

        for (const dab of dabsFor(operation)) {
          paintDab(chunk, dab, target);
        }
      }
    }
  };

  /**
   * Devuelve el canvas efecto de una capa al tamaño del documento.
   *
   * Se crea de forma perezosa, solo cuando la región mezcla tierra y agua
   * (hay costa que pintar), para no reservar buffers en documentos sin bordes.
   * Devuelve `null` si el canvas o su contexto 2D no se pueden crear.
   */
  const ensureEffectSurface = (
    existing: EffectSurface | null,
  ): EffectSurface | null => {
    if (canvasWidth <= 0 || canvasHeight <= 0) {
      return null;
    }

    let surface = existing;

    if (surface === null) {
      let canvas: HTMLCanvasElement;

      try {
        canvas = createCanvas();
      } catch {
        return null;
      }

      let context: CanvasRenderingContext2D | null;

      try {
        context = canvas.getContext('2d');
      } catch {
        context = null;
      }

      if (context === null) {
        canvas.width = 0;
        canvas.height = 0;
        return null;
      }

      surface = { canvas, context };
    }

    if (surface.canvas.width !== canvasWidth) {
      surface.canvas.width = canvasWidth;
    }

    if (surface.canvas.height !== canvasHeight) {
      surface.canvas.height = canvasHeight;
    }

    return surface;
  };

  /**
   * Escribe el efecto de un rectángulo en el canvas de una capa.
   *
   * La banda se elige por la distancia al lado contrario (campos chamfer) y su
   * alfa se reparte por la cobertura fraccional de la máscara: `terrain` usa
   * `c` y `water` usa `1 − c`, de modo que ambas transiciones se complementan
   * en el borde sin hueco ni derrame. Cada píxel se escribe completo (RGBA,
   * incluida la transparencia) para que el `putImageData` no deje contenido
   * viejo. Un contexto sin soporte real de ImageData simplemente no pinta.
   */
  const writeEffect = (
    surface: EffectSurface | null,
    effectRect: MapV4Rect,
    region: MapV4Rect,
    toWater: Float32Array,
    toLand: Float32Array,
    kind: MapV4BrushOperation['layerId'],
  ): void => {
    if (surface === null) {
      return;
    }

    const context = surface.context;

    if (
      typeof context.createImageData !== 'function' ||
      typeof context.putImageData !== 'function'
    ) {
      return;
    }

    let image: ImageData;

    try {
      image = context.createImageData(effectRect.width, effectRect.height);
    } catch {
      return;
    }

    const data = image.data;
    let offset = 0;

    for (let y = 0; y < effectRect.height; y += 1) {
      const sourceY = effectRect.y + y;
      const maskRow = sourceY * canvasWidth;
      const regionRow = (sourceY - region.y) * region.width - region.x;

      for (let x = 0; x < effectRect.width; x += 1) {
        const sourceX = effectRect.x + x;
        const regionIndex = regionRow + sourceX;
        const value = mask[maskRow + sourceX] ?? 0;
        const coverage = landCoverage(value);
        const color =
          kind === 'terrain'
            ? classifyLand(toWater[regionIndex] ?? Number.POSITIVE_INFINITY)
            : classifyWater(toLand[regionIndex] ?? Number.POSITIVE_INFINITY);
        const weight = kind === 'terrain' ? coverage : 1 - coverage;
        const alpha =
          color === null
            ? 0
            : Math.max(0, Math.min(255, Math.round(color.a * weight)));

        if (color !== null && alpha > 0) {
          data[offset] = color.r;
          data[offset + 1] = color.g;
          data[offset + 2] = color.b;
          data[offset + 3] = alpha;
        } else {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
        }

        offset += 4;
      }
    }

    try {
      context.putImageData(image, effectRect.x, effectRect.y);
    } catch {
      // Contexto de test sin ImageData real: la capa no muestra efecto.
    }
  };

  /**
   * Borra el efecto de un rectángulo en una capa ya creada.
   *
   * Se usa cuando una zona deja de tener costa (se borró agua o tierra, o una
   * capa se ocultó): sin esto, el `putImageData` anterior quedaría visible
   * aunque la máscara ya no lo justifique.
   */
  const clearEffect = (
    surface: EffectSurface | null,
    effectRect: MapV4Rect,
  ): void => {
    if (surface === null) {
      return;
    }

    try {
      surface.context.clearRect(
        effectRect.x,
        effectRect.y,
        effectRect.width,
        effectRect.height,
      );
    } catch {
      // Contexto de test sin clearRect real: la capa no muestra efecto.
    }
  };

  /**
   * Recalcula el efecto de un trozo: campo de distancias chamfer y bandas.
   *
   * La región del chamfer es el rectángulo efecto ampliado por
   * `COAST_MAX_DISTANCE`, de modo que todo píxel contrario a distancia
   * clasificable queda dentro. Sin tierra o sin agua en la región no hay costa
   * que pintar: se limpia el rectángulo para no dejar el efecto anterior.
   */
  const updateEffect = (effectRect: MapV4Rect): void => {
    const region = clipRect(
      expandBoundsV4(effectRect, COAST_MAX_DISTANCE),
      canvasWidth,
      canvasHeight,
    );

    if (region === null) {
      return;
    }

    const count = region.width * region.height;

    if (distanceToWater.length < count) {
      distanceToWater = new Float32Array(count);
    }

    if (distanceToLand.length < count) {
      distanceToLand = new Float32Array(count);
    }

    const toWater = distanceToWater;
    const toLand = distanceToLand;
    let landPixels = 0;
    let waterPixels = 0;

    for (let row = 0; row < region.height; row += 1) {
      const maskRow = (region.y + row) * canvasWidth;

      for (let column = 0; column < region.width; column += 1) {
        const index = row * region.width + column;

        if ((mask[maskRow + region.x + column] ?? 0) >= LAND_THRESHOLD) {
          toWater[index] = Number.POSITIVE_INFINITY;
          toLand[index] = 0;
          landPixels += 1;
        } else {
          toWater[index] = 0;
          toLand[index] = Number.POSITIVE_INFINITY;
          waterPixels += 1;
        }
      }
    }

    if (landPixels === 0 || waterPixels === 0) {
      clearEffect(terrainEffect, effectRect);
      clearEffect(waterEffect, effectRect);
      return;
    }

    chamferDistances(toWater, region.width, region.height);
    chamferDistances(toLand, region.width, region.height);

    if (terrainVisible) {
      terrainEffect = ensureEffectSurface(terrainEffect);
      writeEffect(
        terrainEffect,
        effectRect,
        region,
        toWater,
        toLand,
        'terrain',
      );
    }

    if (waterVisible) {
      waterEffect = ensureEffectSurface(waterEffect);
      writeEffect(waterEffect, effectRect, region, toWater, toLand, 'water');
    }
  };

  /** Coste en píxeles de procesar un trozo: máscara más rectángulo efecto. */
  const chunkCost = (rect: MapV4Rect): number => {
    const effectRect = clipRect(
      expandBoundsV4(rect, COAST_MAX_DISTANCE),
      canvasWidth,
      canvasHeight,
    );

    return (
      rect.width * rect.height +
      (effectRect === null ? 0 : effectRect.width * effectRect.height)
    );
  };

  /** Reconstruye un trozo y actualiza su efecto. */
  const applyChunk = (rect: MapV4Rect): void => {
    const chunk = clipRect(rect, canvasWidth, canvasHeight);

    if (chunk === null) {
      return;
    }

    rebuildChunkMask(chunk);

    const effectRect = clipRect(
      expandBoundsV4(chunk, COAST_MAX_DISTANCE),
      canvasWidth,
      canvasHeight,
    );

    if (effectRect === null) {
      return;
    }

    updateEffect(effectRect);
  };

  /**
   * Rectángulo sucio de un cambio de operaciones, comparando solo identidad.
   *
   * Se recortan el prefijo y el sufijo comunes y se unen los bbox de lo que
   * queda a un lado y al otro, expandido por el efecto y 2 px de margen. Sin
   * prefijo común, un área sucia de más de medio canvas se sustituye por el
   * rect completo.
   */
  const diffOperations = (
    previous: readonly MapV4Operation[],
    next: readonly MapV4Operation[],
  ): MapV4Rect | null => {
    const previousLength = previous.length;
    const nextLength = next.length;
    let prefix = 0;

    while (
      prefix < previousLength &&
      prefix < nextLength &&
      previous[prefix] === next[prefix]
    ) {
      prefix += 1;
    }

    let suffix = 0;

    while (
      suffix < previousLength - prefix &&
      suffix < nextLength - prefix &&
      previous[previousLength - 1 - suffix] === next[nextLength - 1 - suffix]
    ) {
      suffix += 1;
    }

    let bounds: MapV4Rect | null = null;

    for (let index = prefix; index < previousLength - suffix; index += 1) {
      const operation = previous[index];

      if (operation !== undefined) {
        bounds = unionBoundsV4(bounds, boundsFor(operation));
      }
    }

    for (let index = prefix; index < nextLength - suffix; index += 1) {
      const operation = next[index];

      if (operation !== undefined) {
        bounds = unionBoundsV4(bounds, boundsFor(operation));
      }
    }

    if (bounds === null) {
      return null;
    }

    const expanded = clipRect(
      expandBoundsV4(bounds, COAST_MAX_DISTANCE + 2),
      canvasWidth,
      canvasHeight,
    );

    if (expanded === null) {
      return null;
    }

    if (
      prefix === 0 &&
      expanded.width * expanded.height > 0.5 * canvasWidth * canvasHeight
    ) {
      return { x: 0, y: 0, width: canvasWidth, height: canvasHeight };
    }

    return expanded;
  };

  /**
   * Procesa la cola con el presupuesto del update.
   *
   * Si un trozo no cabe, pinta una banda horizontal ajustada a lo que queda
   * (mínimo una fila) y reencola el resto; el update termina ahí. La
   * invalidación completa se pinta entera: es un coste único (montaje, cambio
   * de tamaño o de visibilidad) y la app no garantiza otro update posterior.
   */
  const processDirty = (): void => {
    let budget = pixelBudget;

    while (dirty.length > 0) {
      const rect = dirty[0];

      if (rect === undefined) {
        return;
      }

      const cost = chunkCost(rect);

      if (cost <= budget) {
        applyChunk(rect);
        budget -= cost;
        dirty.shift();
        continue;
      }

      if (
        rect.x === 0 &&
        rect.y === 0 &&
        rect.width === canvasWidth &&
        rect.height === canvasHeight
      ) {
        applyChunk(rect);
        dirty.shift();
        continue;
      }

      // Banda máxima que cabe en lo que queda del presupuesto, contando
      // también el área del efecto ampliado.
      let rows = 1;
      let low = 1;
      let high = rect.height;

      while (low <= high) {
        const middle = Math.floor((low + high) / 2);

        if (
          chunkCost({
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: middle,
          }) <= budget
        ) {
          rows = middle;
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }

      applyChunk({ x: rect.x, y: rect.y, width: rect.width, height: rows });

      if (rows < rect.height) {
        dirty[0] = {
          x: rect.x,
          y: rect.y + rows,
          width: rect.width,
          height: rect.height - rows,
        };
      } else {
        dirty.shift();
      }

      return;
    }
  };

  return {
    update(document) {
      if (disposed) {
        return;
      }

      const width = sanitizeDimension(document.canvas.width);
      const height = sanitizeDimension(document.canvas.height);

      if (width <= 0 || height <= 0) {
        canvasWidth = 0;
        canvasHeight = 0;
        mask = new Uint8Array(0);
        dirty.length = 0;
        operations = document.operations;
        return;
      }

      const layerOrder = brushLayerOrderOf(document.layers);
      const signature =
        `${document.canvas.background}|` +
        layerOrder
          .filter((layerId) => isLayerVisible(document.layers, layerId))
          .join(',');
      const sizeChanged = width !== canvasWidth || height !== canvasHeight;
      const visibilityChanged = signature !== visibilitySignature;

      if (sizeChanged || visibilityChanged) {
        canvasWidth = width;
        canvasHeight = height;
        baseMaskValue =
          document.canvas.background === MAP_DOCUMENT_V4_BASE_BACKGROUNDS.sea
            ? 0
            : 255;
        visibilitySignature = signature;
        terrainVisible = isLayerVisible(document.layers, 'terrain');
        waterVisible = isLayerVisible(document.layers, 'water');
        brushLayerOrder = layerOrder;
        operations = document.operations;
        resetMask();
        dirty.length = 0;
        enqueue({ x: 0, y: 0, width, height });
      } else if (document.operations !== operations) {
        const previous = operations;

        operations = document.operations;
        enqueue(diffOperations(previous, operations));
      }

      processDirty();
    },
    drawLayer(context, layerId) {
      if (disposed || (layerId !== 'terrain' && layerId !== 'water')) {
        return;
      }

      // La visibilidad de la capa también manda aquí: el efecto de una capa
      // oculta no se blitea aunque su canvas siga existiendo.
      if (layerId === 'terrain' ? !terrainVisible : !waterVisible) {
        return;
      }

      const surface = layerId === 'terrain' ? terrainEffect : waterEffect;

      if (surface === null) {
        return;
      }

      if (
        canvasWidth <= 0 ||
        canvasHeight <= 0 ||
        surface.canvas.width !== canvasWidth ||
        surface.canvas.height !== canvasHeight
      ) {
        return;
      }

      try {
        context.drawImage(surface.canvas, 0, 0);
      } catch {
        // Contexto de test sin drawImage real: no se pinta el efecto.
      }
    },
    dispose() {
      if (disposed) {
        return;
      }

      disposed = true;

      for (const surface of [terrainEffect, waterEffect]) {
        if (surface !== null) {
          surface.canvas.width = 0;
          surface.canvas.height = 0;
        }
      }

      terrainEffect = null;
      waterEffect = null;
      mask = new Uint8Array(0);
      distanceToWater = new Float32Array(0);
      distanceToLand = new Float32Array(0);
      dirty.length = 0;
      dabCache = new WeakMap<MapV4Operation, readonly MapBrushDab[]>();
      boundsCache = new WeakMap<MapV4Operation, MapV4Rect>();
      operations = [];
      brushLayerOrder = [];
      canvasWidth = 0;
      canvasHeight = 0;
      visibilitySignature = '';
    },
  };
}
