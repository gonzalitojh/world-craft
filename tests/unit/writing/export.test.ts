import { describe, expect, it } from 'vitest';

import type {
  EntityRichTextDocument,
  EntityRichTextMark,
  EntityRichTextNode,
} from '@/shared/contracts/entities';
import type { WritingExportFormat } from '@/shared/contracts/writing';
import {
  exportWritingBook,
  exportWritingBookMarkdown,
  exportWritingBookText,
  serializeWritingDocumentMarkdown,
  serializeWritingDocumentText,
} from '@/shared/writing/export';
import type {
  WritingExportBook,
  WritingExportChapter,
  WritingExportOptions,
} from '@/shared/writing/export';

const ENTITY_ID = '01900000-0000-7000-8000-000000000001';

function doc(...content: EntityRichTextNode[]): EntityRichTextDocument {
  return { type: 'doc', content };
}

function paragraph(...content: EntityRichTextNode[]): EntityRichTextNode {
  return { type: 'paragraph', content };
}

function listItem(...content: EntityRichTextNode[]): EntityRichTextNode {
  return { type: 'listItem', content };
}

function text(
  value: string,
  marks?: readonly EntityRichTextMark[],
): EntityRichTextNode {
  return marks === undefined
    ? { type: 'text', text: value }
    : { type: 'text', text: value, marks };
}

function paragraphDocument(value: string): EntityRichTextDocument {
  return doc(paragraph(text(value)));
}

const mixedDocument: EntityRichTextDocument = doc(
  {
    type: 'heading',
    attrs: { level: 2 },
    content: [text('Título')],
  },
  paragraph(
    text('Texto '),
    text('fuerte', [{ type: 'bold' }]),
    text(' y '),
    text('cursiva', [{ type: 'italic' }]),
  ),
  {
    type: 'bulletList',
    content: [listItem(paragraph(text('Elemento')))],
  },
  {
    type: 'orderedList',
    attrs: { start: 3 },
    content: [
      listItem(paragraph(text('Uno'))),
      listItem(paragraph(text('Dos'))),
    ],
  },
  {
    type: 'blockquote',
    content: [paragraph(text('Cita uno')), paragraph(text('Cita dos'))],
  },
  paragraph(text('Antes'), { type: 'hardBreak' }, text('Después')),
);

