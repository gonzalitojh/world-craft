/**
 * Autoguardado continuo del capítulo del manuscrito.
 *
 * Mantiene una cola con el último borrador de cada capítulo y una única
 * promesa serializada: nunca hay dos escrituras en vuelo y una respuesta
 * antigua no puede marcar como guardado un contenido más reciente. Guarda con
 * un debounce corto y fuerza lo pendiente al cambiar de capítulo, al salir de
 * la zona de edición y al desmontar. Si una escritura falla, conserva el
 * borrador y expone `error` con `retry` para no cerrar el capítulo.
 *
 * Además del estado, expone la hora y el recuento de palabras del último
 * guardado confirmado del capítulo activo, tomados del detalle devuelto por la
 * escritura: una respuesta obsoleta o un error no los actualizan.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { EntityRichTextDocument } from '../../shared/contracts/entities';
import type { IpcResult } from '../../shared/contracts/result';
import type {
  WritingChapterDetail,
  WritingChapterSaveInput,
} from '../../shared/contracts/writing';

/** Estados visibles del autoguardado. */
export type WritingAutosaveState =
  'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/** Espera por defecto entre la última pulsación y el guardado, en ms. */
export const WRITING_AUTOSAVE_DEBOUNCE_MS = 600;

/** Último borrador conocido de un capítulo. */
interface PendingSave {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
  readonly document: EntityRichTextDocument | null;
}

/** Identificadores del capítulo activo. */
interface ActiveChapter {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
}

/** Metadatos del último guardado confirmado de un capítulo. */
interface SavedMetadata {
  readonly savedAt: number;
  readonly wordCount: number;
}

/** Opciones del autoguardado. */
export interface UseWritingAutosaveOptions {
  /** Mundo abierto; `null` deshabilita el guardado. */
  readonly worldId: string | null;
  /** Libro activo; `null` deshabilita el guardado. */
  readonly bookId: string | null;
  /** Capítulo activo; al cambiar se fuerza el guardado pendiente. */
  readonly chapterId: string | null;
  /** Escritura del capítulo por IPC. */
  readonly save: (
    input: WritingChapterSaveInput,
  ) => Promise<IpcResult<WritingChapterDetail | null>>;
  /** Debounce en milisegundos; las pruebas usan uno corto. */
  readonly debounceMs?: number | undefined;
  /** Se llama al confirmarse un guardado sin cambios más recientes. */
  readonly onSaved?: ((chapter: WritingChapterDetail) => void) | undefined;
}

/** Resultado del autoguardado. */
export interface UseWritingAutosaveResult {
  /** Estado del capítulo activo. */
  readonly state: WritingAutosaveState;
  /** Hora del último guardado confirmado del capítulo activo, en ms. */
  readonly lastSavedAt: number | null;
  /** Palabras del último guardado confirmado del capítulo activo. */
  readonly wordCount: number | null;
  /** Encola el borrador más reciente del capítulo activo. */
  readonly schedule: (document: EntityRichTextDocument | null) => void;
  /**
   * Fuerza ahora todos los guardados pendientes.
   *
   * Resuelve `true` solo si el capítulo activo queda sin borrador pendiente ni
   * error: quien encadene una operación destructiva (restaurar una versión)
   * puede decidir con ese valor en vez de suponer que todo se guardó.
   */
  readonly flush: () => Promise<boolean>;
  /** Reintenta el guardado del capítulo activo tras un error. */
  readonly retry: () => Promise<void>;
}

/** Clave de la cola: mundo, libro y capítulo nunca se mezclan. */
function chapterKey(
  worldId: string,
  bookId: string,
  chapterId: string,
): string {
  return `${worldId}\u0000${bookId}\u0000${chapterId}`;
}

/**
 * Hook de autoguardado del capítulo activo.
 *
 * Se usa una sola vez por vista de escritura: la vista le pasa el borrador con
 * `schedule`, el capítulo activo por parámetro y pinta `state`. Cambiar de
 * capítulo guarda el anterior antes de empezar con el siguiente.
 */
