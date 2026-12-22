/**
 * Página de un capítulo del manuscrito.
 *
 * Ocupa la pestaña del capítulo: carga su documento por IPC a partir del mundo,
 * el libro y el capítulo, mantiene el borrador en memoria y lo autoguarda con la
 * cola existente. Alrededor del editor, que es la vista de escritura con ancho
 * de lectura, monta una columna plegable con los capítulos del libro y una
 * píldora flotante con el estado del guardado y un popover de ajustes (lectura,
 * objetivo, estado y separadores) que nunca desplaza el editor. La columna solo
 * declara la apertura de otro capítulo: el shell la conecta a sus pestañas.
 */
import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/react';
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';

import type { EntityRichTextDocument } from '../../shared/contracts/entities';
import type {
  WritingChapterStatus,
  WritingChapterSummary,
  WritingSceneSeparator,
} from '../../shared/contracts/writing';
import {
  WRITING_PAPER_SIZES,
  WRITING_PAPER_SIZE_DEFAULT,
  normalizeWritingPaperSize,
  writingPaperHeightMm,
  writingPaperWidthMm,
  type WritingPaperSize,
} from '../../shared/writing/paper';
import { Button } from '../components/button';
import { Checkbox } from '../components/checkbox';
import { IconButton } from '../components/icon-button';
import { SelectField } from '../components/select-field';
import { useEntityCandidates } from '../hooks/use-entity-candidates';
import { useI18n } from '../i18n/provider';
import { cx } from '../lib/class-names';
import { WritingChaptersPanel } from './writing-chapters-panel';
import { WritingEditor } from './writing-editor';
import { WritingLexiconPanel } from './writing-lexicon-panel';
import { WritingMarginNotes } from './writing-margin-notes';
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
      /** Nota de autor única del capítulo; se edita en el lateral. */
      readonly note: string | null;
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
/** Límites de la escala de texto de la hoja, en porcentaje entero. */
const TEXT_SCALE_MIN = 90;
const TEXT_SCALE_MAX = 130;
const TEXT_SCALE_STEP = 5;

/**
 * Ancho a partir del cual la columna de capítulos se pliega al abrirse la
 * página: en ventanas estrechas el editor conserva la prioridad.
 */
const CHAPTERS_COLUMN_MEDIA_QUERY = '(max-width: 64rem)';

/** Estado inicial de la columna de capítulos según el ancho de la ventana. */
function initialChaptersColumnOpen(): boolean {
  if (typeof window.matchMedia !== 'function') {
    return true;
  }

  return !window.matchMedia(CHAPTERS_COLUMN_MEDIA_QUERY).matches;
}

/**
 * Ancho a partir del cual la columna de apoyo arranca plegada: la hoja
 * conserva la prioridad en ventanas estrechas.
 *
 * Coincide con el corte responsive que apila las columnas bajo la hoja.
 */
const SUPPORT_COLUMN_MEDIA_QUERY = '(max-width: 72rem)';

/** Estado inicial de la columna de apoyo según el ancho de la ventana. */
function initialSupportColumnOpen(): boolean {
  if (typeof window.matchMedia !== 'function') {
    return true;
  }

  return !window.matchMedia(SUPPORT_COLUMN_MEDIA_QUERY).matches;
}

/** Lectura de la lista de capítulos del libro abierto. */
interface BookChaptersState {
  /** Mundo y libro a los que pertenece la lectura; `null` antes de cargar. */
  readonly key: string | null;
  readonly status: 'loading' | 'ready' | 'error';
  readonly chapters: readonly WritingChapterSummary[];
}

/** Lista vacía estable mientras no hay lectura del libro abierto. */
const NO_CHAPTERS: readonly WritingChapterSummary[] = [];

/**
 * Icono de chevron para plegar y desplegar las columnas laterales.
 *
 * El sentido indica hacia dónde se retira o se abre la columna: a la izquierda
 * en la columna de capítulos (que vive a la izquierda) y a la derecha en la de
 * apoyo (que vive a la derecha).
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

/** Icono de libro abierto para desplegar el léxico del mundo. */
function BookOpenIcon() {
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
      <path d="M10 5.5C8.5 4.3 6.6 3.8 4 4v11c2.6-.2 4.5.3 6 1.5 1.5-1.2 3.4-1.7 6-1.5V4c-2.6-.2-4.5.3-6 1.5Z" />
      <path d="M10 5.5v11" />
    </svg>
  );
}

/** Icono de deslizadores para abrir la apariencia y configuración del capítulo. */
function SettingsIcon() {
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
      <path d="M3 6h5" />
      <path d="M12 6h5" />
      <circle cx="10" cy="6" r="2" />
      <path d="M3 14h5" />
      <path d="M12 14h5" />
      <circle cx="10" cy="14" r="2" />
    </svg>
  );
}

/**
 * Marcador de un separador de escena dentro del documento.
 *
 * El esquema del editor es cerrado (solo párrafos, títulos, listas y citas), así
 * que el separador es un párrafo con este único glifo; su posición se guarda
 * aparte como metadato del capítulo.
 */
const SCENE_SEPARATOR_TEXT = '⁂';

/**
 * Clave del plugin de vista que marca los separadores sobre la hoja.
 *
 * El plugin solo decora; nunca transforma el documento.
 */
const sceneSeparatorPluginKey = new PluginKey('wcWritingSceneSeparator');

/** Clase de la decoración de un separador de escena sobre la hoja. */
const SCENE_SEPARATOR_CLASS = 'wc-writing-scene-separator';

/** ID opaco de separador; `randomUUID` no existe en entornos antiguos. */
function createSeparatorId(): string {
  const random = globalThis.crypto?.randomUUID?.();

  return random ?? `separator-${Math.random().toString(36).slice(2, 10)}`;
}

/** Índices de bloque de primer nivel que solo contienen el marcador. */
function separatorBlockIndexes(
  document: EntityRichTextDocument | null,
): number[] {
  if (document === null) {
    return [];
  }

  return (document.content ?? []).flatMap((node, index) => {
    const text = (node.content ?? [])
      .map((child) => (child.type === 'text' ? (child.text ?? '') : ''))
      .join('');

    return node.type === 'paragraph' && text.trim() === SCENE_SEPARATOR_TEXT
      ? [index]
      : [];
  });
}

/**
 * Ajusta la lista de separadores al documento: conserva los identificadores
 * de los bloques que siguen siendo marcador y asigna uno nuevo a los que
 * aparecen (redo, ↵ manual). Devuelve null si no hay cambios.
 */
function reconcileSeparators(
  document: EntityRichTextDocument | null,
  previous: readonly WritingSceneSeparator[],
): readonly WritingSceneSeparator[] | null {
  const indexes = separatorBlockIndexes(document);
  const idsByIndex = new Map(
    previous.map((separator) => [separator.blockIndex, separator.id] as const),
  );
  const next = indexes.map((blockIndex) => ({
    id: idsByIndex.get(blockIndex) ?? createSeparatorId(),
    blockIndex,
  }));
  const unchanged =
    next.length === previous.length &&
    next.every((separator) =>
      previous.some(
        (candidate) =>
          candidate.id === separator.id &&
          candidate.blockIndex === separator.blockIndex,
      ),
    );

  return unchanged ? null : next;
}

/** Posición inicial de un bloque de primer nivel dentro del documento. */
function blockPosition(doc: ProseMirrorNode, index: number): number {
  let position = 0;

  for (let i = 0; i < index; i += 1) {
    position += doc.child(i).nodeSize;
  }

  return position;
}

