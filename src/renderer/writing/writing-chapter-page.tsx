/**
 * Página de un capítulo del manuscrito.
 *
 * Ocupa la pestaña del capítulo: carga su documento por IPC a partir del mundo,
 * el libro y el capítulo, mantiene el borrador en memoria y lo autoguarda con la
 * cola existente. Es una vista limpia de escritura: solo el editor en una
 * columna centrada con ancho de lectura y el estado del guardado. La lista de
 * capítulos y el historial viven fuera de esta página.
 */
import type { Editor } from '@tiptap/react';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type FormEvent,
} from 'react';

import type { EntityRichTextDocument } from '../../shared/contracts/entities';
import type { WorldDetail } from '../../shared/contracts/worlds';
import { Button } from '../components/button';
import { Checkbox } from '../components/checkbox';
import { useEntityCandidates } from '../hooks/use-entity-candidates';
import { useI18n } from '../i18n/provider';
import { cx } from '../lib/class-names';
import { WritingEditor } from './writing-editor';
import {
  useWritingAutosave,
  type WritingAutosaveState,
} from './use-writing-autosave';

/** Identidad de una lectura del capítulo. */
interface ChapterSnapshotIds {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
  /**
   * Distingue un reintento de la misma lectura.
   *
   * Mientras no coincide, la página se pinta como cargando y una respuesta
   * vieja no escribe estado.
   */
  readonly revision: number;
}

/**
 * Última lectura del capítulo.
 *
 * Se guarda junto a sus identificadores y la revisión para no aplicar
 * respuestas tardías de otro capítulo ni ediciones del anterior.
 */
type ChapterSnapshot =
  | (ChapterSnapshotIds & {
      readonly status: 'ready';
      readonly title: string;
      readonly draft: EntityRichTextDocument | null;
    })
  | (ChapterSnapshotIds & { readonly status: 'error' });

/** Límites de las preferencias de lectura de la sesión. */
const READING_MEASURE_MIN = 65;
const READING_MEASURE_MAX = 75;
const READING_LINE_HEIGHT_MIN = 1.4;
const READING_LINE_HEIGHT_MAX = 2;
const READING_LINE_HEIGHT_STEP = 0.1;
/** Sangría tipográfica de un párrafo, en `em`. */
const READING_INDENT = '1.5em';

/**
 * Preferencias de lectura del capítulo.
 *
 * Son de sesión: viven en el estado de la página y no tocan el documento ni el
 * contrato de preferencias de la aplicación.
 */
interface ReadingPreferences {
  /** Oculta cabecera, estado y adornos; Escape lo desactiva. */
  readonly distractionFree: boolean;
  /** Sangra los párrafos del manuscrito. */
  readonly indent: boolean;
  /** Interlineado del texto, dentro de los límites admitidos. */
  readonly lineHeight: number;
  /** Ancho de lectura en caracteres, entre los límites admitidos. */
  readonly measure: number;
}

const DEFAULT_READING: ReadingPreferences = {
  distractionFree: false,
  indent: false,
  lineHeight: 1.6,
  measure: 70,
};

export interface WritingChapterPageProps {
  /** Mundo al que pertenece el capítulo. */
  readonly world: WorldDetail;
  /** Libro del capítulo abierto en la pestaña. */
  readonly bookId: string;
  /** Capítulo abierto en la pestaña. */
  readonly chapterId: string;
  /** Abre la pestaña de una ficha desde una mención del editor. */
  readonly onOpenEntity?: ((entityId: string) => void) | undefined;
}

interface ChapterHeaderProps {
  readonly title: string;
  readonly reading: ReadingPreferences;
  readonly onToggleDistractionFree: (enabled: boolean) => void;
  readonly onUpdateReading: (patch: Partial<ReadingPreferences>) => void;
}

/**
 * Título y preferencias de lectura del capítulo.
 *
 * Memoizado: escribir solo cambia el borrador, de modo que el título, las
 * preferencias y los callbacks estables evitan repintar los controles en cada
 * pulsación.
 */
