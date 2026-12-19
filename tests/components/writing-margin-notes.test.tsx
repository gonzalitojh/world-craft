import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { createFormatters } from '@/renderer/i18n/formats';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  WritingMarginNotes,
  type WritingMarginNotesProps,
} from '@/renderer/writing/writing-margin-notes';
import { ipcErr, ipcOk } from '@/shared/contracts/result';
import {
  WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH,
  type WorldCraftWritingApi,
  type WritingMarginNote,
  type WritingMarginNoteCreateInput,
  type WritingMarginNoteRemoveResult,
  type WritingMarginNoteUpdateInput,
} from '@/shared/contracts/writing';

const notes = messages.writing.marginNotes;
const formats = createFormatters('es');

const WORLD_A = '01900000-0000-7000-8000-000000000001';
const CHAPTER_A = 'cap-1';
const BASE_TIME = 1_760_000_000_000;
const DAY = 86_400_000;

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

function makeNote(
  overrides: Partial<WritingMarginNote> = {},
): WritingMarginNote {
  return {
    id: 'note-1',
    text: 'Revisar la escena del faro.',
    resolved: false,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

/** Subconjunto de la API de escritura que consume el panel. */
type NotesApi = Pick<
  WorldCraftWritingApi,
  'createMarginNote' | 'updateMarginNote' | 'removeMarginNote'
>;

function installWritingApi(overrides: Partial<NotesApi> = {}): NotesApi {
  const writing: NotesApi = {
    createMarginNote: async ({ text }: WritingMarginNoteCreateInput) =>
      ipcOk(makeNote({ text })),
    updateMarginNote: async ({
      noteId,
      text,
      resolved,
    }: WritingMarginNoteUpdateInput) =>
      ipcOk(
        makeNote({
          id: noteId,
          ...(text === undefined ? {} : { text }),
          ...(resolved === undefined ? {} : { resolved }),
        }),
      ),
    removeMarginNote: async () =>
      ipcOk<WritingMarginNoteRemoveResult>({ removed: true }),
    ...overrides,
  };

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { writing },
  });

  return writing;
}

