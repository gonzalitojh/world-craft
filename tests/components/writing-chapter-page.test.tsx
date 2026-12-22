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
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createFormatters } from '@/renderer/i18n/formats';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  WritingChapterPage,
  computePageGaps,
} from '@/renderer/writing/writing-chapter-page';
import type { WritingChapterPageProps } from '@/renderer/writing/writing-chapter-page';
import {
  ENTITY_LIST_LIMIT_DEFAULT,
  type EntityRichTextDocument,
  type EntitySummary,
} from '@/shared/contracts/entities';
import { ipcErr, ipcOk, type IpcResult } from '@/shared/contracts/result';
import {
  WRITING_CHAPTER_NOTE_MAX_LENGTH,
  type WorldCraftWritingApi,
  WritingChapterCreateInput,
  WritingChapterDetail,
  WritingChapterGetInput,
  WritingChapterListInput,
  WritingChapterNoteInput,
  WritingChapterSaveInput,
  WritingChapterSetSeparatorsInput,
  WritingChapterSetStatusInput,
  WritingChapterStatus,
  WritingChapterSummary,
  WritingLexiconCreateInput,
  WritingLexiconEntry,
  WritingLexiconRemoveResult,
  WritingLexiconUpdateInput,
  WritingSceneSeparator,
} from '@/shared/contracts/writing';
import { plainTextToRichTextDocument } from '@/shared/entities/description';

const BASE_TIME = 1_760_000_000_000;
const WORLD_A = '01900000-0000-7000-8000-00000000000a';
const BOOK_A = '01900000-0000-7000-8000-0000000000ba';
const BOOK_B = '01900000-0000-7000-8000-0000000000bb';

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

  // ProseMirror consulta la geometría de `Range` al enfocar o desplazar la
  // selección; jsdom no la implementa. Un rectángulo estable evita el fallo sin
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

