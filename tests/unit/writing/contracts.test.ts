import { describe, expect, it } from 'vitest';

import {
  WRITING_BOOK_DESCRIPTION_MAX_LENGTH,
  WRITING_BOOK_TITLE_MAX_LENGTH,
  WRITING_CHAPTER_NOTE_MAX_LENGTH,
  WRITING_CHAPTER_PREVIEW_MAX_LENGTH,
  WRITING_CHAPTER_STATUSES,
  WRITING_CHAPTER_STATUS_DEFAULT,
  WRITING_CHAPTER_SUMMARY_MAX_LENGTH,
  WRITING_CHAPTER_TEXT_MAX_LENGTH,
  WRITING_CHAPTER_TITLE_MAX_LENGTH,
  WRITING_EXPORT_FORMATS,
  WRITING_IDEA_TEXT_MAX_LENGTH,
  WRITING_LEXICON_CATEGORIES,
  WRITING_LEXICON_CATEGORY_DEFAULT,
  WRITING_LEXICON_TERMS_MAX_PER_WORLD,
  WRITING_LEXICON_TERM_MAX_LENGTH,
  WRITING_MARGIN_NOTES_MAX_PER_CHAPTER,
  WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH,
  WRITING_SEPARATORS_MAX_PER_CHAPTER,
  WRITING_VERSION_LABEL_MAX_LENGTH,
  WRITING_VERSION_PREVIEW_MAX_LENGTH,
  isWritingBackupState,
  isWritingBookDeleteResult,
  isWritingBookDetail,
  isWritingBookList,
  isWritingBookMoveDirection,
  isWritingBookSummary,
  isWritingChapterDeleteResult,
  isWritingChapterDetail,
  isWritingChapterList,
  isWritingChapterMoveDirection,
  isWritingChapterStatus,
  isWritingChapterSummary,
  isWritingChapterVersionList,
  isWritingChapterVersionSummary,
  isWritingExportFormat,
  isWritingExportResult,
  isWritingIdea,
  isWritingIdeaList,
  isWritingIdeaRemoveResult,
  isWritingIdeaStatus,
  isWritingLexiconCategory,
  isWritingLexiconEntry,
  isWritingLexiconEntryList,
  isWritingLexiconRemoveResult,
  isWritingMarginNote,
  isWritingMarginNoteList,
  isWritingMarginNoteRemoveResult,
  isWritingSceneSeparator,
  isWritingSceneSeparatorList,
  isWritingVersionCreateResult,
  isWritingVersionOrigin,
  isWritingVersionRestoreResult,
  type WritingBookSummary,
  type WritingChapterDetail,
  type WritingChapterNoteInput,
  type WritingChapterSetSeparatorsInput,
  type WritingChapterSetStatusInput,
  type WritingChapterSummary,
  type WritingChapterVersionSummary,
  type WritingExportInput,
  type WritingIdea,
  type WritingLexiconCreateInput,
  type WritingLexiconEntry,
  type WritingLexiconListInput,
  type WritingLexiconRemoveInput,
  type WritingLexiconUpdateInput,
  type WritingMarginNote,
  type WritingMarginNoteCreateInput,
  type WritingMarginNoteListInput,
  type WritingMarginNoteRemoveInput,
  type WritingMarginNoteUpdateInput,
  type WritingSceneSeparator,
} from '@/shared/contracts/writing';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const BOOK_ID = '01900000-0000-7000-8000-000000000005';
const CHAPTER_ID = '01900000-0000-7000-8000-000000000002';
const VERSION_ID = '01900000-0000-7000-8000-000000000003';
const IDEA_ID = '01900000-0000-7000-8000-000000000004';
const SEPARATOR_ID = '01900000-0000-7000-8000-000000000006';
const MARGIN_NOTE_ID = '01900000-0000-7000-8000-000000000007';
const LEXICON_ENTRY_ID = '01900000-0000-7000-8000-000000000008';

const bookSummary: WritingBookSummary = {
  id: BOOK_ID,
  worldId: WORLD_ID,
  title: 'Trilogía del umbral',
  description: 'La guerra del norte contada desde dentro.',
  orderIndex: 0,
  chapterCount: 12,
  wordCount: 48_000,
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_100_000,
};

