/**
 * Historial y planificación del deshacer.
 *
 * Los motores no guardan snapshots completos del lienzo. Esta pieza decide, sin
 * DOM, qué registra cada commit y qué acción ejecuta el deshacer:
 *
 * - `layer-replay`: repintar la capa completa.
 * - `dirty-replay`: repintar solo el rectángulo sucio con el índice espacial.
 * - `region-snapshot`: restaurar los píxeles de la región, con un tope de
 *   memoria; si el snapshot no cabe, cae a `dirty-replay`.
 */
import type {
  RasterLayerId,
  RasterOperation,
  RasterRect,
  RasterUndoStrategy,
} from './contracts';

/** Píxeles RGBA copiados de una región de una capa. */
export interface RegionSnapshot {
  readonly rect: RasterRect;
  readonly pixels: Uint8ClampedArray;
}

/** Commit registrado por el historial. */
export interface HistoryRecord {
  readonly operation: RasterOperation;
  readonly dirtyRect: RasterRect;
  /** Mutable solo para que el historial pueda liberar memoria. */
  snapshot: RegionSnapshot | null;
}

/** Acción que debe ejecutar el motor al deshacer. */
export type UndoAction =
  | {
      readonly kind: 'replay-layer';
      readonly layerId: RasterLayerId;
      readonly operationId: string;
    }
  | {
      readonly kind: 'replay-region';
      readonly rect: RasterRect;
      readonly operationId: string;
    }
  | {
      readonly kind: 'restore-snapshot';
      readonly snapshot: RegionSnapshot;
      readonly operationId: string;
    };

/** Bytes que ocupa una región RGBA antes de capturarla. */
export function regionSnapshotBytes(rect: RasterRect): number {
  const width = Math.max(0, Math.ceil(rect.width));
  const height = Math.max(0, Math.ceil(rect.height));

  return width * height * 4;
}

/** Elige la acción de deshacer para un registro y una estrategia. */
export function planUndoAction(
  record: HistoryRecord,
  strategy: RasterUndoStrategy,
): UndoAction {
  if (strategy === 'layer-replay') {
    return {
      kind: 'replay-layer',
      layerId: record.operation.layerId,
      operationId: record.operation.id,
    };
  }

  if (strategy === 'region-snapshot' && record.snapshot !== null) {
    return {
      kind: 'restore-snapshot',
      snapshot: record.snapshot,
      operationId: record.operation.id,
    };
  }

  return {
    kind: 'replay-region',
    rect: record.dirtyRect,
    operationId: record.operation.id,
  };
}

/** Historial LIFO con presupuesto de snapshots. */
export class UndoHistory {
  private undoRecords: HistoryRecord[] = [];
  private redoRecords: HistoryRecord[] = [];
  private storedSnapshotBytes = 0;

  constructor(
    private readonly strategy: RasterUndoStrategy,
    private readonly snapshotBudgetBytes: number,
  ) {
    if (!Number.isFinite(snapshotBudgetBytes) || snapshotBudgetBytes < 0) {
      throw new Error('El presupuesto de snapshots debe ser positivo.');
    }
  }

  get undoCount(): number {
    return this.undoRecords.length;
  }

  get redoCount(): number {
    return this.redoRecords.length;
  }

  get snapshotBytes(): number {
    return this.storedSnapshotBytes;
  }

  /**
   * Decide si merece la pena capturar un snapshot para este rectángulo.
   *
   * Si hace falta, descarta snapshots antiguos (los más antiguos primero) para
   * no superar el tope. Un snapshot mayor que el presupuesto nunca se captura.
   */
  canStoreSnapshot(rect: RasterRect): boolean {
    if (this.strategy !== 'region-snapshot') {
      return false;
    }

    const bytes = regionSnapshotBytes(rect);

    if (bytes <= 0 || bytes > this.snapshotBudgetBytes) {
      return false;
    }

    this.evictUntilFits(bytes);
    return this.storedSnapshotBytes + bytes <= this.snapshotBudgetBytes;
  }

  /**
   * Registra un commit y descarta la rama de rehacer.
   *
   * Acepta un snapshot solo si la estrategia lo permite y cabe; en caso
   * contrario el registro cae a repintado por región.
   */
  record(
    operation: RasterOperation,
    dirtyRect: RasterRect,
    snapshot: RegionSnapshot | null,
  ): void {
    this.clearRedo();
    const accepted = this.acceptSnapshot(snapshot);
    this.undoRecords.push({
      operation,
      dirtyRect,
      snapshot: accepted,
    });
  }

  /** Mueve el último commit a la pila de rehacer. */
  undo(): HistoryRecord | null {
    const record = this.undoRecords.pop();

    if (record === undefined) {
      return null;
    }

    this.redoRecords.push(record);
    return record;
  }

  /** Devuelve el último commit deshecho a la pila de deshacer. */
  redo(): HistoryRecord | null {
    const record = this.redoRecords.pop();

    if (record === undefined) {
      return null;
    }

    this.undoRecords.push(record);
    return record;
  }

  /** Vacía ambas pilas y libera la contabilidad de snapshots. */
  clear(): void {
    this.undoRecords = [];
    this.redoRecords = [];
    this.storedSnapshotBytes = 0;
  }

  private acceptSnapshot(
    snapshot: RegionSnapshot | null,
  ): RegionSnapshot | null {
    if (snapshot === null || this.strategy !== 'region-snapshot') {
      return null;
    }

    const bytes = snapshot.pixels.byteLength;

    if (bytes <= 0 || bytes > this.snapshotBudgetBytes) {
      return null;
    }

    this.evictUntilFits(bytes);

    if (this.storedSnapshotBytes + bytes > this.snapshotBudgetBytes) {
      return null;
    }

    this.storedSnapshotBytes += bytes;
    return snapshot;
  }

  private clearRedo(): void {
    for (const record of this.redoRecords) {
      if (record.snapshot !== null) {
        this.storedSnapshotBytes -= record.snapshot.pixels.byteLength;
      }
    }

    this.redoRecords = [];
  }

  private evictUntilFits(bytes: number): void {
    while (this.storedSnapshotBytes + bytes > this.snapshotBudgetBytes) {
      const oldest = this.findOldestSnapshot();

      if (oldest === null) {
        return;
      }

      this.storedSnapshotBytes -= oldest.snapshot?.pixels.byteLength ?? 0;
      oldest.snapshot = null;
    }
  }

  private findOldestSnapshot(): HistoryRecord | null {
    for (const record of this.undoRecords) {
      if (record.snapshot !== null) {
        return record;
      }
    }

    for (const record of this.redoRecords) {
      if (record.snapshot !== null) {
        return record;
      }
    }

    return null;
  }
}
