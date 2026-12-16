import { describe, expect, it } from 'vitest';

import { createAssetRepository } from '@/main/assets/store';
import { closeDatabase } from '@/main/db/connection';
import type { WorldCraftDatabase } from '@/main/db/client';
import { initializeDatabase } from '@/main/db/startup';
import {
  createEntitiesService,
  type EntitiesService,
} from '@/main/entities/service';
import { EntityInputError } from '@/main/entities/errors';
import {
  createEntityTypesService,
  type EntityTypesService,
} from '@/main/entity-types/service';
import { createWorldsService, type WorldsService } from '@/main/worlds/service';
import {
  ENTITY_CUSTOM_FIELDS_MAX,
  ENTITY_CUSTOM_FIELD_LABEL_MAX_LENGTH,
  ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH,
  ENTITY_CUSTOM_SECTIONS_MAX,
  ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH,
  ENTITY_NAME_MAX_LENGTH,
  ENTITY_SLUG_MAX_LENGTH,
  ENTITY_SLUG_PATTERN,
  type EntityCreateInput,
  type EntityCustomField,
  type EntityCustomSection,
  type EntityRichTextDocument,
  type EntityUpdateInput,
} from '@/shared/contracts/entities';
import type { EntityFieldDefinition } from '@/shared/contracts/entity-types';

import { createTestDatabase, type TempDatabase } from '../helpers/temp-db';

const BASE_TIME = 1_760_000_000_000;

interface Fixture {
  readonly test: TempDatabase;
  readonly database: WorldCraftDatabase;
  readonly worlds: WorldsService;
  readonly entityTypes: EntityTypesService;
  readonly entities: EntitiesService;
  readonly insertAsset: (worldId: string, alt?: string) => string;
  close(): Promise<void>;
}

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

  const entityTypes = createEntityTypesService({
    database: startup.client.orm,
    sqlite: startup.client.sqlite,
    now,
    generateId,
  });
  const entities = createEntitiesService({
    database: startup.client.orm,
    sqlite: startup.client.sqlite,
    now,
    generateId,
  });
  const worlds = createWorldsService({
    database: startup.client.orm,
    sqlite: startup.client.sqlite,
    now,
    generateId,
    onDuplicate: (sourceId, targetId, at) =>
      entityTypes.copyFromWorld(sourceId, targetId, at),
  });
  const assetRepository = createAssetRepository(startup.client.orm);

  return {
    test,
    database: startup.client.orm,
    worlds,
    entityTypes,
    entities,
    insertAsset(worldId, alt = 'Imagen de prueba') {
      const id = generateId();
      assetRepository.insert({
        id,
        worldId,
        kind: 'image',
        relativePath: `worlds/${worldId}/${id}.webp`,
        mime: 'image/webp',
        size: 10,
        width: 640,
        height: 480,
        alt,
        hash: 'a'.repeat(64),
        createdAt: now(),
      });
      return id;
    },
    async close() {
      closeDatabase(startup.client.sqlite);
      await test.cleanup();
    },
  };
}

function description(text: string): EntityRichTextDocument {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text }],
      },
    ],
  };
}

function descriptionWithLink(
  entityId: string,
  text = 'Enlace',
): EntityRichTextDocument {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text,
            marks: [
              {
                type: 'link',
                attrs: { href: `wc-entity://${entityId}` },
              },
            ],
          },
        ],
      },
    ],
  };
}

function customSection(
  id: string,
  title = 'Historia',
  text = 'Contenido de la sección',
): EntityCustomSection {
  return { id, title, document: description(text) };
}

function customField(
  id: string,
  label = 'Origen',
  value = 'Puerto Sal',
): EntityCustomField {
  return { id, label, value };
}

function updateInput(
  worldId: string,
  id: string,
  overrides: Partial<EntityUpdateInput> = {},
): EntityUpdateInput {
  return {
    worldId,
    id,
    name: 'Mara Viento',
    aliases: [],
    summary: null,
    description: null,
    attributes: {},
    imageAssetId: null,
    galleryAssetIds: [],
    tagIds: [],
    status: 'active',
    ...overrides,
  };
}

const requiredFields: readonly EntityFieldDefinition[] = [
  {
    key: 'title',
    label: 'Título',
    type: 'text',
    required: true,
    maxLength: 80,
  },
  {
    key: 'rank',
    label: 'Rango',
    type: 'select',
    required: false,
    options: [
      { value: 'capitan', label: 'Capitán' },
      { value: 'explorador', label: 'Explorador' },
    ],
  },
  {
    key: 'mentor',
    label: 'Mentor',
    type: 'reference',
    required: false,
    targetTypeKey: 'character',
  },
];

