import { describe, expect, it, vi } from 'vitest';

import { IpcInputError } from '@/main/ipc/errors';
import {
  createWritingIpcHandlers,
  type WritingIpcHandlers,
} from '@/main/ipc/handlers/writing';
import {
  bookCreatePayloadSchema,
  bookListPayloadSchema,
  bookRemovePayloadSchema,
  bookRenamePayloadSchema,
  bookReorderPayloadSchema,
  chapterCreatePayloadSchema,
  chapterGetPayloadSchema,
  chapterListPayloadSchema,
  chapterRemovePayloadSchema,
  chapterRenamePayloadSchema,
  chapterReorderPayloadSchema,
  chapterSavePayloadSchema,
  chapterSetNotePayloadSchema,
  chapterSetSeparatorsPayloadSchema,
  chapterSetStatusPayloadSchema,
  exportPayloadSchema,
  ideaCreatePayloadSchema,
  ideaListPayloadSchema,
  ideaRemovePayloadSchema,
  ideaSetStatusPayloadSchema,
  ideaUpdatePayloadSchema,
  lexiconCreatePayloadSchema,
  lexiconListPayloadSchema,
  lexiconRemovePayloadSchema,
  lexiconUpdatePayloadSchema,
  marginNoteCreatePayloadSchema,
  marginNoteListPayloadSchema,
  marginNoteRemovePayloadSchema,
  marginNoteUpdatePayloadSchema,
  versionCreatePayloadSchema,
  versionListPayloadSchema,
  versionRestorePayloadSchema,
  type ChapterCreatePayload,
  type ChapterListPayload,
} from '@/main/ipc/schemas/writing';
import { WritingExportError } from '@/main/writing/export';
import type { WorldLexicon } from '@/main/writing/lexicon';
import { WritingInputError, type WritingService } from '@/main/writing/service';
import { IPC_CHANNELS } from '@/shared/contracts/channels';
import type { EntityRichTextDocument } from '@/shared/contracts/entities';
import {
  WRITING_CHAPTER_NOTE_MAX_LENGTH,
  WRITING_EXPORT_FILE_NAME_MAX_LENGTH,
  WRITING_EXPORT_MAX_BYTES,
} from '@/shared/contracts/writing';
import type {
  WritingBookDetail,
  WritingBookSummary,
  WritingChapterDetail,
  WritingChapterSummary,
  WritingChapterVersionSummary,
  WritingIdea,
  WritingLexiconEntry,
  WritingMarginNote,
  WritingVersionCreateResult,
  WritingVersionRestoreResult,
} from '@/shared/contracts/writing';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const BOOK_ID = '01900000-0000-7000-8000-000000000005';
const CHAPTER_ID = '01900000-0000-7000-8000-000000000002';
const VERSION_ID = '01900000-0000-7000-8000-000000000003';
const IDEA_ID = '01900000-0000-7000-8000-000000000004';
const NOTE_ID = '01900000-0000-7000-8000-000000000006';
const LEXICON_ID = '01900000-0000-7000-8000-000000000007';
const SEPARATOR_ID = '01900000-0000-7000-8000-000000000008';

const bookSummary: WritingBookSummary = {
  id: BOOK_ID,
  worldId: WORLD_ID,
  title: 'Trilogía del umbral',
  description: 'La guerra del norte contada desde dentro.',
  orderIndex: 0,
  chapterCount: 1,
  wordCount: 1_204,
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_100_000,
};

const bookDetail: WritingBookDetail = bookSummary;

const chapterSummary: WritingChapterSummary = {
  id: CHAPTER_ID,
  worldId: WORLD_ID,
  bookId: BOOK_ID,
  title: 'El umbral del norte',
  orderIndex: 0,
  wordCount: 1_204,
  textPreview: 'La nieve cubría el paso.',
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
  text: 'Que Mara dude antes de cruzar.',
  status: 'open',
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_000_000,
};

const marginNote: WritingMarginNote = {
  id: NOTE_ID,
  text: '¿Mara duda antes de cruzar?',
  resolved: false,
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_000_000,
};

const lexiconEntry: WritingLexiconEntry = {
  id: LEXICON_ID,
  term: 'Mara',
  category: 'proper-noun',
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_000_000,
};

const validDocument: EntityRichTextDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [{ type: 'text', text: 'La nieve cubría el paso.' }],
    },
  ],
};

