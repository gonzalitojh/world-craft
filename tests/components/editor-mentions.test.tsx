import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, type RefObject } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  RichTextEditor,
  SPELLCHECK_DEBOUNCE_MS,
  SPELLCHECK_IDLE_TIMEOUT_MS,
} from '@/renderer/components/editor/rich-text-editor';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import type {
  EntityRichTextDocument,
  EntitySummary,
} from '@/shared/contracts/entities';
import type { Editor } from '@tiptap/react';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const TYPE_ID = '018f0000-0000-7000-8000-000000000109';
const PUERTO_ID = '01900000-0000-7000-8000-000000000003';
const MARA_ID = '01900000-0000-7000-8000-000000000002';
const ALTAR_ID = '01900000-0000-7000-8000-000000000004';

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

  // jsdom tampoco implementa `document.elementFromPoint`. ProseMirror lo usa al
  // pulsar el contenido; con `null` cae en su propio cálculo de posición, que
  // aprovecha los rectángulos de arriba.
  Object.defineProperty(Document.prototype, 'elementFromPoint', {
    configurable: true,
    value: () => null,
  });

  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
});

function entity(
  id: string,
  name: string,
  options: {
    readonly aliases?: readonly string[];
    readonly typeName?: string;
    readonly summary?: string | null;
  } = {},
): EntitySummary {
  return {
    id,
    worldId: WORLD_ID,
    typeId: TYPE_ID,
    typeKey: 'city',
    typeName: options.typeName ?? 'Ciudad',
    typeIcon: 'building-2',
    typeColor: 'ochre',
    name,
    slug: id,
    aliases: options.aliases ?? [],
    summary: options.summary ?? null,
    imageAssetId: null,
    isFavorite: false,
    status: 'active',
    tags: [],
    createdAt: 0,
    updatedAt: 0,
  };
}

const puerto = entity(PUERTO_ID, 'Puerto Sal', {
  aliases: ['La Dársena'],
});
const mara = entity(MARA_ID, 'Mara Viento', {
  aliases: ['La Cartógrafa'],
  typeName: 'Personaje',
});
const altar = entity(ALTAR_ID, 'Altar de Sal', { typeName: 'Lugar' });
const candidates = [puerto, mara, altar];

interface HarnessOptions {
  readonly document?: EntityRichTextDocument | null;
  readonly readOnly?: boolean;
  readonly disabled?: boolean;
  readonly candidates?: readonly EntitySummary[];
  readonly spellCheck?: boolean;
  readonly language?: string;
  readonly navigateLinks?: boolean;
  readonly onChange?: (document: EntityRichTextDocument | null) => void;
  readonly onOpenEntity?: (entityId: string) => void;
}

function editorTree(
  options: HarnessOptions,
  editorRef: RefObject<Editor | null>,
  onChange: (document: EntityRichTextDocument | null) => void,
  onOpenEntity: (entityId: string) => void,
) {
  return (
    <I18nProvider locale="es">
      <RichTextEditor
        document={options.document ?? null}
        label={messages.entities.detail.descriptionLabel}
        candidates={options.candidates ?? candidates}
        hint={messages.entities.detail.descriptionHint}
        readOnly={options.readOnly ?? false}
        disabled={options.disabled ?? false}
        spellCheck={options.spellCheck}
        language={options.language}
        navigateLinks={options.navigateLinks}
        onChange={onChange}
        onOpenEntity={onOpenEntity}
        editorRef={editorRef}
      />
    </I18nProvider>
  );
}

function renderEditor(options: HarnessOptions = {}) {
  const editorRef = createRef<Editor>();
  const onChange = options.onChange ?? vi.fn();
  const onOpenEntity = options.onOpenEntity ?? vi.fn();
  const view = render(editorTree(options, editorRef, onChange, onOpenEntity));
  const rerenderWith = (next: HarnessOptions): void => {
    view.rerender(
      editorTree({ ...options, ...next }, editorRef, onChange, onOpenEntity),
    );
  };

  return { ...view, editorRef, onChange, onOpenEntity, rerenderWith };
}

async function ready(editorRef: RefObject<Editor | null>): Promise<Editor> {
  await waitFor(() => {
    expect(editorRef.current).not.toBeNull();
  });

  return editorRef.current as Editor;
}

async function typeInEditor(editor: Editor, text: string): Promise<void> {
  await act(async () => {
    const transaction = editor.state.tr.insertText(
      text,
      editor.state.selection.from,
    );

    // La escritura no entra en el historial: así el test de deshacer comprueba
    // que la inserción de la mención es un solo paso.
    transaction.setMeta('addToHistory', false);
    editor.view.dispatch(transaction);
    editor.view.focus();
  });
}

function editorElement(): HTMLElement {
  const element = document.querySelector<HTMLElement>('.wc-editor__content');

  if (element === null) {
    throw new Error('No se encontró el editor.');
  }

  return element;
}

function linkAnchor(): HTMLAnchorElement {
  const element = editorElement().querySelector<HTMLAnchorElement>(
    'a[href^="wc-entity://"]',
  );

  if (element === null) {
    throw new Error('No se encontró el enlace interno.');
  }

  return element;
}