describe('servicio de fichas', () => {
  it('crea, consulta y actualiza una ficha con todos sus campos', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Las Mareas Grises' });
      const types = fixture.entityTypes.list(world.id);
      const character = types.find((type) => type.key === 'character');
      const city = types.find((type) => type.key === 'city');

      expect(character).toBeDefined();
      expect(city).toBeDefined();

      const tag = fixture.entities.createTag({
        worldId: world.id,
        name: 'Protagonistas',
        color: 'moss',
      });
      const mainImage = fixture.insertAsset(world.id, 'Retrato');
      const galleryImage = fixture.insertAsset(world.id, 'Mapa');

      const created = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: '  Mara   Viento  ',
        aliases: ['La Cartógrafa', 'la cartógrafa'],
        summary: 'Exploradora de las mareas.',
        description: description('Mara dibuja mapas con tinta de sal.'),
        attributes: { age: 32, status: 'alive' },
        imageAssetId: mainImage,
        galleryAssetIds: [galleryImage],
        tagIds: [tag.id],
        status: 'draft',
      });

      expect(created.name).toBe('Mara Viento');
      expect(created.slug).toBe('mara-viento');
      expect(created.aliases).toEqual(['La Cartógrafa']);
      expect(created.description).toEqual(
        description('Mara dibuja mapas con tinta de sal.'),
      );
      expect(created.attributes).toEqual({ age: 32, status: 'alive' });
      expect(created.gallery).toEqual([
        {
          assetId: galleryImage,
          width: 640,
          height: 480,
          alt: 'Mapa',
        },
      ]);
      expect(created.imageAssetId).toBe(mainImage);
      expect(created.tags.map((entry) => entry.name)).toEqual([
        'Protagonistas',
      ]);
      expect(created.status).toBe('draft');

      const listed = fixture.entities.list({ worldId: world.id });

      expect(listed).toHaveLength(1);
      expect(listed[0]?.typeKey).toBe('character');
      expect(listed[0]?.typeName).toBe('Personaje');
      expect(listed[0]?.tags).toHaveLength(1);

      const updated = fixture.entities.update({
        worldId: world.id,
        id: created.id,
        name: 'Mara Viento',
        aliases: [],
        summary: null,
        description: null,
        attributes: { age: 33 },
        imageAssetId: null,
        galleryAssetIds: [],
        tagIds: [],
        status: 'active',
      });

      expect(updated?.summary).toBeNull();
      expect(updated?.description).toBeNull();
      expect(updated?.attributes).toEqual({ age: 33 });
      expect(updated?.gallery).toEqual([]);
      expect(updated?.tags).toEqual([]);

      expect(
        fixture.entities.get({ worldId: world.id, id: created.id }),
      ).toEqual(updated);
    } finally {
      await fixture.close();
    }
  });

  it('valida campos obligatorios, opciones, referencias y descripción', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Crónica de sal' });
      const otherWorld = fixture.worlds.create({ name: 'Otro mundo' });
      const custom = fixture.entityTypes.create({
        worldId: world.id,
        name: 'Héroe',
        icon: 'crown',
        color: 'ochre',
        fields: requiredFields,
      });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      const city = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'city');
      expect(character).toBeDefined();
      expect(city).toBeDefined();
      const cityEntity = fixture.entities.create({
        worldId: world.id,
        typeId: city?.id ?? '',
        name: 'Puerto Sal',
      });
      const otherEntity = fixture.entities.create({
        worldId: otherWorld.id,
        typeId:
          fixture.entityTypes
            .list(otherWorld.id)
            .find((type) => type.key === 'city')?.id ?? '',
        name: 'Ciudad ajena',
      });

      expect(() =>
        fixture.entities.create({
          worldId: world.id,
          typeId: custom.id,
          name: 'Sin título',
        }),
      ).toThrow(EntityInputError);

      expect(() =>
        fixture.entities.create({
          worldId: world.id,
          typeId: custom.id,
          name: 'Rango inválido',
          attributes: { title: 'Alguien', rank: 'rey' },
        }),
      ).toThrow(EntityInputError);

      expect(() =>
        fixture.entities.create({
          worldId: world.id,
          typeId: custom.id,
          name: 'Referencia a otro mundo',
          attributes: { title: 'Alguien', mentor: otherEntity.id },
        }),
      ).toThrow(EntityInputError);

      expect(() =>
        fixture.entities.create({
          worldId: world.id,
          typeId: custom.id,
          name: 'Referencia de otro tipo',
          attributes: { title: 'Alguien', mentor: cityEntity.id },
        }),
      ).toThrow(EntityInputError);

      expect(() =>
        fixture.entities.create({
          worldId: world.id,
          typeId: custom.id,
          name: 'Descripción inválida',
          attributes: { title: 'Alguien' },
          description: {
            type: 'doc',
            content: [
              {
                type: 'heading',
                attrs: { level: 6 },
                content: [{ type: 'text', text: 'No permitido' }],
              },
            ],
          } as unknown as EntityRichTextDocument,
        }),
      ).toThrow(EntityInputError);

      expect(() =>
        fixture.entities.create({
          worldId: world.id,
          typeId: custom.id,
          name: 'Enlace roto',
          attributes: { title: 'Alguien' },
          description: descriptionWithLink(
            '01900000-0000-7000-8000-000000009999',
          ),
        }),
      ).toThrow(EntityInputError);

      expect(() =>
        fixture.entities.create({
          worldId: world.id,
          typeId: custom.id,
          name: 'Enlace a otro mundo',
          attributes: { title: 'Alguien' },
          description: descriptionWithLink(otherEntity.id),
        }),
      ).toThrow(EntityInputError);

      const linked = fixture.entities.create({
        worldId: world.id,
        typeId: custom.id,
        name: 'Enlace válido',
        attributes: { title: 'Alguien' },
        description: descriptionWithLink(cityEntity.id),
      });

      expect(linked.description).toEqual(descriptionWithLink(cityEntity.id));

      const mentor = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mentora',
      });

      const valid = fixture.entities.create({
        worldId: world.id,
        typeId: custom.id,
        name: 'Alguien válido',
        attributes: { title: 'Alguien', rank: 'capitan', mentor: mentor.id },
      });

      expect(valid.attributes).toEqual({
        title: 'Alguien',
        rank: 'capitan',
        mentor: mentor.id,
      });

      // Un tipo con fichas no puede perder un campo ni cambiar su tipo, pero
      // sí puede ajustar etiquetas y añadir campos.
      expect(() =>
        fixture.entityTypes.update({
          worldId: world.id,
          id: custom.id,
          name: custom.name,
          icon: custom.icon,
          color: custom.color,
          fields: requiredFields.filter((field) => field.key !== 'rank'),
        }),
      ).toThrow();

      const adjusted = fixture.entityTypes.update({
        worldId: world.id,
        id: custom.id,
        name: custom.name,
        icon: custom.icon,
        color: custom.color,
        fields: requiredFields.map((field) =>
          field.key === 'title' ? { ...field, label: 'Título heroico' } : field,
        ),
      });

      expect(
        adjusted?.fields.find((field) => field.key === 'title')?.label,
      ).toBe('Título heroico');
    } finally {
      await fixture.close();
    }
  });

  it('aísla fichas, tipos, etiquetas y assets por mundo', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Mundo A' });
      const other = fixture.worlds.create({ name: 'Mundo B' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      const otherType = fixture.entityTypes
        .list(other.id)
        .find((type) => type.key === 'character');
      const customType = fixture.entityTypes.create({
        worldId: world.id,
        name: 'Secreto de A',
        icon: 'shield',
        color: 'danger',
        fields: [],
      });
      const tag = fixture.entities.createTag({
        worldId: world.id,
        name: 'Local',
        color: 'prussian',
      });
      const asset = fixture.insertAsset(world.id);
      const entity = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mara',
        tagIds: [tag.id],
        imageAssetId: asset,
      });

      expect(fixture.entities.list({ worldId: other.id })).toEqual([]);
      expect(
        fixture.entities.get({ worldId: other.id, id: entity.id }),
      ).toBeNull();

      expect(() =>
        fixture.entities.create({
          worldId: other.id,
          typeId: otherType?.id ?? '',
          name: 'Copia',
          tagIds: [tag.id],
        }),
      ).toThrow(EntityInputError);

      expect(() =>
        fixture.entities.create({
          worldId: other.id,
          typeId: otherType?.id ?? '',
          name: 'Copia',
          imageAssetId: asset,
        }),
      ).toThrow(EntityInputError);

      expect(() =>
        fixture.entities.create({
          worldId: other.id,
          typeId: customType.id,
          name: 'Tipo ajeno',
        }),
      ).toThrow(EntityInputError);

      expect(fixture.entities.listTags(other.id)).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('busca y filtra por tipo, etiqueta, favorito y estado', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Filtros' });
      const types = fixture.entityTypes.list(world.id);
      const character = types.find((type) => type.key === 'character');
      const city = types.find((type) => type.key === 'city');
      const tag = fixture.entities.createTag({
        worldId: world.id,
        name: 'Norte',
        color: 'moss',
      });
      const mara = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mara Viento',
        aliases: ['Cartógrafa'],
        summary: 'Sal y tinta',
        description: description('Conoce todos los puertos del norte.'),
        tagIds: [tag.id],
        isFavorite: true,
      });
      fixture.entities.create({
        worldId: world.id,
        typeId: city?.id ?? '',
        name: 'Puerto Sal',
        status: 'archived',
      });

      expect(
        fixture.entities
          .list({ worldId: world.id, filter: { search: 'cartógrafa' } })
          .map((entry) => entry.id),
      ).toEqual([mara.id]);
      expect(
        fixture.entities
          .list({ worldId: world.id, filter: { search: 'puertos' } })
          .map((entry) => entry.id),
      ).toEqual([mara.id]);
      expect(
        fixture.entities.list({
          worldId: world.id,
          filter: { typeId: city?.id ?? '' },
        }),
      ).toHaveLength(1);
      expect(
        fixture.entities.list({
          worldId: world.id,
          filter: { tagId: tag.id },
        }),
      ).toHaveLength(1);
      expect(
        fixture.entities.list({
          worldId: world.id,
          filter: { favorite: true },
        }),
      ).toHaveLength(1);
      expect(
        fixture.entities.list({
          worldId: world.id,
          filter: { status: 'archived' },
        }),
      ).toHaveLength(1);

      const unfavorited = fixture.entities.setFavorite({
        worldId: world.id,
        id: mara.id,
        favorite: false,
      });
      expect(unfavorited?.isFavorite).toBe(false);
      expect(
        fixture.entities.list({
          worldId: world.id,
          filter: { favorite: true },
        }),
      ).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('borra de forma lógica, conserva la clave y bloquea tipos con fichas', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Papelera' });
      const custom = fixture.entityTypes.create({
        worldId: world.id,
        name: 'Reliquia',
        icon: 'gem',
        color: 'danger',
        fields: [],
      });
      const entity = fixture.entities.create({
        worldId: world.id,
        typeId: custom.id,
        name: 'Corona',
      });

      expect(() =>
        fixture.entityTypes.remove({ worldId: world.id, id: custom.id }),
      ).toThrow();

      const removed = fixture.entities.remove({
        worldId: world.id,
        id: entity.id,
      });
      expect(removed).toEqual({ deleted: true });
      expect(
        fixture.entities.get({ worldId: world.id, id: entity.id }),
      ).toBeNull();
      expect(fixture.entities.list({ worldId: world.id })).toEqual([]);

      const duplicate = fixture.entities.create({
        worldId: world.id,
        typeId: custom.id,
        name: 'Corona',
      });
      expect(duplicate.slug).toBe('corona-2');

      fixture.entities.remove({ worldId: world.id, id: duplicate.id });

      // Las fichas en papelera siguen contando: una restauración futura debe
      // encontrar su tipo. La purga definitiva llega con #77.
      expect(() =>
        fixture.entityTypes.remove({ worldId: world.id, id: custom.id }),
      ).toThrow();
    } finally {
      await fixture.close();
    }
  });

  it('duplica una ficha con imagen, galería, etiquetas y favorito sin tocar el original', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Duplicados' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      const tag = fixture.entities.createTag({
        worldId: world.id,
        name: 'Protagonistas',
        color: 'moss',
      });
      const secondTag = fixture.entities.createTag({
        worldId: world.id,
        name: 'Mareas',
        color: 'prussian',
      });
      const mainImage = fixture.insertAsset(world.id, 'Retrato');
      const galleryImage = fixture.insertAsset(world.id, 'Mapa');
      const secondGalleryImage = fixture.insertAsset(world.id, 'Puerto');

      const original = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mara Viento',
        aliases: ['La Cartógrafa'],
        summary: 'Exploradora de las mareas.',
        description: description('Mara dibuja mapas con tinta de sal.'),
        attributes: { age: 32, status: 'alive' },
        imageAssetId: mainImage,
        galleryAssetIds: [galleryImage, secondGalleryImage],
        tagIds: [tag.id, secondTag.id],
        status: 'draft',
        isFavorite: true,
      });

      expect(original.isFavorite).toBe(true);

      const before = fixture.entities.get({
        worldId: world.id,
        id: original.id,
      });
      const listLengthBefore = fixture.entities.list({
        worldId: world.id,
      }).length;

      const copy = fixture.entities.duplicate({
        worldId: world.id,
        id: original.id,
      });

      expect(copy?.id).not.toBe(original.id);
      expect(copy?.name).toBe('Copia de Mara Viento');
      expect(copy?.slug).toBe('copia-de-mara-viento');
      expect(copy?.slug).not.toBe(original.slug);
      expect(copy?.typeId).toBe(original.typeId);
      expect(copy?.typeKey).toBe('character');
      expect(copy?.typeKey).toBe(original.typeKey);
      expect(copy?.aliases).toEqual(original.aliases);
      expect(copy?.summary).toBe(original.summary);
      expect(copy?.description).toEqual(original.description);
      expect(copy?.attributes).toEqual(original.attributes);
      expect(copy?.status).toBe(original.status);
      expect(copy?.status).toBe('draft');
      expect(copy?.imageAssetId).toBe(mainImage);
      expect(copy?.gallery).toEqual(original.gallery);
      // El repositorio ordena las etiquetas por nombre al leerlas, así que
      // la copia coincide con `before` (vía `get`), no con el orden de
      // inserción que devuelve `create` en memoria; el conjunto es el mismo.
      expect(copy?.tags.map((entry) => entry.id)).toEqual(
        before?.tags.map((entry) => entry.id),
      );
      expect(copy?.tags.map((entry) => entry.id).sort()).toEqual(
        original.tags.map((entry) => entry.id).sort(),
      );
      expect(copy?.isFavorite).toBe(false);
      expect(
        fixture.entities.get({ worldId: world.id, id: copy?.id ?? '' }),
      ).toEqual(copy);
      expect(fixture.entities.list({ worldId: world.id })).toHaveLength(
        listLengthBefore + 1,
      );

      const after = fixture.entities.get({
        worldId: world.id,
        id: original.id,
      });

      expect(after).toEqual(before);
      expect(after?.updatedAt).toBe(before?.updatedAt);
    } finally {
      await fixture.close();
    }
  });

  it('duplica una ficha mínima sin recursos', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Duplicado mínimo' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      const original = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Ficha mínima',
      });

      const copy = fixture.entities.duplicate({
        worldId: world.id,
        id: original.id,
      });

      expect(copy?.id).not.toBe(original.id);
      expect(copy?.name).toBe('Copia de Ficha mínima');
      expect(copy?.slug).toBe('copia-de-ficha-minima');
      expect(copy?.typeId).toBe(original.typeId);
      expect(copy?.typeKey).toBe(original.typeKey);
      expect(copy?.aliases).toEqual([]);
      expect(copy?.summary).toBeNull();
      expect(copy?.description).toBeNull();
      expect(copy?.attributes).toEqual(original.attributes);
      expect(copy?.imageAssetId).toBeNull();
      expect(copy?.gallery).toEqual([]);
      expect(copy?.tags).toEqual([]);
      expect(copy?.status).toBe(original.status);
      expect(copy?.isFavorite).toBe(false);
      expect(
        fixture.entities.get({ worldId: world.id, id: copy?.id ?? '' }),
      ).toEqual(copy);
      expect(fixture.entities.list({ worldId: world.id })).toHaveLength(2);
    } finally {
      await fixture.close();
    }
  });

  it('al duplicar dos veces sin nombre genera slugs únicos con sufijo', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Copias repetidas' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      const original = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mara Viento',
      });

      const firstCopy = fixture.entities.duplicate({
        worldId: world.id,
        id: original.id,
      });
      const secondCopy = fixture.entities.duplicate({
        worldId: world.id,
        id: original.id,
      });

      expect(firstCopy?.id).not.toBe(original.id);
      expect(secondCopy?.id).not.toBe(original.id);
      expect(secondCopy?.id).not.toBe(firstCopy?.id);
      expect(firstCopy?.name).toBe('Copia de Mara Viento');
      expect(secondCopy?.name).toBe('Copia de Mara Viento');
      expect(firstCopy?.slug).toBe('copia-de-mara-viento');
      expect(secondCopy?.slug).toBe('copia-de-mara-viento-2');
      expect(firstCopy?.slug).not.toBe(original.slug);
      expect(secondCopy?.slug).not.toBe(original.slug);
      expect(
        fixture.entities.get({
          worldId: world.id,
          id: secondCopy?.id ?? '',
        }),
      ).toEqual(secondCopy);
      expect(fixture.entities.list({ worldId: world.id })).toHaveLength(3);
    } finally {
      await fixture.close();
    }
  });

  it('duplica con nombre explícito y resuelve colisiones de slug', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Nombres explícitos' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      const original = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mara Viento',
      });

      const named = fixture.entities.duplicate({
        worldId: world.id,
        id: original.id,
        name: 'Retrato nuevo',
      });

      expect(named?.id).not.toBe(original.id);
      expect(named?.name).toBe('Retrato nuevo');
      expect(named?.slug).toBe('retrato-nuevo');

      const colliding = fixture.entities.duplicate({
        worldId: world.id,
        id: original.id,
        name: 'Retrato nuevo',
      });

      expect(colliding?.name).toBe('Retrato nuevo');
      expect(colliding?.slug).toBe('retrato-nuevo-2');
      expect(colliding?.slug).not.toBe(named?.slug);

      const listLengthBefore = fixture.entities.list({
        worldId: world.id,
      }).length;

      expect(() =>
        fixture.entities.duplicate({
          worldId: world.id,
          id: original.id,
          name: 'x'.repeat(ENTITY_NAME_MAX_LENGTH + 1),
        }),
      ).toThrow(EntityInputError);
      expect(fixture.entities.list({ worldId: world.id })).toHaveLength(
        listLengthBefore,
      );
    } finally {
      await fixture.close();
    }
  });

  it('no duplica una ficha en la papelera', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Papelera duplicados' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      const original = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Ficha en papelera',
      });

      expect(
        fixture.entities.remove({ worldId: world.id, id: original.id }),
      ).toEqual({ deleted: true });

      const listLengthBefore = fixture.entities.list({
        worldId: world.id,
      }).length;

      expect(
        fixture.entities.duplicate({ worldId: world.id, id: original.id }),
      ).toBeNull();
      expect(fixture.entities.list({ worldId: world.id })).toHaveLength(
        listLengthBefore,
      );
      expect(
        fixture.entities.get({ worldId: world.id, id: original.id }),
      ).toBeNull();
    } finally {
      await fixture.close();
    }
  });

  it('devuelve null al duplicar una ficha inexistente, de otro mundo o en un mundo inexistente', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Mundo origen' });
      const otherWorld = fixture.worlds.create({ name: 'Mundo ajeno' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      const original = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mara Viento',
      });
      const missingId = '01900000-0000-7000-8000-000000009999';

      expect(
        fixture.entities.duplicate({ worldId: world.id, id: missingId }),
      ).toBeNull();
      expect(
        fixture.entities.duplicate({
          worldId: otherWorld.id,
          id: original.id,
        }),
      ).toBeNull();
      expect(
        fixture.entities.duplicate({ worldId: missingId, id: original.id }),
      ).toBeNull();

      expect(fixture.entities.list({ worldId: world.id })).toHaveLength(1);
      expect(fixture.entities.list({ worldId: otherWorld.id })).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('no duplica una ficha de un mundo eliminado', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Mundo efímero' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      const original = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mara Viento',
      });

      expect(fixture.entities.list({ worldId: world.id })).toHaveLength(1);
      expect(fixture.worlds.remove(world.id)).toBe(true);
      expect(fixture.worlds.get(world.id)).toBeNull();

      expect(
        fixture.entities.duplicate({ worldId: world.id, id: original.id }),
      ).toBeNull();
      expect(
        fixture.entities.duplicate({
          worldId: world.id,
          id: original.id,
          name: 'Copia en mundo borrado',
        }),
      ).toBeNull();
      expect(fixture.entities.list({ worldId: world.id })).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('duplica con nombre por defecto recortado cuando el original alcanza el máximo', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Nombre largo' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      const original = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'A'.repeat(ENTITY_NAME_MAX_LENGTH),
      });

      const copy = fixture.entities.duplicate({
        worldId: world.id,
        id: original.id,
      });

      expect(copy?.id).not.toBe(original.id);
      expect(copy?.name.length).toBeLessThanOrEqual(ENTITY_NAME_MAX_LENGTH);
      expect(copy?.name.startsWith('Copia de ')).toBe(true);
      expect(copy?.slug).not.toBe(original.slug);
      expect(copy?.slug?.length).toBeLessThanOrEqual(ENTITY_SLUG_MAX_LENGTH);
      expect(ENTITY_SLUG_PATTERN.test(copy?.slug ?? '')).toBe(true);
      expect(
        fixture.entities.get({ worldId: world.id, id: copy?.id ?? '' }),
      ).toEqual(copy);
    } finally {
      await fixture.close();
    }
  });

  it('duplica sin partir un emoji que queda en el límite del recorte por defecto', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Nombre con emoji' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      // «Copia de » ocupa 9 unidades; tras 110 letras el emoji («😀»,
      // \uD83D\uDE00) empieza en la unidad 119 del nombre por defecto, así
      // que el slice a 120 dejaría solo el surrogate alto \uD83D.
      const original = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: `${'A'.repeat(110)}\uD83D\uDE00BBBB`,
      });

      const copy = fixture.entities.duplicate({
        worldId: world.id,
        id: original.id,
      });

      expect(copy?.id).not.toBe(original.id);
      expect(copy?.name.length).toBeLessThanOrEqual(ENTITY_NAME_MAX_LENGTH);
      expect(copy?.name).toBe(`Copia de ${'A'.repeat(110)}`);
      expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(copy?.name ?? '')).toBe(
        false,
      );
      expect(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(copy?.name ?? '')).toBe(
        false,
      );
      expect(copy?.slug).not.toBe(original.slug);
      expect(
        fixture.entities.get({ worldId: world.id, id: copy?.id ?? '' }),
      ).toEqual(copy);
    } finally {
      await fixture.close();
    }
  });

  it('crea etiquetas de forma idempotente por nombre', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Etiquetas' });
      const first = fixture.entities.createTag({
        worldId: world.id,
        name: '  Mar   Norte ',
        color: 'moss',
      });
      const second = fixture.entities.createTag({
        worldId: world.id,
        name: 'Mar Norte',
        color: 'danger',
      });

      expect(second.id).toBe(first.id);
      expect(second.color).toBe('moss');
      expect(fixture.entities.listTags(world.id)).toHaveLength(1);
    } finally {
      await fixture.close();
    }
  });

  it('persiste secciones y campos propios al editar y los devuelve en el detalle', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Secciones propias' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      // La creación no admite estos datos aunque un cliente los envíe.
      const created = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mara Viento',
        customSections: [customSection('section-0')],
        customFields: [customField('field-0')],
      } as unknown as EntityCreateInput);

      expect(created.customSections).toEqual([]);
      expect(created.customFields).toEqual([]);

      const sections: readonly EntityCustomSection[] = [
        customSection('section-1', '  Rasgos \n\tfísicos ', 'Alta y serena.'),
        { id: 'section-2', title: 'Historia', document: { type: 'doc' } },
      ];
      const fields: readonly EntityCustomField[] = [
        customField('field-1', '\n Origen\t ', '  Puerto Sal\r\nMareas  '),
        customField('field-2', 'Edad', ''),
      ];
      const updated = fixture.entities.update(
        updateInput(world.id, created.id, {
          customSections: sections,
          customFields: fields,
        }),
      );

      expect(updated?.customSections).toEqual([
        {
          id: 'section-1',
          title: 'Rasgos físicos',
          document: description('Alta y serena.'),
        },
        { id: 'section-2', title: 'Historia', document: { type: 'doc' } },
      ]);
      expect(updated?.customFields).toEqual([
        { id: 'field-1', label: 'Origen', value: 'Puerto Sal\nMareas' },
        { id: 'field-2', label: 'Edad', value: '' },
      ]);
      expect(
        fixture.entities.get({ worldId: world.id, id: created.id }),
      ).toEqual(updated);

      // Sin las listas en el payload se conserva lo guardado.
      const kept = fixture.entities.update(updateInput(world.id, created.id));

      expect(kept?.customSections).toEqual(updated?.customSections);
      expect(kept?.customFields).toEqual(updated?.customFields);

      // Un array vacío las borra todas.
      const cleared = fixture.entities.update(
        updateInput(world.id, created.id, {
          customSections: [],
          customFields: [],
        }),
      );

      expect(cleared?.customSections).toEqual([]);
      expect(cleared?.customFields).toEqual([]);

      // Un cambio solo en los datos propios también se persiste.
      const onlyCustom = fixture.entities.update(
        updateInput(world.id, created.id, {
          customSections: [customSection('section-3', 'Nueva')],
        }),
      );

      expect(onlyCustom?.customSections).toEqual([
        customSection('section-3', 'Nueva'),
      ]);

      expect(
        fixture.entities.remove({ worldId: world.id, id: created.id }),
      ).toEqual({ deleted: true });
      expect(
        fixture.entities.update(
          updateInput(world.id, created.id, { customSections: [] }),
        ),
      ).toBeNull();
    } finally {
      await fixture.close();
    }
  });

  it('rechaza secciones y campos propios inválidos sin cambiar lo guardado', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Validación propia' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      const entity = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mara Viento',
      });
      const saved = fixture.entities.update(
        updateInput(world.id, entity.id, {
          customSections: [customSection('section-1')],
          customFields: [customField('field-1')],
        }),
      );
      const missingId = '01900000-0000-7000-8000-000000009999';
      const otherWorld = fixture.worlds.create({ name: 'Otro mundo' });
      const foreign = fixture.entities.create({
        worldId: otherWorld.id,
        typeId:
          fixture.entityTypes
            .list(otherWorld.id)
            .find((type) => type.key === 'character')?.id ?? '',
        name: 'Ficha ajena',
      });
      const invalidDocument = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 6 },
            content: [{ type: 'text', text: 'No permitido' }],
          },
        ],
      } as unknown as EntityRichTextDocument;
      const invalidSections: readonly (readonly EntityCustomSection[])[] = [
        [customSection('section-1'), customSection('section-1')],
        [customSection('section-1', '   ')],
        [
          customSection(
            'section-1',
            'x'.repeat(ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH + 1),
          ),
        ],
        [
          {
            id: 'section-1',
            title: 'Documento inválido',
            document: invalidDocument,
          },
        ],
        [
          {
            id: 'section-1',
            title: 'Enlace roto',
            document: descriptionWithLink(missingId),
          },
        ],
        [
          {
            id: 'section-1',
            title: 'Enlace a otro mundo',
            document: descriptionWithLink(foreign.id),
          },
        ],
        Array.from({ length: ENTITY_CUSTOM_SECTIONS_MAX + 1 }, (_, index) =>
          customSection(`section-${index}`),
        ),
        [{ id: '   ', title: 'Sin id', document: { type: 'doc' } }],
      ];

      for (const sections of invalidSections) {
        expect(() =>
          fixture.entities.update(
            updateInput(world.id, entity.id, { customSections: sections }),
          ),
        ).toThrow(EntityInputError);
      }

      expect(() =>
        fixture.entities.update(
          updateInput(world.id, entity.id, {
            customSections: [
              { id: 'section-1', title: 42, document: { type: 'doc' } },
            ] as unknown as EntityCustomSection[],
          }),
        ),
      ).toThrow(EntityInputError);

      const invalidFields: readonly (readonly EntityCustomField[])[] = [
        [customField('field-1'), customField('field-1')],
        [customField('field-1', '   ')],
        [
          customField(
            'field-1',
            'x'.repeat(ENTITY_CUSTOM_FIELD_LABEL_MAX_LENGTH + 1),
          ),
        ],
        [
          customField(
            'field-1',
            'Origen',
            'x'.repeat(ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH + 1),
          ),
        ],
        Array.from({ length: ENTITY_CUSTOM_FIELDS_MAX + 1 }, (_, index) =>
          customField(`field-${index}`),
        ),
        [{ id: '  ', label: 'Origen', value: '' }],
      ];

      for (const fields of invalidFields) {
        expect(() =>
          fixture.entities.update(
            updateInput(world.id, entity.id, { customFields: fields }),
          ),
        ).toThrow(EntityInputError);
      }

      expect(() =>
        fixture.entities.update(
          updateInput(world.id, entity.id, {
            customFields: [
              { id: 'field-1', label: 'Origen', value: 42 },
            ] as unknown as EntityCustomField[],
          }),
        ),
      ).toThrow(EntityInputError);

      // Nada de lo rechazado se guardó.
      expect(
        fixture.entities.get({ worldId: world.id, id: entity.id }),
      ).toEqual(saved);

      // Los máximos exactos del contrato sí se aceptan.
      const atLimit = fixture.entities.update(
        updateInput(world.id, entity.id, {
          customSections: Array.from(
            { length: ENTITY_CUSTOM_SECTIONS_MAX },
            (_, index) => customSection(`section-${index}`),
          ),
          customFields: Array.from(
            { length: ENTITY_CUSTOM_FIELDS_MAX },
            (_, index) => customField(`field-${index}`),
          ),
        }),
      );

      expect(atLimit?.customSections).toHaveLength(ENTITY_CUSTOM_SECTIONS_MAX);
      expect(atLimit?.customFields).toHaveLength(ENTITY_CUSTOM_FIELDS_MAX);
    } finally {
      await fixture.close();
    }
  });

  it('al duplicar copia secciones y campos propios con identidad nueva', async () => {
    const fixture = await createFixture();

    try {
      const world = fixture.worlds.create({ name: 'Copia propia' });
      const character = fixture.entityTypes
        .list(world.id)
        .find((type) => type.key === 'character');
      expect(character).toBeDefined();

      const original = fixture.entities.create({
        worldId: world.id,
        typeId: character?.id ?? '',
        name: 'Mara Viento',
      });

      fixture.entities.update(
        updateInput(world.id, original.id, {
          customSections: [
            customSection('section-1', 'Historia', 'Texto de historia.'),
            customSection('section-2', 'Rasgos', 'Ojos grises.'),
          ],
          customFields: [
            customField('field-1', 'Origen', 'Puerto Sal'),
            customField('field-2', 'Edad', '32'),
          ],
        }),
      );

      const before = fixture.entities.get({
        worldId: world.id,
        id: original.id,
      });
      const copy = fixture.entities.duplicate({
        worldId: world.id,
        id: original.id,
      });
      const originalSectionIds = new Set(
        before?.customSections?.map((section) => section.id),
      );
      const originalFieldIds = new Set(
        before?.customFields?.map((field) => field.id),
      );

      expect(copy?.id).not.toBe(original.id);
      expect(copy?.customSections).toHaveLength(2);
      expect(copy?.customFields).toHaveLength(2);
      expect(copy?.customSections?.map((section) => section.title)).toEqual(
        before?.customSections?.map((section) => section.title),
      );
      expect(copy?.customSections?.map((section) => section.document)).toEqual(
        before?.customSections?.map((section) => section.document),
      );
      expect(copy?.customFields?.map((field) => field.label)).toEqual(
        before?.customFields?.map((field) => field.label),
      );
      expect(copy?.customFields?.map((field) => field.value)).toEqual(
        before?.customFields?.map((field) => field.value),
      );

      for (const section of copy?.customSections ?? []) {
        expect(originalSectionIds.has(section.id)).toBe(false);
      }

      for (const field of copy?.customFields ?? []) {
        expect(originalFieldIds.has(field.id)).toBe(false);
      }

      expect(
        new Set(copy?.customSections?.map((section) => section.id)).size,
      ).toBe(copy?.customSections?.length);
      expect(new Set(copy?.customFields?.map((field) => field.id)).size).toBe(
        copy?.customFields?.length,
      );
      expect(
        fixture.entities.get({ worldId: world.id, id: original.id }),
      ).toEqual(before);
      expect(
        fixture.entities.get({ worldId: world.id, id: copy?.id ?? '' }),
      ).toEqual(copy);
    } finally {
      await fixture.close();
    }
  });
});