function createService(
  overrides: Partial<WritingService> = {},
): WritingService {
  return {
    listBooks: vi.fn(() => [bookSummary]),
    createBook: vi.fn(() => bookDetail),
    renameBook: vi.fn(() => bookDetail),
    reorderBook: vi.fn(() => [bookSummary]),
    removeBook: vi.fn(() => ({ deleted: true })),
    listChapters: vi.fn(() => [chapterSummary]),
    getChapter: vi.fn(() => chapterDetail),
    createChapter: vi.fn(() => chapterDetail),
    renameChapter: vi.fn(() => chapterDetail),
    reorderChapter: vi.fn(() => [chapterSummary]),
    removeChapter: vi.fn(() => ({ deleted: true })),
    saveChapter: vi.fn(() => chapterDetail),
    setChapterStatus: vi.fn(() => chapterDetail),
    setChapterSeparators: vi.fn(() => chapterDetail),
    setChapterNote: vi.fn(() => chapterDetail),
    listVersions: vi.fn(() => [versionSummary]),
    createVersion: vi.fn((): WritingVersionCreateResult => ({
      created: true,
      version: versionSummary,
    })),
    restoreVersion: vi.fn((): WritingVersionRestoreResult => ({
      restored: true,
    })),
    listMarginNotes: vi.fn(() => [marginNote]),
    createMarginNote: vi.fn(() => marginNote),
    updateMarginNote: vi.fn(() => marginNote),
    removeMarginNote: vi.fn(() => ({ removed: true })),
    listIdeas: vi.fn(() => [idea]),
    createIdea: vi.fn(() => idea),
    updateIdea: vi.fn(() => idea),
    setIdeaStatus: vi.fn(() => idea),
    removeIdea: vi.fn(() => ({ removed: true })),
    listLexicon: vi.fn(() => [lexiconEntry]),
    createLexiconEntry: vi.fn(() => lexiconEntry),
    updateLexiconEntry: vi.fn(() => lexiconEntry),
    removeLexiconEntry: vi.fn(() => ({ removed: true })),
    ...overrides,
  };
}

type WritingChannel = keyof WritingIpcHandlers;

interface DelegationCase {
  readonly channel: WritingChannel;
  readonly method: keyof WritingService;
  readonly payload: unknown;
  readonly result: unknown;
}

/**
 * Un caso por canal: el payload válido según el esquema y lo que devuelve el
 * doble del servicio. Varios payloads llevan espacios a propósito para probar
 * que el handler recibe el valor ya parseado (recortado) y no el crudo.
 */
