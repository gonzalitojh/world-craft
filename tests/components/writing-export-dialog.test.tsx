import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  WritingExportDialog,
  type WritingExportDialogProps,
} from '@/renderer/writing/writing-export-dialog';
import type {
  EntityRichTextDocument,
  EntityRichTextNode,
} from '@/shared/contracts/entities';
import { ipcErr, ipcOk, type IpcResult } from '@/shared/contracts/result';
import type {
  WorldCraftWritingApi,
  WritingBookSummary,
  WritingChapterDetail,
  WritingChapterGetInput,
  WritingChapterSummary,
  WritingExportResult,
} from '@/shared/contracts/writing';
import {
  exportWritingBook,
  type WritingExportChapter,
} from '@/shared/writing/export';

const BASE_TIME = 1_760_000_000_000;
const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const BOOK_ID = '01900000-0000-7000-8000-0000000000b1';

const copy = messages.writing.export;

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
    title: 'Las Mareas Grises',
    description: 'Cartas del archipiélago.',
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

function makeDetail(
  chapter: WritingChapterSummary,
  document: EntityRichTextDocument | null = null,
): WritingChapterDetail {
  return { ...chapter, document, text: '' };
}

function doc(...content: EntityRichTextNode[]): EntityRichTextDocument {
  return { type: 'doc', content };
}

function paragraph(value: string): EntityRichTextNode {
  return { type: 'paragraph', content: [{ type: 'text', text: value }] };
}

/** Capítulo tal y como lo recibe el serializador desde un detalle leído. */
function exportEntry(detail: WritingChapterDetail): WritingExportChapter {
  return {
    title: detail.title,
    summary: detail.summary,
    orderIndex: detail.orderIndex,
    document: detail.document,
  };
}

/** Subconjunto de la API de escritura que consume el diálogo. */
type ExportDialogApi = Pick<WorldCraftWritingApi, 'getChapter' | 'export'>;

function installWritingApi(
  overrides: Partial<ExportDialogApi> = {},
): ExportDialogApi {
  const writing: ExportDialogApi = {
    getChapter: async () => ipcOk<WritingChapterDetail | null>(null),
    export: async () =>
      ipcOk<WritingExportResult>({ status: 'cancelled' }),
    ...overrides,
  };

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { writing },
  });

  return writing;
}

function renderDialog(overrides: Partial<WritingExportDialogProps> = {}) {
  const onClose = overrides.onClose ?? vi.fn();
  const view = render(
    <I18nProvider locale="es">
      <WritingExportDialog
        book={makeBook()}
        chapters={[]}
        {...overrides}
        onClose={onClose}
      />
    </I18nProvider>,
  );

  return { ...view, onClose };
}

function nameField(): HTMLElement {
  return screen.getByRole('textbox', { name: copy.nameLabel });
}

