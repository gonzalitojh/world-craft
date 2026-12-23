/**
 * Determinismo del documento v4.
 *
 * Módulo puro: no depende del DOM, Canvas, WebGL ni Electron. Ambos motores
 * (raster y exportación) consumen las mismas secuencias y los mismos dabs, de
 * modo que una operación pinta siempre lo mismo en la misma build.
 *
 * - `createMapRandom` envuelve Mulberry32: pequeño, rápido y reproducible entre
 *   sesiones y equipos.
 * - `hashMapString` deriva semillas estables de identificadores.
 * - `mapBrushDabs` decide los dabs de un trazo sin conocer el motor; `density`
 *   reduce el espaciado y `roughness` desplaza y varía radio, alfa, rotación y
 *   escala.
 *
 * La garantía de igualdad es para la misma build: los cálculos usan
 * `Math.hypot`/`Math.sqrt`, que pueden diferir en el último bit entre motores
 * JavaScript. Donde importa, los tests usan tolerancia 1e-9.
 */
import {
  MAP_DOCUMENT_V4_LIMITS,
  type MapV4BrushOperation,
  type MapV4Point,
} from './document-v4';

/** Generador pseudoaleatorio determinista. */
export interface MapRandom {
  next(): number;
  float(min: number, max: number): number;
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  chance(probability: number): boolean;
}

/** Crea un PRNG a partir de una semilla de 32 bits. */
export function createMapRandom(seed: number): MapRandom {
  let state = seed >>> 0;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };

  const float = (min: number, max: number): number =>
    min + next() * (max - min);

  const int = (min: number, max: number): number => {
    if (max < min) {
      return min;
    }

    return min + Math.floor(next() * (max - min + 1));
  };

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new Error('No se puede elegir un elemento de una lista vacía.');
    }

    const index = Math.floor(next() * items.length);
    const value = items[index];

    if (value === undefined) {
      throw new Error('Índice fuera de la lista.');
    }

    return value;
  };

  const chance = (probability: number): boolean => next() < probability;

  return { next, float, int, pick, chance };
}

/** FNV-1a de 32 bits; estable para derivar semillas de identificadores. */
export function hashMapString(value: string): number {
  let hash = 0x811c9dc5;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}

/**
 * Número máximo de dabs por operación para acotar tiempo y memoria.
 *
 * Se alinea con el máximo de puntos por operación: un trazo con muchos puntos y
 * un recorrido largo necesita más dabs para mantener la continuidad sin truncar
 * el tramo central. Con 4096 dabs, incluso un trazo de decenas de miles de
 * píxeles conserva un espaciado menor que el diámetro del pincel.
 */
export const MAP_V4_BRUSH_MAX_DABS =
  MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation;

/**
 * Un dab circular del pincel en coordenadas del documento.
 *
 * `rotation` (radianes) y `scale` (1 = neutra) son opcionales: solo se rellenan
 * en los dabs intermedios cuando hay rugosidad. Los consumidores que únicamente
 * leen `x`, `y`, `radius` y `alpha` siguen siendo compatibles y su salida no
 * cambia.
 */
export interface MapBrushDab {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly alpha: number;
  /** Rotación del patrón en radianes; ausente si no hay variación. */
  readonly rotation?: number;
  /** Escala del patrón (1 = neutra); ausente si no hay variación. */
  readonly scale?: number;
}

function distance(a: MapV4Point, b: MapV4Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(max, Math.max(min, value));
}

/** Sal de la variación de rotación por dab. */
const DAB_ROTATION_SALT = 0x9e3779b9;
/** Sal de la variación de escala por dab. */
const DAB_SCALE_SALT = 0x85ebca6b;

/**
 * Hash entero de 32 bits normalizado a [0, 1).
 *
 * Mezcla `seed`, el índice del dab y una sal con `Math.imul` (finalizador tipo
 * murmur). No consume el PRNG secuencial: añadir rotación y escala no altera la
 * secuencia de `x`, `y`, radio y alfa, que se mantiene bit a bit igual.
 */
function hashDabUnit(seed: number, index: number, salt: number): number {
  let value = (seed ^ Math.imul(index + 1, 0x9e3779b1) ^ salt) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
  value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
  value = (value ^ (value >>> 15)) >>> 0;
  return value / 4_294_967_296;
}

/**
 * Dabs deterministas de un trazo libre.
 *
 * Los dabs se reparten sobre la **longitud de arco acumulada** de toda la
 * polilínea con un espaciado uniforme: no hay fase que se reinicie en cada
 * segmento ni se duplica el primer punto. El espaciado parte del radio del
 * pincel y se divide por `density` (más densidad, más dabs). El primer dab es
 * exacto en `points[0]` y el último exacto en el extremo final, ambos sin
 * jitter, de modo que el trazo empieza y termina donde se dibujó.
 *
 * El tope `MAP_V4_BRUSH_MAX_DABS` se reconcilia con
 * `MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation` ampliando el espaciado de
 * forma uniforme, nunca truncando el tramo central: si se alcanza el tope, el
 * trazo sigue cubriendo la polilínea completa con menos dabs.
 *
 * La rugosidad usa el PRNG de la operación para desplazar ligeramente el centro
 * y variar radio y alfa de los dabs intermedios; además deriva de `seed` y del
 * índice del dab una rotación y una escala deterministas (sin consumir el
 * PRNG) para romper la uniformidad del patrón. El desplazamiento geométrico es
 * sutil para no romper la silueta continua del trazo. `alpha` es el factor de
 * variación por dab; la opacidad de la operación la aplica el motor al componer
 * la capa.
 */