/**
 * Clave del plugin de vista que separa las páginas de la hoja.
 *
 * El plugin solo decora con huecos no editables; nunca transforma el
 * documento.
 */
const pageBreakPluginKey = new PluginKey<readonly PageBreakGap[]>(
  'wcWritingPageBreaks',
);

/** Clase de la decoración con el hueco entre dos páginas. */
const PAGE_GAP_CLASS = 'wc-writing-page-gap';

/** Milímetros a píxeles CSS: una pulgada son 96 px y 25,4 mm. */
const MM_TO_PX = 96 / 25.4;

/** Separación entre superficies de página, en píxeles. */
const PAGE_GAP_PX = 24;

/** Espera antes de recalcular los cortes tras un cambio, en ms. */
const PAGE_BREAK_DEBOUNCE_MS = 160;

/** Bloque de primer nivel medido sobre la hoja, en píxeles. */
export interface PageBreakBlock {
  /** Posición del bloque en el documento de ProseMirror. */
  readonly position: number;
  /** Distancia al inicio del área de escritura, sin los huecos ya pintados. */
  readonly top: number;
  /** Alto del bloque. */
  readonly height: number;
}

/** Hueco no editable que empuja un bloque al inicio de la página siguiente. */
export interface PageBreakGap {
  /** Posición del bloque empujado en el documento. */
  readonly position: number;
  /** Alto del hueco, en píxeles. */
  readonly height: number;
}

/** Métricas del papel con las que se calculan los cortes. */
export interface PageBreakMetrics {
  /** Alto útil de una página: el papel menos sus márgenes verticales. */
  readonly contentHeight: number;
  /** Distancia entre inicios de página consecutivos: papel más hueco. */
  readonly stride: number;
}

/**
 * Calcula los huecos que impiden que un bloque normal cruce el pie de página.
 *
 * Los bloques llegan medidos sin huecos y en orden: cada uno se coloca con el
 * desplazamiento que ya impusieron los anteriores. Si cruzaría el pie de su
 * página se empuja al inicio de la siguiente con un hueco que rellena el resto
 * de la página, sus márgenes y la separación. Un bloque más alto que una
 * página fluye sin hueco (nunca se recorta) y el siguiente vuelve a encajarse
 * en la página en la que caiga.
 */
export function computePageGaps(
  blocks: readonly PageBreakBlock[],
  metrics: PageBreakMetrics,
): PageBreakGap[] {
  const { contentHeight, stride } = metrics;

  if (contentHeight <= 0 || stride <= 0) {
    return [];
  }

  const gaps: PageBreakGap[] = [];
  let shift = 0;

  for (const block of blocks) {
    const top = block.top + shift;
    // El redondeo subpíxel nunca debe llevar la página por debajo de cero.
    const page = Math.max(0, Math.floor(top / stride));
    const pageEnd = page * stride + contentHeight;
    const crossesPage =
      top >= pageEnd ||
      (block.height <= contentHeight && top + block.height > pageEnd);

    if (!crossesPage) {
      continue;
    }

    const height = (page + 1) * stride - top;

    if (height > 0.5) {
      gaps.push({ position: block.position, height });
      shift += height;
    }
  }

  return gaps;
}

/** Opciones del plugin de cortes de página. */
interface PageBreakPluginOptions {
  /** Alto del papel elegido, en milímetros. */
  readonly paperHeightMm: number;
  /** Separación entre superficies de página, en píxeles. */
  readonly gapPx: number;
}

/**
 * Mide los bloques de primer nivel de la hoja y el alto útil de la página.
 *
 * Los huecos ya pintados desplazan los bloques: se descuentan para trabajar
 * siempre con las posiciones del documento sin cortes. El alto útil sale del
 * papel elegido menos los márgenes verticales reales del área de escritura.
 */
function measurePageBlocks(
  view: EditorView,
  paperHeightMm: number,
  gapPx: number,
): { blocks: PageBreakBlock[]; metrics: PageBreakMetrics } {
  const content = view.dom;
  const style = window.getComputedStyle(content);
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  const paddingBottom = Number.parseFloat(style.paddingBottom) || 0;
  const borderTop = Number.parseFloat(style.borderTopWidth) || 0;
  const contentRect = content.getBoundingClientRect();
  const origin = contentRect.top + borderTop + paddingTop;
  const positions: number[] = [];

  view.state.doc.forEach((_node, offset) => {
    positions.push(offset);
  });

  const blocks: PageBreakBlock[] = [];
  let index = 0;
  let shift = 0;

  for (const child of Array.from(content.children)) {
    const rect = child.getBoundingClientRect();

    if (child.classList.contains(PAGE_GAP_CLASS)) {
      shift += rect.height;
      continue;
    }

    const position = positions[index];

    index += 1;

    if (position !== undefined) {
      blocks.push({
        position,
        top: rect.top - origin - shift,
        height: rect.height,
      });
    }
  }

  const pageHeight = paperHeightMm * MM_TO_PX;

  return {
    blocks,
    metrics: {
      contentHeight: pageHeight - paddingTop - paddingBottom,
      stride: pageHeight + gapPx,
    },
  };
}

/**
 * Plugin de vista que separa las páginas de la hoja.
 *
 * Tras montarse, al cambiar el documento (con debounce) y al redimensionar la
 * ventana, mide los bloques, calcula los cortes y los publica como
 * decoraciones no editables: el JSON no cambia y `onChange` no se dispara.
 */
function createPageBreakPlugin({
  paperHeightMm,
  gapPx,
}: PageBreakPluginOptions): Plugin<readonly PageBreakGap[]> {
  return new Plugin<readonly PageBreakGap[]>({
    key: pageBreakPluginKey,
    state: {
      init: () => [],
      apply(transaction, gaps) {
        const published = transaction.getMeta(pageBreakPluginKey) as
          readonly PageBreakGap[] | undefined;

        if (published !== undefined) {
          return published;
        }

        // Mientras no se remida, los huecos acompañan al documento para que
        // ninguna decoración quede fuera de rango.
        return transaction.docChanged
          ? gaps.map((entry) => ({
              ...entry,
              position: transaction.mapping.map(entry.position),
            }))
          : gaps;
      },
    },
    props: {
      decorations(state) {
        const gaps = pageBreakPluginKey.getState(state) ?? [];

        if (gaps.length === 0) {
          return null;
        }

        return DecorationSet.create(
          state.doc,
          gaps.map((entry) =>
            Decoration.widget(
              entry.position,
              () => {
                const element = document.createElement('div');

                element.className = PAGE_GAP_CLASS;
                element.setAttribute('aria-hidden', 'true');
                element.contentEditable = 'false';
                element.style.blockSize = `${entry.height}px`;

                return element;
              },
              {
                side: -1,
                ignoreSelection: true,
                key: `page-gap-${entry.position}-${Math.round(entry.height)}`,
              },
            ),
          ),
        );
      },
    },
    view(editorView) {
      let timer: number | null = null;
      let disposed = false;

      const measure = (): void => {
        timer = null;

        if (disposed) {
          return;
        }

        // Una composición IME a medias mueve el DOM: se espera a que acabe.
        if (editorView.composing) {
          timer = window.setTimeout(measure, PAGE_BREAK_DEBOUNCE_MS);
          return;
        }

        const { blocks, metrics } = measurePageBlocks(
          editorView,
          paperHeightMm,
          gapPx,
        );
        const next = computePageGaps(blocks, metrics);
        const current = pageBreakPluginKey.getState(editorView.state) ?? [];
        const unchanged =
          current.length === next.length &&
          current.every((entry, index) => {
            const candidate = next[index];

            return (
              candidate !== undefined &&
              candidate.position === entry.position &&
              Math.abs(candidate.height - entry.height) < 1
            );
          });

        if (!unchanged) {
          editorView.dispatch(
            editorView.state.tr.setMeta(pageBreakPluginKey, next),
          );
        }
      };

      const schedule = (): void => {
        if (disposed) {
          return;
        }

        if (timer !== null) {
          window.clearTimeout(timer);
        }

        timer = window.setTimeout(measure, PAGE_BREAK_DEBOUNCE_MS);
      };

      const handleResize = (): void => {
        schedule();
      };

      window.addEventListener('resize', handleResize);
      schedule();

      return {
        update(_view, previousState) {
          // Solo los cambios del documento alteran las medidas; publicar los
          // huecos es una transacción con metadatos y no vuelve a programar.
          if (editorView.state.doc !== previousState.doc) {
            schedule();
          }
        },
        destroy() {
          disposed = true;
          window.removeEventListener('resize', handleResize);

          if (timer !== null) {
            window.clearTimeout(timer);
            timer = null;
          }
        },
      };
    },
  });
}

