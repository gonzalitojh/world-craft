/**
 * Nota única del capítulo activo.
 *
 * Es la tarjeta lateral donde se anotan dudas, giros o recordatorios de
 * trabajo: un solo textarea persistido con la API de nota del capítulo. La
 * nota es metadato del capítulo, no parte de su documento exportable, así que
 * nada de esta tarjeta toca el editor.
 *
 * El guardado es debounced mientras se escribe y se fuerza al desenfocar o al
 * desmontar (cambio de capítulo). Una única escritura está en vuelo a la vez:
 * si llega texto nuevo durante una petición, la cola la guarda después y una
 * respuesta vieja nunca marca como guardado un texto más reciente. La página
 * remonta la tarjeta con una clave por capítulo, así que el borrador y el
 * estado de guardado se reinician al cambiar de capítulo.
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
} from 'react';

import type { IpcResult } from '../../shared/contracts/result';
import {
  WRITING_CHAPTER_NOTE_MAX_LENGTH,
  type WritingChapterDetail,
} from '../../shared/contracts/writing';
import { Button } from '../components/button';
import { IconButton } from '../components/icon-button';
import { TextAreaField } from '../components/text-area-field';
import { useI18n } from '../i18n/provider';

/** Espera entre la última pulsación y el guardado de la nota, en ms. */
const NOTE_SAVE_DEBOUNCE_MS = 600;

/** Estado visible del guardado de la nota. */
type NoteSaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface WritingMarginNotesProps {
  /** Mundo del capítulo; viaja en cada operación de la API. */
  readonly worldId: string;
  /** Libro del capítulo; la nota se guarda dentro de él. */
  readonly bookId: string;
  /** Capítulo activo; define a qué nota pertenece la tarjeta. */
  readonly chapterId: string;
  /** Nota guardada del capítulo; `null` o ausente equivale a sin nota. */
  readonly note: string | null;
  /** Plegado de la tarjeta; lo posee la página junto al lateral derecho. */
  readonly open: boolean;
  /** Alterna el plegado; recibe el estado deseado para no duplicar la verdad. */
  readonly onToggle: (open: boolean) => void;
}

/**
 * Replica la normalización del servidor: saltos CRLF/CR a LF, recorte de
 * extremos y cadena vacía como `null` (borra la nota).
 */
function normalizeNote(raw: string): string | null {
  const note = raw.replace(/\r\n?/g, '\n').trim();

  return note.length === 0 ? null : note;
}

/**
 * Icono del estado de guardado: reloj mientras se guarda, marca al
 * confirmarse y alerta si falla. Es decorativo: el texto oculto que lo
 * acompaña (o el error visible del campo) es lo que se anuncia.
 */
