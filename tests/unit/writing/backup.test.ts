import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  computeMirrorHash,
  createWritingBackup,
  type WritingChapterMirrorSource,
} from '@/main/writing/backup';
import type { EntityRichTextDocument } from '@/shared/contracts/entities';

// El rename se puede forzar a fallar para probar la escritura atómica: el
// espejo anterior debe sobrevivir y el temporal desaparecer.
const fsControl = vi.hoisted(() => ({ failRename: false }));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();

  return {
    ...actual,
    renameSync: (from: string, to: string): void => {
      if (fsControl.failRename) {
        throw new Error('fallo de disco simulado');
      }

      actual.renameSync(from, to);
    },
  };
});

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const CHAPTER_ID = '01900000-0000-7000-8000-000000000002';
const BASE_TIME = 1_760_000_000_000;

const document: EntityRichTextDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [{ type: 'text', text: 'La nieve cubría el paso.' }],
    },
  ],
};

function chapterSource(
  overrides: Partial<WritingChapterMirrorSource> = {},
): WritingChapterMirrorSource {
  return {
    id: CHAPTER_ID,
    worldId: WORLD_ID,
    title: 'El umbral del norte',
    document,
    text: 'La nieve cubría el paso.',
    savedAt: BASE_TIME,
    ...overrides,
  };
}

const temporaryDirectories: string[] = [];

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'world-craft-writing-'));
  temporaryDirectories.push(directory);

  return directory;
}

afterEach(async () => {
  fsControl.failRename = false;
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('copia espejo de escritura', () => {
  it('escribe el último espejo con un hash verificable', async () => {
    const backupsDir = await createTemporaryDirectory();
    const backup = createWritingBackup({ backupsDir });
    const source = chapterSource();

    expect(backup.writeLatest(source)).toBe('saved');

    const mirror = backup.readLatest(CHAPTER_ID);

    expect(mirror).toMatchObject({
      id: CHAPTER_ID,
      worldId: WORLD_ID,
      title: 'El umbral del norte',
      document,
      text: 'La nieve cubría el paso.',
      savedAt: BASE_TIME,
    });
    expect(mirror?.hash).toBe(computeMirrorHash(source));

    const raw: unknown = JSON.parse(
      await readFile(join(backupsDir, `${CHAPTER_ID}.json`), 'utf8'),
    );

    expect(raw).toMatchObject({ hash: mirror?.hash });
  });

  it('admite un capítulo sin documento y reemplaza el espejo anterior', async () => {
    const backupsDir = await createTemporaryDirectory();
    const backup = createWritingBackup({ backupsDir });

    expect(backup.writeLatest(chapterSource({ title: 'Primero' }))).toBe(
      'saved',
    );
    expect(
      backup.writeLatest(
        chapterSource({
          title: 'Segundo',
          document: null,
          text: '',
          savedAt: BASE_TIME + 1_000,
        }),
      ),
    ).toBe('saved');

    const mirror = backup.readLatest(CHAPTER_ID);

    expect(mirror?.title).toBe('Segundo');
    expect(mirror?.document).toBeNull();
    expect(mirror?.savedAt).toBe(BASE_TIME + 1_000);
    expect(await readdir(backupsDir)).toEqual([`${CHAPTER_ID}.json`]);
  });

  it('conserva copias fechadas y aplica la retención', async () => {
    const backupsDir = await createTemporaryDirectory();
    const backup = createWritingBackup({ backupsDir, retentionMax: 3 });

    for (let index = 0; index < 5; index += 1) {
      expect(
        backup.writeMilestone(chapterSource({ savedAt: BASE_TIME + index })),
      ).toBe('saved');
    }

    const files = (await readdir(backupsDir)).sort();

    expect(files).toEqual(
      [
        `${CHAPTER_ID}.json`,
        `${CHAPTER_ID}.${BASE_TIME + 2}.json`,
        `${CHAPTER_ID}.${BASE_TIME + 3}.json`,
        `${CHAPTER_ID}.${BASE_TIME + 4}.json`,
      ].sort(),
    );
  });

  it('informa del fallo sin lanzar cuando la carpeta no se puede crear', async () => {
    const root = await createTemporaryDirectory();
    const occupied = join(root, 'ocupada');
    await writeFile(occupied, 'no soy una carpeta');

    const backup = createWritingBackup({
      backupsDir: join(occupied, 'writing-backups'),
    });

    expect(backup.writeLatest(chapterSource())).toBe('failed');
    expect(backup.writeMilestone(chapterSource())).toBe('failed');
    expect(backup.readLatest(CHAPTER_ID)).toBeNull();
  });

  it('un fallo al publicar conserva el espejo anterior y borra el temporal', async () => {
    const backupsDir = await createTemporaryDirectory();
    const backup = createWritingBackup({ backupsDir });

    expect(backup.writeLatest(chapterSource({ title: 'Original' }))).toBe(
      'saved',
    );

    fsControl.failRename = true;

    expect(backup.writeLatest(chapterSource({ title: 'Nuevo' }))).toBe(
      'failed',
    );
    expect(backup.readLatest(CHAPTER_ID)?.title).toBe('Original');
    expect(
      (await readdir(backupsDir)).filter((name) => name.endsWith('.tmp')),
    ).toEqual([]);
  });

  it('rechaza un espejo corrupto o con el hash manipulado', async () => {
    const backupsDir = await createTemporaryDirectory();
    const backup = createWritingBackup({ backupsDir });
    const file = join(backupsDir, `${CHAPTER_ID}.json`);

    backup.writeLatest(chapterSource());

    const mirror = JSON.parse(await readFile(file, 'utf8')) as Record<
      string,
      unknown
    >;

    await writeFile(file, JSON.stringify({ ...mirror, text: 'otro texto' }));
    expect(backup.readLatest(CHAPTER_ID)).toBeNull();

    await writeFile(file, '{ no es json');
    expect(backup.readLatest(CHAPTER_ID)).toBeNull();

    await rm(file);
    expect(backup.readLatest(CHAPTER_ID)).toBeNull();
  });

  it('no deja que un identificador manipulado salga de la carpeta', async () => {
    const backupsDir = await createTemporaryDirectory();
    const backup = createWritingBackup({ backupsDir });
    const unsafeId = '../../fuera';

    expect(backup.writeLatest(chapterSource({ id: unsafeId }))).toBe('saved');

    const files = await readdir(backupsDir);

    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{64}\.json$/);
    expect(backup.readLatest(unsafeId)?.id).toBe(unsafeId);
  });
});