function renderPanel(overrides: Partial<WritingMarginNotesProps> = {}) {
  const onToggle = vi.fn();
  const onRetry = vi.fn();
  const onChanged = vi.fn();
  const props: WritingMarginNotesProps = {
    worldId: WORLD_A,
    chapterId: CHAPTER_A,
    open: true,
    onToggle,
    notes: [],
    status: 'ready',
    onRetry,
    onChanged,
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

  return { ...view, rerenderWith, onToggle, onRetry, onChanged };
}

function composer(): HTMLElement {
  return screen.getByRole('textbox', { name: notes.compose.label });
}

describe('notas al margen del capítulo', () => {
  it('lista las notas por fecha con las resueltas al final y su recuento', () => {
    const openNewest = makeNote({
      id: 'note-b',
      text: 'La marea cubre el muelle.',
      createdAt: BASE_TIME,
    });
    const openOldest = makeNote({
      id: 'note-c',
      text: 'Nombrar al farero.',
      createdAt: BASE_TIME - DAY,
    });
    const resolved = makeNote({
      id: 'note-a',
      text: 'Comprobar la cronología.',
      resolved: true,
      createdAt: BASE_TIME + DAY,
    });

    installWritingApi();
    renderPanel({ notes: [resolved, openOldest, openNewest] });

    const list = screen.getByRole('list', { name: notes.listLabel });
    const items = within(list).getAllByRole('listitem');

    // Pendientes primero (más recientes arriba) y la resuelta al final,
    // replicando el orden del servidor.
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent(openNewest.text);
    expect(items[1]).toHaveTextContent(openOldest.text);
    expect(items[2]).toHaveTextContent(resolved.text);
    expect(
      within(items[2] as HTMLElement).getByText(notes.resolved),
    ).toBeInTheDocument();
    expect(
      screen.getByText(formats.plural(3, notes.count)),
    ).toBeInTheDocument();
    expect(
      within(items[0] as HTMLElement).getByText(
        formats.formatDateTime(openNewest.createdAt),
      ),
    ).toHaveAttribute('datetime', new Date(openNewest.createdAt).toISOString());
  });

  it('sin notas muestra el estado vacío', () => {
    installWritingApi();
    renderPanel();

    expect(screen.getByText(notes.emptyTitle)).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('añade una nota con Enter, limpia el campo y avisa del cambio', async () => {
    const user = userEvent.setup();
    const createMarginNote = vi.fn(
      async ({ text }: WritingMarginNoteCreateInput) =>
        ipcOk(makeNote({ text })),
    );

    installWritingApi({ createMarginNote });

    const { onChanged } = renderPanel();
    const area = composer();

    expect(area).toHaveAttribute(
      'maxlength',
      String(WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH),
    );

    await user.type(area, 'Volver al faro en el capítulo tres.{Enter}');

    expect(createMarginNote).toHaveBeenCalledWith({
      worldId: WORLD_A,
      chapterId: CHAPTER_A,
      text: 'Volver al faro en el capítulo tres.',
    });
    expect(area).toHaveValue('');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('valida el alta vacía y conserva el texto si la API falla', async () => {
    const user = userEvent.setup();
    const createMarginNote = vi.fn(async () => ipcErr('INTERNAL_ERROR'));

    installWritingApi({ createMarginNote });

    const { onChanged } = renderPanel();

    await user.click(
      screen.getByRole('button', { name: notes.compose.submit }),
    );

    expect(screen.getByText(notes.compose.required)).toBeInTheDocument();
    expect(createMarginNote).not.toHaveBeenCalled();

    await user.type(composer(), 'Una duda');
    await user.click(
      screen.getByRole('button', { name: notes.compose.submit }),
    );

    expect(await screen.findByText(notes.compose.error)).toBeInTheDocument();
    expect(composer()).toHaveValue('Una duda');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('edita una nota en línea y conserva el texto si la API falla', async () => {
    const user = userEvent.setup();
    const note = makeNote();
    const updateMarginNote = vi
      .fn()
      .mockResolvedValueOnce(ipcErr<string>('INTERNAL_ERROR'))
      .mockImplementation(
        async ({ noteId, text }: WritingMarginNoteUpdateInput) =>
          ipcOk(makeNote({ id: noteId, text })),
      );

    installWritingApi({ updateMarginNote });

    const { onChanged } = renderPanel({ notes: [note] });

    await user.click(
      screen.getByRole('button', { name: notes.editNamed(note.text) }),
    );

    const area = screen.getByRole('textbox', { name: notes.edit.label });

    expect(area).toHaveValue(note.text);

    await user.clear(area);
    await user.type(area, 'Texto corregido{Enter}');

    expect(await screen.findByText(notes.edit.error)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: notes.edit.label })).toHaveValue(
      'Texto corregido',
    );
    expect(onChanged).not.toHaveBeenCalled();

    await user.type(
      screen.getByRole('textbox', { name: notes.edit.label }),
      '{Enter}',
    );

    await waitFor(() => {
      expect(updateMarginNote).toHaveBeenCalledWith({
        worldId: WORLD_A,
        chapterId: CHAPTER_A,
        noteId: note.id,
        text: 'Texto corregido',
      });
      expect(onChanged).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.queryByRole('textbox', { name: notes.edit.label }),
    ).toBeNull();
  });

  it('Cancela la edición con Escape sin guardar', async () => {
    const user = userEvent.setup();
    const note = makeNote();
    const updateMarginNote = vi.fn();

    installWritingApi({ updateMarginNote });
    renderPanel({ notes: [note] });

    await user.click(
      screen.getByRole('button', { name: notes.editNamed(note.text) }),
    );
    await user.type(
      screen.getByRole('textbox', { name: notes.edit.label }),
      ' algo{Escape}',
    );

    expect(
      screen.queryByRole('textbox', { name: notes.edit.label }),
    ).toBeNull();
    expect(updateMarginNote).not.toHaveBeenCalled();
  });

  it('marca una nota como resuelta y la reabre', async () => {
    const user = userEvent.setup();
    const note = makeNote();
    const resolved = { ...note, resolved: true };
    const updateMarginNote = vi.fn(async () => ipcOk(resolved));

    installWritingApi({ updateMarginNote });

    const { onChanged, rerenderWith } = renderPanel({ notes: [note] });

    await user.click(
      screen.getByRole('button', { name: notes.resolveNamed(note.text) }),
    );

    expect(updateMarginNote).toHaveBeenCalledWith({
      worldId: WORLD_A,
      chapterId: CHAPTER_A,
      noteId: note.id,
      resolved: true,
    });
    expect(onChanged).toHaveBeenCalledTimes(1);

    rerenderWith({ notes: [resolved] });

    expect(screen.getByText(notes.resolved)).toBeInTheDocument();

    updateMarginNote.mockResolvedValueOnce(ipcOk(note));

    await user.click(
      screen.getByRole('button', { name: notes.reopenNamed(note.text) }),
    );

    expect(updateMarginNote).toHaveBeenLastCalledWith({
      worldId: WORLD_A,
      chapterId: CHAPTER_A,
      noteId: note.id,
      resolved: false,
    });
  });

  it('elimina una nota solo tras confirmar en el diálogo', async () => {
    const user = userEvent.setup();
    const note = makeNote();
    const removeMarginNote = vi.fn(async () =>
      ipcOk<WritingMarginNoteRemoveResult>({ removed: true }),
    );

    installWritingApi({ removeMarginNote });

    const { onChanged } = renderPanel({ notes: [note] });

    await user.click(
      screen.getByRole('button', { name: notes.remove.named(note.text) }),
    );

    const dialog = screen.getByRole('dialog', { name: notes.remove.title });

    expect(
      within(dialog).getByText(notes.remove.description(note.text)),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', { name: notes.remove.cancel }),
    );

    expect(removeMarginNote).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', { name: notes.remove.named(note.text) }),
    );
    await user.click(
      within(
        screen.getByRole('dialog', { name: notes.remove.title }),
      ).getByRole('button', { name: notes.remove.submit }),
    );

    await waitFor(() => {
      expect(removeMarginNote).toHaveBeenCalledWith({
        worldId: WORLD_A,
        chapterId: CHAPTER_A,
        noteId: note.id,
      });
      expect(onChanged).toHaveBeenCalledTimes(1);
    });
  });

  it('un error al eliminar avisa dentro del diálogo sin cerrarlo', async () => {
    const user = userEvent.setup();
    const note = makeNote();

    installWritingApi({
      removeMarginNote: async () => ipcErr('INTERNAL_ERROR'),
    });
    renderPanel({ notes: [note] });

    await user.click(
      screen.getByRole('button', { name: notes.remove.named(note.text) }),
    );
    await user.click(screen.getByRole('button', { name: notes.remove.submit }));

    const dialog = screen.getByRole('dialog', { name: notes.remove.title });

    expect(
      await within(dialog).findByText(notes.remove.error),
    ).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
  });

  it('un error de lectura avisa y permite reintentar', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    installWritingApi();
    renderPanel({ status: 'error', onRetry });

    expect(screen.getByText(notes.loadError)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: notes.retry }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('plegar avisa a la página sin desmontar el contenido', async () => {
    const user = userEvent.setup();
    const note = makeNote();
    installWritingApi();

    const { onToggle, rerenderWith } = renderPanel({ notes: [note] });

    await user.click(screen.getByRole('button', { name: notes.collapse }));

    expect(onToggle).toHaveBeenCalledWith(false);

    rerenderWith({ open: false });

    const toggle = screen.getByRole('button', { name: notes.expand });

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute(
      'aria-controls',
      screen
        .getByRole('region', { name: notes.title })
        .querySelector('[hidden]')?.id,
    );
  });

  it('no tiene violaciones críticas de axe', async () => {
    installWritingApi();

    const { container } = renderPanel({
      notes: [
        makeNote(),
        makeNote({
          id: 'note-2',
          text: 'Una nota resuelta.',
          resolved: true,
          createdAt: BASE_TIME - DAY,
        }),
      ],
    });

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking, JSON.stringify(blocking)).toEqual([]);
  });
});
