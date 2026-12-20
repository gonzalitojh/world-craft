import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  WritingChaptersPanel,
  type WritingChaptersPanelProps,
} from '@/renderer/writing/writing-chapters-panel';
import {
  WRITING_CHAPTER_TITLE_MAX_LENGTH,
  type WritingChapterSummary,
} from '@/shared/contracts/writing';

const BASE_TIME = 1_760_000_000_000;
const WORLD_ID = '01900000-0000-7000-8000-000000000001';

beforeAll(() => {
  // jsdom no implementa los métodos modales del `<dialog>` nativo.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});

function makeChapter(
  overrides: Partial<WritingChapterSummary> = {},
): WritingChapterSummary {
  return {
    id: 'cap-1',
    worldId: WORLD_ID,
    bookId: 'book-1',
    title: 'Capítulo uno',
    orderIndex: 0,
    wordCount: 0,
    textPreview: '',
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

const chapterOne = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
const chapterTwo = makeChapter({
  id: 'cap-2',
  title: 'Capítulo dos',
  orderIndex: 1,
  wordCount: 1,
});
const chapterThree = makeChapter({
  id: 'cap-3',
  title: 'Capítulo tres',
  orderIndex: 2,
  wordCount: 12,
});
const chapters = [chapterOne, chapterTwo, chapterThree];

function createHandlers() {
  return {
    onSelect: vi.fn(),
    onCreate: vi.fn(),
    onRename: vi.fn(),
    onMove: vi.fn(),
    onDelete: vi.fn(),
  };
}

type PanelHandlers = ReturnType<typeof createHandlers>;

function panelElement(
  handlers: PanelHandlers,
  overrides: Partial<WritingChaptersPanelProps>,
) {
  return (
    <I18nProvider locale="es">
      <WritingChaptersPanel
        chapters={chapters}
        activeChapterId={chapterTwo.id}
        {...handlers}
        {...overrides}
      />
    </I18nProvider>
  );
}

function renderPanel(overrides: Partial<WritingChaptersPanelProps> = {}) {
  const handlers = createHandlers();
  const view = render(panelElement(handlers, overrides));

  return {
    ...handlers,
    ...view,
    rerenderPanel(next: Partial<WritingChaptersPanelProps>) {
      view.rerender(panelElement(handlers, { ...overrides, ...next }));
    },
  };
}

function chapterList(): HTMLElement {
  return screen.getByRole('list', {
    name: messages.writing.chapters.listLabel,
  });
}

function chapterButton(title: string): HTMLElement {
  return within(chapterList()).getByRole('button', {
    name: new RegExp(`^${title}`),
  });
}

async function openRenameDialog(
  user: ReturnType<typeof userEvent.setup>,
  title = chapterTwo.title,
): Promise<HTMLElement> {
  await user.click(
    screen.getByRole('button', {
      name: messages.writing.chapters.renameNamed(title),
    }),
  );

  return screen.getByRole('dialog', {
    name: messages.writing.chapters.renameTitle,
  });
}

async function openRemoveDialog(
  user: ReturnType<typeof userEvent.setup>,
  title = chapterTwo.title,
): Promise<HTMLElement> {
  await user.click(
    screen.getByRole('button', {
      name: messages.writing.chapters.removeNamed(title),
    }),
  );

  return screen.getByRole('dialog', {
    name: messages.writing.chapters.removeTitle,
  });
}

describe('lista de capítulos', () => {
  it('pinta la lista ordenada con posición y recuento de palabras', () => {
    renderPanel();

    const items = within(chapterList()).getAllByRole('listitem');

    expect(items).toHaveLength(3);

    const meta = (title: string, position: string, words: string): void => {
      const button = chapterButton(title);

      expect(button).toHaveTextContent(
        messages.writing.chapters.position(position),
      );
      expect(button).toHaveTextContent(words);
    };

    meta(chapterOne.title, '1', '0 palabras');
    meta(chapterTwo.title, '2', '1 palabra');
    meta(chapterThree.title, '3', '12 palabras');
  });

  it('marca el capítulo activo con aria-current y no los demás', () => {
    renderPanel();

    expect(chapterButton(chapterTwo.title)).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(chapterButton(chapterOne.title)).not.toHaveAttribute('aria-current');
    expect(chapterButton(chapterThree.title)).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('sin capítulos muestra el vacío del panel', () => {
    renderPanel({ chapters: [] });

    expect(
      screen.getByText(messages.writing.chapters.empty),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('list', {
        name: messages.writing.chapters.listLabel,
      }),
    ).toBeNull();
  });

  it('selecciona un capítulo al pulsarlo', async () => {
    const user = userEvent.setup();
    const { onSelect } = renderPanel();

    await user.click(chapterButton(chapterOne.title));

    expect(onSelect).toHaveBeenCalledWith(chapterOne.id);
  });

  it('crea un capítulo desde la acción del panel', async () => {
    const user = userEvent.setup();
    const { onCreate } = renderPanel();

    await user.click(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    );

    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('sube y baja solo donde hay vecino', async () => {
    const user = userEvent.setup();
    const { onMove } = renderPanel();

    expect(
      screen.getByRole('button', {
        name: messages.writing.chapters.moveUpNamed(chapterOne.title),
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', {
        name: messages.writing.chapters.moveDownNamed(chapterThree.title),
      }),
    ).toBeDisabled();

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapters.moveDownNamed(chapterOne.title),
      }),
    );
    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapters.moveUpNamed(chapterThree.title),
      }),
    );

    expect(onMove).toHaveBeenNthCalledWith(1, chapterOne.id, 'down');
    expect(onMove).toHaveBeenNthCalledWith(2, chapterThree.id, 'up');
  });

  it('con busy deshabilita todas las acciones y anuncia la lista ocupada', () => {
    renderPanel({ busy: true });

    expect(chapterList()).toHaveAttribute('aria-busy', 'true');
    expect(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    ).toBeDisabled();
    expect(chapterButton(chapterOne.title)).toBeDisabled();
    expect(
      screen.getByRole('button', {
        name: messages.writing.chapters.renameNamed(chapterOne.title),
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', {
        name: messages.writing.chapters.removeNamed(chapterOne.title),
      }),
    ).toBeDisabled();
  });
});

describe('diálogo de renombrar', () => {
  it('precarga el título actual y guarda el valor recortado', async () => {
    const user = userEvent.setup();
    const { onRename } = renderPanel();

    const dialog = await openRenameDialog(user);
    const input = within(dialog).getByLabelText(
      messages.writing.chapters.renameLabel,
    );

    expect(input).toHaveValue(chapterTwo.title);

    await user.clear(input);
    await user.type(input, '  Nuevo título  ');
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.renameSubmit,
      }),
    );

    expect(onRename).toHaveBeenCalledWith(chapterTwo.id, 'Nuevo título');
    expect(
      screen.queryByRole('dialog', {
        name: messages.writing.chapters.renameTitle,
      }),
    ).toBeNull();
  });

  it('envía con Enter', async () => {
    const user = userEvent.setup();
    const { onRename } = renderPanel();

    const dialog = await openRenameDialog(user);
    const input = within(dialog).getByLabelText(
      messages.writing.chapters.renameLabel,
    );

    await user.clear(input);
    await user.type(input, 'Título con Enter{Enter}');

    expect(onRename).toHaveBeenCalledWith(chapterTwo.id, 'Título con Enter');
  });

  it('rechaza un título vacío sin llamar a onRename', async () => {
    const user = userEvent.setup();
    const { onRename } = renderPanel();

    const dialog = await openRenameDialog(user);
    const input = within(dialog).getByLabelText(
      messages.writing.chapters.renameLabel,
    );

    await user.clear(input);
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.renameSubmit,
      }),
    );

    expect(onRename).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      messages.writing.chapters.renameRequired,
    );
  });

  it('rechaza un título por encima del máximo del contrato', async () => {
    const user = userEvent.setup();
    const { onRename } = renderPanel();

    const dialog = await openRenameDialog(user);
    const input = within(dialog).getByLabelText(
      messages.writing.chapters.renameLabel,
    );

    // `maxLength` frena al usuario, no a un valor pegado o programático.
    fireEvent.change(input, { target: { value: 'x'.repeat(161) } });
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.renameSubmit,
      }),
    );

    expect(onRename).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      messages.writing.chapters.renameTooLong('160'),
    );
  });

  it('cancelar cierra sin renombrar', async () => {
    const user = userEvent.setup();
    const { onRename } = renderPanel();

    const dialog = await openRenameDialog(user);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.cancel,
      }),
    );

    expect(onRename).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('dialog', {
        name: messages.writing.chapters.renameTitle,
      }),
    ).toBeNull();
  });
});

