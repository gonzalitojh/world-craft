/**
 * Editor del capítulo activo del manuscrito.
 *
 * Envuelve `RichTextEditor` con la etiqueta del capítulo, las menciones del
 * mundo y dos acciones rápidas de novela: «Diálogo» inserta una raya al inicio
 * del párrafo y entrecomilla la selección con comillas angulares, y «Poema o
 * canción» activa la cita y añade un salto duro para escribir versos. El
 * control del corrector enciende o apaga la revisión ortográfica de la sesión
 * sin tocar el documento. No guarda: notifica cada cambio para que la vista
 * mantenga el borrador.
 */
import { closeHistory } from '@tiptap/pm/history';
import type { Editor } from '@tiptap/react';
import { useId, useRef, useState, type RefObject } from 'react';

import type {
  EntityRichTextDocument,
  EntitySummary,
} from '../../shared/contracts/entities';
import { Button } from '../components/button';
import { Checkbox } from '../components/checkbox';
import { RichTextEditor } from '../components/editor/rich-text-editor';
import { useI18n } from '../i18n/provider';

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
  readonly onChange: (document: EntityRichTextDocument | null) => void;
  readonly onOpenEntity?: ((entityId: string) => void) | undefined;
  readonly onRetryCandidates?: (() => void) | undefined;
  /** Referencia al editor para foco programático o pruebas. */
  readonly editorRef?: RefObject<Editor | null> | undefined;
}

const DIALOGUE_DASH = '— ';
const OPEN_QUOTE = '«';
const CLOSE_QUOTE = '»';

/** Idioma inicial del corrector; admite cualquier código BCP 47. */
const SPELLCHECK_LANGUAGE = 'es';

/**
 * Editor enriquecido del capítulo con las acciones rápidas de novela.
 *
 * Las acciones trabajan sobre la selección actual: sin selección, «Diálogo»
 * solo abre el párrafo con la raya y «Poema» deja el cursor tras el salto de
 * verso; con selección, la entrecomillan o la conservan dentro de la cita.
 */
export function WritingEditor({
  document,
  chapterTitle,
  candidates,
  candidatesState = 'ready',
  disabled = false,
  readOnly = false,
  onChange,
  onOpenEntity,
  onRetryCandidates,
  editorRef,
}: WritingEditorProps) {
  const { messages } = useI18n();
  const text = messages.writing.editor;
  const statusId = useId();
  const localRef = useRef<Editor | null>(null);
  const editor = editorRef ?? localRef;
  const [spellCheck, setSpellCheck] = useState(true);

  const insertDialogue = (): void => {
    const instance = editor.current;

    if (instance === null || !instance.isEditable) {
      return;
    }

    const { from, to, empty, $from } = instance.state.selection;

    if (!$from.parent.inlineContent) {
      return;
    }

    const $to = instance.state.doc.resolve(to);
    const transaction = instance.state.tr;

    // Cada acción es su propio paso de deshacer: no se funde con la edición
    // anterior ni con la siguiente pulsación del botón.
    closeHistory(transaction);

    if (!empty && $to.parent.inlineContent) {
      // De atrás hacia delante: las posiciones menores no se desplazan.
      transaction.insert(to, instance.schema.text(CLOSE_QUOTE));
      transaction.insert(from, instance.schema.text(OPEN_QUOTE));
    }

    transaction.insert($from.start(), instance.schema.text(DIALOGUE_DASH));
    instance.view.dispatch(transaction);
    instance.view.focus();
  };

  const insertVerse = (): void => {
    const instance = editor.current;

    if (instance === null || !instance.isEditable) {
      return;
    }

    const hardBreak = instance.schema.nodes.hardBreak;

    instance
      .chain()
      .focus()
      .setBlockquote()
      .command(({ tr }) => {
        if (hardBreak === undefined) {
          return false;
        }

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

        tr.insert(position, hardBreak.create());
        return true;
      })
      .run();
  };

  return (
    <div className="wc-writing-editor">
      {readOnly ? null : (
        <div
          className="wc-writing-editor__actions"
          role="group"
          aria-label={text.actionsLabel}
        >
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            title={text.dialogueHint}
            onClick={insertDialogue}
          >
            {text.dialogue}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            title={text.verseHint}
            onClick={insertVerse}
          >
            {text.verse}
          </Button>
          <Checkbox
            label={text.spellCheck}
            checked={spellCheck}
            disabled={disabled}
            onChange={(event) => {
              setSpellCheck(event.target.checked);
            }}
          />
        </div>
      )}

      <RichTextEditor
        document={document}
        label={text.labelNamed(chapterTitle)}
        describedBy={candidatesState === 'ready' ? undefined : statusId}
        candidates={candidates}
        disabled={disabled}
        readOnly={readOnly}
        spellCheck={spellCheck}
        language={SPELLCHECK_LANGUAGE}
        entityLinks={candidatesState === 'ready' ? 'enabled' : 'disabled'}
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
}
