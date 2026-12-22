import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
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
import {
  plainTextToRichTextDocument,
  validateEntityDescription,
} from '@/shared/entities/description';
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
  readonly onAddSeparator?: () => void;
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
        onAddSeparator={options.onAddSeparator}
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

/**
 * Cuerpo declarado de un bloque CSS de la hoja de escritura.
 *
 * jsdom no calcula layout: estos contratos se fijan leyendo la hoja, no
 * simulando la disposición. La revisión visual pertenece al arnés de e2e.
 */
function blockBody(selector: string): string {
  const css = readFileSync('src/renderer/styles/writing.css', 'utf8');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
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

  it('Diálogo sin selección inserta la raya en el cursor', async () => {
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

    expect(editor.view.hasFocus()).toBe(true);
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
    expect(documentText(editor)).toBe('Hola mundo— ');
    expect(onChange).toHaveBeenCalled();
  });

  it('Diálogo a mitad de párrafo inserta la raya en el cursor', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(6);
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(documentText(editor)).toBe('Hola — mundo');
  });

  it('Diálogo no duplica el espacio si el carácter siguiente ya es un espacio', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(5);
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(documentText(editor)).toBe('Hola— mundo');
  });

  it('Diálogo al inicio del párrafo inserta la raya allí', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(1);
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(documentText(editor)).toBe('— Hola mundo');
  });

  it('Diálogo añade otra raya aunque el párrafo ya empiece por raya', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('— Hola'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(3);
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(documentText(editor)).toBe('— — Hola');
  });

  it('Diálogo en un documento vacío inserta la raya', async () => {
    const { editorRef } = renderWritingEditor();
    const editor = await ready(editorRef);

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(documentText(editor)).toBe('— ');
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

    expect(documentText(editor)).toBe('H— «ola »mundo');
    expect(editor.state.selection.empty).toBe(true);
    expect(editor.state.selection.from).toBe(4);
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

    expect(documentText(editor)).toBe('H— «ola »mundo');

    await act(async () => {
      editor.commands.undo();
    });

    expect(documentText(editor)).toBe('Hola mundo');

    await act(async () => {
      editor.commands.redo();
    });

    expect(documentText(editor)).toBe('H— «ola »mundo');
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

    expect(documentText(editor)).toBe('Hola mundo— ');

    await act(async () => {
      editor.commands.undo();
    });

    expect(documentText(editor)).toBe('Hola mundo');
  });

  it('repetir Diálogo añade una raya por pulsación y cada una es un paso de historial', async () => {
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

    expect(documentText(editor)).toBe('Hola— — ');

    await act(async () => {
      editor.commands.undo();
    });

    expect(documentText(editor)).toBe('Hola— ');

    await act(async () => {
      editor.commands.undo();
    });

    expect(documentText(editor)).toBe('Hola');

    await act(async () => {
      editor.commands.redo();
    });

    expect(documentText(editor)).toBe('Hola— ');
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

    expect(documentText(editor)).toBe('«— Hola» mundo');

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

    expect(documentText(editor)).toBe('Hola— ');
  });

  it('Cita activa el bloque de cita sobre el párrafo', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.quote }),
    );

    expect(editor.isActive('blockquote')).toBe(true);
    expect(hasHardBreak(editor)).toBe(false);
    expect(documentText(editor)).toBe('Hola');
  });

  it('Cita con selección conserva el texto y lo envuelve', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection({ from: 2, to: 6 });
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.quote }),
    );

    expect(editor.isActive('blockquote')).toBe(true);
    expect(hasHardBreak(editor)).toBe(false);
    expect(documentText(editor)).toBe('Hola mundo');
  });

  it('Cita ocupa un solo paso de historial', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola mundo'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection({ from: 2, to: 6 });
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.quote }),
    );

    expect(editor.isActive('blockquote')).toBe(true);

    await act(async () => {
      editor.commands.undo();
    });

    expect(editor.isActive('blockquote')).toBe(false);
    expect(documentText(editor)).toBe('Hola mundo');

    await act(async () => {
      editor.commands.redo();
    });

    expect(editor.isActive('blockquote')).toBe(true);
  });

  it('Cita sin selección ocupa un solo paso de historial', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.quote }),
    );

    expect(editor.isActive('blockquote')).toBe(true);

    await act(async () => {
      editor.commands.undo();
    });

    expect(editor.isActive('blockquote')).toBe(false);
    expect(documentText(editor)).toBe('Hola');
  });

  it('repetir Cita quita la cita y cada pulsación es un paso', async () => {
    const { editorRef } = renderWritingEditor({
      document: richDocument('Hola'),
    });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });

    const user = userEvent.setup();
    const button = screen.getByRole('button', {
      name: messages.writing.editor.quote,
    });

    await user.click(button);

    expect(editor.isActive('blockquote')).toBe(true);

    await user.click(button);

    expect(editor.isActive('blockquote')).toBe(false);

    await act(async () => {
      editor.commands.undo();
    });

    expect(editor.isActive('blockquote')).toBe(true);

    await act(async () => {
      editor.commands.undo();
    });

    expect(editor.isActive('blockquote')).toBe(false);
  });

  describe('atajos de teclado', () => {
    it('Enter al final de una línea de diálogo parte el párrafo sin añadir raya', async () => {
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

      expect(blockTexts(editor)).toEqual(['— Hola', '']);

      // El cursor queda en el párrafo nuevo: se sigue escribiendo sin raya.
      await user.keyboard('Adiós');

      expect(blockTexts(editor)).toEqual(['— Hola', 'Adiós']);
    });

    it('Enter en una línea de diálogo no añade raya ni crea listas', async () => {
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

      const blocks: string[] = [];

      editor.state.doc.forEach((node) => {
        blocks.push(node.type.name);
      });

      expect(blocks).toEqual(['paragraph', 'paragraph']);
      expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
      expect(blockTexts(editor)).toEqual(['— Hola', '']);
      expect(JSON.stringify(editor.getJSON())).not.toMatch(
        /bulletList|orderedList|listItem/,
      );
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

    it('Enter dentro de la cita crea un párrafo nuevo sin verso forzado', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola'),
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });

      const user = userEvent.setup();

      await user.click(
        screen.getByRole('button', { name: messages.writing.editor.quote }),
      );
      await focusEditor(editor);

      await user.keyboard('{Enter}');

      const quote = editor.state.doc.firstChild;

      expect(editor.isActive('blockquote')).toBe(true);
      expect(quote?.type.name).toBe('blockquote');
      expect(quote?.childCount).toBe(2);
      expect(quote?.firstChild?.type.name).toBe('paragraph');
      expect(hasHardBreak(editor)).toBe(false);
      expect(documentText(editor)).toBe('Hola');
      expect(JSON.stringify(editor.getJSON())).not.toMatch(
        /bulletList|orderedList|listItem/,
      );
    });

    it('Shift+Enter dentro de la cita mantiene la cita e inserta un salto duro', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola'),
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });

      const user = userEvent.setup();

      await user.click(
        screen.getByRole('button', { name: messages.writing.editor.quote }),
      );
      await focusEditor(editor);

      await user.keyboard('{Shift>}{Enter}{/Shift}');

      expect(editor.isActive('blockquote')).toBe(true);
      expect(editor.state.doc.firstChild?.type.name).toBe('blockquote');
      expect(hasHardBreak(editor)).toBe(true);
      expect(documentText(editor)).toBe('Hola');
    });

    it('Enter a mitad de una línea de diálogo parte el párrafo sin añadir raya', async () => {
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
      expect(blockTexts(editor)).toEqual(['— Hola', ' mundo']);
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

    it('Cita en un documento vacío no inserta versos forzados', async () => {
      const { editorRef } = renderWritingEditor();
      const editor = await ready(editorRef);

      const user = userEvent.setup();

      await user.click(
        screen.getByRole('button', { name: messages.writing.editor.quote }),
      );

      expect(editor.isActive('blockquote')).toBe(true);

      await focusEditor(editor);

      await user.keyboard('{Enter}{Enter}{Enter}');

      expect(hasHardBreak(editor)).toBe(false);
      expect(JSON.stringify(editor.getJSON())).not.toMatch(
        /bulletList|orderedList|listItem/,
      );
    });

    it('un solo undo deshace el Enter dentro de la cita y mantiene la cita', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola'),
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });

      const user = userEvent.setup();

      await user.click(
        screen.getByRole('button', { name: messages.writing.editor.quote }),
      );
      await focusEditor(editor);

      await user.keyboard('{Enter}');

      expect(editor.state.doc.firstChild?.childCount).toBe(2);

      await act(async () => {
        editor.commands.undo();
      });

      expect(editor.isActive('blockquote')).toBe(true);
      expect(editor.state.doc.firstChild?.childCount).toBe(1);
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

  describe('barra de novela', () => {
    it('muestra la variante de novela con todos los controles en una fila', async () => {
      const { editorRef } = renderWritingEditor();

      await ready(editorRef);

      const toolbar = screen.getByRole('toolbar', {
        name: messages.entities.editor.label,
      });

      expect(toolbar).toHaveAttribute('data-variant', 'novel');

      for (const name of [
        messages.entities.editor.styleMenu,
        messages.entities.editor.bold,
        messages.entities.editor.italic,
        messages.entities.editor.underline,
        messages.entities.editor.alignLeft,
        messages.entities.editor.alignCenter,
        messages.entities.editor.alignRight,
        messages.entities.editor.alignJustify,
        messages.entities.editor.bulletList,
        messages.entities.editor.orderedList,
        messages.writing.editor.dialogue,
        messages.writing.editor.quote,
        messages.entities.editor.link,
        messages.entities.editor.mention,
        messages.entities.editor.moreOptions,
      ]) {
        expect(within(toolbar).getByRole('button', { name })).toBeVisible();
      }

      expect(
        within(toolbar).getByRole('group', {
          name: messages.entities.editor.alignGroup,
        }),
      ).toBeVisible();

      // Las acciones de novela viven en la barra, no duplicadas en la fila.
      expect(
        within(toolbar).getAllByRole('button', {
          name: messages.writing.editor.dialogue,
        }),
      ).toHaveLength(1);
    });

    it('el menú de estilo aplica un título', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.styleMenu,
        }),
      );
      await user.click(
        screen.getByRole('menuitemradio', {
          name: messages.entities.editor.heading1,
        }),
      );

      expect(editor.isActive('heading', { level: 1 })).toBe(true);
    });

    it('el menú «⋯» quita el formato y conmuta la cita', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola mundo'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection({ from: 1, to: 5 });
      });

      await user.click(
        screen.getByRole('button', { name: messages.entities.editor.bold }),
      );
      expect(editor.isActive('bold')).toBe(true);

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.moreOptions,
        }),
      );
      await user.click(
        screen.getByRole('menuitem', {
          name: messages.entities.editor.clearFormat,
        }),
      );

      expect(editor.isActive('bold')).toBe(false);

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.moreOptions,
        }),
      );
      await user.click(
        screen.getByRole('menuitemcheckbox', {
          name: messages.entities.editor.quote,
        }),
      );

      expect(editor.isActive('blockquote')).toBe(true);
    });

    it('el menú «⋯» muestra los ítems nuevos y deshabilita lo que falta', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola mundo'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.moreOptions,
        }),
      );

      // La página no pasa el callback del separador y sin selección tampoco
      // hay nada que entrecomillar; las marcas del esquema ya están activas.
      expect(
        screen.getByRole('menuitemcheckbox', {
          name: messages.entities.editor.strike,
        }),
      ).toBeEnabled();
      expect(
        screen.getByRole('menuitem', {
          name: messages.entities.editor.sceneSeparator,
        }),
      ).toBeDisabled();
      expect(
        screen.getByRole('menuitem', {
          name: messages.entities.editor.guillemets,
        }),
      ).toBeDisabled();

      // Las acciones secundarias previas siguen disponibles en el menú.
      expect(
        screen.getByRole('menuitemcheckbox', {
          name: messages.entities.editor.quote,
        }),
      ).toBeEnabled();
      expect(
        screen.getByRole('menuitem', {
          name: messages.entities.editor.clearFormat,
        }),
      ).toBeEnabled();
    });

    it('el menú «⋯» habilita el separador de escena cuando la página aporta la acción', async () => {
      const onAddSeparator = vi.fn();
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola mundo'),
        onAddSeparator,
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      });

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.moreOptions,
        }),
      );

      const item = screen.getByRole('menuitem', {
        name: messages.entities.editor.sceneSeparator,
      });

      expect(item).toBeEnabled();

      await user.click(item);

      expect(onAddSeparator).toHaveBeenCalledTimes(1);
      // El menú devuelve el foco a su disparador y la acción lo lleva al área
      // editable para que el cursor siga donde estaba.
      await waitFor(() => {
        expect(editorElement()).toHaveFocus();
      });
    });

    it('las comillas angulares envuelven la selección y no duplican signos', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola mundo'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      const applyGuillemets = async (): Promise<void> => {
        await user.click(
          screen.getByRole('button', {
            name: messages.entities.editor.moreOptions,
          }),
        );
        await user.click(
          screen.getByRole('menuitem', {
            name: messages.entities.editor.guillemets,
          }),
        );
      };

      await act(async () => {
        editor.commands.setTextSelection({ from: 1, to: 5 });
      });

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.moreOptions,
        }),
      );

      // Con una selección de texto válida el ítem se habilita.
      expect(
        screen.getByRole('menuitem', {
          name: messages.entities.editor.guillemets,
        }),
      ).toBeEnabled();

      await user.click(
        screen.getByRole('menuitem', {
          name: messages.entities.editor.guillemets,
        }),
      );

      expect(documentText(editor)).toBe('«Hola» mundo');

      // Los bordes ya entrecomillados no reciben signos nuevos.
      await act(async () => {
        editor.commands.setTextSelection({ from: 2, to: 6 });
      });
      await applyGuillemets();

      expect(documentText(editor)).toBe('«Hola» mundo');

      // La selección que ya incluye las comillas tampoco las duplica.
      await act(async () => {
        editor.commands.setTextSelection({ from: 1, to: 7 });
      });
      await applyGuillemets();

      expect(documentText(editor)).toBe('«Hola» mundo');
    });

    it('el entrecomillado es un paso propio de deshacer', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola mundo'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection({ from: 1, to: 5 });
      });

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.moreOptions,
        }),
      );
      await user.click(
        screen.getByRole('menuitem', {
          name: messages.entities.editor.guillemets,
        }),
      );

      expect(documentText(editor)).toBe('«Hola» mundo');

      // `closeHistory` aísla la inserción: un solo undo la retira entera.
      await act(async () => {
        editor.commands.undo();
      });

      expect(documentText(editor)).toBe('Hola mundo');
    });

    it('las comillas angulares abarcan una selección de varios párrafos', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola\nmundo'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection({
          from: 1,
          to: editor.state.doc.content.size - 1,
        });
      });

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.moreOptions,
        }),
      );
      await user.click(
        screen.getByRole('menuitem', {
          name: messages.entities.editor.guillemets,
        }),
      );

      // Las comillas abren al inicio del primer párrafo y cierran al final del
      // segundo, sin cambiar la estructura del documento.
      expect(editor.state.doc.childCount).toBe(2);
      expect(documentText(editor)).toBe('«Holamundo»');
    });

    it('con la selección vacía prepara la marca para lo siguiente que se escriba', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola mundo'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection(1);
      });

      const bold = screen.getByRole('button', {
        name: messages.entities.editor.bold,
      });

      expect(bold).toHaveAttribute('aria-pressed', 'false');

      await user.click(bold);

      // Sin texto seleccionado la marca queda almacenada, no aplicada.
      expect(bold).toHaveAttribute('aria-pressed', 'true');

      await act(async () => {
        editor.commands.insertContent('X');
      });

      expect(editor.getHTML()).toContain('<strong>X</strong>');
    });

    it('con marcas combinadas marca ambos conmutadores y los apaga por separado', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola mundo'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection({ from: 1, to: 5 });
      });

      const bold = screen.getByRole('button', {
        name: messages.entities.editor.bold,
      });
      const italic = screen.getByRole('button', {
        name: messages.entities.editor.italic,
      });

      await user.click(bold);
      await user.click(italic);

      expect(bold).toHaveAttribute('aria-pressed', 'true');
      expect(italic).toHaveAttribute('aria-pressed', 'true');
      expect(editor.isActive('bold')).toBe(true);
      expect(editor.isActive('italic')).toBe(true);

      await user.click(bold);

      expect(bold).toHaveAttribute('aria-pressed', 'false');
      expect(italic).toHaveAttribute('aria-pressed', 'true');
    });

    it('el disparador de estilo sigue al bloque bajo el cursor', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection(1);
        editor.commands.setHeading({ level: 2 });
      });

      const trigger = screen.getByRole('button', {
        name: messages.entities.editor.styleMenu,
      });

      expect(trigger.querySelector('[data-glyph]')).toHaveAttribute(
        'data-glyph',
        'H2',
      );

      await user.click(trigger);

      expect(
        screen.getByRole('menuitemradio', {
          name: messages.entities.editor.heading2,
        }),
      ).toHaveAttribute('aria-checked', 'true');

      await user.click(
        screen.getByRole('menuitemradio', {
          name: messages.entities.editor.paragraph,
        }),
      );

      expect(editor.isActive('heading')).toBe(false);
      expect(trigger.querySelector('[data-glyph]')).toHaveAttribute(
        'data-glyph',
        '¶',
      );
    });

    it('las listas de la barra conmutan y exponen su estado', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Uno'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection(1);
      });

      const bullet = screen.getByRole('button', {
        name: messages.entities.editor.bulletList,
      });

      await user.click(bullet);

      expect(editor.isActive('bulletList')).toBe(true);
      expect(bullet).toHaveAttribute('aria-pressed', 'true');

      await user.click(bullet);

      expect(editor.isActive('bulletList')).toBe(false);
      expect(bullet).toHaveAttribute('aria-pressed', 'false');

      const ordered = screen.getByRole('button', {
        name: messages.entities.editor.orderedList,
      });

      await user.click(ordered);

      expect(editor.isActive('orderedList')).toBe(true);
      expect(ordered).toHaveAttribute('aria-pressed', 'true');
    });

    it('subraya y tacha la selección, expone su estado y guarda un documento válido', async () => {
      const { editorRef, onChange } = renderWritingEditor({
        document: richDocument('Hola mundo'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection({ from: 1, to: 5 });
      });

      const underline = screen.getByRole('button', {
        name: messages.entities.editor.underline,
      });

      expect(underline).toHaveAttribute('aria-pressed', 'false');

      await user.click(underline);

      expect(underline).toHaveAttribute('aria-pressed', 'true');
      expect(editor.isActive('underline')).toBe(true);

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.moreOptions,
        }),
      );
      await user.click(
        screen.getByRole('menuitemcheckbox', {
          name: messages.entities.editor.strike,
        }),
      );

      expect(editor.isActive('strike')).toBe(true);
      expect(
        validateEntityDescription(vi.mocked(onChange).mock.calls.at(-1)?.[0])
          .ok,
      ).toBe(true);
    });

    it('aplica las cuatro alineaciones, marca la activa y las guarda', async () => {
      const { editorRef, onChange } = renderWritingEditor({
        document: richDocument('Hola'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection(1);
      });

      const button = (label: string): HTMLElement =>
        screen.getByRole('button', { name: label });
      const paragraph = (): HTMLElement => {
        const element = editorElement().querySelector('p');

        if (element === null) {
          throw new Error('No se encontró el párrafo.');
        }

        return element;
      };

      expect(button(messages.entities.editor.alignLeft)).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      for (const [value, label] of [
        ['center', messages.entities.editor.alignCenter],
        ['right', messages.entities.editor.alignRight],
        ['justify', messages.entities.editor.alignJustify],
      ] as const) {
        await user.click(button(label));

        expect(editor.getAttributes('paragraph').textAlign).toBe(value);
        expect(button(label)).toHaveAttribute('aria-pressed', 'true');
        expect(button(messages.entities.editor.alignLeft)).toHaveAttribute(
          'aria-pressed',
          'false',
        );
        expect(paragraph()).toHaveStyle({ textAlign: value });
      }

      // Izquierda es la alineación por defecto: se retira el atributo.
      await user.click(button(messages.entities.editor.alignLeft));

      expect(editor.getAttributes('paragraph').textAlign).toBeUndefined();
      expect(button(messages.entities.editor.alignLeft)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(paragraph().getAttribute('style')).toBeNull();

      expect(
        validateEntityDescription(vi.mocked(onChange).mock.calls.at(-1)?.[0])
          .ok,
      ).toBe(true);
    });

    it('alinear varios bloques ocupa un solo paso de historial', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Hola\nmundo'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection({
          from: 1,
          to: editor.state.doc.content.size - 1,
        });
      });

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.alignCenter,
        }),
      );

      expect(editor.state.doc.childCount).toBe(2);
      editor.state.doc.forEach((node) => {
        expect(node.attrs.textAlign).toBe('center');
      });

      // Un solo undo revierte los dos bloques: la alineación es un paso.
      await act(async () => {
        editor.commands.undo();
      });

      editor.state.doc.forEach((node) => {
        expect(node.attrs.textAlign).toBeUndefined();
      });
    });

    it('alinea también los párrafos dentro de listas', async () => {
      const { editorRef } = renderWritingEditor({
        document: richDocument('Uno'),
      });
      const editor = await ready(editorRef);
      const user = userEvent.setup();

      await act(async () => {
        editor.commands.setTextSelection(1);
      });

      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.bulletList,
        }),
      );
      await user.click(
        screen.getByRole('button', {
          name: messages.entities.editor.alignRight,
        }),
      );

      let textAlign: unknown;

      editor.state.doc.descendants((node) => {
        if (node.type.name === 'paragraph') {
          textAlign = node.attrs.textAlign;
        }
      });

      expect(textAlign).toBe('right');
      expect(
        screen.getByRole('button', {
          name: messages.entities.editor.alignRight,
        }),
      ).toHaveAttribute('aria-pressed', 'true');
    });

    it('conserva marcas y alineación de un documento heredado', async () => {
      const { editorRef } = renderWritingEditor({
        document: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              attrs: { textAlign: 'justify' },
              content: [
                {
                  type: 'text',
                  text: 'Hola',
                  marks: [{ type: 'underline' }, { type: 'strike' }],
                },
              ],
            },
          ],
        },
      });
      const editor = await ready(editorRef);

      await act(async () => {
        editor.commands.setTextSelection(2);
      });

      expect(editor.getJSON().content?.[0]?.attrs?.textAlign).toBe('justify');
      expect(editor.isActive('underline')).toBe(true);
      expect(editor.isActive('strike')).toBe(true);
      expect(
        screen.getByRole('button', {
          name: messages.entities.editor.alignJustify,
        }),
      ).toHaveAttribute('aria-pressed', 'true');
    });

    it('la barra de novela mide el escenario y desborda sin comprimirse', () => {
      // jsdom no calcula layout: se fija el contrato CSS. La barra se acota al
      // escenario de la página (nunca al papel) y se centra con `align-self`,
      // que reparte el desbordamiento a ambos lados en vez de comprimir sus
      // controles. La revisión visual a distintos anchos pertenece al arnés de
      // e2e.
      const novel = blockBody(
        ".wc-writing-chapter-page__editor .wc-editor__toolbar[data-variant='novel']",
      );

      expect(novel).toMatch(/flex-wrap:\s*nowrap/);
      // El scroll interno de la barra queda como último recurso.
      expect(novel).toMatch(/overflow-x:\s*auto/);
      expect(novel).toMatch(
        /max-inline-size:\s*var\(--wc-writing-stage-inline-size/,
      );
      expect(novel).not.toMatch(/--wc-writing-sheet-inline-size/);
      expect(novel).toMatch(/align-self:\s*center/);
      expect(novel).not.toMatch(/margin-inline:\s*auto/);
      // Ninguna regla ata ya la barra al ancho de la hoja.
      expect(
        blockBody(
          '.wc-writing-chapter-page--sheet .wc-writing-chapter-page__editor .wc-editor__toolbar',
        ),
      ).toBe('');
    });

    it('la barra de formato y la píldora del capítulo mantienen su contrato', () => {
      // jsdom no calcula layout: se fija el contrato CSS de la página del
      // capítulo. La barra queda sticky bajo el armazón superior y la píldora
      // no envuelve, para que guardado y ajustes se lean en una sola línea.
      const page = blockBody('.wc-writing-chapter-page');
      const toolbar = blockBody(
        '.wc-writing-chapter-page__editor .wc-editor__toolbar',
      );
      const pill = blockBody('.wc-writing-chapter-page__pill');

      // El armazón fijo mide la barra superior más la tira de pestañas: un
      // offset a cero pegaría la barra debajo de ellas, fuera de la vista.
      expect(page).toMatch(
        /--wc-writing-sticky-offset:\s*calc\(var\(--topbar-height\) \+ 2\.5rem\)/,
      );
      expect(toolbar).toMatch(/position:\s*sticky/);
      expect(toolbar).toMatch(
        /inset-block-start:\s*var\(--wc-writing-sticky-offset\)/,
      );
      expect(pill).toMatch(/flex-wrap:\s*nowrap/);
    });

    it('la hoja reserva separación superior bajo la píldora sticky', () => {
      // jsdom no calcula layout: se fija el contrato CSS que separa la hoja de
      // la píldora de herramientas sticky. El alto útil descuenta la franja de
      // la píldora y el margen de la hoja, y el desplazamiento por ancla deja
      // libre esa misma franja. La revisión visual pertenece al arnés de e2e.
      const page = blockBody('.wc-writing-chapter-page');
      const content = blockBody(
        '.wc-writing-chapter-page__editor .wc-editor__content',
      );

      expect(page).toMatch(
        /--wc-writing-toolbar-block-size:\s*var\(--space-8\)/,
      );
      expect(page).toMatch(/--wc-writing-sheet-offset:\s*var\(--space-4\)/);
      // El cálculo del alto útil resta AMBAS variables: la franja de la
      // píldora y la separación de la hoja.
      expect(page).toMatch(
        /--wc-writing-viewport-block-size:\s*calc\([^;]*-\s*var\(--wc-writing-sheet-offset\)\s*-\s*var\(--wc-writing-toolbar-block-size\)[^;]*\)/,
      );
      expect(content).toMatch(
        /margin-block-start:\s*var\(--wc-writing-sheet-offset\)/,
      );
      expect(content).toMatch(
        /scroll-margin-block-start:\s*calc\(\s*var\(--wc-writing-toolbar-block-size\)\s*\+\s*var\(--wc-writing-sheet-offset\)\s*\)/,
      );
    });

    it('con el corrector controlado y sin menciones no pinta la fila de acciones', async () => {
      const { editorRef, container } = renderWritingEditor({
        document: richDocument('Hola mundo'),
        spellCheck: false,
      });

      await ready(editorRef);

      expect(container.querySelector('.wc-writing-editor__actions')).toBeNull();
    });

    it('con menciones la fila de acciones sobrevive al corrector controlado', async () => {
      const { editorRef } = renderWritingEditor({
        document: mentionDocument(mentionNode(PUERTO_ID, 'Puerto Sal')),
        spellCheck: false,
      });

      await ready(editorRef);

      expect(screen.getByText(mentionLabel(1, 1))).toBeInTheDocument();
      expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('con el editor deshabilitado la barra de novela no permite acciones', async () => {
      const { editorRef } = renderWritingEditor({ disabled: true });

      await ready(editorRef);

      const toolbar = screen.getByRole('toolbar', {
        name: messages.entities.editor.label,
      });

      for (const name of [
        messages.entities.editor.styleMenu,
        messages.entities.editor.bold,
        messages.entities.editor.italic,
        messages.entities.editor.underline,
        messages.entities.editor.alignLeft,
        messages.entities.editor.alignCenter,
        messages.entities.editor.alignRight,
        messages.entities.editor.alignJustify,
        messages.entities.editor.bulletList,
        messages.entities.editor.orderedList,
        messages.writing.editor.dialogue,
        messages.writing.editor.quote,
        messages.entities.editor.link,
        messages.entities.editor.mention,
        messages.entities.editor.moreOptions,
      ]) {
        expect(within(toolbar).getByRole('button', { name })).toBeDisabled();
      }
    });
  });
});
