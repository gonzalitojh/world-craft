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
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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

// Se envuelve el serializador real en un mock que conserva su implementación:
// los tests siguen comparando contenido y además pueden comprobar con qué
// opciones lo llamó el diálogo.
vi.mock('@/shared/writing/export', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/shared/writing/export')>();

  return { ...actual, exportWritingBook: vi.fn(actual.exportWritingBook) };
});

const BASE_TIME = 1_760_000_000_000;
const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const BOOK_ID = '01900000-0000-7000-8000-0000000000b1';

const copy = messages.writing.export;

/** Campos de margen PDF, en el mismo orden que muestra el diálogo. */
const MARGIN_FIELDS = ['topMm', 'rightMm', 'bottomMm', 'leftMm'] as const;

type MarginField = (typeof MARGIN_FIELDS)[number];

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
    export: async () => ipcOk<WritingExportResult>({ status: 'cancelled' }),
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

function formatRadio(format: keyof typeof copy.formats): HTMLElement {
  return screen.getByRole('radio', { name: copy.formats[format] });
}

function paperSizeField(): HTMLElement {
  return screen.getByRole('combobox', { name: copy.pdfPaperSize });
}

function marginField(field: MarginField): HTMLElement {
  return screen.getByRole('spinbutton', { name: copy.pdfMargins[field] });
}

/** Comprueba que el papel y los márgenes PDF no están en el diálogo. */
function expectPdfFieldsAbsent(): void {
  expect(
    screen.queryByRole('combobox', { name: copy.pdfPaperSize }),
  ).toBeNull();

  for (const field of MARGIN_FIELDS) {
    expect(
      screen.queryByRole('spinbutton', { name: copy.pdfMargins[field] }),
    ).toBeNull();
  }
}

type User = ReturnType<typeof userEvent.setup>;