describe('diálogo de eliminar', () => {
  it('muestra el título del capítulo y cancela sin borrar', async () => {
    const user = userEvent.setup();
    const { onDelete } = renderPanel();

    const dialog = await openRemoveDialog(user);

    expect(
      within(dialog).getByText(
        messages.writing.chapters.removeDescription(chapterTwo.title),
      ),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.cancel,
      }),
    );

    expect(onDelete).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('dialog', {
        name: messages.writing.chapters.removeTitle,
      }),
    ).toBeNull();
  });

  it('confirmar elimina el capítulo elegido', async () => {
    const user = userEvent.setup();
    const { onDelete } = renderPanel();

    const dialog = await openRemoveDialog(user);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.removeSubmit,
      }),
    );

    expect(onDelete).toHaveBeenCalledWith(chapterTwo.id);
    expect(
      screen.queryByRole('dialog', {
        name: messages.writing.chapters.removeTitle,
      }),
    ).toBeNull();
  });
});

describe('diálogos bloqueados con busy', () => {
  it('el de renombrar no se cierra y deshabilita sus acciones', async () => {
    const user = userEvent.setup();
    const { rerenderPanel, onRename } = renderPanel();

    const dialog = await openRenameDialog(user);

    rerenderPanel({ busy: true });

    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(
      screen.getByRole('dialog', {
        name: messages.writing.chapters.renameTitle,
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.cancel,
      }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.renameSubmit,
      }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', {
        name: messages.components.dialog.close,
      }),
    ).toBeDisabled();
    expect(onRename).not.toHaveBeenCalled();
  });

  it('el de eliminar no se cierra y deshabilita sus acciones', async () => {
    const user = userEvent.setup();
    const { rerenderPanel, onDelete } = renderPanel();

    const dialog = await openRemoveDialog(user);

    rerenderPanel({ busy: true });

    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(
      screen.getByRole('dialog', {
        name: messages.writing.chapters.removeTitle,
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.cancel,
      }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.removeSubmit,
      }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', {
        name: messages.components.dialog.close,
      }),
    ).toBeDisabled();
    expect(onDelete).not.toHaveBeenCalled();
  });
});

