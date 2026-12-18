import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import { WritingPage } from '@/renderer/writing/writing-view';
import type {
  EntityRichTextDocument,
  EntitySummary,
} from '@/shared/contracts/entities';
import { ipcErr, ipcOk, type IpcResult } from '@/shared/contracts/result';
import type { WorldDetail } from '@/shared/contracts/worlds';
import type {
  WorldCraftWritingApi,
  WritingBookRenameInput,
  WritingBookSummary,
  WritingChapterDetail,
  WritingChapterListInput,
  WritingChapterRenameInput,
  WritingChapterRemoveInput,
  WritingChapterSummary,
  WritingIdea,
  WritingIdeaCreateInput,
  WritingIdeaRemoveResult,
  WritingIdeaSetStatusInput,
  WritingIdeaUpdateInput,
} from '@/shared/contracts/writing';

const BASE_TIME = 1_760_000_000_000;
const WORLD_A = '01900000-0000-7000-8000-00000000000a';
const WORLD_B = '01900000-0000-7000-8000-00000000000b';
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

function makeWorld(id: string, name: string): WorldDetail {
  return {
    id,
    name,
    slug: name.toLocaleLowerCase('es').replaceAll(' ', '-'),
    summary: null,
    genres: [],
    language: 'es',
    status: 'active',
    coverAssetId: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    archivedAt: null,
    description: null,
  };
}

const worldA = makeWorld(WORLD_A, 'Las Mareas Grises');
const worldB = makeWorld(WORLD_B, 'El Bosque Ahogado');