describe('serialización Markdown de un documento', () => {
  it('serializa párrafos y omite los vacíos', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc(paragraph(text('Uno')), paragraph(), paragraph(text('Dos'))),
      ),
    ).toBe('Uno\n\nDos');

    expect(
      serializeWritingDocumentMarkdown(
        doc(paragraph(text('Hola '), text('mundo'))),
      ),
    ).toBe('Hola mundo');
  });

  it('serializa títulos del nivel 1 al 3', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc(
          { type: 'heading', attrs: { level: 1 }, content: [text('Uno')] },
          { type: 'heading', attrs: { level: 2 }, content: [text('Dos')] },
          { type: 'heading', attrs: { level: 3 }, content: [text('Tres')] },
        ),
      ),
    ).toBe('# Uno\n\n## Dos\n\n### Tres');
  });

  it('cae en nivel 1 cuando level falta o no es válido', () => {
    const cases: ReadonlyArray<readonly [EntityRichTextNode, string]> = [
      [{ type: 'heading', content: [text('Sin nivel')] }, '# Sin nivel'],
      [
        { type: 'heading', attrs: { level: 0 }, content: [text('Cero')] },
        '# Cero',
      ],
      [
        { type: 'heading', attrs: { level: 7 }, content: [text('Siete')] },
        '# Siete',
      ],
      [
        { type: 'heading', attrs: { level: 2.5 }, content: [text('Medio')] },
        '# Medio',
      ],
      [
        { type: 'heading', attrs: { level: '2' }, content: [text('Cadena')] },
        '# Cadena',
      ],
    ];

    for (const [node, expected] of cases) {
      expect(serializeWritingDocumentMarkdown(doc(node))).toBe(expected);
    }
  });

  it('serializa listas con viñetas y numeradas', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc({
          type: 'bulletList',
          content: [
            listItem(paragraph(text('Uno'))),
            listItem(paragraph(text('Dos'))),
          ],
        }),
      ),
    ).toBe('- Uno\n- Dos');

    expect(
      serializeWritingDocumentMarkdown(
        doc({
          type: 'orderedList',
          attrs: { start: 3 },
          content: [
            listItem(paragraph(text('Tres'))),
            listItem(paragraph(text('Cuatro'))),
          ],
        }),
      ),
    ).toBe('3. Tres\n4. Cuatro');

    expect(
      serializeWritingDocumentMarkdown(
        doc({
          type: 'orderedList',
          content: [listItem(paragraph(text('Uno')))],
        }),
      ),
    ).toBe('1. Uno');
  });

  it('cita cada línea de un blockquote', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc({
          type: 'blockquote',
          content: [paragraph(text('Uno')), paragraph(text('Dos'))],
        }),
      ),
    ).toBe('> Uno\n>\n> Dos');
  });

  it('envuelve las marcas de negrita y cursiva', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc(
          paragraph(
            text('negrita', [{ type: 'bold' }]),
            text(' '),
            text('cursiva', [{ type: 'italic' }]),
            text(' '),
            text('ambas', [{ type: 'bold' }, { type: 'italic' }]),
          ),
        ),
      ),
    ).toBe('**negrita** *cursiva* ***ambas***');
  });

  it('escapa antes de aplicar las marcas', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc(paragraph(text('*x*', [{ type: 'bold' }]))),
      ),
    ).toBe('**\\*x\\***');
  });

  it('deja los espacios de los bordes fuera de la marca', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc(paragraph(text(' hola ', [{ type: 'bold' }]), text('fin'))),
      ),
    ).toBe(' **hola** fin');

    // Al final del bloque el espacio final se recorta, como en todo párrafo.
    expect(
      serializeWritingDocumentMarkdown(
        doc(paragraph(text(' hola ', [{ type: 'bold' }]))),
      ),
    ).toBe(' **hola**');
  });

  it('conserva solo el texto de un enlace interno', () => {
    const markdown = serializeWritingDocumentMarkdown(
      doc(
        paragraph(
          text('Mara', [
            { type: 'link', attrs: { href: `wc-entity://${ENTITY_ID}` } },
          ]),
        ),
      ),
    );

    expect(markdown).toBe('Mara');
    expect(markdown).not.toContain('wc-entity');
    expect(markdown).not.toContain(ENTITY_ID);
  });

  it('serializa un separador como ---', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc(
          paragraph(text('Uno')),
          { type: 'horizontalRule' },
          paragraph(text('Dos')),
        ),
      ),
    ).toBe('Uno\n\n---\n\nDos');
  });

  it('recorre nodos desconocidos por su contenido o su texto', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc({
          type: 'mention',
          attrs: { entityId: ENTITY_ID },
          content: [text('Mara')],
        }),
      ),
    ).toBe('Mara');

    expect(
      serializeWritingDocumentMarkdown(
        doc({
          type: 'mention',
          attrs: { entityId: ENTITY_ID },
          content: [text('a'), text('b')],
        }),
      ),
    ).toBe('ab');

    expect(
      serializeWritingDocumentMarkdown(
        doc({ type: 'legacyText', text: 'Heredado' }),
      ),
    ).toBe('Heredado');

    expect(
      serializeWritingDocumentMarkdown(
        doc({ type: 'mention', attrs: { entityId: ENTITY_ID } }),
      ),
    ).toBe('');
  });

  it('devuelve cadena vacía sin contenido visible', () => {
    expect(serializeWritingDocumentMarkdown(null)).toBe('');
    expect(serializeWritingDocumentMarkdown({ type: 'doc' })).toBe('');
    expect(
      serializeWritingDocumentMarkdown(doc(paragraph(), { type: 'hardBreak' })),
    ).toBe('');
  });

  it('no termina con salto de línea', () => {
    const markdown = serializeWritingDocumentMarkdown(
      doc(paragraph(text('Antes'), { type: 'hardBreak' })),
    );

    expect(markdown).toBe('Antes');
    expect(markdown.endsWith('\n')).toBe(false);
  });

  it('escapa un abridor de bloque tras un hardBreak', () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['# después', 'Antes  \n\\# después'],
      ['- después', 'Antes  \n\\- después'],
      ['1. después', 'Antes  \n1\\. después'],
    ];

    for (const [value, expected] of cases) {
      expect(
        serializeWritingDocumentMarkdown(
          doc(paragraph(text('Antes'), { type: 'hardBreak' }, text(value))),
        ),
      ).toBe(expected);
    }
  });
});

