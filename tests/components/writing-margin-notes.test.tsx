import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  WritingMarginNotes,
  type WritingMarginNotesProps,
} from '@/renderer/writing/writing-margin-notes';
import { ipcErr, ipcOk } from '@/shared/contracts/result';
import {
  WRITING_CHAPTER_NOTE_MAX_LENGTH,
  type WorldCraftWritingApi,
  type WritingChapterDetail,
  type WritingChapterNoteInput,
} from '@/shared/contracts/writing';

const noteText = messages.writing.marginNotes;

const WORLD_A = '01900000-0000-7000-8000-000000000001';
const BOOK_A = '01900000-0000-7000-8000-000000000002';
const CHAPTER_A = 'cap-1';
const BASE_TIME = 1_760_000_000_000;
const SAVED_NOTE = 'Revisar la escena del faro.';

function makeDetail(
  overrides: Partial<WritingChapterDetail> = {},
): WritingChapterDetail {
  return {
    id: CHAPTER_A,
    worldId: WORLD_A,
    bookId: BOOK_A,
    title: 'Capítulo uno',
    orderIndex: 0,
    wordCount: 0,
    textPreview: '',
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    document: null,
    text: '',
    ...overrides,
  };
}

/** Subconjunto de la API de escritura que consume la tarjeta. */
type NoteApi = Pick<WorldCraftWritingApi, 'setChapterNote'>;

function installWritingApi(overrides: Partial<NoteApi> = {}): NoteApi {
  const writing: NoteApi = {
    setChapterNote: async ({ chapterId, note }: WritingChapterNoteInput) =>
      ipcOk(makeDetail({ id: chapterId, authorNote: note })),
    ...overrides,
  };

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { writing },
  });

  return writing;
}

function renderCard(overrides: Partial<WritingMarginNotesProps> = {}) {
  const props: WritingMarginNotesProps = {
    worldId: WORLD_A,
    bookId: BOOK_A,
    chapterId: CHAPTER_A,
    note: null,
    open: true,
    onToggle: vi.fn(),
    ...overrides,
  };

  const element = (next: WritingMarginNotesProps) => (
    <I18nProvider locale="es">
      <WritingMarginNotes {...next} />
    </I18nProvider>
  );

  const view = render(element(props));

  const rerenderWith = (next: Partial<WritingMarginNotesProps>): void => {
    view.rerender(element({ ...props, ...next }));
  };

  return { ...view, rerenderWith };
}

function noteField(): HTMLElement {
  return screen.getByRole('textbox', { name: noteText.label });
}

/** Cuerpo que declara el botón de plegado con `aria-controls`. */
function controlledBody(button: HTMLElement): HTMLElement {
  const body = document.getElementById(
    button.getAttribute('aria-controls') ?? '',
  );

  if (body === null) {
    throw new Error('El botón de plegado no declara el cuerpo de la tarjeta.');
  }

  return body;
}