const delegationCases: readonly DelegationCase[] = [
  {
    channel: IPC_CHANNELS.writingBooksList,
    method: 'listBooks',
    payload: { worldId: WORLD_ID },
    result: [bookSummary],
  },
  {
    channel: IPC_CHANNELS.writingBooksCreate,
    method: 'createBook',
    payload: { worldId: WORLD_ID, title: '  Trilogía del umbral  ' },
    result: bookDetail,
  },
  {
    channel: IPC_CHANNELS.writingBooksRename,
    method: 'renameBook',
    payload: {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      title: 'Nuevo',
      description: '  Otra descripción  ',
    },
    result: bookDetail,
  },
  {
    channel: IPC_CHANNELS.writingBooksReorder,
    method: 'reorderBook',
    payload: { worldId: WORLD_ID, bookId: BOOK_ID, direction: 'down' },
    result: [bookSummary],
  },
  {
    channel: IPC_CHANNELS.writingBooksRemove,
    method: 'removeBook',
    payload: { worldId: WORLD_ID, bookId: BOOK_ID },
    result: { deleted: true },
  },
  {
    channel: IPC_CHANNELS.writingChaptersList,
    method: 'listChapters',
    payload: { worldId: WORLD_ID, bookId: BOOK_ID },
    result: [chapterSummary],
  },
  {
    channel: IPC_CHANNELS.writingChaptersGet,
    method: 'getChapter',
    payload: { worldId: WORLD_ID, bookId: BOOK_ID, chapterId: CHAPTER_ID },
    result: chapterDetail,
  },
  {
    channel: IPC_CHANNELS.writingChaptersCreate,
    method: 'createChapter',
    payload: { worldId: WORLD_ID, bookId: BOOK_ID, title: '  El umbral  ' },
    result: chapterDetail,
  },
  {
    channel: IPC_CHANNELS.writingChaptersRename,
    method: 'renameChapter',
    payload: {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      title: 'Nuevo',
    },
    result: chapterDetail,
  },
  {
    channel: IPC_CHANNELS.writingChaptersReorder,
    method: 'reorderChapter',
    payload: {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      direction: 'down',
    },
    result: [chapterSummary],
  },
  {
    channel: IPC_CHANNELS.writingChaptersRemove,
    method: 'removeChapter',
    payload: { worldId: WORLD_ID, bookId: BOOK_ID, chapterId: CHAPTER_ID },
    result: { deleted: true },
  },
  {
    channel: IPC_CHANNELS.writingChaptersSave,
    method: 'saveChapter',
    payload: {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      document: null,
    },
    result: chapterDetail,
  },
  {
    channel: IPC_CHANNELS.writingChaptersSetStatus,
    method: 'setChapterStatus',
    payload: {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      status: 'in-review',
    },
    result: chapterDetail,
  },
  {
    channel: IPC_CHANNELS.writingChaptersSetSeparators,
    method: 'setChapterSeparators',
    payload: {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      separators: [{ id: SEPARATOR_ID, blockIndex: 2 }],
    },
    result: chapterDetail,
  },
  {
    channel: IPC_CHANNELS.writingChaptersSetNote,
    method: 'setChapterNote',
    payload: {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      note: 'Revisar el arco de Mara.',
    },
    result: chapterDetail,
  },
  {
    channel: IPC_CHANNELS.writingVersionsList,
    method: 'listVersions',
    payload: { worldId: WORLD_ID, chapterId: CHAPTER_ID, limit: 20 },
    result: [versionSummary],
  },
  {
    channel: IPC_CHANNELS.writingVersionsCreate,
    method: 'createVersion',
    payload: { worldId: WORLD_ID, chapterId: CHAPTER_ID, label: ' Hito ' },
    result: { created: true, version: versionSummary },
  },
  {
    channel: IPC_CHANNELS.writingVersionsRestore,
    method: 'restoreVersion',
    payload: {
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
      versionId: VERSION_ID,
    },
    result: { restored: true },
  },
  {
    channel: IPC_CHANNELS.writingIdeasList,
    method: 'listIdeas',
    payload: { worldId: WORLD_ID, status: 'open' },
    result: [idea],
  },
  {
    channel: IPC_CHANNELS.writingIdeasCreate,
    method: 'createIdea',
    payload: { worldId: WORLD_ID, text: '  Una idea  ' },
    result: idea,
  },
  {
    channel: IPC_CHANNELS.writingIdeasUpdate,
    method: 'updateIdea',
    payload: { worldId: WORLD_ID, ideaId: IDEA_ID, text: 'Otra idea' },
    result: idea,
  },
  {
    channel: IPC_CHANNELS.writingIdeasSetStatus,
    method: 'setIdeaStatus',
    payload: { worldId: WORLD_ID, ideaId: IDEA_ID, status: 'archived' },
    result: idea,
  },
  {
    channel: IPC_CHANNELS.writingIdeasRemove,
    method: 'removeIdea',
    payload: { worldId: WORLD_ID, ideaId: IDEA_ID },
    result: { removed: true },
  },
  {
    channel: IPC_CHANNELS.writingMarginNotesList,
    method: 'listMarginNotes',
    payload: { worldId: WORLD_ID, chapterId: CHAPTER_ID },
    result: [marginNote],
  },
  {
    channel: IPC_CHANNELS.writingMarginNotesCreate,
    method: 'createMarginNote',
    payload: {
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
      text: '  ¿Mara duda antes de cruzar?  ',
    },
    result: marginNote,
  },
  {
    channel: IPC_CHANNELS.writingMarginNotesUpdate,
    method: 'updateMarginNote',
    payload: {
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
      noteId: NOTE_ID,
      resolved: true,
    },
    result: marginNote,
  },
  {
    channel: IPC_CHANNELS.writingMarginNotesRemove,
    method: 'removeMarginNote',
    payload: { worldId: WORLD_ID, chapterId: CHAPTER_ID, noteId: NOTE_ID },
    result: { removed: true },
  },
  {
    channel: IPC_CHANNELS.writingLexiconList,
    method: 'listLexicon',
    payload: { worldId: WORLD_ID, category: 'proper-noun' },
    result: [lexiconEntry],
  },
  {
    channel: IPC_CHANNELS.writingLexiconCreate,
    method: 'createLexiconEntry',
    payload: { worldId: WORLD_ID, term: '  Mara  ', category: 'place' },
    result: lexiconEntry,
  },
  {
    channel: IPC_CHANNELS.writingLexiconUpdate,
    method: 'updateLexiconEntry',
    payload: { worldId: WORLD_ID, entryId: LEXICON_ID, term: 'Mara del norte' },
    result: lexiconEntry,
  },
  {
    channel: IPC_CHANNELS.writingLexiconRemove,
    method: 'removeLexiconEntry',
    payload: { worldId: WORLD_ID, entryId: LEXICON_ID },
    result: { removed: true },
  },
];

interface AnySchema {
  safeParse(value: unknown): { readonly success: boolean };
}

