/**
 * PRNG determinista del spike.
 *
 * Mulberry32 es pequeño, rápido y reproducible entre sesiones y equipos. Todas
 * las escenas, los dabs de pincel y los atlas parten de una semilla entera para
 * que una misma operación pinte siempre los mismos píxeles.
 */

/** Generador pseudoaleatorio determinista. */
export interface RasterRandom {
  next(): number;
  float(min: number, max: number): number;
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  chance(probability: number): boolean;
}

/** Crea un PRNG a partir de una semilla de 32 bits. */
export function createRandom(seed: number): RasterRandom {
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
export function hashString(value: string): number {
  let hash = 0x811c9dc5;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}
