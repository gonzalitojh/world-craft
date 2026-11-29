/**
 * Historial de snapshots del editor de mapas (#154).
 *
 * Guarda documentos inmutables en una pila lineal con índice de posición. Los
 * pasos antiguos se descartan al superar el número máximo o el presupuesto de
 * bytes. No clona ni muta los documentos: el documento v2 ya es inmutable.
 *
 * Un `push` después de un `undo` descarta la rama de rehacer; mientras no haya
 * un `push` nuevo, `redo` puede recuperar los pasos descartados visualmente.
 */
import {
  serializeMapDocumentCompact,
  type MapDocument,
} from '../../../shared/maps/document';

/** Límites por defecto del historial. */
export const MAP_HISTORY_MAX_STEPS = 50;
export const MAP_HISTORY_MAX_BYTES = 32 * 1024 * 1024;

/** Opciones del historial. */
export interface MapEditorHistoryOptions {
  /** Máximo de snapshots, incluido el actual. */
  readonly maxSteps?: number | undefined;
  /** Presupuesto total en bytes. */
  readonly maxBytes?: number | undefined;
  /** Medidor inyectable para pruebas y documentos grandes. */
  readonly byteLength?: ((document: MapDocument) => number) | undefined;
}

/** Controlador del historial. */
export interface MapEditorHistory {
  readonly push: (document: MapDocument) => void;
  readonly undo: () => MapDocument | null;
  readonly redo: () => MapDocument | null;
  readonly current: () => MapDocument;
  readonly canUndo: () => boolean;
  readonly canRedo: () => boolean;
  readonly reset: (document: MapDocument) => void;
  readonly clear: () => void;
  /** Número de snapshots conservados. */
  readonly size: () => number;
}

interface HistoryEntry {
  readonly document: MapDocument;
  readonly bytes: number;
}

function defaultByteLength(document: MapDocument): number {
  return new TextEncoder().encode(serializeMapDocumentCompact(document))
    .byteLength;
}

function normalizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(1, Math.floor(value));
}

/**
 * Crea un historial con el documento inicial como único paso.
 *
 * El documento inicial nunca se descarta por presupuesto: un documento que ya
 * supera el límite de bytes se conserva para no dejar el editor sin estado.
 */
export function createEditorHistory(
  initial: MapDocument,
  options: MapEditorHistoryOptions = {},
): MapEditorHistory {
  const maxSteps = normalizeLimit(options.maxSteps, MAP_HISTORY_MAX_STEPS);
  const maxBytes = normalizeLimit(options.maxBytes, MAP_HISTORY_MAX_BYTES);
  const measure = options.byteLength ?? defaultByteLength;
  let entries: HistoryEntry[] = [
    { document: initial, bytes: measure(initial) },
  ];
  let index = 0;

  const totalBytes = (): number =>
    entries.reduce((total, entry) => total + entry.bytes, 0);

  const trim = (): void => {
    while (entries.length > maxSteps) {
      entries = entries.slice(1);
      index = Math.max(0, index - 1);
    }

    while (entries.length > 1 && totalBytes() > maxBytes) {
      entries = entries.slice(1);
      index = Math.max(0, index - 1);
    }
  };

  const current = (): MapDocument => {
    const entry = entries[index];

    if (entry === undefined) {
      // Invariante: siempre queda al menos el snapshot actual.
      return initial;
    }

    return entry.document;
  };

  return {
    push(document) {
      if (document === current()) {
        return;
      }

      entries = [
        ...entries.slice(0, index + 1),
        {
          document,
          bytes: measure(document),
        },
      ];
      index = entries.length - 1;
      trim();
    },
    undo() {
      if (index === 0) {
        return null;
      }

      index -= 1;

      return current();
    },
    redo() {
      if (index >= entries.length - 1) {
        return null;
      }

      index += 1;

      return current();
    },
    current,
    canUndo: () => index > 0,
    canRedo: () => index < entries.length - 1,
    reset(document) {
      entries = [{ document, bytes: measure(document) }];
      index = 0;
    },
    clear() {
      entries = [{ document: current(), bytes: measure(current()) }];
      index = 0;
    },
    size: () => entries.length,
  };
}