describe('serialización de texto plano de un documento', () => {
  it('usa viñetas y respeta el inicio de la lista numerada', () => {
    expect(
      serializeWritingDocumentText(
        doc({
          type: 'bulletList',
          content: [
            listItem(paragraph(text('Uno'))),
            listItem(paragraph(text('Dos'))),
          ],
        }),
      ),
    ).toBe('• Uno\n• Dos');

    expect(
      serializeWritingDocumentText(
        doc({
          type: 'orderedList',
          attrs: { start: 3 },
          content: [
            listItem(paragraph(text('Tres'))),
            listItem(paragraph(text('Cuatro'))),
          ],
        }),
      ),
    ).toBe('3. Tres\n4. Cuatro');
  });

  it('aplana las citas y los saltos de línea', () => {
    expect(
      serializeWritingDocumentText(
        doc(
          {
            type: 'blockquote',
            content: [paragraph(text('Cita uno')), paragraph(text('Cita dos'))],
          },
          paragraph(text('Antes'), { type: 'hardBreak' }, text('Después')),
        ),
      ),
    ).toBe('Cita uno\n\nCita dos\n\nAntes\nDespués');
  });

  it('no escapa caracteres ni aplica marcas', () => {
    expect(
      serializeWritingDocumentText(
        doc(
          paragraph(
            text('*sin* _escapado_'),
            text(' [igual]'),
            text(' fuerte', [{ type: 'bold' }]),
          ),
        ),
      ),
    ).toBe('*sin* _escapado_ [igual] fuerte');
  });

  it('omite títulos vacíos y párrafos sin texto', () => {
    expect(
      serializeWritingDocumentText(
        doc(
          { type: 'heading', attrs: { level: 2 } },
          paragraph(text('Uno')),
          paragraph(),
        ),
      ),
    ).toBe('Uno');
  });

  it('devuelve cadena vacía para un documento nulo o sin contenido', () => {
    expect(serializeWritingDocumentText(null)).toBe('');
    expect(serializeWritingDocumentText({ type: 'doc' })).toBe('');
    expect(serializeWritingDocumentText(doc(paragraph()))).toBe('');
  });
});

describe('serialización del mismo documento en ambos formatos', () => {
  it('convierte el documento a Markdown y a texto', () => {
    const markdown = serializeWritingDocumentMarkdown(mixedDocument);
    const plain = serializeWritingDocumentText(mixedDocument);

    expect(markdown).toBe(
      '## Título\n\nTexto **fuerte** y *cursiva*\n\n- Elemento\n\n3. Uno\n4. Dos\n\n> Cita uno\n>\n> Cita dos\n\nAntes  \nDespués',
    );
    expect(plain).toBe(
      'Título\n\nTexto fuerte y cursiva\n\n• Elemento\n\n3. Uno\n4. Dos\n\nCita uno\n\nCita dos\n\nAntes\nDespués',
    );
    expect(markdown.endsWith('\n')).toBe(false);
    expect(plain.endsWith('\n')).toBe(false);
  });

  it('indenta las listas anidadas en ambos formatos', () => {
    const document = doc({
      type: 'bulletList',
      content: [
        listItem(paragraph(text('Padre')), {
          type: 'bulletList',
          content: [listItem(paragraph(text('Hija')))],
        }),
      ],
    });

    expect(serializeWritingDocumentMarkdown(document)).toBe(
      '- Padre\n\n  - Hija',
    );
    expect(serializeWritingDocumentText(document)).toBe('• Padre\n\n  • Hija');
  });
});