const validPayloads: readonly (readonly [
  AnySchema,
  Record<string, unknown>,
])[] = [
  [bookListPayloadSchema, { worldId: WORLD_ID }],
  [
    bookCreatePayloadSchema,
    { worldId: WORLD_ID, title: 'Trilogía', description: 'Tres libros' },
  ],
  [
    bookRenamePayloadSchema,
    { worldId: WORLD_ID, bookId: BOOK_ID, title: 'Trilogía revisada' },
  ],
  [
    bookReorderPayloadSchema,
    { worldId: WORLD_ID, bookId: BOOK_ID, direction: 'up' },
  ],
  [bookRemovePayloadSchema, { worldId: WORLD_ID, bookId: BOOK_ID }],
  [chapterListPayloadSchema, { worldId: WORLD_ID, bookId: BOOK_ID }],
  [
    chapterGetPayloadSchema,
    { worldId: WORLD_ID, bookId: BOOK_ID, chapterId: CHAPTER_ID },
  ],
  [
    chapterCreatePayloadSchema,
    { worldId: WORLD_ID, bookId: BOOK_ID, title: 'El umbral' },
  ],
  [
    chapterRenamePayloadSchema,
    {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      title: 'Nuevo título',
    },
  ],
  [
    chapterReorderPayloadSchema,
    {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      direction: 'up',
    },
  ],
  [
    chapterRemovePayloadSchema,
    { worldId: WORLD_ID, bookId: BOOK_ID, chapterId: CHAPTER_ID },
  ],
  [
    chapterSavePayloadSchema,
    {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      document: null,
    },
  ],
  [
    chapterSetStatusPayloadSchema,
    {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      status: 'done',
    },
  ],
  [
    chapterSetSeparatorsPayloadSchema,
    {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      separators: [{ id: SEPARATOR_ID, blockIndex: 0 }],
    },
  ],
  [
    chapterSetNotePayloadSchema,
    {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      note: 'Revisar el arco de Mara.',
    },
  ],
  [
    versionListPayloadSchema,
    { worldId: WORLD_ID, chapterId: CHAPTER_ID, limit: 20 },
  ],
  [
    versionCreatePayloadSchema,
    { worldId: WORLD_ID, chapterId: CHAPTER_ID, label: 'Hito' },
  ],
  [
    versionRestorePayloadSchema,
    { worldId: WORLD_ID, chapterId: CHAPTER_ID, versionId: VERSION_ID },
  ],
  [ideaListPayloadSchema, { worldId: WORLD_ID, status: 'open' }],
  [ideaCreatePayloadSchema, { worldId: WORLD_ID, text: 'Una idea' }],
  [
    ideaUpdatePayloadSchema,
    { worldId: WORLD_ID, ideaId: IDEA_ID, text: 'Otra idea' },
  ],
  [
    ideaSetStatusPayloadSchema,
    { worldId: WORLD_ID, ideaId: IDEA_ID, status: 'resolved' },
  ],
  [ideaRemovePayloadSchema, { worldId: WORLD_ID, ideaId: IDEA_ID }],
  [marginNoteListPayloadSchema, { worldId: WORLD_ID, chapterId: CHAPTER_ID }],
  [
    marginNoteCreatePayloadSchema,
    { worldId: WORLD_ID, chapterId: CHAPTER_ID, text: 'Una nota' },
  ],
  [
    marginNoteUpdatePayloadSchema,
    {
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
      noteId: NOTE_ID,
      text: 'Nota editada',
      resolved: true,
    },
  ],
  [
    marginNoteRemovePayloadSchema,
    { worldId: WORLD_ID, chapterId: CHAPTER_ID, noteId: NOTE_ID },
  ],
  [lexiconListPayloadSchema, { worldId: WORLD_ID, category: 'place' }],
  [
    lexiconCreatePayloadSchema,
    { worldId: WORLD_ID, term: 'Mara', category: 'proper-noun' },
  ],
  [
    lexiconUpdatePayloadSchema,
    { worldId: WORLD_ID, entryId: LEXICON_ID, term: 'Mara del norte' },
  ],
  [lexiconRemovePayloadSchema, { worldId: WORLD_ID, entryId: LEXICON_ID }],
  [
    exportPayloadSchema,
    {
      format: 'markdown',
      suggestedName: 'El umbral',
      content: new TextEncoder().encode('# El umbral'),
    },
  ],
];

