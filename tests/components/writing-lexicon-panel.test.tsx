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
  WritingLexiconPanel,
  type WritingLexiconPanelProps,
} from '@/renderer/writing/writing-lexicon-panel';
import { ipcErr, ipcOk, type IpcResult } from '@/shared/contracts/result';
import {
  WRITING_LEXICON_CATEGORY_DEFAULT,
  WRITING_LEXICON_TERM_MAX_LENGTH,
  WRITING_LEXICON_TERMS_MAX_PER_WORLD,
  type WorldCraftWritingApi,
  type WritingLexiconCreateInput,
  type WritingLexiconEntry,
  type WritingLexiconRemoveResult,
  type WritingLexiconUpdateInput,
} from '@/shared/contracts/writing';

// El límite real son 5.000 entradas y pintarlas todas en jsdom agota el tiempo
// de la prueba: se rebaja solo esta constante en este archivo para ejercitar la
// guarda del límite con entradas reales y un render rápido.
vi.mock('@/shared/contracts/writing', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/shared/contracts/writing')>();

  return { ...actual, WRITING_LEXICON_TERMS_MAX_PER_WORLD: 3 };
});

const lexicon = messages.writing.lexicon;
const formats = createFormatters('es');

const WORLD_A = '01900000-0000-7000-8000-000000000001';
const BASE_TIME = 1_760_000_000_000;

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

function makeEntry(
  overrides: Partial<WritingLexiconEntry> = {},
): WritingLexiconEntry {
  return {
    id: 'lex-1',
    term: 'Mara',
    category: 'proper-noun',
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

/** Subconjunto de la API de escritura que consume el panel. */
type LexiconApi = Pick<
  WorldCraftWritingApi,
  | 'listLexicon'
  | 'createLexiconEntry'
  | 'updateLexiconEntry'
  | 'removeLexiconEntry'
>;

function installWritingApi(overrides: Partial<LexiconApi> = {}): LexiconApi {
  const writing: LexiconApi = {
    listLexicon: async () => ipcOk<readonly WritingLexiconEntry[]>([]),
    createLexiconEntry: async ({ term, category }: WritingLexiconCreateInput) =>
      ipcOk(
        makeEntry({
          term,
          ...(category === undefined ? {} : { category }),
        }),
      ),
    updateLexiconEntry: async ({
      entryId,
      term,
      category,
    }: WritingLexiconUpdateInput) =>
      ipcOk(
        makeEntry({
          id: entryId,
          ...(term === undefined ? {} : { term }),
          ...(category === undefined ? {} : { category }),
        }),
      ),
    removeLexiconEntry: async () =>
      ipcOk<WritingLexiconRemoveResult>({ removed: true }),
    ...overrides,
  };

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { writing },
  });

  return writing;
}

function renderPanel(overrides: Partial<WritingLexiconPanelProps> = {}) {
  const onToggle = vi.fn();
  const props: WritingLexiconPanelProps = {
    worldId: WORLD_A,
    open: true,
    onToggle,
    ...overrides,
  };

  const element = (next: WritingLexiconPanelProps) => (
    <I18nProvider locale="es">
      <WritingLexiconPanel {...next} />
    </I18nProvider>
  );

  const view = render(element(props));

  const rerenderWith = (next: Partial<WritingLexiconPanelProps>): void => {
    view.rerender(element({ ...props, ...next }));
  };

  return { ...view, rerenderWith, onToggle };
}

