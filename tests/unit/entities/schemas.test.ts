import { describe, expect, it } from 'vitest';

import {
  assetsImportPayloadSchema,
  assetsListPayloadSchema,
} from '@/main/ipc/schemas/assets';
import {
  entitiesListPayloadSchema,
  entityCreatePayloadSchema,
  entityDuplicatePayloadSchema,
  entityUpdatePayloadSchema,
  tagCreatePayloadSchema,
} from '@/main/ipc/schemas/entities';
import {
  ENTITY_CUSTOM_FIELDS_MAX,
  ENTITY_CUSTOM_FIELD_LABEL_MAX_LENGTH,
  ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH,
  ENTITY_CUSTOM_SECTIONS_MAX,
  ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH,
  ENTITY_NAME_MAX_LENGTH,
} from '@/shared/contracts/entities';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const TYPE_ID = '01900000-0000-7000-8000-000000000002';
const ENTITY_ID = '01900000-0000-7000-8000-000000000003';
const TAG_ID = '01900000-0000-7000-8000-000000000004';

const SECTION_DOCUMENT = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [{ type: 'text', text: 'Sección' }],
    },
  ],
};

function updatePayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    worldId: WORLD_ID,
    id: ENTITY_ID,
    name: 'Mara',
    aliases: ['La Cartógrafa'],
    summary: 'Resumen',
    description: SECTION_DOCUMENT,
    attributes: { age: 32 },
    imageAssetId: null,
    galleryAssetIds: [],
    tagIds: [TAG_ID],
    status: 'active',
    ...overrides,
  };
}

function customSection(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'section-1',
    title: 'Historia',
    document: SECTION_DOCUMENT,
    ...overrides,
  };
}

function customField(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { id: 'field-1', label: 'Origen', value: 'Valle', ...overrides };
}

