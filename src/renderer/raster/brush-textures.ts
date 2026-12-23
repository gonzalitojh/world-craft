/**
 * Texturas procedurales y tileables de los pinceles del editor raster v4
 * (#466).
 *
 * Cada variante del catálogo pinta un motivo distinto sobre un tile cuadrado
 * reproducible. Los motivos se dibujan con la técnica de envoltura: se repiten
 * en los 9 desplazamientos de una malla 3×3 y el propio canvas recorta las
 * copias que caen fuera, de modo que el patrón `repeat` no muestra costuras.
 * Las secuencias pseudoaleatorias usan `createMapRandom` con una semilla fija
 * por variante: el mismo tile se obtiene en cualquier sesión y equipo.
 *
 * El módulo es puramente 2D (sin React ni IPC) y solo usa primitivas básicas de
 * Canvas2D. Los patrones se cachean por contexto porque un `CanvasPattern` solo
 * es válido en el contexto que lo creó.
 *
 * El borrador no es una variante del documento: no crea operaciones y su
 * previsualización (#467) usa el damero de transparencia de
 * `paintEraserTexture`, una marca visual que nunca se guarda en el mapa.
 */
import {
  createMapRandom,
  type MapRandom,
} from '../../shared/maps/deterministic';

/** Lado del tile de textura en píxeles. */
export const BRUSH_TEXTURE_TILE_SIZE = 64;

/**
 * Variante por defecto; los documentos antiguos con variant 0 siguen
 * renderizando.
 */
export const DEFAULT_BRUSH_TEXTURE_VARIANT = 0;

/** Identificador estable de cada textura. */
export type BrushTextureId =
  'grain' | 'grass' | 'forest' | 'water' | 'sand' | 'rock' | 'snow' | 'swamp';

/** Pinta el motivo de una textura sobre un contexto 2D. */
export type BrushTexturePaint = (
  context: CanvasRenderingContext2D,
  size: number,
  color: string,
) => void;

/** Entrada del catálogo de texturas de pincel. */
export interface BrushTextureVariant {
  readonly variant: number;
  readonly id: BrushTextureId;
  /** Nombre visible en español. */
  readonly name: string;
  readonly paint: BrushTexturePaint;
}

/** Ángulo completo, compartido por todos los círculos del catálogo. */
const TWO_PI = Math.PI * 2;

/**
 * Desplazamientos de la técnica de envoltura, en múltiplos del lado del tile.
 * Cada motivo se repinta en la malla 3×3 completa y el canvas recorta.
 */
const WRAP_STEPS = [-1, 0, 1] as const;

/** Semilla fija por variante: el tile no cambia entre sesiones ni equipos. */
const TEXTURE_SEEDS: Readonly<Record<BrushTextureId, number>> = {
  grain: 0x1a2b3c4d,
  grass: 0x2b3c4d5e,
  forest: 0x3c4d5e6f,
  water: 0x4d5e6f70,
  sand: 0x5e6f7081,
  rock: 0x6f708192,
  snow: 0x708192a3,
  swamp: 0x8192a3b4,
};

/** Lado de referencia de la celda del damero de transparencia del borrador. */
const ERASER_CHECKER_CELL = 8;

/** Punto del plano del tile usando coordenadas locales. */
interface TexturePoint {
  readonly x: number;
  readonly y: number;
}

/** Repite una acción en los 9 offsets de la envoltura del tile. */
function forEachWrapOffset(
  size: number,
  draw: (offsetX: number, offsetY: number) => void,
): void {
  for (const stepX of WRAP_STEPS) {
    for (const stepY of WRAP_STEPS) {
      draw(stepX * size, stepY * size);
    }
  }
}

/**
 * Pinta un disco envolvente con el estilo actual.
 *
 * `alpha` modula la intensidad del motivo; el contexto se restaura en
 * `paintTexture`, así que el alfa no se escapa del tile.
 */
function paintWrappedDot(
  context: CanvasRenderingContext2D,
  size: number,
  x: number,
  y: number,
  radius: number,
  alpha: number,
): void {
  if (!Number.isFinite(radius) || radius <= 0) {
    return;
  }

  context.globalAlpha = alpha;

  forEachWrapOffset(size, (offsetX, offsetY) => {
    context.beginPath();
    context.arc(x + offsetX, y + offsetY, radius, 0, TWO_PI);
    context.fill();
  });
}