/**
 * Preferencias de lectura del capítulo.
 *
 * Son de sesión: viven en el estado de la página y no tocan el documento ni el
 * contrato de preferencias de la aplicación.
 */
interface ReadingPreferences {
  /** Oculta la píldora, las acciones y la barra; Escape lo desactiva. */
  readonly distractionFree: boolean;
  /** Sangra los párrafos del manuscrito. */
  readonly indent: boolean;
  /** Interlineado del texto, dentro de los límites admitidos. */
  readonly lineHeight: number;
  /** Ancho de lectura en caracteres, entre los límites admitidos. */
  readonly measure: number;
  /** Tamaño de papel de la hoja, de los valores del módulo compartido. */
  readonly paperSize: WritingPaperSize;
  /**
   * Dibuja las guías de página sobre la hoja.
   *
   * No parte ni transforma el documento y no afecta al guardado.
   */
  readonly pages: boolean;
  /** Escala del texto de la hoja, en porcentaje entero. */
  readonly textScale: number;
}

const DEFAULT_READING: ReadingPreferences = {
  distractionFree: false,
  indent: false,
  lineHeight: 1.6,
  measure: 70,
  paperSize: WRITING_PAPER_SIZE_DEFAULT,
  pages: false,
  textScale: 100,
};

export interface WritingChapterPageProps {
  /** Identificador del mundo al que pertenece el capítulo. */
  readonly worldId: string;
  /** Libro del capítulo abierto en la pestaña. */
  readonly bookId: string;
  /** Capítulo abierto en la pestaña. */
  readonly chapterId: string;
  /** Abre la pestaña de una ficha desde una mención del editor. */
  readonly onOpenEntity?: ((entityId: string) => void) | undefined;
  /**
   * Abre otro capítulo del libro en su pestaña.
   *
   * La columna compacta lo declara y lo invoca al seleccionar o crear; el shell
   * decide cómo abrir o activar la pestaña. Sin callback no se navega.
   */
  readonly onOpenChapter?:
    ((chapter: WritingChapterSummary) => void) | undefined;
}

interface ReadingControlsProps {
  readonly reading: ReadingPreferences;
  readonly spellCheck: boolean;
  readonly onToggleSpellCheck: (enabled: boolean) => void;
  readonly onToggleDistractionFree: (enabled: boolean) => void;
  readonly onUpdateReading: (patch: Partial<ReadingPreferences>) => void;
}

/**
 * Preferencias de lectura y corrector del capítulo.
 *
 * Memoizado: escribir solo cambia el borrador, de modo que las preferencias y
 * los callbacks estables evitan repintar los controles en cada pulsación. Vive
 * dentro del popover de ajustes; el título del capítulo no forma parte de él.
 */