function makeChapter(
  overrides: Partial<WritingChapterSummary> = {},
): WritingChapterSummary {
  return {
    id: 'cap-1',
    worldId: WORLD_A,
    bookId: BOOK_A,
    title: 'Capítulo uno',
    orderIndex: 0,
    wordCount: 0,
    textPreview: '',
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

function makeDetail(
  chapter: WritingChapterSummary,
  document: EntityRichTextDocument | null = null,
  overrides: Partial<WritingChapterDetail> = {},
): WritingChapterDetail {
  return { ...chapter, document, text: '', ...overrides };
}

function richDocument(text: string): EntityRichTextDocument {
  const document = plainTextToRichTextDocument(text);

  if (document === null) {
    throw new Error('El texto de la prueba debería producir un documento.');
  }

  return document;
}

const formats = createFormatters('es');

function makeLexiconEntry(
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

/**
 * Texto del indicador enriquecido: la hora es el `updatedAt` del detalle
 * devuelto por el guardado ficticio (BASE_TIME en estas pruebas) y el
 * recuento, su `wordCount`.
 */
function savedIndicator(at: number, wordCount: number): string {
  return messages.writing.autosave.savedAt(
    formats.formatDateTime(at, { timeStyle: 'short' }),
    formats.plural(wordCount, messages.writing.autosave.words),
  );
}

/** Texto accesible del progreso del objetivo diario. */
function goalProgressText(
  saved: number,
  goal: number,
  percent: number,
): string {
  return messages.writing.goal.progressValue(
    formats.formatNumber(saved),
    formats.plural(goal, messages.writing.autosave.words),
    percent,
  );
}

function goalInput(): HTMLElement {
  return screen.getByRole('spinbutton', { name: messages.writing.goal.label });
}

function goalProgress(): HTMLElement | null {
  return screen.queryByRole('progressbar', {
    name: messages.writing.goal.progressLabel,
  });
}

/** Botón de la píldora que abre el popover de ajustes del capítulo. */
function settingsButton(): HTMLElement {
  return screen.getByRole('button', {
    name: messages.writing.appearance.settings,
  });
}

/** Panel del popover de ajustes, o `null` si está cerrado. */
function settingsPanel(): HTMLElement | null {
  return screen.queryByRole('group', {
    name: messages.writing.appearance.panelLabel,
  });
}

/** Abre el popover de ajustes solo si no lo está ya. */
async function openSettings(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  if (settingsPanel() === null) {
    await user.click(settingsButton());
  }
}

/** Selector del tamaño de papel del popover de ajustes. */
function paperSelect(): HTMLElement {
  return screen.getByRole('combobox', {
    name: messages.writing.reading.paperSize,
  });
}

/** Subconjunto de la API de escritura que consume la página. */
type ChapterPageApi = Pick<
  WorldCraftWritingApi,
  | 'getChapter'
  | 'saveChapter'
  | 'listChapters'
  | 'createChapter'
  | 'setChapterStatus'
  | 'setChapterSeparators'
  | 'setChapterNote'
  | 'listLexicon'
  | 'createLexiconEntry'
  | 'updateLexiconEntry'
  | 'removeLexiconEntry'
>;

function installWritingApi(
  overrides: Partial<ChapterPageApi> = {},
  listEntities: () => Promise<IpcResult<readonly EntitySummary[]>> = async () =>
    ipcOk<readonly EntitySummary[]>([]),
): ChapterPageApi {
  const writing: ChapterPageApi = {
    getChapter: async ({ chapterId }: WritingChapterGetInput) =>
      ipcOk(makeDetail(makeChapter({ id: chapterId }))),
    saveChapter: async ({ chapterId, document }: WritingChapterSaveInput) =>
      ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    setChapterStatus: async ({
      chapterId,
      status,
    }: WritingChapterSetStatusInput) =>
      ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { status })),
    setChapterSeparators: async ({
      chapterId,
      separators,
    }: WritingChapterSetSeparatorsInput) =>
      ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { separators })),
    listChapters: async ({ bookId }: WritingChapterListInput) =>
      ipcOk<readonly WritingChapterSummary[]>([
        makeChapter({ bookId, id: 'cap-1' }),
      ]),
    createChapter: async ({ bookId, title }: WritingChapterCreateInput) =>
      ipcOk(
        makeDetail(
          makeChapter({
            bookId,
            id: 'cap-new',
            title: title ?? 'Capítulo nuevo',
          }),
        ),
      ),
    setChapterNote: async ({ chapterId, note }: WritingChapterNoteInput) =>
      ipcOk(
        makeDetail(makeChapter({ id: chapterId }), null, { authorNote: note }),
      ),
    listLexicon: async () => ipcOk<readonly WritingLexiconEntry[]>([]),
    createLexiconEntry: async ({ term, category }: WritingLexiconCreateInput) =>
      ipcOk(
        makeLexiconEntry({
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
        makeLexiconEntry({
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
    value: { writing, entities: { list: listEntities } },
  });

  return writing;
}

/**
 * Cuenta las lecturas de `window.worldCraft.writing`.
 *
 * La página y el subárbol que pinta leen el canal durante el render, así que un
 * incremento equivale a un render nuevo: sirve para comprobar que `memo` evita
 * repintar la página cuando recibe props equivalentes.
 */
function countWritingReads(): () => number {
  const writing = window.worldCraft.writing;
  let reads = 0;

  Object.defineProperty(window.worldCraft, 'writing', {
    configurable: true,
    get() {
      reads += 1;

      return writing;
    },
  });

  return () => reads;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

function editorContent(): HTMLElement {
  const content = document.querySelector<HTMLElement>('.wc-editor__content');

  if (content === null) {
    throw new Error('No se montó el editor del capítulo.');
  }

  return content;
}

function editorContainer(): HTMLElement {
  const container = document.querySelector<HTMLElement>(
    '.wc-writing-chapter-page__editor',
  );

  if (container === null) {
    throw new Error('No se montó el contenedor del editor.');
  }

  return container;
}

function renderPage(
  chapterId = 'cap-1',
  overrides: Partial<WritingChapterPageProps> = {},
) {
  return render(
    <I18nProvider locale="es">
      <WritingChapterPage
        worldId={WORLD_A}
        bookId={BOOK_A}
        chapterId={chapterId}
        {...overrides}
      />
    </I18nProvider>,
  );
}

function rerenderPage(
  view: ReturnType<typeof renderPage>,
  chapterId: string,
): void {
  view.rerender(
    <I18nProvider locale="es">
      <WritingChapterPage
        worldId={WORLD_A}
        bookId={BOOK_A}
        chapterId={chapterId}
      />
    </I18nProvider>,
  );
}

/**
 * Cuerpo declarado de un bloque CSS de la hoja de escritura.
 *
 * jsdom no calcula layout: el contrato de los laterales se fija leyendo la
 * hoja, no simulando la disposición. Se prefiere la regla propia (selector al
 * inicio de línea) porque un selector descendiente que empieza por el mismo
 * nombre (p. ej. `.wc-writing-chapter-page__support-body >
 * .wc-writing-margin-notes`) devolvería declaraciones ajenas.
 */
function cssBlock(selector: string): string {
  const css = readFileSync('src/renderer/styles/writing.css', 'utf8');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return (
    new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(css)?.[1] ??
    new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ??
    ''
  );
}

describe('página del capítulo', () => {
  it('carga el documento del capítulo y pinta el editor centrado', async () => {
    const chapter = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const getChapter = vi.fn(async () =>
      ipcOk(makeDetail(chapter, richDocument('La marea bajó al amanecer.'))),
    );

    installWritingApi({ getChapter });

    const view = renderPage(chapter.id);

    expect(
      screen.getByText(messages.writing.editor.loading),
    ).toBeInTheDocument();
    expect(view.container.firstElementChild).toHaveClass(
      'wc-writing-chapter-page',
    );

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('La marea bajó al amanecer.');
    });
    expect(getChapter).toHaveBeenCalledWith({
      worldId: WORLD_A,
      bookId: BOOK_A,
      chapterId: chapter.id,
    });
    // El título del capítulo vive en su pestaña, no como cabecera de la
    // página: el lienzo no repite un h2 con el mismo texto.
    expect(
      screen.queryByRole('heading', { level: 2, name: chapter.title }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('group', {
        name: messages.writing.autosave.groupLabel,
      }),
    ).toBeInTheDocument();
  });

  it('autoguarda los cambios con la cola existente', async () => {
    const chapter = makeChapter();
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(
          makeDetail(makeChapter({ id: chapterId, wordCount: 3 }), document),
        ),
    );

    installWritingApi({ saveChapter });

    renderPage(chapter.id);

    const user = userEvent.setup();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(
      screen.getByText(messages.writing.autosave.dirty),
    ).toBeInTheDocument();
    await waitFor(
      () => {
        expect(saveChapter).toHaveBeenCalledTimes(1);
      },
      { timeout: 3_000 },
    );
    expect(saveChapter).toHaveBeenCalledWith(
      expect.objectContaining({
        worldId: WORLD_A,
        bookId: BOOK_A,
        chapterId: chapter.id,
      }),
    );
    // Se guarda el documento editado, no el original: la raya insertada sigue
    // en el borrador que llega a la cola.
    expect(JSON.stringify(saveChapter.mock.calls[0]?.[0]?.document)).toContain(
      '—',
    );
    expect(
      await screen.findByText(savedIndicator(BASE_TIME, 3)),
    ).toBeInTheDocument();
  });

  it('un fallo de carga muestra la alerta y reintenta', async () => {
    const chapter = makeChapter();
    let failing = true;
    const getChapter = vi.fn(async () =>
      failing
        ? ipcErr('INTERNAL_ERROR')
        : ipcOk(makeDetail(chapter, richDocument('Contenido recuperado'))),
    );

    installWritingApi({ getChapter });

    renderPage(chapter.id);

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.writing.editor.errorTitle);

    failing = false;

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.retry }),
    );

    await waitFor(() => {
      expect(getChapter).toHaveBeenCalledTimes(2);
      expect(editorContent()).toHaveTextContent('Contenido recuperado');
    });
  });

  it('un fallo de guardado conserva el texto y permite reintentar', async () => {
    const chapter = makeChapter();
    const saveChapter = vi
      .fn()
      .mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'))
      .mockImplementation(
        async ({ chapterId, document }: WritingChapterSaveInput) =>
          ipcOk(
            makeDetail(makeChapter({ id: chapterId, wordCount: 2 }), document),
          ),
      );

    installWritingApi({ saveChapter });

    renderPage(chapter.id);

    const user = userEvent.setup();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    const alert = await screen.findByRole('alert', {}, { timeout: 3_000 });

    expect(alert).toHaveTextContent(messages.writing.autosave.error);
    expect(editorContent()).toHaveTextContent('—');

    await user.click(
      screen.getByRole('button', { name: messages.writing.autosave.retry }),
    );

    await waitFor(() => {
      expect(saveChapter).toHaveBeenCalledTimes(2);
    });
    expect(
      await screen.findByText(savedIndicator(BASE_TIME, 2)),
    ).toBeInTheDocument();
  });

  it('un fallo posterior muestra el error en lugar del indicador enriquecido', async () => {
    const chapter = makeChapter();
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(
          makeDetail(makeChapter({ id: chapterId, wordCount: 4 }), document),
        ),
    );

    installWritingApi({ saveChapter });

    renderPage(chapter.id);

    const user = userEvent.setup();

    // El montaje del editor encola un guardado del documento cargado.
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 4),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    saveChapter.mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'));

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    const alert = await screen.findByRole('alert', {}, { timeout: 3_000 });

    expect(alert).toHaveTextContent(messages.writing.autosave.error);
    // El error manda sobre los metadatos conservados del último guardado.
    expect(
      screen.queryByText(savedIndicator(BASE_TIME, 4)),
    ).not.toBeInTheDocument();
  });

  it('cambiar de capítulo guarda el pendiente del anterior con sus ids', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({ id: 'cap-2', title: 'Capítulo dos' });
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            chapterId === second.id ? second : first,
            richDocument(chapterId === second.id ? 'Texto dos' : 'Texto uno'),
          ),
        ),
      saveChapter,
    });

    const view = renderPage(first.id);

    const user = userEvent.setup();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Texto uno');
    });

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    rerenderPage(view, second.id);

    await waitFor(() => {
      expect(saveChapter).toHaveBeenCalledWith(
        expect.objectContaining({
          worldId: WORLD_A,
          bookId: BOOK_A,
          chapterId: first.id,
        }),
      );
    });
    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Texto dos');
    });
    expect(editorContent()).not.toHaveTextContent('Texto uno');
  });

  it('no repinta la página si las props no cambian y sí al cambiar de capítulo', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({ id: 'cap-2', title: 'Capítulo dos' });

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            chapterId === second.id ? second : first,
            richDocument(chapterId === second.id ? 'Texto dos' : 'Texto uno'),
          ),
        ),
    });
    const reads = countWritingReads();

    const view = renderPage(first.id);

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Texto uno');
    });
    // Se espera a que la carga, las candidatas y el autoguardado inicial se
    // asienten: cualquier re-render pendiente inflaría el contador.
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 0),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const afterLoad = reads();

    // Mismas props: `memo` evita ejecutar el render de la página.
    rerenderPage(view, first.id);
    expect(reads()).toBe(afterLoad);

    // Otro capítulo: la página sí se repinta y termina mostrando el nuevo.
    rerenderPage(view, second.id);
    expect(reads()).toBeGreaterThan(afterLoad);

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Texto dos');
    });
    expect(editorContent()).not.toHaveTextContent('Texto uno');
  });

  it('una respuesta tardía del capítulo anterior no pisa el nuevo', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({ id: 'cap-2', title: 'Capítulo dos' });
    const slowFirst = deferred<IpcResult<WritingChapterDetail | null>>();

    installWritingApi({
      getChapter: vi.fn(({ chapterId }: WritingChapterGetInput) =>
        chapterId === first.id
          ? slowFirst.promise
          : Promise.resolve(
              ipcOk(makeDetail(second, richDocument('Texto dos'))),
            ),
      ),
    });

    const view = renderPage(first.id);

    rerenderPage(view, second.id);

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Texto dos');
    });

    await act(async () => {
      slowFirst.resolve(
        ipcOk(makeDetail(first, richDocument('Texto tardío del primero'))),
      );
    });

    expect(editorContent()).toHaveTextContent('Texto dos');
    expect(editorContent()).not.toHaveTextContent('Texto tardío del primero');
  });

  it('volver a un capítulo espera el guardado pendiente antes de releer', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({ id: 'cap-2', title: 'Capítulo dos' });
    let firstText = 'Texto uno';
    const pendingSave = deferred<IpcResult<WritingChapterDetail | null>>();
    const saveChapter = vi.fn(() => pendingSave.promise);
    const getChapter = vi.fn(async ({ chapterId }: WritingChapterGetInput) =>
      ipcOk(
        makeDetail(
          chapterId === first.id ? first : second,
          richDocument(chapterId === first.id ? firstText : 'Texto dos'),
        ),
      ),
    );

    installWritingApi({ getChapter, saveChapter });

    const view = renderPage(first.id);
    const user = userEvent.setup();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Texto uno');
    });

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    // La escritura del capítulo uno queda en vuelo.
    await waitFor(
      () => {
        expect(saveChapter).toHaveBeenCalledTimes(1);
      },
      { timeout: 3_000 },
    );

    rerenderPage(view, second.id);

    // La relectura del capítulo dos espera a la cola: no se pide hasta que la
    // escritura anterior termina.
    const callsBefore = getChapter.mock.calls.length;

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(getChapter).toHaveBeenCalledTimes(callsBefore);

    firstText = 'Texto uno guardado';
    await act(async () => {
      pendingSave.resolve(ipcOk(makeDetail(first, richDocument(firstText))));
    });

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Texto dos');
    });

    rerenderPage(view, first.id);

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Texto uno guardado');
    });
  });

  it('al desmontar fuerza el guardado pendiente', async () => {
    const chapter = makeChapter();
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    );

    installWritingApi({ saveChapter });

    const view = renderPage(chapter.id);

    const user = userEvent.setup();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    view.unmount();

    await waitFor(() => {
      expect(saveChapter).toHaveBeenCalledWith(
        expect.objectContaining({
          worldId: WORLD_A,
          bookId: BOOK_A,
          chapterId: chapter.id,
        }),
      );
    });
  });

  it('carga las fichas del mundo como menciones del editor', async () => {
    const chapter = makeChapter();
    const listEntities = vi.fn(async () => ipcOk<readonly EntitySummary[]>([]));

    installWritingApi({}, listEntities);

    renderPage(chapter.id);

    await waitFor(() => {
      expect(listEntities).toHaveBeenCalledWith({
        worldId: WORLD_A,
        filter: { limit: ENTITY_LIST_LIMIT_DEFAULT },
      });
    });
  });

  it('ajusta el ancho, el interlineado y la sangría de lectura', async () => {
    installWritingApi();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();
    const container = editorContainer();

    await openSettings(user);

    expect(container.style.getPropertyValue('--wc-writing-measure')).toBe(
      '70ch',
    );
    expect(container.style.getPropertyValue('--wc-writing-line-height')).toBe(
      '1.6',
    );
    expect(container.style.getPropertyValue('--wc-writing-indent')).toBe('0');

    await user.click(
      screen.getByRole('checkbox', { name: messages.writing.reading.indent }),
    );

    expect(container.style.getPropertyValue('--wc-writing-indent')).toBe(
      '1.5em',
    );

    const measure = screen.getByRole('slider', {
      name: messages.writing.reading.measure,
    });

    expect(measure).toHaveAttribute('min', '65');
    expect(measure).toHaveAttribute('max', '75');

    fireEvent.change(measure, { target: { value: '75' } });

    const lineHeight = screen.getByRole('slider', {
      name: messages.writing.reading.lineHeight,
    });

    expect(lineHeight).toHaveAttribute('min', '1.4');
    expect(lineHeight).toHaveAttribute('max', '2');

    fireEvent.change(lineHeight, { target: { value: '2' } });

    expect(container.style.getPropertyValue('--wc-writing-measure')).toBe(
      '75ch',
    );
    expect(container.style.getPropertyValue('--wc-writing-line-height')).toBe(
      '2',
    );
  });

  it('sin distracciones deja solo el editor y Escape lo desactiva', async () => {
    installWritingApi();

    const view = renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();
    const page = view.container.firstElementChild as HTMLElement;

    await openSettings(user);

    await user.click(
      screen.getByRole('checkbox', {
        name: messages.writing.reading.distractionFree,
      }),
    );

    expect(page).toHaveClass('wc-writing-chapter-page--focus');
    // El control que se oculta no puede quedarse con el foco; el comando de
    // Tiptap enfoca en el siguiente frame.
    await waitFor(() => {
      expect(editorContent()).toHaveFocus();
    });

    await user.keyboard('{Escape}');

    expect(page).not.toHaveClass('wc-writing-chapter-page--focus');
  });

  it('los controles de lectura no alteran el documento', async () => {
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    );

    installWritingApi({ saveChapter });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    // El montaje del editor encola un guardado del documento cargado; se espera
    // a que la cola quede en reposo para medir solo el efecto de los controles.
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 0),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSettings(user);

    const savesAfterLoad = saveChapter.mock.calls.length;
    const before = editorContent().innerHTML;

    await user.click(
      screen.getByRole('checkbox', { name: messages.writing.reading.indent }),
    );
    fireEvent.change(
      screen.getByRole('slider', {
        name: messages.writing.reading.measure,
      }),
      { target: { value: '65' } },
    );
    await user.selectOptions(paperSelect(), 'a5');
    await user.click(
      screen.getByRole('checkbox', { name: messages.writing.reading.pages }),
    );
    await user.click(
      screen.getByRole('checkbox', {
        name: messages.writing.reading.distractionFree,
      }),
    );
    await user.keyboard('{Escape}');

    expect(editorContent().innerHTML).toBe(before);
    expect(screen.getByText(savedIndicator(BASE_TIME, 0))).toBeInTheDocument();
    expect(saveChapter).toHaveBeenCalledTimes(savesAfterLoad);
  });

  it('la hoja está activa al cargar el capítulo y el tamaño de papel conserva el texto', async () => {
    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('La marea bajó al amanecer.'),
          ),
        ),
    });

    const view = renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('La marea bajó al amanecer.');
    });

    const user = userEvent.setup();
    const page = view.container.firstElementChild as HTMLElement;

    // La hoja es la vista por defecto: ya no hay interruptor que la apague.
    expect(page).toHaveClass('wc-writing-chapter-page--sheet');

    await openSettings(user);

    // El control se retiró del catálogo: el literal fija que «Modo hoja» ya no
    // existe como casilla.
    expect(
      screen.queryByRole('checkbox', { name: 'Modo hoja' }),
    ).not.toBeInTheDocument();

    const container = editorContainer();
    const before = editorContent().innerHTML;

    expect(paperSelect()).toHaveValue('a4');
    // Las opciones salen del módulo compartido, con sus nombres traducidos.
    expect(
      Array.from((paperSelect() as HTMLSelectElement).options).map(
        (option) => option.textContent,
      ),
    ).toEqual(['A4', 'A5', 'Carta']);

    expect(
      container.style.getPropertyValue('--wc-writing-sheet-inline-size'),
    ).toBe('min(100%, 210mm)');
    expect(
      container.style.getPropertyValue('--wc-writing-page-block-size'),
    ).toBe('297mm');
    // El escenario de la barra de herramientas no depende del papel: sale de
    // la ventana útil del shell.
    const stage = container.style.getPropertyValue(
      '--wc-writing-stage-inline-size',
    );

    expect(stage).toBe(
      'min(96rem, calc(100vw - var(--sidebar-width) - 2 * var(--space-6)))',
    );

    await user.selectOptions(paperSelect(), 'a5');

    expect(
      container.style.getPropertyValue('--wc-writing-sheet-inline-size'),
    ).toBe('min(100%, 148mm)');
    expect(
      container.style.getPropertyValue('--wc-writing-page-block-size'),
    ).toBe('210mm');
    // Elegir A5 no reduce el ancho útil de la barra.
    expect(
      container.style.getPropertyValue('--wc-writing-stage-inline-size'),
    ).toBe(stage);
    expect(editorContent()).toHaveTextContent('La marea bajó al amanecer.');
    expect(editorContent().innerHTML).toBe(before);
  });

  it('cambiar el tamaño de papel no altera el documento ni autoguarda', async () => {
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    );

    installWritingApi({ saveChapter });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    // El montaje encola el guardado del documento cargado: se espera a que la
    // cola quede en reposo para medir solo el efecto del tamaño de papel.
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 0),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSettings(user);

    const savesAfterLoad = saveChapter.mock.calls.length;
    const before = editorContent().innerHTML;

    await user.selectOptions(paperSelect(), 'a5');
    await user.selectOptions(paperSelect(), 'letter');
    await user.selectOptions(paperSelect(), 'a4');

    expect(editorContent().innerHTML).toBe(before);
    expect(screen.getByText(savedIndicator(BASE_TIME, 0))).toBeInTheDocument();
    expect(saveChapter).toHaveBeenCalledTimes(savesAfterLoad);
  });

  it('las páginas se activan con cualquier tamaño y no tocan el documento', async () => {
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('La marea bajó al amanecer.'),
          ),
        ),
      saveChapter,
    });

    const view = renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('La marea bajó al amanecer.');
    });

    // El montaje encola el guardado del documento cargado: se espera a que la
    // cola quede en reposo para medir solo el efecto de las preferencias.
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 0),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    const user = userEvent.setup();
    const page = view.container.firstElementChild as HTMLElement;
    const container = editorContainer();

    await openSettings(user);

    const pages = screen.getByRole('checkbox', {
      name: messages.writing.reading.pages,
    });

    // La hoja está siempre montada: las guías no dependen de otro interruptor.
    expect(pages).toBeEnabled();
    expect(pages).not.toBeChecked();
    expect(page).toHaveClass('wc-writing-chapter-page--sheet');
    expect(page).not.toHaveClass('wc-writing-chapter-page--pages');

    const savesAfterLoad = saveChapter.mock.calls.length;
    const before = editorContent().innerHTML;

    await user.click(pages);

    expect(pages).toBeChecked();
    expect(page).toHaveClass('wc-writing-chapter-page--pages');

    // Cada tamaño repinta la hoja y sus guías sin tocar documento ni guardado.
    for (const [size, width, height] of [
      ['a5', '148mm', '210mm'],
      ['letter', '215.9mm', '279.4mm'],
      ['a4', '210mm', '297mm'],
    ] as const) {
      await user.selectOptions(paperSelect(), size);

      expect(
        container.style.getPropertyValue('--wc-writing-sheet-inline-size'),
      ).toBe(`min(100%, ${width})`);
      expect(
        container.style.getPropertyValue('--wc-writing-page-block-size'),
      ).toBe(height);
      expect(pages).toBeChecked();
      expect(page).toHaveClass('wc-writing-chapter-page--pages');
    }

    expect(editorContent().innerHTML).toBe(before);
    expect(screen.getByText(savedIndicator(BASE_TIME, 0))).toBeInTheDocument();
    expect(saveChapter).toHaveBeenCalledTimes(savesAfterLoad);

    await user.click(pages);

    expect(pages).not.toBeChecked();
    expect(page).not.toHaveClass('wc-writing-chapter-page--pages');
    expect(editorContent().innerHTML).toBe(before);
  });

  it('en modo páginas inserta el hueco entre páginas sin tocar el documento', async () => {
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Uno\nDos\nTres'),
          ),
        ),
      saveChapter,
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Tres');
    });
    // El montaje encola el guardado del documento cargado: se espera a que la
    // cola quede en reposo para medir solo el efecto de las páginas.
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 0),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    const content = editorContent();
    const blocks = Array.from(content.children) as HTMLElement[];
    const savesAfterLoad = saveChapter.mock.calls.length;

    expect(blocks).toHaveLength(3);

    // jsdom no calcula layout: se simula la disposición de los bloques sobre
    // una hoja A4 para que los cortes tengan medidas reales que leer.
    const layout = new Map<Element, { top: number; height: number }>([
      [blocks[0]!, { top: 0, height: 1000 }],
      [blocks[1]!, { top: 1000, height: 200 }],
      [blocks[2]!, { top: 1200, height: 100 }],
    ]);
    const rect = (top: number, height: number): DOMRect =>
      ({
        top,
        height,
        bottom: top + height,
        left: 0,
        right: 800,
        width: 800,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        if (this === content) {
          return rect(0, 5000);
        }

        if (this.classList.contains('wc-writing-page-gap')) {
          return rect(
            0,
            Number.parseFloat((this as HTMLElement).style.blockSize) || 0,
          );
        }

        const planned = layout.get(this);

        return planned === undefined
          ? rect(0, 0)
          : rect(planned.top, planned.height);
      },
    );

    const user = userEvent.setup();

    await openSettings(user);
    await user.click(
      screen.getByRole('checkbox', { name: messages.writing.reading.pages }),
    );

    const gap = await waitFor(() => {
      const element = content.querySelector<HTMLElement>(
        '.wc-writing-page-gap',
      );

      expect(element).not.toBeNull();

      return element!;
    });

    // A4 mide 297 mm de papel; sin márgenes medidos el alto útil es el del
    // papel y el hueco de la primera página llega hasta el inicio de la
    // segunda, con la separación entre superficies incluida.
    const a4 = (297 * 96) / 25.4;

    expect(Number.parseFloat(gap.style.blockSize)).toBeCloseTo(
      a4 + 24 - 1000,
      1,
    );
    expect(gap).toHaveAttribute('aria-hidden', 'true');
    expect(gap.contentEditable).toBe('false');
    // El hueco va justo antes del bloque que cruzaba el pie de página.
    expect(gap.previousElementSibling).toBe(blocks[0]);
    expect(gap.nextElementSibling).toBe(blocks[1]);

    // Es una decoración: ni el texto ni el guardado cambian.
    expect(content.textContent).toBe('UnoDosTres');
    expect(saveChapter).toHaveBeenCalledTimes(savesAfterLoad);

    await user.click(
      screen.getByRole('checkbox', { name: messages.writing.reading.pages }),
    );

    // En modo continuo el plugin se retira y con él sus huecos.
    await waitFor(() => {
      expect(content.querySelector('.wc-writing-page-gap')).toBeNull();
    });
    expect(saveChapter).toHaveBeenCalledTimes(savesAfterLoad);
  });

  it('sin distracciones retira la hoja y conserva sus preferencias', async () => {
    installWritingApi();

    const view = renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();
    const page = view.container.firstElementChild as HTMLElement;

    await openSettings(user);

    const pages = screen.getByRole('checkbox', {
      name: messages.writing.reading.pages,
    });

    await user.click(pages);
    await user.selectOptions(paperSelect(), 'a5');

    expect(page).toHaveClass('wc-writing-chapter-page--sheet');
    expect(page).toHaveClass('wc-writing-chapter-page--pages');

    await user.click(
      screen.getByRole('checkbox', {
        name: messages.writing.reading.distractionFree,
      }),
    );

    // El popover se desmonta al entrar en el modo enfocado: la hoja se retira
    // y sus preferencias quedan guardadas hasta que se salga con Escape.
    expect(settingsPanel()).toBeNull();
    expect(page).not.toHaveClass('wc-writing-chapter-page--sheet');
    expect(page).not.toHaveClass('wc-writing-chapter-page--pages');
    expect(page).toHaveClass('wc-writing-chapter-page--focus');

    await user.keyboard('{Escape}');

    expect(page).not.toHaveClass('wc-writing-chapter-page--focus');
    expect(page).toHaveClass('wc-writing-chapter-page--sheet');
    expect(page).toHaveClass('wc-writing-chapter-page--pages');

    await openSettings(user);

    // El control se remonta con el popover: se reconsulta en vez de usar el
    // nodo anterior, ya desconectado.
    expect(
      screen.getByRole('checkbox', { name: messages.writing.reading.pages }),
    ).toBeChecked();
    expect(paperSelect()).toHaveValue('a5');
  });

  it('los separadores se decoran sobre la hoja sin tocar el documento', async () => {
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Uno\n⁂\nDos'),
          ),
        ),
      saveChapter,
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Dos');
    });
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 0),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    const user = userEvent.setup();
    const savesAfterLoad = saveChapter.mock.calls.length;
    const textBefore = editorContent().textContent;
    const separator = () =>
      document.querySelector<HTMLElement>('.wc-writing-scene-separator');

    // La hoja está activa desde la carga: el marcador ya se decora.
    await waitFor(() => {
      expect(separator()).not.toBeNull();
    });
    expect(separator()).toHaveTextContent('⁂');
    expect(editorContent().textContent).toBe(textBefore);
    expect(saveChapter).toHaveBeenCalledTimes(savesAfterLoad);

    // «Sin distracciones» retira la hoja y con ella la decoración.
    await openSettings(user);
    await user.click(
      screen.getByRole('checkbox', {
        name: messages.writing.reading.distractionFree,
      }),
    );

    await waitFor(() => {
      expect(separator()).toBeNull();
    });

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(separator()).not.toBeNull();
    });
    expect(editorContent().textContent).toBe(textBefore);
    expect(saveChapter).toHaveBeenCalledTimes(savesAfterLoad);
    expect(screen.getByText(savedIndicator(BASE_TIME, 0))).toBeInTheDocument();
  });

  it('no tiene violaciones críticas de axe con las guías de página activas', async () => {
    installWritingApi();

    const { container } = renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await openSettings(user);

    await user.click(
      screen.getByRole('checkbox', { name: messages.writing.reading.pages }),
    );
    // Se cierra el popover para revisar la hoja con sus guías por sí sola.
    await user.click(settingsButton());

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking, JSON.stringify(blocking)).toEqual([]);
  });

  it('no tiene violaciones críticas de axe', async () => {
    installWritingApi();

    const { container } = renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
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

  it('no tiene violaciones críticas de axe con el popover de ajustes abierto', async () => {
    installWritingApi();

    const { container } = renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await openSettings(user);

    expect(settingsPanel()).not.toBeNull();

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking, JSON.stringify(blocking)).toEqual([]);
  });

  it('la píldora muestra el guardado y el popover reúne todos los ajustes', async () => {
    installWritingApi();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });
    // El autoguardado se ve sin abrir nada.
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 0),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    expect(settingsPanel()).toBeNull();
    expect(settingsButton()).toHaveAttribute('aria-expanded', 'false');
    expect(settingsButton()).not.toHaveAttribute('aria-controls');

    const user = userEvent.setup();

    await user.click(settingsButton());

    expect(settingsButton()).toHaveAttribute('aria-expanded', 'true');

    const panel = settingsPanel();

    if (panel === null) {
      throw new Error('El popover de ajustes no se abrió.');
    }

    // El botón declara qué panel controla.
    expect(settingsButton()).toHaveAttribute('aria-controls', panel.id);

    const controls = within(panel);

    expect(
      controls.getByRole('checkbox', {
        name: messages.writing.reading.distractionFree,
      }),
    ).toBeInTheDocument();
    expect(
      controls.getByRole('combobox', {
        name: messages.writing.reading.paperSize,
      }),
    ).toBeInTheDocument();
    expect(
      controls.getByRole('checkbox', { name: messages.writing.reading.pages }),
    ).toBeInTheDocument();
    expect(
      controls.getByRole('checkbox', { name: messages.writing.reading.indent }),
    ).toBeInTheDocument();
    expect(
      controls.getByRole('checkbox', {
        name: messages.writing.editor.spellCheck,
      }),
    ).toBeInTheDocument();
    expect(
      controls.getByRole('slider', {
        name: messages.writing.reading.lineHeight,
      }),
    ).toBeInTheDocument();
    expect(
      controls.getByRole('slider', { name: messages.writing.reading.measure }),
    ).toBeInTheDocument();
    expect(
      controls.getByRole('slider', {
        name: messages.writing.appearance.textScale,
      }),
    ).toBeInTheDocument();
    expect(
      controls.getByRole('spinbutton', { name: messages.writing.goal.label }),
    ).toBeInTheDocument();
    expect(
      controls.getByRole('combobox', {
        name: messages.writing.chapterMeta.statusLabel,
      }),
    ).toBeInTheDocument();
    // El alta de separadores vive en la barra del editor, no en el popover.
    expect(
      controls.queryByRole('button', {
        name: messages.writing.chapterMeta.addSeparator,
      }),
    ).not.toBeInTheDocument();

    await user.click(settingsButton());

    expect(settingsPanel()).toBeNull();
    expect(settingsButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('Escape cierra el popover y devuelve el foco al botón de ajustes', async () => {
    installWritingApi();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await openSettings(user);

    const indent = screen.getByRole('checkbox', {
      name: messages.writing.reading.indent,
    });

    indent.focus();
    expect(indent).toHaveFocus();

    await user.keyboard('{Escape}');

    expect(settingsPanel()).toBeNull();
    expect(settingsButton()).toHaveFocus();
  });

  it('un clic fuera de la píldora cierra el popover', async () => {
    installWritingApi();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await openSettings(user);

    expect(settingsPanel()).not.toBeNull();

    fireEvent.mouseDown(document.body);

    expect(settingsPanel()).toBeNull();
  });

  it('entrar en Sin distracciones desde el popover lo cierra y Escape sale', async () => {
    installWritingApi();

    const view = renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();
    const page = view.container.firstElementChild as HTMLElement;

    await openSettings(user);

    await user.click(
      screen.getByRole('checkbox', {
        name: messages.writing.reading.distractionFree,
      }),
    );

    expect(settingsPanel()).toBeNull();
    expect(page).toHaveClass('wc-writing-chapter-page--focus');

    await user.keyboard('{Escape}');

    expect(page).not.toHaveClass('wc-writing-chapter-page--focus');
  });

  it('cambiar de capítulo cierra el popover', async () => {
    installWritingApi();

    const view = renderPage('cap-1');

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await openSettings(user);

    expect(settingsPanel()).not.toBeNull();

    rerenderPage(view, 'cap-2');

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    expect(settingsPanel()).toBeNull();
    expect(settingsButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('la escala de texto se publica en el contenedor del editor', async () => {
    installWritingApi();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();
    const container = editorContainer();

    expect(container.style.getPropertyValue('--wc-writing-text-scale')).toBe(
      '1',
    );

    await openSettings(user);

    fireEvent.change(
      screen.getByRole('slider', {
        name: messages.writing.appearance.textScale,
      }),
      { target: { value: '130' } },
    );

    expect(container.style.getPropertyValue('--wc-writing-text-scale')).toBe(
      '1.3',
    );
  });

  it('el corrector del popover se aplica al área editable', async () => {
    installWritingApi();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await user.click(settingsButton());

    const spell = screen.getByRole('checkbox', {
      name: messages.writing.editor.spellCheck,
    });

    expect(spell).toBeChecked();
    await waitFor(() => {
      expect(editorContent()).toHaveAttribute('spellcheck', 'true');
    });

    await user.click(spell);

    expect(spell).not.toBeChecked();
    await waitFor(() => {
      expect(editorContent()).toHaveAttribute('spellcheck', 'false');
    });
  });
});

describe('objetivo del capítulo', () => {
  it('sin objetivo no hay barra y fijarlo, cambiarlo o quitarlo la actualiza', async () => {
    installWritingApi();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await openSettings(user);

    expect(goalProgress()).not.toBeInTheDocument();

    const input = goalInput();

    await user.type(input, '5');
    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    );

    expect(goalProgress()).toHaveAttribute('aria-valuemax', '5');
    expect(goalProgress()).toHaveAttribute('aria-valuenow', '0');
    expect(goalProgress()).toHaveAttribute(
      'aria-valuetext',
      goalProgressText(0, 5, 0),
    );

    await user.clear(input);
    await user.type(input, '10');
    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    );

    expect(goalProgress()).toHaveAttribute('aria-valuemax', '10');
    expect(goalProgress()).toHaveAttribute('aria-valuenow', '0');
    expect(goalProgress()).toHaveAttribute(
      'aria-valuetext',
      goalProgressText(0, 10, 0),
    );

    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.clear }),
    );

    expect(goalProgress()).not.toBeInTheDocument();
  });

  it('el progreso usa el recuento del último guardado', async () => {
    const chapter = makeChapter();
    let wordCount = 3;
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId, wordCount }), document)),
    );

    installWritingApi({ saveChapter });

    renderPage(chapter.id);

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    // El montaje encola un guardado del documento cargado: con la cola en
    // reposo el recuento guardado ya está disponible.
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 3),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSettings(user);

    await user.type(goalInput(), '5');
    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    );

    expect(goalProgress()).toHaveAttribute('aria-valuenow', '3');
    expect(goalProgress()).toHaveAttribute(
      'aria-valuetext',
      goalProgressText(3, 5, 60),
    );

    wordCount = 7;
    // Editar en el editor pulsa fuera de la píldora: el popover se cierra.
    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 7),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    await openSettings(user);

    expect(goalProgress()).toHaveAttribute('aria-valuenow', '5');
    expect(goalProgress()).toHaveAttribute(
      'aria-valuetext',
      goalProgressText(7, 5, 100),
    );
  });

  it('con objetivo menor que las palabras guardadas el progreso se acota al 100 %', async () => {
    const chapter = makeChapter();
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(
          makeDetail(makeChapter({ id: chapterId, wordCount: 3 }), document),
        ),
    );

    installWritingApi({ saveChapter });

    renderPage(chapter.id);

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 3),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSettings(user);

    await user.type(goalInput(), '2');
    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    );

    expect(goalProgress()).toHaveAttribute('aria-valuemax', '2');
    expect(goalProgress()).toHaveAttribute('aria-valuenow', '2');
    expect(goalProgress()).toHaveAttribute(
      'aria-valuetext',
      goalProgressText(3, 2, 100),
    );
  });

  it('sin palabras guardadas el progreso es 0 %', async () => {
    installWritingApi();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 0),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSettings(user);

    await user.type(goalInput(), '5');
    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    );

    expect(goalProgress()).toHaveAttribute('aria-valuenow', '0');
    expect(goalProgress()).toHaveAttribute(
      'aria-valuetext',
      goalProgressText(0, 5, 0),
    );
  });

  it('un objetivo vacío o no positivo no fija la barra', async () => {
    installWritingApi();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await openSettings(user);

    expect(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    ).toBeDisabled();

    await user.type(goalInput(), '0');

    // Con un valor no positivo el envío sigue deshabilitado.
    expect(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    ).toBeDisabled();

    // Con el envío deshabilitado, Enter no fija nada.
    await user.keyboard('{Enter}');

    expect(goalProgress()).not.toBeInTheDocument();

    // Un envío programático del formulario tampoco: el manejador descarta el
    // borrador no válido en lugar de fijar un objetivo.
    fireEvent.submit(goalInput().closest('form') as HTMLFormElement);

    expect(goalProgress()).not.toBeInTheDocument();
    expect((goalInput() as HTMLInputElement).value).toBe('');
  });

  it('cambiar de capítulo resetea el objetivo', async () => {
    installWritingApi();

    const view = renderPage('cap-1');

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await openSettings(user);

    await user.type(goalInput(), '5');
    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    );

    expect(goalProgress()).not.toBeNull();

    rerenderPage(view, 'cap-2');

    await waitFor(() => {
      expect(goalProgress()).not.toBeInTheDocument();
    });

    // El popover se cierra al cambiar de capítulo: se reabre para comprobar
    // que el campo también vuelve a estar vacío.
    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });
    await openSettings(user);

    expect((goalInput() as HTMLInputElement).value).toBe('');
  });

  it('fijar, cambiar o quitar el objetivo no altera el documento ni autoguarda', async () => {
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    );

    installWritingApi({ saveChapter });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    // Se espera a que la cola quede en reposo para medir solo el efecto del
    // objetivo, igual que con los controles de lectura.
    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 0),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSettings(user);

    const savesAfterLoad = saveChapter.mock.calls.length;
    const before = editorContent().innerHTML;
    const input = goalInput();

    await user.type(input, '5');
    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    );
    await user.clear(input);
    await user.type(input, '10');
    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    );
    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.clear }),
    );

    expect(editorContent().innerHTML).toBe(before);
    expect(screen.getByText(savedIndicator(BASE_TIME, 0))).toBeInTheDocument();
    expect(saveChapter).toHaveBeenCalledTimes(savesAfterLoad);
  });

  it('la píldora reúne guardado y ajustes, y un error conserva el último recuento', async () => {
    const chapter = makeChapter();
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(
          makeDetail(makeChapter({ id: chapterId, wordCount: 4 }), document),
        ),
    );

    installWritingApi({ saveChapter });

    renderPage(chapter.id);

    expect(
      await screen.findByText(
        savedIndicator(BASE_TIME, 4),
        {},
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSettings(user);

    await user.type(goalInput(), '5');
    await user.click(
      screen.getByRole('button', { name: messages.writing.goal.apply }),
    );

    // La píldora siempre muestra el guardado; el progreso vive en el panel.
    const pill = screen.getByRole('group', {
      name: messages.writing.appearance.pillLabel,
    });
    const panel = settingsPanel();

    expect(panel).not.toBeNull();
    expect(pill).toContainElement(
      screen.getByRole('group', { name: messages.writing.autosave.groupLabel }),
    );
    // El separador queda entre el estado del guardado y el botón de ajustes:
    // la píldora se lee como una sola línea compacta.
    const divider = pill.querySelector(
      '.wc-writing-chapter-page__pill-divider',
    );

    expect(divider).toHaveAttribute('aria-hidden', 'true');
    expect(
      screen.getByRole('group', { name: messages.writing.autosave.groupLabel })
        .nextElementSibling,
    ).toBe(divider);
    const lexiconButton = screen.getByRole('button', {
      name: messages.writing.support.lexicon,
    });

    expect(divider?.nextElementSibling).toBe(lexiconButton);
    expect(lexiconButton.nextElementSibling).toBe(settingsButton());
    expect(panel).toContainElement(goalProgress());
    expect(goalProgress()).toHaveAttribute(
      'aria-valuetext',
      goalProgressText(4, 5, 80),
    );

    saveChapter.mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'));

    // Editar en el editor pulsa fuera de la píldora: el popover se cierra.
    await user.click(
      screen.getByRole('button', { name: messages.writing.editor.dialogue }),
    );

    expect(
      await screen.findByRole('alert', {}, { timeout: 3_000 }),
    ).toHaveTextContent(messages.writing.autosave.error);

    // El error sustituye al indicador; al reabrir, el progreso mantiene el
    // último recuento válido en lugar de vaciarse.
    expect(
      screen.queryByText(savedIndicator(BASE_TIME, 4)),
    ).not.toBeInTheDocument();

    await openSettings(user);

    expect(goalProgress()).toHaveAttribute('aria-valuenow', '4');
    expect(goalProgress()).toHaveAttribute(
      'aria-valuetext',
      goalProgressText(4, 5, 80),
    );
  });
});

