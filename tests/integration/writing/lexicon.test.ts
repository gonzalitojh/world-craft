import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Session } from 'electron';

import { closeDatabase, type SqliteDatabase } from '@/main/db/connection';
import { initializeDatabase } from '@/main/db/startup';
import {
  createWritingIpcHandlers,
  type WritingIpcHandlers,
} from '@/main/ipc/handlers/writing';
import { createWorldLexicon } from '@/main/writing/lexicon';
import {
  createWritingService,
  type WritingService,
} from '@/main/writing/service';
import { createWorldsService, type WorldsService } from '@/main/worlds/service';
import { IPC_CHANNELS } from '@/shared/contracts/channels';
import type {
  WritingChapterDetail,
  WritingLexiconEntry,
} from '@/shared/contracts/writing';
import { createTestDatabase, type TempDatabase } from '../helpers/temp-db';

const BASE_TIME = 1_760_000_000_000;

interface LexiconFixture {
  readonly test: TempDatabase;
  readonly sqlite: SqliteDatabase;
  readonly worlds: WorldsService;
  readonly service: WritingService;
  close(): Promise<void>;
}

/** Base real con migraciones y los servicios de mundos y escritura. */
async function createLexiconFixture(): Promise<LexiconFixture> {
  const test = await createTestDatabase();
  const startup = await initializeDatabase({
    userDataDir: test.userDataDir,
    migrationsDir: test.migrationsDir,
  });

  if (startup.status !== 'ready') {
    await test.cleanup();
    throw new Error(`La base de prueba no arrancó: ${startup.code}.`);
  }

  let tick = 0;
  let idCounter = 0;
  const now = (): number => BASE_TIME + (tick += 1) * 1_000;
  const generateId = (): string => {
    idCounter += 1;
    return `01900000-0000-7000-8000-${String(idCounter).padStart(12, '0')}`;
  };
  const sqlite = startup.client.sqlite;
  const database = startup.client.orm;

  return {
    test,
    sqlite,
    worlds: createWorldsService({ database, sqlite, now, generateId }),
    service: createWritingService({ database, sqlite, now, generateId }),
    async close() {
      closeDatabase(sqlite);
      await test.cleanup();
    },
  };
}

let currentFixture: LexiconFixture | null = null;

async function setup(): Promise<LexiconFixture> {
  currentFixture = await createLexiconFixture();

  return currentFixture;
}

afterEach(async () => {
  const fixture = currentFixture;

  currentFixture = null;

  if (fixture !== null) {
    await fixture.close();
  }

  vi.restoreAllMocks();
});

interface FakeSpellCheckerSession {
  readonly session: Session;
  readonly addWord: ReturnType<typeof vi.fn<(word: string) => boolean>>;
  readonly removeWord: ReturnType<typeof vi.fn<(word: string) => boolean>>;
}

/** Doble de sesión con el diccionario del corrector espiado. */
function createFakeSession(): FakeSpellCheckerSession {
  const addWord = vi.fn((word: string): boolean => word.length > 0);
  const removeWord = vi.fn((word: string): boolean => word.length > 0);
  const session = {
    addWordToSpellCheckerDictionary: addWord,
    removeWordFromSpellCheckerDictionary: removeWord,
  } as unknown as Session;

  return { session, addWord, removeWord };
}

function calledWords(
  mock: FakeSpellCheckerSession['addWord'],
): readonly string[] {
  return mock.mock.calls.map(([word]) => word);
}

/** Ejecuta un canal ya validado con el esquema del propio handler. */
function invoke(
  handlers: WritingIpcHandlers,
  channel: keyof WritingIpcHandlers,
  payload: unknown,
): unknown {
  const handler = handlers[channel];

  return handler.handle(handler.schema.parse(payload));
}