function optionNames(): readonly string[] {
  return screen
    .queryAllByRole('option')
    .map(
      (option) => option.querySelector('.wc-mention__name')?.textContent ?? '',
    );
}

function preview(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.wc-mention__preview');
}

async function press(key: string): Promise<void> {
  await userEvent.setup().keyboard(key);
}

describe('barra mínima del editor', () => {
  it('muestra exactamente cinco controles, sin acciones avanzadas', async () => {
    const { editorRef } = renderEditor();
    await ready(editorRef);

    const toolbar = screen.getByRole('toolbar', {
      name: messages.entities.editor.label,
    });
    const buttons = within(toolbar).getAllByRole('button');

    expect(buttons).toHaveLength(5);
    expect(
      within(toolbar).getByRole('button', {
        name: messages.entities.editor.bold,
      }),
    ).toBeVisible();
    expect(
      within(toolbar).getByRole('button', {
        name: messages.entities.editor.italic,
      }),
    ).toBeVisible();
    expect(
      within(toolbar).getByRole('button', {
        name: messages.entities.editor.format,
      }),
    ).toBeVisible();
    expect(
      within(toolbar).getByRole('button', {
        name: messages.entities.editor.link,
      }),
    ).toBeVisible();
    expect(
      within(toolbar).getByRole('button', {
        name: messages.entities.editor.mention,
      }),
    ).toBeVisible();
    expect(
      within(toolbar).queryByRole('button', {
        name: messages.entities.editor.bulletList,
      }),
    ).toBeNull();
  });

  it('el menú Formato expone los bloques de texto sin acciones de enlace', async () => {
    const user = userEvent.setup();
    const { editorRef } = renderEditor();
    await ready(editorRef);

    await user.click(
      screen.getByRole('button', { name: messages.entities.editor.format }),
    );

    expect(
      screen.getByRole('menu', { name: messages.entities.editor.formatMenu }),
    ).toBeVisible();
    expect(
      screen.getByRole('menuitemradio', {
        name: messages.entities.editor.paragraph,
      }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('menuitemradio', {
        name: messages.entities.editor.heading1,
      }),
    ).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.getByRole('menuitemcheckbox', {
        name: messages.entities.editor.bulletList,
      }),
    ).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.queryByRole('menuitem', {
        name: messages.entities.editor.linkOpen,
      }),
    ).toBeNull();
    expect(
      screen.queryByRole('menuitem', {
        name: messages.entities.editor.linkRemove,
      }),
    ).toBeNull();
    expect(screen.getAllByRole('separator')).toHaveLength(1);
  });

  it('aplica un título con teclado y devuelve el foco al editor', async () => {
    const user = userEvent.setup();
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await user.click(
      screen.getByRole('button', { name: messages.entities.editor.format }),
    );

    await user.keyboard('{ArrowDown}');
    expect(
      screen.getByRole('menuitemradio', {
        name: messages.entities.editor.heading1,
      }),
    ).toHaveFocus();

    await user.keyboard('{Enter}');

    expect(screen.queryByRole('menu')).toBeNull();
    expect(editor.isActive('heading', { level: 1 })).toBe(true);
    await waitFor(() => {
      expect(editorElement()).toHaveFocus();
    });
  });

  it('Escape cierra el menú y devuelve el foco al disparador', async () => {
    const user = userEvent.setup();
    const { editorRef } = renderEditor();
    await ready(editorRef);

    const trigger = screen.getByRole('button', {
      name: messages.entities.editor.format,
    });

    await user.click(trigger);
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('menú contextual de enlace', () => {
  function linkedDocument(href: string): EntityRichTextDocument {
    return {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Puerto Sal',
              marks: [{ type: 'link', attrs: { href } }],
            },
          ],
        },
      ],
    };
  }

  it('abre el menú solo sobre un enlace', async () => {
    const { editorRef } = renderEditor({
      document: linkedDocument(`wc-entity://${PUERTO_ID}`),
    });
    await ready(editorRef);

    const normalEvent = fireEvent.contextMenu(editorElement(), {
      button: 2,
      clientX: 500,
      clientY: 500,
    });

    expect(normalEvent).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.contextMenu(linkAnchor(), { clientX: 0, clientY: 0 });

    expect(
      screen.getByRole('menu', { name: messages.entities.editor.link }),
    ).toBeVisible();
    expect(
      screen.getByRole('menuitem', {
        name: messages.entities.editor.linkOpen,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('menuitem', {
        name: messages.entities.editor.linkRemove,
      }),
    ).toBeVisible();
  });

  it('abre la ficha apuntada con un UUID v7 válido', async () => {
    const user = userEvent.setup();
    const onOpenEntity = vi.fn();
    const { editorRef } = renderEditor({
      document: linkedDocument(`wc-entity://${PUERTO_ID}`),
      onOpenEntity,
    });
    await ready(editorRef);

    fireEvent.contextMenu(linkAnchor(), { clientX: 0, clientY: 0 });
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.editor.linkOpen,
      }),
    );

    expect(onOpenEntity).toHaveBeenCalledWith(PUERTO_ID);
    // El comando de foco de Tiptap puede resolverse en el siguiente frame.
    await waitFor(() => {
      expect(editorElement()).toHaveFocus();
    });
  });

  it('no ofrece abrir si el destino no es un UUID v7 válido', async () => {
    const { editorRef } = renderEditor({
      // UUID v4: cumple la forma general pero no la versión 7 que exige el
      // contrato de enlaces internos.
      document: linkedDocument(
        'wc-entity://01900000-0000-4000-8000-000000000001',
      ),
    });
    await ready(editorRef);

    fireEvent.contextMenu(linkAnchor(), { clientX: 0, clientY: 0 });

    expect(
      screen.queryByRole('menuitem', {
        name: messages.entities.editor.linkOpen,
      }),
    ).toBeNull();
    expect(
      screen.getByRole('menuitem', {
        name: messages.entities.editor.linkRemove,
      }),
    ).toBeVisible();
  });

  it('no ofrece abrir para un enlace externo', async () => {
    const externalDocument: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Externo',
              marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
            },
          ],
        },
      ],
    };
    const { editorRef } = renderEditor({ document: externalDocument });
    await ready(editorRef);

    const anchor = editorElement().querySelector<HTMLAnchorElement>('a[href]');

    expect(anchor).not.toBeNull();

    if (anchor === null) {
      throw new Error('No se encontró el enlace externo.');
    }

    fireEvent.contextMenu(anchor, { clientX: 0, clientY: 0 });

    expect(
      screen.queryByRole('menuitem', {
        name: messages.entities.editor.linkOpen,
      }),
    ).toBeNull();
    expect(
      screen.getByRole('menuitem', {
        name: messages.entities.editor.linkRemove,
      }),
    ).toBeVisible();
  });

  it('quita el enlace apuntado y no el de la selección', async () => {
    const user = userEvent.setup();
    const documentWithTwoLinks: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Altar',
              marks: [
                { type: 'link', attrs: { href: `wc-entity://${ALTAR_ID}` } },
              ],
            },
            { type: 'text', text: ' y ' },
            {
              type: 'text',
              text: 'Mara',
              marks: [
                { type: 'link', attrs: { href: `wc-entity://${MARA_ID}` } },
              ],
            },
          ],
        },
      ],
    };
    const { editorRef } = renderEditor({ document: documentWithTwoLinks });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(2);
    });

    const anchors = editorElement().querySelectorAll<HTMLAnchorElement>(
      'a[href^="wc-entity://"]',
    );
    const second = anchors[1];

    expect(anchors).toHaveLength(2);

    if (second === undefined) {
      throw new Error('No se encontró el segundo enlace.');
    }

    fireEvent.contextMenu(second, { clientX: 500, clientY: 500 });
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.editor.linkRemove,
      }),
    );

    const json = JSON.stringify(editor.getJSON());

    expect(json).not.toContain(MARA_ID);
    expect(json).toContain(ALTAR_ID);
    expect(editorElement()).toHaveFocus();
  });

  it('Escape cierra el menú y devuelve el foco al editor', async () => {
    const { editorRef } = renderEditor({
      document: linkedDocument(`wc-entity://${PUERTO_ID}`),
    });
    await ready(editorRef);

    fireEvent.contextMenu(linkAnchor(), { clientX: 0, clientY: 0 });

    await press('{Escape}');

    expect(screen.queryByRole('menu')).toBeNull();
    // El comando de foco de Tiptap puede resolverse en el siguiente frame.
    await waitFor(() => {
      expect(editorElement()).toHaveFocus();
    });
  });

  it('un clic fuera cierra el menú', async () => {
    const user = userEvent.setup();
    const { editorRef } = renderEditor({
      document: linkedDocument(`wc-entity://${PUERTO_ID}`),
    });
    await ready(editorRef);

    fireEvent.contextMenu(linkAnchor(), { clientX: 0, clientY: 0 });
    await user.click(document.body);

    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('en lectura o sin navegación no abre el menú o no ofrece abrir', async () => {
    const readOnlyView = renderEditor({
      document: linkedDocument(`wc-entity://${PUERTO_ID}`),
      readOnly: true,
    });
    await ready(readOnlyView.editorRef);

    fireEvent.contextMenu(linkAnchor(), { clientX: 0, clientY: 0 });
    expect(screen.queryByRole('menu')).toBeNull();
    readOnlyView.unmount();

    const { editorRef } = renderEditor({
      document: linkedDocument(`wc-entity://${PUERTO_ID}`),
      navigateLinks: false,
    });
    await ready(editorRef);

    fireEvent.contextMenu(linkAnchor(), { clientX: 0, clientY: 0 });

    expect(
      screen.queryByRole('menuitem', {
        name: messages.entities.editor.linkOpen,
      }),
    ).toBeNull();
    expect(
      screen.getByRole('menuitem', {
        name: messages.entities.editor.linkRemove,
      }),
    ).toBeVisible();
  });

  it('quita el enlace completo aunque la marca esté partida en nodos', async () => {
    const user = userEvent.setup();
    const splitDocument: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Puerto ',
              marks: [
                { type: 'link', attrs: { href: `wc-entity://${PUERTO_ID}` } },
              ],
            },
            {
              type: 'text',
              text: 'Sal',
              marks: [
                { type: 'link', attrs: { href: `wc-entity://${PUERTO_ID}` } },
                { type: 'bold' },
              ],
            },
            { type: 'text', text: ' del sur' },
          ],
        },
      ],
    };
    const { editorRef } = renderEditor({ document: splitDocument });
    const editor = await ready(editorRef);

    const anchors = editorElement().querySelectorAll<HTMLAnchorElement>(
      'a[href^="wc-entity://"]',
    );
    const anchor = anchors[0];

    // ProseMirror anida la marca común en un solo ancla con el tramo en
    // negrita dentro; el documento sí tiene dos nodos enlazados.
    expect(anchors).toHaveLength(1);

    if (anchor === undefined) {
      throw new Error('No se encontró el enlace partido.');
    }

    fireEvent.contextMenu(anchor, { clientX: 500, clientY: 500 });
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.editor.linkRemove,
      }),
    );

    const json = JSON.stringify(editor.getJSON());

    expect(json).not.toContain(PUERTO_ID);
    expect(json).not.toContain('"link"');
    expect(json).toContain('"bold"');
  });

  it('abre desde la selección con un contextmenu de teclado', async () => {
    const documentWithLink: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Nació en ' },
            {
              type: 'text',
              text: 'Puerto Sal',
              marks: [
                { type: 'link', attrs: { href: `wc-entity://${PUERTO_ID}` } },
              ],
            },
          ],
        },
      ],
    };
    const { editorRef } = renderEditor({ document: documentWithLink });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(12);
    });

    // Sin coordenadas fiables: el enlace se resuelve desde la selección.
    fireEvent.contextMenu(editorElement(), {
      button: 0,
      clientX: 500,
      clientY: 500,
    });

    expect(
      screen.getByRole('menu', { name: messages.entities.editor.link }),
    ).toBeVisible();
    expect(
      screen.getByRole('menuitem', {
        name: messages.entities.editor.linkOpen,
      }),
    ).toBeVisible();
  });
});

