import { describe, expect, it } from 'vitest';

import {
  UndoHistory,
  planUndoAction,
  regionSnapshotBytes,
  type RegionSnapshot,
} from '@/renderer/raster-spike/undo-plan';
import { brushOperation, stampOperation } from './fixtures';

function snapshot(width: number, height: number, fill = 0): RegionSnapshot {
  return {
    rect: { x: 0, y: 0, width, height },
    pixels: new Uint8ClampedArray(width * height * 4).fill(fill),
  };
}

describe('historial y snapshots', () => {
  it('deshace y rehace en orden LIFO', () => {
    const history = new UndoHistory('dirty-replay', 1_000);
    const first = brushOperation({ id: 'a' });
    const second = stampOperation({ id: 'b' });

    history.record(first, { x: 0, y: 0, width: 10, height: 10 }, null);
    history.record(second, { x: 0, y: 0, width: 10, height: 10 }, null);

    expect(history.undo()?.operation).toBe(second);
    expect(history.undo()?.operation).toBe(first);
    expect(history.undo()).toBeNull();
    expect(history.redo()?.operation).toBe(first);
    expect(history.redo()?.operation).toBe(second);
    expect(history.redo()).toBeNull();
  });

  it('descarta la rama de rehacer al registrar un commit nuevo', () => {
    const history = new UndoHistory('dirty-replay', 1_000);
    const first = brushOperation({ id: 'a' });
    const second = brushOperation({ id: 'b' });
    const branch = brushOperation({ id: 'c' });

    history.record(first, { x: 0, y: 0, width: 10, height: 10 }, null);
    history.record(second, { x: 0, y: 0, width: 10, height: 10 }, null);
    history.undo();
    expect(history.redoCount).toBe(1);

    history.record(branch, { x: 0, y: 0, width: 10, height: 10 }, null);

    expect(history.redoCount).toBe(0);
    expect(history.undo()?.operation).toBe(branch);
    expect(history.undo()?.operation).toBe(first);
  });

  it('solo captura snapshots con la estrategia de región', () => {
    const dirty = new UndoHistory('dirty-replay', 10_000);
    const layer = new UndoHistory('layer-replay', 10_000);
    const region = new UndoHistory('region-snapshot', 10_000);
    const rect = { x: 0, y: 0, width: 10, height: 10 };

    expect(dirty.canStoreSnapshot(rect)).toBe(false);
    expect(layer.canStoreSnapshot(rect)).toBe(false);
    expect(region.canStoreSnapshot(rect)).toBe(true);

    dirty.record(brushOperation(), rect, snapshot(10, 10));
    layer.record(brushOperation(), rect, snapshot(10, 10));
    region.record(brushOperation(), rect, snapshot(10, 10));

    expect(dirty.undo()?.snapshot).toBeNull();
    expect(layer.undo()?.snapshot).toBeNull();
    expect(region.undo()?.snapshot).not.toBeNull();
    expect(region.snapshotBytes).toBe(400);
  });

  it('respeta el presupuesto y libera los snapshots más antiguos', () => {
    const history = new UndoHistory('region-snapshot', 800);
    const rect = { x: 0, y: 0, width: 10, height: 10 };

    expect(history.canStoreSnapshot(rect)).toBe(true);
    history.record(brushOperation({ id: 'a' }), rect, snapshot(10, 10));
    expect(history.snapshotBytes).toBe(400);

    expect(history.canStoreSnapshot(rect)).toBe(true);
    history.record(brushOperation({ id: 'b' }), rect, snapshot(10, 10));
    expect(history.snapshotBytes).toBe(800);

    expect(history.canStoreSnapshot(rect)).toBe(true);
    history.record(brushOperation({ id: 'c' }), rect, snapshot(10, 10));
    expect(history.snapshotBytes).toBe(800);

    expect(history.undo()?.snapshot).not.toBeNull();
    expect(history.undo()?.snapshot).not.toBeNull();
    expect(history.undo()?.snapshot).toBeNull();
  });

  it('nunca captura un snapshot mayor que el presupuesto', () => {
    const history = new UndoHistory('region-snapshot', 100);
    const rect = { x: 0, y: 0, width: 10, height: 10 };

    expect(regionSnapshotBytes(rect)).toBe(400);
    expect(history.canStoreSnapshot(rect)).toBe(false);
    history.record(brushOperation(), rect, snapshot(10, 10));
    expect(history.snapshotBytes).toBe(0);
    expect(history.undo()?.snapshot).toBeNull();
  });

  it('libera los snapshots de la rama de rehacer al registrar', () => {
    const history = new UndoHistory('region-snapshot', 800);
    const rect = { x: 0, y: 0, width: 10, height: 10 };

    history.record(brushOperation({ id: 'a' }), rect, snapshot(10, 10));
    history.record(brushOperation({ id: 'b' }), rect, snapshot(10, 10));
    history.undo();
    expect(history.snapshotBytes).toBe(800);

    history.record(brushOperation({ id: 'c' }), rect, snapshot(10, 10));
    expect(history.snapshotBytes).toBe(800);
  });

  it('planifica la acción según la estrategia y el snapshot disponible', () => {
    const operation = brushOperation();
    const rect = { x: 1, y: 2, width: 30, height: 40 };
    const withSnapshot = {
      operation,
      dirtyRect: rect,
      snapshot: snapshot(30, 40),
    };
    const withoutSnapshot = { ...withSnapshot, snapshot: null };

    expect(planUndoAction(withSnapshot, 'layer-replay')).toEqual({
      kind: 'replay-layer',
      layerId: 'terrain',
      operationId: operation.id,
    });
    expect(planUndoAction(withSnapshot, 'dirty-replay')).toEqual({
      kind: 'replay-region',
      rect,
      operationId: operation.id,
    });
    expect(planUndoAction(withSnapshot, 'region-snapshot')).toEqual({
      kind: 'restore-snapshot',
      snapshot: withSnapshot.snapshot,
      operationId: operation.id,
    });
    expect(planUndoAction(withoutSnapshot, 'region-snapshot')).toEqual({
      kind: 'replay-region',
      rect,
      operationId: operation.id,
    });
  });

  it('vacía el historial', () => {
    const history = new UndoHistory('region-snapshot', 1_000);
    history.record(
      brushOperation(),
      { x: 0, y: 0, width: 10, height: 10 },
      snapshot(10, 10),
    );
    history.clear();

    expect(history.undoCount).toBe(0);
    expect(history.redoCount).toBe(0);
    expect(history.snapshotBytes).toBe(0);
  });
});