describe('nota del capítulo', () => {
  it('muestra la nota guardada en un único textarea acotado', () => {
    installWritingApi();
    const { container } = renderCard({ note: SAVED_NOTE });

    expect(noteField()).toHaveValue(SAVED_NOTE);
    expect(noteField()).toHaveAttribute(
      'maxlength',
      String(WRITING_CHAPTER_NOTE_MAX_LENGTH),
    );
    // El título de la tarjeta es el único encabezado: la etiqueta del
    // textarea queda oculta a la vista pero sigue nombrándolo.
    expect(
      screen.getAllByRole('heading', { name: noteText.title }),
    ).toHaveLength(1);
    // Sin pista del límite de caracteres: el acotado lo impone `maxlength`.
    expect(noteField()).not.toHaveAttribute('aria-describedby');
    expect(container.querySelector('.wc-field__hint')).toBeNull();
  });

  it('sin nota arranca vacío', () => {
    installWritingApi();
    renderCard();

    expect(noteField()).toHaveValue('');
  });

  it('guarda con debounce mientras se escribe', async () => {
    const setChapterNote = vi.fn(
      async ({ chapterId, note }: WritingChapterNoteInput) =>
        ipcOk(makeDetail({ id: chapterId, authorNote: note })),
    );
    const user = userEvent.setup();

    installWritingApi({ setChapterNote });
    renderCard();

    await user.type(noteField(), 'Apuntar el faro');

    await waitFor(
      () => {
        expect(setChapterNote).toHaveBeenCalledWith({
          worldId: WORLD_A,
          bookId: BOOK_A,
          chapterId: CHAPTER_A,
          note: 'Apuntar el faro',
        });
      },
      { timeout: 3_000 },
    );
    // El estado confirmado se anuncia como texto accesible, no solo icono.
    expect(await screen.findByRole('status')).toHaveTextContent(noteText.saved);
  });

  it('desenfocar fuerza el guardado pendiente sin esperar al debounce', async () => {
    vi.useFakeTimers();

    try {
      const setChapterNote = vi.fn(
        async ({ chapterId, note }: WritingChapterNoteInput) =>
          ipcOk(makeDetail({ id: chapterId, authorNote: note })),
      );

      installWritingApi({ setChapterNote });
      renderCard();

      // Sin userEvent: con temporizadores falsos sus esperas internas no
      // avanzan y el cambio se dispara igual por el evento nativo de React.
      fireEvent.change(noteField(), { target: { value: 'Hola' } });

      // El debounce aún no ha vencido: nada se ha guardado.
      expect(setChapterNote).not.toHaveBeenCalled();

      fireEvent.focusOut(noteField());

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(setChapterNote).toHaveBeenCalledWith({
        worldId: WORLD_A,
        bookId: BOOK_A,
        chapterId: CHAPTER_A,
        note: 'Hola',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('un error conserva el texto y permite reintentar', async () => {
    const setChapterNote = vi
      .fn()
      .mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'))
      .mockImplementation(
        async ({ chapterId, note }: WritingChapterNoteInput) =>
          ipcOk(makeDetail({ id: chapterId, authorNote: note })),
      );
    const user = userEvent.setup();

    installWritingApi({ setChapterNote });
    renderCard();

    await user.type(noteField(), 'Una duda');

    expect(await screen.findByText(noteText.error)).toBeInTheDocument();
    // El fallo lo anuncia el mensaje del campo, no el indicador de estado.
    expect(screen.getByRole('alert')).toHaveTextContent(noteText.error);
    expect(screen.queryByRole('status')).toBeNull();
    expect(noteField()).toHaveValue('Una duda');

    await user.click(screen.getByRole('button', { name: noteText.retry }));

    await waitFor(
      () => {
        expect(setChapterNote).toHaveBeenCalledTimes(2);
      },
      { timeout: 3_000 },
    );
    expect(await screen.findByText(noteText.saved)).toBeInTheDocument();
  });

  it('vaciar la nota guarda null', async () => {
    const setChapterNote = vi.fn(
      async ({ chapterId, note }: WritingChapterNoteInput) =>
        ipcOk(makeDetail({ id: chapterId, authorNote: note })),
    );
    const user = userEvent.setup();

    installWritingApi({ setChapterNote });
    renderCard({ note: SAVED_NOTE });

    await user.clear(noteField());
    fireEvent.focusOut(noteField());

    await waitFor(() => {
      expect(setChapterNote).toHaveBeenCalledWith({
        worldId: WORLD_A,
        bookId: BOOK_A,
        chapterId: CHAPTER_A,
        note: null,
      });
    });
  });

  it('no repite el guardado si el texto vuelve al valor guardado', async () => {
    const setChapterNote = vi.fn();
    const user = userEvent.setup();

    installWritingApi({ setChapterNote });
    renderCard({ note: SAVED_NOTE });

    await user.type(noteField(), ' más');
    await user.type(
      noteField(),
      '{Backspace}{Backspace}{Backspace}{Backspace}',
    );
    fireEvent.focusOut(noteField());

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(setChapterNote).not.toHaveBeenCalled();
  });

  it('al desmontar guarda lo pendiente', async () => {
    const setChapterNote = vi.fn(
      async ({ chapterId, note }: WritingChapterNoteInput) =>
        ipcOk(makeDetail({ id: chapterId, authorNote: note })),
    );
    const user = userEvent.setup();

    installWritingApi({ setChapterNote });

    const view = renderCard();

    await user.type(noteField(), 'Sin esperar');
    view.unmount();

    await waitFor(() => {
      expect(setChapterNote).toHaveBeenCalledWith(
        expect.objectContaining({ chapterId: CHAPTER_A, note: 'Sin esperar' }),
      );
    });
  });

  it('el botón de la cabecera pliega el cuerpo y anuncia el estado', async () => {
    installWritingApi();
    const onToggle = vi.fn();
    const user = userEvent.setup();

    renderCard({ onToggle });

    const collapse = screen.getByRole('button', {
      name: messages.writing.support.collapse,
    });
    const body = controlledBody(collapse);

    expect(collapse.closest('section')).toHaveAttribute('data-open', 'true');
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(body).toHaveClass('wc-writing-margin-notes__body');
    expect(body).not.toHaveAttribute('hidden');

    await user.click(collapse);

    expect(onToggle).toHaveBeenCalledWith(false);
    // El control no se desmonta al plegar: el foco permanece en el botón.
    expect(collapse).toHaveFocus();
  });

  it('plegada oculta el cuerpo sin desmontar el textarea ni perder su texto', async () => {
    installWritingApi();
    const onToggle = vi.fn();
    const user = userEvent.setup();

    const { rerenderWith } = renderCard({
      note: SAVED_NOTE,
      open: false,
      onToggle,
    });

    const expand = screen.getByRole('button', {
      name: messages.writing.support.expand,
    });
    const body = controlledBody(expand);
    const section = expand.closest('section');

    expect(section).toHaveAttribute('data-open', 'false');
    // Plegada no queda título ni indicador de guardado: solo el botón, que
    // tampoco referencia un id inexistente con `aria-labelledby`.
    expect(section).not.toHaveAttribute('aria-labelledby');
    expect(screen.queryByRole('heading', { name: noteText.title })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(body).toHaveAttribute('hidden');
    // El cuerpo se oculta, no se desmonta: el campo sigue en el DOM con su
    // texto aunque deje de ser accesible.
    expect(screen.queryByRole('textbox', { name: noteText.label })).toBeNull();
    expect(
      screen.getByRole('textbox', { hidden: true, name: noteText.label }),
    ).toHaveValue(SAVED_NOTE);

    await user.click(expand);

    expect(onToggle).toHaveBeenCalledWith(true);
    expect(expand).toHaveFocus();

    rerenderWith({ open: true });

    expect(body).not.toHaveAttribute('hidden');
    expect(screen.getByRole('textbox', { name: noteText.label })).toHaveValue(
      SAVED_NOTE,
    );
  });

  it('plegar retira el indicador de guardado sin perder el texto', async () => {
    const setChapterNote = vi.fn(
      async ({ chapterId, note }: WritingChapterNoteInput) =>
        ipcOk(makeDetail({ id: chapterId, authorNote: note })),
    );
    const user = userEvent.setup();

    installWritingApi({ setChapterNote });
    const { rerenderWith } = renderCard();

    await user.type(noteField(), 'Pendiente de plegar');

    // El estado confirmado se anuncia mientras la tarjeta está desplegada.
    expect(await screen.findByRole('status')).toHaveTextContent(noteText.saved);

    rerenderWith({ open: false });

    // Plegada, la cabecera solo pinta el botón: ni título ni estado.
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('heading', { name: noteText.title })).toBeNull();
    expect(
      screen.getByRole('textbox', { hidden: true, name: noteText.label }),
    ).toHaveValue('Pendiente de plegar');
  });

  it('plegar no pierde el texto pendiente y lo guarda', async () => {
    const setChapterNote = vi.fn(
      async ({ chapterId, note }: WritingChapterNoteInput) =>
        ipcOk(makeDetail({ id: chapterId, authorNote: note })),
    );
    const user = userEvent.setup();

    installWritingApi({ setChapterNote });
    const { rerenderWith } = renderCard();

    await user.type(noteField(), 'Sin esperar');

    // Se pliega antes de que venza el debounce: el texto sigue pendiente y el
    // cuerpo oculto conserva la cola de guardado.
    rerenderWith({ open: false });

    await waitFor(
      () => {
        expect(setChapterNote).toHaveBeenCalledWith({
          worldId: WORLD_A,
          bookId: BOOK_A,
          chapterId: CHAPTER_A,
          note: 'Sin esperar',
        });
      },
      { timeout: 3_000 },
    );
  });

  it.each([true, false])(
    'no tiene violaciones críticas de axe (open: %s)',
    async (open) => {
      installWritingApi();

      const { container } = renderCard({ note: SAVED_NOTE, open });

      const results = await axeCore.run(container, {
        rules: { 'color-contrast': { enabled: false } },
      });
      const blocking = results.violations.filter(
        (violation) =>
          violation.impact === 'critical' || violation.impact === 'serious',
      );

      expect(blocking, JSON.stringify(blocking)).toEqual([]);
    },
  );
});