describe('esquemas IPC de escritura', () => {
  it('acepta un payload válido por canal', () => {
    expect(validPayloads).toHaveLength(32);

    for (const [schema, payload] of validPayloads) {
      expect(schema.safeParse(payload).success).toBe(true);
    }
  });

  it('rechaza propiedades extra en todos los canales (strictObject)', () => {
    for (const [schema, payload] of validPayloads) {
      expect(schema.safeParse({ ...payload, extra: true }).success).toBe(false);
    }
  });

  it('rechaza identificadores que no son UUIDv7', () => {
    expect(
      chapterGetPayloadSchema.safeParse({
        worldId: 'no-es-un-id',
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
      }).success,
    ).toBe(false);
    expect(
      chapterGetPayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: 'nope',
      }).success,
    ).toBe(false);
    expect(
      chapterGetPayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: 'nope',
        chapterId: CHAPTER_ID,
      }).success,
    ).toBe(false);
    expect(
      bookRemovePayloadSchema.safeParse({ worldId: WORLD_ID, bookId: 'nope' })
        .success,
    ).toBe(false);
    expect(
      versionRestorePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        versionId: 'nope',
      }).success,
    ).toBe(false);
    expect(
      ideaRemovePayloadSchema.safeParse({ worldId: WORLD_ID, ideaId: 'nope' })
        .success,
    ).toBe(false);
  });

  it('exige el libro en los payloads de capítulos', () => {
    expect(
      chapterListPayloadSchema.safeParse({ worldId: WORLD_ID }).success,
    ).toBe(false);
    expect(
      chapterCreatePayloadSchema.safeParse({ worldId: WORLD_ID }).success,
    ).toBe(false);
    expect(
      chapterSavePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        document: null,
      }).success,
    ).toBe(false);
  });

  it('rechaza direcciones y estados fuera del contrato', () => {
    const reorder = (direction: string): boolean =>
      chapterReorderPayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        direction,
      }).success;

    expect(reorder('up')).toBe(true);
    expect(reorder('down')).toBe(true);
    expect(reorder('top')).toBe(false);

    const reorderBook = (direction: string): boolean =>
      bookReorderPayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        direction,
      }).success;

    expect(reorderBook('up')).toBe(true);
    expect(reorderBook('down')).toBe(true);
    expect(reorderBook('top')).toBe(false);

    expect(
      ideaListPayloadSchema.safeParse({ worldId: WORLD_ID, status: 'deleted' })
        .success,
    ).toBe(false);
    expect(
      ideaSetStatusPayloadSchema.safeParse({
        worldId: WORLD_ID,
        ideaId: IDEA_ID,
        status: 'deleted',
      }).success,
    ).toBe(false);
    expect(
      ideaSetStatusPayloadSchema.safeParse({
        worldId: WORLD_ID,
        ideaId: IDEA_ID,
        status: 'archived',
      }).success,
    ).toBe(true);
  });

  it('rechaza títulos, descripciones, textos y etiquetas fuera de límite', () => {
    expect(
      chapterCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        title: 'a'.repeat(160),
      }).success,
    ).toBe(true);
    expect(
      chapterCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        title: 'a'.repeat(161),
      }).success,
    ).toBe(false);
    expect(
      chapterCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        title: '   ',
      }).success,
    ).toBe(false);
    expect(
      chapterRenamePayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        title: 'a'.repeat(161),
      }).success,
    ).toBe(false);

    expect(
      bookCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        title: 'a'.repeat(160),
        description: 'a'.repeat(280),
      }).success,
    ).toBe(true);
    expect(
      bookCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        title: 'a'.repeat(161),
      }).success,
    ).toBe(false);
    expect(
      bookCreatePayloadSchema.safeParse({ worldId: WORLD_ID, title: '   ' })
        .success,
    ).toBe(false);
    expect(
      bookCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        description: 'a'.repeat(281),
      }).success,
    ).toBe(false);
    expect(
      bookRenamePayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        title: 'Trilogía',
        description: 'a'.repeat(281),
      }).success,
    ).toBe(false);

    expect(
      ideaCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        text: 'a'.repeat(2_000),
      }).success,
    ).toBe(true);
    expect(
      ideaCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        text: 'a'.repeat(2_001),
      }).success,
    ).toBe(false);
    expect(
      ideaCreatePayloadSchema.safeParse({ worldId: WORLD_ID, text: '   ' })
        .success,
    ).toBe(false);
    expect(
      ideaUpdatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        ideaId: IDEA_ID,
        text: 'a'.repeat(2_001),
      }).success,
    ).toBe(false);

    expect(
      versionCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        label: 'a'.repeat(120),
      }).success,
    ).toBe(true);
    expect(
      versionCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        label: 'a'.repeat(121),
      }).success,
    ).toBe(false);
    expect(
      versionCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        label: '   ',
      }).success,
    ).toBe(false);
  });

  it('acepta el documento nulo o válido al guardar y rechaza el resto', () => {
    const save = (document: unknown): boolean =>
      chapterSavePayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        document,
      }).success;

    expect(save(null)).toBe(true);
    expect(save(validDocument)).toBe(true);
    expect(save({ type: 'doc', content: [{ type: 'nodoDesconocido' }] })).toBe(
      false,
    );
    expect(save({ type: 'paragraph' })).toBe(false);
    expect(
      chapterSavePayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
      }).success,
    ).toBe(false);
  });

  it('acota el resumen del capítulo al guardar', () => {
    const summary = (value: string): boolean =>
      chapterSavePayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        document: null,
        summary: value,
      }).success;

    expect(summary('')).toBe(true);
    expect(summary('a'.repeat(280))).toBe(true);
    expect(summary('a'.repeat(281))).toBe(false);
  });

  it('acota el límite de la lista de versiones entre 1 y el máximo', () => {
    const list = (limit: number): boolean =>
      versionListPayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        limit,
      }).success;

    expect(list(1)).toBe(true);
    expect(list(200)).toBe(true);
    expect(list(0)).toBe(false);
    expect(list(201)).toBe(false);
    expect(list(1.5)).toBe(false);
  });

  it('rechaza un estado de capítulo desconocido', () => {
    const setStatus = (status: string): boolean =>
      chapterSetStatusPayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        status,
      }).success;

    expect(setStatus('draft')).toBe(true);
    expect(setStatus('in-review')).toBe(true);
    expect(setStatus('done')).toBe(true);
    expect(setStatus('published')).toBe(false);
  });

  it('acota los separadores al máximo del contrato y valida su forma', () => {
    const setSeparators = (separators: unknown): boolean =>
      chapterSetSeparatorsPayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        separators,
      }).success;

    const separator = (blockIndex: number) => ({
      id: SEPARATOR_ID,
      blockIndex,
    });

    expect(setSeparators([])).toBe(true);
    expect(
      setSeparators(
        Array.from({ length: 100 }, (_, index) => separator(index)),
      ),
    ).toBe(true);
    expect(
      setSeparators(
        Array.from({ length: 101 }, (_, index) => separator(index)),
      ),
    ).toBe(false);
    expect(setSeparators([{ id: SEPARATOR_ID, blockIndex: -1 }])).toBe(false);
    expect(setSeparators([{ id: SEPARATOR_ID, blockIndex: 1.5 }])).toBe(false);
    expect(setSeparators([{ id: '   ', blockIndex: 0 }])).toBe(false);
    expect(
      setSeparators([{ id: SEPARATOR_ID, blockIndex: 0, extra: true }]),
    ).toBe(false);
  });

  it('acepta la nota nula y acota la nota del capítulo', () => {
    const setNote = (note: unknown): boolean =>
      chapterSetNotePayloadSchema.safeParse({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        note,
      }).success;

    expect(setNote(null)).toBe(true);
    expect(setNote('')).toBe(true);
    expect(setNote('Mara duda.\nEl guía lo nota.')).toBe(true);
    expect(setNote('a'.repeat(WRITING_CHAPTER_NOTE_MAX_LENGTH))).toBe(true);
    expect(setNote('a'.repeat(WRITING_CHAPTER_NOTE_MAX_LENGTH + 1))).toBe(
      false,
    );
    expect(setNote(7)).toBe(false);
    expect(setNote(undefined)).toBe(false);
    expect(
      chapterSetNotePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        note: null,
      }).success,
    ).toBe(false);
  });

  it('acota el texto de una nota al margen', () => {
    const create = (text: string): boolean =>
      marginNoteCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        text,
      }).success;

    expect(create('Una nota')).toBe(true);
    expect(create('a'.repeat(2_000))).toBe(true);
    expect(create('a'.repeat(2_001))).toBe(false);
    expect(create('   ')).toBe(false);

    expect(
      marginNoteUpdatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        noteId: NOTE_ID,
        text: 'a'.repeat(2_001),
      }).success,
    ).toBe(false);
    expect(
      marginNoteUpdatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        noteId: NOTE_ID,
        resolved: 'sí',
      }).success,
    ).toBe(false);
    expect(
      marginNoteUpdatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        noteId: NOTE_ID,
        resolved: true,
      }).success,
    ).toBe(true);
  });

  it('rechaza términos de léxico vacíos o fuera de límite', () => {
    const create = (term: string): boolean =>
      lexiconCreatePayloadSchema.safeParse({ worldId: WORLD_ID, term }).success;

    expect(create('Mara')).toBe(true);
    expect(create('a'.repeat(120))).toBe(true);
    expect(create('a'.repeat(121))).toBe(false);
    expect(create('   ')).toBe(false);

    expect(
      lexiconListPayloadSchema.safeParse({
        worldId: WORLD_ID,
        category: 'character',
      }).success,
    ).toBe(false);
    expect(
      lexiconUpdatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        entryId: LEXICON_ID,
        category: 'character',
      }).success,
    ).toBe(false);
    expect(
      lexiconUpdatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        entryId: LEXICON_ID,
        term: '   ',
      }).success,
    ).toBe(false);
  });
});