export function mapBrushDabs(
  operation: MapV4BrushOperation,
): readonly MapBrushDab[] {
  const points = operation.points;
  const first = points[0];

  if (first === undefined) {
    return [];
  }

  const baseRadius = Math.max(0.5, operation.size / 2);
  const roughness = clamp(operation.roughness, 0, 1);
  const density = clamp(operation.density, 0.1, 1);

  if (points.length === 1) {
    return [{ x: first.x, y: first.y, radius: baseRadius, alpha: 1 }];
  }

  const cumulative: number[] = [0];

  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];

    const previousLength = cumulative[index - 1] ?? 0;
    const step =
      previous !== undefined && current !== undefined
        ? distance(previous, current)
        : 0;

    cumulative[index] = previousLength + step;
  }

  const totalLength = cumulative[cumulative.length - 1] ?? 0;

  if (totalLength === 0) {
    return [{ x: first.x, y: first.y, radius: baseRadius, alpha: 1 }];
  }

  // El espaciado se mantiene por debajo de 0,5·r incluso con densidad mínima
  // para que la unión de dabs no muestre muescas.
  const desiredSpacing = Math.max(
    0.5,
    Math.min((baseRadius * 0.2) / density, baseRadius * 0.5),
  );
  const maxIntervals = Math.min(
    MAP_V4_BRUSH_MAX_DABS - 1,
    MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation - 1,
  );
  const intervals = Math.min(
    maxIntervals,
    Math.max(1, Math.ceil(totalLength / desiredSpacing)),
  );

  const random = createMapRandom(operation.seed);
  const dabs: MapBrushDab[] = [
    { x: first.x, y: first.y, radius: baseRadius, alpha: 1 },
  ];

  const pushIntermediate = (point: MapV4Point): void => {
    let x = point.x;
    let y = point.y;
    let radius = baseRadius;
    let alpha = 1;
    let rotation: number | undefined;
    let scale: number | undefined;

    if (roughness > 0) {
      const jitterRadius = baseRadius * roughness * 0.1;
      x += random.float(-jitterRadius, jitterRadius);
      y += random.float(-jitterRadius, jitterRadius);
      radius *= 1 + random.float(-0.1, 0.1) * roughness;
      alpha = 1 - random.float(0, 0.2) * roughness;

      // Índice del dab dentro del trazo: el primero ya está en `dabs`.
      const dabIndex = dabs.length;
      const rotationUnit = hashDabUnit(
        operation.seed,
        dabIndex,
        DAB_ROTATION_SALT,
      );
      const scaleUnit = hashDabUnit(operation.seed, dabIndex, DAB_SCALE_SALT);

      rotation = (rotationUnit * 2 - 1) * (Math.PI / 12) * roughness;
      scale = Math.max(0.05, 1 + (scaleUnit * 2 - 1) * 0.15 * roughness);
    }

    const dabRadius = Math.max(0.5, radius);

    if (rotation !== undefined && scale !== undefined) {
      dabs.push({ x, y, radius: dabRadius, alpha, rotation, scale });
    } else {
      dabs.push({ x, y, radius: dabRadius, alpha });
    }
  };

  // Cursor de dos punteros: los `target` crecen con `index`, así que el
  // segmento solo avanza hacia delante (una sola pasada sobre `points`).
  let cursor = 0;

  for (let index = 1; index < intervals; index += 1) {
    const target = (totalLength * index) / intervals;

    while (
      cursor < points.length - 2 &&
      (cumulative[cursor + 1] ?? 0) < target
    ) {
      cursor += 1;
    }

    // Segmentos de longitud cero (puntos duplicados): avanzar sin dividir.
    while (
      cursor < points.length - 2 &&
      (cumulative[cursor + 1] ?? 0) - (cumulative[cursor] ?? 0) <= 0
    ) {
      cursor += 1;
    }

    const start = points[cursor];
    const end = points[cursor + 1];
    const startLength = cumulative[cursor];
    const endLength = cumulative[cursor + 1];

    if (
      start === undefined ||
      end === undefined ||
      startLength === undefined ||
      endLength === undefined
    ) {
      continue;
    }

    const segmentLength = endLength - startLength;
    const t =
      segmentLength > 0
        ? clamp((target - startLength) / segmentLength, 0, 1)
        : 0;

    pushIntermediate({
      x: start.x + (end.x - start.x) * t,
      y: start.y + (end.y - start.y) * t,
    });
  }

  const last = points[points.length - 1];

  if (last !== undefined) {
    dabs.push({ x: last.x, y: last.y, radius: baseRadius, alpha: 1 });
  }

  return dabs;
}

/** Sinónimo explícito de `mapBrushDabs` para consumidores de v4. */
export const mapBrushDabsV4 = mapBrushDabs;