const chapterSummary: WritingChapterSummary = {
  id: CHAPTER_ID,
  worldId: WORLD_ID,
  bookId: BOOK_ID,
  title: 'El umbral del norte',
  orderIndex: 0,
  wordCount: 1_204,
  textPreview: 'La nieve cubría el paso cuando Mara llegó.',
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_100_000,
};

const chapterDetail: WritingChapterDetail = {
  ...chapterSummary,
  document: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'La nieve cubría el paso.' }],
      },
    ],
  },
  text: 'La nieve cubría el paso.',
};

const versionSummary: WritingChapterVersionSummary = {
  id: VERSION_ID,
  chapterId: CHAPTER_ID,
  origin: 'manual',
  label: 'Antes de reescribir',
  textPreview: 'La nieve cubría el paso.',
  createdAt: 1_760_000_200_000,
};

const idea: WritingIdea = {
  id: IDEA_ID,
  worldId: WORLD_ID,
  text: 'Que Mara dude antes de cruzar.\nY que el guía lo note.',
  status: 'open',
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_000_000,
};

const sceneSeparator: WritingSceneSeparator = {
  id: SEPARATOR_ID,
  blockIndex: 2,
};

const marginNote: WritingMarginNote = {
  id: MARGIN_NOTE_ID,
  text: '¿Mara cruza el Umbral antes del alba?',
  resolved: false,
  createdAt: 1_760_000_300_000,
  updatedAt: 1_760_000_400_000,
};

const lexiconEntry: WritingLexiconEntry = {
  id: LEXICON_ENTRY_ID,
  term: 'Álfheim',
  category: 'place',
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_500_000,
};