describe('estado y separadores del capítulo', () => {
  function statusSelect(): HTMLElement {
    return screen.getByRole('combobox', {
      name: messages.writing.chapterMeta.statusLabel,
    });
  }

  /** Abre el menú «⋯» de la barra de novela. */
  async function openMoreOptions(
    user: ReturnType<typeof userEvent.setup>,
  ): Promise<void> {
    await user.click(
      screen.getByRole('button', {
        name: messages.entities.editor.moreOptions,
      }),
    );
  }

  /** Ítem del menú «⋯» que inserta un separador de escena. */
  function sceneSeparatorItem(): HTMLElement {
    return screen.getByRole('menuitem', {
      name: messages.entities.editor.sceneSeparator,
    });
  }

  /** Inserta un separador desde el menú «⋯» de la barra de novela. */
  async function addSeparatorFromToolbar(
    user: ReturnType<typeof userEvent.setup>,
  ): Promise<void> {
    await openMoreOptions(user);
    await user.click(sceneSeparatorItem());
  }

  /** Cantidad de marcadores de separador visibles en el editor. */
  function markerCount(): number {
    return (editorContent().textContent?.match(/⁂/g) ?? []).length;
  }

  /** Texto de cada bloque de primer nivel del documento del editor. */
  function blockTexts(): string[] {
    return Array.from(editorContent().children).map(
      (block) => block.textContent ?? '',
    );
  }

  /** Botones «Quitar» de la lista de separadores del popover. */
  function removeButtons(): HTMLElement[] {
    return screen.queryAllByRole('button', {
      name: new RegExp(
        `^${messages.writing.chapterMeta.removeSeparatorNamed('').trim()}`,
      ),
    });
  }

  /**
   * Coloca el cursor, o una selección, en un bloque de primer nivel.
   *
   * ProseMirror sincroniza su estado desde la selección del DOM al recibir
   * `selectionchange`, el mismo camino que recorre un clic real.
   */
  function placeSelection(blockIndex: number, from = 0, to = from): void {
    const block = editorContent().children[blockIndex];
    const text = block?.firstChild;

    if (!(text instanceof Text)) {
      throw new Error(`El bloque ${blockIndex} no tiene nodo de texto.`);
    }

    const range = document.createRange();

    range.setStart(text, from);
    range.setEnd(text, to);

    const selection = window.getSelection();

    if (selection === null) {
      throw new Error('jsdom no expone la selección del documento.');
    }

    editorContent().focus();
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }

  it('cambia el estado y lo conserva al reabrir el capítulo', async () => {
    let status: WritingChapterStatus = 'draft';
    const getChapter = vi.fn(async ({ chapterId }: WritingChapterGetInput) =>
      ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { status })),
    );
    const setChapterStatus = vi.fn(
      async ({ chapterId, status: next }: WritingChapterSetStatusInput) => {
        status = next;

        return ipcOk(
          makeDetail(makeChapter({ id: chapterId }), null, { status: next }),
        );
      },
    );

    installWritingApi({ getChapter, setChapterStatus });

    const view = renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await openSettings(user);

    await user.selectOptions(statusSelect(), 'in-review');

    expect(setChapterStatus).toHaveBeenCalledWith({
      worldId: WORLD_A,
      bookId: BOOK_A,
      chapterId: 'cap-1',
      status: 'in-review',
    });
    expect(statusSelect()).toHaveValue('in-review');

    view.unmount();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });
    await openSettings(user);

    await waitFor(() => {
      expect(statusSelect()).toHaveValue('in-review');
    });
  });

  it('añade y quita separadores sin corromper el documento', async () => {
    const setChapterSeparators = vi.fn(
      async ({ chapterId, separators }: WritingChapterSetSeparatorsInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { separators })),
    );
    const saveChapter = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    );

    installWritingApi({ saveChapter, setChapterSeparators });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await addSeparatorFromToolbar(user);

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('⁂');
    });

    const added: readonly WritingSceneSeparator[] =
      setChapterSeparators.mock.calls[0]?.[0]?.separators ?? [];

    expect(added).toHaveLength(1);
    expect(added[0]?.id).not.toBe('');
    expect(added[0]?.blockIndex).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(added[0]?.blockIndex)).toBe(true);

    await waitFor(
      () => {
        expect(
          JSON.stringify(saveChapter.mock.calls.at(-1)?.[0]?.document),
        ).toContain('⁂');
      },
      { timeout: 3_000 },
    );

    // La lista de separadores vive en el popover; el alta ya no se duplica
    // allí.
    await openSettings(user);

    expect(
      screen.queryByRole('button', {
        name: messages.writing.chapterMeta.addSeparator,
      }),
    ).not.toBeInTheDocument();

    const blockIndex = added[0]?.blockIndex ?? 0;
    const remove = screen.getByRole('button', {
      name: messages.writing.chapterMeta.removeSeparatorNamed(
        formats.formatNumber(blockIndex + 1),
      ),
    });

    await waitFor(() => {
      expect(remove).toBeEnabled();
    });

    await user.click(remove);

    await waitFor(() => {
      expect(editorContent()).not.toHaveTextContent('⁂');
      expect(setChapterSeparators.mock.calls.at(-1)?.[0]?.separators).toEqual(
        [],
      );
    });

    // El autoguardado termina de persistir el documento ya sin el marcador.
    await waitFor(
      () => {
        expect(
          JSON.stringify(saveChapter.mock.calls.at(-1)?.[0]?.document),
        ).not.toContain('⁂');
      },
      { timeout: 3_000 },
    );

    // El botón de quitar desaparece: el foco vuelve al disparador del popover.
    await waitFor(() => {
      expect(settingsButton()).toHaveFocus();
    });
  });

  it('insertar un separador desplaza los separadores posteriores', async () => {
    const setChapterSeparators = vi.fn(
      async ({ chapterId, separators }: WritingChapterSetSeparatorsInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { separators })),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Uno\n⁂\nDos'),
            { separators: [{ id: 'sep-1', blockIndex: 1 }] },
          ),
        ),
      setChapterSeparators,
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Dos');
    });

    const user = userEvent.setup();

    // Sin mover el cursor: la selección inicial está en el bloque 0, así que
    // el alta inserta en el índice 1.
    await addSeparatorFromToolbar(user);

    await waitFor(() => {
      expect(setChapterSeparators).toHaveBeenCalled();
    });

    const saved = setChapterSeparators.mock.calls.at(-1)?.[0]?.separators ?? [];
    const added = saved.find((separator) => separator.id !== 'sep-1');

    expect(saved).toHaveLength(2);
    expect(saved).toContainEqual({ id: 'sep-1', blockIndex: 2 });
    expect(added?.id).not.toBe('');
    expect(added?.blockIndex).toBe(1);
    expect(markerCount()).toBe(2);
  });

  it('el detalle de las APIs de metadatos no pisa el borrador', async () => {
    const setChapterStatus = vi.fn(
      async ({ chapterId }: WritingChapterSetStatusInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Texto pisado'),
            { status: 'in-review' },
          ),
        ),
    );
    const setChapterSeparators = vi.fn(
      async ({ chapterId, separators }: WritingChapterSetSeparatorsInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Texto pisado'),
            { separators },
          ),
        ),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Texto original'),
          ),
        ),
      setChapterStatus,
      setChapterSeparators,
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Texto original');
    });

    const user = userEvent.setup();

    await openSettings(user);

    await user.selectOptions(statusSelect(), 'in-review');

    await waitFor(() => {
      expect(setChapterStatus).toHaveBeenCalled();
      expect(statusSelect()).toBeEnabled();
    });

    expect(editorContent()).toHaveTextContent('Texto original');
    expect(editorContent()).not.toHaveTextContent('Texto pisado');

    await addSeparatorFromToolbar(user);

    await waitFor(() => {
      expect(setChapterSeparators).toHaveBeenCalled();
    });
    expect(markerCount()).toBe(1);

    expect(editorContent()).toHaveTextContent('Texto original');
    expect(editorContent()).not.toHaveTextContent('Texto pisado');
  });

  it('quitar el único separador deja un documento válido', async () => {
    const setChapterSeparators = vi.fn(
      async ({ chapterId, separators }: WritingChapterSetSeparatorsInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { separators })),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(makeChapter({ id: chapterId }), richDocument('⁂'), {
            separators: [{ id: 'sep-1', blockIndex: 0 }],
          }),
        ),
      setChapterSeparators,
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('⁂');
    });

    const user = userEvent.setup();

    await openSettings(user);

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapterMeta.removeSeparatorNamed(
          formats.formatNumber(1),
        ),
      }),
    );

    await waitFor(() => {
      expect(setChapterSeparators.mock.calls.at(-1)?.[0]?.separators).toEqual(
        [],
      );
    });

    // Un documento sin bloques es inválido: queda un único párrafo vacío.
    expect(editorContent().querySelectorAll('p')).toHaveLength(1);
    expect(editorContent()).not.toHaveTextContent('⁂');

    // Tras quitar el último separador el foco vuelve al disparador del popover.
    await waitFor(() => {
      expect(settingsButton()).toHaveFocus();
    });
  });

  it('quitar un separador intermedio reindexa los posteriores', async () => {
    const setChapterSeparators = vi.fn(
      async ({ chapterId, separators }: WritingChapterSetSeparatorsInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { separators })),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Uno\n⁂\nDos\n⁂\nTres'),
            {
              separators: [
                { id: 'sep-1', blockIndex: 1 },
                { id: 'sep-2', blockIndex: 3 },
              ],
            },
          ),
        ),
      setChapterSeparators,
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Tres');
    });

    const user = userEvent.setup();

    await openSettings(user);

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapterMeta.removeSeparatorNamed(
          formats.formatNumber(2),
        ),
      }),
    );

    await waitFor(() => {
      expect(setChapterSeparators).toHaveBeenCalledWith(
        expect.objectContaining({
          worldId: WORLD_A,
          bookId: BOOK_A,
          chapterId: 'cap-1',
          separators: [{ id: 'sep-2', blockIndex: 2 }],
        }),
      );
    });

    expect(editorContent()).toHaveTextContent('Uno');
    expect(editorContent()).toHaveTextContent('Dos');
    expect(editorContent()).toHaveTextContent('Tres');
    expect(markerCount()).toBe(1);
  });

  it('un separador cuyo bloque ya no es el marcador se retira de la lista al cargar', async () => {
    const setChapterSeparators = vi.fn(
      async ({ chapterId, separators }: WritingChapterSetSeparatorsInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { separators })),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Uno\nDos\nTres'),
            { separators: [{ id: 'sep-1', blockIndex: 1 }] },
          ),
        ),
      setChapterSeparators,
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Dos');
    });

    const before = editorContent().innerHTML;

    // La reconciliación con el documento descarta el metadato huérfano sin
    // esperar a que el usuario pulse «Quitar».
    await waitFor(() => {
      expect(setChapterSeparators.mock.calls.at(-1)?.[0]?.separators).toEqual(
        [],
      );
    });

    expect(editorContent().innerHTML).toBe(before);
    expect(editorContent()).toHaveTextContent('Dos');

    const user = userEvent.setup();

    await openSettings(user);

    expect(
      screen.getByText(messages.writing.chapterMeta.separatorsEmpty),
    ).toBeInTheDocument();
    expect(removeButtons()).toHaveLength(0);
  });

  it('un error al guardar los separadores avisa y conserva el marcador', async () => {
    installWritingApi({
      setChapterSeparators: async () => ipcErr('INTERNAL_ERROR'),
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await addSeparatorFromToolbar(user);

    // El aviso de la lista de separadores vive en el popover de ajustes.
    await openSettings(user);

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(
      messages.writing.chapterMeta.separatorsError,
    );
    expect(editorContent()).toHaveTextContent('⁂');
  });

  it('un error al cambiar el estado revierte el select y avisa', async () => {
    installWritingApi({
      setChapterStatus: async () => ipcErr('INTERNAL_ERROR'),
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await openSettings(user);

    await user.selectOptions(statusSelect(), 'in-review');

    await waitFor(() => {
      expect(statusSelect()).toHaveValue('draft');
    });
    expect(
      await screen.findByText(messages.writing.chapterMeta.statusError),
    ).toBeInTheDocument();
  });

  it('añadir un separador desde la barra devuelve el foco al editor', async () => {
    installWritingApi();

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await addSeparatorFromToolbar(user);

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('⁂');
    });
    // El menú se cierra con el foco en su disparador y la acción lo devuelve
    // al área editable.
    await waitFor(() => {
      expect(editorContent()).toHaveFocus();
    });
  });

  it('deshacer tras insertar dos separadores revierte solo el último y rehacer lo restaura', async () => {
    const setChapterSeparators = vi.fn(
      async ({ chapterId, separators }: WritingChapterSetSeparatorsInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { separators })),
    );

    installWritingApi({ setChapterSeparators });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await addSeparatorFromToolbar(user);
    await waitFor(() => {
      expect(markerCount()).toBe(1);
    });

    await addSeparatorFromToolbar(user);
    await waitFor(() => {
      expect(markerCount()).toBe(2);
    });
    await waitFor(() => {
      expect(editorContent()).toHaveFocus();
    });

    // Cada separador cierra el historial: Ctrl+Z deshace solo el segundo.
    await user.keyboard('{Control>}z{/Control}');

    await waitFor(() => {
      expect(markerCount()).toBe(1);
    });
    // La reconciliación con el documento persiste la lista real, no la de dos.
    await waitFor(() => {
      expect(
        setChapterSeparators.mock.calls.at(-1)?.[0]?.separators,
      ).toHaveLength(1);
    });

    await openSettings(user);

    expect(removeButtons()).toHaveLength(1);

    // Rehacer: el popover sigue abierto y el atajo vuelve al editor.
    act(() => {
      editorContent().focus();
    });
    await user.keyboard('{Control>}y{/Control}');

    await waitFor(() => {
      expect(markerCount()).toBe(2);
    });
    await waitFor(() => {
      expect(
        setChapterSeparators.mock.calls.at(-1)?.[0]?.separators,
      ).toHaveLength(2);
    });
    expect(removeButtons()).toHaveLength(2);
  });

  it('inserta el separador tras el bloque del cursor en medio del documento', async () => {
    const setChapterSeparators = vi.fn(
      async ({ chapterId, separators }: WritingChapterSetSeparatorsInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { separators })),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Uno\nDos\n⁂\nTres'),
            { separators: [{ id: 'sep-1', blockIndex: 2 }] },
          ),
        ),
      setChapterSeparators,
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Tres');
    });

    const user = userEvent.setup();

    // Cursor en «Dos» (bloque 1): el alta cae en el índice 2 y desplaza el
    // separador que ya estaba ahí.
    placeSelection(1, 1);

    await addSeparatorFromToolbar(user);

    await waitFor(() => {
      expect(setChapterSeparators).toHaveBeenCalled();
    });

    const saved = setChapterSeparators.mock.calls.at(-1)?.[0]?.separators ?? [];
    const added = saved.find((separator) => separator.id !== 'sep-1');

    expect(saved).toHaveLength(2);
    expect(saved).toContainEqual({ id: 'sep-1', blockIndex: 3 });
    expect(added?.blockIndex).toBe(2);
    expect(blockTexts()).toEqual(['Uno', 'Dos', '⁂', '⁂', 'Tres']);
  });

  it('inserta el separador al final cuando el cursor está en el último bloque', async () => {
    const setChapterSeparators = vi.fn(
      async ({ chapterId, separators }: WritingChapterSetSeparatorsInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { separators })),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Uno\nDos\nTres'),
          ),
        ),
      setChapterSeparators,
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Tres');
    });

    const user = userEvent.setup();

    placeSelection(2, 1);

    await addSeparatorFromToolbar(user);

    await waitFor(() => {
      expect(setChapterSeparators).toHaveBeenCalled();
    });

    const saved = setChapterSeparators.mock.calls.at(-1)?.[0]?.separators ?? [];

    expect(saved).toHaveLength(1);
    expect(saved[0]?.blockIndex).toBe(3);
    expect(blockTexts()).toEqual(['Uno', 'Dos', 'Tres', '⁂']);
  });

  it('con texto seleccionado inserta tras el bloque de la selección', async () => {
    const setChapterSeparators = vi.fn(
      async ({ chapterId, separators }: WritingChapterSetSeparatorsInput) =>
        ipcOk(makeDetail(makeChapter({ id: chapterId }), null, { separators })),
    );

    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(
            makeChapter({ id: chapterId }),
            richDocument('Uno\nDos\nTres'),
          ),
        ),
      setChapterSeparators,
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Tres');
    });

    const user = userEvent.setup();

    // «os» seleccionado dentro de «Dos»: el separador cae tras el bloque 1.
    placeSelection(1, 1, 3);

    await addSeparatorFromToolbar(user);

    await waitFor(() => {
      expect(setChapterSeparators).toHaveBeenCalled();
    });

    const saved = setChapterSeparators.mock.calls.at(-1)?.[0]?.separators ?? [];

    expect(saved).toHaveLength(1);
    expect(saved[0]?.blockIndex).toBe(2);
    expect(blockTexts()).toEqual(['Uno', 'Dos', '⁂', 'Tres']);
  });
});