export function useWritingAutosave({
  worldId,
  bookId,
  chapterId,
  save,
  debounceMs = WRITING_AUTOSAVE_DEBOUNCE_MS,
  onSaved,
}: UseWritingAutosaveOptions): UseWritingAutosaveResult {
  const activeKey =
    worldId === null || bookId === null || chapterId === null
      ? null
      : chapterKey(worldId, bookId, chapterId);
  const activeIdsRef = useRef<ActiveChapter | null>(
    worldId === null || bookId === null || chapterId === null
      ? null
      : { worldId, bookId, chapterId },
  );
  const activeKeyRef = useRef<string | null>(activeKey);
  const saveRef = useRef(save);
  const onSavedRef = useRef(onSaved);
  const debounceMsRef = useRef(debounceMs);
  const pendingRef = useRef(new Map<string, PendingSave>());
  const statusesRef = useRef(new Map<string, WritingAutosaveState>());
  const savedRef = useRef(new Map<string, SavedMetadata>());
  const timerRef = useRef<number | null>(null);
  // Promesa serializada: cada escritura espera a la anterior.
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const mountedRef = useRef(true);
  const [statuses, setStatuses] = useState<
    ReadonlyMap<string, WritingAutosaveState>
  >(() => new Map());
  const [saved, setSaved] = useState<ReadonlyMap<string, SavedMetadata>>(
    () => new Map(),
  );

  useEffect(() => {
    saveRef.current = save;
    onSavedRef.current = onSaved;
    debounceMsRef.current = debounceMs;
  }, [save, onSaved, debounceMs]);

  const setStatus = useCallback(
    (key: string, state: WritingAutosaveState): void => {
      if (!mountedRef.current) {
        return;
      }

      statusesRef.current.set(key, state);
      setStatuses(new Map(statusesRef.current));
    },
    [],
  );

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  /** Guarda el último borrador del capítulo, si sigue en la cola. */
  const performSave = useCallback(
    async (key: string): Promise<void> => {
      const entry = pendingRef.current.get(key);

      if (entry === undefined) {
        return;
      }

      pendingRef.current.delete(key);
      setStatus(key, 'saving');

      let result: IpcResult<WritingChapterDetail | null>;

      try {
        result = await saveRef.current({
          worldId: entry.worldId,
          bookId: entry.bookId,
          chapterId: entry.chapterId,
          document: entry.document,
        });
      } catch {
        result = { ok: false, error: { code: 'INTERNAL_ERROR' } };
      }

      if (!mountedRef.current) {
        return;
      }

      // Una edición llegada durante la escritura deja la respuesta antigua:
      // no marca `saved` ni reutiliza sus metadatos.
      const newer = pendingRef.current.get(key);

      if (result.ok && result.data !== null) {
        if (newer === undefined) {
          setStatus(key, 'saved');
          // Solo un guardado confirmado y sin cambios posteriores publica
          // metadatos: una respuesta obsoleta o un error no actualizan la hora.
          savedRef.current.set(key, {
            savedAt: result.data.updatedAt,
            wordCount: result.data.wordCount,
          });
          setSaved(new Map(savedRef.current));
          onSavedRef.current?.(result.data);
        } else {
          setStatus(key, 'dirty');
        }

        return;
      }

      if (newer === undefined) {
        // El borrador no se pierde: vuelve a la cola para poder reintentar.
        pendingRef.current.set(key, entry);
        setStatus(key, 'error');
      } else {
        setStatus(key, 'dirty');
      }
    },
    [setStatus],
  );

  /** Encola una escritura detrás de las anteriores. */
  const enqueue = useCallback(
    (key: string): Promise<void> => {
      const run = chainRef.current
        .then(() => performSave(key))
        .catch(() => undefined);

      chainRef.current = run;

      return run;
    },
    [performSave],
  );

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimer();

    for (const key of [...pendingRef.current.keys()]) {
      await enqueue(key);
    }

    await chainRef.current;

    // Un guardado fallido vuelve a la cola con estado `error`; una edición
    // llegada durante la escritura deja el borrador más reciente en `dirty`.
    // En ambos casos el capítulo activo no está a salvo en disco.
    const key = activeKeyRef.current;

    if (key === null) {
      return true;
    }

    return (
      !pendingRef.current.has(key) && statusesRef.current.get(key) !== 'error'
    );
  }, [clearTimer, enqueue]);

  const schedule = useCallback(
    (document: EntityRichTextDocument | null): void => {
      const key = activeKeyRef.current;
      const ids = activeIdsRef.current;

      if (key === null || ids === null || !mountedRef.current) {
        return;
      }

      pendingRef.current.set(key, {
        worldId: ids.worldId,
        bookId: ids.bookId,
        chapterId: ids.chapterId,
        document,
      });
      setStatus(key, 'dirty');
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void enqueue(key);
      }, debounceMsRef.current);
    },
    [clearTimer, enqueue, setStatus],
  );

  const retry = useCallback(async (): Promise<void> => {
    const key = activeKeyRef.current;

    if (key === null) {
      return;
    }

    clearTimer();
    await enqueue(key);
  }, [clearTimer, enqueue]);

  // Al cambiar de capítulo o de mundo se fuerza el pendiente del anterior.
  useEffect(() => {
    const previous = activeKeyRef.current;

    activeKeyRef.current = activeKey;
    activeIdsRef.current =
      worldId === null || bookId === null || chapterId === null
        ? null
        : { worldId, bookId, chapterId };

    if (previous !== null && previous !== activeKey) {
      void flush();
    }
  }, [activeKey, bookId, chapterId, worldId, flush]);

  // Al desmontar se intenta guardar lo pendiente. La cola sobrevive al
  // componente para que la escritura llegue igualmente al proceso principal.
  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      void flush();
    };
  }, [flush]);

  // Desenfocar u ocultar la ventana también fuerza el pendiente; al cerrar,
  // un aviso evita perder la última pulsación en silencio (el IPC no puede
  // completarse con la ventana destruyéndose).
  useEffect(() => {
    const handleBlur = (): void => {
      void flush();
    };
    const handleVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        void flush();
      }
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (pendingRef.current.size === 0) {
        return;
      }

      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [flush]);

  // Los metadatos se leen solo del capítulo activo: al cambiar de capítulo no
  // se muestra la hora del anterior.
  const savedMetadata = activeKey === null ? undefined : saved.get(activeKey);

  return {
    state: activeKey === null ? 'idle' : (statuses.get(activeKey) ?? 'idle'),
    lastSavedAt: savedMetadata?.savedAt ?? null,
    wordCount: savedMetadata?.wordCount ?? null,
    schedule,
    flush,
    retry,
  };
}
