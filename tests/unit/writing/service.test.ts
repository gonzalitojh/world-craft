import { describe, expect, it } from 'vitest';

import {
  createUnavailableWritingService,
  WritingInputError,
} from '@/main/writing/service';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const BOOK_ID = '01900000-0000-7000-8000-000000000005';
const CHAPTER_ID = '01900000-0000-7000-8000-000000000002';
const IDEA_ID = '01900000-0000-7000-8000-000000000003';
const VERSION_ID = '01900000-0000-7000-8000-000000000004';

describe('servicio de escritura no disponible', () => {
  const service = createUnavailableWritingService();

  const operations: readonly [string, () => unknown][] = [
    ['listBooks', () => service.listBooks({ worldId: WORLD_ID })],
    ['createBook', () => service.createBook({ worldId: WORLD_ID })],
    [
      'renameBook',
      () =>
        service.renameBook({
          worldId: WORLD_ID,
          bookId: BOOK_ID,
          title: 'Libro',
        }),
    ],
    [
      'reorderBook',
      () =>
        service.reorderBook({
          worldId: WORLD_ID,
          bookId: BOOK_ID,
          direction: 'up',
        }),
    ],
    [
      'removeBook',
      () => service.removeBook({ worldId: WORLD_ID, bookId: BOOK_ID }),
    ],
    [
      'listChapters',
      () => service.listChapters({ worldId: WORLD_ID, bookId: BOOK_ID }),
    ],
    [
      'getChapter',
      () =>
        service.getChapter({
          worldId: WORLD_ID,
          bookId: BOOK_ID,
          chapterId: CHAPTER_ID,
        }),
    ],
    [
      'createChapter',
      () => service.createChapter({ worldId: WORLD_ID, bookId: BOOK_ID }),
    ],
    [
      'renameChapter',
      () =>
        service.renameChapter({
          worldId: WORLD_ID,
          bookId: BOOK_ID,
          chapterId: CHAPTER_ID,
          title: 'Título',
        }),
    ],
    [
      'reorderChapter',
      () =>
        service.reorderChapter({
          worldId: WORLD_ID,
          bookId: BOOK_ID,
          chapterId: CHAPTER_ID,
          direction: 'up',
        }),
    ],
    [
      'removeChapter',
      () =>
        service.removeChapter({
          worldId: WORLD_ID,
          bookId: BOOK_ID,
          chapterId: CHAPTER_ID,
        }),
    ],
    [
      'saveChapter',
      () =>
        service.saveChapter({
          worldId: WORLD_ID,
          bookId: BOOK_ID,
          chapterId: CHAPTER_ID,
          document: null,
        }),
    ],
    [
      'listVersions',
      () => service.listVersions({ worldId: WORLD_ID, chapterId: CHAPTER_ID }),
    ],
    [
      'createVersion',
      () =>
        service.createVersion({
          worldId: WORLD_ID,
          chapterId: CHAPTER_ID,
          label: 'Hito',
        }),
    ],
    [
      'restoreVersion',
      () =>
        service.restoreVersion({
          worldId: WORLD_ID,
          chapterId: CHAPTER_ID,
          versionId: VERSION_ID,
        }),
    ],
    ['listIdeas', () => service.listIdeas({ worldId: WORLD_ID })],
    [
      'createIdea',
      () => service.createIdea({ worldId: WORLD_ID, text: 'Una idea' }),
    ],
    [
      'updateIdea',
      () =>
        service.updateIdea({
          worldId: WORLD_ID,
          ideaId: IDEA_ID,
          text: 'Una idea',
        }),
    ],
    [
      'setIdeaStatus',
      () =>
        service.setIdeaStatus({
          worldId: WORLD_ID,
          ideaId: IDEA_ID,
          status: 'resolved',
        }),
    ],
    [
      'removeIdea',
      () => service.removeIdea({ worldId: WORLD_ID, ideaId: IDEA_ID }),
    ],
  ];

  it('lanza en todos sus métodos', () => {
    expect(operations).toHaveLength(20);

    for (const [name, operation] of operations) {
      expect(operation, name).toThrow(
        'La escritura no está disponible en modo seguro.',
      );
    }
  });
});

describe('WritingInputError', () => {
  it('expone un nombre estable y el código de la regla incumplida', () => {
    const error = new WritingInputError('WRITING_DOCUMENT_INVALID');

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('WritingInputError');
    expect(error.code).toBe('WRITING_DOCUMENT_INVALID');
    expect(error.message).toContain('WRITING_DOCUMENT_INVALID');
  });
});
