/**
 * Controlador puro de autoguardado del editor de mapas (#154).
 *
 * No conoce React, MapLibre ni el IPC: recibe una función `save` y los
 * temporizadores por inyección, y notifica el estado con `onState`. Reglas:
 * - Debounce de 1.200 ms y `maxWait` de 5.000 ms.
 * - Una sola escritura en vuelo; los cambios nuevos esperan a la siguiente.
 * - Reintentos automáticos de 2, 5 y 10 s y, después, estado `error`.
 * - Un conflicto detiene los reintentos y nunca sobrescribe.
 * - `dispose` cancela temporizadores y descarta respuestas en vuelo.
 */
import type { MapDocument } from '../../../shared/maps/document';

/** Estados visibles del guardado. */
export type MapAutosaveState =
  'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';

/** Resultado de una escritura. */
export type MapAutosaveSaveResult =
  | { readonly status: 'saved'; readonly revision: number }
  | { readonly status: 'conflict'; readonly revision: number }
  | { readonly status: 'error' };

/** Retrasos de reintento por defecto, en milisegundos. */
export const MAP_AUTOSAVE_DEBOUNCE_MS = 1_200;
export const MAP_AUTOSAVE_MAX_WAIT_MS = 5_000;
export const MAP_AUTOSAVE_RETRY_DELAYS_MS = Object.freeze([
  2_000, 5_000, 10_000,
]);

/** Instantánea del estado del controlador. */
export interface MapAutosaveSnapshot {
  readonly state: MapAutosaveState;
  /** Última revisión confirmada por el guardado. */
  readonly revision: number;
  /** Hay cambios pendientes de escribir. */
  readonly dirty: boolean;
  /** Hora del último guardado confirmado, o `null`. */
  readonly lastSavedAt: number | null;
  /** Reintentos consumidos en el ciclo de error actual. */
  readonly attempts: number;
}

/** Opciones del controlador. */
export interface MapAutosaveOptions<TDocument = MapDocument> {
  readonly save: (
    document: TDocument,
    baseRevision: number,
  ) => Promise<MapAutosaveSaveResult>;
  readonly initialRevision: number;
  readonly debounceMs?: number | undefined;
  readonly maxWaitMs?: number | undefined;
  readonly retryDelaysMs?: readonly number[] | undefined;
  readonly now?: (() => number) | undefined;
  readonly setTimeout?:
    ((handler: () => void, delayMs: number) => unknown) | undefined;
  readonly clearTimeout?: ((handle: unknown) => void) | undefined;
  readonly onState?: ((snapshot: MapAutosaveSnapshot) => void) | undefined;
}

/** Controlador de autoguardado. */
export interface MapAutosaveController<TDocument = MapDocument> {
  /** Marca un documento sucio y reinicia el debounce. */
  readonly schedule: (document: TDocument) => void;
  /** Fuerza el guardado pendiente (Ctrl+S). Resuelve cuando termina el intento. */
  readonly flush: () => Promise<void>;
  /** Registra un guardado externo confirmado. */
  readonly markSaved: (revision: number) => void;
  /** Detiene el controlador en conflicto sin sobrescribir. */
  readonly setConflict: (revision: number) => void;
  /** Reintenta tras un error definitivo. */
  readonly retry: () => Promise<void>;
  /** Cancela temporizadores y descarta respuestas en vuelo. */
  readonly dispose: () => void;
  readonly getState: () => MapAutosaveSnapshot;
}

type TimeoutHandle = unknown;

/**
 * Mensaje `assertive` que corresponde a una transición de guardado.
 *
 * Devuelve `null` si la alerta no cambia, `''` si debe limpiarse y el mensaje
 * si hay que anunciarlo. La alerta solo existe mientras el estado sea `error`:
 * al salir de él se limpia, de modo que un error idéntico repetido (reintento
 * manual o automático) desmonta y vuelve a montar la región `role="alert"` y
 * se anuncia otra vez (L4 de QA).
 */
export function resolveSaveAlert(
  state: MapAutosaveState,
  previous: MapAutosaveState,
  message: string,
): string | null {
  if (state === 'error') {
    return previous === 'error' ? null : message;
  }

  return previous === 'error' ? '' : null;
}

function nonNegative(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(0, value);
}

/**
 * Crea el controlador de autoguardado.
 *
 * El guardado en vuelo recibe siempre la última revisión confirmada como
 * `baseRevision`; una respuesta de conflicto actualiza la revisión conocida y
 * bloquea las escrituras posteriores hasta recargar o resolver.
 */