describe('contrato de libros', () => {
  it('acepta un resumen, un detalle y una lista válidos', () => {
    expect(isWritingBookSummary(bookSummary)).toBe(true);
    expect(isWritingBookDetail(bookSummary)).toBe(true);
    expect(isWritingBookList([])).toBe(true);
    expect(isWritingBookList([bookSummary, bookSummary])).toBe(true);
    expect(isWritingBookDeleteResult({ deleted: true })).toBe(true);
  });

  it('acepta un libro sin capítulos ni descripción', () => {
    expect(
      isWritingBookSummary({
        ...bookSummary,
        description: '',
        chapterCount: 0,
        wordCount: 0,
      }),
    ).toBe(true);
  });

  it('valida las direcciones de reordenación', () => {
    expect(isWritingBookMoveDirection('up')).toBe(true);
    expect(isWritingBookMoveDirection('down')).toBe(true);
    expect(isWritingBookMoveDirection('top')).toBe(false);
  });

  it('rechaza libros manipulados', () => {
    expect(isWritingBookSummary(null)).toBe(false);
    expect(isWritingBookSummary({})).toBe(false);
    expect(isWritingBookSummary([bookSummary])).toBe(false);
    expect(isWritingBookSummary({ ...bookSummary, id: '' })).toBe(false);
    expect(isWritingBookSummary({ ...bookSummary, orderIndex: -1 })).toBe(
      false,
    );
    expect(isWritingBookSummary({ ...bookSummary, orderIndex: 1.5 })).toBe(
      false,
    );
    expect(isWritingBookSummary({ ...bookSummary, chapterCount: -2 })).toBe(
      false,
    );
    expect(isWritingBookSummary({ ...bookSummary, wordCount: 'muchas' })).toBe(
      false,
    );
    expect(
      isWritingBookSummary({
        ...bookSummary,
        title: 'x'.repeat(WRITING_BOOK_TITLE_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(
      isWritingBookSummary({
        ...bookSummary,
        description: 'x'.repeat(WRITING_BOOK_DESCRIPTION_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(isWritingBookSummary({ ...bookSummary, createdAt: -1 })).toBe(false);
    expect(isWritingBookSummary({ ...bookSummary, updatedAt: 'ayer' })).toBe(
      false,
    );
    expect(isWritingBookList([{ ...bookSummary, id: 7 }])).toBe(false);
    expect(isWritingBookList(bookSummary)).toBe(false);
    expect(isWritingBookDeleteResult({ deleted: 'sí' })).toBe(false);
    expect(isWritingBookDeleteResult({})).toBe(false);
  });

  it('tolera campos extra de una respuesta más reciente', () => {
    expect(isWritingBookSummary({ ...bookSummary, revision: 3 })).toBe(true);
    expect(isWritingBookDetail({ ...bookSummary, extra: true })).toBe(true);
  });
});

describe('contrato de capítulos', () => {
  it('acepta un resumen y un detalle válidos', () => {
    expect(isWritingChapterSummary(chapterSummary)).toBe(true);
    expect(isWritingChapterDetail(chapterDetail)).toBe(true);
    expect(isWritingChapterList([chapterSummary])).toBe(true);
    expect(isWritingChapterDeleteResult({ deleted: true })).toBe(true);
  });

  it('acepta un capítulo vacío sin documento', () => {
    expect(
      isWritingChapterDetail({
        ...chapterSummary,
        wordCount: 0,
        textPreview: '',
        document: null,
        text: '',
      }),
    ).toBe(true);
  });

  it('acepta contenido largo dentro del límite', () => {
    const text = 'x'.repeat(WRITING_CHAPTER_TEXT_MAX_LENGTH);

    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        text,
      }),
    ).toBe(true);
  });

  it('acepta un resumen breve dentro del límite', () => {
    expect(isWritingChapterSummary({ ...chapterSummary, summary: '' })).toBe(
      true,
    );
    expect(
      isWritingChapterSummary({
        ...chapterSummary,
        summary: 'x'.repeat(WRITING_CHAPTER_SUMMARY_MAX_LENGTH),
      }),
    ).toBe(true);
  });

  it('rechaza resúmenes manipulados', () => {
    expect(isWritingChapterSummary(null)).toBe(false);
    expect(isWritingChapterSummary({})).toBe(false);
    expect(isWritingChapterSummary([chapterSummary])).toBe(false);
    expect(isWritingChapterSummary({ ...chapterSummary, id: '' })).toBe(false);
    expect(isWritingChapterSummary({ ...chapterSummary, bookId: '' })).toBe(
      false,
    );
    expect(
      isWritingChapterSummary({ ...chapterSummary, bookId: undefined }),
    ).toBe(false);
    expect(isWritingChapterSummary({ ...chapterSummary, summary: 7 })).toBe(
      false,
    );
    expect(
      isWritingChapterSummary({
        ...chapterSummary,
        summary: 'x'.repeat(WRITING_CHAPTER_SUMMARY_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(isWritingChapterSummary({ ...chapterSummary, orderIndex: -1 })).toBe(
      false,
    );
    expect(
      isWritingChapterSummary({ ...chapterSummary, orderIndex: 1.5 }),
    ).toBe(false);
    expect(
      isWritingChapterSummary({ ...chapterSummary, wordCount: 'muchas' }),
    ).toBe(false);
    expect(
      isWritingChapterSummary({
        ...chapterSummary,
        title: 'x'.repeat(WRITING_CHAPTER_TITLE_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(
      isWritingChapterSummary({
        ...chapterSummary,
        textPreview: 'x'.repeat(WRITING_CHAPTER_PREVIEW_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(isWritingChapterSummary({ ...chapterSummary, createdAt: -1 })).toBe(
      false,
    );
    expect(
      isWritingChapterSummary({ ...chapterSummary, updatedAt: 'ayer' }),
    ).toBe(false);
  });

  it('rechaza detalles con documento o texto inválidos', () => {
    expect(
      isWritingChapterDetail({ ...chapterDetail, document: { type: 'p' } }),
    ).toBe(false);
    expect(isWritingChapterDetail({ ...chapterDetail, text: 42 })).toBe(false);
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        text: 'x'.repeat(WRITING_CHAPTER_TEXT_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(isWritingChapterDetail(chapterSummary)).toBe(false);
  });

  it('acepta la nota de autor nullable dentro del límite', () => {
    expect(isWritingChapterDetail({ ...chapterDetail, authorNote: null })).toBe(
      true,
    );
    expect(isWritingChapterDetail({ ...chapterDetail, authorNote: '' })).toBe(
      true,
    );
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        authorNote: 'Mara duda antes de cruzar.\nEl guía lo nota.',
      }),
    ).toBe(true);
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        authorNote: 'x'.repeat(WRITING_CHAPTER_NOTE_MAX_LENGTH),
      }),
    ).toBe(true);
  });

  it('rechaza una nota de autor manipulada', () => {
    expect(isWritingChapterDetail({ ...chapterDetail, authorNote: 7 })).toBe(
      false,
    );
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        authorNote: 'x'.repeat(WRITING_CHAPTER_NOTE_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        authorNote: { text: 'Mara' },
      }),
    ).toBe(false);
  });

  it('tipa el input para guardar la nota del capítulo', () => {
    const input: WritingChapterNoteInput = {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      note: 'Revisar el arco de Mara.',
    };
    const clearInput: WritingChapterNoteInput = { ...input, note: null };

    expect(input.chapterId).toBe(CHAPTER_ID);
    expect(clearInput.note).toBeNull();
    expect(
      isWritingChapterDetail({ ...chapterDetail, authorNote: input.note }),
    ).toBe(true);
  });

  it('valida la lista y las direcciones de reordenación', () => {
    expect(isWritingChapterList([])).toBe(true);
    expect(isWritingChapterList([chapterSummary, chapterSummary])).toBe(true);
    expect(isWritingChapterList([{ ...chapterSummary, id: 7 }])).toBe(false);
    expect(isWritingChapterList(chapterSummary)).toBe(false);
    expect(isWritingChapterMoveDirection('up')).toBe(true);
    expect(isWritingChapterMoveDirection('down')).toBe(true);
    expect(isWritingChapterMoveDirection('top')).toBe(false);
  });

  it('tolera campos extra de una respuesta más reciente', () => {
    expect(isWritingChapterSummary({ ...chapterSummary, revision: 3 })).toBe(
      true,
    );
    expect(isWritingChapterDetail({ ...chapterDetail, extra: true })).toBe(
      true,
    );
  });

  it('valida el estado de la copia espejo del guardado', () => {
    expect(isWritingBackupState('saved')).toBe(true);
    expect(isWritingBackupState('failed')).toBe(true);
    expect(isWritingBackupState('pending')).toBe(false);
    expect(isWritingBackupState(undefined)).toBe(false);
    expect(isWritingChapterDetail({ ...chapterDetail, backup: 'saved' })).toBe(
      true,
    );
    expect(isWritingChapterDetail({ ...chapterDetail, backup: 'failed' })).toBe(
      true,
    );
    expect(isWritingChapterDetail({ ...chapterDetail, backup: 'otro' })).toBe(
      false,
    );
  });

  it('acepta estado, separadores, notas y copia espejo combinados', () => {
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        backup: 'saved',
        status: 'in-review',
        separators: [sceneSeparator],
        marginNotes: [marginNote],
      }),
    ).toBe(true);
  });

  it('acepta un capítulo antiguo sin los campos nuevos', () => {
    expect(
      isWritingChapterDetail({
        ...chapterSummary,
        document: null,
        text: 'La nieve cubría el paso.',
      }),
    ).toBe(true);
  });

  it('rechaza estado, separadores o notas inválidos en el detalle', () => {
    expect(
      isWritingChapterDetail({ ...chapterDetail, status: 'archived' }),
    ).toBe(false);
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        separators: [{ id: 'sep-1', blockIndex: -1 }],
      }),
    ).toBe(false);
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        separators: [{ id: 'sep-1', blockIndex: 0.5 }],
      }),
    ).toBe(false);
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        separators: Array.from(
          { length: WRITING_SEPARATORS_MAX_PER_CHAPTER + 1 },
          (_, index) => ({ id: `sep-${index}`, blockIndex: index }),
        ),
      }),
    ).toBe(false);
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        marginNotes: [{ ...marginNote, text: '' }],
      }),
    ).toBe(false);
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        marginNotes: [{ ...marginNote, resolved: 'sí' }],
      }),
    ).toBe(false);
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        marginNotes: [{ ...marginNote, createdAt: -1 }],
      }),
    ).toBe(false);
    expect(
      isWritingChapterDetail({
        ...chapterDetail,
        marginNotes: Array.from(
          { length: WRITING_MARGIN_NOTES_MAX_PER_CHAPTER + 1 },
          () => marginNote,
        ),
      }),
    ).toBe(false);
  });
});