describe('escapado de Markdown', () => {
  it('escapa los caracteres inline reservados', () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['*', '\\*'],
      ['_', '\\_'],
      ['[', '\\['],
      [']', '\\]'],
      ['<', '\\<'],
      ['`', '\\`'],
      ['\\', '\\\\'],
    ];

    for (const [input, expected] of cases) {
      expect(serializeWritingDocumentMarkdown(paragraphDocument(input))).toBe(
        expected,
      );
    }
  });

  it('escapa los abridores de bloque solo al inicio de línea', () => {
    const document = doc(
      paragraph(
        text('# Título\n> Cita\n- Guion\n+ Más\n= Igual\n1. Uno\n1) Dos\n~~~'),
      ),
      paragraph(text('Mitad # > - + = 1. ~ fin')),
    );

    expect(serializeWritingDocumentMarkdown(document)).toBe(
      '\\# Título\n\\> Cita\n\\- Guion\n\\+ Más\n\\= Igual\n1\\. Uno\n1\\) Dos\n\\~~~\n\nMitad # > - + = 1. ~ fin',
    );
  });

  it('escapa cada línea de un mismo nodo text', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc(paragraph(text('# Uno\n> Dos\n1. Tres'))),
      ),
    ).toBe('\\# Uno\n\\> Dos\n1\\. Tres');
  });

  it('no escapa un número que no abre lista', () => {
    expect(
      serializeWritingDocumentMarkdown(paragraphDocument('1.5 de nota')),
    ).toBe('1.5 de nota');
  });
});

describe('exportación de un libro', () => {
  const book: WritingExportBook = {
    title: 'Trilogía del umbral',
    description: 'La guerra del norte.',
  };
  const chapters: readonly WritingExportChapter[] = [
    {
      title: 'El regreso',
      summary: 'Segundo movimiento.',
      orderIndex: 1,
      document: null,
    },
    {
      title: 'La partida',
      summary: 'Primer movimiento.',
      orderIndex: 0,
      document: paragraphDocument('La nieve cubría el paso.'),
    },
  ];
  const chaptersWithGaps: readonly WritingExportChapter[] = [
    { title: 'Notas', orderIndex: 0, document: null },
    {
      title: 'Idea',
      summary: 'Solo resumen.',
      orderIndex: 1,
      document: null,
    },
    {
      title: 'Escena',
      orderIndex: 2,
      document: paragraphDocument('Cuerpo.'),
    },
  ];
  const omitEmpty: WritingExportOptions = { omitEmptyChapters: true };

  it('compone la cabecera y ordena los capítulos por orderIndex', () => {
    const markdown = exportWritingBookMarkdown(book, chapters);

    expect(markdown).toBe(
      '# Trilogía del umbral\n\nLa guerra del norte.\n\n## 1. La partida\n\n*Primer movimiento.*\n\nLa nieve cubría el paso.\n\n## 2. El regreso\n\n*Segundo movimiento.*',
    );
    expect(markdown.endsWith('\n')).toBe(false);
  });

  it('numera y aplana los resúmenes en texto plano', () => {
    expect(exportWritingBookText(book, chapters)).toBe(
      'Trilogía del umbral\n\nLa guerra del norte.\n\n1. La partida\n\nPrimer movimiento.\n\nLa nieve cubría el paso.\n\n2. El regreso\n\nSegundo movimiento.',
    );
  });

  it('conserva título y resumen de un capítulo sin documento', () => {
    expect(
      exportWritingBookMarkdown(book, [
        {
          title: 'Hueco',
          summary: 'Sin cuerpo.',
          orderIndex: 0,
          document: null,
        },
      ]),
    ).toBe(
      '# Trilogía del umbral\n\nLa guerra del norte.\n\n## 1. Hueco\n\n*Sin cuerpo.*',
    );
  });

  it('escapa los títulos del libro y del capítulo en Markdown', () => {
    const specialBook: WritingExportBook = { title: 'Trilogía *del* umbral' };
    const specialChapter: WritingExportChapter = {
      title: 'El <umbral>',
      orderIndex: 0,
      document: null,
    };

    expect(exportWritingBookMarkdown(specialBook, [specialChapter])).toBe(
      '# Trilogía \\*del\\* umbral\n\n## 1. El \\<umbral>',
    );
    expect(exportWritingBookText(specialBook, [specialChapter])).toBe(
      'Trilogía *del* umbral\n\n1. El <umbral>',
    );
  });

  it('omite capítulos vacíos solo con omitEmptyChapters', () => {
    expect(
      exportWritingBookMarkdown({ title: 'Libro' }, chaptersWithGaps),
    ).toBe(
      '# Libro\n\n## 1. Notas\n\n## 2. Idea\n\n*Solo resumen.*\n\n## 3. Escena\n\nCuerpo.',
    );
    expect(
      exportWritingBookMarkdown(
        { title: 'Libro' },
        chaptersWithGaps,
        omitEmpty,
      ),
    ).toBe(
      '# Libro\n\n## 1. Idea\n\n*Solo resumen.*\n\n## 2. Escena\n\nCuerpo.',
    );
  });

  it('omite capítulos vacíos también en texto plano', () => {
    expect(exportWritingBookText({ title: 'Libro' }, chaptersWithGaps)).toBe(
      'Libro\n\n1. Notas\n\n2. Idea\n\nSolo resumen.\n\n3. Escena\n\nCuerpo.',
    );
    expect(
      exportWritingBookText({ title: 'Libro' }, chaptersWithGaps, omitEmpty),
    ).toBe('Libro\n\n1. Idea\n\nSolo resumen.\n\n2. Escena\n\nCuerpo.');
  });

  it('devuelve cadena vacía para un libro vacío', () => {
    expect(exportWritingBookMarkdown({ title: '' }, [])).toBe('');
    expect(exportWritingBookText({ title: '   ' }, [])).toBe('');
  });

  it('despacha el formato pedido y cae en texto con uno desconocido', () => {
    expect(exportWritingBook(book, chapters, 'markdown')).toBe(
      exportWritingBookMarkdown(book, chapters),
    );
    expect(exportWritingBook(book, chapters, 'text')).toBe(
      exportWritingBookText(book, chapters),
    );

    const unknown = 'pdf' as unknown as WritingExportFormat;

    expect(() => exportWritingBook(book, chapters, unknown)).not.toThrow();
    expect(exportWritingBook(book, chapters, unknown)).toBe(
      exportWritingBookText(book, chapters),
    );
  });

  it('mantiene el orden de entrada con orderIndex empatados', () => {
    const tied: readonly WritingExportChapter[] = [
      { title: 'Primero', orderIndex: 0, document: null },
      { title: 'Segundo', orderIndex: 0, document: null },
    ];

    expect(exportWritingBookMarkdown({ title: '' }, tied)).toBe(
      '## 1. Primero\n\n## 2. Segundo',
    );
  });
});

