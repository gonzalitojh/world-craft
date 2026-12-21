/**
 * Editor del capítulo activo del manuscrito.
 *
 * Envuelve `RichTextEditor` con la etiqueta del capítulo, las menciones del
 * mundo y dos acciones rápidas de novela: «Diálogo» inserta una raya en la
 * posición del cursor y entrecomilla la selección con comillas angulares, y
 * «Poema o canción» activa la cita y añade un salto duro para escribir versos.
 * Enter y Shift+Enter se adaptan al contexto: dentro de un verso añaden otro
 * verso o salen de la cita, y en una línea de diálogo abren la siguiente con
 * raya. El corrector enciende o apaga la revisión ortográfica de la sesión sin
 * tocar el documento; la página puede poseer su valor y entonces el control vive
 * en sus ajustes. El menú de la barra inserta el separador de escena cuando la
 * página aporta la acción. No guarda: notifica cada cambio para que la vista
 * mantenga el borrador.
 */
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import {
  memo,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';

import type {
  EntityRichTextDocument,
  EntitySummary,
} from '../../shared/contracts/entities';
import { Button } from '../components/button';
import { Checkbox } from '../components/checkbox';
import { getMentionState } from '../components/editor/extensions/mention';
import { RichTextEditor } from '../components/editor/rich-text-editor';
import { useI18n } from '../i18n/provider';
import { countMentions } from './mention-count';

/** Estado de carga de las fichas candidatas a mención. */
export type WritingCandidatesState = 'loading' | 'ready' | 'error';

export interface WritingEditorProps {
  /** Borrador actual del capítulo activo. */
  readonly document: EntityRichTextDocument | null;
  /** Título del capítulo, para la etiqueta accesible del editor. */
  readonly chapterTitle: string;
  /** Fichas del mundo que se pueden mencionar con `@` o `[[`. */
  readonly candidates: readonly EntitySummary[];
  /** Con `loading` o `error` las menciones quedan deshabilitadas. */
  readonly candidatesState?: WritingCandidatesState;
  readonly disabled?: boolean;
  /** Modo lectura: sin barra, sin acciones y sin atributos de formulario. */
  readonly readOnly?: boolean;
  /**
   * Corrector ortográfico controlado por la página.
   *
   * Con valor, la página posee el estado y el control se pinta en sus ajustes,
   * no en la fila de acciones; sin él, el editor mantiene su propio control.
   */
  readonly spellCheck?: boolean | undefined;
  readonly onChange: (document: EntityRichTextDocument | null) => void;
  readonly onOpenEntity?: ((entityId: string) => void) | undefined;
  readonly onRetryCandidates?: (() => void) | undefined;
  /** Inserta un separador de escena desde el menú de la barra. */
  readonly onAddSeparator?: (() => void) | undefined;
  /** Referencia al editor para foco programático o pruebas. */
  readonly editorRef?: RefObject<Editor | null> | undefined;
}

const DIALOGUE_MARK = '—';
const DIALOGUE_DASH = `${DIALOGUE_MARK} `;
const OPEN_QUOTE = '«';
const CLOSE_QUOTE = '»';

/** Idioma inicial del corrector; admite cualquier código BCP 47. */
const SPELLCHECK_LANGUAGE = 'es';

/** Inserta un salto duro en el cursor y deja la selección tras el nodo. */
function insertHardBreak(instance: Editor): void {
  const hardBreak = instance.schema.nodes.hardBreak;

  if (hardBreak === undefined) {
    return;
  }

  const node = hardBreak.create();

  instance
    .chain()
    .focus()
    .command(({ tr }) => {
      // El salto es su propio paso de historial, aislado de la edición previa.
      closeHistory(tr);

      // Con selección se sustituye: lo que se escriba tras el salto no debe
      // caer delante del texto seleccionado.
      if (!tr.selection.empty) {
        tr.deleteSelection();
      }

      const { from } = tr.selection;

      tr.insert(from, node);
      // Se recoloca la selección tras el salto en vez de confiar en el mapeo
      // de la transacción, que la dejaría antes del nodo.
      tr.setSelection(TextSelection.near(tr.doc.resolve(from + node.nodeSize)));
      return true;
    })
    .run();
}

/** Divide la línea de diálogo y abre la siguiente con raya. */
function splitDialogueLine(instance: Editor): void {
  instance
    .chain()
    .focus()
    .splitBlock()
    .command(({ tr }) => {
      // La división y la raya forman un único paso de historial.
      closeHistory(tr);

      const { $from } = tr.selection;

      if (!$from.parent.inlineContent) {
        return false;
      }

      const paragraphText = $from.parent.textContent;

      if (paragraphText.startsWith(DIALOGUE_MARK)) {
        return true;
      }

      // Si el resto de la línea ya empieza por espacio, basta la raya para no
      // dejar un doble espacio tras ella.
      const dash = instance.schema.text(
        paragraphText.startsWith(' ') ? DIALOGUE_MARK : DIALOGUE_DASH,
      );

      tr.insert($from.start(), dash);
      // El cursor queda tras la raya, listo para el texto del nuevo diálogo.
      tr.setSelection(
        TextSelection.near(tr.doc.resolve($from.start() + dash.nodeSize)),
      );
      return true;
    })
    .run();
}

/**
 * Editor enriquecido del capítulo con las acciones rápidas de novela.
 *
 * Las acciones trabajan sobre la selección actual: «Diálogo» inserta la raya
 * en el cursor y entrecomilla la selección si hacía falta, y «Poema» deja el
 * cursor tras el salto de verso.
 *
 * Está memoizado: el estado de autoguardado y las preferencias de lectura viven
 * fuera de sus props, así que un cambio de estado no vuelve a renderizar Tiptap. La
 * página debe entregarle callbacks estables (`useCallback`) para que el
 * memoizado funcione.
 *
 * El corrector admite dos dueños: sin `spellCheck` lo controla el propio editor
 * desde su fila de acciones; con la prop, lo controla la página y esta solo lo
 * aplica al área editable.
 */
export const WritingEditor = memo(function WritingEditor({
  document,
  chapterTitle,
  candidates,
  candidatesState = 'ready',
  disabled = false,
  readOnly = false,
  spellCheck,
  onChange,
  onOpenEntity,
  onRetryCandidates,
  onAddSeparator,
  editorRef,
}: WritingEditorProps) {
  const { messages, formats } = useI18n();
  const text = messages.writing.editor;
  const statusId = useId();
  const localRef = useRef<Editor | null>(null);
  const editor = editorRef ?? localRef;
  const [localSpellCheck, setLocalSpellCheck] = useState(true);
  const activeSpellCheck = spellCheck ?? localSpellCheck;
  // El resumen se deriva del documento que llega en cada cambio: insertar,
  // borrar o pegar texto con menciones actualiza el indicador sin efectos.
  const mentions = countMentions(document);
  // La fila de acciones ya no lleva los botones de novela: solo se pinta si
  // queda el corrector propio o el recuento de menciones.
  const showActionsRow = spellCheck === undefined || mentions.total > 0;

  const insertDialogue = (): void => {
    const instance = editor.current;

    if (instance === null || !instance.isEditable) {
      return;
    }

    const { from, to, empty, $from } = instance.state.selection;

    if (!$from.parent.inlineContent) {
      return;
    }

    const { doc, schema } = instance.state;
    const $to = doc.resolve(to);
    const transaction = instance.state.tr;

    // Cada acción es su propio paso de deshacer: no se funde con la edición
    // anterior ni con la siguiente pulsación del botón.
    closeHistory(transaction);

    if (!empty && $to.parent.inlineContent) {
      const selected = doc.textBetween(from, to);
      const before = from > 0 ? doc.textBetween(from - 1, from) : '';
      const after = to < doc.content.size ? doc.textBetween(to, to + 1) : '';

      // De atrás hacia delante: las posiciones menores no se desplazan. Cada
      // comilla solo se añade si ni el texto ni su borde ya la tienen.
      if (!selected.endsWith(CLOSE_QUOTE) && after !== CLOSE_QUOTE) {
        transaction.insert(to, schema.text(CLOSE_QUOTE));
      }

      if (!selected.startsWith(OPEN_QUOTE) && before !== OPEN_QUOTE) {
        transaction.insert(from, schema.text(OPEN_QUOTE));
      }
    }

    // La raya va en la posición del cursor, no al inicio del párrafo, como
    // texto plano: no toca listas ni formatos de bloque. Se comprueba el
    // carácter siguiente sobre la transacción ya con las comillas puestas para
    // no dejar un doble espacio.
    const following = transaction.doc.textBetween(from, from + 1);
    const dash = following === ' ' ? DIALOGUE_MARK : DIALOGUE_DASH;

    transaction.insert(from, schema.text(dash));
    // El cursor queda tras la raya; con selección, esta colapsa ahí sin borrar
    // el texto seleccionado.
    transaction.setSelection(
      TextSelection.near(transaction.doc.resolve(from + dash.length)),
    );

    // Sin cambios no se despacha: un paso vacío ensuciaría el historial.
    if (transaction.docChanged) {
      instance.view.dispatch(transaction);
    }

    instance.view.focus();
  };

  const insertVerse = (): void => {
    const instance = editor.current;

    if (instance === null || !instance.isEditable) {
      return;
    }

    const hardBreak = instance.schema.nodes.hardBreak;

    if (hardBreak === undefined) {
      return;
    }

    const node = hardBreak.create();
    const chain = instance.chain().focus();

    // Dentro de la cita otra pulsación no la quita: solo añade otro verso.
    if (!instance.isActive('blockquote')) {
      chain.setBlockquote();
    }

    chain
      .command(({ tr }) => {
        // Un solo paso de historial para la cita y el salto, aislado de la
        // edición anterior y de la siguiente pulsación.
        closeHistory(tr);

        // La selección ya viene desplazada por la cita: el salto cae al final
        // de lo seleccionado sin borrar el texto.
        const { $to } = tr.selection;
        const position = $to.parent.inlineContent ? $to.pos : $to.pos - 1;

        if (position < 0) {
          return false;
        }

        tr.insert(position, node);
        tr.setSelection(
          TextSelection.near(tr.doc.resolve(position + node.nodeSize)),
        );
        return true;
      })
      .run();
  };

  /**
   * Enter y Shift+Enter contextuales del editor de novela.
   *
   * Solo se intercepta la tecla cuando el foco está en el área editable, el
   * editor es editable y el selector de menciones está cerrado; así los
   * botones, los menús y la elección de menciones conservan su comportamiento.
   */
  const handleKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>): void => {
    const instance = editor.current;

    if (
      instance === null ||
      !instance.isEditable ||
      instance.view.composing ||
      event.key !== 'Enter' ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }

    const target = event.target;

    if (!(target instanceof Node) || !instance.view.dom.contains(target)) {
      return;
    }

    // Con el selector de menciones abierto, Enter elige la mención.
    if (getMentionState(instance.state).open) {
      return;
    }

    const { $from } = instance.state.selection;

    if (!$from.parent.inlineContent) {
      return;
    }

    // En listas Enter conserva su comportamiento: crear un elemento nuevo.
    if (instance.isActive('listItem')) {
      return;
    }

    if (instance.isActive('blockquote')) {
      event.preventDefault();
      event.stopPropagation();

      // Enter añade otro verso dentro de la cita; Shift+Enter sale de ella.
      if (event.shiftKey) {
        instance
          .chain()
          .focus()
          .command(({ tr }) => {
            // La salida de la cita es su propio paso de historial.
            closeHistory(tr);
            return true;
          })
          .toggleBlockquote()
          .run();
        return;
      }

      insertHardBreak(instance);
      return;
    }

    // En una línea de diálogo, Enter abre la siguiente con raya. Shift+Enter
    // no se intercepta: mantiene el salto duro normal.
    if (!event.shiftKey && $from.parent.textContent.startsWith(DIALOGUE_MARK)) {
      event.preventDefault();
      event.stopPropagation();
      splitDialogueLine(instance);
    }
  };

  return (
    <div className="wc-writing-editor" onKeyDownCapture={handleKeyDownCapture}>
      {readOnly || !showActionsRow ? null : (
        <div
          className="wc-writing-editor__actions"
          role="group"
          aria-label={text.actionsLabel}
        >
          {spellCheck === undefined ? (
            <Checkbox
              label={text.spellCheck}
              checked={localSpellCheck}
              disabled={disabled}
              onChange={(event) => {
                setLocalSpellCheck(event.target.checked);
              }}
            />
          ) : null}
          {mentions.total === 0 ? null : (
            <p className="wc-page__note wc-writing-editor__mentions">
              {[
                formats.plural(mentions.total, text.mentions.total),
                formats.plural(mentions.unique, text.mentions.unique),
                ...(mentions.invalid > 0
                  ? [formats.plural(mentions.invalid, text.mentions.invalid)]
                  : []),
              ].join(' · ')}
            </p>
          )}
        </div>
      )}

      <RichTextEditor
        document={document}
        label={text.labelNamed(chapterTitle)}
        describedBy={candidatesState === 'ready' ? undefined : statusId}
        candidates={candidates}
        disabled={disabled}
        readOnly={readOnly}
        spellCheck={activeSpellCheck}
        language={SPELLCHECK_LANGUAGE}
        entityLinks={candidatesState === 'ready' ? 'enabled' : 'disabled'}
        toolbarVariant="novel"
        onInsertSceneSeparator={onAddSeparator}
        toolbarExtraControls={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              title={text.dialogueHint}
              onClick={insertDialogue}
            >
              {text.dialogue}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              title={text.verseHint}
              // La barra fina muestra la etiqueta corta; el nombre accesible
              // conserva la acción completa.
              aria-label={text.verse}
              onClick={insertVerse}
            >
              <span aria-hidden="true">{text.verseShort}</span>
            </Button>
          </>
        }
        onChange={onChange}
        {...(onOpenEntity === undefined ? {} : { onOpenEntity })}
        editorRef={editor}
      />

      {readOnly || candidatesState === 'ready' ? null : candidatesState ===
        'loading' ? (
        <p className="wc-page__note" id={statusId} role="status">
          {text.mentionsLoading}
        </p>
      ) : (
        <div className="wc-writing-editor__status" id={statusId}>
          <p className="wc-page__note" role="status">
            {text.mentionsError}
          </p>
          {onRetryCandidates === undefined ? null : (
            <Button variant="ghost" size="sm" onClick={onRetryCandidates}>
              {text.mentionsRetry}
            </Button>
          )}
        </div>
      )}
    </div>
  );
});
