import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { createFormatters } from '@/renderer/i18n/formats';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import { WritingEditor } from '@/renderer/writing/writing-editor';
import {
  ENTITY_LINK_PREFIX,
  type EntityRichTextDocument,
  type EntityRichTextNode,
  type EntitySummary,
} from '@/shared/contracts/entities';
import { plainTextToRichTextDocument } from '@/shared/entities/description';
import type { Editor } from '@tiptap/react';

const formats = createFormatters('es');

const CHAPTER_TITLE = 'Capítulo uno';
const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const TYPE_ID = '018f0000-0000-7000-8000-000000000109';
const PUERTO_ID = '01900000-0000-7000-8000-000000000003';
const FARO_ID = '01900000-0000-7000-8000-000000000004';

beforeAll(() => {
  // jsdom no implementa la geometría de `Range`, que ProseMirror consulta al
  // enfocar o desplazar la selección. Un rectángulo estable evita el fallo sin
  // convertir estas pruebas en una simulación de layout.
  const rect = {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 2,
    bottom: 18,
    width: 2,
    height: 18,
    toJSON: () => rect,
  };
  const rectList = {
    length: 1,
    0: rect,
    item: () => rect,
    [Symbol.iterator]: function* iterate() {
      yield rect;
    },
  };

  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value: () => rectList,
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => rect,
  });
  Object.defineProperty(Document.prototype, 'elementFromPoint', {
    configurable: true,
    value: () => null,
  });
});

function richDocument(text: string): EntityRichTextDocument {
  const document = plainTextToRichTextDocument(text);

  if (document === null) {
    throw new Error('El texto de la prueba debería producir un documento.');
  }

  return document;
}

function textNode(value: string): EntityRichTextNode {
  return { type: 'text', text: value };
}

/** Nodo de texto enlazado a una ficha, como el que inserta una mención. */
function mentionNode(entityId: string, name = 'Ficha'): EntityRichTextNode {
  return {
    type: 'text',
    text: name,
    marks: [
      { type: 'link', attrs: { href: `${ENTITY_LINK_PREFIX}${entityId}` } },
    ],
  };
}

function mentionDocument(
  ...content: EntityRichTextNode[]
): EntityRichTextDocument {
  return { type: 'doc', content: [{ type: 'paragraph', content }] };
}

/** Texto visible del indicador, compuesto con los mensajes reales. */
function mentionLabel(total: number, unique: number, invalid = 0): string {
  const mentions = messages.writing.editor.mentions;

  return [
    formats.plural(total, mentions.total),
    formats.plural(unique, mentions.unique),
    ...(invalid > 0 ? [formats.plural(invalid, mentions.invalid)] : []),
  ].join(' · ');
}

/** Ficha mínima válida para probar el selector de menciones. */
function entity(id: string, name: string): EntitySummary {
  return {
    id,
    worldId: WORLD_ID,
    typeId: TYPE_ID,
    typeKey: 'city',
    typeName: 'Ciudad',
    typeIcon: 'building-2',
    typeColor: 'ochre',
    name,
    slug: id,
    aliases: [],
    summary: null,
    imageAssetId: null,
    isFavorite: false,
    status: 'active',
    tags: [],
    createdAt: 0,
    updatedAt: 0,
  };
}

interface HarnessOptions {
  readonly document?: EntityRichTextDocument | null;
  readonly candidates?: readonly EntitySummary[];
  readonly candidatesState?: 'loading' | 'ready' | 'error';
  readonly readOnly?: boolean;
  readonly disabled?: boolean;
  readonly spellCheck?: boolean;
  readonly onChange?: (document: EntityRichTextDocument | null) => void;
  readonly onRetryCandidates?: () => void;
}