describe('documentos heredados o inválidos', () => {
  it('tolera contenido que no es una lista de nodos', () => {
    const documents = [
      { type: 'doc', content: 'no-array' },
      { type: 'doc', content: [null, 'x', 42] },
    ] as unknown as EntityRichTextDocument[];

    for (const document of documents) {
      expect(serializeWritingDocumentMarkdown(document)).toBe('');
      expect(serializeWritingDocumentText(document)).toBe('');
    }
  });

  it('recorre los nodos válidos que acompañan a los inválidos', () => {
    const document = {
      type: 'doc',
      content: [null, paragraph(text('Válido')), 42],
    } as unknown as EntityRichTextDocument;

    expect(serializeWritingDocumentMarkdown(document)).toBe('Válido');
    expect(serializeWritingDocumentText(document)).toBe('Válido');
  });

  it('omite nodos sin texto ni contenido', () => {
    const document = doc(
      { type: 'text' },
      { type: 'mention', attrs: { entityId: ENTITY_ID } },
      paragraph({ type: 'text' }),
    );

    expect(serializeWritingDocumentMarkdown(document)).toBe('');
    expect(serializeWritingDocumentText(document)).toBe('');
  });
});

describe('exportación sin identificadores internos', () => {
  it('conserva enlaces internos y menciones solo por su texto', () => {
    const document = doc(
      paragraph(
        text('Mara', [
          { type: 'link', attrs: { href: `wc-entity://${ENTITY_ID}` } },
        ]),
        text(' habla con '),
        {
          type: 'mention',
          attrs: { entityId: ENTITY_ID },
          content: [text('el Guía')],
        },
      ),
    );

    const markdown = serializeWritingDocumentMarkdown(document);
    const plain = serializeWritingDocumentText(document);

    expect(markdown).toBe('Mara habla con el Guía');
    expect(plain).toBe('Mara habla con el Guía');
    expect(markdown).not.toContain(ENTITY_ID);
    expect(markdown).not.toContain('wc-entity');
    expect(markdown).not.toContain('entityId');
    expect(plain).not.toContain(ENTITY_ID);
    expect(plain).not.toContain('entityId');
  });
});