function NoteStateIcon({
  state,
}: {
  readonly state: Exclude<NoteSaveState, 'idle'>;
}) {
  if (state === 'saving') {
    return (
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
        aria-hidden="true"
      >
        <circle cx="10" cy="10" r="7" />
        <path d="M10 6v4.2l2.8 1.7" />
      </svg>
    );
  }

  if (state === 'saved') {
    return (
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
        aria-hidden="true"
      >
        <path d="M4.5 10.5l3.8 3.8 7.2-8.6" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6.2v4.6" />
      <circle cx="10" cy="13.8" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Chevron del plegado de la tarjeta.
 *
 * La columna vive a la derecha: plegar apunta a la derecha y desplegar a la
 * izquierda, igual que el resto de laterales.
 */
function ChevronIcon({ direction }: { readonly direction: 'left' | 'right' }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      <path d={direction === 'right' ? 'M7.5 5l5 5-5 5' : 'M12.5 5l-5 5 5 5'} />
    </svg>
  );
}

/**
 * Tarjeta de nota única con guardado debounced y al desenfocar.
 *
 * El texto escrito nunca se pierde ante un error: se conserva en el campo y se
 * ofrece reintentar. Solo un guardado confirmado actualiza el valor que se
 * compara para no repetir peticiones.
 */
export function WritingMarginNotes({
  worldId,
  bookId,
  chapterId,
  note,
  open,
  onToggle,
}: WritingMarginNotesProps) {
  const { messages } = useI18n();
  const text = messages.writing.marginNotes;
  const api = window.worldCraft.writing;

  const [draft, setDraft] = useState(note ?? '');
  const [state, setState] = useState<NoteSaveState>('idle');

  const titleId = useId();
  const bodyId = useId();

  // Último valor confirmado en disco, texto pendiente y cola serializada.
  const savedRef = useRef<string | null>(normalizeNote(note ?? ''));
  const pendingRef = useRef<string | null | undefined>(undefined);
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const savingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  // Una respuesta que llega tras desmontar no escribe estado.
  const mountedRef = useRef(true);

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  /** Guarda lo pendiente hasta vaciar la cola, sin solapar escrituras. */
  const performSave = useCallback(async (): Promise<void> => {
    savingRef.current = true;

    while (pendingRef.current !== undefined) {
      const next = pendingRef.current;

      pendingRef.current = undefined;

      if (mountedRef.current) {
        setState('saving');
      }

      let result: IpcResult<WritingChapterDetail | null>;

      try {
        result = await api.setChapterNote({
          worldId,
          bookId,
          chapterId,
          note: next,
        });
      } catch {
        result = { ok: false as const, error: { code: 'INTERNAL_ERROR' } };
      }

      if (!mountedRef.current) {
        savingRef.current = false;
        return;
      }

      if (!result.ok || result.data === null) {
        // Lo pendiente vuelve a la cola (salvo que ya haya texto más nuevo)
        // para poder reintentar sin perder lo escrito.
        if (pendingRef.current === undefined) {
          pendingRef.current = next;
        }

        savingRef.current = false;
        setState('error');
        return;
      }

      savedRef.current = next;
    }

    savingRef.current = false;
    setState('saved');
  }, [api, worldId, bookId, chapterId]);

  /** Encola un guardado detrás de los anteriores. */
  const enqueue = useCallback((): Promise<void> => {
    const run = chainRef.current.then(performSave).catch(() => undefined);

    chainRef.current = run;

    return run;
  }, [performSave]);

  const scheduleSave = useCallback(
    (value: string): void => {
      const normalized = normalizeNote(value);

      clearTimer();

      // Sin cambios reales no hay petición; una escritura en vuelo puede
      // dejar el valor viejo en disco, así que solo se descarta en reposo.
      if (normalized === savedRef.current && !savingRef.current) {
        pendingRef.current = undefined;
        setState('idle');
        return;
      }

      pendingRef.current = normalized;
      setState('idle');
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void enqueue();
      }, NOTE_SAVE_DEBOUNCE_MS);
    },
    [clearTimer, enqueue],
  );

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>): void => {
    const value = event.currentTarget.value;

    setDraft(value);
    scheduleSave(value);
  };

  /** Desenfocar la tarjeta fuerza lo pendiente sin esperar al debounce. */
  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget;

    if (next instanceof Node && event.currentTarget.contains(next)) {
      return;
    }

    clearTimer();

    if (pendingRef.current !== undefined) {
      void enqueue();
    }
  };

  // Al desmontar se intenta guardar lo pendiente: la cola sobrevive al
  // componente para que la escritura llegue igualmente al proceso principal.
  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      clearTimer();
      void enqueue();
    };
  }, [clearTimer, enqueue]);

  // Plegada, la cabecera se queda solo con el botón: el título y el estado de
  // guardado no se pintan y la sección no referencia un id inexistente. El
  // cuerpo sigue montado para conservar el borrador y la cola de guardado.
  return (
    <section
      className="wc-writing-margin-notes"
      data-open={open}
      aria-labelledby={open ? titleId : undefined}
    >
      <header className="wc-writing-margin-notes__header">
        {open ? (
          <>
            <h3 className="wc-writing-margin-notes__title" id={titleId}>
              {text.title}
            </h3>
            {state === 'idle' ? null : (
              <span
                className="wc-writing-margin-notes__state"
                data-state={state}
              >
                <NoteStateIcon state={state} />
                {state === 'error' ? null : (
                  <span className="wc-visually-hidden" role="status">
                    {state === 'saving' ? text.saving : text.saved}
                  </span>
                )}
              </span>
            )}
          </>
        ) : null}
        <IconButton
          label={
            open
              ? messages.writing.support.collapse
              : messages.writing.support.expand
          }
          icon={<ChevronIcon direction={open ? 'right' : 'left'} />}
          size="sm"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => {
            onToggle(!open);
          }}
        />
      </header>

      <div
        className="wc-writing-margin-notes__body"
        id={bodyId}
        hidden={!open}
        onBlur={handleBlur}
      >
        <TextAreaField
          label={text.label}
          error={state === 'error' ? text.error : undefined}
          placeholder={text.placeholder}
          rows={6}
          maxLength={WRITING_CHAPTER_NOTE_MAX_LENGTH}
          value={draft}
          onChange={handleChange}
        />
        {state === 'error' ? (
          <div className="wc-writing-margin-notes__retry">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void enqueue();
              }}
            >
              {text.retry}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