describe('selector de menciones', () => {
  it('abre con @ y anuncia el estado combobox', async () => {
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@Puer');

    const listbox = await screen.findByRole('listbox', {
      name: messages.entities.editor.mentionListLabel,
    });
    const dom = editorElement();

    expect(dom).toHaveAttribute('role', 'combobox');
    expect(dom).toHaveAttribute('aria-expanded', 'true');
    expect(dom).toHaveAttribute('aria-controls', listbox.id);
    expect(dom).toHaveAttribute('aria-autocomplete', 'list');
    expect(dom).toHaveAttribute('tabindex', '0');
    expect(dom).not.toHaveAttribute('aria-multiline');
    expect(dom).not.toHaveAttribute('aria-owns');
    expect(dom.getAttribute('aria-activedescendant')).toBe(
      `${listbox.id}-option-0`,
    );
    expect(optionNames()).toEqual(['Puerto Sal']);
    expect(screen.getByRole('status')).toHaveTextContent(
      messages.entities.editor.mentionResults(1),
    );
  });

  it('muestra la vista previa de la ficha activa con su resumen', async () => {
    const withSummaries = [
      entity(PUERTO_ID, 'Puerto Sal', {
        summary: 'Ciudad portuaria del sur.',
      }),
      entity(MARA_ID, 'Mara Viento', {
        typeName: 'Personaje',
        summary: 'Cartógrafa errante.',
      }),
    ];
    const { editorRef } = renderEditor({ candidates: withSummaries });
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@');
    await screen.findByRole('listbox');

    expect(preview()).toHaveTextContent('Puerto Sal');
    expect(preview()).toHaveTextContent('Ciudad');
    expect(preview()).toHaveTextContent('Ciudad portuaria del sur.');
    expect(editorElement()).toHaveFocus();

    await press('{ArrowDown}');

    expect(preview()).toHaveTextContent('Mara Viento');
    expect(preview()).toHaveTextContent('Personaje');
    expect(preview()).toHaveTextContent('Cartógrafa errante.');
    // La vista previa es texto complementario: el foco no sale del editor.
    expect(editorElement()).toHaveFocus();
  });

  it('usa el texto de respaldo cuando la ficha activa no tiene resumen', async () => {
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@Puer');
    await screen.findByRole('listbox');

    expect(preview()).toHaveTextContent(messages.entities.card.noSummary);
  });

  it('no muestra vista previa cuando no hay coincidencias', async () => {
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@zzz');
    await screen.findByRole('listbox');

    expect(preview()).toBeNull();
  });

  it('muestra el nombre largo y el resumen como texto, sin enlaces', async () => {
    const longName = 'A'.repeat(120);
    const summary = `Ver wc-entity://${PUERTO_ID}`;
    const { editorRef } = renderEditor({
      candidates: [entity(PUERTO_ID, longName, { summary })],
    });
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@');
    await screen.findByRole('listbox');

    const block = preview();

    expect(
      block?.querySelector('.wc-mention__preview-name')?.textContent,
    ).toHaveLength(120);
    expect(block?.querySelector('a')).toBeNull();
    expect(block).toHaveTextContent(summary);
  });

  it('abre con [[ en cualquier posición y filtra por alias y tipo', async () => {
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, 'Vive en [[cartografa');

    await screen.findByRole('listbox');
    expect(optionNames()).toEqual(['Mara Viento']);
  });

  it('navega con flechas con envoltura, Inicio y Fin sin sacar el foco del editor', async () => {
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@');

    await screen.findByRole('listbox');
    expect(optionNames()).toEqual([
      'Puerto Sal',
      'Mara Viento',
      'Altar de Sal',
    ]);
    expect(editorElement()).toHaveFocus();

    await press('{ArrowUp}');
    expect(screen.getAllByRole('option')[2]).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(editorElement()).toHaveFocus();

    await press('{ArrowDown}');
    expect(screen.getAllByRole('option')[0]).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await press('{End}');
    expect(screen.getAllByRole('option')[2]).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await press('{Home}');
    expect(screen.getAllByRole('option')[0]).toHaveAttribute(
      'aria-selected',
      'true',
    );

    expect(editorElement()).toHaveFocus();
    expect(document.activeElement).toBe(editorElement());
    expect(editorElement()).toHaveAttribute('aria-expanded', 'true');
  });

  it('inserta con Enter en una sola transacción sin HTML y con espacio sin marca', async () => {
    const { editorRef, onChange } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@Puer');
    await screen.findByRole('listbox');
    await press('{Enter}');

    const json = editor.getJSON();
    const paragraph = json.content?.[0];

    expect(paragraph?.content).toEqual([
      {
        type: 'text',
        text: 'Puerto Sal',
        marks: [
          expect.objectContaining({
            type: 'link',
            attrs: expect.objectContaining({
              href: `wc-entity://${PUERTO_ID}`,
            }),
          }),
        ],
      },
      { type: 'text', text: ' ' },
    ]);
    expect(editorElement().querySelector('.wc-mention')).toBeNull();
    expect(editorElement().innerHTML).not.toContain('<b>');
    expect(screen.queryByRole('listbox', { hidden: false })).toBeNull();
    expect(onChange).toHaveBeenCalled();

    await act(async () => {
      editor.chain().focus().insertContent('sigue').run();
    });

    const updated = editor.getJSON().content?.[0]?.content ?? [];
    const last = updated.at(-1);

    expect(last?.type).toBe('text');
    expect(last?.text).toContain('sigue');
    expect(last?.marks).toBeUndefined();
  });

  it('Tab inserta sin mover el foco y Escape cierra sin borrar la consulta', async () => {
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@Puer');
    await screen.findByRole('listbox');
    expect(editorElement()).toHaveFocus();
    await press('{Tab}');

    expect(editorElement().textContent).toContain('Puerto Sal');
    expect(editor.isActive('link')).toBe(false);
    expect(editorElement()).toHaveFocus();

    await typeInEditor(editor, '@Alt');
    await screen.findByRole('listbox');
    await press('{Escape}');

    expect(editorElement().textContent).toContain('@Alt');
    expect(screen.queryByRole('listbox', { hidden: false })).toBeNull();
    expect(editorElement()).toHaveAttribute('aria-expanded', 'false');
    expect(editorElement()).not.toHaveAttribute('aria-activedescendant');
    expect(editorElement()).toHaveFocus();
  });

  it('Shift+Tab cierra el selector sin insertar y deja salir del editor', async () => {
    const user = userEvent.setup();
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@Puer');
    await screen.findByRole('listbox');
    expect(editorElement()).toHaveFocus();

    await user.tab({ shift: true });

    expect(screen.queryByRole('listbox', { hidden: false })).toBeNull();
    expect(editorElement()).toHaveAttribute('aria-expanded', 'false');
    expect(editor.getText()).toBe('@Puer');
    expect(editorElement().querySelector('a')).toBeNull();
    // El foco sigue el recorrido normal de la ventana: sale del editor.
    expect(editorElement()).not.toHaveFocus();
    expect(document.activeElement).not.toBe(editorElement());
  });

  it('con cero coincidencias muestra el vacío y Enter no inserta', async () => {
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@zzz');
    await screen.findByRole('listbox');

    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(
      screen.getAllByText(messages.entities.editor.mentionEmpty).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('status')).toHaveTextContent(
      messages.entities.editor.mentionEmpty,
    );

    await press('{Enter}');

    expect(editor.getJSON().content?.[0]?.content ?? []).toEqual([
      { type: 'text', text: '@zzz' },
    ]);
  });

  it('sin fichas candidatas usa el mensaje del mundo vacío', async () => {
    const { editorRef } = renderEditor({ candidates: [] });
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@');
    await screen.findByRole('listbox');

    expect(
      screen.getAllByText(messages.entities.editor.mentionNoEntities).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('status')).toHaveTextContent(
      messages.entities.editor.mentionNoEntities,
    );
  });

  it('no abre dentro de una marca de enlace', async () => {
    const documentWithLink: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Puerto Sal',
              marks: [
                {
                  type: 'link',
                  attrs: { href: `wc-entity://${PUERTO_ID}` },
                },
              ],
            },
          ],
        },
      ],
    };
    const { editorRef } = renderEditor({ document: documentWithLink });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(5);
      editor.commands.insertContent('@');
    });

    expect(screen.queryByRole('listbox', { hidden: false })).toBeNull();
    expect(editorElement()).toHaveAttribute('aria-expanded', 'false');
  });

  it('el botón Mención inserta @ tras un espacio cuando hace falta', async () => {
    const user = userEvent.setup();
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, 'Hola');
    await user.click(
      screen.getByRole('button', {
        name: messages.entities.editor.mention,
      }),
    );

    await screen.findByRole('listbox');
    expect(editor.getText()).toBe('Hola @');
    expect(editorElement()).toHaveAttribute('aria-expanded', 'true');
  });

  it('el botón Mención sale de un enlace antes de insertar', async () => {
    const user = userEvent.setup();
    const documentWithLink: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Puerto Sal',
              marks: [
                {
                  type: 'link',
                  attrs: { href: `wc-entity://${PUERTO_ID}` },
                },
              ],
            },
          ],
        },
      ],
    };
    const { editorRef } = renderEditor({ document: documentWithLink });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(5);
    });
    await user.click(
      screen.getByRole('button', {
        name: messages.entities.editor.mention,
      }),
    );

    await screen.findByRole('listbox');
    expect(editor.getText()).toBe('Puerto Sal @');

    const nodes = editor.getJSON().content?.[0]?.content ?? [];

    expect(nodes[0]?.text).toBe('Puerto Sal');
    expect(nodes[0]?.marks?.[0]?.attrs?.href).toBe(`wc-entity://${PUERTO_ID}`);
    expect(nodes.at(-1)?.marks).toBeUndefined();
  });

  it('muestra el nombre de 120 caracteres completo y sin truncar', async () => {
    const longName = 'A'.repeat(120);
    const { editorRef } = renderEditor({
      candidates: [entity(PUERTO_ID, longName)],
    });
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@');
    await screen.findByRole('listbox');

    const option = screen.getByRole('option');

    expect(option.querySelector('.wc-mention__name')?.textContent).toHaveLength(
      120,
    );
    expect(option.textContent).toContain(longName);
  });

  it('deshacer revierte la mención completa en un solo paso', async () => {
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await typeInEditor(editor, '@Puer');
    await screen.findByRole('listbox');
    await press('{Enter}');

    expect(editor.getJSON().content?.[0]?.content?.[0]?.marks).toHaveLength(1);

    await act(async () => {
      editor.commands.undo();
    });

    expect(editor.getText()).toBe('@Puer');
    expect(editor.getJSON().content?.[0]?.content?.[0]?.marks).toBeUndefined();
  });

  it('conserva los enlaces preexistentes al insertar otra mención', async () => {
    const documentWithLinks: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Antes ' },
            {
              type: 'text',
              text: 'Altar',
              marks: [
                {
                  type: 'link',
                  attrs: { href: `wc-entity://${ALTAR_ID}` },
                },
              ],
            },
          ],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Mara',
              marks: [
                {
                  type: 'link',
                  attrs: { href: `wc-entity://${MARA_ID}` },
                },
              ],
            },
          ],
        },
        { type: 'paragraph' },
      ],
    };
    const { editorRef } = renderEditor({ document: documentWithLinks });
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });
    await typeInEditor(editor, '@Puer');
    await screen.findByRole('listbox');
    await press('{Enter}');

    const json = JSON.stringify(editor.getJSON());

    expect(json).toContain(`wc-entity://${ALTAR_ID}`);
    expect(json).toContain(`wc-entity://${MARA_ID}`);
    expect(json).toContain(`wc-entity://${PUERTO_ID}`);
  });

  it('el diálogo de enlace inserta el enlace interno sin HTML', async () => {
    const user = userEvent.setup();
    const { editorRef } = renderEditor();
    const editor = await ready(editorRef);

    await act(async () => {
      editor.commands.focus();
    });
    await user.click(
      screen.getByRole('button', { name: messages.entities.editor.link }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.entities.editor.linkTitle,
    });

    await user.type(
      within(dialog).getByLabelText(messages.entities.editor.linkSearch),
      'Puerto',
    );
    await user.click(
      within(dialog).getByRole('button', { name: /Puerto Sal/ }),
    );

    expect(editor.getJSON().content?.[0]?.content).toEqual([
      {
        type: 'text',
        text: 'Puerto Sal',
        marks: [
          expect.objectContaining({
            type: 'link',
            attrs: expect.objectContaining({
              href: `wc-entity://${PUERTO_ID}`,
            }),
          }),
        ],
      },
    ]);
  });
});

