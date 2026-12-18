import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { createFormatters } from '@/renderer/i18n/formats';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  WritingBrainstormPanel,
  type WritingBrainstormPanelProps,
} from '@/renderer/writing/writing-brainstorm-panel';
import { ipcErr, ipcOk, type IpcResult } from '@/shared/contracts/result';
import {
  WRITING_IDEA_TEXT_MAX_LENGTH,
  type WorldCraftWritingApi,
  type WritingIdea,
  type WritingIdeaCreateInput,
  type WritingIdeaListInput,
  type WritingIdeaRemoveResult,
  type WritingIdeaSetStatusInput,
  type WritingIdeaUpdateInput,
} from '@/shared/contracts/writing';

const ideas = messages.writing.ideas;
const formats = createFormatters('es');

const WORLD_A = '01900000-0000-7000-8000-000000000001';
const WORLD_B = '01900000-0000-7000-8000-000000000002';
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

function makeIdea(overrides: Partial<WritingIdea> = {}): WritingIdea {
  return {
    id: 'idea-1',
    worldId: WORLD_A,
    text: 'El farero esconde una carta en el muelle.',
    status: 'open',
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

/** Subconjunto de la API de escritura que consume el panel. */
type IdeasApi = Pick<
  WorldCraftWritingApi,
  'listIdeas' | 'createIdea' | 'updateIdea' | 'setIdeaStatus' | 'removeIdea'
>;

function installWritingApi(overrides: Partial<IdeasApi> = {}): IdeasApi {
  const writing: IdeasApi = {
    listIdeas: async () => ipcOk<readonly WritingIdea[]>([]),
    createIdea: async ({ worldId, text }: WritingIdeaCreateInput) =>
      ipcOk(makeIdea({ worldId, text })),
    updateIdea: async ({ ideaId, text }: WritingIdeaUpdateInput) =>
      ipcOk(makeIdea({ id: ideaId, text })),
    setIdeaStatus: async ({ ideaId, status }: WritingIdeaSetStatusInput) =>
      ipcOk(makeIdea({ id: ideaId, status })),
    removeIdea: async () => ipcOk<WritingIdeaRemoveResult>({ removed: true }),
    ...overrides,
  };

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { writing },
  });

  return writing;
}

function renderPanel(overrides: Partial<WritingBrainstormPanelProps> = {}) {
  const onNotify = vi.fn();
  const props: WritingBrainstormPanelProps = {
    worldId: WORLD_A,
    onNotify,
    ...overrides,
  };

  const element = (next: WritingBrainstormPanelProps) => (
    <I18nProvider locale="es">
      <WritingBrainstormPanel {...next} />
    </I18nProvider>
  );

  const view = render(element(props));

  const rerenderWith = (next: Partial<WritingBrainstormPanelProps>): void => {
    view.rerender(element({ ...props, ...next }));
  };

  return { ...view, rerenderWith, onNotify };
}

function composer(): HTMLElement {
  return screen.getByLabelText(ideas.compose.label);
}

function itemFor(text: string): HTMLElement {
  const item = screen.getByText(text).closest('li');

  if (item === null) {
    throw new Error(`No se encontró la fila de la idea «${text}».`);
  }

  return item;
}