describe('títulos al límite', () => {
  it('pinta el título máximo completo y lo acepta al renombrar', async () => {
    const longTitle = 'x'.repeat(WRITING_CHAPTER_TITLE_MAX_LENGTH);
    const longChapter = makeChapter({ id: 'cap-long', title: longTitle });
    const user = userEvent.setup();
    const { onRename } = renderPanel({
      chapters: [longChapter, chapterTwo],
      activeChapterId: longChapter.id,
    });

    expect(within(chapterList()).getByText(longTitle)).toBeInTheDocument();
    expect(within(chapterList()).getAllByRole('listitem')).toHaveLength(2);

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapters.renameNamed(longTitle),
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.writing.chapters.renameTitle,
    });
    const input = within(dialog).getByLabelText(
      messages.writing.chapters.renameLabel,
    );

    expect(input).toHaveValue(longTitle);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.renameSubmit,
      }),
    );

    expect(onRename).toHaveBeenCalledWith(longChapter.id, longTitle);
  });
});

describe('variante compacta', () => {
  it('pinta filas breves con título, palabras y activo, sin acciones', () => {
    renderPanel({ compact: true });

    const items = within(chapterList()).getAllByRole('listitem');

    expect(items).toHaveLength(3);

    const active = chapterButton(chapterTwo.title);

    expect(active).toHaveAttribute('aria-current', 'true');
    expect(active).toHaveTextContent('1 palabra');
    expect(chapterButton(chapterThree.title)).toHaveTextContent('12 palabras');
    expect(
      screen.queryByRole('button', {
        name: messages.writing.chapters.renameNamed(chapterTwo.title),
      }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: messages.writing.chapters.removeNamed(chapterTwo.title),
      }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: messages.writing.chapters.moveUpNamed(chapterTwo.title),
      }),
    ).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('selecciona y crea sin abrir diálogos', async () => {
    const user = userEvent.setup();
    const { onCreate, onSelect } = renderPanel({ compact: true });

    await user.click(chapterButton(chapterOne.title));
    await user.click(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    );

    expect(onSelect).toHaveBeenCalledWith(chapterOne.id);
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('con busy bloquea la lista y el alta', () => {
    renderPanel({ compact: true, busy: true });

    expect(chapterList()).toHaveAttribute('aria-busy', 'true');
    expect(chapterButton(chapterOne.title)).toBeDisabled();
    expect(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    ).toBeDisabled();
  });
});
