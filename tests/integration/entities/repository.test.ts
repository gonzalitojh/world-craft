import { afterEach, describe, expect, it } from 'vitest';

import { closeDatabase, type SqliteDatabase } from '@/main/db/connection';
import { initializeDatabase } from '@/main/db/startup';
import {
  createEntityRepository,
  type EntityRecord,
  type EntityRepository,
} from '@/main/entities/repository';
import { createEntityTypesService } from '@/main/entity-types/service';
import { createWorldsService } from '@/main/worlds/service';
import type {
  EntityCustomField,
  EntityCustomSection,
} from '@/shared/contracts/entities';

import { createTestDatabase } from '../helpers/temp-db';

const BASE_TIME = 1_760_000_000_000;

interface Fixture {
  readonly sqlite: SqliteDatabase;
  readonly worldId: string;
  readonly typeId: string;
  readonly repository: EntityRepository;
  close(): Promise<void>;
}

interface RawCustomColumns {
  readonly custom_sections: string;
  readonly custom_fields: string;
}

const fixtures: Fixture[] = [];

let worldId = '';
let typeId = '';
let recordCounter = 0;

async function createFixture(): Promise<Fixture> {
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

  const worlds = createWorldsService({
    database: startup.client.orm,
    sqlite: startup.client.sqlite,
    now,
    generateId,
  });
  const entityTypes = createEntityTypesService({
    database: startup.client.orm,
    sqlite: startup.client.sqlite,
    now,
    generateId,
  });
  const world = worlds.create({ name: 'Mundo de prueba' });
  const character = entityTypes
    .list(world.id)
    .find((type) => type.key === 'character');

  if (character === undefined) {
    closeDatabase(startup.client.sqlite);
    await test.cleanup();
    throw new Error('No se encontró el tipo de sistema character.');
  }

  worldId = world.id;
  typeId = character.id;

  const fixture: Fixture = {
    sqlite: startup.client.sqlite,
    worldId: world.id,
    typeId: character.id,
    repository: createEntityRepository(startup.client.orm),
    async close() {
      closeDatabase(startup.client.sqlite);
      await test.cleanup();
    },
  };

  fixtures.push(fixture);

  return fixture;
}

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) {
    await fixture.close();
  }
});

/**
 * Ficha completa con los campos obligatorios.
 *
 * Las listas propias se omiten por defecto (son opcionales) para poder probar
 * el camino de compatibilidad; cada caso las pasa en `overrides` cuando las
 * necesita.
 */
function createRecord(overrides: Partial<EntityRecord> = {}): EntityRecord {
  recordCounter += 1;
  const suffix = String(recordCounter).padStart(12, '0');

  return {
    id: `01900000-0000-7000-8000-${suffix}`,
    worldId,
    typeId,
    typeKey: 'character',
    typeName: 'Personaje',
    typeIcon: 'book-open',
    typeColor: 'moss',
    name: `Ficha ${recordCounter}`,
    slug: `ficha-${recordCounter}`,
    aliases: [],
    summary: null,
    description: null,
    descriptionText: null,
    imageAssetId: null,
    attributes: {},
    status: 'active',
    isFavorite: false,
    tags: [],
    gallery: [],
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    deletedAt: null,
    ...overrides,
  };
}

function section(id: string, title: string, text = title): EntityCustomSection {
  return {
    id,
    title,
    document: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    },
  };
}

function readRawCustomColumns(fixture: Fixture, id: string): RawCustomColumns {
  const row = fixture.sqlite
    .prepare<[string], RawCustomColumns>(
      'SELECT custom_sections, custom_fields FROM entities WHERE id = ?',
    )
    .get(id);

  if (row === undefined) {
    throw new Error(`No existe la fila ${id}.`);
  }

  return row;
}