describe('esquemas IPC de fichas, etiquetas y assets', () => {
  it('acepta una lista con filtros válidos y rechaza propiedades extra', () => {
    expect(
      entitiesListPayloadSchema.safeParse({
        worldId: WORLD_ID,
        filter: {
          typeId: TYPE_ID,
          tagId: TAG_ID,
          favorite: true,
          status: 'draft',
          search: 'mara',
          limit: 20,
        },
      }).success,
    ).toBe(true);

    expect(
      entitiesListPayloadSchema.safeParse({
        worldId: WORLD_ID,
        filter: { status: 'inventado' },
      }).success,
    ).toBe(false);
    expect(
      entitiesListPayloadSchema.safeParse({
        worldId: WORLD_ID,
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      entitiesListPayloadSchema.safeParse({ worldId: 'no-es-uuid' }).success,
    ).toBe(false);
  });

  it('valida la creación de una ficha y su descripción', () => {
    const description = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Texto' }],
        },
      ],
    };

    expect(
      entityCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        typeId: TYPE_ID,
        name: 'Mara',
        aliases: ['La Cartógrafa'],
        summary: 'Resumen',
        description,
        attributes: { age: 32, title: 'Capitana' },
        imageAssetId: null,
        galleryAssetIds: [],
        tagIds: [TAG_ID],
        status: 'active',
        isFavorite: true,
      }).success,
    ).toBe(true);

    expect(
      entityCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        typeId: TYPE_ID,
        name: 'Mara',
        description: '<p>HTML</p>',
      }).success,
    ).toBe(false);

    expect(
      entityCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        typeId: TYPE_ID,
        name: 'Mara',
        attributes: { age: Number.NaN },
      }).success,
    ).toBe(false);

    expect(
      entityCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        typeId: TYPE_ID,
        name: 'Mara',
        isFavorite: 'sí',
      }).success,
    ).toBe(false);

    expect(
      entityUpdatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: ENTITY_ID,
        name: 'Mara',
        typeId: TYPE_ID,
      }).success,
    ).toBe(false);
  });

  it('acepta secciones y campos propios en la actualización de una ficha', () => {
    expect(entityUpdatePayloadSchema.safeParse(updatePayload()).success).toBe(
      true,
    );

    expect(
      entityUpdatePayloadSchema.safeParse(
        updatePayload({ customSections: [], customFields: [] }),
      ).success,
    ).toBe(true);

    const mixed = entityUpdatePayloadSchema.safeParse(
      updatePayload({
        customSections: [
          customSection({ id: ' section-1 ' }),
          customSection({
            id: 'section-2',
            title: '  Relaciones  ',
            document: { type: 'doc', content: [] },
          }),
        ],
        customFields: [
          customField({ id: ' field-1 ' }),
          customField({
            id: 'field-2',
            label: '  Notas ',
            value: 'Línea 1\r\nLínea 2',
          }),
        ],
      }),
    );

    expect(mixed.success).toBe(true);

    if (!mixed.success) {
      throw new Error(`Payload válido rechazado: ${mixed.error.message}`);
    }

    expect(mixed.data.customSections).toEqual([
      { id: 'section-1', title: 'Historia', document: SECTION_DOCUMENT },
      {
        id: 'section-2',
        title: 'Relaciones',
        document: { type: 'doc', content: [] },
      },
    ]);
    expect(mixed.data.customFields).toEqual([
      { id: 'field-1', label: 'Origen', value: 'Valle' },
      { id: 'field-2', label: 'Notas', value: 'Línea 1\nLínea 2' },
    ]);
  });

  it('acepta exactamente los límites máximos de secciones y campos propios', () => {
    expect(
      entityUpdatePayloadSchema.safeParse(
        updatePayload({
          customSections: Array.from(
            { length: ENTITY_CUSTOM_SECTIONS_MAX },
            (_, index) =>
              customSection({
                id: `section-${index}`,
                title: 'x'.repeat(ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH),
              }),
          ),
          customFields: Array.from(
            { length: ENTITY_CUSTOM_FIELDS_MAX },
            (_, index) =>
              customField({
                id: `field-${index}`,
                label: 'x'.repeat(ENTITY_CUSTOM_FIELD_LABEL_MAX_LENGTH),
                value: 'x'.repeat(ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH),
              }),
          ),
        }),
      ).success,
    ).toBe(true);
  });

  it('no acepta secciones ni campos propios al crear una ficha', () => {
    expect(
      entityCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        typeId: TYPE_ID,
        name: 'Mara',
        customSections: [customSection()],
      }).success,
    ).toBe(false);

    expect(
      entityCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        typeId: TYPE_ID,
        name: 'Mara',
        customFields: [customField()],
      }).success,
    ).toBe(false);
  });

  it('rechaza secciones y campos propios fuera de los límites', () => {
    const invalidPayloads = [
      // IDs repetidos.
      updatePayload({ customSections: [customSection(), customSection()] }),
      updatePayload({ customFields: [customField(), customField()] }),
      // Colisión solo tras recortar.
      updatePayload({
        customSections: [
          customSection({ id: 'section-1' }),
          customSection({ id: ' section-1 ' }),
        ],
      }),
      updatePayload({
        customFields: [
          customField({ id: 'field-1' }),
          customField({ id: ' field-1 ' }),
        ],
      }),
      // ID vacío o solo espacios.
      updatePayload({ customSections: [customSection({ id: '' })] }),
      updatePayload({ customFields: [customField({ id: '   ' })] }),
      // Título vacío, solo espacios o demasiado largo.
      updatePayload({ customSections: [customSection({ title: '' })] }),
      updatePayload({ customSections: [customSection({ title: '   ' })] }),
      updatePayload({
        customSections: [
          customSection({
            title: 'x'.repeat(ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH + 1),
          }),
        ],
      }),
      // Label vacía o demasiado larga y value demasiado largo.
      updatePayload({ customFields: [customField({ label: '   ' })] }),
      updatePayload({
        customFields: [
          customField({
            label: 'x'.repeat(ENTITY_CUSTOM_FIELD_LABEL_MAX_LENGTH + 1),
          }),
        ],
      }),
      updatePayload({
        customFields: [
          customField({
            value: 'x'.repeat(ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH + 1),
          }),
        ],
      }),
      // Un elemento válido y otro inválido en la misma lista.
      updatePayload({
        customSections: [customSection(), customSection({ id: '' })],
      }),
      updatePayload({
        customFields: [customField(), customField({ label: '   ' })],
      }),
      // Demasiadas entradas.
      updatePayload({
        customSections: Array.from(
          { length: ENTITY_CUSTOM_SECTIONS_MAX + 1 },
          (_, index) => customSection({ id: `section-${index}` }),
        ),
      }),
      updatePayload({
        customFields: Array.from(
          { length: ENTITY_CUSTOM_FIELDS_MAX + 1 },
          (_, index) => customField({ id: `field-${index}` }),
        ),
      }),
    ];

    for (const payload of invalidPayloads) {
      expect(entityUpdatePayloadSchema.safeParse(payload).success).toBe(false);
    }
  });

  it('rechaza documentos de sección malformados y propiedades extra', () => {
    const invalidPayloads = [
      updatePayload({
        customSections: [customSection({ document: { type: 'paragraph' } })],
      }),
      updatePayload({
        customSections: [
          customSection({
            document: { type: 'doc', content: [{ type: 'image' }] },
          }),
        ],
      }),
      updatePayload({
        customSections: [customSection({ document: '<p>HTML</p>' })],
      }),
      updatePayload({ customSections: [customSection({ extra: true })] }),
      updatePayload({ customFields: [customField({ extra: true })] }),
    ];

    for (const payload of invalidPayloads) {
      expect(entityUpdatePayloadSchema.safeParse(payload).success).toBe(false);
    }
  });

  it('valida el duplicado de una ficha con y sin nombre explícito', () => {
    expect(
      entityDuplicatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: ENTITY_ID,
      }).success,
    ).toBe(true);

    expect(
      entityDuplicatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: ENTITY_ID,
        name: 'Mara (copia)',
      }).success,
    ).toBe(true);

    expect(
      entityDuplicatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: ENTITY_ID,
        name: 'x'.repeat(ENTITY_NAME_MAX_LENGTH),
      }).success,
    ).toBe(true);

    expect(
      entityDuplicatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: ENTITY_ID,
        name: 'Mara (copia)',
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      entityDuplicatePayloadSchema.safeParse({
        id: ENTITY_ID,
      }).success,
    ).toBe(false);
    expect(
      entityDuplicatePayloadSchema.safeParse({
        worldId: WORLD_ID,
      }).success,
    ).toBe(false);
    expect(
      entityDuplicatePayloadSchema.safeParse({
        worldId: 'no-es-uuid',
        id: ENTITY_ID,
      }).success,
    ).toBe(false);
    expect(
      entityDuplicatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: 'no-es-uuid',
      }).success,
    ).toBe(false);
    expect(
      entityDuplicatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: ENTITY_ID,
        name: '',
      }).success,
    ).toBe(false);
    expect(
      entityDuplicatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: ENTITY_ID,
        name: '   ',
      }).success,
    ).toBe(false);
    expect(
      entityDuplicatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        id: ENTITY_ID,
        name: 'x'.repeat(ENTITY_NAME_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
  });

  it('valida etiquetas y assets', () => {
    expect(
      tagCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        name: 'Norte',
        color: 'ochre',
      }).success,
    ).toBe(true);
    expect(
      tagCreatePayloadSchema.safeParse({
        worldId: WORLD_ID,
        name: 'Norte',
        color: 'verde',
      }).success,
    ).toBe(false);
    expect(
      assetsListPayloadSchema.safeParse({ worldId: WORLD_ID }).success,
    ).toBe(true);
    expect(
      assetsImportPayloadSchema.safeParse({
        worldId: WORLD_ID,
        alt: 'Retrato',
      }).success,
    ).toBe(true);
    expect(
      assetsImportPayloadSchema.safeParse({
        worldId: WORLD_ID,
        path: 'C:\\secreto.png',
      }).success,
    ).toBe(false);
  });
});
