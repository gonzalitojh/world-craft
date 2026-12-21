import { describe, expect, it } from 'vitest';

import type {
  ChapterRecord,
  ChapterVersionRecord,
} from '@/main/writing/repository';
import {
  createWritingVersions,
  normalizeVersionLabel,
  type WritingVersionRepository,
} from '@/main/writing/versions';
import {
  MANUAL_VERSION_MAX,
  VERSION_COALESCE_WINDOW_MS,
} from '@/shared/contracts/versions';

const WORLD_ID = 'world-1';
const BOOK_ID = 'book-1';
const CHAPTER_ID = 'chapter-1';
const BASE_TIME = 1_760_000_000_000;
const DOCUMENT = '{"type":"doc","content":[]}';

interface ChapterUpdate {
  readonly document: string | null;
  readonly text: string;
  readonly wordCount: number;
  readonly updatedAt: number;
}

interface FakeRepository extends WritingVersionRepository {
  readonly rows: ChapterVersionRecord[];
  readonly updates: ChapterUpdate[];
}

/** Repositorio en memoria con el subconjunto que usa el historial. */
function createFakeRepository(): FakeRepository {
  const rows: ChapterVersionRecord[] = [];
  const updates: ChapterUpdate[] = [];
  const newestFirst = (
    left: ChapterVersionRecord,
    right: ChapterVersionRecord,
  ): number =>
    right.createdAt - left.createdAt || right.id.localeCompare(left.id);
  const all = (chapterId: string): ChapterVersionRecord[] =>
    rows
      .filter((row) => row.chapterId === chapterId)
      .slice()
      .sort(newestFirst);

  return {
    rows,
    updates,
    listVersions(chapterId, limit) {
      return all(chapterId).slice(0, limit);
    },
    listAllVersions(chapterId) {
      return all(chapterId);
    },
    findLatestVersion(chapterId) {
      return all(chapterId)[0] ?? null;
    },
    findVersion(chapterId, versionId) {
      return (
        rows.find(
          (row) => row.chapterId === chapterId && row.id === versionId,
        ) ?? null
      );
    },
    insertVersion(record) {
      rows.push(record);
    },
    deleteVersions(ids) {
      const selected = new Set(ids);

      for (let index = rows.length - 1; index >= 0; index -= 1) {
        const row = rows[index];

        if (row !== undefined && selected.has(row.id)) {
          rows.splice(index, 1);
        }
      }
    },
    updateChapterContent(
      _worldId,
      _chapterId,
      document,
      text,
      wordCount,
      updatedAt,
    ) {
      updates.push({ document, text, wordCount, updatedAt });

      return true;
    },
  };
}