/** Traza una polilínea envolvente con el estilo actual. */
function strokeWrappedPolyline(
  context: CanvasRenderingContext2D,
  size: number,
  points: readonly TexturePoint[],
): void {
  const first = points[0];

  if (first === undefined) {
    return;
  }

  forEachWrapOffset(size, (offsetX, offsetY) => {
    context.beginPath();
    context.moveTo(first.x + offsetX, first.y + offsetY);

    for (let index = 1; index < points.length; index += 1) {
      const point = points[index];

      if (point !== undefined) {
        context.lineTo(point.x + offsetX, point.y + offsetY);
      }
    }

    context.stroke();
  });
}

/** Rellena un triángulo envolvente con el estilo actual. */
function fillWrappedTriangle(
  context: CanvasRenderingContext2D,
  size: number,
  points: readonly [TexturePoint, TexturePoint, TexturePoint],
): void {
  const [apex, left, right] = points;

  forEachWrapOffset(size, (offsetX, offsetY) => {
    context.beginPath();
    context.moveTo(apex.x + offsetX, apex.y + offsetY);
    context.lineTo(left.x + offsetX, left.y + offsetY);
    context.lineTo(right.x + offsetX, right.y + offsetY);
    context.closePath();
    context.fill();
  });
}

/**
 * Envoltorio común de un motivo.
 *
 * Descarta tamaños no finitos o no positivos (no lanza por datos del usuario),
 * escala las medidas respecto al tile de referencia, deriva el PRNG de la
 * semilla fija de la variante y deja el contexto como estaba.
 */
function paintTexture(
  context: CanvasRenderingContext2D,
  size: number,
  color: string,
  seed: number,
  draw: (scale: number, random: MapRandom) => void,
): void {
  if (!Number.isFinite(size) || size <= 0) {
    return;
  }

  const scale = size / BRUSH_TEXTURE_TILE_SIZE;
  const random = createMapRandom(seed);

  context.save();

  try {
    context.fillStyle = color;
    context.strokeStyle = color;
    context.globalAlpha = 1;
    draw(scale, random);
  } finally {
    context.restore();
  }
}

/** Grano por defecto: puntos finos que dan textura de papel. */
function paintGrain(
  context: CanvasRenderingContext2D,
  size: number,
  color: string,
): void {
  paintTexture(context, size, color, TEXTURE_SEEDS.grain, (scale, random) => {
    const dots = Math.max(1, Math.round(140 * scale * scale));

    for (let index = 0; index < dots; index += 1) {
      paintWrappedDot(
        context,
        size,
        random.float(0, size),
        random.float(0, size),
        random.float(0.3, 1) * scale,
        random.float(0.25, 0.8),
      );
    }
  });
}

/** Hierba: matas de trazos cortos que se abren en abanico. */
function paintGrass(
  context: CanvasRenderingContext2D,
  size: number,
  color: string,
): void {
  paintTexture(context, size, color, TEXTURE_SEEDS.grass, (scale, random) => {
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.lineWidth = Math.max(0.6, 1.1 * scale);

    const tufts = Math.max(1, Math.round(22 * scale * scale));

    for (let tuft = 0; tuft < tufts; tuft += 1) {
      const originX = random.float(0, size);
      const originY = random.float(0, size);
      const blades = random.int(3, 5);

      for (let blade = 0; blade < blades; blade += 1) {
        const angle = -Math.PI / 2 + random.float(-0.5, 0.5);
        const length = random.float(2.5, 6) * scale;

        context.globalAlpha = random.float(0.4, 0.9);
        strokeWrappedPolyline(context, size, [
          { x: originX, y: originY },
          {
            x: originX + Math.cos(angle) * length,
            y: originY + Math.sin(angle) * length,
          },
        ]);
      }
    }
  });
}