describe('handlers IPC de escritura', () => {
  it('delega cada canal en su método con el payload parseado', () => {
    const service = createService();
    const handlers = createWritingIpcHandlers(service);

    expect(delegationCases).toHaveLength(31);

    for (const { channel, method, payload, result } of delegationCases) {
      const handler = handlers[channel];
      const parsed = handler.schema.parse(payload);

      expect(handler.handle(parsed)).toEqual(result);
      expect(service[method]).toHaveBeenCalledTimes(1);
      expect(service[method]).toHaveBeenCalledWith(parsed);
    }
  });

  it('traduce un rechazo de dominio a IpcInputError', () => {
    const handlers = createWritingIpcHandlers(
      createService({
        createChapter: vi.fn(() => {
          throw new WritingInputError('WRITING_CHAPTER_LIMIT_REACHED');
        }),
      }),
    );
    const payload: ChapterCreatePayload = {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
    };

    expect(() =>
      handlers[IPC_CHANNELS.writingChaptersCreate].handle(payload),
    ).toThrow(IpcInputError);
  });

  it('traduce un bookId ajeno al mundo a IpcInputError', () => {
    const handlers = createWritingIpcHandlers(
      createService({
        createChapter: vi.fn(() => {
          throw new WritingInputError('WRITING_BOOK_NOT_FOUND');
        }),
      }),
    );

    expect(() =>
      handlers[IPC_CHANNELS.writingChaptersCreate].handle({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
      }),
    ).toThrow(IpcInputError);
  });

  it('traduce los rechazos de dominio de notas y léxico a IpcInputError', () => {
    const handlers = createWritingIpcHandlers(
      createService({
        updateMarginNote: vi.fn(() => {
          throw new WritingInputError('WRITING_MARGIN_NOTE_UPDATE_EMPTY');
        }),
        createLexiconEntry: vi.fn(() => {
          throw new WritingInputError('WRITING_LEXICON_TERM_DUPLICATED');
        }),
      }),
    );

    expect(() =>
      handlers[IPC_CHANNELS.writingMarginNotesUpdate].handle({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        noteId: NOTE_ID,
      }),
    ).toThrow(IpcInputError);
    expect(() =>
      handlers[IPC_CHANNELS.writingLexiconCreate].handle({
        worldId: WORLD_ID,
        term: 'Mara',
      }),
    ).toThrow(IpcInputError);
  });

  it('traduce un rechazo de dominio de la nota del capítulo a IpcInputError', () => {
    const handlers = createWritingIpcHandlers(
      createService({
        setChapterNote: vi.fn(() => {
          throw new WritingInputError('WRITING_CHAPTER_NOTE_INVALID');
        }),
      }),
    );

    expect(() =>
      handlers[IPC_CHANNELS.writingChaptersSetNote].handle({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        note: 'Revisar el arco de Mara.',
      }),
    ).toThrow(IpcInputError);
  });

  it('devuelve null al anotar un capítulo inexistente', () => {
    const handlers = createWritingIpcHandlers(
      createService({ setChapterNote: vi.fn(() => null) }),
    );

    expect(
      handlers[IPC_CHANNELS.writingChaptersSetNote].handle({
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        note: null,
      }),
    ).toBeNull();
  });

  it('traduce un rechazo de dominio de libros a IpcInputError', () => {
    const handlers = createWritingIpcHandlers(
      createService({
        createBook: vi.fn(() => {
          throw new WritingInputError('WRITING_BOOK_LIMIT_REACHED');
        }),
      }),
    );

    expect(() =>
      handlers[IPC_CHANNELS.writingBooksCreate].handle({ worldId: WORLD_ID }),
    ).toThrow(IpcInputError);
  });

  it('no filtra una excepción interna y la deja propagar', () => {
    const handlers = createWritingIpcHandlers(
      createService({
        listChapters: vi.fn(() => {
          throw new Error('C:\\datos\\db.sqlite abc1234');
        }),
      }),
    );
    const payload: ChapterListPayload = {
      worldId: WORLD_ID,
      bookId: BOOK_ID,
    };

    expect(() =>
      handlers[IPC_CHANNELS.writingChaptersList].handle(payload),
    ).toThrow('db.sqlite');
  });
});

