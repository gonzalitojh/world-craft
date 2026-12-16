import { describe, expect, it } from 'vitest';

import {
  ENTITY_FIELD_SECTION_MAX_LENGTH,
  isEntityFieldDefinition,
  isEntityTypeSummary,
  type EntityTypeSummary,
} from '@/shared/contracts/entity-types';

const textField = {
  key: 'name',
  label: 'Nombre',
  type: 'text',
  required: true,
} as const;

function summaryWith(fields: readonly unknown[]): EntityTypeSummary {
  return {
    id: '01900000-0000-7000-8000-000000000001',
    worldId: null,
    key: 'character',
    name: 'Personaje',
    icon: 'user-round',
    color: 'moss',
    isSystem: true,
    fields: fields as EntityTypeSummary['fields'],
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
  };
}

describe('guarda de contrato de campos de entidad', () => {
  it('acepta un campo sin section y con section explícita', () => {
    expect(isEntityFieldDefinition(textField)).toBe(true);
    expect(
      isEntityFieldDefinition({ ...textField, section: 'Rasgos físicos' }),
    ).toBe(true);
    expect(isEntityFieldDefinition({ ...textField, section: undefined })).toBe(
      true,
    );
  });

  it('acepta section en los demás tipos de campo', () => {
    expect(
      isEntityFieldDefinition({
        key: 'age',
        label: 'Edad',
        section: 'Historia',
        type: 'number',
        required: false,
      }),
    ).toBe(true);
    expect(
      isEntityFieldDefinition({
        key: 'birth',
        label: 'Nacimiento',
        section: 'Historia',
        type: 'date',
        required: false,
      }),
    ).toBe(true);
    expect(
      isEntityFieldDefinition({
        key: 'status',
        label: 'Estado',
        section: 'Historia',
        type: 'select',
        required: false,
        options: [{ value: 'alive', label: 'Vivo' }],
      }),
    ).toBe(true);
    expect(
      isEntityFieldDefinition({
        key: 'mentor',
        label: 'Mentor',
        section: 'Historia',
        type: 'reference',
        required: false,
      }),
    ).toBe(true);
  });

  it('rechaza section no textual', () => {
    expect(isEntityFieldDefinition({ ...textField, section: 42 })).toBe(false);
    expect(isEntityFieldDefinition({ ...textField, section: null })).toBe(
      false,
    );
    expect(isEntityFieldDefinition({ ...textField, section: true })).toBe(
      false,
    );
  });

  it('no impone la longitud máxima de section (eso es responsabilidad de Zod)', () => {
    // La guarda solo comprueba la forma, igual que con label/key: una
    // section más larga que el máximo sigue siendo un string válido aquí.
    // El límite ENTITY_FIELD_SECTION_MAX_LENGTH lo impone el esquema Zod.
    expect(
      isEntityFieldDefinition({
        ...textField,
        section: 'x'.repeat(ENTITY_FIELD_SECTION_MAX_LENGTH + 1),
      }),
    ).toBe(true);
  });

  it('acepta resúmenes con y sin section y rechaza section no textual', () => {
    expect(isEntityTypeSummary(summaryWith([textField]))).toBe(true);
    expect(
      isEntityTypeSummary(
        summaryWith([{ ...textField, section: 'Rasgos físicos' }]),
      ),
    ).toBe(true);
    expect(
      isEntityTypeSummary(summaryWith([{ ...textField, section: 42 }])),
    ).toBe(false);
  });
});