/** Bosque: copas triangulares con un tronco corto. */
function paintForest(
  context: CanvasRenderingContext2D,
  size: number,
  color: string,
): void {
  paintTexture(context, size, color, TEXTURE_SEEDS.forest, (scale, random) => {
    context.lineCap = 'round';

    const canopies = Math.max(1, Math.round(16 * scale * scale));

    for (let canopy = 0; canopy < canopies; canopy += 1) {
      const centerX = random.float(0, size);
      const centerY = random.float(0, size);
      const height = random.float(7, 13) * scale;
      const halfWidth = height * random.float(0.3, 0.42);
      const baseY = centerY + height / 2;

      context.globalAlpha = random.float(0.3, 0.65);
      fillWrappedTriangle(context, size, [
        { x: centerX, y: centerY - height / 2 },
        { x: centerX - halfWidth, y: baseY },
        { x: centerX + halfWidth, y: baseY },
      ]);

      context.globalAlpha = random.float(0.25, 0.5);
      context.lineWidth = Math.max(0.6, scale);
      strokeWrappedPolyline(context, size, [
        { x: centerX, y: baseY },
        { x: centerX, y: baseY + random.float(1.5, 3) * scale },
      ]);
    }
  });
}

/** Agua: ondas horizontales con periodo que divide el lado del tile. */
function paintWater(
  context: CanvasRenderingContext2D,
  size: number,
  color: string,
): void {
  paintTexture(context, size, color, TEXTURE_SEEDS.water, (scale, random) => {
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.lineWidth = Math.max(0.7, 1.3 * scale);

    // El periodo divide el lado: la onda cierra exacta al repetir en X.
    const period = size / 2;
    const step = period / 8;
    const rows = 7;
    const rowGap = size / rows;
    const amplitude = Math.min(size / 18, rowGap / 3);

    for (let row = 0; row < rows; row += 1) {
      const baseline = (row + 0.5) * rowGap;
      const phase = random.float(0, TWO_PI);
      const points: TexturePoint[] = [];

      for (let x = 0; x <= size + step / 2; x += step) {
        points.push({
          x,
          y: baseline + Math.sin((x / period) * TWO_PI + phase) * amplitude,
        });
      }

      context.globalAlpha = random.float(0.25, 0.6);
      strokeWrappedPolyline(context, size, points);
    }
  });
}

/** Arena: punteado denso y menudo. */
function paintSand(
  context: CanvasRenderingContext2D,
  size: number,
  color: string,
): void {
  paintTexture(context, size, color, TEXTURE_SEEDS.sand, (scale, random) => {
    const grains = Math.max(1, Math.round(320 * scale * scale));

    for (let index = 0; index < grains; index += 1) {
      paintWrappedDot(
        context,
        size,
        random.float(0, size),
        random.float(0, size),
        random.float(0.2, 0.7) * scale,
        random.float(0.2, 0.65),
      );
    }
  });
}

/** Roca: grietas angulares de trazo fino. */
function paintRock(
  context: CanvasRenderingContext2D,
  size: number,
  color: string,
): void {
  paintTexture(context, size, color, TEXTURE_SEEDS.rock, (scale, random) => {
    context.lineCap = 'round';
    context.lineJoin = 'round';

    const cracks = Math.max(1, Math.round(12 * scale * scale));

    for (let crack = 0; crack < cracks; crack += 1) {
      let x = random.float(0, size);
      let y = random.float(0, size);

      const points: TexturePoint[] = [{ x, y }];
      const segments = random.int(3, 5);

      for (let segment = 0; segment < segments; segment += 1) {
        x += random.float(-9, 9) * scale;
        y += random.float(-7, 9) * scale;
        points.push({ x, y });
      }

      context.globalAlpha = random.float(0.25, 0.6);
      context.lineWidth = random.float(0.7, 1.5) * scale;
      strokeWrappedPolyline(context, size, points);
    }
  });
}

/** Nieve: motas suaves con algunos copos más grandes y tenues. */
function paintSnow(
  context: CanvasRenderingContext2D,
  size: number,
  color: string,
): void {
  paintTexture(context, size, color, TEXTURE_SEEDS.snow, (scale, random) => {
    const motes = Math.max(1, Math.round(120 * scale * scale));

    for (let index = 0; index < motes; index += 1) {
      paintWrappedDot(
        context,
        size,
        random.float(0, size),
        random.float(0, size),
        random.float(0.4, 1.5) * scale,
        random.float(0.15, 0.5),
      );
    }

    for (let flake = 0; flake < 6; flake += 1) {
      paintWrappedDot(
        context,
        size,
        random.float(0, size),
        random.float(0, size),
        random.float(1.5, 2.6) * scale,
        random.float(0.1, 0.25),
      );
    }
  });
}