const ChapterHeader = memo(function ChapterHeader({
  title,
  reading,
  onToggleDistractionFree,
  onUpdateReading,
}: ChapterHeaderProps) {
  const { messages, formats } = useI18n();
  const readingText = messages.writing.reading;
  const lineHeightLabel = formats.formatNumber(reading.lineHeight, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const measureLabel = formats.formatNumber(reading.measure);

  return (
    <>
      <h2 className="wc-page__section-title">{title}</h2>
      <div
        className="wc-writing-chapter-page__reading"
        role="group"
        aria-label={readingText.groupLabel}
      >
        <Checkbox
          label={readingText.distractionFree}
          hint={readingText.distractionFreeHint}
          checked={reading.distractionFree}
          onChange={(event) => {
            onToggleDistractionFree(event.target.checked);
          }}
        />
        <Checkbox
          label={readingText.indent}
          checked={reading.indent}
          onChange={(event) => {
            onUpdateReading({ indent: event.target.checked });
          }}
        />
        <label className="wc-writing-chapter-page__reading-field">
          <span>{readingText.lineHeight}</span>
          <input
            type="range"
            min={READING_LINE_HEIGHT_MIN}
            max={READING_LINE_HEIGHT_MAX}
            step={READING_LINE_HEIGHT_STEP}
            value={reading.lineHeight}
            aria-valuetext={lineHeightLabel}
            onChange={(event) => {
              onUpdateReading({ lineHeight: Number(event.target.value) });
            }}
          />
          <span
            className="wc-writing-chapter-page__reading-value"
            aria-hidden="true"
          >
            {lineHeightLabel}
          </span>
        </label>
        <label className="wc-writing-chapter-page__reading-field">
          <span>{readingText.measure}</span>
          <input
            type="range"
            min={READING_MEASURE_MIN}
            max={READING_MEASURE_MAX}
            step={1}
            value={reading.measure}
            aria-valuetext={readingText.measureValue(measureLabel)}
            onChange={(event) => {
              onUpdateReading({ measure: Number(event.target.value) });
            }}
          />
          <span
            className="wc-writing-chapter-page__reading-value"
            aria-hidden="true"
          >
            {readingText.measureUnit(measureLabel)}
          </span>
        </label>
      </div>
    </>
  );
});

interface AutosaveStatusProps {
  readonly state: WritingAutosaveState;
  readonly lastSavedAt: number | null;
  readonly wordCount: number | null;
  readonly onRetry: () => Promise<void>;
}

/**
 * Estado visible del autoguardado.
 *
 * Es su propio subárbol memoizado: un cambio de estado solo repinta este
 * bloque, nunca el editor ni los controles de lectura.
 */
const AutosaveStatus = memo(function AutosaveStatus({
  state,
  lastSavedAt,
  wordCount,
  onRetry,
}: AutosaveStatusProps) {
  const { messages, formats } = useI18n();
  const autosave = messages.writing.autosave;
  // Con hora y recuento confirmados se muestra el detalle del último guardado;
  // en cualquier otro estado (o sin metadatos) se mantiene el texto genérico.
  const label =
    state === 'saved' && lastSavedAt !== null && wordCount !== null
      ? autosave.savedAt(
          formats.formatDateTime(lastSavedAt, { timeStyle: 'short' }),
          formats.plural(wordCount, autosave.words),
        )
      : autosave[state];

  return (
    <div
      className="wc-writing-editor__status"
      role="group"
      aria-label={autosave.groupLabel}
    >
      <p
        className={state === 'error' ? 'wc-form__error' : 'wc-page__note'}
        role={state === 'error' ? 'alert' : 'status'}
      >
        {label}
      </p>
      {state === 'error' ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            void onRetry();
          }}
        >
          {autosave.retry}
        </Button>
      ) : null}
    </div>
  );
});

interface ChapterGoalProps {
  /** Objetivo de palabras vigente o `null` si no hay objetivo. */
  readonly goal: number | null;
  /** Palabras del último guardado; `null` mientras no hay recuento. */
  readonly wordCount: number | null;
  /** Cambia o quita el objetivo del capítulo abierto. */
  readonly onChangeGoal: (goal: number | null) => void;
}

/**
 * Objetivo diario del capítulo y su progreso.
 *
 * Memoizado y con el borrador del input en estado local: teclear en el campo
 * solo repinta este bloque, nunca el editor ni el resto de la cabecera. El
 * objetivo es de sesión y no toca el autoguardado: cambiarlo no encola nada.
 */