describe('léxico del mundo en los handlers de escritura', () => {
  it('aplica al corrector las palabras normalizadas al listar el léxico', async () => {
    const fixture = await setup();
    const worldId = fixture.worlds.create({ name: 'Mundo A' }).id;

    fixture.service.createLexiconEntry({ worldId, term: 'Mara' });
    fixture.service.createLexiconEntry({
      worldId,
      term: '  Mara   del Norte ',
    });
    fixture.service.createLexiconEntry({ worldId, term: 'C-3PO' });

    const { session, addWord, removeWord } = createFakeSession();
    const handlers = createWritingIpcHandlers(
      fixture.service,
      createWorldLexicon(session),
    );

    const entries = invoke(handlers, IPC_CHANNELS.writingLexiconList, {
      worldId,
    }) as readonly WritingLexiconEntry[];

    expect(entries).toHaveLength(3);
    // La longitud exacta descarta llamadas repetidas que un Set ocultaría.
    expect(calledWords(addWord)).toHaveLength(5);
    expect(new Set(calledWords(addWord))).toEqual(
      new Set(['mara', 'del', 'norte', 'c', 'po']),
    );
    expect(removeWord).not.toHaveBeenCalled();
  });

  it('aplica el léxico del mundo al leer un capítulo', async () => {
    const fixture = await setup();
    const worldId = fixture.worlds.create({ name: 'Mundo A' }).id;

    fixture.service.createLexiconEntry({ worldId, term: 'Mara del Norte' });

    const book = fixture.service.createBook({ worldId, title: 'Manuscrito' });
    const chapter = fixture.service.createChapter({
      worldId,
      bookId: book.id,
      title: 'El umbral',
    });

    const { session, addWord, removeWord } = createFakeSession();
    const handlers = createWritingIpcHandlers(
      fixture.service,
      createWorldLexicon(session),
    );

    const detail = invoke(handlers, IPC_CHANNELS.writingChaptersGet, {
      worldId,
      bookId: book.id,
      chapterId: chapter.id,
    }) as WritingChapterDetail;

    expect(detail.id).toBe(chapter.id);
    expect(new Set(calledWords(addWord))).toEqual(
      new Set(['mara', 'del', 'norte']),
    );
    expect(removeWord).not.toHaveBeenCalled();
  });

  it('retira el léxico de un mundo al listar el de otro', async () => {
    const fixture = await setup();
    const worldA = fixture.worlds.create({ name: 'Mundo A' }).id;
    const worldB = fixture.worlds.create({ name: 'Mundo B' }).id;

    fixture.service.createLexiconEntry({ worldId: worldA, term: 'Mara' });
    fixture.service.createLexiconEntry({ worldId: worldA, term: 'Luna' });
    fixture.service.createLexiconEntry({ worldId: worldB, term: 'Sol' });
    fixture.service.createLexiconEntry({ worldId: worldB, term: 'Norte' });

    const { session, addWord, removeWord } = createFakeSession();
    const handlers = createWritingIpcHandlers(
      fixture.service,
      createWorldLexicon(session),
    );

    invoke(handlers, IPC_CHANNELS.writingLexiconList, { worldId: worldA });
    addWord.mockClear();
    removeWord.mockClear();
    invoke(handlers, IPC_CHANNELS.writingLexiconList, { worldId: worldB });

    expect(new Set(calledWords(removeWord))).toEqual(new Set(['mara', 'luna']));
    expect(new Set(calledWords(addWord))).toEqual(new Set(['sol', 'norte']));
  });

  it('refleja en el diccionario las altas, cambios y bajas del léxico', async () => {
    const fixture = await setup();
    const worldId = fixture.worlds.create({ name: 'Mundo A' }).id;

    fixture.service.createLexiconEntry({ worldId, term: 'Mara' });

    const { session, addWord, removeWord } = createFakeSession();
    const handlers = createWritingIpcHandlers(
      fixture.service,
      createWorldLexicon(session),
    );

    // Primer listado: solo entra el léxico ya guardado.
    invoke(handlers, IPC_CHANNELS.writingLexiconList, { worldId });
    addWord.mockClear();
    removeWord.mockClear();

    const created = invoke(handlers, IPC_CHANNELS.writingLexiconCreate, {
      worldId,
      term: 'Faro',
    }) as WritingLexiconEntry;

    expect(calledWords(addWord)).toEqual(['faro']);
    expect(removeWord).not.toHaveBeenCalled();

    addWord.mockClear();
    removeWord.mockClear();

    invoke(handlers, IPC_CHANNELS.writingLexiconUpdate, {
      worldId,
      entryId: created.id,
      term: 'Torre del Sur',
    });

    expect(calledWords(removeWord)).toEqual(['faro']);
    expect(new Set(calledWords(addWord))).toEqual(
      new Set(['torre', 'del', 'sur']),
    );

    addWord.mockClear();
    removeWord.mockClear();

    invoke(handlers, IPC_CHANNELS.writingLexiconRemove, {
      worldId,
      entryId: created.id,
    });

    expect(new Set(calledWords(removeWord))).toEqual(
      new Set(['torre', 'del', 'sur']),
    );
    expect(addWord).not.toHaveBeenCalled();
  });

  it('un fallo del corrector no rompe la respuesta y se reintenta después', async () => {
    const fixture = await setup();
    const worldId = fixture.worlds.create({ name: 'Mundo A' }).id;

    fixture.service.createLexiconEntry({ worldId, term: 'Mara' });

    const { session, addWord } = createFakeSession();
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    addWord.mockImplementationOnce(() => {
      throw new Error('corrector caído');
    });

    const handlers = createWritingIpcHandlers(
      fixture.service,
      createWorldLexicon(session),
    );

    const first = invoke(handlers, IPC_CHANNELS.writingLexiconList, {
      worldId,
    }) as readonly WritingLexiconEntry[];

    expect(first).toHaveLength(1);
    expect(consoleError).toHaveBeenCalledTimes(1);

    // Sin estado actualizado, la siguiente aplicación reintenta el diff.
    const second = invoke(handlers, IPC_CHANNELS.writingLexiconList, {
      worldId,
    }) as readonly WritingLexiconEntry[];

    expect(second).toHaveLength(1);
    expect(addWord).toHaveBeenCalledTimes(2);
    expect(addWord).toHaveBeenLastCalledWith('mara');

    // Ya aplicado: otro listado del mismo mundo no vuelve a tocar la sesión.
    invoke(handlers, IPC_CHANNELS.writingLexiconList, { worldId });
    expect(addWord).toHaveBeenCalledTimes(2);
  });
});