describe('nota del capítulo', () => {
  function noteField(): HTMLElement {
    return screen.getByRole('textbox', {
      name: messages.writing.marginNotes.label,
    });
  }

  it('carga la nota guardada del capítulo en el lateral', async () => {
    installWritingApi({
      getChapter: async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(
          makeDetail(makeChapter({ id: chapterId }), null, {
            authorNote: 'Mara duda antes de cruzar.',
          }),
        ),
    });

    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    expect(noteField()).toHaveValue('Mara duda antes de cruzar.');
    expect(noteField()).toHaveAttribute(
      'maxlength',
      String(WRITING_CHAPTER_NOTE_MAX_LENGTH),
    );
  });

  it('guarda la nota editada y la conserva al reabrir el capítulo', async () => {
    let stored: string | null = null;
    const setChapterNote = vi.fn(
      async ({ chapterId, note }: WritingChapterNoteInput) => {
        stored = note;

        return ipcOk(
          makeDetail(makeChapter({ id: chapterId }), null, {
            authorNote: note,
          }),
        );
      },
    );
    const getChapter = vi.fn(async ({ chapterId }: WritingChapterGetInput) =>
      ipcOk(
        makeDetail(
          makeChapter({ id: chapterId }),
          richDocument('Texto estable'),
          { authorNote: stored },
        ),
      ),
    );

    installWritingApi({ getChapter, setChapterNote });

    const view = renderPage();
    const user = userEvent.setup();

    await waitFor(() => {
      expect(editorContent()).toHaveTextContent('Texto estable');
    });

    await user.type(noteField(), 'Apuntar el faro');

    await waitFor(
      () => {
        expect(setChapterNote).toHaveBeenCalledWith({
          worldId: WORLD_A,
          bookId: BOOK_A,
          chapterId: 'cap-1',
          note: 'Apuntar el faro',
        });
      },
      { timeout: 3_000 },
    );
    expect(
      await screen.findByText(messages.writing.marginNotes.saved),
    ).toBeInTheDocument();

    view.unmount();
    renderPage();

    await waitFor(() => {
      expect(noteField()).toHaveValue('Apuntar el faro');
    });
    // La nota es metadato: el documento del capítulo no se toca.
    expect(editorContent()).toHaveTextContent('Texto estable');
  });

  it('un error de IPC en la nota avisa y permite reintentar', async () => {
    const user = userEvent.setup();
    const setChapterNote = vi
      .fn()
      .mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'))
      .mockImplementation(
        async ({ chapterId, note }: WritingChapterNoteInput) =>
          ipcOk(
            makeDetail(makeChapter({ id: chapterId }), null, {
              authorNote: note,
            }),
          ),
      );

    installWritingApi({ setChapterNote });
    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    await user.type(noteField(), 'Una duda');

    expect(
      await screen.findByText(messages.writing.marginNotes.error),
    ).toBeInTheDocument();
    expect(noteField()).toHaveValue('Una duda');

    await user.click(
      screen.getByRole('button', { name: messages.writing.marginNotes.retry }),
    );

    await waitFor(
      () => {
        expect(setChapterNote).toHaveBeenCalledTimes(2);
      },
      { timeout: 3_000 },
    );
  });

  it('cambiar de capítulo guarda el borrador anterior y carga la nota del nuevo', async () => {
    const setChapterNote = vi.fn(
      async ({ chapterId, note }: WritingChapterNoteInput) =>
        ipcOk(
          makeDetail(makeChapter({ id: chapterId }), null, {
            authorNote: note,
          }),
        ),
    );
    const getChapter = vi.fn(async ({ chapterId }: WritingChapterGetInput) =>
      ipcOk(
        makeDetail(makeChapter({ id: chapterId }), null, {
          authorNote:
            chapterId === 'cap-2' ? 'Nota del capítulo dos' : 'Nota del uno',
        }),
      ),
    );

    installWritingApi({ getChapter, setChapterNote });

    const view = renderPage('cap-1');

    await waitFor(() => {
      expect(noteField()).toHaveValue('Nota del uno');
    });

    const user = userEvent.setup();

    await user.type(noteField(), ' y algo más');

    // Sin esperar al debounce: el desmontaje del cambio de capítulo lo fuerza.
    rerenderPage(view, 'cap-2');

    await waitFor(() => {
      expect(setChapterNote).toHaveBeenCalledWith(
        expect.objectContaining({
          chapterId: 'cap-1',
          note: 'Nota del uno y algo más',
        }),
      );
    });
    await waitFor(() => {
      expect(noteField()).toHaveValue('Nota del capítulo dos');
    });
  });
});