/** Humedal: juncos cortos y charcas punteadas. */
function paintSwamp(
  context: CanvasRenderingContext2D,
  size: number,
  color: string,
): void {
  paintTexture(context, size, color, TEXTURE_SEEDS.swamp, (scale, random) => {
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.lineWidth = Math.max(0.6, 1.2 * scale);

    const reeds = Math.max(1, Math.round(14 * scale * scale));

    for (let reed = 0; reed < reeds; reed += 1) {
      const originX = random.float(0, size);
      const originY = random.float(0, size);
      const height = random.float(4, 9) * scale;

      context.globalAlpha = random.float(0.3, 0.7);
      strokeWrappedPolyline(context, size, [
        { x: originX, y: originY },
        {
          x: originX + random.float(-1.5, 1.5) * scale,
          y: originY - height,
        },
      ]);
    }

    const pools = Math.max(1, Math.round(24 * scale * scale));

    for (let pool = 0; pool < pools; pool += 1) {
      paintWrappedDot(
        context,
        size,
        random.float(0, size),
        random.float(0, size),
        random.float(0.5, 1.4) * scale,
        random.float(0.15, 0.4),
      );
    }
  });
}

/**
 * Pinta un damero de transparencia para la previsualización del borrador.
 *
 * No es una variante del documento: el borrador no crea operaciones (#467) y
 * este patrón solo es una marca visual que nunca se guarda. El número de
 * celdas es par para que el damero cierre al repetirse como patrón.
 */
export function paintEraserTexture(
  context: CanvasRenderingContext2D,
  color: string,
  size: number = BRUSH_TEXTURE_TILE_SIZE,
): void {
  if (!Number.isFinite(size) || size <= 0) {
    return;
  }

  const halfCells = Math.max(1, Math.round(size / (2 * ERASER_CHECKER_CELL)));
  const cells = halfCells * 2;
  const cell = size / cells;

  context.save();

  try {
    context.fillStyle = color;

    for (let row = 0; row < cells; row += 1) {
      for (let column = 0; column < cells; column += 1) {
        context.globalAlpha = (row + column) % 2 === 0 ? 0.32 : 0.1;
        context.beginPath();
        context.rect(column * cell, row * cell, cell, cell);
        context.fill();
      }
    }
  } finally {
    context.restore();
  }
}

const GRAIN_VARIANT: BrushTextureVariant = {
  variant: 0,
  id: 'grain',
  name: 'Grano',
  paint: paintGrain,
};

const GRASS_VARIANT: BrushTextureVariant = {
  variant: 1,
  id: 'grass',
  name: 'Hierba',
  paint: paintGrass,
};

const FOREST_VARIANT: BrushTextureVariant = {
  variant: 2,
  id: 'forest',
  name: 'Bosque',
  paint: paintForest,
};

const WATER_VARIANT: BrushTextureVariant = {
  variant: 3,
  id: 'water',
  name: 'Agua',
  paint: paintWater,
};

const SAND_VARIANT: BrushTextureVariant = {
  variant: 4,
  id: 'sand',
  name: 'Arena',
  paint: paintSand,
};

const ROCK_VARIANT: BrushTextureVariant = {
  variant: 5,
  id: 'rock',
  name: 'Roca',
  paint: paintRock,
};

const SNOW_VARIANT: BrushTextureVariant = {
  variant: 6,
  id: 'snow',
  name: 'Nieve',
  paint: paintSnow,
};

const SWAMP_VARIANT: BrushTextureVariant = {
  variant: 7,
  id: 'swamp',
  name: 'Humedal',
  paint: paintSwamp,
};

/** Catálogo completo, indexado por variant 0..7, en orden. */
export const BRUSH_TEXTURE_VARIANTS: readonly BrushTextureVariant[] = [
  GRAIN_VARIANT,
  GRASS_VARIANT,
  FOREST_VARIANT,
  WATER_VARIANT,
  SAND_VARIANT,
  ROCK_VARIANT,
  SNOW_VARIANT,
  SWAMP_VARIANT,
];

/** Resuelve una variante; desconocida, no entera o no finita → la 0. */
export function resolveBrushTextureVariant(
  variant: number,
): BrushTextureVariant {
  if (!Number.isInteger(variant)) {
    return GRAIN_VARIANT;
  }

  return BRUSH_TEXTURE_VARIANTS[variant] ?? GRAIN_VARIANT;
}

