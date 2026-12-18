import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import { createFormatters } from '@/renderer/i18n/formats';
import { es as messages } from '@/renderer/messages/es';
import {
  WritingBooksPanel,
  type WritingBooksPanelProps,
} from '@/renderer/writing/writing-books-panel';
import {
  WRITING_BOOK_TITLE_MAX_LENGTH,
  type WritingBookSummary,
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

function makeBook(
  overrides: Partial<WritingBookSummary> = {},
): WritingBookSummary {
  return {
    id: 'book-1',
    worldId: WORLD_ID,
    title: 'Libro uno',
    description: '',
    orderIndex: 0,
    chapterCount: 0,
    wordCount: 0,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

const bookOne = makeBook({
  id: 'book-1',
  title: 'Libro uno',
  chapterCount: 2,
  wordCount: 120,
});
const bookTwo = makeBook({
  id: 'book-2',
  title: 'Libro dos',
  orderIndex: 1,
  chapterCount: 1,
  wordCount: 5,
});
const books = [bookOne, bookTwo];

function createHandlers() {
  return {
    onSelect: vi.fn(),
    onCreate: vi.fn(),
    onRename: vi.fn(),
  };
}

type PanelHandlers = ReturnType<typeof createHandlers>;

function panelElement(
  handlers: PanelHandlers,
  overrides: Partial<WritingBooksPanelProps>,
) {
  return (
    <I18nProvider locale="es">
      <WritingBooksPanel
        books={books}
        activeBookId={bookTwo.id}
        {...handlers}
        {...overrides}
      />
    </I18nProvider>
  );
}

function renderPanel(overrides: Partial<WritingBooksPanelProps> = {}) {
  const handlers = createHandlers();
  const view = render(panelElement(handlers, overrides));

  return {
    ...handlers,
    ...view,
    rerenderPanel(next: Partial<WritingBooksPanelProps>) {
      view.rerender(panelElement(handlers, { ...overrides, ...next }));
    },
  };
}

function bookList(): HTMLElement {
  return screen.getByRole('list', {
    name: messages.writing.books.listLabel,
  });
}

function bookButton(title: string): HTMLElement {
  return within(bookList()).getByRole('button', {
    name: new RegExp(`^${title}`),
  });
}

async function openRenameDialog(
  user: ReturnType<typeof userEvent.setup>,
  title = bookTwo.title,
): Promise<HTMLElement> {
  await user.click(
    screen.getByRole('button', {
      name: messages.writing.books.renameNamed(title),
    }),
  );

  return screen.getByRole('dialog', {
    name: messages.writing.books.renameTitle,
  });
}

describe('lista de libros', () => {
  it('pinta la lista con el recuento de capítulos y palabras', () => {
    renderPanel();

    const items = within(bookList()).getAllByRole('listitem');

    expect(items).toHaveLength(2);
    expect(bookButton(bookOne.title)).toHaveTextContent(
      '2 capítulos · 120 palabras',
    );
    expect(bookButton(bookTwo.title)).toHaveTextContent(
      '1 capítulo · 5 palabras',
    );
  });

  it('marca el libro activo con aria-current y no los demás', () => {
    renderPanel();

    expect(bookButton(bookTwo.title)).toHaveAttribute('aria-current', 'true');
    expect(bookButton(bookOne.title)).not.toHaveAttribute('aria-current');
  });

  it('sin libros muestra el vacío del panel', () => {
    renderPanel({ books: [] });

    expect(screen.getByText(messages.writing.books.empty)).toBeInTheDocument();
    expect(
      screen.queryByRole('list', {
        name: messages.writing.books.listLabel,
      }),
    ).toBeNull();
  });

  it('selecciona un libro al pulsarlo', async () => {
    const user = userEvent.setup();
    const { onSelect } = renderPanel();

    await user.click(bookButton(bookOne.title));

    expect(onSelect).toHaveBeenCalledWith(bookOne.id);
  });

  it('crea un libro desde la acción del panel', async () => {
    const user = userEvent.setup();
    const { onCreate } = renderPanel();

    await user.click(
      screen.getByRole('button', { name: messages.writing.books.create }),
    );

    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('con busy deshabilita todas las acciones y anuncia la lista ocupada', () => {
    renderPanel({ busy: true });

    expect(bookList()).toHaveAttribute('aria-busy', 'true');
    expect(
      screen.getByRole('button', { name: messages.writing.books.create }),
    ).toBeDisabled();
    expect(bookButton(bookOne.title)).toBeDisabled();
    expect(
      screen.getByRole('button', {
        name: messages.writing.books.renameNamed(bookOne.title),
      }),
    ).toBeDisabled();
  });
});

describe('diálogo de renombrar libro', () => {
  it('precarga el título actual y guarda el valor recortado', async () => {
    const user = userEvent.setup();
    const { onRename } = renderPanel();

    const dialog = await openRenameDialog(user);
    const input = within(dialog).getByLabelText(
      messages.writing.books.renameLabel,
    );

    expect(input).toHaveValue(bookTwo.title);

    await user.clear(input);
    await user.type(input, '  Nuevo título  ');
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.books.renameSubmit,
      }),
    );

    expect(onRename).toHaveBeenCalledWith(bookTwo.id, 'Nuevo título');
    expect(
      screen.queryByRole('dialog', {
        name: messages.writing.books.renameTitle,
      }),
    ).toBeNull();
  });

  it('envía con Enter', async () => {
    const user = userEvent.setup();
    const { onRename } = renderPanel();

    const dialog = await openRenameDialog(user);
    const input = within(dialog).getByLabelText(
      messages.writing.books.renameLabel,
    );

    await user.clear(input);
    await user.type(input, 'Título con Enter{Enter}');

    expect(onRename).toHaveBeenCalledWith(bookTwo.id, 'Título con Enter');
  });

  it('rechaza un título vacío sin llamar a onRename', async () => {
    const user = userEvent.setup();
    const { onRename } = renderPanel();

    const dialog = await openRenameDialog(user);
    const input = within(dialog).getByLabelText(
      messages.writing.books.renameLabel,
    );

    await user.clear(input);
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.books.renameSubmit,
      }),
    );

    expect(onRename).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      messages.writing.books.renameRequired,
    );
  });

  it('rechaza un título por encima del máximo del contrato', async () => {
    const user = userEvent.setup();
    const { onRename } = renderPanel();

    const dialog = await openRenameDialog(user);
    const input = within(dialog).getByLabelText(
      messages.writing.books.renameLabel,
    );

    // `maxLength` frena al usuario, no a un valor pegado o programático.
    fireEvent.change(input, {
      target: { value: 'x'.repeat(WRITING_BOOK_TITLE_MAX_LENGTH + 1) },
    });
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.books.renameSubmit,
      }),
    );

    expect(onRename).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      messages.writing.books.renameTooLong(
        createFormatters('es').formatNumber(WRITING_BOOK_TITLE_MAX_LENGTH),
      ),
    );
  });

  it('acepta un título en el máximo del contrato', async () => {
    const longTitle = 'x'.repeat(WRITING_BOOK_TITLE_MAX_LENGTH);
    const longBook = makeBook({ id: 'book-long', title: longTitle });
    const user = userEvent.setup();
    const { onRename } = renderPanel({
      books: [longBook, bookTwo],
      activeBookId: longBook.id,
    });

    expect(within(bookList()).getByText(longTitle)).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.books.renameNamed(longTitle),
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.writing.books.renameTitle,
    });

    expect(
      within(dialog).getByLabelText(messages.writing.books.renameLabel),
    ).toHaveValue(longTitle);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.books.renameSubmit,
      }),
    );

    expect(onRename).toHaveBeenCalledWith(longBook.id, longTitle);
  });

  it('cancelar cierra sin renombrar', async () => {
    const user = userEvent.setup();
    const { onRename } = renderPanel();

    const dialog = await openRenameDialog(user);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.books.cancel,
      }),
    );

    expect(onRename).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('dialog', {
        name: messages.writing.books.renameTitle,
      }),
    ).toBeNull();
  });

  it('con busy no se cierra y deshabilita sus acciones', async () => {
    const user = userEvent.setup();
    const { rerenderPanel, onRename } = renderPanel();

    const dialog = await openRenameDialog(user);

    rerenderPanel({ busy: true });

    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(
      screen.getByRole('dialog', {
        name: messages.writing.books.renameTitle,
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', {
        name: messages.writing.books.cancel,
      }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', {
        name: messages.writing.books.renameSubmit,
      }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', {
        name: messages.components.dialog.close,
      }),
    ).toBeDisabled();
    expect(onRename).not.toHaveBeenCalled();
  });
});