function chapter(overrides: Partial<ChapterRecord> = {}): ChapterRecord {
  return {
    id: CHAPTER_ID,
    worldId: WORLD_ID,
    bookId: BOOK_ID,
    title: 'Capítulo',
    summary: null,
    authorNote: null,
    orderIndex: 0,
    document: null,
    text: '',
    wordCount: 0,
    status: 'draft',
    separators: '[]',
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

function chapterWithText(text: string): ChapterRecord {
  return chapter({
    document: DOCUMENT,
    text,
    wordCount: text.trim().length === 0 ? 0 : text.trim().split(/\s+/).length,
  });
}

function versionRecord(
  id: string,
  overrides: Partial<ChapterVersionRecord> = {},
): ChapterVersionRecord {
  return {
    id,
    chapterId: CHAPTER_ID,
    document: null,
    text: '',
    textPreview: '',
    origin: 'auto',
    label: null,
    createdAt: BASE_TIME,
    ...overrides,
  };
}

function createVersions(repository: FakeRepository) {
  let counter = 0;

  return createWritingVersions({
    repository,
    generateId: () => `version-${String((counter += 1)).padStart(4, '0')}`,
  });
}

describe('normalizeVersionLabel', () => {
  it('recorta la etiqueta y rechaza vacías, largas o que no son cadenas', () => {
    expect(normalizeVersionLabel('  Hito del faro  ')).toBe('Hito del faro');
    expect(normalizeVersionLabel('   ')).toBeNull();
    expect(normalizeVersionLabel('a'.repeat(121))).toBeNull();
    expect(normalizeVersionLabel(42)).toBeNull();
  });
});

describe('historial de versiones de capítulo', () => {
  it('agrupa ráfagas automáticas y no versiona un capítulo vacío', () => {
    const repository = createFakeRepository();
    const versions = createVersions(repository);

    versions.recordAuto(chapter(), BASE_TIME);
    expect(repository.rows).toEqual([]);

    versions.recordAuto(chapterWithText('A'), BASE_TIME);
    expect(repository.rows).toHaveLength(1);
    expect(repository.rows[0]).toMatchObject({
      origin: 'auto',
      label: null,
      text: 'A',
      textPreview: 'A',
    });

    versions.recordAuto(
      chapterWithText('B'),
      BASE_TIME + VERSION_COALESCE_WINDOW_MS - 1,
    );
    expect(repository.rows).toHaveLength(1);

    versions.recordAuto(
      chapterWithText('C'),
      BASE_TIME + VERSION_COALESCE_WINDOW_MS,
    );
    expect(repository.rows).toHaveLength(2);
  });

  it('bloquea la manual número cincuenta y uno sin podar las existentes', () => {
    const repository = createFakeRepository();
    const versions = createVersions(repository);

    for (let index = 0; index < MANUAL_VERSION_MAX; index += 1) {
      repository.rows.push(
        versionRecord(`manual-${index}`, {
          origin: 'manual',
          label: `Hito ${index}`,
          createdAt: BASE_TIME + index,
        }),
      );
    }

    expect(
      versions.createManual(
        chapterWithText('Texto'),
        'Una más',
        BASE_TIME + 999,
      ),
    ).toEqual({ created: false, reason: 'manual-limit' });
    expect(repository.rows).toHaveLength(MANUAL_VERSION_MAX);
  });

  it('poda automáticas antiguas y conserva manuales, restauraciones y la más reciente', () => {
    const repository = createFakeRepository();

    for (let index = 0; index < 25; index += 1) {
      repository.rows.push(
        versionRecord(`auto-${String(index).padStart(2, '0')}`, {
          createdAt: BASE_TIME + index,
        }),
      );
    }

    repository.rows.push(
      versionRecord('manual', { origin: 'manual', createdAt: BASE_TIME }),
      versionRecord('restore', { origin: 'restore', createdAt: BASE_TIME }),
    );

    const versions = createVersions(repository);

    versions.recordAuto(
      chapterWithText('Nueva'),
      BASE_TIME + 25 + VERSION_COALESCE_WINDOW_MS,
    );

    const autos = repository.rows.filter((row) => row.origin === 'auto');

    expect(autos).toHaveLength(20);
    expect(repository.rows.some((row) => row.origin === 'manual')).toBe(true);
    expect(repository.rows.some((row) => row.origin === 'restore')).toBe(true);
    expect(autos.some((row) => row.text === 'Nueva')).toBe(true);
  });

  it('restaura actualizando el capítulo y conservando antes el saliente', () => {
    const repository = createFakeRepository();

    repository.rows.push(
      versionRecord('original', {
        document: DOCUMENT,
        text: 'Original',
        createdAt: BASE_TIME,
      }),
    );

    const versions = createVersions(repository);
    const current = chapterWithText('Actual');

    expect(versions.restore(current, 'original', BASE_TIME + 10)).toEqual({
      restored: true,
    });
    expect(repository.updates).toEqual([
      {
        document: DOCUMENT,
        text: 'Original',
        wordCount: 1,
        updatedAt: BASE_TIME + 10,
      },
    ]);
    expect(repository.rows.find((row) => row.origin === 'restore')?.text).toBe(
      'Actual',
    );

    expect(
      versions.restore(chapterWithText('Original'), 'original', BASE_TIME + 20),
    ).toEqual({ restored: false, reason: 'unchanged' });
    expect(versions.restore(current, 'missing', BASE_TIME + 30)).toEqual({
      restored: false,
      reason: 'not-found',
    });
  });

  it('abre una ráfaga nueva tras una versión manual o de restauración', () => {
    const repository = createFakeRepository();
    const versions = createVersions(repository);

    repository.rows.push(
      versionRecord('manual', { origin: 'manual', createdAt: BASE_TIME }),
    );
    versions.recordAuto(chapterWithText('A'), BASE_TIME + 1);
    expect(repository.rows.filter((row) => row.origin === 'auto')).toHaveLength(
      1,
    );

    repository.rows.push(
      versionRecord('restore', {
        origin: 'restore',
        createdAt: BASE_TIME + 2,
      }),
    );
    versions.recordAuto(chapterWithText('B'), BASE_TIME + 3);
    expect(repository.rows.filter((row) => row.origin === 'auto')).toHaveLength(
      2,
    );
  });

  it('poda automáticas también al restaurar', () => {
    const repository = createFakeRepository();

    for (let index = 0; index < 25; index += 1) {
      repository.rows.push(
        versionRecord(`auto-${String(index).padStart(2, '0')}`, {
          createdAt: BASE_TIME + index,
        }),
      );
    }

    repository.rows.push(
      versionRecord('manual', {
        origin: 'manual',
        label: 'Hito',
        text: 'Anterior',
        createdAt: BASE_TIME,
      }),
    );

    const versions = createVersions(repository);

    expect(
      versions.restore(chapterWithText('Actual'), 'manual', 10_000),
    ).toEqual({ restored: true });
    expect(repository.rows.filter((row) => row.origin === 'auto')).toHaveLength(
      20,
    );
    expect(repository.rows.some((row) => row.origin === 'restore')).toBe(true);
  });

  it('lista de la más reciente a la más antigua y acota el límite', () => {
    const repository = createFakeRepository();

    for (let index = 0; index < 3; index += 1) {
      repository.rows.push(
        versionRecord(`version-${index}`, {
          textPreview: `v${index}`,
          createdAt: BASE_TIME + index,
        }),
      );
    }

    const versions = createVersions(repository);

    expect(
      versions.list(CHAPTER_ID, 0).map((version) => version.textPreview),
    ).toEqual(['v2']);
    expect(
      versions.list(CHAPTER_ID, 500).map((version) => version.textPreview),
    ).toEqual(['v2', 'v1', 'v0']);
    expect(versions.list(CHAPTER_ID)).toHaveLength(3);
  });
});