export function createMapAutosave<TDocument = MapDocument>(
  options: MapAutosaveOptions<TDocument>,
): MapAutosaveController<TDocument> {
  const debounceMs = nonNegative(options.debounceMs, MAP_AUTOSAVE_DEBOUNCE_MS);
  const maxWaitMs = nonNegative(options.maxWaitMs, MAP_AUTOSAVE_MAX_WAIT_MS);
  const retryDelays =
    options.retryDelaysMs === undefined
      ? MAP_AUTOSAVE_RETRY_DELAYS_MS
      : options.retryDelaysMs;
  const now = options.now ?? (() => Date.now());
  const setTimeoutFn =
    options.setTimeout ??
    ((handler: () => void, delayMs: number) =>
      globalThis.setTimeout(handler, delayMs));
  const clearTimeoutFn =
    options.clearTimeout ??
    ((handle: TimeoutHandle) => {
      globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
    });

  let state: MapAutosaveState = 'idle';
  let revision = options.initialRevision;
  let dirtyDocument: TDocument | null = null;
  let lastSavedAt: number | null = null;
  let attempts = 0;
  let debounceTimer: TimeoutHandle | null = null;
  let maxWaitTimer: TimeoutHandle | null = null;
  let retryTimer: TimeoutHandle | null = null;
  let inFlight: Promise<void> | null = null;
  let disposed = false;

  const blocked = (): boolean => disposed || state === 'conflict';

  const snapshot = (): MapAutosaveSnapshot => ({
    state,
    revision,
    dirty: dirtyDocument !== null,
    lastSavedAt,
    attempts,
  });

  const emit = (): void => {
    options.onState?.(snapshot());
  };

  const clearTimer = (timer: TimeoutHandle | null): null => {
    if (timer !== null) {
      clearTimeoutFn(timer);
    }

    return null;
  };

  const clearWaitTimers = (): void => {
    debounceTimer = clearTimer(debounceTimer);
    maxWaitTimer = clearTimer(maxWaitTimer);
    retryTimer = clearTimer(retryTimer);
  };

  const startDebounce = (): void => {
    debounceTimer = clearTimer(debounceTimer);
    debounceTimer = setTimeoutFn(() => {
      debounceTimer = null;
      maxWaitTimer = clearTimer(maxWaitTimer);
      void performSave();
    }, debounceMs);

    if (maxWaitTimer === null) {
      maxWaitTimer = setTimeoutFn(() => {
        maxWaitTimer = null;
        debounceTimer = clearTimer(debounceTimer);
        void performSave();
      }, maxWaitMs);
    }
  };

  const finishWithError = (): void => {
    if (disposed) {
      return;
    }

    if (attempts < retryDelays.length) {
      const delay = retryDelays[attempts] ?? 0;

      attempts += 1;
      // Mientras reintenta, la interfaz mantiene «Guardando…».
      state = 'saving';
      emit();
      retryTimer = setTimeoutFn(() => {
        retryTimer = null;
        void performSave();
      }, delay);
      return;
    }

    state = 'error';
    emit();
  };

  const performSave = (): Promise<void> => {
    if (blocked()) {
      return Promise.resolve();
    }

    if (inFlight !== null) {
      return inFlight;
    }

    const document = dirtyDocument;

    if (document === null) {
      return Promise.resolve();
    }

    clearWaitTimers();
    state = 'saving';
    emit();

    const run = (async (): Promise<void> => {
      let result: MapAutosaveSaveResult;

      try {
        result = await options.save(document, revision);
      } catch {
        result = { status: 'error' };
      }

      if (disposed) {
        return;
      }

      if (result.status === 'saved') {
        revision = result.revision;
        attempts = 0;
        lastSavedAt = now();

        if (dirtyDocument === document) {
          dirtyDocument = null;
          state = 'saved';
          emit();
        } else {
          // Llegaron cambios durante la escritura: vuelven al debounce.
          state = 'dirty';
          emit();
          startDebounce();
        }

        return;
      }

      if (result.status === 'conflict') {
        revision = result.revision;
        state = 'conflict';
        emit();
        return;
      }

      finishWithError();
    })();

    const tracked = run.finally(() => {
      if (inFlight === tracked) {
        inFlight = null;
      }
    });

    inFlight = tracked;

    return tracked;
  };

  return {
    schedule(document) {
      if (disposed || state === 'conflict') {
        return;
      }

      dirtyDocument = document;

      // Un error definitivo espera acción explícita (Reintentar o Ctrl+S).
      if (state === 'error') {
        emit();
        return;
      }

      // Cada cambio nuevo empieza un ciclo de reintento limpio.
      attempts = 0;
      retryTimer = clearTimer(retryTimer);

      if (inFlight === null) {
        state = 'dirty';
      }

      emit();
      startDebounce();
    },
    async flush() {
      if (blocked()) {
        return;
      }

      clearWaitTimers();

      if (inFlight !== null) {
        await inFlight;
      }

      if (blocked()) {
        return;
      }

      if (dirtyDocument !== null) {
        await performSave();
      }
    },
    markSaved(nextRevision) {
      if (disposed) {
        return;
      }

      clearWaitTimers();
      revision = nextRevision;
      dirtyDocument = null;
      attempts = 0;
      state = 'saved';
      lastSavedAt = now();
      emit();
    },
    setConflict(nextRevision) {
      if (disposed) {
        return;
      }

      clearWaitTimers();
      revision = nextRevision;
      state = 'conflict';
      emit();
    },
    async retry() {
      if (disposed || state === 'conflict') {
        return;
      }

      attempts = 0;
      clearWaitTimers();

      if (dirtyDocument !== null) {
        await performSave();
      }
    },
    dispose() {
      disposed = true;
      clearWaitTimers();
      inFlight = null;
    },
    getState: snapshot,
  };
}
