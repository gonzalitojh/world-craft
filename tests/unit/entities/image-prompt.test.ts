import { describe, expect, it } from 'vitest';

import type {
  EntityRichTextDocument,
  EntityTag,
} from '@/shared/contracts/entities';
import type { EntityTypeSummary } from '@/shared/contracts/entity-types';
import {
  buildImagePrompt,
  MAX_IMAGE_PROMPT_LENGTH,
  type BuildImagePromptInput,
} from '@/shared/entities/image-prompt';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const REFERENCED_ID = '01900000-0000-7000-8000-000000000099';
const SENTINEL_UUID = '01999999-9999-7999-8999-999999999999';

const paragraph = (text: string): EntityRichTextDocument => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

function createEntity(
  overrides: Partial<BuildImagePromptInput['entity']> = {},
): BuildImagePromptInput['entity'] {
  return {
    name: 'Mara',
    typeName: 'Personaje',
    summary: null,
    description: null,
    aliases: [],
    tags: [],
    attributes: {},
    ...overrides,
  };
}

function createTag(name: string, index: number): EntityTag {
  return {
    id: `01900000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
    worldId: WORLD_ID,
    name,
    color: 'moss',
    createdAt: 1_760_000_000_000,
  };
}

function createEntityType(): Pick<EntityTypeSummary, 'name' | 'fields'> {
  return {
    name: 'Personaje',
    fields: [
      {
        key: 'occupation',
        label: 'Ocupación',
        required: false,
        type: 'text',
      },
      { key: 'age', label: 'Edad', required: false, type: 'number' },
      {
        key: 'birthDate',
        label: 'Fecha de nacimiento',
        required: false,
        type: 'date',
      },
      {
        key: 'status',
        label: 'Estado',
        required: false,
        type: 'select',
        options: [{ value: 'navigator', label: 'Navegante' }],
      },
      {
        key: 'mentor',
        label: 'Mentora',
        required: false,
        type: 'reference',
      },
    ],
  };
}

function createCompleteInput(): BuildImagePromptInput {
  return {
    entity: createEntity({
      summary: 'Cartógrafa del Puerto Sal que busca la brújula perdida',
      description: paragraph(
        'Recorre el faro y el mercado del puerto al anochecer.',
      ),
      aliases: ['La Cartógrafa', 'Mara del Norte'],
      tags: [createTag('Norte', 0), createTag('Puerto Sal', 1)],
    }),
    entityType: createEntityType(),
    // El orden a propósito no coincide con el de la plantilla: el prompt
    // debe seguir el orden de los campos del tipo, no el de este objeto.
    fieldValues: {
      mentor: REFERENCED_ID,
      birthDate: '2026-03-15',
      occupation: 'Cartógrafa del puerto',
      status: 'navigator',
      age: 0,
    },
    referenceNames: new Map([[REFERENCED_ID, 'Irene del Faro']]),
  };
}

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

/** High surrogate sin su low surrogate detrás, o low surrogate suelto. */
const ORPHAN_SURROGATE_PATTERN =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('prompt de imagen de una ficha', () => {
  it('compone un prompt legible con solo nombre y tipo, sin secciones vacías', () => {
    const prompt = buildImagePrompt({ entity: createEntity() });

    expect(prompt).toContain('Sujeto: Mara (Personaje)');
    expect(prompt).toContain('Estilo:');
    expect(prompt).not.toContain('Atributos:');
    expect(prompt).not.toContain('Ambiente:');
    expect(prompt.split('\n')).toHaveLength(2);
  });

  it('incluye la ficha completa en orden de plantilla y de secciones', () => {
    const prompt = buildImagePrompt(createCompleteInput());

    expect(prompt).toContain(
      'Sujeto: Mara (Personaje), también conocido como: La Cartógrafa, Mara del Norte',
    );
    expect(prompt).toContain(
      'Cartógrafa del Puerto Sal que busca la brújula perdida',
    );
    expect(prompt).toContain('Ocupación: Cartógrafa del puerto');
    expect(prompt).toContain('Edad: 0');
    expect(prompt).toContain('Fecha de nacimiento: 15/03/2026');
    expect(prompt).toContain('Estado: Navegante');
    expect(prompt).toContain('Mentora: Irene del Faro');
    expect(prompt).toContain('etiquetas: Norte, Puerto Sal');
    expect(prompt).toContain(
      'Ambiente: Recorre el faro y el mercado del puerto al anochecer.',
    );

    expect(prompt).not.toContain('navigator');
    expect(prompt).not.toContain('2026-03-15');
    expect(prompt).not.toContain(REFERENCED_ID);

    const fieldPositions = [
      'Ocupación:',
      'Edad:',
      'Fecha de nacimiento:',
      'Estado:',
      'Mentora:',
    ].map((label) => prompt.indexOf(label));

    expect(fieldPositions.every((position) => position >= 0)).toBe(true);
    expect(fieldPositions).toEqual([...fieldPositions].sort((a, b) => a - b));

    const sectionPositions = [
      'Sujeto:',
      'Atributos:',
      'Ambiente:',
      'Estilo:',
    ].map((section) => prompt.indexOf(section));

    expect(sectionPositions.every((position) => position >= 0)).toBe(true);
    expect(sectionPositions).toEqual(
      [...sectionPositions].sort((a, b) => a - b),
    );
  });

  it('toma el tipo de entityType cuando falta typeName en la ficha', () => {
    const prompt = buildImagePrompt({
      entity: createEntity({ typeName: '' }),
      entityType: createEntityType(),
    });

    expect(prompt).toContain('Sujeto: Mara (Personaje)');
  });

  it('omite los valores vacíos sin dejar separadores huérfanos', () => {
    const summaries: readonly (string | null)[] = [null, '', '   ', '\n\t '];

    for (const summary of summaries) {
      const prompt = buildImagePrompt({
        entity: createEntity({
          summary,
          description: null,
          aliases: [],
          tags: [],
          attributes: {},
        }),
        entityType: createEntityType(),
        fieldValues: {
          occupation: '',
          age: '   ',
          birthDate: ' ',
          status: '',
          mentor: '  ',
        },
      });

      expect(prompt).not.toContain('Atributos:');
      expect(prompt).not.toContain('Ambiente:');
      expect(prompt).not.toContain('Ocupación:');
      expect(prompt).not.toContain(';');
      expect(prompt.split('\n')).toHaveLength(2);
    }

    const blankDescription = buildImagePrompt({
      entity: createEntity({
        summary: '   ',
        description: paragraph('  \n '),
      }),
    });

    expect(blankDescription).not.toContain('Ambiente:');
    expect(blankDescription).not.toContain('Atributos:');
  });

  it('omite una referencia sin resolver y no filtra su identificador', () => {
    const entityType: Pick<EntityTypeSummary, 'name' | 'fields'> = {
      name: 'Personaje',
      fields: [
        {
          key: 'occupation',
          label: 'Ocupación',
          required: false,
          type: 'text',
        },
        {
          key: 'mentor',
          label: 'Mentora',
          required: false,
          type: 'reference',
        },
        {
          key: 'rival',
          label: 'Rival',
          required: false,
          type: 'reference',
        },
        { key: 'bond', label: 'Vínculo', required: false, type: 'text' },
      ],
    };

    const prompt = buildImagePrompt({
      entity: createEntity(),
      entityType,
      fieldValues: {
        occupation: 'Cartógrafa',
        mentor: SENTINEL_UUID,
        rival: SENTINEL_UUID,
        bond: `Vínculo directo wc-entity://${SENTINEL_UUID}`,
      },
      // El centinela no está en el mapa: es una referencia rota.
      referenceNames: new Map([['otra-ficha', 'Otra ficha']]),
    });

    expect(prompt).toContain('Ocupación: Cartógrafa');
    expect(prompt).not.toContain('Mentora:');
    expect(prompt).not.toContain('Rival:');
    expect(prompt).not.toContain(SENTINEL_UUID);
    expect(prompt).not.toContain('wc-entity://');
  });

  it('elimina HTML, URLs y enlaces internos conservando el texto plano', () => {
    const description: EntityRichTextDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Recorre <b>el puerto</b> guiada por https://ejemplo.com/mapa y <script>brújula</script>.',
            },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Llega a ' },
            {
              type: 'text',
              text: 'Puerto Sal',
              marks: [
                {
                  type: 'link',
                  attrs: {
                    href: `wc-entity://${SENTINEL_UUID}`,
                    target: null,
                    rel: null,
                    class: null,
                    title: null,
                  },
                },
              ],
            },
            {
              type: 'text',
              text: ` siguiendo wc-entity://${SENTINEL_UUID}.`,
            },
          ],
        },
      ],
    };

    const prompt = buildImagePrompt({
      entity: createEntity({
        name: '<b>Mara</b> https://ejemplo.com/mara',
        summary: `Cartógrafa <script>del puerto</script> https://ejemplo.com/mara wc-entity://${SENTINEL_UUID}`,
        description,
      }),
    });

    expect(prompt).not.toContain('<');
    expect(prompt).not.toContain('<b>');
    expect(prompt).not.toContain('<script>');
    expect(prompt).not.toContain('http');
    expect(prompt).not.toContain('wc-entity://');
    expect(prompt).not.toContain(SENTINEL_UUID);

    expect(prompt).toContain('Sujeto: Mara (Personaje)');
    expect(prompt).toContain('Cartógrafa del puerto');
    expect(prompt).toContain('el puerto');
    expect(prompt).toContain('brújula');
    expect(prompt).toContain('Puerto Sal');
  });

  it('deduplica alias y etiquetas sin distinguir mayúsculas y omite vacíos', () => {
    const prompt = buildImagePrompt({
      entity: createEntity({
        aliases: [
          'La Cartógrafa',
          'la cartógrafa',
          'LA CARTÓGRAFA',
          '  Mara del Norte  ',
          'mara del norte',
          '   ',
          '',
        ],
        tags: [
          'Este',
          'este',
          'ESTE',
          'La Cartógrafa',
          'la cartógrafa',
          '   ',
          'Puerto Sal',
          'puerto sal',
        ].map((name, index) => createTag(name, index)),
      }),
    });

    expect(prompt).toContain(
      'también conocido como: La Cartógrafa, Mara del Norte',
    );
    expect(prompt).toContain('etiquetas: Este, Puerto Sal');
    expect(occurrences(prompt, 'La Cartógrafa')).toBe(1);
    expect(occurrences(prompt, 'Mara del Norte')).toBe(1);
    expect(occurrences(prompt, 'Este')).toBe(1);
    expect(occurrences(prompt, 'Puerto Sal')).toBe(1);
    expect(prompt).not.toContain(', ,');
    expect(prompt).not.toContain('  ');
  });

  it('es determinista con entradas equivalentes pero objetos nuevos', () => {
    const first = buildImagePrompt(createCompleteInput());
    const second = buildImagePrompt(createCompleteInput());

    expect(second).toBe(first);
  });

  it('recorta los textos muy largos al máximo por defecto y al personalizado conservando el contenido', () => {
    // Camino 1: solo desborda la descripción. Se recorta Ambiente (con
    // elipsis) y se conservan el sujeto, los atributos y Estilo enteros.
    // Un stub tipo «Sujeto: Mara» fallaría longitud, contenido y elipsis.
    const ambienteStart = 'El faro guarda un secreto antiguo';
    const input: BuildImagePromptInput = {
      entity: createEntity({
        description: paragraph(`${ambienteStart} ${'x'.repeat(5000)}`),
      }),
      entityType: createEntityType(),
      fieldValues: { occupation: 'Cartógrafa del puerto', age: 0 },
    };

    const prompt = buildImagePrompt(input);

    expect(prompt.length).toBeLessThanOrEqual(MAX_IMAGE_PROMPT_LENGTH);
    expect(prompt.length).toBeGreaterThan(MAX_IMAGE_PROMPT_LENGTH * 0.9);
    expect(prompt).toContain('Sujeto: Mara (Personaje)');
    expect(prompt).toContain(
      'Atributos: Ocupación: Cartógrafa del puerto; Edad: 0',
    );
    expect(prompt).toContain(`Ambiente: ${ambienteStart}`);
    expect(prompt).toContain('x'.repeat(20));
    expect(prompt).toContain('…');
    expect(prompt).toContain('Estilo:');

    const shortPrompt = buildImagePrompt({ ...input, maxLength: 300 });

    expect(shortPrompt.length).toBeLessThanOrEqual(300);
    expect(shortPrompt.length).toBeGreaterThan(300 * 0.9);
    expect(shortPrompt).toContain('Sujeto: Mara (Personaje)');
    expect(shortPrompt).toContain(
      'Atributos: Ocupación: Cartógrafa del puerto; Edad: 0',
    );
    expect(shortPrompt).toContain(`Ambiente: ${ambienteStart}`);
    expect(shortPrompt).toContain('…');

    // Camino 2: ni recortando Ambiente cabe, porque el campo de texto ya
    // desborda por sí solo; manda el recorte final del conjunto (ese
    // camino no añade elipsis) y aun así conserva el inicio reconocible.
    const longFieldText = 'puerto '.repeat(800);
    const longFieldInput: BuildImagePromptInput = {
      entity: createEntity({ description: paragraph(longFieldText) }),
      entityType: createEntityType(),
      fieldValues: { occupation: longFieldText, age: 0 },
    };

    const finalCutPrompt = buildImagePrompt(longFieldInput);

    expect(finalCutPrompt.length).toBeLessThanOrEqual(MAX_IMAGE_PROMPT_LENGTH);
    expect(finalCutPrompt.length).toBeGreaterThan(
      MAX_IMAGE_PROMPT_LENGTH * 0.9,
    );
    expect(finalCutPrompt).toContain('Sujeto: Mara (Personaje)');
    expect(finalCutPrompt).toContain('Atributos: Ocupación: puerto puerto');

    const finalCutShortPrompt = buildImagePrompt({
      ...longFieldInput,
      maxLength: 300,
    });

    expect(finalCutShortPrompt.length).toBeLessThanOrEqual(300);
    expect(finalCutShortPrompt.length).toBeGreaterThan(300 * 0.9);
    expect(finalCutShortPrompt).toContain(
      'Atributos: Ocupación: puerto puerto',
    );
  });

  it('no parte un emoji al truncar Ambiente si el corte cae dentro de su par sustituto', () => {
    // Camino de truncado de Ambiente: el módulo recorta la descripción a
    // `allowed - 1` unidades, siendo
    // `allowed = maxLength - withoutAmbiente - 1 - 'Ambiente: '.length`.
    // Se calcula el relleno para que ese corte ingenuo caiga justo entre
    // el high y el low surrogate del emoji.
    const maxLength = 300;
    const withoutAmbienteLength = buildImagePrompt({
      entity: createEntity(),
    }).length;
    const allowed = maxLength - withoutAmbienteLength - 1 - 'Ambiente: '.length;
    const prefix = 'Camino al faro ';
    const fillerLength = allowed - 2 - prefix.length;
    const ambienteText = `${prefix}${'x'.repeat(fillerLength)}🧭${'x'.repeat(100)}`;

    expect(fillerLength).toBeGreaterThan(0);

    const emojiIndex = prefix.length + fillerLength;
    const highCode = ambienteText.charCodeAt(emojiIndex);
    const lowCode = ambienteText.charCodeAt(emojiIndex + 1);

    expect(emojiIndex).toBe(allowed - 2);
    expect(highCode).toBeGreaterThanOrEqual(0xd800);
    expect(highCode).toBeLessThanOrEqual(0xdbff);
    expect(lowCode).toBeGreaterThanOrEqual(0xdc00);
    expect(lowCode).toBeLessThanOrEqual(0xdfff);

    // Precondición de la fixture: un corte por unidades ingenuo dejaría
    // el high surrogate como último carácter.
    const naiveCut = ambienteText.slice(0, allowed - 1);

    expect(naiveCut.charCodeAt(naiveCut.length - 1)).toBe(highCode);

    const prompt = buildImagePrompt({
      entity: createEntity({ description: paragraph(ambienteText) }),
      maxLength,
    });

    expect(prompt.length).toBeLessThanOrEqual(maxLength);
    expect(prompt.length).toBeGreaterThan(maxLength * 0.9);
    expect(prompt).toContain('Sujeto: Mara (Personaje)');
    expect(prompt).toContain(`Ambiente: ${prefix}`);
    expect(prompt).toContain('…');
    // Estilo completa ⇒ el recorte fue el de Ambiente, no el final.
    expect(prompt).toContain('sin texto ni marcas de agua');
    expect(prompt).not.toContain('🧭');
    expect(prompt).not.toMatch(ORPHAN_SURROGATE_PATTERN);
  });

  it('conserva acentos, signos, comillas y emoji normalizando los espacios', () => {
    const prompt = buildImagePrompt({
      entity: createEntity({
        name: 'María Ñúñez 🧭',
        summary: '¿Cartógrafa? ¡Sí! — "del Puerto Sal" 🧭✨',
        description: paragraph('¿Brújula?   ¡Perdida!\n\n\t en el    faro.'),
      }),
    });

    expect(prompt).toContain('Sujeto: María Ñúñez 🧭 (Personaje)');
    expect(prompt).toContain('¿Cartógrafa? ¡Sí! — "del Puerto Sal" 🧭✨');
    expect(prompt).toContain('"del Puerto Sal"');
    expect(prompt).toContain('¿Brújula? ¡Perdida! en el faro.');
    expect(prompt).not.toContain('  ');
    expect(prompt).not.toContain('\n\n');
  });

  it('sin plantilla usa la clave como etiqueta desde attributes o fieldValues', () => {
    const fromAttributes = buildImagePrompt({
      entity: createEntity({
        attributes: {
          occupation: 'Cartógrafa del puerto',
          age: 17,
          mentor: REFERENCED_ID,
        },
      }),
      referenceNames: new Map([[REFERENCED_ID, 'Irene del Faro']]),
    });

    expect(fromAttributes).toContain('occupation: Cartógrafa del puerto');
    expect(fromAttributes).toContain('age: 17');
    expect(fromAttributes).toContain('mentor: Irene del Faro');
    expect(fromAttributes).not.toContain(REFERENCED_ID);

    const positions = ['occupation:', 'age:', 'mentor:'].map((label) =>
      fromAttributes.indexOf(label),
    );

    expect(positions).toEqual([...positions].sort((a, b) => a - b));

    const fromFieldValues = buildImagePrompt({
      entity: createEntity({
        attributes: { occupation: 'Texto de attributes' },
      }),
      fieldValues: { occupation: 'Texto de fieldValues', age: 0 },
    });

    expect(fromFieldValues).toContain('occupation: Texto de fieldValues');
    expect(fromFieldValues).toContain('age: 0');
    expect(fromFieldValues).not.toContain('Texto de attributes');
  });

  it('sin plantilla omite los identificadores sin resolver y no los filtra', () => {
    const longHexToken = '0123456789abcdef0123456789abcdef';

    const prompt = buildImagePrompt({
      entity: createEntity({
        attributes: {
          occupation: 'Cartógrafa',
          mentor: SENTINEL_UUID,
          token: longHexToken,
          bond: `Vínculo wc-entity://${SENTINEL_UUID}`,
        },
      }),
      entityType: null,
      referenceNames: new Map(),
    });

    expect(prompt).toContain('occupation: Cartógrafa');
    expect(prompt).toContain('bond: Vínculo');
    expect(prompt).not.toContain('mentor:');
    expect(prompt).not.toContain('token:');
    expect(prompt).not.toContain(SENTINEL_UUID);
    expect(prompt).not.toContain(longHexToken);
    expect(prompt).not.toContain('wc-entity://');
  });
});
