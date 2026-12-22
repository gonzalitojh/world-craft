/**
 * Pruebas de repintado de la vista de escritura.
 *
 * Con dobles mínimos del editor enriquecido y del checkbox se cuenta cuántas
 * veces se repinta cada subárbol: la cabecera no debe repintarse al escribir y
 * el editor no debe hacerlo al cambiar el estado del guardado o las
 * preferencias de lectura. Los tests funcionales completos viven en
 * `writing-chapter-page.test.tsx` y `writing-editor.test.tsx`.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef, useState, type ChangeEvent } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createFormatters } from '@/renderer/i18n/formats';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import { WritingChapterPage } from '@/renderer/writing/writing-chapter-page';
import { WritingEditor } from '@/renderer/writing/writing-editor';
import type {
  EntityRichTextDocument,
  EntitySummary,
} from '@/shared/contracts/entities';
import { ipcOk } from '@/shared/contracts/result';
import type {
  WorldCraftWritingApi,
  WritingChapterDetail,
  WritingChapterGetInput,
  WritingChapterSaveInput,
  WritingChapterSummary,
} from '@/shared/contracts/writing';
import { plainTextToRichTextDocument } from '@/shared/entities/description';
import type { Editor } from '@tiptap/react';

const counters = vi.hoisted(() => ({
  richTextRenders: 0,
  checkboxLabels: [] as string[],
}));

vi.mock('@/renderer/components/editor/rich-text-editor', () => ({
  RichTextEditor: ({
    onChange,
  }: {
    onChange: (document: EntityRichTextDocument | null) => void;
  }) => {
    counters.richTextRenders += 1;

    return (
      <button
        type="button"
        onClick={() => {
          onChange({
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Texto editado' }],
              },
            ],
          });
        }}
      >
        type
      </button>
    );
  },
}));

vi.mock('@/renderer/components/checkbox', () => ({
  Checkbox: ({
    label,
    checked = false,
    disabled = false,
    onChange,
  }: {
    label: string;
    checked?: boolean;
    disabled?: boolean;
    onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  }) => {
    counters.checkboxLabels.push(label);

    return (
      <label>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(event) => {
            onChange?.(event);
          }}
        />
        {label}
      </label>
    );
  },
}));

const BASE_TIME = 1_760_000_000_000;
const WORLD_A = '01900000-0000-7000-8000-00000000000a';
const BOOK_A = '01900000-0000-7000-8000-0000000000ba';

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

function richDocument(text: string): EntityRichTextDocument {
  const document = plainTextToRichTextDocument(text);

  if (document === null) {
    throw new Error('El texto de la prueba debería producir un documento.');
  }

  return document;
}

const formats = createFormatters('es');

/** Texto del indicador enriquecido con el `updatedAt` del detalle guardado. */
function savedIndicator(at: number, wordCount: number): string {
  return messages.writing.autosave.savedAt(
    formats.formatDateTime(at, { timeStyle: 'short' }),
    formats.plural(wordCount, messages.writing.autosave.words),
  );
}

/** Subconjunto de la API de escritura que consume la página. */
type ChapterPageApi = Pick<
  WorldCraftWritingApi,
  'getChapter' | 'saveChapter' | 'listChapters'
>;

function installWritingApi(
  overrides: Partial<ChapterPageApi> = {},
): ChapterPageApi {
  const writing: ChapterPageApi = {
    getChapter: async ({ chapterId }: WritingChapterGetInput) =>
      ipcOk(makeDetail(makeChapter({ id: chapterId }))),
    saveChapter: async ({ chapterId, document }: WritingChapterSaveInput) =>
      ipcOk(makeDetail(makeChapter({ id: chapterId }), document)),
    listChapters: async () =>
      ipcOk<readonly WritingChapterSummary[]>([makeChapter()]),
    ...overrides,
  };

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: {
      writing,
      entities: {
        list: async () => ipcOk<readonly EntitySummary[]>([]),
      },
    },
  });

  return writing;
}

function renderPage() {
  return render(
    <I18nProvider locale="es">
      <WritingChapterPage worldId={WORLD_A} bookId={BOOK_A} chapterId="cap-1" />
    </I18nProvider>,
  );
}

function countCheckbox(label: string): number {
  return counters.checkboxLabels.filter((current) => current === label).length;
}

beforeEach(() => {
  counters.richTextRenders = 0;
  counters.checkboxLabels.length = 0;
});

