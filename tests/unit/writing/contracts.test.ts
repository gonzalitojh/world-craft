import { describe, expect, it } from 'vitest';

import {
  WRITING_BOOK_DESCRIPTION_MAX_LENGTH,
  WRITING_BOOK_TITLE_MAX_LENGTH,
  WRITING_CHAPTER_PREVIEW_MAX_LENGTH,
  WRITING_CHAPTER_SUMMARY_MAX_LENGTH,
  WRITING_CHAPTER_TEXT_MAX_LENGTH,
  WRITING_CHAPTER_TITLE_MAX_LENGTH,
  WRITING_IDEA_TEXT_MAX_LENGTH,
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
  isWritingChapterSummary,
  isWritingChapterVersionList,
  isWritingChapterVersionSummary,
  isWritingIdea,
  isWritingIdeaList,
  isWritingIdeaRemoveResult,
  isWritingIdeaStatus,
  isWritingVersionCreateResult,
  isWritingVersionOrigin,
  isWritingVersionRestoreResult,
  type WritingBookSummary,
  type WritingChapterDetail,
  type WritingChapterSummary,
  type WritingChapterVersionSummary,
  type WritingIdea,
} from '@/shared/contracts/writing';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const BOOK_ID = '01900000-0000-7000-8000-000000000005';
const CHAPTER_ID = '01900000-0000-7000-8000-000000000002';
const VERSION_ID = '01900000-0000-7000-8000-000000000003';
const IDEA_ID = '01900000-0000-7000-8000-000000000004';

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