const ChapterGoal = memo(function ChapterGoal({
  goal,
  wordCount,
  onChangeGoal,
}: ChapterGoalProps) {
  const { messages, formats } = useI18n();
  const goalText = messages.writing.goal;
  const words = messages.writing.autosave.words;
  const [draft, setDraft] = useState(goal === null ? '' : String(goal));
  const [previousGoal, setPreviousGoal] = useState(goal);

  // Si el objetivo cambia por fuera del input (p. ej. al cambiar de capítulo),
  // el borrador vuelve a reflejarlo. Se ajusta durante el render (patrón
  // recomendado por React para derivar estado de un valor anterior) en lugar
  // de un efecto con setState.
  if (previousGoal !== goal) {
    setPreviousGoal(goal);
    setDraft(goal === null ? '' : String(goal));
  }

  const parsed = Number(draft);
  // Un objetivo es un número entero de palabras: los decimales que admite el
  // input numérico no deben truncarse a 0 y dejar un objetivo vacío con barra.
  const canApply =
    draft.trim() !== '' && Number.isInteger(parsed) && parsed >= 1;

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (!canApply) {
      setDraft('');
      onChangeGoal(null);
      return;
    }

    const value = Math.trunc(parsed);
    setDraft(String(value));
    onChangeGoal(value);
  };

  const handleClear = (): void => {
    setDraft('');
    onChangeGoal(null);
  };

  const saved = wordCount ?? 0;
  const percent =
    goal !== null && goal > 0
      ? Math.min(100, Math.round((saved / goal) * 100))
      : 0;
  const progressText =
    goal !== null && goal > 0
      ? goalText.progressValue(
          formats.formatNumber(saved),
          formats.plural(goal, words),
          percent,
        )
      : '';

  return (
    <div
      className="wc-writing-chapter-page__goal"
      role="group"
      aria-label={goalText.groupLabel}
    >
      <form
        className="wc-writing-chapter-page__goal-form"
        onSubmit={handleSubmit}
      >
        <label className="wc-writing-chapter-page__goal-field">
          <span>{goalText.label}</span>
          <input
            className="wc-writing-chapter-page__goal-input"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            placeholder={goalText.placeholder}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
        </label>
        <Button type="submit" size="sm" disabled={!canApply}>
          {goalText.apply}
        </Button>
        {goal !== null ? (
          <Button variant="ghost" size="sm" onClick={handleClear}>
            {goalText.clear}
          </Button>
        ) : null}
      </form>
      {goal !== null && goal > 0 ? (
        <div className="wc-writing-chapter-page__goal-progress">
          <div
            className="wc-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={goal}
            aria-valuenow={Math.min(saved, goal)}
            aria-valuetext={progressText}
            aria-label={goalText.progressLabel}
          >
            <span
              className="wc-progress__bar"
              style={{ inlineSize: `${percent}%` }}
            />
          </div>
          <p className="wc-progress__value">{progressText}</p>
        </div>
      ) : null}
    </div>
  );
});

/**
 * Página de escritura de un capítulo.
 *
 * Al cambiar de capítulo (la pestaña reutiliza el componente) la limpieza del
 * efecto descarta la lectura en vuelo y la cola de autoguardado fuerza el
 * borrador pendiente del anterior con sus propios identificadores: los
 * borradores de dos capítulos nunca se mezclan.
 *
 * La cabecera, el estado del guardado y el editor son subárboles memoizados con
 * props estables: escribir no repinta la cabecera y guardar no repinta Tiptap.
 */
