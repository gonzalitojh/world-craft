import { describe, expect, it } from 'vitest';

import {
  ENTITY_TEXT_ALIGNMENTS,
  isEntityCustomField,
  isEntityCustomFieldList,
  isEntityCustomSection,
  isEntityCustomSectionList,
  isEntityDetail,
  isEntityRichTextDocument,
  isEntityTextAlign,
  normalizeEntityCustomFieldLabel,
  normalizeEntityCustomFieldValue,
  normalizeEntityCustomSectionTitle,
  type EntityCustomField,
  type EntityCustomSection,
  type EntityDetail,
} from '@/shared/contracts/entities';

const section: EntityCustomSection = {
  id: 'section-1',
  title: 'Historia',
  document: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Nació en el norte.' }],
      },
    ],
  },
};

const field: EntityCustomField = {
  id: 'field-1',
  label: 'Origen',
  value: 'Línea uno\nLínea dos',
};

function detailWith(extra: Record<string, unknown> = {}): EntityDetail {
  return {
    id: '01900000-0000-7000-8000-000000000003',
    worldId: '01900000-0000-7000-8000-000000000001',
    typeId: '01900000-0000-7000-8000-000000000002',
    typeKey: 'character',
    typeName: 'Personaje',
    typeIcon: 'user-round',
    typeColor: 'moss',
    name: 'Mara',
    slug: 'mara',
    aliases: [],
    summary: null,
    imageAssetId: null,
    isFavorite: false,
    status: 'active',
    tags: [],
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
    description: null,
    attributes: {},
    gallery: [],
    ...extra,
  };
}

describe('contrato de secciones y campos propios', () => {
  it('acepta secciones y campos válidos, incluidos documentos vacíos', () => {
    expect(isEntityCustomSection(section)).toBe(true);
    expect(
      isEntityCustomSection({
        id: 'section-2',
        title: '',
        document: { type: 'doc' },
      }),
    ).toBe(true);
    expect(isEntityCustomField(field)).toBe(true);
    expect(
      isEntityCustomField({ id: 'field-2', label: 'Notas', value: '' }),
    ).toBe(true);
  });

  it('acepta valores con saltos de línea', () => {
    expect(
      isEntityCustomField({
        id: 'field-3',
        label: 'Detalle',
        value: 'Uno\nDos\nTres',
      }),
    ).toBe(true);
  });

  it('rechaza secciones manipuladas', () => {
    expect(isEntityCustomSection(null)).toBe(false);
    expect(isEntityCustomSection({ ...section, id: '' })).toBe(false);
    expect(isEntityCustomSection({ ...section, id: 7 })).toBe(false);
    expect(isEntityCustomSection({ ...section, title: 42 })).toBe(false);
    expect(isEntityCustomSection({ ...section, document: '<p>HTML</p>' })).toBe(
      false,
    );
    expect(
      isEntityCustomSection({ ...section, document: { type: 'paragraph' } }),
    ).toBe(false);
    expect(
      isEntityCustomSection({ id: 'section-4', title: 'Sin documento' }),
    ).toBe(false);
  });

  it('rechaza campos propios manipulados', () => {
    expect(isEntityCustomField(null)).toBe(false);
    expect(isEntityCustomField({ ...field, id: 1 })).toBe(false);
    expect(isEntityCustomField({ ...field, label: null })).toBe(false);
    expect(isEntityCustomField({ ...field, value: ['a', 'b'] })).toBe(false);
  });

  it('valida listas completas y rechaza entradas inválidas', () => {
    expect(isEntityCustomSectionList([])).toBe(true);
    expect(isEntityCustomSectionList([section])).toBe(true);
    expect(isEntityCustomSectionList([section, { id: 'x' }])).toBe(false);
    expect(isEntityCustomSectionList('secciones')).toBe(false);
    expect(isEntityCustomFieldList([])).toBe(true);
    expect(isEntityCustomFieldList([field])).toBe(true);
    expect(isEntityCustomFieldList([field, { ...field, value: 1 }])).toBe(
      false,
    );
    expect(isEntityCustomFieldList(null)).toBe(false);
  });

  it('acepta el detalle sin arrays por compatibilidad', () => {
    expect(isEntityDetail(detailWith({}))).toBe(true);
    expect(
      isEntityDetail(
        detailWith({ customSections: undefined, customFields: undefined }),
      ),
    ).toBe(true);
  });

  it('acepta el detalle con arrays válidos y rechaza formas inválidas', () => {
    expect(
      isEntityDetail(
        detailWith({ customSections: [section], customFields: [field] }),
      ),
    ).toBe(true);
    expect(isEntityDetail(detailWith({ customSections: [] }))).toBe(true);
    expect(
      isEntityDetail(
        detailWith({
          customSections: [{ id: 'section-5', title: 'Rota', document: null }],
        }),
      ),
    ).toBe(false);
    expect(
      isEntityDetail(detailWith({ customFields: [{ id: 'field-5' }] })),
    ).toBe(false);
    expect(isEntityDetail(detailWith({ customSections: null }))).toBe(false);
  });

  it('reutiliza la guarda de documento enriquecido', () => {
    expect(isEntityRichTextDocument({ type: 'doc' })).toBe(true);
    expect(isEntityRichTextDocument({ type: 'doc', content: [] })).toBe(true);
    expect(isEntityRichTextDocument({ type: 'paragraph' })).toBe(false);
    expect(isEntityRichTextDocument('<p>HTML</p>')).toBe(false);
  });

  it('acota las alineaciones de bloque a la lista cerrada', () => {
    expect(ENTITY_TEXT_ALIGNMENTS).toEqual([
      'left',
      'center',
      'right',
      'justify',
    ]);

    for (const value of ENTITY_TEXT_ALIGNMENTS) {
      expect(isEntityTextAlign(value)).toBe(true);
    }

    expect(isEntityTextAlign('middle')).toBe(false);
    expect(isEntityTextAlign('')).toBe(false);
    expect(isEntityTextAlign(null)).toBe(false);
    expect(isEntityTextAlign(undefined)).toBe(false);
  });

  it('normaliza títulos y etiquetas a una sola línea', () => {
    expect(normalizeEntityCustomSectionTitle('  Rasgos \n\tfísicos  ')).toBe(
      'Rasgos físicos',
    );
    expect(normalizeEntityCustomFieldLabel('\n Origen\t ')).toBe('Origen');
    expect(normalizeEntityCustomSectionTitle('   ')).toBe('');
  });

  it('normaliza el valor conservando los saltos de línea internos', () => {
    expect(normalizeEntityCustomFieldValue('  Uno\r\nDos\rTres  ')).toBe(
      'Uno\nDos\nTres',
    );
    expect(normalizeEntityCustomFieldValue('Uno\n\nDos')).toBe('Uno\n\nDos');
    expect(normalizeEntityCustomFieldValue(' \r\n ')).toBe('');
  });
});