/** Pinta el tile de una variante (máscara teñida con el color) en 2D. */
export function paintBrushTexture(
  context: CanvasRenderingContext2D,
  variant: number,
  color: string,
  size: number = BRUSH_TEXTURE_TILE_SIZE,
): void {
  resolveBrushTextureVariant(variant).paint(context, size, color);
}

/** Petición de patrón repetible para un grupo de pintura. */
export interface BrushTexturePatternRequest {
  readonly context: CanvasRenderingContext2D;
  readonly variant: number;
  readonly color: string;
  readonly opacity: number;
}

/** Dependencias inyectables del cache de patrones. */
export interface BrushTexturePatternCacheOptions {
  readonly createCanvas?: () => HTMLCanvasElement;
}

/** Cache de patrones de textura válidos por contexto 2D. */
export interface BrushTexturePatternCache {
  get(request: BrushTexturePatternRequest): CanvasPattern | null;
  clear(): void;
  size(): number;
}

/** Entrada cacheada: patrón repetible y tile que lo respalda. */
interface BrushTexturePatternEntry {
  readonly pattern: CanvasPattern;
  readonly canvas: HTMLCanvasElement;
}

/** Acota una opacidad a [0, 1]; los valores no finitos caen a 0. */
function clampOpacity(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.min(1, Math.max(0, value));
}

/**
 * Crea el cache de patrones de textura.
 *
 * Un `CanvasPattern` solo es válido en el contexto que lo creó, así que las
 * entradas se guardan en un `WeakMap` por contexto. La opacidad forma parte de
 * la clave porque identifica al grupo de pintura: el patrón se tiñe una sola
 * vez por combinación de variante, color y opacidad normalizada.
 */
export function createBrushTexturePatternCache(
  options?: BrushTexturePatternCacheOptions,
): BrushTexturePatternCache {
  const createCanvas =
    options?.createCanvas ??
    ((): HTMLCanvasElement => document.createElement('canvas'));
  let entriesByContext = new WeakMap<
    CanvasRenderingContext2D,
    Map<string, BrushTexturePatternEntry>
  >();
  const liveEntries = new Set<BrushTexturePatternEntry>();

  /** Crea y pinta el tile de una variante, o `null` si no hay contexto 2D. */
  const createTile = (
    variant: BrushTextureVariant,
    color: string,
  ): HTMLCanvasElement | null => {
    let canvas: HTMLCanvasElement;

    try {
      canvas = createCanvas();
    } catch {
      return null;
    }

    canvas.width = BRUSH_TEXTURE_TILE_SIZE;
    canvas.height = BRUSH_TEXTURE_TILE_SIZE;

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

    try {
      paintBrushTexture(context, variant.variant, color);
    } catch {
      canvas.width = 0;
      canvas.height = 0;
      return null;
    }

    return canvas;
  };

  return {
    get(request) {
      const { context, color, opacity } = request;

      // Entornos de test antiguos sin canvas real: se cae al color plano.
      if (typeof context.createPattern !== 'function') {
        return null;
      }

      // La variante se resuelve antes de la clave: una desconocida comparte
      // entrada con la variante por defecto.
      const resolved = resolveBrushTextureVariant(request.variant);
      const normalizedOpacity = Math.round(clampOpacity(opacity) * 1000) / 1000;
      const key =
        `${resolved.variant}\u0000${color.toLowerCase()}` +
        `\u0000${normalizedOpacity}`;
      let contextEntries = entriesByContext.get(context);

      if (contextEntries === undefined) {
        contextEntries = new Map();
        entriesByContext.set(context, contextEntries);
      }

      const cached = contextEntries.get(key);

      if (cached !== undefined) {
        return cached.pattern;
      }

      const tile = createTile(resolved, color);

      if (tile === null) {
        return null;
      }

      let pattern: CanvasPattern | null;

      try {
        pattern = context.createPattern(tile, 'repeat');
      } catch {
        pattern = null;
      }

      if (pattern === null) {
        tile.width = 0;
        tile.height = 0;
        return null;
      }

      const entry: BrushTexturePatternEntry = { pattern, canvas: tile };

      contextEntries.set(key, entry);
      liveEntries.add(entry);

      return pattern;
    },
    clear() {
      for (const entry of liveEntries) {
        entry.canvas.width = 0;
        entry.canvas.height = 0;
      }

      liveEntries.clear();
      entriesByContext = new WeakMap();
    },
    size() {
      return liveEntries.size;
    },
  };
}
