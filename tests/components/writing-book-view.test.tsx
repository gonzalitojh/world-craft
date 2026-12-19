import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  WritingBookView,
  type WritingBookViewProps,
} from '@/renderer/writing/writing-book-view';
import type {
  WritingBookSummary,
  WritingChapterSummary,
} from '@/shared/contracts/writing';

const BASE_TIME = 1_760_000_000_000;
const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const BOOK_ID = '01900000-0000-7000-8000-0000000000b1';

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
    id: BOOK_ID,
    worldId: WORLD_ID,
    title: 'Libro primero',
    description: 'La travesía del archipiélago.',
    orderIndex: 0,
    chapterCount: 0,
    wordCount: 0,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

function makeChapter(
  overrides: Partial<WritingChapterSummary> = {},
): WritingChapterSummary {
  return {
    id: 'cap-1',
    worldId: WORLD_ID,
    bookId: BOOK_ID,
    title: 'Capítulo uno',
    orderIndex: 0,
    wordCount: 0,
    textPreview: '',
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

const book = makeBook();
const chapterOne = makeChapter({
  id: 'cap-1',
  title: 'Capítulo uno',
  summary: 'La expedición zarpa de Punta Sal.',
  wordCount: 0,
});
const chapterTwo = makeChapter({
  id: 'cap-2',
  title: 'Capítulo dos',
  orderIndex: 1,
  wordCount: 13,
});
const chapters = [chapterOne, chapterTwo];

function createHandlers() {
  return {
    onOpenChapter: vi.fn(),
    onCreateChapter: vi.fn(),
    onRenameChapter: vi.fn(),
    onMoveChapter: vi.fn(),
    onDeleteChapter: vi.fn(),
  };
}

type BookViewHandlers = ReturnType<typeof createHandlers>;

function bookViewElement(
  handlers: BookViewHandlers,
  overrides: Partial<WritingBookViewProps>,
) {
  return (
    <I18nProvider locale="es">
      <WritingBookView
        book={book}
        chapters={chapters}
        {...handlers}
        {...overrides}
      />
    </I18nProvider>
  );
}

function renderBookView(overrides: Partial<WritingBookViewProps> = {}) {
  const handlers = createHandlers();
  const view = render(bookViewElement(handlers, overrides));

  return {
    ...handlers,
    ...view,
    rerenderBookView(next: Partial<WritingBookViewProps>) {
      view.rerender(bookViewElement(handlers, { ...overrides, ...next }));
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

describe('portada del libro', () => {
  it('muestra título, descripción y totales derivados de los capítulos', () => {
    renderBookView();

    expect(
      screen.getByRole('heading', { level: 3, name: book.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(book.description)).toBeInTheDocument();
    expect(screen.getByText('2 capítulos · 13 palabras')).toBeInTheDocument();
  });

  it('sin descripción muestra el vacío del resumen', () => {
    renderBookView({ book: makeBook({ description: '' }) });

    expect(
      screen.getByText(messages.writing.bookView.noDescription),
    ).toBeInTheDocument();
  });

  it('identifica cada capítulo por título, resumen breve y recuento', () => {
    renderBookView();

    expect(chapterButton(chapterOne.title)).toHaveTextContent(
      chapterOne.summary ?? '',
    );
    expect(chapterButton(chapterTwo.title)).toHaveTextContent('13 palabras');
    // Sin resumen no se pinta una línea vacía.
    expect(
      chapterButton(chapterTwo.title).querySelector(
        '.wc-writing-chapter__summary',
      ),
    ).toBeNull();
  });

  it('sin capítulos muestra el vacío y el total en cero', () => {
    renderBookView({ chapters: [] });

    expect(
      screen.getByText(messages.writing.chapters.empty),
    ).toBeInTheDocument();
    expect(screen.getByText('0 capítulos · 0 palabras')).toBeInTheDocument();
  });

  it('selecciona un capítulo y crea uno nuevo desde la portada', async () => {
    const user = userEvent.setup();
    const { onOpenChapter, onCreateChapter } = renderBookView();

    await user.click(chapterButton(chapterOne.title));
    await user.click(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    );

    expect(onOpenChapter).toHaveBeenCalledWith(chapterOne);
    expect(onCreateChapter).toHaveBeenCalledTimes(1);
  });

  it('gestiona un capítulo sin abrirlo', async () => {
    const user = userEvent.setup();
    const { onOpenChapter, onMoveChapter } = renderBookView();

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapters.moveDownNamed(chapterOne.title),
      }),
    );

    expect(onMoveChapter).toHaveBeenCalledWith(chapterOne.id, 'down');
    expect(onOpenChapter).not.toHaveBeenCalled();
  });

  it('con busy deshabilita las acciones y no crea capítulos', async () => {
    const user = userEvent.setup();
    const { onCreateChapter } = renderBookView({ busy: true });

    const create = screen.getByRole('button', {
      name: messages.writing.chapters.create,
    });

    expect(create).toBeDisabled();
    await user.click(create);
    expect(onCreateChapter).not.toHaveBeenCalled();
  });

  it('el botón Exportar abre el diálogo y Cancelar lo cierra', async () => {
    const user = userEvent.setup();
    renderBookView();

    await user.click(
      screen.getByRole('button', { name: messages.writing.export.action }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.writing.export.dialogTitle,
    });

    expect(
      within(dialog).getByRole('textbox', {
        name: messages.writing.export.nameLabel,
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', {
        name: messages.writing.export.submit,
      }),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.export.cancel,
      }),
    );

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('con busy, Exportar está deshabilitado', () => {
    renderBookView({ busy: true });

    expect(
      screen.getByRole('button', { name: messages.writing.export.action }),
    ).toBeDisabled();
  });
});