describe('enlaces internos en edición', () => {
  const documentWithLink: EntityRichTextDocument = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Nació en ' },
          {
            type: 'text',
            text: 'Puerto Sal',
            marks: [
              { type: 'link', attrs: { href: `wc-entity://${PUERTO_ID}` } },
            ],
          },
        ],
      },
    ],
  };

  it('Ctrl o Cmd+clic abre la ficha sin editar el documento', async () => {
    const user = userEvent.setup();
    const onOpenEntity = vi.fn();
    const { editorRef } = renderEditor({
      document: documentWithLink,
      onOpenEntity,
    });
    const editor = await ready(editorRef);

    // user-event mantiene el modificador mientras se pulsa: es la forma de
    // simular Ctrl/Cmd+clic sin depender de una API de opciones del clic.
    await user.keyboard('{Control>}');
    await user.click(linkAnchor());
    await user.keyboard('{/Control}');
    expect(onOpenEntity).toHaveBeenCalledWith(PUERTO_ID);

    await user.keyboard('{Meta>}');
    await user.click(linkAnchor());
    await user.keyboard('{/Meta}');
    expect(onOpenEntity).toHaveBeenCalledTimes(2);
    expect(onOpenEntity).toHaveBeenLastCalledWith(PUERTO_ID);

    // Navegar no es editar: el texto y los nodos de la descripción no cambian.
    expect(editor.getText()).toBe('Nació en Puerto Sal');

    const content = editor.getJSON().content?.[0]?.content ?? [];

    expect(content.map((node) => node.text)).toEqual([
      'Nació en ',
      'Puerto Sal',
    ]);
  });

  it('no navega si el enlace interno no lleva un UUID v7 válido', async () => {
    const user = userEvent.setup();
    const onOpenEntity = vi.fn();
    const documentWithInvalidLink: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Destino inválido',
              marks: [
                {
                  type: 'link',
                  // UUID v4: cumple la forma general pero no la versión 7 que
                  // exige el contrato de enlaces internos.
                  attrs: {
                    href: 'wc-entity://01900000-0000-4000-8000-000000000001',
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    const { editorRef } = renderEditor({
      document: documentWithInvalidLink,
      onOpenEntity,
    });
    await ready(editorRef);

    await user.keyboard('{Control>}');
    await user.click(linkAnchor());
    await user.keyboard('{/Control}');
    expect(onOpenEntity).not.toHaveBeenCalled();

    await user.keyboard('{Meta>}');
    await user.click(linkAnchor());
    await user.keyboard('{/Meta}');
    expect(onOpenEntity).not.toHaveBeenCalled();
  });

  it('el clic normal en edición no navega ni sale del editor', async () => {
    const user = userEvent.setup();
    const onOpenEntity = vi.fn();
    const { editorRef } = renderEditor({
      document: documentWithLink,
      onOpenEntity,
    });
    const editor = await ready(editorRef);

    await user.click(linkAnchor());

    expect(onOpenEntity).not.toHaveBeenCalled();
    expect(editor.getText()).toBe('Nació en Puerto Sal');
    expect(
      screen.getByRole('toolbar', { name: messages.entities.editor.label }),
    ).toBeVisible();
  });
});

describe('modo lectura', () => {
  it('no monta barra, listbox ni atributos de formulario', async () => {
    const documentWithLink: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Puerto Sal',
              marks: [
                {
                  type: 'link',
                  attrs: { href: `wc-entity://${PUERTO_ID}` },
                },
              ],
            },
          ],
        },
      ],
    };
    const { editorRef } = renderEditor({
      document: documentWithLink,
      readOnly: true,
    });
    await ready(editorRef);

    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();

    const dom = editorElement();

    for (const attribute of [
      'role',
      'aria-label',
      'aria-expanded',
      'aria-controls',
      'aria-activedescendant',
      'aria-autocomplete',
      'aria-multiline',
      'tabindex',
    ]) {
      expect(dom).not.toHaveAttribute(attribute);
    }
  });
});