export function WritingChapterPage({
  world,
  bookId,
  chapterId,
  onOpenEntity,
}: WritingChapterPageProps) {
  const { messages } = useI18n();
  const writing = messages.writing;
  const api = window.worldCraft.writing;
  const worldId = world.id;
  const candidates = useEntityCandidates(worldId);
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<ChapterSnapshot | null>(null);
  const [reading, setReading] = useState<ReadingPreferences>(DEFAULT_READING);
  // Objetivo diario de la sesión para el capítulo abierto: al cambiar de
  // mundo, libro o capítulo se descarta. Se ajusta durante el render (patrón
  // recomendado por React para derivar estado de un valor anterior) en lugar
  // de un efecto con setState, y nunca toca el autoguardado.
  const chapterKey = `${worldId}\u0000${bookId}\u0000${chapterId}`;
  const [wordGoal, setWordGoal] = useState<number | null>(null);
  const [goalChapterKey, setGoalChapterKey] = useState(chapterKey);

  if (goalChapterKey !== chapterKey) {
    setGoalChapterKey(chapterKey);
    setWordGoal(null);
  }

  const activeGoal = goalChapterKey === chapterKey ? wordGoal : null;
  const editorRef = useRef<Editor | null>(null);

  // Autoguardado del capítulo abierto: la página le entrega cada borrador y
  // pinta su estado; al cambiar de capítulo o desmontar se fuerza lo pendiente.
  const autosave = useWritingAutosave({
    worldId,
    bookId,
    chapterId,
    save: api.saveChapter,
  });
  const {
    flush,
    lastSavedAt,
    schedule,
    retry: retryAutosave,
    state: autosaveState,
    wordCount,
  } = autosave;

  // Sin resultado para esta lectura se pinta «cargando»: el efecto no fija
  // estado de forma síncrona.
  const current =
    snapshot !== null &&
    snapshot.worldId === worldId &&
    snapshot.bookId === bookId &&
    snapshot.chapterId === chapterId &&
    snapshot.revision === revision
      ? snapshot
      : null;

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      // Antes de releer del disco se vacía la cola: volver a un capítulo con
      // un guardado pendiente no debe mostrar su borrador antiguo ni dejar
      // que una edición lo pise.
      await flush();

      const result = await api.getChapter({ worldId, bookId, chapterId });

      if (cancelled) {
        return;
      }

      if (!result.ok || result.data === null) {
        setSnapshot({
          worldId,
          bookId,
          chapterId,
          revision,
          status: 'error',
        });
        return;
      }

      setSnapshot({
        worldId,
        bookId,
        chapterId,
        revision,
        status: 'ready',
        title: result.data.title,
        draft: result.data.document,
      });
    };

    void load().catch(() => {
      if (cancelled) {
        return;
      }

      // Un rechazo inesperado del canal no deja la página en «cargando»: se
      // trata como un error de lectura y se ofrece reintentar.
      setSnapshot({ worldId, bookId, chapterId, revision, status: 'error' });
    });

    return () => {
      cancelled = true;
    };
  }, [api, flush, worldId, bookId, chapterId, revision]);

  // Sin distracciones se sale con Escape. Se respeta el Escape que ya consumió
  // un menú o diálogo abierto para no cerrar dos capas de golpe.
  useEffect(() => {
    if (!reading.distractionFree) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }

      const target = event.target;

      if (
        target instanceof Element &&
        target.closest('[role="menu"], dialog, [role="dialog"]') !== null
      ) {
        return;
      }

      setReading((currentReading) => ({
        ...currentReading,
        distractionFree: false,
      }));
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [reading.distractionFree]);

  const updateReading = useCallback(
    (patch: Partial<ReadingPreferences>): void => {
      setReading((currentReading) => ({ ...currentReading, ...patch }));
    },
    [],
  );

  const changeGoal = useCallback((goal: number | null): void => {
    setWordGoal(goal);
  }, []);

  const toggleDistractionFree = useCallback(
    (enabled: boolean): void => {
      updateReading({ distractionFree: enabled });

      if (enabled) {
        // El control que tenía el foco se oculta: el foco pasa al editor y
        // Escape devuelve la cabecera.
        editorRef.current?.commands.focus();
      }
    },
    [updateReading],
  );

  // Solo se aceptan ediciones de la lectura vigente: una transición tardía de
  // otro capítulo no puede pisar el borrador del nuevo. Depende del snapshot
  // vigente, no del estado del guardado: cambiar `dirty`/`saved` no recrea el
  // callback ni repinta el editor.
  const handleChange = useCallback(
    (document: EntityRichTextDocument | null): void => {
      if (current === null || current.status !== 'ready') {
        return;
      }

      setSnapshot({ ...current, draft: document });
      schedule(document);
    },
    [current, schedule],
  );

  const handleEditorBlur = useCallback(
    (event: FocusEvent<HTMLDivElement>): void => {
      const next = event.relatedTarget;

      if (next instanceof Node && event.currentTarget.contains(next)) {
        return;
      }

      void flush();
    },
    [flush],
  );

  const retry = useCallback((): void => {
    setRevision((currentRevision) => currentRevision + 1);
  }, []);

  const editorStyle = useMemo<CSSProperties>(
    () =>
      ({
        '--wc-writing-measure': `${reading.measure}ch`,
        '--wc-writing-line-height': String(reading.lineHeight),
        '--wc-writing-indent': reading.indent ? READING_INDENT : '0',
      }) as CSSProperties,
    [reading],
  );

  return (
    <div
      className={cx(
        'wc-page',
        'wc-writing-chapter-page',
        reading.distractionFree && 'wc-writing-chapter-page--focus',
      )}
    >
      {current === null ? (
        <p className="wc-page__status" role="status">
          {writing.editor.loading}
        </p>
      ) : current.status === 'error' ? (
        <section className="wc-alert" role="alert">
          <h2 className="wc-alert__title">{writing.editor.errorTitle}</h2>
          <p>{writing.editor.errorDescription}</p>
          <div className="wc-alert__actions">
            <Button variant="secondary" onClick={retry}>
              {writing.retry}
            </Button>
          </div>
        </section>
      ) : (
        <>
          <header className="wc-writing-chapter-page__header">
            <ChapterHeader
              title={current.title}
              reading={reading}
              onToggleDistractionFree={toggleDistractionFree}
              onUpdateReading={updateReading}
            />
            <AutosaveStatus
              state={autosaveState}
              lastSavedAt={lastSavedAt}
              wordCount={wordCount}
              onRetry={retryAutosave}
            />
            <ChapterGoal
              goal={activeGoal}
              wordCount={wordCount}
              onChangeGoal={changeGoal}
            />
          </header>
          <div
            className="wc-writing-chapter-page__editor"
            style={editorStyle}
            onBlur={handleEditorBlur}
          >
            <WritingEditor
              document={current.draft}
              chapterTitle={current.title}
              candidates={candidates.candidates}
              candidatesState={candidates.state}
              onRetryCandidates={candidates.retry}
              onChange={handleChange}
              onOpenEntity={onOpenEntity}
              editorRef={editorRef}
            />
          </div>
        </>
      )}
    </div>
  );
}