const ReadingControls = memo(function ReadingControls({
  reading,
  spellCheck,
  onToggleSpellCheck,
  onToggleDistractionFree,
  onUpdateReading,
}: ReadingControlsProps) {
  const { messages, formats } = useI18n();
  const readingText = messages.writing.reading;
  const appearance = messages.writing.appearance;
  const lineHeightLabel = formats.formatNumber(reading.lineHeight, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const measureLabel = formats.formatNumber(reading.measure);
  const textScaleLabel = formats.formatNumber(reading.textScale);

  return (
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
      <SelectField
        label={readingText.paperSize}
        value={reading.paperSize}
        options={WRITING_PAPER_SIZES.map((size) => ({
          value: size,
          label: readingText.paperSizes[size],
        }))}
        onChange={(event) => {
          onUpdateReading({
            paperSize: normalizeWritingPaperSize(event.target.value),
          });
        }}
      />
      <Checkbox
        label={readingText.pages}
        hint={readingText.pagesHint}
        checked={reading.pages}
        onChange={(event) => {
          onUpdateReading({ pages: event.target.checked });
        }}
      />
      <Checkbox
        label={readingText.indent}
        checked={reading.indent}
        onChange={(event) => {
          onUpdateReading({ indent: event.target.checked });
        }}
      />
      <Checkbox
        label={messages.writing.editor.spellCheck}
        checked={spellCheck}
        onChange={(event) => {
          onToggleSpellCheck(event.target.checked);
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
      <label className="wc-writing-chapter-page__reading-field">
        <span>{appearance.textScale}</span>
        <input
          type="range"
          min={TEXT_SCALE_MIN}
          max={TEXT_SCALE_MAX}
          step={TEXT_SCALE_STEP}
          value={reading.textScale}
          aria-valuetext={appearance.textScaleValue(textScaleLabel)}
          onChange={(event) => {
            onUpdateReading({ textScale: Number(event.target.value) });
          }}
        />
        <span
          className="wc-writing-chapter-page__reading-value"
          aria-hidden="true"
        >
          {appearance.textScaleValue(textScaleLabel)}
        </span>
      </label>
    </div>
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
  /** Cambia o quita el objetivo del capítulo abierto. */
  readonly onChangeGoal: (goal: number | null) => void;
}

/**
 * Objetivo diario del capítulo: control para fijarlo, cambiarlo o quitarlo.
 *
 * Memoizado y con el borrador del input en estado local: teclear en el campo
 * solo repinta este bloque, nunca el editor ni el resto de la cabecera. El
 * objetivo es de sesión y no toca el autoguardado: cambiarlo no encola nada.
 * Su progreso se pinta en el panel de ajustes, bajo el control del objetivo.
 */
const ChapterGoal = memo(function ChapterGoal({
  goal,
  onChangeGoal,
}: ChapterGoalProps) {
  const { messages } = useI18n();
  const goalText = messages.writing.goal;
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
    </div>
  );
});

interface GoalProgressProps {
  /** Objetivo vigente; siempre positivo. */
  readonly goal: number;
  /** Palabras del último guardado; `null` mientras no hay recuento. */
  readonly wordCount: number | null;
}

/**
 * Progreso del objetivo diario dentro del panel de ajustes.
 *
 * Reutiliza el recuento confirmado del autoguardado y la barra de progreso
 * existente: no guarda estado propio ni recalcula las palabras. Memoizado para
 * que un cambio de estado del guardado solo repinte su texto.
 */
const GoalProgress = memo(function GoalProgress({
  goal,
  wordCount,
}: GoalProgressProps) {
  const { messages, formats } = useI18n();
  const goalText = messages.writing.goal;
  const saved = wordCount ?? 0;
  const percent = Math.min(100, Math.round((saved / goal) * 100));
  const progressText = goalText.progressValue(
    formats.formatNumber(saved),
    formats.plural(goal, messages.writing.autosave.words),
    percent,
  );

  return (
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
  );
});

interface ChapterMetaProps {
  /** Estado guardado del capítulo; ausente en el contrato equivale a borrador. */
  readonly status: WritingChapterStatus;
  readonly statusPending: boolean;
  readonly statusError: boolean;
  /** Separadores anclados a bloques del documento, en cualquier orden. */
  readonly separators: readonly WritingSceneSeparator[];
  readonly separatorsPending: boolean;
  readonly separatorsError: boolean;
  readonly onChangeStatus: (status: WritingChapterStatus) => void;
  readonly onRemoveSeparator: (id: string) => void;
}

/**
 * Estado y separadores de escena del capítulo.
 *
 * Memoizado y con callbacks estables: escribir no repinta estos controles y un
 * cambio de metadatos no toca el editor. La lista se pinta ordenada por bloque
 * pero conserva la clave `id` de cada separador.
 */
const ChapterMeta = memo(function ChapterMeta({
  status,
  statusPending,
  statusError,
  separators,
  separatorsPending,
  separatorsError,
  onChangeStatus,
  onRemoveSeparator,
}: ChapterMetaProps) {
  const { messages, formats } = useI18n();
  const meta = messages.writing.chapterMeta;
  const labelId = useId();
  const sortedSeparators = useMemo(
    () => [...separators].sort((a, b) => a.blockIndex - b.blockIndex),
    [separators],
  );

  return (
    <div
      className="wc-writing-chapter-page__meta"
      role="group"
      aria-label={meta.groupLabel}
    >
      <SelectField
        className="wc-writing-chapter-page__meta-status"
        label={meta.statusLabel}
        value={status}
        disabled={statusPending}
        error={statusError ? meta.statusError : undefined}
        options={[
          { value: 'draft', label: meta.statuses.draft },
          { value: 'in-review', label: meta.statuses['in-review'] },
          { value: 'done', label: meta.statuses.done },
        ]}
        onChange={(event) => {
          onChangeStatus(event.target.value as WritingChapterStatus);
        }}
      />
      <div className="wc-writing-chapter-page__separators">
        <p className="wc-writing-chapter-page__separators-label" id={labelId}>
          {meta.separatorsLabel}
        </p>
        <ul
          className="wc-writing-chapter-page__separators-list"
          aria-labelledby={labelId}
        >
          {sortedSeparators.map((separator) => {
            const position = formats.formatNumber(separator.blockIndex + 1);

            return (
              <li
                key={separator.id}
                className="wc-writing-chapter-page__separator"
              >
                <span className="wc-writing-chapter-page__separator-position">
                  {meta.separatorPosition(position)}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={separatorsPending}
                  aria-label={meta.removeSeparatorNamed(position)}
                  onClick={() => {
                    onRemoveSeparator(separator.id);
                  }}
                >
                  {meta.removeSeparator}
                </Button>
              </li>
            );
          })}
        </ul>
        {sortedSeparators.length === 0 ? (
          <p className="wc-page__note">{meta.separatorsEmpty}</p>
        ) : null}
        {separatorsError ? (
          <p className="wc-form__error" role="alert">
            {meta.separatorsError}
          </p>
        ) : null}
      </div>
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
 * La píldora, el estado del guardado y el editor son subárboles memoizados con
 * props estables: escribir no repinta la píldora y guardar no repinta Tiptap.
 *
 * Está memoizada: recibe solo valores estables (los identificadores del mundo,
 * libro y capítulo abiertos y callbacks envueltos en `useCallback`) en lugar
 * del objeto de detalle del mundo, cuya identidad cambia aunque su contenido sea
 * equivalente. Así la barra superior y la tira de pestañas no repintan el editor
 * ni su autoguardado. No lleva `key`: la identidad de la pestaña es el capítulo
 * abierto y la página se limpia al cambiarla.
 */
export const WritingChapterPage = memo(function WritingChapterPage({
  worldId,
  bookId,
  chapterId,
  onOpenEntity,
  onOpenChapter,
}: WritingChapterPageProps) {
  const { messages, formats } = useI18n();
  const writing = messages.writing;
  const appearance = writing.appearance;
  const api = window.worldCraft.writing;
  const candidates = useEntityCandidates(worldId);
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<ChapterSnapshot | null>(null);
  const [reading, setReading] = useState<ReadingPreferences>(DEFAULT_READING);
  // Columna de capítulos: el plegado es de la sesión de la página y sobrevive
  // al cambio de capítulo (la pestaña reutiliza el componente). En ventanas
  // estrechas arranca plegada.
  const [chaptersOpen, setChaptersOpen] = useState(initialChaptersColumnOpen);
  const chaptersTitleId = useId();
  const chaptersBodyId = useId();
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

  // Píldora de estado y popover de ajustes: el panel se ancla a la píldora y se
  // cierra con Escape, con un clic fuera o al cambiar de capítulo. El foco se
  // queda en el botón que lo abre (patrón disclosure, sin trampa de foco).
  const [spellCheck, setSpellCheck] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsChapterKey, setSettingsChapterKey] = useState(chapterKey);
  const settingsId = useId();
  const pillRef = useRef<HTMLDivElement | null>(null);
  const settingsButtonRef = useRef<HTMLButtonElement | null>(null);

  // Léxico del mundo: se abre desde la píldora y se apila en la columna de
  // apoyo, bajo las notas. Se cierra con Escape, con un clic fuera o al
  // cambiar de capítulo; el panel es autocontenido y hace su propia carga.
  const [lexiconOpen, setLexiconOpen] = useState(false);
  const lexiconId = useId();
  const lexiconRef = useRef<HTMLDivElement | null>(null);
  const lexiconButtonRef = useRef<HTMLButtonElement | null>(null);

  if (settingsChapterKey !== chapterKey) {
    setSettingsChapterKey(chapterKey);
    setSettingsOpen(false);
    setLexiconOpen(false);
  }

  // Estado y separadores viven fuera del snapshot a propósito: escribir solo
  // cambia el borrador, así que los callbacks de la cabecera pueden ser
  // estables y no repintan los controles en cada pulsación.
  const [chapterStatus, setChapterStatus] =
    useState<WritingChapterStatus>('draft');
  const [separators, setSeparators] = useState<
    readonly WritingSceneSeparator[]
  >([]);
  const [statusPending, setStatusPending] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const [separatorsPending, setSeparatorsPending] = useState(false);
  const [separatorsError, setSeparatorsError] = useState(false);

  // Columna de apoyo: el plegado global es de la página y sobrevive al cambio
  // de capítulo. En ventanas estrechas arranca plegada para que la hoja
  // conserve la prioridad.
  const [supportOpen, setSupportOpen] = useState(initialSupportColumnOpen);
  const supportBodyId = useId();

  // Capítulos del libro abierto: la columna compacta es de la página. La
  // lectura se identifica por mundo y libro para no aplicar respuestas tardías
  // de otro libro, y el alta se serializa con una ref síncrona.
  const chaptersKey = `${worldId}\u0000${bookId}`;
  const [bookChapters, setBookChapters] = useState<BookChaptersState>({
    key: null,
    status: 'loading',
    chapters: [],
  });
  const [chaptersToken, setChaptersToken] = useState(0);
  const [creatingChapter, setCreatingChapter] = useState(false);
  const [createChapterErrorKey, setCreateChapterErrorKey] = useState<
    string | null
  >(null);
  const chaptersKeyRef = useRef(chaptersKey);
  const creatingChapterRef = useRef(false);

  // Reflejos de la clave del capítulo y de los metadatos vigentes: los
  // callbacks leen el valor actual sin depender del estado por closure y una
  // respuesta tardía de otro capítulo se descarta al comparar la clave.
  const chapterKeyRef = useRef(chapterKey);
  const statusRef = useRef(chapterStatus);
  const separatorsRef = useRef(separators);

  // En layout effect la ref está al día antes de que una promesa de IPC
  // resuelta tras el commit pueda comparar la clave y aplicar datos viejos.
  useLayoutEffect(() => {
    chapterKeyRef.current = chapterKey;
  }, [chapterKey]);

  useLayoutEffect(() => {
    chaptersKeyRef.current = chaptersKey;
  }, [chaptersKey]);

  // Sin resultado para el libro abierto se pinta «cargando»: el efecto no fija
  // estado de forma síncrona.
  const chaptersStatus: 'loading' | 'ready' | 'error' =
    bookChapters.key === chaptersKey ? bookChapters.status : 'loading';
  const currentBookChapters =
    bookChapters.key === chaptersKey ? bookChapters.chapters : NO_CHAPTERS;

  useEffect(() => {
    let cancelled = false;
    const key = chaptersKey;

    void api
      .listChapters({ worldId, bookId })
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (!result.ok) {
          setBookChapters({ key, status: 'error', chapters: [] });
          return;
        }

        setBookChapters({ key, status: 'ready', chapters: result.data });
      })
      .catch(() => {
        if (!cancelled) {
          setBookChapters({ key, status: 'error', chapters: [] });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [api, worldId, bookId, chaptersKey, chaptersToken]);

  // Al empezar cada carga (capítulo nuevo o reintento) se limpian pendientes y
  // errores de metadatos. Se deriva durante el render, como el objetivo,
  // porque `set-state-in-effect` no permite hacerlo de forma síncrona dentro
  // del efecto.
  const loadKey = `${chapterKey}\u0000${revision}`;
  const [metaLoadKey, setMetaLoadKey] = useState(loadKey);

  if (metaLoadKey !== loadKey) {
    setMetaLoadKey(loadKey);
    setStatusPending(false);
    setSeparatorsPending(false);
    setStatusError(false);
    setSeparatorsError(false);
  }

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

  /*
   * Palabras del pie de la columna: el total del libro ya cargado, con el
   * recuento confirmado del capítulo activo en lugar de su cifra de la lista
   * (que es de cuando se cargó). Mientras la lista no está, se muestra lo que
   * haya del capítulo activo; sin nada cargado, el pie no se pinta.
   */
  const chaptersWordCount = useMemo<number | null>(() => {
    if (chaptersStatus !== 'ready') {
      return wordCount;
    }

    return currentBookChapters.reduce(
      (total, chapter) =>
        total +
        (chapter.id === chapterId && wordCount !== null
          ? wordCount
          : chapter.wordCount),
      0,
    );
  }, [chaptersStatus, currentBookChapters, chapterId, wordCount]);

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

      // El detalle trae los metadatos normalizados: el estado y los
      // separadores se aplican aparte del borrador para no repintar el editor.
      const loadedStatus = result.data.status ?? 'draft';
      const loadedSeparators = result.data.separators ?? [];
      statusRef.current = loadedStatus;
      separatorsRef.current = loadedSeparators;
      setChapterStatus(loadedStatus);
      setSeparators(loadedSeparators);

      setSnapshot({
        worldId,
        bookId,
        chapterId,
        revision,
        status: 'ready',
        title: result.data.title,
        draft: result.data.document,
        note: result.data.authorNote ?? null,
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

  const toggleSupport = useCallback((open: boolean): void => {
    setSupportOpen(open);

    // El léxico vive dentro del lateral: si se pliega, no puede seguir
    // anunciándose como expandido con el panel oculto.
    if (!open) {
      setLexiconOpen(false);
    }
  }, []);

  // Cerrar el léxico no toca el editor: solo oculta el panel del lateral.
  const closeLexicon = useCallback((): void => {
    setLexiconOpen(false);
  }, []);

  const toggleChapters = useCallback((open: boolean): void => {
    setChaptersOpen(open);
  }, []);

  const retryBookChapters = useCallback((): void => {
    setBookChapters({ key: chaptersKey, status: 'loading', chapters: [] });
    setChaptersToken((token) => token + 1);
  }, [chaptersKey]);

  /** Selecciona otro capítulo: solo navega si difiere del abierto. */
  const selectBookChapter = useCallback(
    (selectedId: string): void => {
      if (selectedId === chapterId) {
        return;
      }

      const selected = currentBookChapters.find(
        (chapter) => chapter.id === selectedId,
      );

      if (selected !== undefined) {
        onOpenChapter?.(selected);
      }
    },
    [chapterId, currentBookChapters, onOpenChapter],
  );

  /**
   * Crea un capítulo al final del libro y lo añade a la columna.
   *
   * Si la pestaña puede abrirse, se pide justo después; sin callback el
   * capítulo solo queda listado. Una respuesta tardía de otro libro no pisa la
   * lista del nuevo.
   */
  const createBookChapter = useCallback((): void => {
    if (creatingChapterRef.current) {
      return;
    }

    creatingChapterRef.current = true;
    setCreatingChapter(true);
    setCreateChapterErrorKey(null);
    const key = chaptersKeyRef.current;

    const settle = (ok: boolean): void => {
      creatingChapterRef.current = false;
      setCreatingChapter(false);

      if (!ok && chaptersKeyRef.current === key) {
        setCreateChapterErrorKey(key);
      }
    };

    void api
      .createChapter({ worldId, bookId })
      .then((result) => {
        if (!result.ok) {
          settle(false);
          return;
        }

        const created = result.data;

        setBookChapters((current) =>
          current.key === key
            ? { ...current, chapters: [...current.chapters, created] }
            : current,
        );
        settle(true);

        if (chaptersKeyRef.current === key) {
          onOpenChapter?.(created);
        }
      })
      .catch(() => {
        settle(false);
      });
  }, [api, worldId, bookId, onOpenChapter]);

  // Sin distracciones se sale con Escape. Se respeta el Escape que ya consumió
  // un menú o diálogo abierto para no cerrar dos capas de golpe.
  useEffect(() => {
    if (!reading.distractionFree) {
      return;
    }

    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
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

  // El popover de ajustes se cierra al pulsar fuera de la píldora; mismo patrón
  // que el menú de acciones. Con el panel cerrado no hay listener.
  useEffect(() => {
    if (!settingsOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target;

      if (
        target instanceof Node &&
        pillRef.current?.contains(target) !== true
      ) {
        setSettingsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [settingsOpen]);

  // El léxico se cierra al pulsar fuera de su panel o de su botón en la
  // píldora; con el panel cerrado no hay listener.
  useEffect(() => {
    if (!lexiconOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target;

      if (!(target instanceof Node)) {
        return;
      }

      // El botón de la píldora alterna el panel: si contara como «fuera», el
      // clic lo cerraría y el toggle lo volvería a abrir.
      if (
        lexiconRef.current?.contains(target) !== true &&
        lexiconButtonRef.current?.contains(target) !== true
      ) {
        setLexiconOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [lexiconOpen]);

  const updateReading = useCallback(
    (patch: Partial<ReadingPreferences>): void => {
      setReading((currentReading) => ({ ...currentReading, ...patch }));
    },
    [],
  );

  const toggleSpellCheck = useCallback((enabled: boolean): void => {
    setSpellCheck(enabled);
  }, []);

  const changeGoal = useCallback((goal: number | null): void => {
    setWordGoal(goal);
  }, []);

  /**
   * Guarda la lista de separadores sin tocar el borrador.
   *
   * Recibe la lista ya calculada (no la lee del estado por closure) para que
   * los callbacks que la usan sean estables. Si falla no se revierte: el
   * párrafo del separador ya está en el documento y quitar el metadato vuelve
   * a intentar guardarlo.
   */
  const persistSeparators = useCallback(
    (list: readonly WritingSceneSeparator[]): void => {
      const key = chapterKeyRef.current;

      setSeparatorsPending(true);
      setSeparatorsError(false);

      const settle = (ok: boolean): void => {
        // Respuesta tardía de otro capítulo: se descarta sin tocar controles.
        if (chapterKeyRef.current !== key) {
          return;
        }

        if (!ok) {
          setSeparatorsError(true);
        }

        setSeparatorsPending(false);
      };

      void api
        .setChapterSeparators({ worldId, bookId, chapterId, separators: list })
        .then((result) => {
          settle(result.ok && result.data !== null);
        })
        .catch(() => {
          settle(false);
        });
    },
    [api, worldId, bookId, chapterId],
  );

  const changeStatus = useCallback(
    (next: WritingChapterStatus): void => {
      const key = chapterKeyRef.current;
      const previous = statusRef.current;

      if (next === previous) {
        return;
      }

      statusRef.current = next;
      setChapterStatus(next);
      setStatusPending(true);
      setStatusError(false);

      const settle = (ok: boolean): void => {
        if (chapterKeyRef.current !== key) {
          return;
        }

        if (!ok) {
          // El estado sí se revierte: es un único valor que el usuario puede
          // volver a cambiar, a diferencia de la lista optimista.
          statusRef.current = previous;
          setChapterStatus(previous);
          setStatusError(true);
        }

        setStatusPending(false);
      };

      void api
        .setChapterStatus({ worldId, bookId, chapterId, status: next })
        .then((result) => {
          settle(result.ok && result.data !== null);
        })
        .catch(() => {
          settle(false);
        });
    },
    [api, worldId, bookId, chapterId],
  );

  /**
   * Inserta un separador tras el bloque de primer nivel de la selección.
   *
   * Lo invoca el menú de la barra del editor: la página sigue siendo dueña del
   * documento y de la lista de metadatos. No mueve el foco por sí mismo; el
   * cursor del editor no se altera y la lista se actualiza de forma optimista
   * antes de persistirse.
   */
  const addSeparator = useCallback((): void => {
    const editor = editorRef.current;

    if (editor === null) {
      return;
    }

    const { state } = editor;
    const paragraph = state.schema.nodes.paragraph;

    if (paragraph === undefined) {
      return;
    }

    const index = Math.min(
      state.selection.$from.index(0) + 1,
      state.doc.childCount,
    );
    const position = blockPosition(state.doc, index);

    const next: readonly WritingSceneSeparator[] = [
      // Lo insertado desplaza un bloque a los separadores que estaban en esa
      // posición o después.
      ...separatorsRef.current.map((separator) =>
        separator.blockIndex >= index
          ? { ...separator, blockIndex: separator.blockIndex + 1 }
          : separator,
      ),
      { id: createSeparatorId(), blockIndex: index },
    ];

    // La lista se actualiza antes del despacho: la reconciliación que dispara
    // el cambio del documento no debe ver el estado anterior.
    separatorsRef.current = next;
    setSeparators(next);

    const transaction = state.tr.insert(
      position,
      paragraph.create(null, state.schema.text(SCENE_SEPARATOR_TEXT)),
    );

    // El separador es su propio paso de deshacer: Ctrl+Z no deshace a la vez
    // texto y separador dejando la lista de metadatos desincronizada.
    closeHistory(transaction);
    editor.view.dispatch(transaction);
    persistSeparators(next);
  }, [persistSeparators]);

  /**
   * Quita un separador: borra su párrafo si sigue siendo el marcador y
   * actualiza el metadato. Si el bloque ya no coincide, solo se retira de la
   * lista y se reintenta guardarla.
   */
  const removeSeparator = useCallback(
    (id: string): void => {
      const target = separatorsRef.current.find(
        (separator) => separator.id === id,
      );

      if (target === undefined) {
        return;
      }

      const index = target.blockIndex;
      const editor = editorRef.current;
      let removedBlock = false;
      let transaction: Transaction | null = null;

      if (editor !== null) {
        const { state } = editor;
        const paragraph = state.schema.nodes.paragraph;

        if (index < state.doc.childCount && paragraph !== undefined) {
          const node = state.doc.child(index);

          if (
            node.type === paragraph &&
            node.textContent.trim() === SCENE_SEPARATOR_TEXT
          ) {
            const position = blockPosition(state.doc, index);

            transaction = state.tr;

            if (state.doc.childCount === 1) {
              // Un documento sin bloques es inválido: se deja uno vacío.
              transaction.replaceWith(
                position,
                position + node.nodeSize,
                paragraph.create(),
              );
            } else {
              transaction.delete(position, position + node.nodeSize);
            }

            // Igual que al insertar: el borrado no se funde con la edición
            // anterior en el historial.
            closeHistory(transaction);
            removedBlock = true;
          }
        }
      }

      const next: readonly WritingSceneSeparator[] = separatorsRef.current
        .filter((separator) => separator.id !== id)
        .map((separator) =>
          // Solo se reindexa si el bloque se borró de verdad.
          removedBlock && separator.blockIndex > index
            ? { ...separator, blockIndex: separator.blockIndex - 1 }
            : separator,
        );

      // La lista se actualiza antes del despacho: la reconciliación que dispara
      // el cambio del documento no debe reañadir el separador quitado.
      separatorsRef.current = next;
      setSeparators(next);

      if (editor !== null && transaction !== null) {
        editor.view.dispatch(transaction);
      }

      persistSeparators(next);
      // El botón de quitar desaparece con su elemento: el foco se refugia en
      // el disparador del popover para no caer en <body>.
      settingsButtonRef.current?.focus();
    },
    [persistSeparators],
  );

  const toggleDistractionFree = useCallback(
    (enabled: boolean): void => {
      // «Sin distracciones» compite con la hoja: mientras está activo la
      // página retira la vista de imprenta, pero conserva sus preferencias.
      updateReading({ distractionFree: enabled });

      if (enabled) {
        // La píldora se oculta y su popover se cierra: el control que tenía el
        // foco desaparece, así que el foco pasa al editor y Escape devuelve la
        // cabecera.
        setSettingsOpen(false);
        editorRef.current?.commands.focus();
      }
    },
    [updateReading],
  );

  /**
   * Escape cierra el panel abierto desde cualquier control de la píldora y
   * devuelve el foco a su botón. Los ajustes mandan sobre el léxico cuando
   * ambos están abiertos. Se detiene el evento para no cerrar también otras
   * capas.
   */
  const handlePillKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape') {
      return;
    }

    if (settingsOpen) {
      event.preventDefault();
      event.stopPropagation();
      setSettingsOpen(false);
      settingsButtonRef.current?.focus();
      return;
    }

    if (lexiconOpen) {
      event.preventDefault();
      event.stopPropagation();
      setLexiconOpen(false);
      lexiconButtonRef.current?.focus();
    }
  };

  /** Escape cierra el léxico y devuelve el foco a su botón. */
  const handleLexiconKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!lexiconOpen || event.key !== 'Escape') {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    setLexiconOpen(false);
    lexiconButtonRef.current?.focus();
  };

  // Solo se aceptan ediciones de la lectura vigente: una transición tardía de
  // otro capítulo no puede pisar el borrador del nuevo. Depende del snapshot
  // vigente, no del estado del guardado: cambiar `dirty`/`saved` no recrea el
  // callback ni repinta el editor.
  const handleChange = useCallback(
    (document: EntityRichTextDocument | null): void => {
      if (current === null || current.status !== 'ready') {
        return;
      }

      const reconciled = reconcileSeparators(document, separatorsRef.current);

      if (reconciled !== null) {
        // El documento manda: deshacer/rehacer o editar el marcador a mano no
        // puede dejar separadores fantasma en los metadatos.
        separatorsRef.current = reconciled;
        setSeparators(reconciled);
        persistSeparators(reconciled);
      }

      setSnapshot({ ...current, draft: document });
      schedule(document);
    },
    [current, schedule, persistSeparators],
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
        '--wc-writing-text-scale': String(reading.textScale / 100),
        // La hoja y sus guías consumen el tamaño elegido del módulo
        // compartido: el ancho nunca lo decide el contenido.
        '--wc-writing-sheet-inline-size': `min(100%, ${writingPaperWidthMm(reading.paperSize)}mm)`,
        '--wc-writing-page-block-size': `${writingPaperHeightMm(reading.paperSize)}mm`,
        // La barra de herramientas mide el escenario (la ventana útil del
        // shell), no el papel: elegir A5 no comprime sus controles y puede
        // desbordar su columna de forma simétrica sin generar scroll de página.
        '--wc-writing-stage-inline-size': `min(96rem, calc(100vw - var(--sidebar-width) - 2 * var(--space-6)))`,
        // El hueco entre páginas lo comparten el plugin de cortes, que lo
        // inserta, y la pintura de las superficies de la hoja.
        '--wc-writing-page-gap': `${PAGE_GAP_PX}px`,
      }) as CSSProperties,
    [reading],
  );

  // El panel del léxico vive fuera del capítulo abierto: la workspace se
  // mantiene montada durante la carga del siguiente capítulo para no recargar
  // un léxico que pertenece al mundo.
  const readyChapter =
    current !== null && current.status === 'ready' ? current : null;

  // La hoja es la vista de lectura por defecto: está activa en cuanto el
  // capítulo está listo. «Sin distracciones» compite con ella y la sustituye
  // mientras está activo, sin perder las preferencias elegidas.
  const sheetReady = readyChapter !== null && !reading.distractionFree;

  /*
   * Los separadores de escena son párrafos con el glifo del marcador y nada en
   * el documento los distingue: sobre la hoja se decoran como cortes de
   * imprenta con un plugin de vista. Las decoraciones no modifican el
   * documento ni disparan `onChange`, y al ocultar la hoja se retira el plugin.
   *
   * Depende solo de valores estables: mostrar la hoja o terminar la carga del
   * capítulo. El snapshot cambia en cada pulsación y no debe re-registrar el
   * plugin mientras se escribe.
   */
  useEffect(() => {
    if (!sheetReady) {
      return;
    }

    const editor = editorRef.current;

    if (editor === null) {
      return;
    }

    const plugin = new Plugin({
      key: sceneSeparatorPluginKey,
      props: {
        decorations(state) {
          const paragraph = state.schema.nodes.paragraph;

          if (paragraph === undefined) {
            return null;
          }

          const decorations: Decoration[] = [];

          state.doc.forEach((node, offset) => {
            if (
              node.type === paragraph &&
              node.textContent.trim() === SCENE_SEPARATOR_TEXT
            ) {
              decorations.push(
                Decoration.node(offset, offset + node.nodeSize, {
                  class: SCENE_SEPARATOR_CLASS,
                }),
              );
            }
          });

          return DecorationSet.create(state.doc, decorations);
        },
      },
    });

    editor.registerPlugin(plugin);

    return () => {
      // Al cambiar de capítulo el editor puede haberse destruido ya.
      if (!editor.isDestroyed) {
        editor.unregisterPlugin(sceneSeparatorPluginKey);
      }
    };
  }, [sheetReady]);

  /*
   * Cortes de página: solo con la hoja y el modo páginas activos. El plugin
   * mide los bloques y decora el hueco entre páginas sin tocar el documento;
   * al cambiar de papel se vuelve a registrar para recalcular con el alto
   * nuevo. En modo continuo se retira y no queda ningún corte ni hueco.
   *
   * Depende de valores estables: escribir no re-registra el plugin; sus
   * cambios llegan por el debounce interno del propio plugin.
   */
  useEffect(() => {
    if (!sheetReady || !reading.pages) {
      return;
    }

    const editor = editorRef.current;

    if (editor === null) {
      return;
    }

    const plugin = createPageBreakPlugin({
      paperHeightMm: writingPaperHeightMm(reading.paperSize),
      gapPx: PAGE_GAP_PX,
    });

    editor.registerPlugin(plugin);

    return () => {
      if (!editor.isDestroyed) {
        editor.unregisterPlugin(pageBreakPluginKey);
      }
    };
  }, [sheetReady, reading.pages, reading.paperSize]);

  return (
    <div
      className={cx(
        'wc-page',
        'wc-writing-chapter-page',
        // Solo con el capítulo listo: en carga o error no hay hoja que pintar.
        sheetReady && 'wc-writing-chapter-page--sheet',
        // Las guías de página se dibujan sobre la hoja con el tamaño elegido.
        sheetReady && reading.pages && 'wc-writing-chapter-page--pages',
        reading.distractionFree && 'wc-writing-chapter-page--focus',
      )}
    >
      {current === null ? (
        <p className="wc-page__status" role="status">
          {writing.editor.loading}
        </p>
      ) : readyChapter === null ? (
        <section className="wc-alert" role="alert">
          <h2 className="wc-alert__title">{writing.editor.errorTitle}</h2>
          <p>{writing.editor.errorDescription}</p>
          <div className="wc-alert__actions">
            <Button variant="secondary" onClick={retry}>
              {writing.retry}
            </Button>
          </div>
        </section>
      ) : null}
      {readyChapter !== null || current === null ? (
        <div
          className="wc-writing-chapter-page__workspace"
          data-chapters-open={chaptersOpen}
          data-support-open={supportOpen}
        >
          {readyChapter !== null ? (
            <>
              <aside
                className="wc-writing-chapter-page__chapters"
                data-open={chaptersOpen}
                aria-labelledby={chaptersTitleId}
              >
                <header className="wc-writing-chapter-page__chapters-header">
                  <h3
                    className="wc-writing-chapter-page__chapters-title"
                    id={chaptersTitleId}
                  >
                    {writing.chapters.panelTitle}
                  </h3>
                  {/* La columna está a la izquierda: plegar apunta a la
                      izquierda y desplegar a la derecha. */}
                  <IconButton
                    label={
                      chaptersOpen
                        ? writing.chapters.collapse
                        : writing.chapters.expand
                    }
                    icon={
                      <ChevronIcon
                        direction={chaptersOpen ? 'left' : 'right'}
                      />
                    }
                    size="sm"
                    aria-expanded={chaptersOpen}
                    aria-controls={chaptersBodyId}
                    onClick={() => {
                      toggleChapters(!chaptersOpen);
                    }}
                  />
                </header>
                <div
                  className="wc-writing-chapter-page__chapters-body"
                  id={chaptersBodyId}
                  hidden={!chaptersOpen}
                >
                  {chaptersStatus === 'loading' ? (
                    <p className="wc-page__note" role="status">
                      {writing.loading}
                    </p>
                  ) : chaptersStatus === 'error' ? (
                    <div className="wc-alert wc-alert--inline" role="alert">
                      <p>{writing.errorDescription}</p>
                      <div className="wc-alert__actions">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={retryBookChapters}
                        >
                          {writing.retry}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <WritingChaptersPanel
                      compact
                      chapters={currentBookChapters}
                      activeChapterId={chapterId}
                      busy={creatingChapter}
                      onSelect={selectBookChapter}
                      onCreate={createBookChapter}
                    />
                  )}
                  {createChapterErrorKey === chaptersKey ? (
                    <p className="wc-form__error" role="alert">
                      {writing.chapters.operationError}
                    </p>
                  ) : null}
                </div>
                {chaptersOpen && chaptersWordCount !== null ? (
                  <footer className="wc-writing-chapter-page__chapters-footer">
                    <p className="wc-writing-chapter-page__chapters-total">
                      {formats.plural(
                        chaptersWordCount,
                        writing.chapters.wordCount,
                      )}
                    </p>
                  </footer>
                ) : null}
              </aside>
              <div
                className="wc-writing-chapter-page__editor"
                style={editorStyle}
                onBlur={handleEditorBlur}
              >
                <WritingEditor
                  document={readyChapter.draft}
                  chapterTitle={readyChapter.title}
                  candidates={candidates.candidates}
                  candidatesState={candidates.state}
                  spellCheck={spellCheck}
                  onRetryCandidates={candidates.retry}
                  onChange={handleChange}
                  onOpenEntity={onOpenEntity}
                  onAddSeparator={addSeparator}
                  editorRef={editorRef}
                />
                {/*
                 * Píldora inferior: guardado, recuento y ajustes del capítulo.
                 * El panel se ancla a ella y flota sobre la hoja, así que
                 * abrirlo nunca desplaza el editor. El popover va después del
                 * botón para que Tab entre en él de forma natural; el foco se
                 * queda en el botón (patrón disclosure, sin trampa de foco).
                 */}
                <div
                  className="wc-writing-chapter-page__pill"
                  role="group"
                  aria-label={appearance.pillLabel}
                  ref={pillRef}
                  onKeyDown={handlePillKeyDown}
                >
                  <AutosaveStatus
                    state={autosaveState}
                    lastSavedAt={lastSavedAt}
                    wordCount={wordCount}
                    onRetry={retryAutosave}
                  />
                  <span
                    className="wc-writing-chapter-page__pill-divider"
                    aria-hidden="true"
                  />
                  <IconButton
                    ref={lexiconButtonRef}
                    className="wc-writing-chapter-page__pill-lexicon"
                    label={writing.support.lexicon}
                    icon={<BookOpenIcon />}
                    size="sm"
                    aria-expanded={lexiconOpen}
                    aria-controls={lexiconOpen ? lexiconId : undefined}
                    onClick={() => {
                      // El panel vive en el lateral derecho: si está plegado
                      // se despliega primero para que el léxico sea visible.
                      // El foco se queda en este botón.
                      if (!supportOpen) {
                        toggleSupport(true);
                      }

                      setLexiconOpen((open) => !open);
                    }}
                  />
                  <IconButton
                    ref={settingsButtonRef}
                    label={appearance.settings}
                    icon={<SettingsIcon />}
                    size="sm"
                    aria-expanded={settingsOpen}
                    aria-controls={settingsOpen ? settingsId : undefined}
                    onClick={() => {
                      setSettingsOpen((open) => !open);
                    }}
                  />
                  {settingsOpen ? (
                    <div
                      className="wc-writing-chapter-page__settings"
                      id={settingsId}
                      role="group"
                      aria-label={appearance.panelLabel}
                    >
                      <ReadingControls
                        reading={reading}
                        spellCheck={spellCheck}
                        onToggleSpellCheck={toggleSpellCheck}
                        onToggleDistractionFree={toggleDistractionFree}
                        onUpdateReading={updateReading}
                      />
                      <ChapterGoal
                        goal={activeGoal}
                        onChangeGoal={changeGoal}
                      />
                      {activeGoal !== null && activeGoal > 0 ? (
                        <GoalProgress goal={activeGoal} wordCount={wordCount} />
                      ) : null}
                      <ChapterMeta
                        status={chapterStatus}
                        statusPending={statusPending}
                        statusError={statusError}
                        separators={separators}
                        separatorsPending={separatorsPending}
                        separatorsError={separatorsError}
                        onChangeStatus={changeStatus}
                        onRemoveSeparator={removeSeparator}
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </>
          ) : null}
          {/*
           * Columna de apoyo derecha: plegable desde su cabecera. Monta la
           * tarjeta de nota del capítulo, remontada por capítulo con su
           * clave, y el léxico del mundo cuando se abre desde la píldora. Se
           * apilan en el mismo cuerpo con scroll. Plegada, solo mide su
           * cabecera y devuelve el ancho a la hoja.
           */}
          <aside
            className="wc-writing-chapter-page__support"
            data-open={supportOpen}
          >
            <header className="wc-writing-chapter-page__support-header">
              <div className="wc-writing-chapter-page__support-actions">
                {/* La columna está a la derecha: plegar apunta a la derecha
                    y desplegar a la izquierda. */}
                <IconButton
                  label={
                    supportOpen
                      ? writing.support.collapse
                      : writing.support.expand
                  }
                  icon={
                    <ChevronIcon direction={supportOpen ? 'right' : 'left'} />
                  }
                  size="sm"
                  aria-expanded={supportOpen}
                  aria-controls={supportBodyId}
                  onClick={() => {
                    toggleSupport(!supportOpen);
                  }}
                />
              </div>
            </header>
            <div
              className="wc-writing-chapter-page__support-body"
              id={supportBodyId}
              hidden={!supportOpen}
            >
              {readyChapter !== null ? (
                <WritingMarginNotes
                  key={chapterKey}
                  worldId={worldId}
                  bookId={bookId}
                  chapterId={chapterId}
                  note={readyChapter.note}
                />
              ) : null}
              {lexiconOpen ? (
                <div
                  className="wc-writing-chapter-page__lexicon"
                  id={lexiconId}
                  ref={lexiconRef}
                  role="group"
                  aria-label={writing.lexicon.title}
                  onKeyDown={handleLexiconKeyDown}
                >
                  <WritingLexiconPanel
                    key={worldId}
                    worldId={worldId}
                    open={true}
                    onToggle={closeLexicon}
                  />
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
});