describe('repositorio de fichas', () => {
  it('guarda y recupera secciones y campos propios en orden', async () => {
    const fixture = await createFixture();
    const customSections: readonly EntityCustomSection[] = [
      section('section-1', 'Historia', 'Nació en el puerto.'),
      section('section-2', 'Secretos', 'No lo sabe nadie.'),
    ];
    const customFields: readonly EntityCustomField[] = [
      { id: 'field-1', label: 'Edad', value: '32' },
      { id: 'field-2', label: 'Origen', value: 'Puerto Sal' },
    ];

    const record = createRecord({ customSections, customFields });
    fixture.repository.insert(record);

    const found = fixture.repository.findById(fixture.worldId, record.id);

    expect(found?.customSections).toEqual(customSections);
    expect(found?.customFields).toEqual(customFields);
    expect(found?.customSections?.[0]?.document).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Nació en el puerto.' }],
        },
      ],
    });

    const empty = createRecord({ customSections: [], customFields: [] });
    fixture.repository.insert(empty);

    const emptyFound = fixture.repository.findById(fixture.worldId, empty.id);

    expect(emptyFound?.customSections).toEqual([]);
    expect(emptyFound?.customFields).toEqual([]);
  });

  it('inserta listas vacías cuando la ficha no trae secciones ni campos', async () => {
    const fixture = await createFixture();
    const record = createRecord();

    expect(record).not.toHaveProperty('customSections');
    expect(record).not.toHaveProperty('customFields');

    fixture.repository.insert(record);

    const raw = readRawCustomColumns(fixture, record.id);

    expect(raw.custom_sections).toBe('[]');
    expect(raw.custom_fields).toBe('[]');

    const found = fixture.repository.findById(fixture.worldId, record.id);

    expect(found?.customSections).toEqual([]);
    expect(found?.customFields).toEqual([]);
  });

  it('reemplaza secciones y campos al actualizar sin tocar el resto', async () => {
    const fixture = await createFixture();
    const record = createRecord({
      name: 'Mara Viento',
      summary: 'Exploradora de las mareas',
      isFavorite: true,
      customSections: [section('section-1', 'Historia')],
      customFields: [{ id: 'field-1', label: 'Edad', value: '32' }],
    });
    fixture.repository.insert(record);

    const updatedSections: readonly EntityCustomSection[] = [
      section('section-2', 'Mareas'),
      section('section-3', 'Puertos'),
    ];
    const updatedFields: readonly EntityCustomField[] = [
      { id: 'field-2', label: 'Rango', value: 'Capitana' },
      { id: 'field-3', label: 'Puerto', value: 'Sal' },
    ];
    const updated = createRecord({
      id: record.id,
      slug: record.slug,
      name: record.name,
      summary: record.summary,
      customSections: updatedSections,
      customFields: updatedFields,
      updatedAt: BASE_TIME + 5_000,
    });

    expect(fixture.repository.update(updated)).toBe(true);

    const found = fixture.repository.findById(fixture.worldId, record.id);

    expect(found?.name).toBe('Mara Viento');
    expect(found?.summary).toBe('Exploradora de las mareas');
    expect(found?.customSections).toEqual(updatedSections);
    expect(found?.customFields).toEqual(updatedFields);
    // El update solo toca el contenido editable: el favorito, el tipo, las
    // etiquetas y la galería se conservan tal cual estaban.
    expect(found?.isFavorite).toBe(true);
    expect(found?.typeId).toBe(record.typeId);
    expect(found?.tags).toEqual(record.tags);
    expect(found?.gallery).toEqual(record.gallery);

    const raw = readRawCustomColumns(fixture, record.id);

    expect(raw.custom_sections).toBe(JSON.stringify(updatedSections));
    expect(raw.custom_fields).toBe(JSON.stringify(updatedFields));
  });

  it('vacía las listas al actualizar una ficha que no las trae', async () => {
    const fixture = await createFixture();
    const record = createRecord({
      customSections: [section('section-1', 'Historia')],
      customFields: [{ id: 'field-1', label: 'Edad', value: '32' }],
    });
    fixture.repository.insert(record);

    // `EntityRecord` documenta las listas como opcionales: al actualizar sin
    // ellas se escribe un array vacío, es decir, el reemplazo es completo.
    const withoutLists = createRecord({
      id: record.id,
      slug: record.slug,
      updatedAt: BASE_TIME + 6_000,
    });

    expect(withoutLists).not.toHaveProperty('customSections');
    expect(withoutLists).not.toHaveProperty('customFields');
    expect(fixture.repository.update(withoutLists)).toBe(true);

    const found = fixture.repository.findById(fixture.worldId, record.id);

    expect(found?.customSections).toEqual([]);
    expect(found?.customFields).toEqual([]);

    const raw = readRawCustomColumns(fixture, record.id);

    expect(raw.custom_sections).toBe('[]');
    expect(raw.custom_fields).toBe('[]');
  });

  it('copia las listas propias al reinsertar una ficha con identidad nueva', async () => {
    const fixture = await createFixture();
    const original = createRecord({
      customSections: [section('section-1', 'Historia')],
      customFields: [{ id: 'field-1', label: 'Edad', value: '32' }],
    });
    fixture.repository.insert(original);

    const stored = fixture.repository.findById(fixture.worldId, original.id);

    if (stored === null) {
      throw new Error('No se recuperó la ficha original.');
    }

    const copy = createRecord({
      name: 'Copia de Ficha',
      slug: 'copia-de-ficha',
      customSections: stored.customSections,
      customFields: stored.customFields,
    });
    fixture.repository.insert(copy);

    const storedCopy = fixture.repository.findById(fixture.worldId, copy.id);
    const storedOriginal = fixture.repository.findById(
      fixture.worldId,
      original.id,
    );

    expect(storedCopy?.id).not.toBe(stored.id);
    expect(storedCopy?.slug).not.toBe(stored.slug);
    expect(storedCopy?.customSections).toEqual(stored.customSections);
    expect(storedCopy?.customFields).toEqual(stored.customFields);
    expect(storedOriginal).toEqual(stored);
  });

  it('degrada a listas vacías el contenido inválido sin lanzar', async () => {
    const fixture = await createFixture();
    const record = createRecord();
    fixture.repository.insert(record);

    fixture.sqlite.pragma('ignore_check_constraints = ON');

    // La lista mixta (un elemento válido + uno inválido) fija la semántica
    // todo-o-nada: si un solo elemento no cumple la forma, se descarta entera.
    const mixed = JSON.stringify([section('section-1', 'Válida'), { id: '' }]);

    try {
      for (const invalid of ['no-json', '{"a":1}', '[{"id":""}]', mixed]) {
        fixture.sqlite
          .prepare(
            'UPDATE entities SET custom_sections = ?, custom_fields = ? WHERE id = ?',
          )
          .run(invalid, invalid, record.id);

        const found = fixture.repository.findById(fixture.worldId, record.id);

        expect(found).not.toBeNull();
        expect(found?.customSections).toEqual([]);
        expect(found?.customFields).toEqual([]);
      }
    } finally {
      fixture.sqlite.pragma('ignore_check_constraints = OFF');
    }
  });

  it('conserva las columnas al mover la ficha a la papelera', async () => {
    const fixture = await createFixture();
    const customSections: readonly EntityCustomSection[] = [
      section('section-1', 'Historia'),
    ];
    const customFields: readonly EntityCustomField[] = [
      { id: 'field-1', label: 'Edad', value: '32' },
    ];
    const record = createRecord({ customSections, customFields });
    fixture.repository.insert(record);

    const deletedAt = BASE_TIME + 9_000;

    expect(
      fixture.repository.softDelete(fixture.worldId, record.id, deletedAt),
    ).toBe(true);
    expect(fixture.repository.findById(fixture.worldId, record.id)).toBeNull();

    const row = fixture.sqlite
      .prepare<
        [string],
        {
          readonly deleted_at: number;
          readonly custom_sections: string;
          readonly custom_fields: string;
        }
      >(
        'SELECT deleted_at, custom_sections, custom_fields FROM entities WHERE id = ?',
      )
      .get(record.id);

    expect(row).toEqual({
      deleted_at: deletedAt,
      custom_sections: JSON.stringify(customSections),
      custom_fields: JSON.stringify(customFields),
    });
  });
});
