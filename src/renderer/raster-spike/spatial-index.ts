/**
 * Rejilla espacial del spike.
 *
 * Indexa los bboxes derivados de las operaciones para responder rápido a
 * «¿qué operaciones intersectan esta región?». Es la base del deshacer por
 * rectángulo sucio y del repintado parcial de una capa.
 *
 * La rejilla no tiene límites fijos: la clave de celda se calcula con `floor`
 * sobre las coordenadas, así que acepta rectángulos fuera del documento y
 * regiones negativas sin casos especiales.
 */
import type { RasterOperation, RasterRect } from './contracts';
import { operationBounds, rectsIntersect } from './geometry';

/** Entrada indexada; conserva el orden de inserción para repintar igual. */
export interface SpatialIndexEntry<T> {
  readonly value: T;
  readonly bbox: RasterRect;
  readonly sequence: number;
}

interface MutableEntry<T> extends SpatialIndexEntry<T> {
  removed: boolean;
}

/** Tamaño de celda por defecto en píxeles del documento. */
export const DEFAULT_SPATIAL_CELL_SIZE = 256;

function cellKey(cellX: number, cellY: number): string {
  return `${cellX}:${cellY}`;
}

function cellRange(
  start: number,
  length: number,
  cellSize: number,
): readonly [number, number] {
  const first = Math.floor(start / cellSize);
  const last =
    Math.ceil((start + Math.max(length, Number.EPSILON)) / cellSize) - 1;

  return [first, last];
}

/** Rejilla espacial genérica. */
export class SpatialGrid<T> {
  private readonly cells = new Map<string, MutableEntry<T>[]>();
  private readonly entries = new Map<T, MutableEntry<T>>();
  private nextSequence = 0;

  constructor(private readonly cellSize: number = DEFAULT_SPATIAL_CELL_SIZE) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new Error('El tamaño de celda debe ser un número positivo.');
    }
  }

  /** Número de entradas vivas. */
  get size(): number {
    return this.entries.size;
  }

  /** Inserta un valor con su bbox; el valor debe ser único. */
  insert(value: T, bbox: RasterRect): SpatialIndexEntry<T> {
    if (this.entries.has(value)) {
      throw new Error('El valor ya está indexado.');
    }

    const entry: MutableEntry<T> = {
      value,
      bbox,
      sequence: this.nextSequence,
      removed: false,
    };
    this.nextSequence += 1;
    this.entries.set(value, entry);

    const [firstX, lastX] = cellRange(bbox.x, bbox.width, this.cellSize);
    const [firstY, lastY] = cellRange(bbox.y, bbox.height, this.cellSize);

    for (let cellX = firstX; cellX <= lastX; cellX += 1) {
      for (let cellY = firstY; cellY <= lastY; cellY += 1) {
        const key = cellKey(cellX, cellY);
        const bucket = this.cells.get(key);

        if (bucket === undefined) {
          this.cells.set(key, [entry]);
        } else {
          bucket.push(entry);
        }
      }
    }

    return entry;
  }

  /** Elimina un valor. Las celdas conservan la entrada marcada como borrada. */
  remove(value: T): boolean {
    const entry = this.entries.get(value);

    if (entry === undefined) {
      return false;
    }

    entry.removed = true;
    this.entries.delete(value);
    return true;
  }

  /** Entradas cuyo bbox intersecta el rectángulo, en orden de inserción. */
  query(rect: RasterRect): readonly SpatialIndexEntry<T>[] {
    if (!(rect.width > 0) || !(rect.height > 0)) {
      return [];
    }

    const [firstX, lastX] = cellRange(rect.x, rect.width, this.cellSize);
    const [firstY, lastY] = cellRange(rect.y, rect.height, this.cellSize);
    const visited = new Set<MutableEntry<T>>();
    const result: MutableEntry<T>[] = [];

    for (let cellX = firstX; cellX <= lastX; cellX += 1) {
      for (let cellY = firstY; cellY <= lastY; cellY += 1) {
        const bucket = this.cells.get(cellKey(cellX, cellY));

        if (bucket === undefined) {
          continue;
        }

        for (const entry of bucket) {
          if (entry.removed || visited.has(entry)) {
            continue;
          }

          visited.add(entry);

          if (rectsIntersect(entry.bbox, rect)) {
            result.push(entry);
          }
        }
      }
    }

    result.sort((a, b) => a.sequence - b.sequence);
    return result;
  }

  /** Todas las entradas vivas en orden de inserción. */
  all(): readonly SpatialIndexEntry<T>[] {
    return [...this.entries.values()].sort((a, b) => a.sequence - b.sequence);
  }

  /** Vacía la rejilla. */
  clear(): void {
    this.cells.clear();
    this.entries.clear();
    this.nextSequence = 0;
  }
}

/** Construye el índice de operaciones a partir de sus bboxes derivados. */
export function buildOperationIndex(
  operations: readonly RasterOperation[],
  cellSize: number = DEFAULT_SPATIAL_CELL_SIZE,
): SpatialGrid<RasterOperation> {
  const index = new SpatialGrid<RasterOperation>(cellSize);

  for (const operation of operations) {
    index.insert(operation, operationBounds(operation));
  }

  return index;
}
