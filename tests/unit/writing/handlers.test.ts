import { describe, expect, it, vi } from 'vitest';

import { IpcInputError } from '@/main/ipc/errors';
import {
  createWritingIpcHandlers,
  type WritingIpcHandlers,
} from '@/main/ipc/handlers/writing';
import {
  chapterCreatePayloadSchema,
  chapterGetPayloadSchema,
  chapterListPayloadSchema,
  chapterRemovePayloadSchema,
  chapterRenamePayloadSchema,
  chapterReorderPayloadSchema,
  chapterSavePayloadSchema,
  ideaCreatePayloadSchema,
  ideaListPayloadSchema,
  ideaRemovePayloadSchema,
  ideaSetStatusPayloadSchema,
  ideaUpdatePayloadSchema,
  versionCreatePayloadSchema,
  versionListPayloadSchema,
  versionRestorePayloadSchema,
  type ChapterCreatePayload,
  type ChapterListPayload,
} from '@/main/ipc/schemas/writing';
import { WritingInputError, type WritingService } from '@/main/writing/service';
import { IPC_CHANNELS } from '@/shared/contracts/channels';
import type { EntityRichTextDocument } from '@/shared/contracts/entities';
import type {
  WritingChapterDetail,
  WritingChapterSummary,
  WritingChapterVersionSummary,
  WritingIdea,
  WritingVersionCreateResult,
  WritingVersionRestoreResult,
} from '@/shared/contracts/writing';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const CHAPTER_ID = '01900000-0000-7000-8000-000000000002';
const VERSION_ID = '01900000-0000-7000-8000-000000000003';
const IDEA_ID = '01900000-0000-7000-8000-000000000004';

const chapterSummary: WritingChapterSummary = {
  id: CHAPTER_ID,
  worldId: WORLD_ID,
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
    listChapters: vi.fn(() => [chapterSummary]),
    getChapter: vi.fn(() => chapterDetail),
    createChapter: vi.fn(() => chapterDetail),
    renameChapter: vi.fn(() => chapterDetail),
    reorderChapter: vi.fn(() => [chapterSummary]),
    removeChapter: vi.fn(() => ({ deleted: true })),
    saveChapter: vi.fn(() => chapterDetail),
    listVersions: vi.fn(() => [versionSummary]),
    createVersion: vi.fn((): WritingVersionCreateResult => ({
      created: true,
      version: versionSummary,
    })),
    restoreVersion: vi.fn((): WritingVersionRestoreResult => ({
      restored: true,
    })),
    listIdeas: vi.fn(() => [idea]),
    createIdea: vi.fn(() => idea),
    updateIdea: vi.fn(() => idea),
    setIdeaStatus: vi.fn(() => idea),
    removeIdea: vi.fn(() => ({ removed: true })),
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
    channel: IPC_CHANNELS.writingChaptersList,
    method: 'listChapters',
    payload: { worldId: WORLD_ID },
    result: [chapterSummary],
  },
  {
    channel: IPC_CHANNELS.writingChaptersGet,
    method: 'getChapter',
    payload: { worldId: WORLD_ID, chapterId: CHAPTER_ID },
    result: chapterDetail,
  },
  {
    channel: IPC_CHANNELS.writingChaptersCreate,
    method: 'createChapter',
    payload: { worldId: WORLD_ID, title: '  El umbral  ' },
    result: chapterDetail,
  },
  {
    channel: IPC_CHANNELS.writingChaptersRename,
    method: 'renameChapter',
    payload: { worldId: WORLD_ID, chapterId: CHAPTER_ID, title: 'Nuevo' },
    result: chapterDetail,
  },
  {
    channel: IPC_CHANNELS.writingChaptersReorder,
    method: 'reorderChapter',
    payload: { worldId: WORLD_ID, chapterId: CHAPTER_ID, direction: 'down' },
    result: [chapterSummary],
  },
  {
    channel: IPC_CHANNELS.writingChaptersRemove,
    method: 'removeChapter',
    payload: { worldId: WORLD_ID, chapterId: CHAPTER_ID },
    result: { deleted: true },
  },
  {
    channel: IPC_CHANNELS.writingChaptersSave,
    method: 'saveChapter',
    payload: { worldId: WORLD_ID, chapterId: CHAPTER_ID, document: null },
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
];

interface AnySchema {
  safeParse(value: unknown): { readonly success: boolean };
}

const validPayloads: readonly (readonly [
  AnySchema,
  Record<string, unknown>,
])[] = [
  [chapterListPayloadSchema, { worldId: WORLD_ID }],
  [chapterGetPayloadSchema, { worldId: WORLD_ID, chapterId: CHAPTER_ID }],
  [chapterCreatePayloadSchema, { worldId: WORLD_ID, title: 'El umbral' }],
  [
    chapterRenamePayloadSchema,
    { worldId: WORLD_ID, chapterId: CHAPTER_ID, title: 'Nuevo título' },
  ],
  [
    chapterReorderPayloadSchema,
    { worldId: WORLD_ID, chapterId: CHAPTER_ID, direction: 'up' },
  ],
  [chapterRemovePayloadSchema, { worldId: WORLD_ID, chapterId: CHAPTER_ID }],
  [
    chapterSavePayloadSchema,
    { worldId: WORLD_ID, chapterId: CHAPTER_ID, document: null },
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
];

describe('esquemas IPC de escritura', () => {
  it('acepta un payload válido por canal', () => {
    expect(validPayloads).toHaveLength(15);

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
        chapterId: CHAPTER_ID,
      }).success,
    ).toBe(false);
    expect(
      chapterGetPayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: 'nope',
      }).success,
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

  it('rechaza direcciones y estados fuera del contrato', () => {
    const reorder = (direction: string): boolean =>
      chapterReorderPayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        direction,
      }).success;

    expect(reorder('up')).toBe(true);
    expect(reorder('down')).toBe(true);
    expect(reorder('top')).toBe(false);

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

  it('rechaza títulos, textos y etiquetas fuera de límite', () => {
    expect(
      chapterCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        title: 'a'.repeat(160),
      }).success,
    ).toBe(true);
    expect(
      chapterCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        title: 'a'.repeat(161),
      }).success,
    ).toBe(false);
    expect(
      chapterCreatePayloadSchema.safeParse({ worldId: WORLD_ID, title: '   ' })
        .success,
    ).toBe(false);
    expect(
      chapterRenamePayloadSchema.safeParse({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        title: 'a'.repeat(161),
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
        chapterId: CHAPTER_ID,
      }).success,
    ).toBe(false);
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
});

describe('handlers IPC de escritura', () => {
  it('delega cada canal en su método con el payload parseado', () => {
    const service = createService();
    const handlers = createWritingIpcHandlers(service);

    expect(delegationCases).toHaveLength(15);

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
    const payload: ChapterCreatePayload = { worldId: WORLD_ID };

    expect(() =>
      handlers[IPC_CHANNELS.writingChaptersCreate].handle(payload),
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
    const payload: ChapterListPayload = { worldId: WORLD_ID };

    expect(() =>
      handlers[IPC_CHANNELS.writingChaptersList].handle(payload),
    ).toThrow('db.sqlite');
  });
});