describe('contrato de versiones de capítulo', () => {
  it('valida orígenes y metadatos', () => {
    expect(isWritingVersionOrigin('auto')).toBe(true);
    expect(isWritingVersionOrigin('manual')).toBe(true);
    expect(isWritingVersionOrigin('restore')).toBe(true);
    expect(isWritingVersionOrigin('backup')).toBe(false);
    expect(isWritingChapterVersionSummary(versionSummary)).toBe(true);
    expect(
      isWritingChapterVersionSummary({ ...versionSummary, label: null }),
    ).toBe(true);
    expect(isWritingChapterVersionList([versionSummary])).toBe(true);
    expect(isWritingChapterVersionList([{ ...versionSummary, id: '' }])).toBe(
      false,
    );
  });

  it('rechaza etiquetas y vistas previas fuera de límite', () => {
    expect(
      isWritingChapterVersionSummary({
        ...versionSummary,
        label: 'x'.repeat(WRITING_VERSION_LABEL_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(
      isWritingChapterVersionSummary({
        ...versionSummary,
        textPreview: 'x'.repeat(WRITING_VERSION_PREVIEW_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(
      isWritingChapterVersionSummary({ ...versionSummary, origin: 'otro' }),
    ).toBe(false);
  });

  it('valida los resultados de guardar y restaurar', () => {
    expect(
      isWritingVersionCreateResult({
        created: true,
        version: versionSummary,
      }),
    ).toBe(true);
    expect(
      isWritingVersionCreateResult({ created: false, reason: 'manual-limit' }),
    ).toBe(true);
    expect(
      isWritingVersionCreateResult({ created: false, reason: 'not-found' }),
    ).toBe(true);
    expect(
      isWritingVersionCreateResult({ created: false, reason: 'backup-failed' }),
    ).toBe(false);
    expect(
      isWritingVersionCreateResult({ created: true, version: { id: 1 } }),
    ).toBe(false);
    expect(isWritingVersionRestoreResult({ restored: true })).toBe(true);
    expect(
      isWritingVersionRestoreResult({ restored: false, reason: 'unchanged' }),
    ).toBe(true);
    expect(
      isWritingVersionRestoreResult({
        restored: false,
        reason: 'world-in-trash',
      }),
    ).toBe(false);
  });
});

describe('contrato de ideas', () => {
  it('acepta ideas con saltos de línea y estados admitidos', () => {
    expect(isWritingIdeaStatus('open')).toBe(true);
    expect(isWritingIdeaStatus('resolved')).toBe(true);
    expect(isWritingIdeaStatus('archived')).toBe(true);
    expect(isWritingIdeaStatus('deleted')).toBe(false);
    expect(isWritingIdea(idea)).toBe(true);
    expect(isWritingIdeaList([idea])).toBe(true);
    expect(isWritingIdeaRemoveResult({ removed: true })).toBe(true);
  });

  it('rechaza ideas manipuladas', () => {
    expect(isWritingIdea({ ...idea, text: 7 })).toBe(false);
    expect(
      isWritingIdea({
        ...idea,
        text: 'x'.repeat(WRITING_IDEA_TEXT_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(isWritingIdea({ ...idea, status: 'borrada' })).toBe(false);
    expect(isWritingIdea({ ...idea, createdAt: -5 })).toBe(false);
    expect(isWritingIdeaList([{ ...idea, id: '' }])).toBe(false);
    expect(isWritingIdeaRemoveResult({ removed: 'sí' })).toBe(false);
    expect(isWritingIdeaRemoveResult({})).toBe(false);
  });
});

describe('contrato de estado de capítulo', () => {
  it('valida los estados admitidos y el estado por defecto', () => {
    expect(WRITING_CHAPTER_STATUS_DEFAULT).toBe('draft');
    expect(isWritingChapterStatus(WRITING_CHAPTER_STATUS_DEFAULT)).toBe(true);

    for (const status of WRITING_CHAPTER_STATUSES) {
      expect(isWritingChapterStatus(status)).toBe(true);
    }

    expect(isWritingChapterStatus('published')).toBe(false);
    expect(isWritingChapterStatus('archived')).toBe(false);
    expect(isWritingChapterStatus(undefined)).toBe(false);
    expect(isWritingChapterStatus(7)).toBe(false);
  });

  it('tipa el input para cambiar el estado', () => {
    const input: WritingChapterSetStatusInput = {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      status: 'in-review',
    };

    expect(input.chapterId).toBe(CHAPTER_ID);
    expect(isWritingChapterStatus(input.status)).toBe(true);
  });
});

describe('contrato de separadores de escena', () => {
  it('acepta separadores anclados a bloques válidos', () => {
    expect(isWritingSceneSeparator(sceneSeparator)).toBe(true);
    expect(isWritingSceneSeparator({ id: 'sep-1', blockIndex: 0 })).toBe(true);
    expect(isWritingSceneSeparatorList([])).toBe(true);
    expect(isWritingSceneSeparatorList([sceneSeparator])).toBe(true);
  });

  it('rechaza separadores manipulados', () => {
    expect(isWritingSceneSeparator(null)).toBe(false);
    expect(isWritingSceneSeparator({})).toBe(false);
    expect(isWritingSceneSeparator({ id: '', blockIndex: 0 })).toBe(false);
    expect(isWritingSceneSeparator({ id: 'sep-1', blockIndex: -1 })).toBe(
      false,
    );
    expect(isWritingSceneSeparator({ id: 'sep-1', blockIndex: 1.5 })).toBe(
      false,
    );
    expect(isWritingSceneSeparator({ id: 'sep-1', blockIndex: '3' })).toBe(
      false,
    );
    expect(isWritingSceneSeparatorList([{ id: 'sep-1', blockIndex: -1 }])).toBe(
      false,
    );
    expect(isWritingSceneSeparatorList(sceneSeparator)).toBe(false);
  });

  it('respeta el máximo de separadores por capítulo', () => {
    const separators = Array.from(
      { length: WRITING_SEPARATORS_MAX_PER_CHAPTER },
      (_, index) => ({ id: `sep-${index}`, blockIndex: index }),
    );

    expect(isWritingSceneSeparatorList(separators)).toBe(true);
    expect(
      isWritingSceneSeparatorList([
        ...separators,
        { id: 'sep-extra', blockIndex: 0 },
      ]),
    ).toBe(false);
  });

  it('tipa el input para guardar los separadores', () => {
    const input: WritingChapterSetSeparatorsInput = {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      separators: [sceneSeparator],
    };

    expect(input.chapterId).toBe(CHAPTER_ID);
    expect(isWritingSceneSeparatorList(input.separators)).toBe(true);
  });
});

describe('contrato de notas al margen', () => {
  it('acepta notas con acentos y mayúsculas', () => {
    expect(isWritingMarginNote(marginNote)).toBe(true);
    expect(
      isWritingMarginNote({
        ...marginNote,
        text: 'Álfheim y Mara: revisar la mayúscula del nombre.',
        resolved: true,
      }),
    ).toBe(true);
    expect(isWritingMarginNoteList([])).toBe(true);
    expect(isWritingMarginNoteList([marginNote])).toBe(true);
    expect(isWritingMarginNoteRemoveResult({ removed: true })).toBe(true);
  });

  it('valida el texto de una nota dentro y fuera de límite', () => {
    expect(isWritingMarginNote({ ...marginNote, text: '' })).toBe(false);
    expect(
      isWritingMarginNote({
        ...marginNote,
        text: 'x'.repeat(WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH),
      }),
    ).toBe(true);
    expect(
      isWritingMarginNote({
        ...marginNote,
        text: 'x'.repeat(WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH + 1),
      }),
    ).toBe(false);
  });

  it('rechaza notas mal formadas', () => {
    expect(isWritingMarginNote(null)).toBe(false);
    expect(isWritingMarginNote({})).toBe(false);
    expect(isWritingMarginNote({ ...marginNote, id: '' })).toBe(false);
    expect(isWritingMarginNote({ ...marginNote, resolved: 'sí' })).toBe(false);
    expect(isWritingMarginNote({ ...marginNote, createdAt: -1 })).toBe(false);
    expect(isWritingMarginNote({ ...marginNote, updatedAt: 'ayer' })).toBe(
      false,
    );
    expect(isWritingMarginNoteList([{ ...marginNote, resolved: 1 }])).toBe(
      false,
    );
    expect(isWritingMarginNoteRemoveResult({ removed: 'sí' })).toBe(false);
    expect(isWritingMarginNoteRemoveResult({})).toBe(false);
  });

  it('respeta el máximo de notas por capítulo', () => {
    const notes = Array.from(
      { length: WRITING_MARGIN_NOTES_MAX_PER_CHAPTER },
      () => marginNote,
    );

    expect(isWritingMarginNoteList(notes)).toBe(true);
    expect(isWritingMarginNoteList([...notes, marginNote])).toBe(false);
  });

  it('tipa los inputs de las operaciones de notas', () => {
    const listInput: WritingMarginNoteListInput = {
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
    };
    const createInput: WritingMarginNoteCreateInput = {
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
      text: 'Álfheim aparece antes de tiempo.',
    };
    const updateInput: WritingMarginNoteUpdateInput = {
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
      noteId: marginNote.id,
      resolved: true,
    };
    const removeInput: WritingMarginNoteRemoveInput = {
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
      noteId: marginNote.id,
    };

    expect(listInput.chapterId).toBe(CHAPTER_ID);
    expect(isWritingMarginNote({ ...marginNote, text: createInput.text })).toBe(
      true,
    );
    expect(updateInput.resolved).toBe(true);
    expect(removeInput.noteId).toBe(marginNote.id);
  });
});

describe('contrato de léxico del mundo', () => {
  it('valida las categorías y la categoría por defecto', () => {
    expect(WRITING_LEXICON_CATEGORY_DEFAULT).toBe('other');
    expect(isWritingLexiconCategory(WRITING_LEXICON_CATEGORY_DEFAULT)).toBe(
      true,
    );

    for (const category of WRITING_LEXICON_CATEGORIES) {
      expect(isWritingLexiconCategory(category)).toBe(true);
    }

    expect(isWritingLexiconCategory('character')).toBe(false);
    expect(isWritingLexiconCategory(undefined)).toBe(false);
  });

  it('acepta entradas con acentos y mayúsculas', () => {
    expect(isWritingLexiconEntry(lexiconEntry)).toBe(true);
    expect(
      isWritingLexiconEntry({
        ...lexiconEntry,
        term: 'Mara',
        category: 'proper-noun',
      }),
    ).toBe(true);
    expect(isWritingLexiconEntryList([])).toBe(true);
    expect(isWritingLexiconEntryList([lexiconEntry])).toBe(true);
    expect(isWritingLexiconRemoveResult({ removed: false })).toBe(true);
  });

  it('rechaza entradas manipuladas', () => {
    expect(isWritingLexiconEntry(null)).toBe(false);
    expect(isWritingLexiconEntry({})).toBe(false);
    expect(isWritingLexiconEntry({ ...lexiconEntry, id: '' })).toBe(false);
    expect(isWritingLexiconEntry({ ...lexiconEntry, term: '' })).toBe(false);
    expect(
      isWritingLexiconEntry({
        ...lexiconEntry,
        term: 'x'.repeat(WRITING_LEXICON_TERM_MAX_LENGTH + 1),
      }),
    ).toBe(false);
    expect(
      isWritingLexiconEntry({ ...lexiconEntry, category: 'personaje' }),
    ).toBe(false);
    expect(isWritingLexiconEntry({ ...lexiconEntry, createdAt: -1 })).toBe(
      false,
    );
    expect(isWritingLexiconEntryList([{ ...lexiconEntry, term: 7 }])).toBe(
      false,
    );
    expect(isWritingLexiconRemoveResult({ removed: 'sí' })).toBe(false);
  });

  it('respeta el máximo de entradas por mundo', () => {
    const entries = Array.from(
      { length: WRITING_LEXICON_TERMS_MAX_PER_WORLD },
      () => lexiconEntry,
    );

    expect(isWritingLexiconEntryList(entries)).toBe(true);
    expect(isWritingLexiconEntryList([...entries, lexiconEntry])).toBe(false);
    expect(isWritingLexiconEntryList(lexiconEntry)).toBe(false);
  });

  it('tipa los inputs de las operaciones de léxico', () => {
    const listInput: WritingLexiconListInput = {
      worldId: WORLD_ID,
      category: 'place',
    };
    const createInput: WritingLexiconCreateInput = {
      worldId: WORLD_ID,
      term: 'Álfheim',
    };
    const updateInput: WritingLexiconUpdateInput = {
      worldId: WORLD_ID,
      entryId: lexiconEntry.id,
      category: 'proper-noun',
    };
    const removeInput: WritingLexiconRemoveInput = {
      worldId: WORLD_ID,
      entryId: lexiconEntry.id,
    };

    expect(listInput.category).toBe('place');
    expect(
      isWritingLexiconEntry({ ...lexiconEntry, term: createInput.term }),
    ).toBe(true);
    expect(updateInput.entryId).toBe(lexiconEntry.id);
    expect(removeInput.entryId).toBe(lexiconEntry.id);
  });
});

describe('contrato de exportación de capítulos', () => {
  it('admite los formatos reservados', () => {
    for (const format of WRITING_EXPORT_FORMATS) {
      expect(isWritingExportFormat(format)).toBe(true);
    }

    expect(isWritingExportFormat('markdown')).toBe(true);
    expect(isWritingExportFormat('text')).toBe(true);
    expect(isWritingExportFormat('docx')).toBe(true);
    expect(isWritingExportFormat('epub')).toBe(true);
    expect(isWritingExportFormat('pdf')).toBe(true);
  });

  it('rechaza formatos no soportados', () => {
    expect(isWritingExportFormat('odt')).toBe(false);
    expect(isWritingExportFormat(undefined)).toBe(false);
    expect(isWritingExportFormat(null)).toBe(false);
    expect(isWritingExportFormat('DOCX')).toBe(false);
  });

  it('acepta un resultado guardado con basename o cancelado', () => {
    expect(isWritingExportResult({ status: 'cancelled' })).toBe(true);
    expect(
      isWritingExportResult({ status: 'saved', fileName: 'manuscrito.md' }),
    ).toBe(true);
    expect(
      isWritingExportResult({ status: 'saved', fileName: 'Mi libro (v2).txt' }),
    ).toBe(true);
  });

  it('rechaza resultados manipulados o con rutas', () => {
    expect(isWritingExportResult(null)).toBe(false);
    expect(isWritingExportResult({})).toBe(false);
    expect(isWritingExportResult({ status: 'error' })).toBe(false);
    expect(isWritingExportResult({ status: 'saved' })).toBe(false);
    expect(isWritingExportResult({ status: 'saved', fileName: '' })).toBe(
      false,
    );
    expect(
      isWritingExportResult({
        status: 'saved',
        fileName: 'C:\\Users\\demo\\manuscrito.md',
      }),
    ).toBe(false);
    expect(
      isWritingExportResult({ status: 'saved', fileName: 'carpeta/libro.md' }),
    ).toBe(false);
    expect(
      isWritingExportResult({ status: 'saved', fileName: 'x'.repeat(256) }),
    ).toBe(false);
  });

  it('tipa la entrada de exportación sin extensión ni rutas', () => {
    const input: WritingExportInput = {
      format: 'markdown',
      suggestedName: 'El umbral del norte',
      content: new TextEncoder().encode('# El umbral'),
    };

    expect(isWritingExportFormat(input.format)).toBe(true);
    expect(input.suggestedName).not.toMatch(/[\\/]/);
    expect(input.content).toBeInstanceOf(Uint8Array);
  });
});
