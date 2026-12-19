import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Session } from 'electron';

import { createWorldLexicon } from '@/main/writing/lexicon';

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

function addedWords(
  addWord: FakeSpellCheckerSession['addWord'],
): readonly string[] {
  return addWord.mock.calls.map(([word]) => word);
}

function removedWords(
  removeWord: FakeSpellCheckerSession['removeWord'],
): readonly string[] {
  return removeWord.mock.calls.map(([word]) => word);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('léxico del mundo', () => {
  it('añade las palabras normalizadas una sola vez', () => {
    const { session, addWord, removeWord } = createFakeSession();

    createWorldLexicon(session).apply('world-a', [
      'Mara',
      '  Mara   del Norte ',
      'MARÁ',
    ]);

    const words = addedWords(addWord);

    expect(words).toHaveLength(4);
    expect(new Set(words)).toEqual(new Set(['mara', 'del', 'norte', 'mará']));
    expect(removeWord).not.toHaveBeenCalled();
  });

  it('parte términos por puntuación y descarta trozos vacíos o sin letras', () => {
    const { session, addWord } = createFakeSession();

    createWorldLexicon(session).apply('world-a', ['Mara.', 'C-3PO', '  -  ']);

    const words = addedWords(addWord);

    expect(words).toHaveLength(3);
    expect(new Set(words)).toEqual(new Set(['mara', 'c', 'po']));
    expect(words).not.toContain('');
  });

  it('recorta apóstrofos y guiones de los extremos y conserva los interiores', () => {
    const { session, addWord } = createFakeSession();

    createWorldLexicon(session).apply('world-a', [
      "'Mara'",
      '-Luna-',
      "O'Neill",
    ]);

    expect(new Set(addedWords(addWord))).toEqual(
      new Set(['mara', 'luna', "o'neill"]),
    );
  });

  it('retira las palabras del mundo anterior y conserva las compartidas', () => {
    const { session, addWord, removeWord } = createFakeSession();
    const lexicon = createWorldLexicon(session);

    lexicon.apply('world-a', ['Mara', 'Luna']);
    addWord.mockClear();
    removeWord.mockClear();

    lexicon.apply('world-b', ['Luna', 'Sol']);

    expect(removedWords(removeWord)).toEqual(['mara']);
    expect(addedWords(addWord)).toEqual(['sol']);
  });

  it('no toca la sesión si se repite el mismo mundo con los mismos términos', () => {
    const { session, addWord, removeWord } = createFakeSession();
    const lexicon = createWorldLexicon(session);

    lexicon.apply('world-a', ['Mara']);
    addWord.mockClear();
    removeWord.mockClear();

    // Distinta capitalización y repeticiones: el conjunto normalizado coincide.
    lexicon.apply('world-a', ['MARA', 'mara']);

    expect(addWord).not.toHaveBeenCalled();
    expect(removeWord).not.toHaveBeenCalled();
  });

  it('retira todo el léxico anterior al aplicar un mundo nuevo con lista vacía', () => {
    const { session, addWord, removeWord } = createFakeSession();
    const lexicon = createWorldLexicon(session);

    lexicon.apply('world-a', ['Mara', 'Luna']);
    addWord.mockClear();
    removeWord.mockClear();

    lexicon.apply('world-b', []);

    expect(new Set(removedWords(removeWord))).toEqual(
      new Set(['mara', 'luna']),
    );
    expect(addWord).not.toHaveBeenCalled();
  });

  it('registra un fallo del corrector sin propagarlo y reintenta el diff completo después', () => {
    const { session, addWord } = createFakeSession();
    const lexicon = createWorldLexicon(session);
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    addWord.mockImplementationOnce(() => {
      throw new Error('corrector caído');
    });

    expect(() => lexicon.apply('world-a', ['Mara', 'Luna'])).not.toThrow();
    expect(consoleError).toHaveBeenCalledTimes(1);

    // Sin estado actualizado, la siguiente aplicación vuelve a intentar todo.
    addWord.mockClear();
    lexicon.apply('world-a', ['Mara', 'Luna']);

    expect(new Set(addedWords(addWord))).toEqual(new Set(['mara', 'luna']));
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it('tras un fallo parcial retira lo sobrante y reañade lo deseado', () => {
    const { session, addWord, removeWord } = createFakeSession();
    const lexicon = createWorldLexicon(session);
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    lexicon.apply('world-a', ['Mara', 'Luna']);
    addWord.mockClear();
    removeWord.mockClear();

    // El mundo B retira el léxico de A y falla al añadir: la sesión queda en
    // estado incierto con las palabras que pudieron quedar aplicadas.
    addWord.mockImplementationOnce(() => {
      throw new Error('corrector caído');
    });

    expect(() => lexicon.apply('world-b', ['Sol'])).not.toThrow();
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(removedWords(removeWord)).toEqual(['mara', 'luna']);

    addWord.mockClear();
    removeWord.mockClear();

    // El estado incierto fuerza la reconciliación: retira lo que sobra y
    // reañade todas las palabras deseadas aunque el diff no las necesitara.
    lexicon.apply('world-a', ['Mara', 'Luna']);

    expect(removedWords(removeWord)).toEqual(['sol']);
    expect(addedWords(addWord)).toHaveLength(2);
    expect(new Set(addedWords(addWord))).toEqual(new Set(['mara', 'luna']));

    // Reconciliado: repetir el mismo mundo ya no toca la sesión.
    addWord.mockClear();
    removeWord.mockClear();
    lexicon.apply('world-a', ['Mara', 'Luna']);

    expect(addWord).not.toHaveBeenCalled();
    expect(removeWord).not.toHaveBeenCalled();
  });

  it('normaliza NFD a NFC y no repite la palabra', () => {
    const { session, addWord } = createFakeSession();

    createWorldLexicon(session).apply('world-a', ['Mara\u0301', 'MARÁ']);

    expect(addedWords(addWord)).toEqual(['mará']);
  });

  it('usa un único diccionario por sesión aunque haya varios idiomas', () => {
    const { session, addWord, removeWord } = createFakeSession();
    const lexicon = createWorldLexicon(session, ['es', 'en']);

    lexicon.apply('world-a', ['Mara']);
    expect(addWord).toHaveBeenCalledTimes(1);

    lexicon.apply('world-b', ['Luna']);

    expect(removedWords(removeWord)).toEqual(['mara']);
    expect(addedWords(addWord)).toEqual(['mara', 'luna']);
  });
});
