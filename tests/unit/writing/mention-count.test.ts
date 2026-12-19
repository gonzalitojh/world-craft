import { describe, expect, it } from 'vitest';

import { countMentions } from '@/renderer/writing/mention-count';
import {
  ENTITY_LINK_PREFIX,
  type EntityRichTextDocument,
  type EntityRichTextNode,
} from '@/shared/contracts/entities';

const PUERTO_ID = '01900000-0000-7000-8000-000000000003';
const FARO_ID = '01900000-0000-7000-8000-000000000004';

function href(entityId: string): string {
  return `${ENTITY_LINK_PREFIX}${entityId}`;
}

function mention(entityId: string, name = 'Ficha'): EntityRichTextNode {
  return {
    type: 'text',
    text: name,
    marks: [{ type: 'link', attrs: { href: href(entityId) } }],
  };
}

function text(value: string): EntityRichTextNode {
  return { type: 'text', text: value };
}

function paragraph(...content: EntityRichTextNode[]): EntityRichTextNode {
  return { type: 'paragraph', content };
}

function document(...content: EntityRichTextNode[]): EntityRichTextDocument {
  return { type: 'doc', content };
}

describe('recuento de menciones', () => {
  it('devuelve un resumen vacío para un documento nulo o sin contenido', () => {
    const empty = { total: 0, unique: 0, invalid: 0 };

    expect(countMentions(null)).toEqual(empty);
    expect(countMentions(undefined)).toEqual(empty);
    expect(countMentions({ type: 'doc' })).toEqual(empty);
    expect(countMentions(document(paragraph(text('Sin enlaces'))))).toEqual(
      empty,
    );
  });

  it('cuenta una mención como una ficha única', () => {
    expect(
      countMentions(document(paragraph(text('Nació en '), mention(PUERTO_ID)))),
    ).toEqual({ total: 1, unique: 1, invalid: 0 });
  });

  it('cuenta cada repetición pero una sola ficha por id', () => {
    const summary = countMentions(
      document(
        paragraph(mention(PUERTO_ID), text(' y '), mention(PUERTO_ID)),
        paragraph(mention(PUERTO_ID)),
      ),
    );

    expect(summary).toEqual({ total: 3, unique: 1, invalid: 0 });
  });

  it('separa las fichas distintas referenciadas', () => {
    const summary = countMentions(
      document(
        paragraph(
          mention(PUERTO_ID),
          text(' con '),
          mention(FARO_ID),
          text(' y de nuevo '),
          mention(PUERTO_ID),
        ),
      ),
    );

    expect(summary).toEqual({ total: 3, unique: 2, invalid: 0 });
  });

  it('cuenta un enlace inválido como mención y lo marca aparte', () => {
    const summary = countMentions(
      document(
        paragraph(
          mention(PUERTO_ID),
          text(' '),
          {
            type: 'text',
            text: 'Roto',
            marks: [{ type: 'link', attrs: { href: href('no-es-un-id') } }],
          },
          text(' '),
          {
            type: 'text',
            text: 'Vacío',
            marks: [{ type: 'link', attrs: { href: ENTITY_LINK_PREFIX } }],
          },
        ),
      ),
    );

    expect(summary).toEqual({ total: 3, unique: 1, invalid: 2 });
  });

  it('ignora los enlaces externos y otras marcas', () => {
    const summary = countMentions(
      document(
        paragraph(
          {
            type: 'text',
            text: 'Web',
            marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
          },
          text(' '),
          {
            type: 'text',
            text: 'Cursiva',
            marks: [{ type: 'italic' }],
          },
        ),
      ),
    );

    expect(summary).toEqual({ total: 0, unique: 0, invalid: 0 });
  });

  it('recorre el contenido anidado', () => {
    const summary = countMentions(
      document(paragraph(text('Antes')), {
        type: 'blockquote',
        content: [
          paragraph(mention(PUERTO_ID)),
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [paragraph(mention(FARO_ID))],
              },
            ],
          },
        ],
      }),
    );

    expect(summary).toEqual({ total: 2, unique: 2, invalid: 0 });
  });

  it('cuenta como una sola mención los nodos contiguos del mismo enlace', () => {
    const summary = countMentions(
      document(
        paragraph(
          {
            type: 'text',
            text: 'Puerto ',
            marks: [{ type: 'link', attrs: { href: href(PUERTO_ID) } }],
          },
          {
            type: 'text',
            text: 'Sal',
            marks: [
              { type: 'link', attrs: { href: href(PUERTO_ID) } },
              { type: 'bold' },
            ],
          },
          text(' y '),
          mention(PUERTO_ID),
        ),
      ),
    );

    expect(summary).toEqual({ total: 2, unique: 1, invalid: 0 });
  });
});
