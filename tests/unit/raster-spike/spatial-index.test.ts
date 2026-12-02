import { describe, expect, it } from 'vitest';

import {
  SpatialGrid,
  buildOperationIndex,
} from '@/renderer/raster-spike/spatial-index';
import { pathOperation, stampOperation } from './fixtures';

const rect = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});

describe('rejilla espacial', () => {
  it('consulta solo las entradas que intersectan la región', () => {
    const grid = new SpatialGrid<string>(64);
    grid.insert('a', rect(0, 0, 10, 10));
    grid.insert('b', rect(60, 60, 20, 20));
    grid.insert('c', rect(200, 200, 10, 10));

    expect(grid.query(rect(5, 5, 5, 5)).map((entry) => entry.value)).toEqual([
      'a',
    ]);
    expect(
      grid.query(rect(50, 50, 40, 40)).map((entry) => entry.value),
    ).toEqual(['b']);
    expect(grid.query(rect(0, 0, 1_000, 1_000))).toHaveLength(3);
  });

  it('deduplica entradas que ocupan varias celdas y respeta el orden', () => {
    const grid = new SpatialGrid<string>(32);
    grid.insert('wide', rect(0, 0, 300, 300));
    grid.insert('small', rect(10, 10, 5, 5));

    const result = grid.query(rect(0, 0, 320, 320));

    expect(result.map((entry) => entry.value)).toEqual(['wide', 'small']);
    expect(result).toHaveLength(2);
  });

  it('elimina entradas y deja de devolverlas', () => {
    const grid = new SpatialGrid<string>(64);
    grid.insert('a', rect(0, 0, 10, 10));
    grid.insert('b', rect(100, 100, 10, 10));

    expect(grid.remove('a')).toBe(true);
    expect(grid.remove('a')).toBe(false);
    expect(grid.size).toBe(1);
    expect(
      grid.query(rect(0, 0, 200, 200)).map((entry) => entry.value),
    ).toEqual(['b']);
  });

  it('acepta regiones negativas y rectángulos vacíos', () => {
    const grid = new SpatialGrid<string>(64);
    grid.insert('negative', rect(-100, -80, 20, 20));

    expect(
      grid.query(rect(-120, -100, 100, 100)).map((entry) => entry.value),
    ).toEqual(['negative']);
    expect(grid.query(rect(0, 0, 0, 10))).toEqual([]);
  });

  it('indexa operaciones con su bbox derivado', () => {
    const first = stampOperation({ id: 'a', x: 100, y: 100 });
    const second = pathOperation({ id: 'b' });
    const index = buildOperationIndex([first, second], 64);

    expect(index.size).toBe(2);
    expect(
      index.query(rect(90, 110, 10, 10)).map((entry) => entry.value.id),
    ).toEqual(['a']);
  });

  it('rechaza valores duplicados y tamaños de celda inválidos', () => {
    const grid = new SpatialGrid<string>(32);
    grid.insert('a', rect(0, 0, 10, 10));

    expect(() => grid.insert('a', rect(0, 0, 10, 10))).toThrow();
    expect(() => new SpatialGrid<string>(0)).toThrow();
  });

  it('vacía la rejilla', () => {
    const grid = new SpatialGrid<string>(32);
    grid.insert('a', rect(0, 0, 10, 10));
    grid.clear();

    expect(grid.size).toBe(0);
    expect(grid.query(rect(0, 0, 100, 100))).toEqual([]);
  });
});