describe('léxico del mundo en el capítulo', () => {
  function lexiconButton(): HTMLElement {
    return screen.getByRole('button', {
      name: messages.writing.support.lexicon,
    });
  }

  /** Panel del léxico montado en la columna de apoyo, o `null` si está cerrado. */
  function lexiconPanel(): HTMLElement | null {
    return screen.queryByRole('group', {
      name: messages.writing.lexicon.title,
    });
  }

  function supportColumn(): HTMLElement {
    const column = document.querySelector<HTMLElement>(
      '.wc-writing-chapter-page__support',
    );

    if (column === null) {
      throw new Error('No se montó la columna de apoyo.');
    }

    return column;
  }

  function supportBody(): HTMLElement {
    const body = document.querySelector<HTMLElement>(
      '.wc-writing-chapter-page__support-body',
    );

    if (body === null) {
      throw new Error('No se montó el cuerpo de la columna de apoyo.');
    }

    return body;
  }

  it('abre el léxico apilado bajo las notas solo al pulsarlo', async () => {
    const user = userEvent.setup();
    const entry = makeLexiconEntry({ term: 'Aurelia' });
    const listLexicon = vi.fn(async () =>
      ipcOk<readonly WritingLexiconEntry[]>([entry]),
    );

    installWritingApi({ listLexicon });
    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    // El acceso es secundario: nada se pide hasta abrirlo.
    expect(listLexicon).not.toHaveBeenCalled();
    expect(lexiconButton()).toHaveAttribute('aria-expanded', 'false');
    expect(lexiconPanel()).toBeNull();

    await user.click(lexiconButton());

    expect(await screen.findByText(entry.term)).toBeInTheDocument();
    expect(listLexicon).toHaveBeenCalledWith({ worldId: WORLD_A });
    expect(lexiconButton()).toHaveAttribute('aria-expanded', 'true');

    const panel = lexiconPanel();

    if (panel === null) {
      throw new Error('El léxico no se abrió en la columna de apoyo.');
    }

    // Vive en el cuerpo del lateral, justo después de la tarjeta de notas.
    expect(supportBody()).toContainElement(panel);
    expect(panel.previousElementSibling).toHaveClass('wc-writing-margin-notes');
  });

  it('el botón alterna el panel y expone aria-expanded y aria-controls', async () => {
    installWritingApi();
    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    expect(lexiconButton()).not.toHaveAttribute('aria-controls');

    await user.click(lexiconButton());

    const panel = lexiconPanel();

    if (panel === null) {
      throw new Error('El léxico no se abrió.');
    }

    expect(lexiconButton()).toHaveAttribute('aria-expanded', 'true');
    expect(lexiconButton()).toHaveAttribute('aria-controls', panel.id);

    await user.click(lexiconButton());

    expect(lexiconPanel()).toBeNull();
    expect(lexiconButton()).toHaveAttribute('aria-expanded', 'false');
    expect(lexiconButton()).not.toHaveAttribute('aria-controls');
  });

  it('con el lateral plegado, el botón lo despliega y muestra el léxico', async () => {
    installWritingApi();
    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.support.collapse }),
    );

    expect(supportColumn()).toHaveAttribute('data-open', 'false');

    // El cuerpo del lateral ya no se oculta: lo que se pliega es la tarjeta
    // de notas, declarada por su propio botón de despliegue.
    const expand = screen.getByRole('button', {
      name: messages.writing.support.expand,
    });
    const notesBody = document.getElementById(
      expand.getAttribute('aria-controls') ?? '',
    );

    expect(notesBody).toHaveAttribute('hidden');

    await user.click(lexiconButton());

    expect(supportColumn()).toHaveAttribute('data-open', 'true');
    expect(notesBody).not.toHaveAttribute('hidden');
    expect(lexiconPanel()).not.toBeNull();
    expect(lexiconButton()).toHaveAttribute('aria-expanded', 'true');
  });

  it('plegar el lateral cierra el léxico y lo deja reabrible al desplegarlo', async () => {
    installWritingApi();
    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await user.click(lexiconButton());
    await screen.findByText(messages.writing.lexicon.emptyTitle);

    // El plegado por teclado del lateral no puede dejar el botón anunciando
    // un panel expandido que ya no está montado.
    const collapse = screen.getByRole('button', {
      name: messages.writing.support.collapse,
    });

    collapse.focus();
    await user.keyboard('{Enter}');

    expect(supportColumn()).toHaveAttribute('data-open', 'false');
    expect(lexiconPanel()).toBeNull();
    expect(lexiconButton()).toHaveAttribute('aria-expanded', 'false');

    await user.click(
      screen.getByRole('button', { name: messages.writing.support.expand }),
    );
    await user.click(lexiconButton());

    expect(
      await screen.findByText(messages.writing.lexicon.emptyTitle),
    ).toBeInTheDocument();
    expect(lexiconButton()).toHaveAttribute('aria-expanded', 'true');
  });

  it('Escape desde el botón de la píldora cierra el léxico sin mover el foco', async () => {
    installWritingApi();
    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await user.click(lexiconButton());
    await screen.findByText(messages.writing.lexicon.emptyTitle);

    // El clic no mueve el foco: sigue en el botón de la píldora.
    expect(lexiconButton()).toHaveFocus();

    await user.keyboard('{Escape}');

    expect(lexiconPanel()).toBeNull();
    expect(lexiconButton()).toHaveFocus();
  });

  it('Escape dentro del panel lo cierra y devuelve el foco al botón de la píldora', async () => {
    installWritingApi();
    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await user.click(lexiconButton());
    await screen.findByText(messages.writing.lexicon.emptyTitle);

    const composer = screen.getByRole('textbox', {
      name: messages.writing.lexicon.compose.label,
    });

    composer.focus();
    expect(composer).toHaveFocus();

    await user.keyboard('{Escape}');

    expect(lexiconPanel()).toBeNull();
    expect(lexiconButton()).toHaveFocus();
  });

  it('un clic fuera del panel y del botón lo cierra', async () => {
    installWritingApi();
    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await user.click(lexiconButton());
    await screen.findByText(messages.writing.lexicon.emptyTitle);

    fireEvent.mouseDown(document.body);

    expect(lexiconPanel()).toBeNull();
  });

  it('cambiar de capítulo cierra el léxico', async () => {
    installWritingApi();

    const view = renderPage('cap-1');

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await user.click(lexiconButton());
    await screen.findByText(messages.writing.lexicon.emptyTitle);

    rerenderPage(view, 'cap-2');

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    expect(lexiconPanel()).toBeNull();
    expect(lexiconButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('plegar el léxico desde el propio panel lo cierra y actualiza la píldora', async () => {
    installWritingApi();
    renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();

    await user.click(lexiconButton());
    await screen.findByText(messages.writing.lexicon.emptyTitle);

    // La gestión interna del panel sigue disponible desde la página.
    await user.click(
      screen.getByRole('button', { name: messages.writing.lexicon.collapse }),
    );

    expect(lexiconPanel()).toBeNull();
    expect(lexiconButton()).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('columna de apoyo del capítulo', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia');
  });

  function supportColumn(container: HTMLElement): HTMLElement {
    const column = container.querySelector<HTMLElement>(
      '.wc-writing-chapter-page__support',
    );

    if (column === null) {
      throw new Error('No se montó la columna de apoyo.');
    }

    return column;
  }

  it('monta la tarjeta de nota en la columna y el acceso al léxico en la píldora', async () => {
    installWritingApi();

    const view = renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const column = supportColumn(view.container);

    expect(column).toHaveAttribute('data-open', 'true');
    expect(
      screen.getByRole('textbox', { name: messages.writing.marginNotes.label }),
    ).toBeInTheDocument();

    // La tarjeta de notas pliega su propio cuerpo desde su cabecera: el
    // léxico ya no vive ahí.
    const card = column.querySelector<HTMLElement>('.wc-writing-margin-notes');

    if (card === null) {
      throw new Error('No se montó la tarjeta de notas.');
    }

    // Arranca arriba del todo: nada la precede dentro de la columna, así que
    // su borde superior coincide con el del panel de capítulos.
    expect(column.firstElementChild).toBe(
      column.querySelector('.wc-writing-chapter-page__support-body'),
    );
    expect(
      column.querySelector('.wc-writing-chapter-page__support-body')
        ?.firstElementChild,
    ).toBe(card);

    expect(
      within(card).getByRole('button', {
        name: messages.writing.support.collapse,
      }),
    ).toBeInTheDocument();
    expect(
      within(card).queryByRole('button', {
        name: messages.writing.support.lexicon,
      }),
    ).toBeNull();

    const pill = view.container.querySelector<HTMLElement>(
      '.wc-writing-chapter-page__pill',
    );

    if (pill === null) {
      throw new Error('No se montó la píldora de herramientas.');
    }

    const lexiconButton = within(pill).getByRole('button', {
      name: messages.writing.support.lexicon,
    });

    expect(lexiconButton).toHaveClass('wc-writing-chapter-page__pill-lexicon');
    expect(lexiconButton).toHaveAttribute('aria-expanded', 'false');
  });

  it('plegar la columna devuelve el ancho y conserva la nota escrita', async () => {
    installWritingApi();

    const view = renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    const user = userEvent.setup();
    const field = screen.getByRole('textbox', {
      name: messages.writing.marginNotes.label,
    });

    await user.type(field, 'Una nota sin guardar');

    const collapse = screen.getByRole('button', {
      name: messages.writing.support.collapse,
    });

    // El control es solo-icono: el nombre accesible lo aporta aria-label y el
    // chevron vive en un contenedor decorativo.
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(collapse.textContent).toBe('');
    expect(collapse.querySelector('[aria-hidden="true"] svg')).not.toBeNull();

    await user.click(collapse);

    const column = supportColumn(view.container);

    expect(column).toHaveAttribute('data-open', 'false');
    // Plegada, la columna solo deja su cabecera y el botón de despliegue.
    const expand = screen.getByRole('button', {
      name: messages.writing.support.expand,
    });

    expect(expand).toBeInTheDocument();
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    // El botón de despliegue es el mismo control que se pulsó, ya reetiquetado:
    // conserva el foco.
    expect(expand).toHaveFocus();
    expect(expand.textContent).toBe('');
    expect(expand.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
    expect(
      screen.queryByRole('textbox', {
        name: messages.writing.marginNotes.label,
      }),
    ).toBeNull();

    const body = document.getElementById(
      expand.getAttribute('aria-controls') ?? '',
    );

    // El cuerpo se oculta, no se desmonta: la tarjeta conserva su estado.
    expect(body).toHaveAttribute('hidden');

    await user.click(expand);

    expect(column).toHaveAttribute('data-open', 'true');
    expect(body).not.toHaveAttribute('hidden');
    expect(
      screen.getByRole('textbox', {
        name: messages.writing.marginNotes.label,
      }),
    ).toHaveValue('Una nota sin guardar');
  });

  it('en ventanas estrechas arranca plegada', async () => {
    const matchMedia = vi.fn(() => ({
      matches: true,
      media: '(max-width: 72rem)',
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: matchMedia,
    });
    installWritingApi();

    const view = renderPage();

    await waitFor(() => {
      expect(editorContent()).toBeInTheDocument();
    });

    expect(matchMedia).toHaveBeenCalledWith('(max-width: 72rem)');
    expect(supportColumn(view.container)).toHaveAttribute('data-open', 'false');

    const expand = screen.getByRole('button', {
      name: messages.writing.support.expand,
    });

    expect(expand).toBeInTheDocument();
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(expand.textContent).toBe('');
    expect(expand.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
    // La tarjeta no es accesible mientras el cuerpo está plegado.
    expect(
      document.getElementById(expand.getAttribute('aria-controls') ?? ''),
    ).toHaveAttribute('hidden');
    expect(
      screen.queryByRole('textbox', {
        name: messages.writing.marginNotes.label,
      }),
    ).toBeNull();
    // El acceso al léxico sigue en la píldora aunque el lateral arranque
    // plegado: abrirlo despliega la columna.
    expect(
      screen.getByRole('button', { name: messages.writing.support.lexicon }),
    ).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('paneles laterales fijos del capítulo', () => {
  it('se fijan bajo el armazón y acotan su alto al viewport útil', () => {
    // jsdom no calcula layout: se fija el contrato CSS que mantiene visibles
    // capítulos y apoyo al desplazar el capítulo. La revisión visual pertenece
    // al arnés de e2e.
    const chapters = cssBlock('.wc-writing-chapter-page__chapters');
    const support = cssBlock('.wc-writing-chapter-page__support');

    for (const column of [chapters, support]) {
      expect(column).toMatch(/position:\s*sticky/);
      // El anclaje deriva del hueco reservado a la barra de formato, no
      // directamente del armazón.
      expect(column).toMatch(
        /inset-block-start:\s*var\(--wc-writing-panels-offset\)/,
      );
      // El alto se acota al útil de la ventana: las listas largas scrollean
      // dentro del panel sin empujar la hoja.
      expect(column).toMatch(
        /max-block-size:\s*var\(--wc-writing-viewport-block-size\)/,
      );
    }

    // Plegadas no reservan ancho ni se fijan.
    expect(
      cssBlock(".wc-writing-chapter-page__chapters[data-open='false']"),
    ).toMatch(/position:\s*static/);
    expect(
      cssBlock(".wc-writing-chapter-page__support[data-open='false']"),
    ).toMatch(/position:\s*static/);
  });

  it('plegada reduce la nota al botón y desplegada conserva la tarjeta', () => {
    // jsdom no calcula layout: se fija el contrato CSS del plegado de la
    // tarjeta de nota. La revisión visual pertenece al arnés de e2e.
    const base = cssBlock('.wc-writing-margin-notes');
    const collapsed = cssBlock(".wc-writing-margin-notes[data-open='false']");

    // Plegada: padding mínimo y sin superficie flotante; se libera del
    // estirado de la columna para medir solo el botón de despliegue.
    expect(collapsed).toMatch(/align-self:\s*flex-start/);
    expect(collapsed).toMatch(/inline-size:\s*auto/);
    expect(collapsed).toMatch(/padding:\s*var\(--space-1\)/);
    expect(collapsed).toMatch(/border-color:\s*transparent/);
    expect(collapsed).toMatch(/background-color:\s*transparent/);
    expect(collapsed).toMatch(/box-shadow:\s*none/);

    // Desplegada conserva la tarjeta: borde, fondo elevado y sombra.
    expect(base).toMatch(/border:\s*1px solid var\(--border\)/);
    expect(base).toMatch(/background-color:\s*var\(--surface-raised\)/);
    expect(base).toMatch(/box-shadow:\s*var\(--shadow-2\)/);
  });

  it('la columna de apoyo arranca a la misma altura que la de capítulos', () => {
    // jsdom no calcula layout: se fija el contrato CSS que mantiene alineada
    // la primera tarjeta de apoyo (notas) con el borde superior de capítulos.
    const chapters = cssBlock('.wc-writing-chapter-page__chapters');
    const support = cssBlock('.wc-writing-chapter-page__support');

    // Las dos columnas se liberan del estirado de la fila y comparten el
    // mismo punto de anclaje sticky.
    for (const column of [chapters, support]) {
      expect(column).toMatch(/align-self:\s*start/);
      expect(column).toMatch(
        /inset-block-start:\s*var\(--wc-writing-panels-offset\)/,
      );
      // El mismo hueco en flujo para ambas: la alineación se mantiene al
      // arrancar (margen) y al desplazar (anclaje).
      expect(column).toMatch(
        /margin-block-start:\s*var\(--wc-writing-panels-gap\)/,
      );
    }
  });

  it('en ventanas estrechas deja de fijarse al apilarse bajo la hoja', () => {
    const css = readFileSync('src/renderer/styles/writing.css', 'utf8');
    const stacked =
      /@media \(max-width: 72rem\)[\s\S]*?\.wc-writing-chapter-page__chapters,\s*\.wc-writing-chapter-page__support\s*\{([^}]*)\}/.exec(
        css,
      )?.[1] ?? '';

    expect(stacked).toMatch(/position:\s*static/);
    expect(stacked).toMatch(/max-block-size:\s*none/);
  });

  it('reserva el alto de la barra de formato en ventanas comprimidas', () => {
    // jsdom no calcula layout: se fija el contrato CSS de la ventana
    // comprimida (ancha o baja), donde la barra de formato desborda su
    // columna. La verificación visual a varios tamaños pertenece al arnés
    // de e2e.
    const css = readFileSync('src/renderer/styles/writing.css', 'utf8');
    const media =
      /@media \(min-width: 72rem\), \(max-height: 48rem\)([\s\S]*?)\n\}/.exec(
        css,
      )?.[1] ?? '';
    const compressed =
      /\.wc-writing-chapter-page\s*\{([^}]*)\}/.exec(media)?.[1] ?? '';
    const withActions =
      /\.wc-writing-chapter-page:has\(\.wc-writing-editor__actions\)\s*\{([^}]*)\}/.exec(
        media,
      )?.[1] ?? '';

    // El hueco mide la píldora más una separación y el anclaje lo suma al
    // armazón.
    expect(compressed).toMatch(
      /--wc-writing-panels-gap:\s*calc\(\s*var\(--wc-writing-pill-block-size\)\s*\+\s*var\(--space-3\)\s*\)/,
    );
    expect(compressed).toMatch(
      /--wc-writing-panels-offset:\s*calc\(\s*var\(--wc-writing-sticky-offset\)\s*\+\s*var\(--wc-writing-panels-gap\)\s*\)/,
    );

    // La fila de acciones empuja la píldora hacia abajo: su hueco reserva
    // también ese alto.
    expect(withActions).toMatch(
      /--wc-writing-panels-gap:\s*calc\(\s*var\(--wc-writing-pill-block-size\)\s*\+\s*var\(--space-9\)\s*\)/,
    );

    // Fuera de esos casos se conserva el valor base anclado al armazón y el
    // alto útil descuenta el anclaje de los paneles.
    const base = cssBlock('.wc-writing-chapter-page');

    expect(base).toMatch(/--wc-writing-panels-gap:\s*0px/);
    expect(base).toMatch(
      /--wc-writing-panels-offset:\s*var\(--wc-writing-sticky-offset\)/,
    );
    // El alto real de la píldora no se encoge con la densidad compacta.
    expect(base).toMatch(
      /--wc-writing-pill-block-size:\s*max\(\s*var\(--wc-writing-toolbar-block-size\),\s*2\.5rem\s*\)/,
    );
    const viewport =
      /--wc-writing-viewport-block-size:\s*calc\([^;]*\);/.exec(base)?.[0] ??
      '';

    expect(viewport).toMatch(/var\(--wc-writing-panels-offset\)/);
    expect(viewport).not.toMatch(/var\(--wc-writing-sticky-offset\)/);
  });
});

describe('columna de capítulos del capítulo', () => {
  const chaptersOfBook = (): HTMLElement =>
    screen.getByRole('list', {
      name: messages.writing.chapters.listLabel,
    });

  it('lista los capítulos del libro y marca el activo', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
      wordCount: 7,
    });
    const listChapters = vi.fn(async () =>
      ipcOk<readonly WritingChapterSummary[]>([first, second]),
    );

    installWritingApi({ listChapters });

    renderPage('cap-2');

    const list = await screen.findByRole('list', {
      name: messages.writing.chapters.listLabel,
    });

    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    const active = within(list).getByRole('button', { name: /^Capítulo dos/ });

    expect(active).toHaveAttribute('aria-current', 'true');
    expect(active).toHaveTextContent('7 palabras');
    expect(
      within(list).getByRole('button', { name: /^Capítulo uno/ }),
    ).not.toHaveAttribute('aria-current');
    expect(listChapters).toHaveBeenCalledWith({
      worldId: WORLD_A,
      bookId: BOOK_A,
    });
  });

  it('el pie resume las palabras del libro y se oculta al plegar', async () => {
    installWritingApi({
      // El recuento confirmado del capítulo activo coincide con su fila: el
      // pie suma la lista sin duplicar ni perder palabras.
      saveChapter: async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(
          makeDetail(makeChapter({ id: chapterId, wordCount: 3 }), document),
        ),
      listChapters: async () =>
        ipcOk<readonly WritingChapterSummary[]>([
          makeChapter({ id: 'cap-1', wordCount: 3 }),
          makeChapter({
            id: 'cap-2',
            title: 'Capítulo dos',
            orderIndex: 1,
            wordCount: 7,
          }),
        ]),
    });

    renderPage('cap-1');

    await screen.findByRole('list', {
      name: messages.writing.chapters.listLabel,
    });

    expect(await screen.findByText('10 palabras')).toBeInTheDocument();

    const user = userEvent.setup();
    const collapse = screen.getByRole('button', {
      name: messages.writing.chapters.collapse,
    });

    // Solo-icono: el nombre accesible lo aporta aria-label y el chevron queda
    // oculto a la tecnología de asistencia.
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(collapse.textContent).toBe('');
    expect(collapse.querySelector('[aria-hidden="true"] svg')).not.toBeNull();

    await user.click(collapse);

    expect(screen.queryByText('10 palabras')).toBeNull();

    const expand = screen.getByRole('button', {
      name: messages.writing.chapters.expand,
    });

    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(expand.textContent).toBe('');
    expect(expand.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
  });

  it('sin la lista cargada el pie usa las palabras del capítulo activo', async () => {
    installWritingApi({
      saveChapter: async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(
          makeDetail(makeChapter({ id: chapterId, wordCount: 4 }), document),
        ),
      listChapters: async () => ipcErr('INTERNAL_ERROR'),
    });

    renderPage('cap-1');

    expect(await screen.findByText('4 palabras')).toBeInTheDocument();
  });

  it('crea un capítulo, lo añade a la columna y lo abre si hay callback', async () => {
    const onOpenChapter = vi.fn();
    const createChapter = vi.fn(async () =>
      ipcOk(
        makeDetail(makeChapter({ id: 'cap-new', title: 'Capítulo nuevo' })),
      ),
    );

    installWritingApi({ createChapter });

    renderPage('cap-1', { onOpenChapter });

    await screen.findByRole('list', {
      name: messages.writing.chapters.listLabel,
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    );

    await waitFor(() => {
      expect(createChapter).toHaveBeenCalledWith({
        worldId: WORLD_A,
        bookId: BOOK_A,
      });
    });
    expect(
      await within(chaptersOfBook()).findByText('Capítulo nuevo'),
    ).toBeInTheDocument();
    expect(onOpenChapter).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'cap-new' }),
    );
  });

  it('sin callback crear solo añade el capítulo a la columna', async () => {
    installWritingApi();

    renderPage();

    await screen.findByRole('list', {
      name: messages.writing.chapters.listLabel,
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    );

    expect(
      await within(chaptersOfBook()).findByText('Capítulo nuevo'),
    ).toBeInTheDocument();
  });

  it('seleccionar otro capítulo pide su apertura y el activo no navega', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });
    const onOpenChapter = vi.fn();

    installWritingApi({
      listChapters: async () =>
        ipcOk<readonly WritingChapterSummary[]>([first, second]),
    });

    renderPage('cap-1', { onOpenChapter });

    const list = await screen.findByRole('list', {
      name: messages.writing.chapters.listLabel,
    });
    const user = userEvent.setup();

    await user.click(
      within(list).getByRole('button', { name: /^Capítulo uno/ }),
    );

    expect(onOpenChapter).not.toHaveBeenCalled();

    await user.click(
      within(list).getByRole('button', { name: /^Capítulo dos/ }),
    );

    expect(onOpenChapter).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'cap-2' }),
    );
  });

  it('pliega la columna y recuerda el estado al cambiar de capítulo', async () => {
    installWritingApi();

    const view = renderPage('cap-1');

    await screen.findByRole('list', {
      name: messages.writing.chapters.listLabel,
    });

    const user = userEvent.setup();
    const collapse = screen.getByRole('button', {
      name: messages.writing.chapters.collapse,
    });

    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(collapse.textContent).toBe('');
    expect(collapse.querySelector('[aria-hidden="true"] svg')).not.toBeNull();

    await user.click(collapse);

    expect(
      screen.queryByRole('list', {
        name: messages.writing.chapters.listLabel,
      }),
    ).toBeNull();

    rerenderPage(view, 'cap-2');

    // La columna desaparece mientras carga el nuevo capítulo, pero al volver
    // lo hace con el plegado recordado por la página.
    const expand = await screen.findByRole('button', {
      name: messages.writing.chapters.expand,
    });

    expect(expand).toBeInTheDocument();
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(expand.textContent).toBe('');
    expect(expand.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
    expect(
      screen.queryByRole('list', {
        name: messages.writing.chapters.listLabel,
      }),
    ).toBeNull();
  });

  it('un error de carga de la columna se anuncia y se reintenta', async () => {
    let failing = true;
    const listChapters = vi.fn(async () =>
      failing
        ? ipcErr('INTERNAL_ERROR')
        : ipcOk<readonly WritingChapterSummary[]>([makeChapter()]),
    );

    installWritingApi({ listChapters });

    renderPage();

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.writing.errorDescription);

    failing = false;

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.retry }),
    );

    expect(
      await screen.findByRole('list', {
        name: messages.writing.chapters.listLabel,
      }),
    ).toBeInTheDocument();
    expect(listChapters).toHaveBeenCalledTimes(2);
  });

  it('cambiar de libro recarga la columna', async () => {
    const listChapters = vi.fn(async ({ bookId }: WritingChapterListInput) =>
      ipcOk<readonly WritingChapterSummary[]>([makeChapter({ bookId })]),
    );

    installWritingApi({ listChapters });

    const view = renderPage();

    await waitFor(() => {
      expect(listChapters).toHaveBeenCalledWith({
        worldId: WORLD_A,
        bookId: BOOK_A,
      });
    });

    view.rerender(
      <I18nProvider locale="es">
        <WritingChapterPage
          worldId={WORLD_A}
          bookId={BOOK_B}
          chapterId="cap-1"
        />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(listChapters).toHaveBeenLastCalledWith({
        worldId: WORLD_A,
        bookId: BOOK_B,
      });
    });
  });

  describe('ventanas estrechas', () => {
    afterEach(() => {
      Reflect.deleteProperty(window, 'matchMedia');
    });

    it('en 1024 px la columna arranca plegada', async () => {
      const matchMedia = vi.fn(() => ({
        matches: true,
        media: '(max-width: 64rem)',
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));

      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: matchMedia,
      });
      installWritingApi();

      renderPage();

      await waitFor(() => {
        expect(editorContent()).toBeInTheDocument();
      });

      expect(matchMedia).toHaveBeenCalledWith('(max-width: 64rem)');
      expect(
        screen.queryByRole('list', {
          name: messages.writing.chapters.listLabel,
        }),
      ).toBeNull();

      const expand = screen.getByRole('button', {
        name: messages.writing.chapters.expand,
      });

      expect(expand).toBeInTheDocument();
      expect(expand).toHaveAttribute('aria-expanded', 'false');
      expect(expand.textContent).toBe('');
      expect(expand.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
    });
  });
});