function submitButton(): HTMLElement {
  return screen.getByRole('button', { name: copy.submit });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

describe('diálogo de exportación del libro', () => {
  it('muestra formato, nombre por defecto y la casilla de omitir vacíos', () => {
    renderDialog({ book: makeBook({ title: 'Mareas / grises' }) });

    expect(
      screen.getByRole('group', { name: copy.formatLegend }),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: copy.formats.markdown })).toBeChecked();
    expect(
      screen.getByRole('radio', { name: copy.formats.text }),
    ).not.toBeChecked();
    // El nombre por defecto sale del título, sin separadores de ruta.
    expect(nameField()).toHaveValue('Mareas grises');
    expect(
      screen.getByRole('checkbox', { name: copy.omitEmptyLabel }),
    ).not.toBeChecked();
  });

  it('exporta en Markdown los capítulos en orden con el nombre editado', async () => {
    const user = userEvent.setup();
    const chapterOne = makeChapter({ id: 'cap-1', orderIndex: 0 });
    const chapterTwo = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });
    const detailOne = makeDetail(chapterOne, doc(paragraph('La marea baja.')));
    const detailTwo = makeDetail(chapterTwo, doc(paragraph('La bruma sube.')));
    const details: Record<string, WritingChapterDetail> = {
      [chapterOne.id]: detailOne,
      [chapterTwo.id]: detailTwo,
    };
    const getChapter = vi.fn<WorldCraftWritingApi['getChapter']>(
      async ({ chapterId }: WritingChapterGetInput) =>
        ipcOk(details[chapterId] ?? null),
    );
    const exportMock = vi.fn<WorldCraftWritingApi['export']>(async () =>
      ipcOk<WritingExportResult>({ status: 'cancelled' }),
    );
    installWritingApi({ getChapter, export: exportMock });
    const { onClose } = renderDialog({ chapters: [chapterTwo, chapterOne] });

    await user.clear(nameField());
    await user.type(nameField(), 'manuscrito-final');
    await user.click(submitButton());

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));

    // Se leen en orden de `orderIndex` aunque la lista llegue desordenada.
    expect(getChapter.mock.calls.map(([input]) => input.chapterId)).toEqual([
      chapterOne.id,
      chapterTwo.id,
    ]);
    expect(getChapter).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: chapterOne.id,
    });

    const input = exportMock.mock.calls[0]?.[0];

    if (input === undefined) {
      throw new Error('No se llamó a la exportación.');
    }

    expect(input.format).toBe('markdown');
    expect(input.suggestedName).toBe('manuscrito-final');

    const expected = exportWritingBook(
      { title: 'Las Mareas Grises', description: 'Cartas del archipiélago.' },
      [exportEntry(detailOne), exportEntry(detailTwo)],
      'markdown',
    );

    expect(new TextDecoder().decode(input.content)).toBe(expected);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('envía el formato de texto plano al elegirlo', async () => {
    const user = userEvent.setup();
    const chapter = makeChapter();
    const detail = makeDetail(chapter, doc(paragraph('Un párrafo.')));
    const exportMock = vi.fn<WorldCraftWritingApi['export']>(async () =>
      ipcOk<WritingExportResult>({ status: 'cancelled' }),
    );
    installWritingApi({
      getChapter: vi.fn<WorldCraftWritingApi['getChapter']>(async () =>
        ipcOk<WritingChapterDetail | null>(detail),
      ),
      export: exportMock,
    });
    renderDialog({ chapters: [chapter] });

    await user.click(screen.getByRole('radio', { name: copy.formats.text }));
    await user.click(submitButton());

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));

    const input = exportMock.mock.calls[0]?.[0];

    if (input === undefined) {
      throw new Error('No se llamó a la exportación.');
    }

    const expected = exportWritingBook(
      { title: 'Las Mareas Grises', description: 'Cartas del archipiélago.' },
      [exportEntry(detail)],
      'text',
    );

    expect(input.format).toBe('text');
    expect(new TextDecoder().decode(input.content)).toBe(expected);
  });

  it('ofrece los formatos Word y EPUB y envía el manifiesto al elegir EPUB', async () => {
    const user = userEvent.setup();
    const chapter = makeChapter();
    const detail = makeDetail(chapter, doc(paragraph('Un párrafo.')));
    const exportMock = vi.fn<WorldCraftWritingApi['export']>(async () =>
      ipcOk<WritingExportResult>({ status: 'cancelled' }),
    );
    installWritingApi({
      getChapter: vi.fn<WorldCraftWritingApi['getChapter']>(async () =>
        ipcOk<WritingChapterDetail | null>(detail),
      ),
      export: exportMock,
    });
    renderDialog({ chapters: [chapter] });

    expect(
      screen.getByRole('radio', { name: copy.formats.docx }),
    ).not.toBeChecked();
    expect(
      screen.getByRole('radio', { name: copy.formats.epub }),
    ).not.toBeChecked();

    await user.click(screen.getByRole('radio', { name: copy.formats.epub }));
    await user.click(submitButton());

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));

    const input = exportMock.mock.calls[0]?.[0];

    if (input === undefined) {
      throw new Error('No se llamó a la exportación.');
    }

    const expected = exportWritingBook(
      { title: 'Las Mareas Grises', description: 'Cartas del archipiélago.' },
      [exportEntry(detail)],
      'epub',
    );

    expect(input.format).toBe('epub');
    // El contenido es el manifiesto JSON, no el manuscrito serializado.
    expect(new TextDecoder().decode(input.content)).toBe(expected);
    expect(JSON.parse(expected)).toMatchObject({
      title: 'Las Mareas Grises',
      chapters: [{ title: 'Capítulo uno', document: detail.document }],
    });
  });

  it('con la casilla marcada omite los capítulos sin resumen ni documento', async () => {
    const user = userEvent.setup();
    const filled = makeChapter({ id: 'cap-1', title: 'Capítulo lleno' });
    const empty = makeChapter({
      id: 'cap-2',
      title: 'Capítulo vacío',
      orderIndex: 1,
    });
    const filledDetail = makeDetail(filled, doc(paragraph('Contenido real.')));
    const emptyDetail = makeDetail(empty, null);
    const details: Record<string, WritingChapterDetail> = {
      [filled.id]: filledDetail,
      [empty.id]: emptyDetail,
    };
    const exportMock = vi.fn<WorldCraftWritingApi['export']>(async () =>
      ipcOk<WritingExportResult>({ status: 'cancelled' }),
    );
    installWritingApi({
      getChapter: vi.fn<WorldCraftWritingApi['getChapter']>(
        async ({ chapterId }: WritingChapterGetInput) =>
          ipcOk(details[chapterId] ?? null),
      ),
      export: exportMock,
    });
    renderDialog({ chapters: [filled, empty] });

    await user.click(screen.getByRole('checkbox', { name: copy.omitEmptyLabel }));
    await user.click(submitButton());

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));

    const input = exportMock.mock.calls[0]?.[0];

    if (input === undefined) {
      throw new Error('No se llamó a la exportación.');
    }

    const expected = exportWritingBook(
      { title: 'Las Mareas Grises', description: 'Cartas del archipiélago.' },
      [exportEntry(filledDetail), exportEntry(emptyDetail)],
      'markdown',
      { omitEmptyChapters: true },
    );
    const content = new TextDecoder().decode(input.content);

    expect(content).toBe(expected);
    expect(content).not.toContain('Capítulo vacío');
  });

  it('cancelar el diálogo nativo cierra sin mostrar error', async () => {
    const user = userEvent.setup();
    installWritingApi({
      export: vi.fn<WorldCraftWritingApi['export']>(async () =>
        ipcOk<WritingExportResult>({ status: 'cancelled' }),
      ),
    });
    const { onClose } = renderDialog();

    await user.click(submitButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('un fallo al escribir muestra el error y no cierra', async () => {
    const user = userEvent.setup();
    installWritingApi({
      export: vi.fn<WorldCraftWritingApi['export']>(async () =>
        ipcErr<WritingExportResult>('INTERNAL_ERROR'),
      ),
    });
    const { onClose } = renderDialog();

    await user.click(submitButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.error);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('un fallo al leer un capítulo muestra el error y no exporta', async () => {
    const user = userEvent.setup();
    const chapter = makeChapter();
    const exportMock = vi.fn<WorldCraftWritingApi['export']>(async () =>
      ipcOk<WritingExportResult>({ status: 'cancelled' }),
    );
    installWritingApi({
      getChapter: vi.fn<WorldCraftWritingApi['getChapter']>(async () =>
        ipcErr<WritingChapterDetail | null>('INTERNAL_ERROR'),
      ),
      export: exportMock,
    });
    renderDialog({ chapters: [chapter] });

    await user.click(submitButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.error);
    expect(exportMock).not.toHaveBeenCalled();
  });

  it('omite un capítulo borrado entre la lista y la lectura', async () => {
    const user = userEvent.setup();
    const kept = makeChapter({ id: 'cap-1' });
    const removed = makeChapter({
      id: 'cap-2',
      title: 'Capítulo borrado',
      orderIndex: 1,
    });
    const keptDetail = makeDetail(kept, doc(paragraph('Sigue aquí.')));
    const details: Record<string, WritingChapterDetail> = {
      [kept.id]: keptDetail,
    };
    const exportMock = vi.fn<WorldCraftWritingApi['export']>(async () =>
      ipcOk<WritingExportResult>({ status: 'cancelled' }),
    );
    installWritingApi({
      getChapter: vi.fn<WorldCraftWritingApi['getChapter']>(
        async ({ chapterId }: WritingChapterGetInput) =>
          ipcOk(details[chapterId] ?? null),
      ),
      export: exportMock,
    });
    renderDialog({ chapters: [kept, removed] });

    await user.click(submitButton());

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));

    const input = exportMock.mock.calls[0]?.[0];

    if (input === undefined) {
      throw new Error('No se llamó a la exportación.');
    }

    const expected = exportWritingBook(
      { title: 'Las Mareas Grises', description: 'Cartas del archipiélago.' },
      [exportEntry(keptDetail)],
      'markdown',
    );
    const content = new TextDecoder().decode(input.content);

    expect(content).toBe(expected);
    expect(content).not.toContain('Capítulo borrado');
  });

  it('valida el nombre antes de leer los capítulos', async () => {
    const user = userEvent.setup();
    const getChapter = vi.fn<WorldCraftWritingApi['getChapter']>(async () =>
      ipcOk<WritingChapterDetail | null>(null),
    );
    const exportMock = vi.fn<WorldCraftWritingApi['export']>(async () =>
      ipcOk<WritingExportResult>({ status: 'cancelled' }),
    );
    installWritingApi({ getChapter, export: exportMock });
    renderDialog();

    await user.clear(nameField());
    await user.click(submitButton());

    expect(screen.getByText(copy.nameRequired)).toBeInTheDocument();

    await user.type(nameField(), 'a/b');
    await user.click(submitButton());

    expect(screen.getByText(copy.nameInvalid)).toBeInTheDocument();
    expect(getChapter).not.toHaveBeenCalled();
    expect(exportMock).not.toHaveBeenCalled();
  });

  it('mientras exporta muestra el estado pendiente y bloquea las acciones', async () => {
    const user = userEvent.setup();
    const chapter = makeChapter();
    const gate = deferred<IpcResult<WritingExportResult>>();
    installWritingApi({
      getChapter: vi.fn<WorldCraftWritingApi['getChapter']>(async () =>
        ipcOk<WritingChapterDetail | null>(
          makeDetail(chapter, doc(paragraph('Texto.'))),
        ),
      ),
      export: vi.fn<WorldCraftWritingApi['export']>(() => gate.promise),
    });
    const { onClose } = renderDialog({ chapters: [chapter] });

    await user.click(submitButton());

    expect(screen.getByRole('status')).toHaveTextContent(copy.pending);
    expect(submitButton()).toBeDisabled();
    expect(
      screen.getByRole('button', { name: copy.cancel }),
    ).toBeDisabled();

    await act(async () => {
      gate.resolve(
        ipcOk<WritingExportResult>({
          status: 'saved',
          fileName: 'manuscrito.md',
        }),
      );
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('con un libro sin contenido muestra el error de vacío sin exportar', async () => {
    const user = userEvent.setup();
    const exportMock = vi.fn<WorldCraftWritingApi['export']>(async () =>
      ipcOk<WritingExportResult>({ status: 'cancelled' }),
    );
    installWritingApi({ export: exportMock });
    renderDialog({ book: makeBook({ title: '', description: '' }) });

    // Sin título se usa el nombre de reserva.
    expect(nameField()).toHaveValue(copy.defaultName);

    await user.click(submitButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.emptyError);
    expect(exportMock).not.toHaveBeenCalled();
  });

  it('no tiene violaciones críticas de axe', async () => {
    const { container } = renderDialog();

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