function composer(): HTMLElement {
  return screen.getByRole('textbox', { name: lexicon.compose.label });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

describe('léxico del mundo', () => {
  it('arranca plegado y carga el léxico al desplegarlo', async () => {
    const user = userEvent.setup();
    const entry = makeEntry({ term: 'Mara' });
    const listLexicon = vi.fn(async () =>
      ipcOk<readonly WritingLexiconEntry[]>([entry]),
    );

    installWritingApi({ listLexicon });

    const { rerenderWith, onToggle } = renderPanel({ open: false });

    // Plegado no pide nada y el cuerpo queda oculto.
    expect(listLexicon).not.toHaveBeenCalled();

    const expand = screen.getByRole('button', { name: lexicon.expand });

    expect(expand).toHaveAttribute('aria-expanded', 'false');
    // Solo-icono: el nombre accesible lo aporta aria-label y el chevron vive
    // en un contenedor decorativo.
    expect(expand.textContent).toBe('');
    expect(expand.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
    expect(
      document.getElementById(expand.getAttribute('aria-controls') ?? ''),
    ).toHaveAttribute('hidden');

    await user.click(expand);

    expect(onToggle).toHaveBeenCalledWith(true);

    rerenderWith({ open: true });

    expect(await screen.findByText(entry.term)).toBeInTheDocument();

    const collapse = screen.getByRole('button', { name: lexicon.collapse });

    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(collapse.textContent).toBe('');
    expect(collapse.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
    expect(listLexicon).toHaveBeenCalledTimes(1);
    expect(listLexicon).toHaveBeenCalledWith({ worldId: WORLD_A });
  });

  it('agrupa por categoría en el orden del contrato con el término literal', async () => {
    const entries = [
      makeEntry({
        id: 'lex-4',
        term: 'Cántico de la marea',
        category: 'other',
      }),
      makeEntry({ id: 'lex-3', term: 'Éter', category: 'term' }),
      makeEntry({ id: 'lex-2', term: 'Aurelia', category: 'place' }),
      makeEntry({ id: 'lex-1', term: 'Mara', category: 'proper-noun' }),
    ];

    installWritingApi({ listLexicon: async () => ipcOk(entries) });
    renderPanel();

    expect(await screen.findByText('Mara')).toBeInTheDocument();

    // Orden del contrato: nombre propio, lugar, término y otro.
    expect(
      screen
        .getAllByRole('heading', { level: 4 })
        .map((heading) => heading.textContent),
    ).toEqual([
      lexicon.categories['proper-noun'],
      lexicon.categories.place,
      lexicon.categories.term,
      lexicon.categories.other,
    ]);

    // El término se pinta tal cual: acentos y mayúsculas intactos.
    expect(screen.getByText('Éter')).toBeInTheDocument();
    expect(screen.getByText('Cántico de la marea')).toBeInTheDocument();

    const mara = screen.getByText('Mara').closest('li');

    expect(mara).not.toBeNull();
    expect(
      within(mara as HTMLElement).getByText(lexicon.categories['proper-noun']),
    ).toBeInTheDocument();
    expect(
      screen.getByText(formats.plural(entries.length, lexicon.count)),
    ).toBeInTheDocument();
  });

  it('sin términos muestra el estado vacío', async () => {
    installWritingApi({ listLexicon: async () => ipcOk([]) });
    renderPanel();

    expect(await screen.findByText(lexicon.emptyTitle)).toBeInTheDocument();
    expect(screen.getByText(lexicon.emptyDescription)).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('un error de lectura avisa y el reintento recupera la lista', async () => {
    const user = userEvent.setup();
    let failing = true;
    const entry = makeEntry({ term: 'Mara' });
    const listLexicon = vi.fn(async () =>
      failing
        ? ipcErr('INTERNAL_ERROR')
        : ipcOk<readonly WritingLexiconEntry[]>([entry]),
    );

    installWritingApi({ listLexicon });
    renderPanel();

    expect(await screen.findByText(lexicon.loadError)).toBeInTheDocument();

    failing = false;

    await user.click(screen.getByRole('button', { name: lexicon.retry }));

    expect(await screen.findByText(entry.term)).toBeInTheDocument();
    expect(listLexicon).toHaveBeenCalledTimes(2);
  });

  it('añade un término con Enter, normaliza, limpia el campo y recarga', async () => {
    const user = userEvent.setup();
    const listLexicon = vi.fn(async () => ipcOk([]));
    const createLexiconEntry = vi.fn(
      async ({ term, category }: WritingLexiconCreateInput) =>
        ipcOk(makeEntry({ term, category: category ?? 'other' })),
    );

    installWritingApi({ listLexicon, createLexiconEntry });
    renderPanel();

    await screen.findByText(lexicon.emptyTitle);

    const field = composer();

    await user.type(field, '  Mara   del   Sur  {Enter}');

    await waitFor(() => {
      expect(createLexiconEntry).toHaveBeenCalledWith({
        worldId: WORLD_A,
        term: 'Mara del Sur',
        category: WRITING_LEXICON_CATEGORY_DEFAULT,
      });
    });
    expect(field).toHaveValue('');
    await waitFor(() => {
      expect(listLexicon).toHaveBeenCalledTimes(2);
    });
  });

  it('añade con la categoría elegida en el selector', async () => {
    const user = userEvent.setup();
    const createLexiconEntry = vi.fn(
      async ({ term, category }: WritingLexiconCreateInput) =>
        ipcOk(makeEntry({ term, category: category ?? 'other' })),
    );

    installWritingApi({ createLexiconEntry });
    renderPanel();

    await user.selectOptions(
      screen.getByRole('combobox', { name: lexicon.compose.categoryLabel }),
      'place',
    );
    await user.type(composer(), 'Aurelia{Enter}');

    await waitFor(() => {
      expect(createLexiconEntry).toHaveBeenCalledWith({
        worldId: WORLD_A,
        term: 'Aurelia',
        category: 'place',
      });
    });
  });

  it('el alta vacía avisa y no llama a la API', async () => {
    const user = userEvent.setup();
    const createLexiconEntry = vi.fn();

    installWritingApi({ createLexiconEntry });
    renderPanel();

    await user.click(
      screen.getByRole('button', { name: lexicon.compose.submit }),
    );

    expect(screen.getByText(lexicon.compose.required)).toBeInTheDocument();
    expect(createLexiconEntry).not.toHaveBeenCalled();
  });

  it('un duplicado exacto no llama a la API, pero otro de distinta caja sí', async () => {
    const user = userEvent.setup();
    const createLexiconEntry = vi.fn(
      async ({ term, category }: WritingLexiconCreateInput) =>
        ipcOk(makeEntry({ term, category: category ?? 'other' })),
    );

    installWritingApi({
      listLexicon: async () => ipcOk([makeEntry({ term: 'Mara' })]),
      createLexiconEntry,
    });
    renderPanel();

    await screen.findByText('Mara');

    const field = composer();

    await user.type(field, 'Mara{Enter}');

    expect(
      await screen.findByText(lexicon.compose.duplicate),
    ).toBeInTheDocument();
    expect(createLexiconEntry).not.toHaveBeenCalled();

    // «Mara» y «mara» son términos distintos: no hay duplicado.
    await user.clear(field);
    await user.type(field, 'mara{Enter}');

    await waitFor(() => {
      expect(createLexiconEntry).toHaveBeenCalledWith({
        worldId: WORLD_A,
        term: 'mara',
        category: WRITING_LEXICON_CATEGORY_DEFAULT,
      });
    });
  });

  it('en el límite de términos avisa y no llama a la API', async () => {
    const user = userEvent.setup();
    const createLexiconEntry = vi.fn();
    const entries = Array.from(
      { length: WRITING_LEXICON_TERMS_MAX_PER_WORLD },
      (_, index) => makeEntry({ id: `lex-${index}`, term: `Término ${index}` }),
    );

    installWritingApi({
      listLexicon: async () => ipcOk(entries),
      createLexiconEntry,
    });
    renderPanel();

    await screen.findByText(formats.plural(entries.length, lexicon.count));

    await user.type(composer(), 'Mara{Enter}');

    expect(await screen.findByText(lexicon.compose.limit)).toBeInTheDocument();
    expect(createLexiconEntry).not.toHaveBeenCalled();
  });

  it('un error de IPC en el alta avisa y conserva el texto', async () => {
    const user = userEvent.setup();

    installWritingApi({
      createLexiconEntry: async () => ipcErr('INTERNAL_ERROR'),
    });
    renderPanel();

    const field = composer();

    await user.type(field, 'Aurelia{Enter}');

    expect(await screen.findByText(lexicon.compose.error)).toBeInTheDocument();
    expect(field).toHaveValue('Aurelia');
  });

  it('edita el término en línea, envía solo el cambio y recarga', async () => {
    const user = userEvent.setup();
    const entry = makeEntry({ term: 'Mara' });
    const listLexicon = vi.fn(async () => ipcOk([entry]));
    const updateLexiconEntry = vi.fn(
      async ({ entryId, term }: WritingLexiconUpdateInput) =>
        ipcOk(makeEntry({ id: entryId, term: term ?? entry.term })),
    );

    installWritingApi({ listLexicon, updateLexiconEntry });
    renderPanel();

    await screen.findByText('Mara');
    await user.click(
      screen.getByRole('button', { name: lexicon.editNamed('Mara') }),
    );

    const field = screen.getByRole('textbox', { name: lexicon.edit.label });

    expect(field).toHaveValue('Mara');

    const item = field.closest('li') as HTMLElement;

    expect(
      within(item).getByRole('combobox', { name: lexicon.edit.categoryLabel }),
    ).toHaveValue('proper-noun');

    await user.clear(field);
    await user.type(field, 'Mara del Sur{Enter}');

    await waitFor(() => {
      expect(updateLexiconEntry).toHaveBeenCalledWith({
        worldId: WORLD_A,
        entryId: entry.id,
        term: 'Mara del Sur',
      });
    });
    await waitFor(() => {
      expect(listLexicon).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.queryByRole('textbox', { name: lexicon.edit.label }),
    ).toBeNull();
  });

  it('cambiar la categoría envía solo la categoría', async () => {
    const user = userEvent.setup();
    const entry = makeEntry({ term: 'Mara', category: 'proper-noun' });
    const updateLexiconEntry = vi.fn(
      async ({ entryId, category }: WritingLexiconUpdateInput) =>
        ipcOk(makeEntry({ id: entryId, category: category ?? entry.category })),
    );

    installWritingApi({
      listLexicon: async () => ipcOk([entry]),
      updateLexiconEntry,
    });
    renderPanel();

    await screen.findByText('Mara');
    await user.click(
      screen.getByRole('button', { name: lexicon.editNamed('Mara') }),
    );

    const item = screen
      .getByRole('textbox', { name: lexicon.edit.label })
      .closest('li') as HTMLElement;

    await user.selectOptions(
      within(item).getByRole('combobox', { name: lexicon.edit.categoryLabel }),
      'place',
    );
    await user.click(
      within(item).getByRole('button', { name: lexicon.edit.save }),
    );

    await waitFor(() => {
      expect(updateLexiconEntry).toHaveBeenCalledWith({
        worldId: WORLD_A,
        entryId: entry.id,
        category: 'place',
      });
    });
  });

  it('guardar sin cambios cierra el editor sin llamar a la API', async () => {
    const user = userEvent.setup();
    const updateLexiconEntry = vi.fn();

    installWritingApi({
      listLexicon: async () => ipcOk([makeEntry({ term: 'Mara' })]),
      updateLexiconEntry,
    });
    renderPanel();

    await screen.findByText('Mara');
    await user.click(
      screen.getByRole('button', { name: lexicon.editNamed('Mara') }),
    );
    await user.click(screen.getByRole('button', { name: lexicon.edit.save }));

    expect(updateLexiconEntry).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('textbox', { name: lexicon.edit.label }),
    ).toBeNull();
  });

  it('la edición vacía avisa y no llama a la API', async () => {
    const user = userEvent.setup();
    const updateLexiconEntry = vi.fn();

    installWritingApi({
      listLexicon: async () => ipcOk([makeEntry({ term: 'Mara' })]),
      updateLexiconEntry,
    });
    renderPanel();

    await screen.findByText('Mara');
    await user.click(
      screen.getByRole('button', { name: lexicon.editNamed('Mara') }),
    );

    const field = screen.getByRole('textbox', { name: lexicon.edit.label });

    await user.clear(field);
    await user.type(field, '{Enter}');

    expect(await screen.findByText(lexicon.edit.required)).toBeInTheDocument();
    expect(updateLexiconEntry).not.toHaveBeenCalled();
  });

  it('editar al término exacto de otra entrada avisa de duplicado', async () => {
    const user = userEvent.setup();
    const updateLexiconEntry = vi.fn();
    const entries = [
      makeEntry({ id: 'lex-1', term: 'Mara' }),
      makeEntry({ id: 'lex-2', term: 'Aurelia', category: 'place' }),
    ];

    installWritingApi({
      listLexicon: async () => ipcOk(entries),
      updateLexiconEntry,
    });
    renderPanel();

    await screen.findByText('Aurelia');
    await user.click(
      screen.getByRole('button', { name: lexicon.editNamed('Aurelia') }),
    );

    const field = screen.getByRole('textbox', { name: lexicon.edit.label });

    await user.clear(field);
    await user.type(field, 'Mara{Enter}');

    expect(await screen.findByText(lexicon.edit.duplicate)).toBeInTheDocument();
    expect(updateLexiconEntry).not.toHaveBeenCalled();
  });

  it('un término demasiado largo en la edición avisa sin llamar a la API', async () => {
    const user = userEvent.setup();
    const updateLexiconEntry = vi.fn();

    installWritingApi({
      listLexicon: async () => ipcOk([makeEntry({ term: 'Mara' })]),
      updateLexiconEntry,
    });
    renderPanel();

    await screen.findByText('Mara');
    await user.click(
      screen.getByRole('button', { name: lexicon.editNamed('Mara') }),
    );

    const field = screen.getByRole('textbox', { name: lexicon.edit.label });

    // `maxLength` corta el tecleo, así que el exceso se inyecta directamente.
    fireEvent.change(field, {
      target: { value: 'a'.repeat(WRITING_LEXICON_TERM_MAX_LENGTH + 1) },
    });
    await user.click(screen.getByRole('button', { name: lexicon.edit.save }));

    expect(
      await screen.findByText(
        lexicon.edit.tooLong(
          formats.formatNumber(WRITING_LEXICON_TERM_MAX_LENGTH),
        ),
      ),
    ).toBeInTheDocument();
    expect(updateLexiconEntry).not.toHaveBeenCalled();
  });

  it('Escape cancela la edición sin llamar a la API y sin perder la lista', async () => {
    const user = userEvent.setup();
    const updateLexiconEntry = vi.fn();

    installWritingApi({
      listLexicon: async () => ipcOk([makeEntry({ term: 'Mara' })]),
      updateLexiconEntry,
    });
    renderPanel();

    await screen.findByText('Mara');
    await user.click(
      screen.getByRole('button', { name: lexicon.editNamed('Mara') }),
    );

    const field = screen.getByRole('textbox', { name: lexicon.edit.label });

    await user.type(field, ' del Sur{Escape}');

    expect(
      screen.queryByRole('textbox', { name: lexicon.edit.label }),
    ).toBeNull();
    expect(updateLexiconEntry).not.toHaveBeenCalled();
    expect(screen.getByText('Mara')).toBeInTheDocument();
  });

  it('descarta la respuesta tardía de un léxico anterior', async () => {
    const first = deferred<IpcResult<readonly WritingLexiconEntry[]>>();
    const second = deferred<IpcResult<readonly WritingLexiconEntry[]>>();
    const listLexicon = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    installWritingApi({ listLexicon });

    const { rerenderWith } = renderPanel();

    await waitFor(() => {
      expect(listLexicon).toHaveBeenCalledTimes(1);
    });

    rerenderWith({ worldId: '01900000-0000-7000-8000-000000000002' });

    await waitFor(() => {
      expect(listLexicon).toHaveBeenCalledTimes(2);
    });

    // La lectura del mundo anterior llega tarde: no pisa la lista vigente.
    await act(async () => {
      first.resolve(ipcOk([makeEntry({ id: 'lex-old', term: 'Antiguo' })]));
    });

    expect(screen.queryByText('Antiguo')).not.toBeInTheDocument();

    await act(async () => {
      second.resolve(ipcOk([makeEntry({ id: 'lex-new', term: 'Vigente' })]));
    });

    expect(await screen.findByText('Vigente')).toBeInTheDocument();
    expect(screen.queryByText('Antiguo')).not.toBeInTheDocument();
  });

  it('un término que ya no existe avisa sin cerrar el editor', async () => {
    const user = userEvent.setup();

    installWritingApi({
      listLexicon: async () => ipcOk([makeEntry({ term: 'Mara' })]),
      updateLexiconEntry: async () => ipcOk(null),
    });
    renderPanel();

    await screen.findByText('Mara');
    await user.click(
      screen.getByRole('button', { name: lexicon.editNamed('Mara') }),
    );

    const field = screen.getByRole('textbox', { name: lexicon.edit.label });

    await user.type(field, ' del Sur{Enter}');

    expect(await screen.findByText(lexicon.missing)).toBeInTheDocument();
    expect(
      screen.getByRole('textbox', { name: lexicon.edit.label }),
    ).toBeInTheDocument();
  });

  it('elimina un término solo tras confirmar en el diálogo', async () => {
    const user = userEvent.setup();
    const entry = makeEntry({ term: 'Mara' });
    const listLexicon = vi.fn(async () => ipcOk([entry]));
    const removeLexiconEntry = vi.fn(async () =>
      ipcOk<WritingLexiconRemoveResult>({ removed: true }),
    );

    installWritingApi({ listLexicon, removeLexiconEntry });
    renderPanel();

    await screen.findByText('Mara');
    await user.click(
      screen.getByRole('button', { name: lexicon.remove.named('Mara') }),
    );

    const dialog = screen.getByRole('dialog', { name: lexicon.remove.title });

    expect(
      within(dialog).getByText(lexicon.remove.description('Mara')),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', { name: lexicon.remove.cancel }),
    );

    expect(removeLexiconEntry).not.toHaveBeenCalled();
    expect(screen.queryByText(lexicon.remove.description('Mara'))).toBeNull();

    await user.click(
      screen.getByRole('button', { name: lexicon.remove.named('Mara') }),
    );
    await user.click(
      within(
        screen.getByRole('dialog', { name: lexicon.remove.title }),
      ).getByRole('button', { name: lexicon.remove.submit }),
    );

    await waitFor(() => {
      expect(removeLexiconEntry).toHaveBeenCalledWith({
        worldId: WORLD_A,
        entryId: entry.id,
      });
    });
    await waitFor(() => {
      expect(listLexicon).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByText(lexicon.remove.description('Mara'))).toBeNull();
  });

  it('un error al eliminar avisa dentro del diálogo sin cerrarlo', async () => {
    const user = userEvent.setup();

    installWritingApi({
      listLexicon: async () => ipcOk([makeEntry({ term: 'Mara' })]),
      removeLexiconEntry: async () => ipcErr('INTERNAL_ERROR'),
    });
    renderPanel();

    await screen.findByText('Mara');
    await user.click(
      screen.getByRole('button', { name: lexicon.remove.named('Mara') }),
    );
    await user.click(
      screen.getByRole('button', { name: lexicon.remove.submit }),
    );

    const dialog = screen.getByRole('dialog', { name: lexicon.remove.title });

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      lexicon.remove.error,
    );
    expect(
      within(dialog).getByText(lexicon.remove.description('Mara')),
    ).toBeInTheDocument();
  });

  it('no tiene violaciones críticas de axe', async () => {
    installWritingApi({
      listLexicon: async () =>
        ipcOk([
          makeEntry(),
          makeEntry({
            id: 'lex-2',
            term: 'Aurelia',
            category: 'place',
          }),
        ]),
    });

    const { container } = renderPanel();

    await screen.findByText('Mara');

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