describe('handlers IPC de escritura: léxico del mundo', () => {
  const chapterGetPayload = {
    worldId: WORLD_ID,
    bookId: BOOK_ID,
    chapterId: CHAPTER_ID,
  };

  function createLexicon(): WorldLexicon {
    return { apply: vi.fn() };
  }

  /** Ejecuta `writingChapters:get` con un payload válido. */
  function getChapter(handlers: WritingIpcHandlers): unknown {
    const handler = handlers[IPC_CHANNELS.writingChaptersGet];

    return handler.handle(handler.schema.parse(chapterGetPayload));
  }

  it('aplica el léxico del mundo tras leer un capítulo', () => {
    const lexicon = createLexicon();
    const handlers = createWritingIpcHandlers(createService(), lexicon);

    expect(getChapter(handlers)).toEqual(chapterDetail);
    expect(lexicon.apply).toHaveBeenCalledTimes(1);
    expect(lexicon.apply).toHaveBeenCalledWith(WORLD_ID, ['Mara']);
  });

  it('no aplica el léxico si el capítulo no existe', () => {
    const lexicon = createLexicon();
    const handlers = createWritingIpcHandlers(
      createService({ getChapter: vi.fn(() => null) }),
      lexicon,
    );

    expect(getChapter(handlers)).toBeNull();
    expect(lexicon.apply).not.toHaveBeenCalled();
  });

  it('no aplica el léxico si la lectura del capítulo falla y propaga el error', () => {
    const lexicon = createLexicon();
    const handlers = createWritingIpcHandlers(
      createService({
        getChapter: vi.fn(() => {
          throw new Error('capítulo roto');
        }),
      }),
      lexicon,
    );

    expect(() => getChapter(handlers)).toThrow('capítulo roto');
    expect(lexicon.apply).not.toHaveBeenCalled();
  });

  it('devuelve el capítulo aunque el corrector falle', () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const lexicon: WorldLexicon = {
      apply: vi.fn(() => {
        throw new Error('corrector caído');
      }),
    };
    const handlers = createWritingIpcHandlers(createService(), lexicon);

    expect(getChapter(handlers)).toEqual(chapterDetail);
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it('devuelve el capítulo aunque falle la lectura del léxico', () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const lexicon = createLexicon();
    const handlers = createWritingIpcHandlers(
      createService({
        listLexicon: vi.fn(() => {
          throw new Error('base rota');
        }),
      }),
      lexicon,
    );

    expect(getChapter(handlers)).toEqual(chapterDetail);
    expect(lexicon.apply).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  const lexiconCases: readonly {
    readonly channel: WritingChannel;
    readonly payload: unknown;
  }[] = [
    {
      channel: IPC_CHANNELS.writingLexiconList,
      payload: { worldId: WORLD_ID },
    },
    {
      channel: IPC_CHANNELS.writingLexiconCreate,
      payload: { worldId: WORLD_ID, term: 'Mara' },
    },
    {
      channel: IPC_CHANNELS.writingLexiconUpdate,
      payload: {
        worldId: WORLD_ID,
        entryId: LEXICON_ID,
        term: 'Mara del norte',
      },
    },
    {
      channel: IPC_CHANNELS.writingLexiconRemove,
      payload: { worldId: WORLD_ID, entryId: LEXICON_ID },
    },
  ];

  it('sincroniza el léxico tras cada cambio en el léxico del mundo', () => {
    expect(lexiconCases).toHaveLength(4);

    for (const { channel, payload } of lexiconCases) {
      const lexicon = createLexicon();
      const handlers = createWritingIpcHandlers(createService(), lexicon);
      const handler = handlers[channel];

      handler.handle(handler.schema.parse(payload));

      expect(lexicon.apply, channel).toHaveBeenCalledTimes(1);
      expect(lexicon.apply, channel).toHaveBeenCalledWith(WORLD_ID, ['Mara']);
    }
  });
});

describe('handlers IPC de escritura: exportación', () => {
  const payload = {
    format: 'markdown' as const,
    suggestedName: 'El umbral',
    content: new TextEncoder().encode('# El umbral'),
  };

  it('delega en el servicio de exportación con el payload validado', async () => {
    const exportService = {
      export: vi.fn(async () => ({
        status: 'saved' as const,
        fileName: 'El umbral.md',
      })),
    };
    const handlers = createWritingIpcHandlers(createService(), undefined, {
      exportService,
    });
    const handler = handlers[IPC_CHANNELS.writingExport];
    const parsed = handler.schema.parse(payload);

    await expect(Promise.resolve(handler.handle(parsed))).resolves.toEqual({
      status: 'saved',
      fileName: 'El umbral.md',
    });
    expect(exportService.export).toHaveBeenCalledWith(parsed);
  });

  it('valida el nombre sin rutas y el contenido no vacío', () => {
    const handler =
      createWritingIpcHandlers(createService())[IPC_CHANNELS.writingExport];

    expect(handler.schema.safeParse(payload).success).toBe(true);
    expect(
      handler.schema.safeParse({ ...payload, suggestedName: 'carpeta/libro' })
        .success,
    ).toBe(false);
    expect(
      handler.schema.safeParse({ ...payload, suggestedName: 'C:\\libro' })
        .success,
    ).toBe(false);
    expect(
      handler.schema.safeParse({ ...payload, format: 'odt' }).success,
    ).toBe(false);
    expect(
      handler.schema.safeParse({ ...payload, content: new Uint8Array() })
        .success,
    ).toBe(false);
    expect(handler.schema.safeParse({ ...payload, extra: true }).success).toBe(
      false,
    );
  });

  it('traduce un rechazo de entrada de exportación a IpcInputError', async () => {
    const handlers = createWritingIpcHandlers(createService(), undefined, {
      exportService: {
        export: vi.fn(async () => {
          throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
        }),
      },
    });

    await expect(
      Promise.resolve(handlers[IPC_CHANNELS.writingExport].handle(payload)),
    ).rejects.toThrow(IpcInputError);
  });

  it('propaga un fallo de escritura sin filtrar detalles', async () => {
    const handlers = createWritingIpcHandlers(createService(), undefined, {
      exportService: {
        export: vi.fn(async () => {
          throw new WritingExportError('WRITING_EXPORT_WRITE_FAILED');
        }),
      },
    });

    await expect(
      Promise.resolve(handlers[IPC_CHANNELS.writingExport].handle(payload)),
    ).rejects.toThrow('No se pudo exportar el manuscrito.');
  });

  it('valida los formatos admitidos y el límite de bytes', () => {
    expect(exportPayloadSchema.safeParse(payload).success).toBe(true);

    for (const format of ['text', 'docx', 'epub'] as const) {
      expect(
        exportPayloadSchema.safeParse({ ...payload, format }).success,
      ).toBe(true);
    }

    expect(
      exportPayloadSchema.safeParse({
        ...payload,
        content: new Uint8Array(WRITING_EXPORT_MAX_BYTES),
      }).success,
    ).toBe(true);
    expect(
      exportPayloadSchema.safeParse({
        ...payload,
        content: new Uint8Array(WRITING_EXPORT_MAX_BYTES + 1),
      }).success,
    ).toBe(false);
    expect(
      exportPayloadSchema.safeParse({ ...payload, content: '# texto' }).success,
    ).toBe(false);
  });

  it('rechaza nombres vacíos, de control o demasiado largos', () => {
    const invalidNames = [
      '   ',
      'con\u0000control',
      'a'.repeat(WRITING_EXPORT_FILE_NAME_MAX_LENGTH + 1),
    ];

    for (const suggestedName of invalidNames) {
      expect(
        exportPayloadSchema.safeParse({ ...payload, suggestedName }).success,
      ).toBe(false);
    }

    expect(
      exportPayloadSchema.safeParse({
        ...payload,
        suggestedName: 'a'.repeat(WRITING_EXPORT_FILE_NAME_MAX_LENGTH),
      }).success,
    ).toBe(true);
  });

  it('devuelve la cancelación del diálogo sin error', async () => {
    const exportService = {
      export: vi.fn(async () => ({ status: 'cancelled' as const })),
    };
    const handlers = createWritingIpcHandlers(createService(), undefined, {
      exportService,
    });
    const handler = handlers[IPC_CHANNELS.writingExport];
    const parsed = handler.schema.parse(payload);

    await expect(Promise.resolve(handler.handle(parsed))).resolves.toEqual({
      status: 'cancelled',
    });
    expect(exportService.export).toHaveBeenCalledWith(parsed);
  });
});