describe('repintado de la vista de escritura', () => {
  it('no repinta el editor si el padre se vuelve a renderizar con las mismas props', () => {
    const document = richDocument('Hola');
    const candidates: readonly EntitySummary[] = [];
    const onChange = vi.fn();
    const editorRef = createRef<Editor>();

    function Harness() {
      const [tick, setTick] = useState(0);
      const [title, setTitle] = useState('Capítulo uno');

      return (
        <I18nProvider locale="es">
          <button
            type="button"
            onClick={() => {
              setTick((value) => value + 1);
            }}
          >
            rerender {tick}
          </button>
          <button
            type="button"
            onClick={() => {
              setTitle('Capítulo dos');
            }}
          >
            retitle
          </button>
          <WritingEditor
            document={document}
            chapterTitle={title}
            candidates={candidates}
            onChange={onChange}
            editorRef={editorRef}
          />
        </I18nProvider>
      );
    }

    render(<Harness />);
    const initial = counters.richTextRenders;

    fireEvent.click(screen.getByRole('button', { name: /rerender/ }));
    fireEvent.click(screen.getByRole('button', { name: /rerender/ }));

    // El padre se repintó dos veces con props idénticas: el memo lo absorbe.
    expect(counters.richTextRenders).toBe(initial);

    // Una prop que sí cambia vuelve a pintar el editor: el contador está vivo.
    fireEvent.click(screen.getByRole('button', { name: 'retitle' }));

    expect(counters.richTextRenders).toBe(initial + 1);
  });

  it('un cambio de estado del guardado o de lectura no repinta el editor', async () => {
    installWritingApi();
    renderPage();

    const type = await screen.findByRole('button', { name: 'type' });
    const afterLoad = counters.richTextRenders;

    // Una edición sí cambia el documento del editor.
    fireEvent.click(type);

    expect(counters.richTextRenders).toBe(afterLoad + 1);

    // dirty → saving → saved se pinta en el estado, no en el editor.
    await screen.findByText(
      savedIndicator(BASE_TIME, 0),
      {},
      { timeout: 3_000 },
    );

    expect(counters.richTextRenders).toBe(afterLoad + 1);

    // El popover de ajustes reúne los controles de lectura. `fireEvent` no
    // dispara `mousedown`, así que abrirlo no lo cierra el clic fuera.
    fireEvent.click(
      screen.getByRole('button', {
        name: messages.writing.appearance.settings,
      }),
    );

    // Las preferencias de lectura re-renderizan la cabecera y el contenedor,
    // pero no las props del editor.
    fireEvent.click(
      screen.getByRole('checkbox', { name: messages.writing.reading.indent }),
    );

    expect(counters.richTextRenders).toBe(afterLoad + 1);

    fireEvent.change(
      screen.getByRole('combobox', {
        name: messages.writing.reading.paperSize,
      }),
      { target: { value: 'a5' } },
    );

    expect(counters.richTextRenders).toBe(afterLoad + 1);

    // Las guías de página también son presentación: la casilla está habilitada
    // y marcarla no repinta el editor.
    fireEvent.click(
      screen.getByRole('checkbox', { name: messages.writing.reading.pages }),
    );

    expect(counters.richTextRenders).toBe(afterLoad + 1);
  });

  it('escribir no repinta la cabecera de la página', async () => {
    installWritingApi();
    renderPage();

    const type = await screen.findByRole('button', { name: 'type' });

    // El popover se abre antes de contar: sus controles son los memoizados.
    fireEvent.click(
      screen.getByRole('button', {
        name: messages.writing.appearance.settings,
      }),
    );

    const headerCheckboxes = countCheckbox(messages.writing.reading.indent);
    const spellCheckboxes = countCheckbox(messages.writing.editor.spellCheck);
    const rendersBefore = counters.richTextRenders;

    expect(headerCheckboxes).toBeGreaterThan(0);
    expect(spellCheckboxes).toBeGreaterThan(0);

    fireEvent.click(type);

    await screen.findByText(
      savedIndicator(BASE_TIME, 0),
      {},
      { timeout: 3_000 },
    );

    // La cabecera memoizada no se repintó; el editor sí (cambió el documento).
    expect(countCheckbox(messages.writing.reading.indent)).toBe(
      headerCheckboxes,
    );
    // El corrector vive ahora en el panel memoizado: escribir no lo repinta.
    expect(countCheckbox(messages.writing.editor.spellCheck)).toBe(
      spellCheckboxes,
    );
    expect(counters.richTextRenders).toBeGreaterThan(rendersBefore);
  });
});
