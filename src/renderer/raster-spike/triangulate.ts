/**
 * Triangulación de caminos para WebGL2.
 *
 * Convierte una polilínea y un ancho en una tira de triángulos con uniones en
 * inglete limitado. Es pura y determinista: no depende de WebGL y se prueba en
 * Node. Los extremos usan la normal del primer/último segmento.
 */
import { RASTER_PATH_MITER_LIMIT, type RasterPoint } from './contracts';

/** Factor máximo del inglete para que las esquinas cerradas no exploten. */
export const PATH_MITER_LIMIT = RASTER_PATH_MITER_LIMIT;

/** Cuadrado unitario para instancing de dabs y sellos (TRIANGLE_STRIP). */
export const UNIT_QUAD_POSITIONS = new Float32Array([
  -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5,
]);

/** Resultado de triangular un camino. */
export interface TriangulatedPath {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly vertexCount: number;
  readonly triangleCount: number;
}

const EMPTY_PATH: TriangulatedPath = {
  positions: new Float32Array(0),
  indices: new Uint32Array(0),
  vertexCount: 0,
  triangleCount: 0,
};

function normalize(x: number, y: number): RasterPoint {
  const length = Math.hypot(x, y);

  if (length < 1e-9) {
    return { x: 0, y: 0 };
  }

  return { x: x / length, y: y / length };
}

function cleanPoints(points: readonly RasterPoint[]): RasterPoint[] {
  const cleaned: RasterPoint[] = [];

  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      continue;
    }

    const previous = cleaned[cleaned.length - 1];

    if (
      previous !== undefined &&
      Math.hypot(point.x - previous.x, point.y - previous.y) < 1e-6
    ) {
      continue;
    }

    cleaned.push({ x: point.x, y: point.y });
  }

  return cleaned;
}

/**
 * Triangula una polilínea con ancho constante.
 *
 * Devuelve posiciones `[x, y]` por vértice e índices de triángulos. Los puntos
 * duplicados o no finitos se descartan; con menos de dos puntos no hay malla.
 */
export function triangulatePath(
  points: readonly RasterPoint[],
  width: number,
): TriangulatedPath {
  const cleaned = cleanPoints(points);

  if (cleaned.length < 2 || !(width > 0)) {
    return EMPTY_PATH;
  }

  const halfWidth = width / 2;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let index = 0; index < cleaned.length; index += 1) {
    const current = cleaned[index];

    if (current === undefined) {
      continue;
    }

    const previous = cleaned[index - 1] ?? current;
    const next = cleaned[index + 1] ?? current;
    const hasPrevious = index > 0;
    const hasNext = index < cleaned.length - 1;
    const directionPrevious = hasPrevious
      ? normalize(current.x - previous.x, current.y - previous.y)
      : normalize(next.x - current.x, next.y - current.y);
    const directionNext = hasNext
      ? normalize(next.x - current.x, next.y - current.y)
      : directionPrevious;
    const normalPrevious = {
      x: -directionPrevious.y,
      y: directionPrevious.x,
    };
    const normalNext = { x: -directionNext.y, y: directionNext.x };
    let miter = normalize(
      normalPrevious.x + normalNext.x,
      normalPrevious.y + normalNext.y,
    );

    if (miter.x === 0 && miter.y === 0) {
      miter = normalNext;
    }

    const denominator = Math.max(
      1 / PATH_MITER_LIMIT,
      miter.x * normalNext.x + miter.y * normalNext.y,
    );
    const offset = {
      x: miter.x * (halfWidth / denominator),
      y: miter.y * (halfWidth / denominator),
    };

    positions.push(current.x + offset.x, current.y + offset.y);
    positions.push(current.x - offset.x, current.y - offset.y);

    if (index > 0) {
      const base = (index - 1) * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    vertexCount: positions.length / 2,
    triangleCount: indices.length / 3,
  };
}