describe('corrector ortográfico e idioma', () => {
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(window, 'requestIdleCallback');
    Reflect.deleteProperty(window, 'cancelIdleCallback');
  });

  // jsdom no implementa `requestIdleCallback`: este stub permite decidir cuándo
  // se ejecuta el trabajo ocioso y comprobar qué se cancela. `cancel` retira el
  // callback de la cola, como haría el navegador.
  function stubIdleCallback() {
    let nextHandle = 1;
    const pending: Array<{
      readonly handle: number;
      readonly callback: IdleRequestCallback;
    }> = [];

    const request = vi.fn((callback: IdleRequestCallback): number => {
      const handle = nextHandle;
      nextHandle += 1;
      pending.push({ handle, callback });
      return handle;
    });

    const cancel = vi.fn((handle: number): void => {
      const index = pending.findIndex((work) => work.handle === handle);

      if (index !== -1) {
        pending.splice(index, 1);
      }
    });

    const flush = (): void => {
      for (const { callback } of pending.splice(0)) {
        callback({ didTimeout: false, timeRemaining: () => 50 });
      }
    };

    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: request,
    });
    Object.defineProperty(window, 'cancelIdleCallback', {
      configurable: true,
      value: cancel,
    });

    return { request, cancel, flush };
  }

  it('sin props no declara corrector ni idioma', async () => {
    const { editorRef } = renderEditor();

    await ready(editorRef);

    expect(editorElement()).not.toHaveAttribute('spellcheck');
    expect(editorElement()).not.toHaveAttribute('lang');
  });

  it('aplica spellcheck y lang al área editable tras la espera', async () => {
    const { editorRef } = renderEditor({ spellCheck: true, language: 'es' });

    await ready(editorRef);

    await waitFor(() => {
      expect(editorElement()).toHaveAttribute('spellcheck', 'true');
    });
    expect(editorElement()).toHaveAttribute('lang', 'es');
  });

  it('cambiar el idioma espera la pausa antes de escribir el atributo', () => {
    vi.useFakeTimers();
    const { rerenderWith } = renderEditor({ language: 'es' });

    rerenderWith({ language: 'en' });

    act(() => {
      vi.advanceTimersByTime(SPELLCHECK_DEBOUNCE_MS - 1);
    });
    expect(editorElement()).not.toHaveAttribute('lang');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(editorElement()).toHaveAttribute('lang', 'en');
  });

  it('cambios rápidos dejan solo el último valor', () => {
    vi.useFakeTimers();
    const { rerenderWith } = renderEditor({ language: 'es' });

    rerenderWith({ language: 'en' });
    rerenderWith({ language: 'fr' });

    act(() => {
      vi.advanceTimersByTime(SPELLCHECK_DEBOUNCE_MS);
    });

    expect(editorElement()).toHaveAttribute('lang', 'fr');
  });

  it('desactivar el corrector es inmediato y volver a activarlo espera', () => {
    vi.useFakeTimers();
    const { rerenderWith } = renderEditor({ spellCheck: true });

    rerenderWith({ spellCheck: false });
    expect(editorElement()).toHaveAttribute('spellcheck', 'false');

    rerenderWith({ spellCheck: true });
    expect(editorElement()).toHaveAttribute('spellcheck', 'false');

    act(() => {
      vi.advanceTimersByTime(SPELLCHECK_DEBOUNCE_MS);
    });
    expect(editorElement()).toHaveAttribute('spellcheck', 'true');
  });

  it('desmontar antes de la espera descarta el cambio pendiente', () => {
    vi.useFakeTimers();
    const { rerenderWith, unmount } = renderEditor();

    const dom = editorElement();

    rerenderWith({ language: 'en' });
    unmount();

    act(() => {
      vi.advanceTimersByTime(SPELLCHECK_DEBOUNCE_MS);
    });

    expect(dom).not.toHaveAttribute('lang');
  });

  it('desactivar el corrector actualiza el atributo sin tocar el documento', async () => {
    const onChange = vi.fn();
    const { editorRef, rerenderWith } = renderEditor({
      document: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Hola' }] },
        ],
      },
      spellCheck: true,
      language: 'es',
      onChange,
    });
    const editor = await ready(editorRef);

    await waitFor(() => {
      expect(editorElement()).toHaveAttribute('lang', 'es');
    });
    onChange.mockClear();

    rerenderWith({ spellCheck: false });

    expect(editorElement()).toHaveAttribute('spellcheck', 'false');
    expect(editorElement()).toHaveAttribute('lang', 'es');
    expect(editor.getText()).toBe('Hola');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('programa el corrector en tiempo ocioso con timeout acotado', async () => {
    const { request, flush } = stubIdleCallback();
    const { editorRef } = renderEditor({ language: 'es' });

    await ready(editorRef);

    expect(request).toHaveBeenCalledWith(expect.any(Function), {
      timeout: SPELLCHECK_IDLE_TIMEOUT_MS,
    });
    expect(editorElement()).not.toHaveAttribute('lang');

    act(() => {
      flush();
    });

    expect(editorElement()).toHaveAttribute('lang', 'es');
  });

  it('un cambio rápido descarta el trabajo ocioso anterior', async () => {
    const { request, cancel, flush } = stubIdleCallback();
    const { editorRef, rerenderWith } = renderEditor({ language: 'es' });

    await ready(editorRef);
    const staleCallback = request.mock.lastCall?.[0];
    expect(staleCallback).toBeDefined();

    rerenderWith({ language: 'en' });

    expect(cancel).toHaveBeenCalled();
    expect(editorElement()).not.toHaveAttribute('lang');

    act(() => {
      flush();
    });
    expect(editorElement()).toHaveAttribute('lang', 'en');

    // Aunque el callback cancelado llegase a ejecutarse, no debe escribir el
    // idioma obsoleto.
    act(() => {
      staleCallback?.({ didTimeout: false, timeRemaining: () => 50 });
    });
    expect(editorElement()).toHaveAttribute('lang', 'en');
  });

  it('la composición IME cancela y reprograma', async () => {
    const { cancel, flush } = stubIdleCallback();
    const { editorRef } = renderEditor({ language: 'es' });

    await ready(editorRef);

    act(() => {
      editorElement().dispatchEvent(new Event('compositionstart'));
    });
    expect(cancel).toHaveBeenCalled();

    act(() => {
      flush();
    });
    expect(editorElement()).not.toHaveAttribute('lang');

    act(() => {
      editorElement().dispatchEvent(new Event('compositionend'));
    });
    act(() => {
      flush();
    });
    expect(editorElement()).toHaveAttribute('lang', 'es');
  });

  it('desmontar cancela el trabajo ocioso', async () => {
    const { cancel, flush } = stubIdleCallback();
    const { editorRef, unmount } = renderEditor({ language: 'es' });

    await ready(editorRef);
    const dom = editorElement();

    unmount();

    expect(cancel).toHaveBeenCalled();
    act(() => {
      flush();
    });
    expect(dom).not.toHaveAttribute('lang');
  });
});