function renderWritingEditor(options: HarnessOptions = {}) {
  const editorRef = createRef<Editor>();
  const onChange = options.onChange ?? vi.fn();
  const onRetryCandidates = options.onRetryCandidates ?? vi.fn();
  const view = render(
    <I18nProvider locale="es">
      <WritingEditor
        document={options.document ?? null}
        chapterTitle={CHAPTER_TITLE}
        candidates={options.candidates ?? []}
        candidatesState={options.candidatesState}
        readOnly={options.readOnly}
        disabled={options.disabled}
        spellCheck={options.spellCheck}
        onChange={onChange}
        onRetryCandidates={onRetryCandidates}
        editorRef={editorRef}
      />
    </I18nProvider>,
  );

  return { ...view, editorRef, onChange, onRetryCandidates };
}

/**
 * Monta el editor como la página real: el documento emitido por `onChange`
 * vuelve como prop, que es lo que recalcula el indicador de menciones.
 */
function renderLiveEditor(initial: EntityRichTextDocument | null) {
  const editorRef = createRef<Editor>();

  function LiveEditor() {
    const [document, setDocument] = useState<EntityRichTextDocument | null>(
      initial,
    );

    return (
      <I18nProvider locale="es">
        <WritingEditor
          document={document}
          chapterTitle={CHAPTER_TITLE}
          candidates={[
            entity(PUERTO_ID, 'Puerto Sal'),
            entity(FARO_ID, 'Faro'),
          ]}
          onChange={setDocument}
          editorRef={editorRef}
        />
      </I18nProvider>
    );
  }

  return { ...render(<LiveEditor />), editorRef };
}

async function ready(
  editorRef: ReturnType<typeof createRef<Editor>>,
): Promise<Editor> {
  await waitFor(() => {
    expect(editorRef.current).not.toBeNull();
  });

  return editorRef.current as Editor;
}

function editorElement(): HTMLElement {
  const element = document.querySelector<HTMLElement>('.wc-editor__content');

  if (element === null) {
    throw new Error('No se encontró el editor.');
  }

  return element;
}

/** Texto visible del documento, ignorando nodos no textuales. */
function documentText(editor: Editor): string {
  let text = '';

  editor.state.doc.descendants((node) => {
    if (node.isText) {
      text += node.text ?? '';
    }
  });

  return text;
}

/** Número de saltos duros del documento. */
function countHardBreaks(editor: Editor): number {
  let count = 0;

  editor.state.doc.descendants((node) => {
    if (node.type.name === 'hardBreak') {
      count += 1;
    }
  });

  return count;
}

function hasHardBreak(editor: Editor): boolean {
  return countHardBreaks(editor) > 0;
}

/** Texto de cada bloque de primer nivel, en orden. */
function blockTexts(editor: Editor): string[] {
  const texts: string[] = [];

  editor.state.doc.forEach((node) => {
    texts.push(node.textContent);
  });

  return texts;
}