describe('panel de lluvia de ideas', () => {
  it('carga y lista las ideas con texto, fecha y estado', async () => {
    const open = makeIdea({
      id: 'idea-open',
      text: 'Una escena junto al faro.',
    });
    const archived = makeIdea({
      id: 'idea-archived',
      text: 'Un nombre para la tormenta.',
      status: 'archived',
      updatedAt: BASE_TIME - DAY,
    });
    const listIdeas = vi.fn(async () => ipcOk([open, archived]));

    installWritingApi({ listIdeas });
    renderPanel();

    expect(screen.getByText(ideas.loading)).toBeInTheDocument();

    const list = await screen.findByRole('list', { name: ideas.listLabel });

    expect(listIdeas).toHaveBeenCalledWith({ worldId: WORLD_A });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText(open.text)).toBeInTheDocument();
    expect(screen.getByText(ideas.status.open)).toBeInTheDocument();
    expect(screen.getByText(ideas.status.archived)).toBeInTheDocument();
    expect(
      screen.getByText(formats.formatDateTime(open.updatedAt)),
    ).toHaveAttribute('datetime', new Date(open.updatedAt).toISOString());
    expect(
      screen.getByText(formats.plural(2, ideas.count)),
    ).toBeInTheDocument();
  });

  it('añade una idea con Enter sin recargar, limpia el campo y avisa', async () => {
    const user = userEvent.setup();
    const created = makeIdea({
      id: 'idea-new',
      text: 'El mapa se dibuja con marea baja.',
    });
    const listIdeas = vi.fn(async () => ipcOk<readonly WritingIdea[]>([]));
    const createIdea = vi.fn(async () => ipcOk(created));

    installWritingApi({ listIdeas, createIdea });

    const { onNotify } = renderPanel();

    await screen.findByText(ideas.emptyTitle);

    const area = composer();

    await user.type(area, 'El mapa se dibuja con marea baja.{Enter}');

    expect(createIdea).toHaveBeenCalledWith({
      worldId: WORLD_A,
      text: 'El mapa se dibuja con marea baja.',
    });
    expect(await screen.findByText(created.text)).toBeInTheDocument();
    expect(area).toHaveValue('');
    expect(onNotify).toHaveBeenCalledWith(ideas.compose.done);
    // La idea se antepone con la respuesta: no se vuelve a pedir la lista.
    expect(listIdeas).toHaveBeenCalledTimes(1);
  });

  it('valida el alta: vacío, limpia el error al escribir y respeta el máximo', async () => {
    const user = userEvent.setup();
    const createIdea = vi.fn(async ({ text }: WritingIdeaCreateInput) =>
      ipcOk(makeIdea({ text })),
    );

    installWritingApi({ createIdea });
    renderPanel();
    await screen.findByText(ideas.emptyTitle);

    await user.click(
      screen.getByRole('button', { name: ideas.compose.submit }),
    );

    expect(await screen.findByText(ideas.compose.required)).toBeInTheDocument();
    expect(createIdea).not.toHaveBeenCalled();

    const area = composer();

    expect(area).toHaveAttribute(
      'maxlength',
      String(WRITING_IDEA_TEXT_MAX_LENGTH),
    );

    await user.type(area, 'Una');
    expect(screen.queryByText(ideas.compose.required)).toBeNull();

    // `maxLength` frena el tecleo, pero un cambio programático puede superarlo:
    // el panel valida igualmente el límite antes de llamar a la API.
    fireEvent.change(area, {
      target: { value: 'x'.repeat(WRITING_IDEA_TEXT_MAX_LENGTH + 1) },
    });
    fireEvent.keyDown(area, { key: 'Enter' });

    expect(
      await screen.findByText(
        ideas.compose.tooLong(
          formats.formatNumber(WRITING_IDEA_TEXT_MAX_LENGTH),
        ),
      ),
    ).toBeInTheDocument();
    expect(createIdea).not.toHaveBeenCalled();
  });

  it('edita en línea con Enter y cancela con Escape', async () => {
    const user = userEvent.setup();
    const original = makeIdea({ id: 'idea-edit', text: 'Idea original.' });
    const updated = makeIdea({
      id: 'idea-edit',
      text: 'Idea corregida.',
      updatedAt: BASE_TIME + DAY,
    });
    const updateIdea = vi.fn(async () => ipcOk(updated));

    installWritingApi({ listIdeas: async () => ipcOk([original]), updateIdea });

    const { onNotify } = renderPanel();

    await screen.findByText(original.text);

    await user.click(
      within(itemFor(original.text)).getByRole('button', {
        name: /^Editar la idea/,
      }),
    );

    const input = screen.getByLabelText(ideas.edit.label);

    await user.clear(input);
    await user.type(input, 'Borrador descartado.');
    await user.keyboard('{Escape}');

    expect(screen.queryByLabelText(ideas.edit.label)).toBeNull();
    expect(screen.getByText(original.text)).toBeInTheDocument();
    expect(updateIdea).not.toHaveBeenCalled();

    await user.click(
      within(itemFor(original.text)).getByRole('button', {
        name: /^Editar la idea/,
      }),
    );

    const again = screen.getByLabelText(ideas.edit.label);

    await user.clear(again);
    await user.type(again, 'Idea corregida.{Enter}');

    expect(updateIdea).toHaveBeenCalledWith({
      worldId: WORLD_A,
      ideaId: original.id,
      text: 'Idea corregida.',
    });
    expect(await screen.findByText(updated.text)).toBeInTheDocument();
    expect(screen.queryByText(original.text)).toBeNull();
    expect(onNotify).toHaveBeenCalledWith(ideas.edit.done);
  });

  it('archiva sin ocultar la idea y la restaura después', async () => {
    const user = userEvent.setup();
    const open = makeIdea({ id: 'idea-status', text: 'Archivar tras usarla.' });
    const archived: WritingIdea = {
      ...open,
      status: 'archived',
      updatedAt: BASE_TIME + DAY,
    };
    const restored: WritingIdea = {
      ...open,
      status: 'open',
      updatedAt: BASE_TIME + 2 * DAY,
    };
    const setIdeaStatus = vi
      .fn()
      .mockResolvedValueOnce(ipcOk(archived))
      .mockResolvedValueOnce(ipcOk(restored));

    installWritingApi({ listIdeas: async () => ipcOk([open]), setIdeaStatus });

    const { onNotify } = renderPanel();

    await screen.findByText(open.text);

    await user.click(
      within(itemFor(open.text)).getByRole('button', {
        name: /^Archivar la idea/,
      }),
    );

    expect(setIdeaStatus).toHaveBeenCalledWith({
      worldId: WORLD_A,
      ideaId: open.id,
      status: 'archived',
    });
    expect(await screen.findByText(ideas.status.archived)).toBeInTheDocument();
    // La idea archivada sigue en la lista, no desaparece.
    expect(screen.getByText(open.text)).toBeInTheDocument();
    expect(onNotify).toHaveBeenCalledWith(ideas.archiveDone);

    await user.click(
      within(itemFor(open.text)).getByRole('button', {
        name: /^Restaurar la idea/,
      }),
    );

    expect(setIdeaStatus).toHaveBeenLastCalledWith({
      worldId: WORLD_A,
      ideaId: open.id,
      status: 'open',
    });
    await waitFor(() => {
      expect(screen.getByText(ideas.status.open)).toBeInTheDocument();
    });
    expect(onNotify).toHaveBeenCalledWith(ideas.restoreDone);
  });

  it('elimina solo tras confirmar en el diálogo', async () => {
    const user = userEvent.setup();
    const target = makeIdea({ id: 'idea-remove', text: 'Idea efímera.' });
    const removeIdea = vi.fn(async () =>
      ipcOk<WritingIdeaRemoveResult>({ removed: true }),
    );

    installWritingApi({
      listIdeas: async () => ipcOk([target]),
      removeIdea,
    });

    const { onNotify } = renderPanel();

    await screen.findByText(target.text);

    await user.click(
      within(itemFor(target.text)).getByRole('button', {
        name: /^Eliminar la idea/,
      }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: ideas.remove.title,
    });

    expect(
      within(dialog).getByText(ideas.remove.description(target.text)),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', { name: ideas.remove.cancel }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(removeIdea).not.toHaveBeenCalled();
    expect(screen.getByText(target.text)).toBeInTheDocument();

    await user.click(
      within(itemFor(target.text)).getByRole('button', {
        name: /^Eliminar la idea/,
      }),
    );

    const again = await screen.findByRole('dialog', {
      name: ideas.remove.title,
    });

    await user.click(
      within(again).getByRole('button', { name: ideas.remove.submit }),
    );

    expect(removeIdea).toHaveBeenCalledWith({
      worldId: WORLD_A,
      ideaId: target.id,
    });
    await waitFor(() => {
      expect(screen.queryByText(target.text)).toBeNull();
    });
    expect(screen.getByText(ideas.emptyTitle)).toBeInTheDocument();
    expect(onNotify).toHaveBeenCalledWith(ideas.remove.done);
  });

  it('un error al añadir conserva el texto y permite reintentar', async () => {
    const user = userEvent.setup();
    const created = makeIdea({
      id: 'idea-retry',
      text: 'Idea que falla una vez.',
    });
    const createIdea = vi
      .fn()
      .mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'))
      .mockResolvedValueOnce(ipcOk(created));

    installWritingApi({ createIdea });

    const { onNotify } = renderPanel();

    await screen.findByText(ideas.emptyTitle);

    const area = composer();

    await user.type(area, 'Idea que falla una vez.{Enter}');

    expect(await screen.findByText(ideas.compose.error)).toBeInTheDocument();
    expect(area).toHaveValue('Idea que falla una vez.');
    expect(onNotify).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', { name: ideas.compose.submit }),
    );

    expect(await screen.findByText(created.text)).toBeInTheDocument();
    expect(createIdea).toHaveBeenCalledTimes(2);
    expect(area).toHaveValue('');
    expect(onNotify).toHaveBeenCalledWith(ideas.compose.done);
  });

  it('dos envíos seguidos solo llaman una vez a la API', async () => {
    const user = userEvent.setup();
    const pending = deferred<IpcResult<WritingIdea>>();
    const createIdea = vi.fn(() => pending.promise);

    installWritingApi({ createIdea });
    renderPanel();
    await screen.findByText(ideas.emptyTitle);

    const area = composer();

    await user.type(area, 'Idea a medias.');

    // Dos Enter seguidos antes de que llegue la respuesta: la guardia
    // síncrona evita la segunda llamada aunque el estado aún no se haya pintado.
    fireEvent.keyDown(area, { key: 'Enter' });
    fireEvent.keyDown(area, { key: 'Enter' });

    expect(createIdea).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve(
        ipcOk(makeIdea({ id: 'idea-deferred', text: 'Idea a medias.' })),
      );
    });

    expect(await screen.findByText('Idea a medias.')).toBeInTheDocument();
  });

  it('al cambiar de mundo descarta la respuesta tardía y el borrador anterior', async () => {
    const user = userEvent.setup();
    const late = deferred<IpcResult<readonly WritingIdea[]>>();
    const ideaA = makeIdea({ id: 'idea-a', text: 'Idea del mundo A.' });
    const ideaB = makeIdea({
      id: 'idea-b',
      worldId: WORLD_B,
      text: 'Idea del mundo B.',
    });
    const listIdeas = vi.fn(({ worldId }: WritingIdeaListInput) =>
      worldId === WORLD_A
        ? late.promise
        : Promise.resolve(ipcOk<readonly WritingIdea[]>([ideaB])),
    );

    installWritingApi({ listIdeas });

    const { rerenderWith } = renderPanel({ worldId: WORLD_A });

    await waitFor(() => {
      expect(listIdeas).toHaveBeenCalledWith({ worldId: WORLD_A });
    });

    await user.type(composer(), 'Borrador del mundo A.');

    rerenderWith({ worldId: WORLD_B });

    expect(composer()).toHaveValue('');
    expect(await screen.findByText(ideaB.text)).toBeInTheDocument();
    expect(listIdeas).toHaveBeenCalledWith({ worldId: WORLD_B });

    await act(async () => {
      late.resolve(ipcOk([ideaA]));
    });

    expect(screen.queryByText(ideaA.text)).toBeNull();
  });

  it('renderiza muchas ideas con texto largo sin romperse', async () => {
    const many = Array.from({ length: 24 }, (_, index) =>
      makeIdea({
        id: `idea-${String(index).padStart(3, '0')}`,
        text: `Idea número ${index + 1}: ${'Una escena larga del manuscrito. '.repeat(12)}`,
        status: index % 3 === 0 ? 'archived' : 'open',
        updatedAt: BASE_TIME - index * DAY,
      }),
    );

    installWritingApi({ listIdeas: async () => ipcOk(many) });
    renderPanel();

    const list = await screen.findByRole('list', { name: ideas.listLabel });

    expect(within(list).getAllByRole('listitem')).toHaveLength(many.length);
    expect(
      screen.getByText(formats.plural(many.length, ideas.count)),
    ).toBeInTheDocument();
    expect(
      within(list).getAllByRole('button', { name: /^Editar la idea/ }),
    ).toHaveLength(many.length);
  });

  it('si falla la carga muestra la alerta y el reintento vuelve a pedir la lista', async () => {
    const user = userEvent.setup();
    const listIdeas = vi
      .fn()
      .mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'))
      .mockResolvedValueOnce(ipcOk([makeIdea({ text: 'Idea recuperada.' })]));

    installWritingApi({ listIdeas });
    renderPanel();

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(ideas.loadError);

    await user.click(within(alert).getByRole('button', { name: ideas.retry }));

    expect(await screen.findByText('Idea recuperada.')).toBeInTheDocument();
    expect(listIdeas).toHaveBeenCalledTimes(2);
  });

  it('edita en un área de texto multilínea y guarda los saltos de línea', async () => {
    const user = userEvent.setup();
    const original = makeIdea({
      id: 'idea-multiline',
      text: 'Primera línea.\nSegunda línea.',
    });
    const updateIdea = vi.fn(async ({ ideaId, text }: WritingIdeaUpdateInput) =>
      ipcOk(makeIdea({ id: ideaId, text, updatedAt: BASE_TIME + DAY })),
    );

    installWritingApi({ listIdeas: async () => ipcOk([original]), updateIdea });

    renderPanel();

    await screen.findByText('Primera línea. Segunda línea.');

    await user.click(
      within(itemFor('Primera línea. Segunda línea.')).getByRole('button', {
        name: /^Editar la idea/,
      }),
    );

    const editor = screen.getByLabelText(ideas.edit.label);

    // La edición es un área de texto: conserva el salto de línea existente.
    expect(editor.tagName).toBe('TEXTAREA');
    expect(editor).toHaveValue(original.text);

    await user.clear(editor);
    await user.type(editor, 'Línea uno.{Shift>}{Enter}{/Shift}Línea dos.');
    await user.keyboard('{Enter}');

    expect(updateIdea).toHaveBeenCalledWith({
      worldId: WORLD_A,
      ideaId: original.id,
      text: 'Línea uno.\nLínea dos.',
    });
    expect(
      await screen.findByText('Línea uno. Línea dos.'),
    ).toBeInTheDocument();
  });

  it('un error al guardar la edición muestra el error y conserva el texto', async () => {
    const user = userEvent.setup();
    const original = makeIdea({
      id: 'idea-edit-error',
      text: 'Texto original.',
    });
    const updateIdea = vi.fn(async () => ipcErr('INTERNAL_ERROR'));

    installWritingApi({ listIdeas: async () => ipcOk([original]), updateIdea });

    renderPanel();

    await screen.findByText(original.text);

    await user.click(
      within(itemFor(original.text)).getByRole('button', {
        name: /^Editar la idea/,
      }),
    );

    const editor = screen.getByLabelText(ideas.edit.label);

    await user.clear(editor);
    await user.type(editor, 'Texto sin guardar.');
    await user.keyboard('{Enter}');

    expect(await screen.findByText(ideas.edit.error)).toBeInTheDocument();
    expect(screen.getByLabelText(ideas.edit.label)).toHaveValue(
      'Texto sin guardar.',
    );
  });

  it('un error al eliminar mantiene el diálogo y conserva la idea', async () => {
    const user = userEvent.setup();
    const target = makeIdea({
      id: 'idea-remove-error',
      text: 'Idea que no se deja borrar.',
    });
    const removeIdea = vi.fn(async () => ipcErr('INTERNAL_ERROR'));

    installWritingApi({ listIdeas: async () => ipcOk([target]), removeIdea });

    const { onNotify } = renderPanel();

    await screen.findByText(target.text);

    await user.click(
      within(itemFor(target.text)).getByRole('button', {
        name: /^Eliminar la idea/,
      }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: ideas.remove.title,
    });

    await user.click(
      within(dialog).getByRole('button', { name: ideas.remove.submit }),
    );

    expect(
      await within(dialog).findByText(ideas.remove.error),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('dialog', { name: ideas.remove.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(target.text)).toBeInTheDocument();
    expect(onNotify).not.toHaveBeenCalled();

    // El diálogo sigue operable: se puede cerrar y reintentar más tarde.
    await user.click(
      within(dialog).getByRole('button', { name: ideas.remove.cancel }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('si la idea ya no existía, la quita igualmente sin fingir error', async () => {
    const user = userEvent.setup();
    const target = makeIdea({ id: 'idea-gone', text: 'Idea ya eliminada.' });
    const removeIdea = vi.fn(async () =>
      ipcOk<WritingIdeaRemoveResult>({ removed: false }),
    );

    installWritingApi({ listIdeas: async () => ipcOk([target]), removeIdea });

    const { onNotify } = renderPanel();

    await screen.findByText(target.text);

    await user.click(
      within(itemFor(target.text)).getByRole('button', {
        name: /^Eliminar la idea/,
      }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: ideas.remove.title,
    });

    await user.click(
      within(dialog).getByRole('button', { name: ideas.remove.submit }),
    );

    await waitFor(() => {
      expect(screen.queryByText(target.text)).toBeNull();
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(ideas.emptyTitle)).toBeInTheDocument();
    expect(onNotify).toHaveBeenCalledWith(ideas.remove.done);
  });

  it('si la idea desapareció al editar muestra el aviso y mantiene la edición', async () => {
    const user = userEvent.setup();
    const original = makeIdea({
      id: 'idea-missing-edit',
      text: 'Idea que ya no está.',
    });
    const updateIdea = vi.fn(async () => ipcOk(null));

    installWritingApi({ listIdeas: async () => ipcOk([original]), updateIdea });

    renderPanel();

    await screen.findByText(original.text);

    await user.click(
      within(itemFor(original.text)).getByRole('button', {
        name: /^Editar la idea/,
      }),
    );

    const editor = screen.getByLabelText(ideas.edit.label);

    await user.clear(editor);
    await user.type(editor, 'Texto nuevo.');
    await user.keyboard('{Enter}');

    expect(await screen.findByText(ideas.missing)).toBeInTheDocument();
    expect(screen.getByLabelText(ideas.edit.label)).toHaveValue('Texto nuevo.');
  });

  it('si la idea desapareció al archivar muestra el aviso y conserva la lista', async () => {
    const user = userEvent.setup();
    const target = makeIdea({
      id: 'idea-missing-status',
      text: 'Idea a archivar.',
    });
    const setIdeaStatus = vi.fn(async () => ipcOk(null));

    installWritingApi({
      listIdeas: async () => ipcOk([target]),
      setIdeaStatus,
    });

    renderPanel();

    await screen.findByText(target.text);

    await user.click(
      within(itemFor(target.text)).getByRole('button', {
        name: /^Archivar la idea/,
      }),
    );

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(ideas.missing);
    expect(screen.getByText(target.text)).toBeInTheDocument();
  });

  it('sin mundo no renderiza nada ni llama a la API', async () => {
    const listIdeas = vi.fn(async () => ipcOk<readonly WritingIdea[]>([]));

    installWritingApi({ listIdeas });

    const { container } = renderPanel({ worldId: null });

    expect(container).toBeEmptyDOMElement();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(listIdeas).not.toHaveBeenCalled();
  });

  it('una lectura tardía no pisa ni duplica la idea creada mientras tanto', async () => {
    const user = userEvent.setup();
    const late = deferred<IpcResult<readonly WritingIdea[]>>();
    const refresh = deferred<IpcResult<readonly WritingIdea[]>>();
    const existing = makeIdea({ id: 'idea-old', text: 'Idea vieja.' });
    const created = makeIdea({
      id: 'idea-new',
      text: 'Idea nueva.',
      updatedAt: BASE_TIME + DAY,
    });
    const listIdeas = vi
      .fn()
      .mockReturnValueOnce(late.promise)
      .mockReturnValueOnce(refresh.promise);
    const createIdea = vi.fn(async () => ipcOk(created));

    installWritingApi({ listIdeas, createIdea });

    const { onNotify } = renderPanel();

    await waitFor(() => {
      expect(listIdeas).toHaveBeenCalledTimes(1);
    });

    await user.type(composer(), 'Idea nueva.{Enter}');

    expect(await screen.findByText(created.text)).toBeInTheDocument();
    expect(onNotify).toHaveBeenCalledWith(ideas.compose.done);

    // La lectura invalidada por el alta llega tarde con la lista vieja.
    await act(async () => {
      late.resolve(ipcOk([existing]));
    });

    expect(screen.getAllByText(created.text)).toHaveLength(1);
    expect(screen.queryByText(existing.text)).toBeNull();

    // El refresco silencioso posterior reconcilia con la verdad del servidor.
    await waitFor(() => {
      expect(listIdeas).toHaveBeenCalledTimes(2);
    });
    await act(async () => {
      refresh.resolve(ipcOk([created, existing]));
    });

    expect(screen.getAllByText(created.text)).toHaveLength(1);
    expect(screen.getByText(existing.text)).toBeInTheDocument();
  });

  it('si la lista falló y el alta tiene éxito, la idea se hace visible y se refresca', async () => {
    const user = userEvent.setup();
    const created = makeIdea({
      id: 'idea-after-error',
      text: 'Idea tras el error.',
    });
    const listIdeas = vi
      .fn()
      .mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'))
      .mockResolvedValueOnce(ipcOk([created]));
    const createIdea = vi.fn(async () => ipcOk(created));

    installWritingApi({ listIdeas, createIdea });

    renderPanel();

    expect(await screen.findByText(ideas.loadError)).toBeInTheDocument();

    await user.type(composer(), 'Idea tras el error.{Enter}');

    expect(await screen.findByText(created.text)).toBeInTheDocument();
    expect(screen.queryByText(ideas.loadError)).toBeNull();

    await waitFor(() => {
      expect(listIdeas).toHaveBeenCalledTimes(2);
    });
    expect(screen.getAllByText(created.text)).toHaveLength(1);
  });

  it('no reemplaza una edición en curso al pulsar Editar en otra idea', async () => {
    const user = userEvent.setup();
    const first = makeIdea({ id: 'idea-first', text: 'Primera idea.' });
    const second = makeIdea({
      id: 'idea-second',
      text: 'Segunda idea.',
      updatedAt: BASE_TIME - DAY,
    });

    installWritingApi({ listIdeas: async () => ipcOk([first, second]) });

    renderPanel();

    await screen.findByText(first.text);

    await user.click(
      within(itemFor(first.text)).getByRole('button', {
        name: /^Editar la idea/,
      }),
    );

    const editor = screen.getByLabelText(ideas.edit.label);

    await user.clear(editor);
    await user.type(editor, 'Texto sin guardar.');

    const otherEdit = within(itemFor(second.text)).getByRole('button', {
      name: /^Editar la idea/,
    });

    expect(otherEdit).toBeDisabled();
    // Aunque el clic llegue al manejador, la edición abierta no se reemplaza.
    fireEvent.click(otherEdit);

    const editors = screen.getAllByLabelText(ideas.edit.label);

    expect(editors).toHaveLength(1);
    expect(editors[0]).toHaveValue('Texto sin guardar.');
    expect(screen.getByText(second.text)).toBeInTheDocument();
  });

  it('no tiene violaciones críticas ni serias de axe con ideas', async () => {
    installWritingApi({
      listIdeas: async () =>
        ipcOk([
          makeIdea({ id: 'idea-a', text: 'Una idea abierta.' }),
          makeIdea({
            id: 'idea-b',
            text: 'Una idea archivada.',
            status: 'archived',
            updatedAt: BASE_TIME - DAY,
          }),
        ]),
    });

    const { container } = renderPanel();

    await screen.findByText('Una idea abierta.');

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking, JSON.stringify(blocking)).toEqual([]);
  });

  it('no tiene violaciones críticas ni serias de axe con el diálogo de eliminar abierto', async () => {
    const user = userEvent.setup();

    installWritingApi({
      listIdeas: async () => ipcOk([makeIdea({ text: 'Idea a eliminar.' })]),
    });

    const { container } = renderPanel();

    await screen.findByText('Idea a eliminar.');
    await user.click(screen.getByRole('button', { name: /^Eliminar la idea/ }));
    await screen.findByRole('dialog', { name: ideas.remove.title });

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
