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
 *   reduce el espaciado y `roughness` desplaza y varía radio y alfa.
 *
 * La garantía de igualdad es para la misma build: los cálculos usan
 * `Math.hypot`/`Math.sqrt`, que pueden diferir en el último bit entre motores
 * JavaScript. Donde importa, los tests usan tolerancia 1e-9.
 */
import type { MapV4BrushOperation, MapV4Point } from './document-v4';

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

/** Número máximo de dabs por operación para acotar tiempo y memoria. */
export const MAP_V4_BRUSH_MAX_DABS = 512;

/** Un dab circular del pincel en coordenadas del documento. */
export interface MapBrushDab {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly alpha: number;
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

/**
 * Dabs deterministas de un trazo libre.
 *
 * La separación parte del radio del pincel y se divide por `density` (más
 * densidad, más dabs); la longitud total impone un suelo para no superar
 * `MAP_V4_BRUSH_MAX_DABS`. La rugosidad usa el PRNG de la operación para
 * desplazar el centro y variar radio y alfa. El primer y el último dab son
 * exactos y sin jitter para que el trazo empiece y termine donde se dibujó.
 *
 * `alpha` es el factor de variación por dab; la opacidad de la operación la
 * aplica el motor al componer la capa.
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

  let totalLength = 0;

  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];

    if (previous !== undefined && current !== undefined) {
      totalLength += distance(previous, current);
    }
  }

  const spacing = Math.max(
    0.5,
    (baseRadius * 0.45) / density,
    totalLength / MAP_V4_BRUSH_MAX_DABS,
  );
  const random = createMapRandom(operation.seed);
  const dabs: MapBrushDab[] = [];
  const intermediateLimit = MAP_V4_BRUSH_MAX_DABS - 1;
  let saturated = false;

  const pushDab = (point: MapV4Point, jitter: boolean): boolean => {
    if (dabs.length >= intermediateLimit) {
      return false;
    }

    let x = point.x;
    let y = point.y;
    let radius = baseRadius;
    let alpha = 1;

    if (jitter && roughness > 0) {
      const jitterRadius = baseRadius * roughness * 0.4;
      x += random.float(-jitterRadius, jitterRadius);
      y += random.float(-jitterRadius, jitterRadius);
      radius *= 1 + random.float(-0.25, 0.25) * roughness;
      alpha = 1 - random.float(0, 0.2) * roughness;
    }

    dabs.push({ x, y, radius: Math.max(0.5, radius), alpha });
    return true;
  };

  if (!pushDab(first, false)) {
    return dabs;
  }

  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];

    if (start === undefined || end === undefined) {
      continue;
    }

    const length = distance(start, end);
    const steps = Math.max(1, Math.ceil(length / spacing));

    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      const point = {
        x: start.x + (end.x - start.x) * t,
        y: start.y + (end.y - start.y) * t,
      };

      if (!pushDab(point, true)) {
        saturated = true;
        break;
      }
    }

    if (saturated) {
      break;
    }
  }

  const last = points[points.length - 1];

  if (last !== undefined) {
    const finalDab: MapBrushDab = {
      x: last.x,
      y: last.y,
      radius: baseRadius,
      alpha: 1,
    };

    if (dabs.length < MAP_V4_BRUSH_MAX_DABS) {
      dabs.push(finalDab);
    } else {
      dabs[MAP_V4_BRUSH_MAX_DABS - 1] = finalDab;
    }
  }

  return dabs;
}

/** Sinónimo explícito de `mapBrushDabs` para consumidores de v4. */
export const mapBrushDabsV4 = mapBrushDabs;