describe('cortes de página', () => {
  // Una página de 800 px útiles cada 1000 px: el resto son márgenes y hueco.
  const METRICS = { contentHeight: 800, stride: 1000 };

  it('no abre huecos cuando los bloques caben en su página', () => {
    expect(
      computePageGaps(
        [
          { position: 0, top: 0, height: 300 },
          { position: 10, top: 300, height: 500 },
        ],
        METRICS,
      ),
    ).toEqual([]);
  });

  it('un bloque que termina justo en el pie no se empuja', () => {
    expect(
      computePageGaps([{ position: 0, top: 0, height: 800 }], METRICS),
    ).toEqual([]);
  });

  it('empuja al inicio de la página siguiente el bloque que cruza el pie', () => {
    expect(
      computePageGaps(
        [
          { position: 0, top: 0, height: 700 },
          { position: 10, top: 700, height: 200 },
        ],
        METRICS,
      ),
    ).toEqual([{ position: 10, height: 300 }]);
  });

  it('acumula el desplazamiento de los huecos anteriores', () => {
    // Sin el primer hueco el tercer bloque cabría (1550 + 100 < 1800); con
    // los 300 px del empuje anterior cruza el pie y vuelve a empujarse.
    expect(
      computePageGaps(
        [
          { position: 0, top: 0, height: 700 },
          { position: 10, top: 700, height: 200 },
          { position: 20, top: 1550, height: 100 },
        ],
        METRICS,
      ),
    ).toEqual([
      { position: 10, height: 300 },
      { position: 20, height: 150 },
    ]);
  });

  it('un bloque más alto que la página fluye sin hueco y el siguiente se reencaja', () => {
    expect(
      computePageGaps(
        [
          { position: 0, top: 0, height: 1900 },
          { position: 10, top: 1900, height: 200 },
        ],
        METRICS,
      ),
    ).toEqual([{ position: 10, height: 100 }]);
  });

  it('sin alto útil o sin avance entre páginas no hay cortes', () => {
    for (const metrics of [
      { contentHeight: 0, stride: 1000 },
      { contentHeight: -10, stride: 1000 },
      { contentHeight: 800, stride: 0 },
    ]) {
      expect(
        computePageGaps([{ position: 0, top: 0, height: 500 }], metrics),
      ).toEqual([]);
    }
  });
});