function makeBook(
  overrides: Partial<WritingBookSummary> = {},
): WritingBookSummary {
  return {
    id: BOOK_A,
    worldId: WORLD_A,
    title: 'Libro primero',
    description: '',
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
): WritingChapterDetail {
  return { ...chapter, document, text: '' };
}

function makeIdea(overrides: Partial<WritingIdea> = {}): WritingIdea {
  return {
    id: 'idea-1',
    worldId: WORLD_A,
    text: 'Una idea suelta del mundo.',
    status: 'open',
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

/** Subconjunto de la API de escritura que consume la vista. */
type WritingViewApi = Pick<
  WorldCraftWritingApi,
  | 'listBooks'
  | 'createBook'
  | 'renameBook'
  | 'listChapters'
  | 'createChapter'
  | 'renameChapter'
  | 'reorderChapter'
  | 'removeChapter'
  | 'listIdeas'
  | 'createIdea'
  | 'updateIdea'
  | 'setIdeaStatus'
  | 'removeIdea'
>;

function installWritingApi(
  overrides: Partial<WritingViewApi> = {},
  listEntities: () => Promise<IpcResult<readonly EntitySummary[]>> = async () =>
    ipcOk<readonly EntitySummary[]>([]),
): WritingViewApi {
  const writing: WritingViewApi = {
    listBooks: async ({ worldId }) => ipcOk([makeBook({ worldId })]),
    createBook: async ({ worldId }) => ipcOk(makeBook({ worldId })),
    renameBook: async ({ bookId, title }: WritingBookRenameInput) =>
      ipcOk(makeBook({ id: bookId, title })),
    listChapters: async () => ipcOk<readonly WritingChapterSummary[]>([]),
    createChapter: async () => ipcOk(makeDetail(makeChapter())),
    renameChapter: async () => ipcOk(null),
    reorderChapter: async () => ipcOk<readonly WritingChapterSummary[]>([]),
    removeChapter: async () => ipcOk({ deleted: true }),
    // El panel de ideas se monta con la vista: sus lecturas y mutaciones
    // necesitan valores por defecto silenciosos para no ensuciar el resto.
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
    value: { writing, entities: { list: listEntities } },
  });

  return writing;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

function renderWriting(
  world: WorldDetail | null,
  onOpenChapter?: (chapter: WritingChapterSummary) => void,
) {
  return render(
    <I18nProvider locale="es">
      <WritingPage world={world} onOpenChapter={onOpenChapter} />
    </I18nProvider>,
  );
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

async function openRenameBookDialog(
  user: ReturnType<typeof userEvent.setup>,
  title: string,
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

async function openRemoveDialog(
  user: ReturnType<typeof userEvent.setup>,
  title: string,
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

/** Abre la portada del libro y espera su lista de capítulos. */
async function bookView(): Promise<HTMLElement> {
  return screen.findByRole('list', {
    name: messages.writing.chapters.listLabel,
  });
}

describe('vista de Escritura con capítulos', () => {
  it('carga los capítulos al montar y los lista en la portada del libro', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
      wordCount: 3,
    });
    const writing = installWritingApi({
      listChapters: vi.fn(async () => ipcOk([first, second])),
    });

    renderWriting(worldA);

    expect(screen.getByText(messages.writing.loading)).toBeInTheDocument();
    await bookView();
    expect(writing.listChapters).toHaveBeenCalledWith({
      worldId: WORLD_A,
      bookId: BOOK_A,
    });
    expect(chapterButton(first.title)).toBeInTheDocument();
    expect(chapterButton(second.title)).toBeInTheDocument();
    // La sección no edita capítulos: el editor vive en la página de la pestaña.
    expect(document.querySelector('.wc-editor__content')).toBeNull();
  });

  it('pinta los libros con sus recuentos y marca el activo', async () => {
    const first = makeBook({
      id: BOOK_A,
      title: 'Libro primero',
      chapterCount: 2,
      wordCount: 120,
    });
    const second = makeBook({
      id: BOOK_B,
      title: 'Libro segundo',
      orderIndex: 1,
      chapterCount: 0,
      wordCount: 0,
    });

    installWritingApi({ listBooks: vi.fn(async () => ipcOk([first, second])) });

    renderWriting(worldA);

    await screen.findByRole('list', { name: messages.writing.books.listLabel });

    expect(within(bookList()).getAllByRole('listitem')).toHaveLength(2);
    expect(bookButton(first.title)).toHaveTextContent(
      '2 capítulos · 120 palabras',
    );
    expect(bookButton(second.title)).toHaveTextContent(
      '0 capítulos · 0 palabras',
    );
    expect(bookButton(first.title)).toHaveAttribute('aria-current', 'true');
    expect(bookButton(second.title)).not.toHaveAttribute('aria-current');
  });

  it('crear un libro lo añade a la lista y lo activa', async () => {
    const initial = makeBook({ id: BOOK_A, title: 'Libro primero' });
    const created = makeBook({
      id: BOOK_B,
      title: 'Libro segundo',
      orderIndex: 1,
    });
    let store: WritingBookSummary[] = [initial];
    const writing = installWritingApi({
      listBooks: vi.fn(async () => ipcOk([...store])),
      createBook: vi.fn(async () => {
        store = [...store, created];
        return ipcOk(created);
      }),
      listChapters: vi.fn(async () =>
        ipcOk<readonly WritingChapterSummary[]>([]),
      ),
    });

    renderWriting(worldA);
    await screen.findByRole('list', {
      name: messages.writing.books.listLabel,
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.books.create }),
    );

    await waitFor(() => {
      expect(writing.createBook).toHaveBeenCalledWith({ worldId: WORLD_A });
    });
    await waitFor(() => {
      expect(bookButton(created.title)).toHaveAttribute('aria-current', 'true');
    });
    expect(bookButton(initial.title)).not.toHaveAttribute('aria-current');
    expect(
      screen.getByText(messages.writing.books.created(created.title)),
    ).toBeInTheDocument();
  });

  it('renombra un libro y conserva el activo', async () => {
    const first = makeBook({ id: BOOK_A, title: 'Libro primero' });
    const second = makeBook({
      id: BOOK_B,
      title: 'Libro segundo',
      orderIndex: 1,
    });
    let store: WritingBookSummary[] = [first, second];
    const writing = installWritingApi({
      listBooks: vi.fn(async () => ipcOk([...store])),
      renameBook: vi.fn(async ({ bookId, title }: WritingBookRenameInput) => {
        store = store.map((book) =>
          book.id === bookId ? { ...book, title } : book,
        );
        const renamed = store.find((book) => book.id === bookId);

        return renamed === undefined ? ipcOk(null) : ipcOk(renamed);
      }),
    });

    renderWriting(worldA);
    await screen.findByRole('list', {
      name: messages.writing.books.listLabel,
    });

    const user = userEvent.setup();
    const dialog = await openRenameBookDialog(user, first.title);
    const input = within(dialog).getByLabelText(
      messages.writing.books.renameLabel,
    );

    expect(input).toHaveValue(first.title);

    await user.clear(input);
    await user.type(input, 'Libro primero bis');
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.books.renameSubmit,
      }),
    );

    expect(writing.renameBook).toHaveBeenCalledWith({
      worldId: WORLD_A,
      bookId: first.id,
      title: 'Libro primero bis',
    });
    await waitFor(() => {
      expect(bookButton('Libro primero bis')).toHaveAttribute(
        'aria-current',
        'true',
      );
    });
  });

  it('seleccionar otro libro recarga sus capítulos en su portada', async () => {
    const bookB = makeBook({
      id: BOOK_B,
      title: 'Libro segundo',
      orderIndex: 1,
    });
    const chapterA = makeChapter({
      id: 'cap-a',
      bookId: BOOK_A,
      title: 'Capítulo del libro A',
    });
    const chapterB = makeChapter({
      id: 'cap-b',
      bookId: BOOK_B,
      title: 'Capítulo del libro B',
    });
    const listChapters = vi.fn(async ({ bookId }: WritingChapterListInput) =>
      ipcOk<readonly WritingChapterSummary[]>(
        bookId === BOOK_B ? [chapterB] : [chapterA],
      ),
    );
    const onOpenChapter = vi.fn();

    installWritingApi({
      listBooks: vi.fn(async () => ipcOk([makeBook(), bookB])),
      listChapters,
    });

    renderWriting(worldA, onOpenChapter);
    await bookView();

    const user = userEvent.setup();

    await user.click(bookButton(bookB.title));

    await waitFor(() => {
      expect(listChapters).toHaveBeenLastCalledWith({
        worldId: WORLD_A,
        bookId: BOOK_B,
      });
    });
    expect(await screen.findByText(chapterB.title)).toBeInTheDocument();
    expect(screen.queryByText(chapterA.title)).toBeNull();
    // La portada no abre capítulos por sí sola: solo pide abrirlos al elegirlos.
    expect(onOpenChapter).not.toHaveBeenCalled();

    await user.click(chapterButton(chapterB.title));

    expect(onOpenChapter).toHaveBeenCalledWith(chapterB);
  });

  it('sin libros crea uno inicial y lo activa', async () => {
    const created = makeBook({ id: BOOK_B, title: 'Libro inicial' });
    const writing = installWritingApi({
      listBooks: vi.fn(async () => ipcOk<readonly WritingBookSummary[]>([])),
      createBook: vi.fn(async () => ipcOk(created)),
    });

    renderWriting(worldA);

    await waitFor(() => {
      expect(writing.createBook).toHaveBeenCalledWith({ worldId: WORLD_A });
    });
    await waitFor(() => {
      expect(bookButton(created.title)).toHaveAttribute('aria-current', 'true');
    });
  });

  it('ofrece dos subsecciones y recuerda la activa durante la sesión', async () => {
    const chapter = makeChapter();
    const listIdeas = vi.fn(async () => ipcOk<readonly WritingIdea[]>([]));

    installWritingApi({
      listChapters: vi.fn(async () => ipcOk([chapter])),
      listIdeas,
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    const manuscriptTab = screen.getByRole('tab', {
      name: messages.writing.subviews.manuscript,
    });
    const ideasTab = screen.getByRole('tab', {
      name: messages.writing.subviews.ideas,
    });

    expect(manuscriptTab).toHaveAttribute('aria-selected', 'true');
    expect(ideasTab).toHaveAttribute('aria-selected', 'false');

    await user.click(ideasTab);

    expect(ideasTab).toHaveAttribute('aria-selected', 'true');
    expect(
      await screen.findByRole('heading', {
        level: 3,
        name: messages.writing.ideas.title,
      }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(listIdeas).toHaveBeenCalledWith({ worldId: WORLD_A });
    });

    await user.click(manuscriptTab);

    expect(manuscriptTab).toHaveAttribute('aria-selected', 'true');
    expect(chapterButton(chapter.title)).toBeInTheDocument();
  });

  it('un fallo del manuscrito no oculta la subsección Ideas', async () => {
    installWritingApi({
      listChapters: vi.fn(async () => ipcErr('INTERNAL_ERROR')),
    });

    renderWriting(worldA);
    await screen.findByRole('alert');

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('tab', { name: messages.writing.subviews.ideas }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 3,
        name: messages.writing.ideas.title,
      }),
    ).toBeInTheDocument();
  });

  it('elegir un capítulo pide abrirlo sin recargar la lista', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });
    const writing = installWritingApi({
      listChapters: vi.fn(async () => ipcOk([first, second])),
    });
    const onOpenChapter = vi.fn();

    renderWriting(worldA, onOpenChapter);
    await bookView();

    const user = userEvent.setup();

    await user.click(chapterButton(first.title));
    await user.click(chapterButton(second.title));

    expect(onOpenChapter).toHaveBeenNthCalledWith(1, first);
    expect(onOpenChapter).toHaveBeenNthCalledWith(2, second);
    expect(writing.listChapters).toHaveBeenCalledTimes(1);
  });

  it('sin capítulos muestra el vacío del libro y crea el primero', async () => {
    const created = makeChapter({ id: 'cap-new', title: 'Capítulo nuevo' });
    let store: WritingChapterSummary[] = [];
    const writing = installWritingApi({
      listChapters: vi.fn(async () =>
        ipcOk<readonly WritingChapterSummary[]>([...store]),
      ),
      createChapter: vi.fn(async () => {
        store = [created];
        return ipcOk(makeDetail(created));
      }),
    });
    const onOpenChapter = vi.fn();

    renderWriting(worldA, onOpenChapter);

    expect(
      await screen.findByText(messages.writing.chapters.empty),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    );

    await waitFor(() => {
      expect(writing.createChapter).toHaveBeenCalledWith({
        worldId: WORLD_A,
        bookId: BOOK_A,
      });
    });
    // Crear desde la portada abre el capítulo nuevo en su pestaña.
    await waitFor(() => {
      expect(onOpenChapter).toHaveBeenCalledWith(
        expect.objectContaining({ id: created.id, bookId: BOOK_A }),
      );
    });
    expect(writing.listChapters).toHaveBeenCalledTimes(2);
  });

  it('si falla el listado muestra la alerta y reintenta', async () => {
    const chapter = makeChapter();
    const listChapters = vi
      .fn()
      .mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'))
      .mockResolvedValue(ipcOk([chapter]));

    installWritingApi({ listChapters });

    renderWriting(worldA);

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.writing.errorTitle);
    expect(
      screen.getByText(messages.writing.errorDescription),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.retry }),
    );

    await bookView();
    expect(chapterButton(chapter.title)).toBeInTheDocument();
    expect(listChapters).toHaveBeenCalledTimes(2);
  });

  it('un error de operación avisa sin perder la lista', async () => {
    const chapter = makeChapter();
    const createChapter = vi.fn(async () => ipcErr('INTERNAL_ERROR'));

    installWritingApi({
      listChapters: vi.fn(async () => ipcOk([chapter])),
      createChapter,
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    );

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.writing.chapters.operationError);
    expect(chapterButton(chapter.title)).toBeInTheDocument();
  });

  it('al eliminar un capítulo conserva el resto de la lista', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });
    const third = makeChapter({
      id: 'cap-3',
      title: 'Capítulo tres',
      orderIndex: 2,
    });
    let store: WritingChapterSummary[] = [first, second, third];
    const writing = installWritingApi({
      listChapters: vi.fn(async () =>
        ipcOk<readonly WritingChapterSummary[]>([...store]),
      ),
      removeChapter: vi.fn(async ({ chapterId }: WritingChapterRemoveInput) => {
        store = store.filter((chapter) => chapter.id !== chapterId);
        return ipcOk({ deleted: true });
      }),
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    const dialog = await openRemoveDialog(user, second.title);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.removeSubmit,
      }),
    );

    expect(writing.removeChapter).toHaveBeenCalledWith({
      worldId: WORLD_A,
      bookId: BOOK_A,
      chapterId: second.id,
    });
    await waitFor(() => {
      expect(screen.queryByText(second.title)).toBeNull();
    });
    expect(chapterButton(first.title)).toBeInTheDocument();
    expect(chapterButton(third.title)).toBeInTheDocument();
    // Eliminar no reabre otro capítulo: la portada del libro sigue visible.
    expect(
      screen.queryByRole('heading', { level: 3, name: third.title }),
    ).toBeNull();
  });

  it('al eliminar el último capítulo crea uno vacío en la portada', async () => {
    const only = makeChapter({ id: 'cap-1', title: 'Capítulo único' });
    const created = makeChapter({ id: 'cap-new', title: 'Capítulo nuevo' });
    let store: WritingChapterSummary[] = [only];
    const writing = installWritingApi({
      listChapters: vi.fn(async () =>
        ipcOk<readonly WritingChapterSummary[]>([...store]),
      ),
      removeChapter: vi.fn(async () => {
        store = [];
        return ipcOk({ deleted: true });
      }),
      createChapter: vi.fn(async () => {
        store = [created];
        return ipcOk(makeDetail(created));
      }),
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    const dialog = await openRemoveDialog(user, only.title);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.removeSubmit,
      }),
    );

    await waitFor(() => {
      expect(writing.createChapter).toHaveBeenCalledWith({
        worldId: WORLD_A,
        bookId: BOOK_A,
      });
    });
    expect(await screen.findByText(created.title)).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 3, name: created.title }),
    ).toBeNull();
  });

  it('el doble clic en crear solo lanza una operación', async () => {
    const chapter = makeChapter();
    const created = makeChapter({ id: 'cap-new', title: 'Capítulo nuevo' });
    const pendingCreate = deferred<IpcResult<WritingChapterDetail>>();
    const listChapters = vi.fn(async () => ipcOk([chapter]));
    const createChapter = vi.fn(() => pendingCreate.promise);

    installWritingApi({ listChapters, createChapter });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    await user.dblClick(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    );

    expect(createChapter).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    ).toBeDisabled();

    await act(async () => {
      pendingCreate.resolve(ipcOk(makeDetail(created)));
    });

    await waitFor(() => {
      expect(listChapters).toHaveBeenCalledTimes(2);
    });
  });

  it('al cambiar de mundo descarta la respuesta tardía del anterior', async () => {
    const chapterA = makeChapter({
      id: 'cap-a',
      worldId: WORLD_A,
      title: 'Capítulo del mundo A',
    });
    const chapterB = makeChapter({
      id: 'cap-b',
      worldId: WORLD_B,
      title: 'Capítulo del mundo B',
    });
    const slowA = deferred<IpcResult<readonly WritingChapterSummary[]>>();
    const listChapters = vi.fn(({ worldId }: WritingChapterListInput) =>
      worldId === WORLD_A
        ? slowA.promise
        : Promise.resolve(ipcOk<readonly WritingChapterSummary[]>([chapterB])),
    );

    installWritingApi({ listChapters });

    const view = renderWriting(worldA);

    await waitFor(() => {
      expect(listChapters).toHaveBeenCalledWith({
        worldId: WORLD_A,
        bookId: BOOK_A,
      });
    });

    view.rerender(
      <I18nProvider locale="es">
        <WritingPage world={worldB} />
      </I18nProvider>,
    );

    expect(await screen.findByText(chapterB.title)).toBeInTheDocument();

    await act(async () => {
      slowA.resolve(ipcOk([chapterA]));
    });

    expect(screen.queryByText(chapterA.title)).toBeNull();
    expect(chapterButton(chapterB.title)).toBeInTheDocument();
  });

  it('sin mundo no llama a la API', async () => {
    const listChapters = vi.fn(async () =>
      ipcOk<readonly WritingChapterSummary[]>([]),
    );

    installWritingApi({ listChapters });

    renderWriting(null);

    expect(
      screen.getByRole('heading', { name: messages.writing.noWorldTitle }),
    ).toBeInTheDocument();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(listChapters).not.toHaveBeenCalled();
  });

  it('renombra y recarga la lista sin abrir capítulos', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });
    let store: WritingChapterSummary[] = [first, second];
    const writing = installWritingApi({
      listChapters: vi.fn(async () =>
        ipcOk<readonly WritingChapterSummary[]>([...store]),
      ),
      renameChapter: vi.fn(
        async ({ chapterId, title }: WritingChapterRenameInput) => {
          store = store.map((chapter) =>
            chapter.id === chapterId ? { ...chapter, title } : chapter,
          );
          const renamed = store.find((chapter) => chapter.id === chapterId);

          return renamed === undefined
            ? ipcOk(null)
            : ipcOk(makeDetail(renamed));
        },
      ),
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapters.renameNamed(second.title),
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.writing.chapters.renameTitle,
    });
    const input = within(dialog).getByLabelText(
      messages.writing.chapters.renameLabel,
    );

    await user.clear(input);
    await user.type(input, 'Capítulo dos bis');
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.renameSubmit,
      }),
    );

    expect(writing.renameChapter).toHaveBeenCalledWith({
      worldId: WORLD_A,
      bookId: BOOK_A,
      chapterId: second.id,
      title: 'Capítulo dos bis',
    });
    await waitFor(() => {
      expect(chapterButton('Capítulo dos bis')).toBeInTheDocument();
    });
  });

  it('mover aplica la lista devuelta sin recargar', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });
    const listChapters = vi.fn(async () => ipcOk([first, second]));
    const reorderChapter = vi.fn(async () =>
      ipcOk([
        { ...second, orderIndex: 0 },
        { ...first, orderIndex: 1 },
      ]),
    );

    installWritingApi({ listChapters, reorderChapter });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapters.moveDownNamed(first.title),
      }),
    );

    expect(reorderChapter).toHaveBeenCalledWith({
      worldId: WORLD_A,
      bookId: BOOK_A,
      chapterId: first.id,
      direction: 'down',
    });
    await waitFor(() => {
      expect(
        within(chapterList()).getAllByRole('listitem')[0],
      ).toHaveTextContent(second.title);
    });
    expect(listChapters).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(messages.writing.chapters.moved(first.title)),
    ).toBeInTheDocument();
  });

  it('sin mundo conserva el vacío existente', () => {
    installWritingApi();

    renderWriting(null);

    expect(
      screen.getByRole('heading', { name: messages.writing.noWorldTitle }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.writing.noWorldDescription),
    ).toBeInTheDocument();
    expect(screen.queryByText(messages.writing.emptyTitle)).toBeNull();
  });

  it('al eliminar el último de varios conserva el resto en la portada', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });
    const third = makeChapter({
      id: 'cap-3',
      title: 'Capítulo tres',
      orderIndex: 2,
    });
    let store: WritingChapterSummary[] = [first, second, third];
    installWritingApi({
      listChapters: vi.fn(async () =>
        ipcOk<readonly WritingChapterSummary[]>([...store]),
      ),
      removeChapter: vi.fn(async ({ chapterId }: WritingChapterRemoveInput) => {
        store = store.filter((chapter) => chapter.id !== chapterId);
        return ipcOk({ deleted: true });
      }),
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    const dialog = await openRemoveDialog(user, third.title);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.removeSubmit,
      }),
    );

    await waitFor(() => {
      expect(screen.queryByText(third.title)).toBeNull();
    });
    expect(chapterButton(first.title)).toBeInTheDocument();
    expect(chapterButton(second.title)).toBeInTheDocument();
  });

  it('un error al renombrar avisa y conserva lista y activo', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });

    installWritingApi({
      listChapters: vi.fn(async () => ipcOk([first, second])),
      renameChapter: vi.fn(async () => ipcOk(null)),
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapters.renameNamed(second.title),
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.writing.chapters.renameTitle,
    });
    const input = within(dialog).getByLabelText(
      messages.writing.chapters.renameLabel,
    );

    await user.clear(input);
    await user.type(input, 'Capítulo dos bis');
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.renameSubmit,
      }),
    );

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.writing.chapters.operationError);
    expect(chapterButton(first.title)).toBeInTheDocument();
    expect(chapterButton(second.title)).toBeInTheDocument();
  });

  it('un error al reordenar avisa y conserva la lista', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });

    installWritingApi({
      listChapters: vi.fn(async () => ipcOk([first, second])),
      reorderChapter: vi.fn(async () => ipcErr('INTERNAL_ERROR')),
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapters.moveDownNamed(first.title),
      }),
    );

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.writing.chapters.operationError);
    expect(within(chapterList()).getAllByRole('listitem')).toHaveLength(2);
    expect(within(chapterList()).getAllByRole('listitem')[0]).toHaveTextContent(
      first.title,
    );
  });

  it('un error al eliminar avisa y conserva la lista', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });

    installWritingApi({
      listChapters: vi.fn(async () => ipcOk([first, second])),
      removeChapter: vi.fn(async () => ipcOk({ deleted: false })),
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    const dialog = await openRemoveDialog(user, first.title);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.writing.chapters.removeSubmit,
      }),
    );

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.writing.chapters.operationError);
    expect(within(chapterList()).getAllByRole('listitem')).toHaveLength(2);
    expect(chapterButton(first.title)).toBeInTheDocument();
  });

  it('tras mover un capítulo la lista mantiene el orden devuelto', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });

    installWritingApi({
      listChapters: vi.fn(async () => ipcOk([first, second])),
      reorderChapter: vi.fn(async () =>
        ipcOk([
          { ...second, orderIndex: 0 },
          { ...first, orderIndex: 1 },
        ]),
      ),
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: messages.writing.chapters.moveDownNamed(first.title),
      }),
    );

    await waitFor(() => {
      expect(chapterButton(first.title)).toHaveTextContent(
        messages.writing.chapters.position('2'),
      );
    });
    expect(within(chapterList()).getAllByRole('listitem')[0]).toHaveTextContent(
      second.title,
    );
  });

  it('tras un error de operación se libera busy y se puede reintentar', async () => {
    const chapter = makeChapter();
    const createChapter = vi.fn(async () => ipcErr('INTERNAL_ERROR'));

    installWritingApi({
      listChapters: vi.fn(async () => ipcOk([chapter])),
      createChapter,
    });

    renderWriting(worldA);
    await bookView();

    const user = userEvent.setup();
    const create = (): HTMLElement =>
      screen.getByRole('button', { name: messages.writing.chapters.create });

    await user.click(create());
    await screen.findByRole('alert');

    expect(create()).toBeEnabled();

    await user.click(create());

    await waitFor(() => {
      expect(createChapter).toHaveBeenCalledTimes(2);
    });
  });

  it('una mutación pendiente del mundo anterior no pisa el mundo nuevo', async () => {
    const chapterA = makeChapter({
      id: 'cap-a',
      worldId: WORLD_A,
      title: 'Capítulo del mundo A',
    });
    const chapterB = makeChapter({
      id: 'cap-b',
      worldId: WORLD_B,
      title: 'Capítulo del mundo B',
    });
    const pendingCreate = deferred<IpcResult<WritingChapterDetail>>();
    const listChapters = vi.fn(({ worldId }: WritingChapterListInput) =>
      Promise.resolve(
        ipcOk<readonly WritingChapterSummary[]>(
          worldId === WORLD_A ? [chapterA] : [chapterB],
        ),
      ),
    );
    const createChapter = vi.fn(() => pendingCreate.promise);

    installWritingApi({ listChapters, createChapter });

    const view = renderWriting(worldA);

    await bookView();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    );

    expect(createChapter).toHaveBeenCalledTimes(1);

    view.rerender(
      <I18nProvider locale="es">
        <WritingPage world={worldB} />
      </I18nProvider>,
    );

    expect(await screen.findByText(chapterB.title)).toBeInTheDocument();

    await act(async () => {
      pendingCreate.resolve(ipcOk(makeDetail(chapterA)));
    });

    expect(screen.queryByText(chapterA.title)).toBeNull();
    expect(chapterButton(chapterB.title)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    ).toBeEnabled();
  });

  it('no tiene violaciones críticas de axe con capítulos', async () => {
    const first = makeChapter({
      id: 'cap-1',
      title: 'Capítulo uno',
      wordCount: 12,
      textPreview: 'El manuscrito empieza con la marea baja.',
    });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
      wordCount: 1,
      textPreview: 'Después llega la bruma.',
    });

    installWritingApi({
      listChapters: vi.fn(async () => ipcOk([first, second])),
    });

    const { container } = renderWriting(worldA);

    await bookView();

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