/** Escribe un margen respetando el campo controlado del diálogo. */
async function fillMargin(
  user: User,
  field: MarginField,
  value: string,
): Promise<void> {
  const input = marginField(field);

  await user.clear(input);

  if (value.length > 0) {
    await user.type(input, value);
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

describe('diálogo de exportación del libro', () => {
  beforeEach(() => {
    vi.mocked(exportWritingBook).mockClear();
  });

  it('muestra formato, nombre por defecto y la casilla de omitir vacíos', () => {
    renderDialog({ book: makeBook({ title: 'Mareas / grises' }) });

    expect(
      screen.getByRole('group', { name: copy.formatLegend }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: copy.formats.markdown }),
    ).toBeChecked();
    expect(
      screen.getByRole('radio', { name: copy.formats.text }),
    ).not.toBeChecked();
    // El nombre por defecto sale del título, sin separadores de ruta.
    expect(nameField()).toHaveValue('Mareas grises');
    expect(
      screen.getByRole('checkbox', { name: copy.omitEmptyLabel }),
    ).not.toBeChecked();
  });

  it('ofrece PDF junto al resto de formatos y solo entonces muestra papel y márgenes', async () => {
    const user = userEvent.setup();
    renderDialog();

    const formatGroup = screen.getByRole('group', { name: copy.formatLegend });

    for (const label of Object.values(copy.formats)) {
      expect(
        within(formatGroup).getByRole('radio', { name: label }),
      ).toBeInTheDocument();
    }

    // Con Markdown, el formato inicial, no existen los campos de PDF.
    expectPdfFieldsAbsent();

    await user.click(formatRadio('pdf'));

    // Al elegir PDF se ofrecen A4 y 20 mm por lado por defecto.
    expect(paperSizeField()).toHaveValue('a4');
    expect(paperSizeField()).toHaveDisplayValue(copy.pdfPaperSizes.a4);

    for (const field of MARGIN_FIELDS) {
      expect(marginField(field)).toHaveValue(20);
    }

    // Al volver a otro formato los campos desaparecen.
    await user.click(formatRadio('text'));
    expectPdfFieldsAbsent();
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

  it('exporta en PDF con el papel y los márgenes elegidos', async () => {
    const user = userEvent.setup();
    const chapter = makeChapter();
    const detail = makeDetail(chapter, doc(paragraph('Una página.')));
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

    await user.click(formatRadio('pdf'));
    await user.selectOptions(paperSizeField(), 'letter');
    await fillMargin(user, 'topMm', '5');
    await fillMargin(user, 'rightMm', '0');
    await fillMargin(user, 'bottomMm', '50');
    await fillMargin(user, 'leftMm', '30');
    await user.click(submitButton());

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));

    // El serializador recibe papel y márgenes como cuarto argumento.
    expect(vi.mocked(exportWritingBook)).toHaveBeenLastCalledWith(
      { title: 'Las Mareas Grises', description: 'Cartas del archipiélago.' },
      [exportEntry(detail)],
      'pdf',
      {
        omitEmptyChapters: false,
        pdf: {
          paperSize: 'letter',
          marginsMm: { topMm: 5, rightMm: 0, bottomMm: 50, leftMm: 30 },
        },
      },
    );

    const input = exportMock.mock.calls[0]?.[0];

    if (input === undefined) {
      throw new Error('No se llamó a la exportación.');
    }

    expect(input.format).toBe('pdf');
  });

  it('no exporta con márgenes inválidos y marca cada campo', async () => {
    const user = userEvent.setup();
    const chapter = makeChapter();
    const getChapter = vi.fn<WorldCraftWritingApi['getChapter']>(async () =>
      ipcOk<WritingChapterDetail | null>(
        makeDetail(chapter, doc(paragraph('Texto.'))),
      ),
    );
    const exportMock = vi.fn<WorldCraftWritingApi['export']>(async () =>
      ipcOk<WritingExportResult>({ status: 'cancelled' }),
    );
    installWritingApi({ getChapter, export: exportMock });
    renderDialog({ chapters: [chapter] });

    await user.click(formatRadio('pdf'));

    const message = copy.pdfMarginInvalid('0', '50');

    // Vacío.
    await fillMargin(user, 'topMm', '');
    await user.click(submitButton());

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(marginField('topMm')).toBeInvalid();

    // Por encima del máximo y por debajo del mínimo.
    await fillMargin(user, 'topMm', '51');
    await user.click(submitButton());

    expect(screen.getByRole('alert')).toHaveTextContent(message);

    fireEvent.change(marginField('topMm'), { target: { value: '-1' } });
    await user.click(submitButton());

    expect(screen.getByRole('alert')).toHaveTextContent(message);

    // No numérico: el campo numérico del navegador descarta el texto y queda
    // vacío, que también es inválido.
    await fillMargin(user, 'topMm', '20');
    fireEvent.change(marginField('rightMm'), { target: { value: 'abc' } });
    await user.click(submitButton());

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(marginField('rightMm')).toBeInvalid();

    expect(getChapter).not.toHaveBeenCalled();
    expect(exportMock).not.toHaveBeenCalled();
    expect(vi.mocked(exportWritingBook)).not.toHaveBeenCalled();
  });

  it('acepta los márgenes límite 0 y 50', async () => {
    const user = userEvent.setup();
    const chapter = makeChapter();
    const detail = makeDetail(chapter, doc(paragraph('Texto.')));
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

    await user.click(formatRadio('pdf'));
    await fillMargin(user, 'topMm', '0');
    await fillMargin(user, 'rightMm', '50');
    await fillMargin(user, 'bottomMm', '0');
    await fillMargin(user, 'leftMm', '50');
    await user.click(submitButton());

    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(vi.mocked(exportWritingBook)).toHaveBeenLastCalledWith(
      { title: 'Las Mareas Grises', description: 'Cartas del archipiélago.' },
      [exportEntry(detail)],
      'pdf',
      {
        omitEmptyChapters: false,
        pdf: {
          paperSize: 'a4',
          marginsMm: { topMm: 0, rightMm: 50, bottomMm: 0, leftMm: 50 },
        },
      },
    );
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

    await user.click(
      screen.getByRole('checkbox', { name: copy.omitEmptyLabel }),
    );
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
    expect(screen.getByRole('button', { name: copy.cancel })).toBeDisabled();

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
    const user = userEvent.setup();
    const { container } = renderDialog();

    // También con PDF elegido: el papel y los cuatro márgenes quedan visibles.
    await user.click(formatRadio('pdf'));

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
