import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import { WritingEditor } from '@/renderer/writing/writing-editor';
import type { EntityRichTextDocument } from '@/shared/contracts/entities';
import { plainTextToRichTextDocument } from '@/shared/entities/description';
import type { Editor } from '@tiptap/react';

const CHAPTER_TITLE = 'Capítulo uno';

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

interface HarnessOptions {
  readonly document?: EntityRichTextDocument | null;
  readonly candidatesState?: 'loading' | 'ready' | 'error';
  readonly readOnly?: boolean;
  readonly disabled?: boolean;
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
        candidates={[]}
        candidatesState={options.candidatesState}
        readOnly={options.readOnly}
        disabled={options.disabled}
        onChange={onChange}
        onRetryCandidates={onRetryCandidates}
        editorRef={editorRef}
      />
    </I18nProvider>,
  );

  return { ...view, editorRef, onChange, onRetryCandidates };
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

function hasHardBreak(editor: Editor): boolean {
  let found = false;

  editor.state.doc.descendants((node) => {
    if (node.type.name === 'hardBreak') {
      found = true;
    }
  });

  return found;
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

  it('cada pulsación de Diálogo es un paso de historial propio', async () => {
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

    expect(documentText(editor)).toBe('— — Hola');

    await act(async () => {
      editor.commands.undo();
    });

    expect(documentText(editor)).toBe('— Hola');

    await act(async () => {
      editor.commands.undo();
    });

    expect(documentText(editor)).toBe('Hola');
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
    expect(editorElement()).toHaveAttribute('spellcheck', 'true');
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
});