/** Enfoca el editor y espera el rAF con el que Tiptap difiere el foco. */
async function focusEditor(editor: Editor): Promise<void> {
  await act(async () => {
    editor.commands.focus();
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

/**
 * Escribe en el editor con una transacción, como en
 * `editor-mentions.test.tsx`: la escritura DOM de user-event no dispara el
 * plugin de menciones en jsdom.
 */
async function typeInEditor(editor: Editor, text: string): Promise<void> {
  await act(async () => {
    editor.view.dispatch(
      editor.state.tr.insertText(text, editor.state.selection.from),
    );
    editor.view.focus();
  });
}

describe('editor de novela', () => {
  it('anuncia el capítulo y monta la barra de estilos básicos', async () => {
    const { editorRef } = renderWritingEditor();

    await ready(editorRef);

    await waitFor(() => {
      expect(editorElement()).toHaveAttribute('role', 'combobox');
    });
    expect(editorElement()).toHaveAttribute(
      'aria-label',
      messages.writing.editor.labelNamed(CHAPTER_TITLE),
    );
    expect(
      screen.getByRole('toolbar', { name: messages.entities.editor.label }),
    ).toBeInTheDocument();
  });

  it('Diálogo sin selección abre el párrafo con la raya', async () => {
    const { editorRef, onChange } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(documentText(editor)).toBe('— Hola mundo');
    expect(onChange).toHaveBeenCalled();
  });

  it('Diálogo con selección entrecomilla el texto y añade la raya', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection({ from: 2, to: 6 });
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(documentText(editor)).toBe('— H«ola »mundo');
  });

  it('Diálogo con selección ocupa un solo paso de historial', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection({ from: 2, to: 6 });
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(documentText(editor)).toBe('— H«ola »mundo');

    await act(async () => {
      editor.commands.undo();
    });

    expect(documentText(editor)).toBe('Hola mundo');

    await act(async () => {
      editor.commands.redo();
    });

    expect(documentText(editor)).toBe('— H«ola »mundo');
  });

  it('Diálogo sin selección ocupa un solo paso de historial', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(documentText(editor)).toBe('— Hola mundo');

    await act(async () => {
      editor.commands.undo();
    });

    expect(documentText(editor)).toBe('Hola mundo');
  });

  it('repetir Diálogo no duplica la raya y ocupa un único paso de historial', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });

    const user = userEvent.setup();
    const button = screen.getByRole('button', {
      name: messages.writing.editor.dialogue,
    });

    await user.click(button);
    await user.click(button);

    expect(documentText(editor)).toBe('— Hola');

    await act(async () => {
      editor.commands.undo();
    });

    expect(documentText(editor)).toBe('Hola');

    await act(async () => {
      editor.commands.redo();
    });

    expect(documentText(editor)).toBe('— Hola');
  });

  it('Diálogo no duplica las comillas si la selección ya está entre « »', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('«Hola» mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection({ from: 2, to: 6 });
    });

    const user = userEvent.setup();
    const button = screen.getByRole('button', {
      name: messages.writing.editor.dialogue,
    });

    await user.click(button);
    await user.click(button);

    expect(documentText(editor)).toBe('— «Hola» mundo');

    await act(async () => {
      editor.commands.undo();
    });

    expect(documentText(editor)).toBe('«Hola» mundo');
  });

  it('el botón Diálogo se activa con el teclado', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });

    const user = userEvent.setup();
    const button = screen.getByRole('button', {
      name: messages.writing.editor.dialogue,
    });

    button.focus();
    await user.keyboard('{Enter}');

    expect(documentText(editor)).toBe('— Hola');
  });

  it('Poema activa la cita y añade un salto de verso', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.verse }),
    );

    expect(editor.isActive('blockquote')).toBe(true);
    expect(hasHardBreak(editor)).toBe(true);
    expect(documentText(editor)).toBe('Hola');
  });

  it('Poema con selección conserva el texto y deja el salto al final', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection({ from: 2, to: 6 });
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.verse }),
    );

    expect(editor.isActive('blockquote')).toBe(true);
    expect(hasHardBreak(editor)).toBe(true);
    expect(documentText(editor)).toBe('Hola mundo');
  });

  it('Poema ocupa un solo paso de historial', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection({ from: 2, to: 6 });
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.verse }),
    );

    expect(editor.isActive('blockquote')).toBe(true);
    expect(hasHardBreak(editor)).toBe(true);

    await act(async () => {
      editor.commands.undo();
    });

    expect(editor.isActive('blockquote')).toBe(false);
    expect(hasHardBreak(editor)).toBe(false);
    expect(documentText(editor)).toBe('Hola mundo');

    await act(async () => {
      editor.commands.redo();
    });

    expect(editor.isActive('blockquote')).toBe(true);
    expect(hasHardBreak(editor)).toBe(true);
  });

  it('Poema sin selección ocupa un solo paso de historial', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.verse }),
    );

    expect(editor.isActive('blockquote')).toBe(true);
    expect(hasHardBreak(editor)).toBe(true);

    await act(async () => {
      editor.commands.undo();
    });

    expect(editor.isActive('blockquote')).toBe(false);
    expect(hasHardBreak(editor)).toBe(false);
    expect(documentText(editor)).toBe('Hola');
  });

  it('repetir Poema añade otro verso sin quitar la cita', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });

    const user = userEvent.setup();
    const button = screen.getByRole('button', {
      name: messages.writing.editor.verse,
    });

    await user.click(button);
    await user.click(button);

    expect(editor.isActive('blockquote')).toBe(true);
    expect(countHardBreaks(editor)).toBe(2);

    // Cada pulsación es su propio paso: el primer deshacer deja un verso.
    await act(async () => {
      editor.commands.undo();
    });

    expect(editor.isActive('blockquote')).toBe(true);
    expect(countHardBreaks(editor)).toBe(1);

    await act(async () => {
      editor.commands.undo();
    });

    expect(editor.isActive('blockquote')).toBe(false);
    expect(countHardBreaks(editor)).toBe(0);
  });

  describe('atajos de teclado', () => {
    it('Enter al final de una línea de diálogo abre otra con raya', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('— Hola'),
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });
      await focusEditor(editor);

      const user = userEvent.setup();

      await user.keyboard('{Enter}');

      expect(blockTexts(editor)).toEqual(['— Hola', '— ']);

      // El cursor queda tras la raya: se puede seguir escribiendo.
      await user.keyboard('Adiós');

      expect(blockTexts(editor)).toEqual(['— Hola', '— Adiós']);
    });

    it('Shift+Enter en diálogo mantiene un párrafo con salto duro', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('— Hola'),
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });
      await focusEditor(editor);

      const user = userEvent.setup();

      await user.keyboard('{Shift>}{Enter}{/Shift}');

      expect(editor.state.doc.childCount).toBe(1);
      expect(hasHardBreak(editor)).toBe(true);
      expect(documentText(editor)).toBe('— Hola');
    });

    it('Enter dentro del verso añade un salto sin crear párrafos en la cita', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola'),
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });

      const user = userEvent.setup();

      await user.click(
        screen.getByRole('button', { name: messages.writing.editor.verse }),
      );
      await focusEditor(editor);

      await user.keyboard('{Enter}');

      const quote = editor.state.doc.firstChild;

      expect(editor.isActive('blockquote')).toBe(true);
      expect(quote?.type.name).toBe('blockquote');
      expect(quote?.childCount).toBe(1);
      expect(quote?.firstChild?.type.name).toBe('paragraph');
      expect(countHardBreaks(editor)).toBe(2);
      expect(documentText(editor)).toBe('Hola');
    });

    it('Shift+Enter dentro del verso sale de la cita', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola'),
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });

      const user = userEvent.setup();

      await user.click(
        screen.getByRole('button', { name: messages.writing.editor.verse }),
      );
      await focusEditor(editor);

      await user.keyboard('{Shift>}{Enter}{/Shift}');

      expect(editor.isActive('blockquote')).toBe(false);
      expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
      expect(documentText(editor)).toBe('Hola');
    });

    it('Enter a mitad de una línea de diálogo parte y la nueva línea lleva raya', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('— Hola mundo'),
      });
      const editor = await ready(editorRef);

      // Cursor tras «Hola», antes del espacio.
      await act(async () => {
        editor.commands.setTextSelection(7);
      });
      await focusEditor(editor);

      const user = userEvent.setup();

      await user.keyboard('{Enter}');

      expect(editor.state.doc.childCount).toBe(2);
      expect(blockTexts(editor)).toEqual(['— Hola', '— mundo']);
    });

    it('Enter con el selector de menciones abierto inserta la mención sin partir el diálogo', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('— Hola'),
        candidates: [entity(PUERTO_ID, 'Puerto Sal')],
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });
      await focusEditor(editor);

      const user = userEvent.setup();

      await typeInEditor(editor, ' @Puer');

      expect(await screen.findByRole('listbox')).toBeInTheDocument();

      await user.keyboard('{Enter}');

      expect(screen.queryByRole('listbox', { hidden: false })).toBeNull();
      expect(editor.state.doc.childCount).toBe(1);

      const [paragraph] = blockTexts(editor);

      expect(paragraph).toContain('Puerto Sal');
      expect(paragraph?.startsWith('— Hola')).toBe(true);
      expect(paragraph?.startsWith('— —')).toBe(false);
      expect(JSON.stringify(editor.getJSON())).toContain(
        `wc-entity://${PUERTO_ID}`,
      );
    });

    it('Poema en un documento vacío y varios Enter quedan en una sola cita', async () => {
      const { editorRef } = renderWritingEditor();
      const editor = await ready(editorRef);

      const user = userEvent.setup();

      await user.click(
        screen.getByRole('button', { name: messages.writing.editor.verse }),
      );
      await focusEditor(editor);

      await user.keyboard('{Enter}{Enter}{Enter}');

      const quote = editor.state.doc.firstChild;

      expect(editor.isActive('blockquote')).toBe(true);
      expect(editor.state.doc.childCount).toBe(1);
      expect(quote?.type.name).toBe('blockquote');
      expect(quote?.childCount).toBe(1);
      expect(quote?.firstChild?.type.name).toBe('paragraph');
      expect(countHardBreaks(editor)).toBe(4);
      expect(documentText(editor)).toBe('');
    });

    it('un solo undo deshace el Enter del diálogo sin arrastrar el texto previo', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('— Hola'),
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });
      await focusEditor(editor);

      const user = userEvent.setup();

      await user.keyboard('X');
      await user.keyboard('{Enter}');

      expect(blockTexts(editor)).toEqual(['— HolaX', '— ']);

      await act(async () => {
        editor.commands.undo();
      });

      expect(blockTexts(editor)).toEqual(['— HolaX']);
    });

    it('un solo undo deshace el Enter del verso y mantiene la cita', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola'),
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });

      const user = userEvent.setup();

      await user.click(
        screen.getByRole('button', { name: messages.writing.editor.verse }),
      );
      await focusEditor(editor);

      await user.keyboard('{Enter}');

      expect(countHardBreaks(editor)).toBe(2);

      await act(async () => {
        editor.commands.undo();
      });

      expect(editor.isActive('blockquote')).toBe(true);
      expect(countHardBreaks(editor)).toBe(1);
    });

    it('Enter al inicio de una línea de diálogo deja el primer párrafo vacío sin duplicar la raya', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('— Hola'),
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(1);
      });
      await focusEditor(editor);

      const user = userEvent.setup();

      await user.keyboard('{Enter}');

      expect(editor.state.doc.childCount).toBe(2);
      expect(blockTexts(editor)).toEqual(['', '— Hola']);
    });
  });

  it('en modo lectura no monta barra, acciones ni atributos de formulario', async () => {
    const { editorRef } = renderWritingEditor({ readOnly: true });

    await ready(editorRef);

    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(
      screen.queryByRole('button', { name: messages.writing.editor.dialogue }),
    ).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(editorElement().getAttribute('role')).toBeNull();
    expect(editorElement().getAttribute('aria-label')).toBeNull();
    expect(editorElement().getAttribute('tabindex')).toBeNull();
  });

  it('mientras cargan las menciones las deshabilita y anuncia el estado', async () => {
    const { editorRef } = renderWritingEditor({ candidatesState: 'loading' });

    await ready(editorRef);

    await waitFor(() => {
      expect(editorElement()).toHaveAttribute('role', 'textbox');
    });
    expect(
      screen.getByText(messages.writing.editor.mentionsLoading),
    ).toBeInTheDocument();
  });

  it('si fallan las menciones ofrece reintentar', async () => {
    const onRetryCandidates = vi.fn();
    const { editorRef } = renderWritingEditor({
      candidatesState: 'error',
      onRetryCandidates,
    });

    await ready(editorRef);

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.editor.mentionsRetry,
      }),
    );

    expect(onRetryCandidates).toHaveBeenCalledTimes(1);
  });

  it('el corrector arranca activo en español con un control accesible', async () => {
    const { editorRef } = renderWritingEditor();

    await ready(editorRef);

    expect(
      screen.getByRole('checkbox', {
        name: messages.writing.editor.spellCheck,
      }),
    ).toBeChecked();
    await waitFor(() => {
      expect(editorElement()).toHaveAttribute('spellcheck', 'true');
    });
    expect(editorElement()).toHaveAttribute('lang', 'es');
  });

  it('desactivar el corrector no altera el documento ni dispara cambios', async () => {
    const onChange = vi.fn();
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
      onChange,
    });
    const editor = await ready(editorRef);
    const before = editor.getJSON();

    onChange.mockClear();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('checkbox', {
        name: messages.writing.editor.spellCheck,
      }),
    );

    expect(
      screen.getByRole('checkbox', {
        name: messages.writing.editor.spellCheck,
      }),
    ).not.toBeChecked();
    expect(editorElement()).toHaveAttribute('spellcheck', 'false');
    expect(editorRef.current).toBe(editor);
    expect(editor.getJSON()).toEqual(before);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('con el corrector controlado por la página no pinta su casilla y aplica el valor', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
      spellCheck: false,
    });

    await ready(editorRef);

    // La página posee el control en sus ajustes: el editor solo lo aplica.
    expect(
      screen.queryByRole('checkbox', {
        name: messages.writing.editor.spellCheck,
      }),
    ).toBeNull();
    await waitFor(() => {
      expect(editorElement()).toHaveAttribute('spellcheck', 'false');
    });
  });

  describe('indicador de menciones', () => {
    it('muestra las menciones totales y las fichas únicas', async () => {
      const { editorRef } = renderWritingEditor({
        document: mentionDocument(
          textNode('Nació en '),
          mentionNode(PUERTO_ID, 'Puerto Sal'),
          textNode(' y volvió a '),
          mentionNode(PUERTO_ID, 'Puerto Sal'),
          textNode(' desde '),
          mentionNode(FARO_ID, 'Faro'),
        ),
      });

      await ready(editorRef);

      expect(screen.getByText(mentionLabel(3, 2))).toBeInTheDocument();
    });

    it('marca aparte los enlaces internos inválidos', async () => {
      const { editorRef } = renderWritingEditor({
        document: mentionDocument(mentionNode(PUERTO_ID, 'Puerto Sal'), {
          type: 'text',
          text: 'Roto',
          marks: [
            { type: 'link', attrs: { href: `${ENTITY_LINK_PREFIX}roto` } },
          ],
        }),
      });

      await ready(editorRef);

      expect(screen.getByText(mentionLabel(2, 1, 1))).toBeInTheDocument();
    });

    it('sin menciones no pinta el indicador', async () => {
      const { editorRef, container } = renderWritingEditor({
        document: richDocument('Hola mundo'),
      });

      await ready(editorRef);

      expect(
        container.querySelector('.wc-writing-editor__mentions'),
      ).toBeNull();
    });

    it('se actualiza al insertar, borrar y pegar texto con menciones', async () => {
      const { editorRef } = renderLiveEditor(
        mentionDocument(mentionNode(PUERTO_ID, 'Puerto Sal')),
      );
      const editor = await ready(editorRef);

      expect(screen.getByText(mentionLabel(1, 1))).toBeInTheDocument();

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });
      await focusEditor(editor);

      const user = userEvent.setup();

      await typeInEditor(editor, ' @Puer');

      expect(await screen.findByRole('listbox')).toBeInTheDocument();

      await user.keyboard('{Enter}');

      expect(await screen.findByText(mentionLabel(2, 1))).toBeInTheDocument();

      // Un undo del paso de inserción devuelve el recuento anterior.
      await act(async () => {
        editor.commands.undo();
      });

      expect(screen.getByText(mentionLabel(1, 1))).toBeInTheDocument();

      // Pegar contenido enriquecido con otra mención refresca el indicador.
      await act(async () => {
        editor.commands.insertContent([
          {
            type: 'text',
            text: ' Faro',
            marks: [
              {
                type: 'link',
                attrs: { href: `${ENTITY_LINK_PREFIX}${FARO_ID}` },
              },
            ],
          },
        ] as never);
      });

      expect(await screen.findByText(mentionLabel(2, 2))).toBeInTheDocument();

      // Borrar todo el capítulo retira el indicador.
      await act(async () => {
        editor.commands.selectAll();
        editor.commands.deleteSelection();
      });

      await waitFor(() => {
        expect(
          document.querySelector('.wc-writing-editor__mentions'),
        ).toBeNull();
      });
    });
  });
});
