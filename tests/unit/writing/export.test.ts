import { describe, expect, it } from 'vitest';

import type {
  EntityRichTextDocument,
  EntityRichTextMark,
  EntityRichTextNode,
} from '@/shared/contracts/entities';
import type { WritingExportFormat } from '@/shared/contracts/writing';
import type { WritingPaperSize } from '@/shared/writing/paper';
import {
  WRITING_EXPORT_EXTENSIONS,
  WRITING_EXPORT_PACKAGE_FORMATS,
  WRITING_PDF_MARGINS_DEFAULT,
  WRITING_PDF_MARGIN_MAX_MM,
  WRITING_PDF_MARGIN_MIN_MM,
  WRITING_SCENE_MARKER_DEFAULT,
  WRITING_SCENE_MARKER_MAX_LENGTH,
  buildWritingExportPackage,
  exportWritingBook,
  exportWritingBookMarkdown,
  exportWritingBookText,
  isWritingExportPackageFormat,
  isWritingPdfMarginMm,
  isWritingPdfMargins,
  isWritingSceneMarker,
  normalizeWritingSceneMarker,
  normalizeWritingPdfExportOptions,
  normalizeWritingPdfMargins,
  parseWritingExportPackage,
  serializeWritingDocumentMarkdown,
  serializeWritingDocumentOoxml,
  serializeWritingDocumentText,
  serializeWritingDocumentXhtml,
  serializeWritingExportPackage,
  writingPdfPageCss,
} from '@/shared/writing/export';
import type {
  WritingExportBook,
  WritingExportChapter,
  WritingExportOptions,
  WritingExportPackage,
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

function sceneSeparatorXhtml(markerHtml: string): string {
  const line = '<span class="scene-separator-line" aria-hidden="true"></span>';

  return `<div role="separator" aria-label="Separador de escena" class="scene-separator">${line}<span class="scene-separator-marker">${markerHtml}</span>${line}</div>`;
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

  it('serializa un separador de escena como bloque propio', () => {
    expect(serializeWritingDocumentMarkdown(doc(paragraph(text('⁂'))))).toBe(
      '---\n\n⁂',
    );
    expect(serializeWritingDocumentMarkdown(doc(paragraph(text(' ⁂ '))))).toBe(
      '---\n\n⁂',
    );
  });

  it('no confunde un separador de escena con texto adicional, varias partes ni marcas', () => {
    expect(
      serializeWritingDocumentMarkdown(doc(paragraph(text('⁂ extra')))),
    ).toBe('⁂ extra');
    expect(
      serializeWritingDocumentMarkdown(doc(paragraph(text('⁂'), text('⁂')))),
    ).toBe('⁂⁂');
    expect(
      serializeWritingDocumentMarkdown(
        doc(paragraph(text('⁂', [{ type: 'bold' }]))),
      ),
    ).toBe('**⁂**');
  });

  it('mantiene dos separadores de escena consecutivos entre el texto', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc(
          paragraph(text('Uno')),
          paragraph(text('⁂')),
          paragraph(text('⁂')),
          paragraph(text('Dos')),
        ),
      ),
    ).toBe('Uno\n\n---\n\n⁂\n\n---\n\n⁂\n\nDos');
  });

  it('cita un separador de escena dentro de un blockquote', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc({ type: 'blockquote', content: [paragraph(text('⁂'))] }),
      ),
    ).toBe('> ---\n>\n> ⁂');
  });

  it('usa y escapa el marcador configurado', () => {
    expect(
      serializeWritingDocumentMarkdown(doc(paragraph(text('⁂'))), {
        sceneMarker: '* * *',
      }),
    ).toBe('---\n\n\\* \\* \\*');

    // Un marcador que abre bloque se escapa al inicio de su línea.
    expect(
      serializeWritingDocumentMarkdown(doc(paragraph(text('⁂'))), {
        sceneMarker: '#',
      }),
    ).toBe('---\n\n\\#');
  });

  it('omite un nodo text sin text en lugar de tratarlo como separador', () => {
    expect(
      serializeWritingDocumentMarkdown(
        doc({ type: 'paragraph', content: [{ type: 'text' }] }),
      ),
    ).toBe('');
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

  it('serializa un separador de escena como bloque propio', () => {
    const expected = `${'-'.repeat(18)} ⁂ ${'-'.repeat(18)}`;

    expect(serializeWritingDocumentText(doc(paragraph(text('⁂'))))).toBe(
      expected,
    );
    expect(serializeWritingDocumentText(doc(paragraph(text(' ⁂ '))))).toBe(
      expected,
    );
  });

  it('usa el marcador configurado', () => {
    expect(
      serializeWritingDocumentText(doc(paragraph(text('⁂'))), {
        sceneMarker: '***',
      }),
    ).toBe(`${'-'.repeat(17)} *** ${'-'.repeat(17)}`);
  });

  it('no confunde un separador de escena con texto adicional ni con varias partes', () => {
    expect(serializeWritingDocumentText(doc(paragraph(text('⁂ extra'))))).toBe(
      '⁂ extra',
    );
    expect(
      serializeWritingDocumentText(doc(paragraph(text('⁂'), text('⁂')))),
    ).toBe('⁂⁂');
  });

  it('mantiene dos separadores de escena consecutivos entre el texto', () => {
    expect(
      serializeWritingDocumentText(
        doc(
          paragraph(text('Uno')),
          paragraph(text('⁂')),
          paragraph(text('⁂')),
          paragraph(text('Dos')),
        ),
      ),
    ).toBe(
      `Uno\n\n${'-'.repeat(18)} ⁂ ${'-'.repeat(18)}\n\n${'-'.repeat(18)} ⁂ ${'-'.repeat(18)}\n\nDos`,
    );
  });

  it('aplana un separador de escena dentro de un blockquote', () => {
    expect(
      serializeWritingDocumentText(
        doc({ type: 'blockquote', content: [paragraph(text('⁂'))] }),
      ),
    ).toBe(`${'-'.repeat(18)} ⁂ ${'-'.repeat(18)}`);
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

describe('marcador del separador de escena', () => {
  it('admite el marcador por defecto y cadenas acotadas sin controles ni HTML', () => {
    expect(WRITING_SCENE_MARKER_DEFAULT).toBe('⁂');
    expect(isWritingSceneMarker('⁂')).toBe(true);
    expect(isWritingSceneMarker('* * *')).toBe(true);
    expect(
      isWritingSceneMarker('x'.repeat(WRITING_SCENE_MARKER_MAX_LENGTH)),
    ).toBe(true);
    expect(
      isWritingSceneMarker('x'.repeat(WRITING_SCENE_MARKER_MAX_LENGTH + 1)),
    ).toBe(false);
    expect(isWritingSceneMarker('')).toBe(false);
    expect(isWritingSceneMarker('<b>')).toBe(false);
    expect(isWritingSceneMarker('a\nb')).toBe(false);
    expect(isWritingSceneMarker(undefined)).toBe(false);
  });

  it('normaliza recortando espacios y cayendo en el marcador por defecto', () => {
    expect(normalizeWritingSceneMarker('  ***  ')).toBe('***');
    expect(normalizeWritingSceneMarker(undefined)).toBe(
      WRITING_SCENE_MARKER_DEFAULT,
    );
    expect(normalizeWritingSceneMarker('   ')).toBe(
      WRITING_SCENE_MARKER_DEFAULT,
    );
    expect(
      normalizeWritingSceneMarker(
        'x'.repeat(WRITING_SCENE_MARKER_MAX_LENGTH + 1),
      ),
    ).toBe(WRITING_SCENE_MARKER_DEFAULT);
    expect(normalizeWritingSceneMarker('<b>')).toBe(
      WRITING_SCENE_MARKER_DEFAULT,
    );
    expect(normalizeWritingSceneMarker('a\u0000b')).toBe(
      WRITING_SCENE_MARKER_DEFAULT,
    );
    expect(normalizeWritingSceneMarker(42)).toBe(WRITING_SCENE_MARKER_DEFAULT);
  });

  it('aplica el marcador a Markdown, texto y manifiesto', () => {
    const chapters: readonly WritingExportChapter[] = [
      {
        title: 'Uno',
        orderIndex: 0,
        document: doc(paragraph(text('⁂'))),
      },
    ];
    const options: WritingExportOptions = { sceneMarker: '✳' };

    expect(exportWritingBookMarkdown({ title: '' }, chapters, options)).toBe(
      '## 1. Uno\n\n---\n\n✳',
    );
    expect(exportWritingBookText({ title: '' }, chapters, options)).toContain(
      '✳',
    );
    expect(
      JSON.parse(exportWritingBook({ title: '' }, chapters, 'epub', options)),
    ).toMatchObject({ sceneMarker: '✳' });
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

    const unknown = 'odt' as unknown as WritingExportFormat;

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

describe('extensiones y formatos de paquete', () => {
  it('asocia cada formato con su extensión canónica', () => {
    expect(WRITING_EXPORT_EXTENSIONS).toEqual({
      markdown: 'md',
      text: 'txt',
      docx: 'docx',
      epub: 'epub',
      pdf: 'pdf',
    });
    expect(Object.isFrozen(WRITING_EXPORT_EXTENSIONS)).toBe(true);
  });

  it('marca solo docx y epub como formatos de paquete', () => {
    expect(WRITING_EXPORT_PACKAGE_FORMATS).toEqual(['docx', 'epub']);

    for (const format of WRITING_EXPORT_PACKAGE_FORMATS) {
      expect(isWritingExportPackageFormat(format)).toBe(true);
    }

    expect(isWritingExportPackageFormat('markdown')).toBe(false);
    expect(isWritingExportPackageFormat('text')).toBe(false);
    expect(isWritingExportPackageFormat('pdf')).toBe(false);
    expect(isWritingExportPackageFormat(undefined)).toBe(false);
    expect(isWritingExportPackageFormat(42)).toBe(false);
  });
});

describe('opciones de exportación PDF', () => {
  it('normaliza cada tamaño de papel compartido y cae en A4', () => {
    for (const paperSize of ['a4', 'a5', 'letter'] as const) {
      expect(normalizeWritingPdfExportOptions({ paperSize }).paperSize).toBe(
        paperSize,
      );
    }

    expect(
      normalizeWritingPdfExportOptions({
        paperSize: 'folio' as unknown as WritingPaperSize,
      }).paperSize,
    ).toBe('a4');
    expect(normalizeWritingPdfExportOptions().paperSize).toBe('a4');
    expect(normalizeWritingPdfExportOptions(null).paperSize).toBe('a4');
  });

  it('valida y recorta los márgenes entre el mínimo y el máximo', () => {
    expect(isWritingPdfMarginMm(WRITING_PDF_MARGIN_MIN_MM)).toBe(true);
    expect(isWritingPdfMarginMm(WRITING_PDF_MARGIN_MAX_MM)).toBe(true);
    expect(isWritingPdfMarginMm(WRITING_PDF_MARGIN_MAX_MM + 1)).toBe(false);
    expect(isWritingPdfMarginMm(WRITING_PDF_MARGIN_MIN_MM - 1)).toBe(false);
    expect(isWritingPdfMarginMm(Number.NaN)).toBe(false);
    expect(isWritingPdfMarginMm('10')).toBe(false);

    expect(
      isWritingPdfMargins({
        topMm: 10,
        rightMm: 10,
        bottomMm: 10,
        leftMm: 10,
      }),
    ).toBe(true);
    expect(isWritingPdfMargins({ topMm: 10 })).toBe(false);
    expect(isWritingPdfMargins(undefined)).toBe(false);

    expect(
      normalizeWritingPdfMargins({
        topMm: -5,
        rightMm: 999,
        bottomMm: 12.5,
        leftMm: 'x',
      }),
    ).toEqual({ topMm: 0, rightMm: 50, bottomMm: 12.5, leftMm: 20 });
    expect(normalizeWritingPdfMargins(undefined)).toEqual(
      WRITING_PDF_MARGINS_DEFAULT,
    );
  });

  it('activa títulos y saltos de capítulo por defecto y respeta el false explícito', () => {
    const defaults = normalizeWritingPdfExportOptions();

    expect(defaults.includeChapterTitles).toBe(true);
    expect(defaults.pageBreakBetweenChapters).toBe(true);

    const disabled = normalizeWritingPdfExportOptions({
      includeChapterTitles: false,
      pageBreakBetweenChapters: false,
    });

    expect(disabled.includeChapterTitles).toBe(false);
    expect(disabled.pageBreakBetweenChapters).toBe(false);

    const invalid = normalizeWritingPdfExportOptions({
      includeChapterTitles: 'sí' as unknown as boolean,
    });

    expect(invalid.includeChapterTitles).toBe(true);
  });

  it('compone la regla @page con el tamaño de papel y los márgenes', () => {
    expect(writingPdfPageCss()).toBe(
      '@page { size: 210mm 297mm; margin: 20mm 20mm 20mm 20mm; }',
    );
    expect(
      writingPdfPageCss({
        paperSize: 'a5',
        marginsMm: { topMm: 10, rightMm: 12, bottomMm: 14, leftMm: 16 },
      }),
    ).toBe('@page { size: 148mm 210mm; margin: 10mm 12mm 14mm 16mm; }');
    expect(writingPdfPageCss({ paperSize: 'letter' })).toBe(
      '@page { size: 215.9mm 279.4mm; margin: 20mm 20mm 20mm 20mm; }',
    );
  });
});

describe('manifiesto de exportación', () => {
  const book: WritingExportBook = {
    title: '  Trilogía del umbral  ',
    description: '  La guerra del norte.  ',
  };
  const chapters: readonly WritingExportChapter[] = [
    {
      title: '  El regreso  ',
      summary: '  Segundo movimiento.  ',
      orderIndex: 1,
      document: null,
    },
    {
      title: 'La partida',
      summary: '',
      orderIndex: 0,
      document: paragraphDocument('La nieve cubría el paso.'),
    },
  ];

  it('ordena por orderIndex y recorta título, descripción y resumen', () => {
    expect(buildWritingExportPackage(book, chapters)).toEqual({
      title: 'Trilogía del umbral',
      description: 'La guerra del norte.',
      chapters: [
        {
          title: 'La partida',
          document: paragraphDocument('La nieve cubría el paso.'),
        },
        {
          title: 'El regreso',
          summary: 'Segundo movimiento.',
          document: null,
        },
      ],
    });
  });

  it('omite las cadenas opcionales vacías', () => {
    expect(
      buildWritingExportPackage({ title: 'Libro', description: '   ' }, [
        { title: 'Uno', summary: '   ', orderIndex: 0, document: null },
      ]),
    ).toEqual({
      title: 'Libro',
      chapters: [{ title: 'Uno', document: null }],
    });
  });

  it('transporta el marcador de escena configurado y omite el de por defecto', () => {
    expect(
      buildWritingExportPackage({ title: 'Libro' }, [], { sceneMarker: '***' }),
    ).toMatchObject({ sceneMarker: '***' });
    expect(
      buildWritingExportPackage({ title: 'Libro' }, []),
    ).not.toHaveProperty('sceneMarker');
    expect(
      buildWritingExportPackage({ title: 'Libro' }, [], { sceneMarker: '⁂' }),
    ).not.toHaveProperty('sceneMarker');
  });

  it('aplica omitEmptyChapters con el criterio de la exportación de texto', () => {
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

    expect(
      buildWritingExportPackage({ title: 'Libro' }, chaptersWithGaps, {
        omitEmptyChapters: true,
      }).chapters,
    ).toEqual([
      { title: 'Idea', summary: 'Solo resumen.', document: null },
      { title: 'Escena', document: paragraphDocument('Cuerpo.') },
    ]);
  });

  it('conserva el documento tal cual llega', () => {
    const document = mixedDocument;

    expect(
      buildWritingExportPackage({ title: 'Libro' }, [
        { title: 'Capítulo', orderIndex: 0, document },
      ]).chapters[0]?.document,
    ).toBe(document);
  });
});

describe('lectura de un manifiesto exportado', () => {
  const manifest: WritingExportPackage = {
    title: 'Trilogía',
    description: 'La guerra.',
    chapters: [
      {
        title: 'Uno',
        summary: 'Resumen.',
        document: paragraphDocument('Texto.'),
      },
      { title: 'Dos', document: null },
    ],
  };
  const json = JSON.stringify(manifest);
  const bytes = new TextEncoder().encode(json);

  it('hace ida y vuelta desde cadena y desde bytes', () => {
    expect(parseWritingExportPackage(json)).toEqual(manifest);
    expect(parseWritingExportPackage(bytes)).toEqual(manifest);
  });

  it('acepta un BOM inicial en cadena y en bytes', () => {
    expect(parseWritingExportPackage(`\uFEFF${json}`)).toEqual(manifest);
    expect(
      parseWritingExportPackage(new TextEncoder().encode(`\uFEFF${json}`)),
    ).toEqual(manifest);
  });

  it('normaliza espacios y descarta opcionales vacíos', () => {
    expect(
      parseWritingExportPackage(
        JSON.stringify({
          title: '  Libro  ',
          description: '   ',
          chapters: [{ title: '  Uno  ', summary: '  ', document: null }],
        }),
      ),
    ).toEqual({
      title: 'Libro',
      chapters: [{ title: 'Uno', document: null }],
    });
  });

  it('hace ida y vuelta el marcador de escena y rechaza uno inválido', () => {
    const withMarker: WritingExportPackage = { ...manifest, sceneMarker: '✳' };

    expect(parseWritingExportPackage(JSON.stringify(withMarker))).toEqual(
      withMarker,
    );

    for (const sceneMarker of [
      '',
      '<b>',
      'x'.repeat(WRITING_SCENE_MARKER_MAX_LENGTH + 1),
      42,
      null,
    ]) {
      expect(
        parseWritingExportPackage(JSON.stringify({ ...manifest, sceneMarker })),
      ).toBeNull();
    }
  });

  it('rechaza JSON inválido o una raíz que no es objeto', () => {
    for (const value of ['', '{', '[]', 'null', '42', '"texto"']) {
      expect(parseWritingExportPackage(value)).toBeNull();
    }
  });

  it('rechaza claves desconocidas en el manifiesto y en un capítulo', () => {
    expect(
      parseWritingExportPackage(JSON.stringify({ ...manifest, extra: true })),
    ).toBeNull();
    expect(
      parseWritingExportPackage(
        JSON.stringify({
          title: 'Libro',
          chapters: [{ title: 'Uno', document: null, extra: true }],
        }),
      ),
    ).toBeNull();
  });

  it('rechaza tipos incorrectos', () => {
    const invalid: readonly unknown[] = [
      {},
      { title: 1, chapters: [] },
      { title: 'Libro' },
      { title: 'Libro', description: 1, chapters: [] },
      { title: 'Libro', chapters: {} },
      { title: 'Libro', chapters: [null] },
      { title: 'Libro', chapters: [{ title: 'Uno' }] },
      { title: 'Libro', chapters: [{ title: 1, document: null }] },
      {
        title: 'Libro',
        chapters: [{ title: 'Uno', summary: 1, document: null }],
      },
      {
        title: 'Libro',
        chapters: [{ title: 'Uno', document: { type: 'paragraph' } }],
      },
      { title: 'Libro', chapters: [{ title: 'Uno', document: 'doc' }] },
    ];

    for (const value of invalid) {
      expect(parseWritingExportPackage(JSON.stringify(value))).toBeNull();
    }
  });

  it('rechaza textos por encima del contrato', () => {
    const invalid: readonly unknown[] = [
      { title: 'x'.repeat(161), chapters: [] },
      { title: 'Libro', description: 'x'.repeat(281), chapters: [] },
      {
        title: 'Libro',
        chapters: [{ title: 'Uno', summary: 'x'.repeat(281), document: null }],
      },
      {
        title: 'Libro',
        chapters: [{ title: 'x'.repeat(161), document: null }],
      },
    ];

    for (const value of invalid) {
      expect(parseWritingExportPackage(JSON.stringify(value))).toBeNull();
    }
  });

  it('acepta el máximo de capítulos y rechaza uno más', () => {
    const chapter = { title: 'Uno', document: null };

    expect(
      parseWritingExportPackage(
        JSON.stringify({
          title: 'Libro',
          chapters: Array.from({ length: 1000 }, () => chapter),
        }),
      )?.chapters,
    ).toHaveLength(1000);
    expect(
      parseWritingExportPackage(
        JSON.stringify({
          title: 'Libro',
          chapters: Array.from({ length: 1001 }, () => chapter),
        }),
      ),
    ).toBeNull();
  });

  it('rechaza bytes que no son UTF-8', () => {
    expect(parseWritingExportPackage(new Uint8Array([0xff, 0xfe]))).toBeNull();
    expect(parseWritingExportPackage(new Uint8Array([0xc3]))).toBeNull();
  });
});

describe('serialización XHTML de un documento', () => {
  it('serializa párrafos, títulos y listas anidadas', () => {
    expect(
      serializeWritingDocumentXhtml(
        doc(
          { type: 'heading', attrs: { level: 2 }, content: [text('Título')] },
          paragraph(text('Texto')),
          paragraph(),
          {
            type: 'bulletList',
            content: [
              listItem(paragraph(text('Padre')), {
                type: 'bulletList',
                content: [listItem(paragraph(text('Hija')))],
              }),
            ],
          },
          {
            type: 'orderedList',
            attrs: { start: 3 },
            content: [
              listItem(paragraph(text('Tres'))),
              listItem(paragraph(text('Cuatro'))),
            ],
          },
        ),
      ),
    ).toBe(
      [
        '<h2>Título</h2>',
        '<p>Texto</p>',
        '<ul>',
        '<li><p>Padre</p>',
        '<ul>',
        '<li><p>Hija</p></li>',
        '</ul></li>',
        '</ul>',
        '<ol start="3">',
        '<li><p>Tres</p></li>',
        '<li><p>Cuatro</p></li>',
        '</ol>',
      ].join('\n'),
    );
  });

  it('serializa cita, regla, marcas y saltos', () => {
    expect(
      serializeWritingDocumentXhtml(
        doc(
          { type: 'blockquote', content: [paragraph(text('Cita'))] },
          { type: 'horizontalRule' },
          paragraph(
            text('negrita', [{ type: 'bold' }]),
            text(' '),
            text('cursiva', [{ type: 'italic' }]),
            text(' '),
            text('ambas', [{ type: 'bold' }, { type: 'italic' }]),
            { type: 'hardBreak' },
            text('fin'),
          ),
        ),
      ),
    ).toBe(
      '<blockquote><p>Cita</p></blockquote>\n<hr/>\n<p><strong>negrita</strong> <em>cursiva</em> <strong><em>ambas</em></strong><br/>fin</p>',
    );
  });

  it('escapa el texto y descarta lo que no es XML válido', () => {
    expect(
      serializeWritingDocumentXhtml(
        doc(paragraph(text('<script>alert("x")</script> & más'))),
      ),
    ).toBe(
      '<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; más</p>',
    );

    expect(
      serializeWritingDocumentXhtml(doc(paragraph(text('a\u0000b\u0007c')))),
    ).toBe('<p>abc</p>');
  });

  it('conserva enlaces y menciones solo por su texto', () => {
    const xhtml = serializeWritingDocumentXhtml(
      doc(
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
      ),
    );

    expect(xhtml).toBe('<p>Mara habla con el Guía</p>');
    expect(xhtml).not.toContain('href');
    expect(xhtml).not.toContain(ENTITY_ID);
  });

  it('devuelve cadena vacía para un documento nulo o inválido', () => {
    expect(serializeWritingDocumentXhtml(null)).toBe('');
    expect(serializeWritingDocumentXhtml({ type: 'doc' })).toBe('');
    expect(
      serializeWritingDocumentXhtml({
        type: 'doc',
        content: 'no-array',
      } as unknown as EntityRichTextDocument),
    ).toBe('');
    expect(
      serializeWritingDocumentXhtml({
        type: 'doc',
        content: [null, 42],
      } as unknown as EntityRichTextDocument),
    ).toBe('');
  });

  it('serializa un separador de escena como bloque propio', () => {
    const expected = sceneSeparatorXhtml('⁂');

    expect(serializeWritingDocumentXhtml(doc(paragraph(text('⁂'))))).toBe(
      expected,
    );
    expect(serializeWritingDocumentXhtml(doc(paragraph(text(' ⁂ '))))).toBe(
      expected,
    );
  });

  it('usa y escapa el marcador configurado', () => {
    expect(
      serializeWritingDocumentXhtml(doc(paragraph(text('⁂'))), {
        sceneMarker: 'a&b',
      }),
    ).toBe(sceneSeparatorXhtml('a&amp;b'));
  });

  it('no confunde un separador de escena con texto adicional, varias partes ni marcas', () => {
    expect(serializeWritingDocumentXhtml(doc(paragraph(text('⁂ extra'))))).toBe(
      '<p>⁂ extra</p>',
    );
    expect(
      serializeWritingDocumentXhtml(doc(paragraph(text('⁂'), text('⁂')))),
    ).toBe('<p>⁂⁂</p>');
    expect(
      serializeWritingDocumentXhtml(
        doc(paragraph(text('⁂', [{ type: 'bold' }]))),
      ),
    ).toBe('<p><strong>⁂</strong></p>');
  });

  it('mantiene dos separadores de escena consecutivos entre el texto', () => {
    expect(
      serializeWritingDocumentXhtml(
        doc(
          paragraph(text('Uno')),
          paragraph(text('⁂')),
          paragraph(text('⁂')),
          paragraph(text('Dos')),
        ),
      ),
    ).toBe(
      `<p>Uno</p>\n${sceneSeparatorXhtml('⁂')}\n${sceneSeparatorXhtml('⁂')}\n<p>Dos</p>`,
    );
  });

  it('anida un separador de escena dentro de un blockquote', () => {
    expect(
      serializeWritingDocumentXhtml(
        doc({ type: 'blockquote', content: [paragraph(text('⁂'))] }),
      ),
    ).toBe(
      `<blockquote>${sceneSeparatorXhtml('⁂')}</blockquote>`,
    );
  });

  it('no trata como separador un párrafo con el glifo y un salto', () => {
    expect(
      serializeWritingDocumentXhtml(
        doc(paragraph(text('⁂'), { type: 'hardBreak' })),
      ),
    ).toBe('<p>⁂<br/></p>');
  });

  it('reconoce el separador con una lista de marcas vacía', () => {
    expect(serializeWritingDocumentXhtml(doc(paragraph(text('⁂', []))))).toBe(
      sceneSeparatorXhtml('⁂'),
    );
  });

  it('omite un nodo text sin text en lugar de tratarlo como separador', () => {
    expect(
      serializeWritingDocumentXhtml(
        doc({ type: 'paragraph', content: [{ type: 'text' }] }),
      ),
    ).toBe('');
  });
});

describe('serialización OOXML de un documento', () => {
  it('envuelve cada bloque en un párrafo WordprocessingML', () => {
    expect(serializeWritingDocumentOoxml(doc(paragraph(text('Hola'))))).toBe(
      '<w:p><w:r><w:t xml:space="preserve">Hola</w:t></w:r></w:p>',
    );
  });

  it('aplica estilos de título a los encabezados', () => {
    expect(
      serializeWritingDocumentOoxml(
        doc({
          type: 'heading',
          attrs: { level: 2 },
          content: [text('Título')],
        }),
      ),
    ).toBe(
      '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">Título</w:t></w:r></w:p>',
    );
  });

  it('añade marcador y sangría a las listas, también anidadas', () => {
    expect(
      serializeWritingDocumentOoxml(
        doc({
          type: 'bulletList',
          content: [
            listItem(paragraph(text('Padre')), {
              type: 'bulletList',
              content: [listItem(paragraph(text('Hija')))],
            }),
          ],
        }),
      ),
    ).toBe(
      '<w:p><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:r><w:t xml:space="preserve">• Padre</w:t></w:r></w:p>' +
        '<w:p><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr><w:r><w:t xml:space="preserve">• Hija</w:t></w:r></w:p>',
    );

    expect(
      serializeWritingDocumentOoxml(
        doc({
          type: 'orderedList',
          attrs: { start: 3 },
          content: [
            listItem(paragraph(text('Tres'))),
            listItem(paragraph(text('Cuatro'))),
          ],
        }),
      ),
    ).toBe(
      '<w:p><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:r><w:t xml:space="preserve">3. Tres</w:t></w:r></w:p>' +
        '<w:p><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:r><w:t xml:space="preserve">4. Cuatro</w:t></w:r></w:p>',
    );
  });

  it('aplica negrita, cursiva y saltos', () => {
    expect(
      serializeWritingDocumentOoxml(
        doc(
          paragraph(
            text('fuerte', [{ type: 'bold' }]),
            text('cursiva', [{ type: 'italic' }]),
            { type: 'hardBreak' },
            text('fin'),
          ),
        ),
      ),
    ).toBe(
      '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">fuerte</w:t></w:r>' +
        '<w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">cursiva</w:t></w:r>' +
        '<w:r><w:br/></w:r>' +
        '<w:r><w:t xml:space="preserve">fin</w:t></w:r></w:p>',
    );
  });

  it('escapa el texto para XML', () => {
    expect(
      serializeWritingDocumentOoxml(doc(paragraph(text('a & b < c > d')))),
    ).toBe(
      '<w:p><w:r><w:t xml:space="preserve">a &amp; b &lt; c &gt; d</w:t></w:r></w:p>',
    );
  });

  it('convierte un salto de línea del texto en <w:br/>', () => {
    expect(
      serializeWritingDocumentOoxml(doc(paragraph(text('Uno\nDos')))),
    ).toBe(
      '<w:p><w:r><w:t xml:space="preserve">Uno</w:t><w:br/><w:t xml:space="preserve">Dos</w:t></w:r></w:p>',
    );
  });

  it('serializa cita y regla con su forma propia', () => {
    expect(
      serializeWritingDocumentOoxml(
        doc(
          { type: 'blockquote', content: [paragraph(text('Cita'))] },
          { type: 'horizontalRule' },
        ),
      ),
    ).toBe(
      '<w:p><w:pPr><w:pStyle w:val="Quote"/><w:ind w:left="720" w:hanging="360"/></w:pPr><w:r><w:t xml:space="preserve">Cita</w:t></w:r></w:p>' +
        '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>',
    );
  });

  it('devuelve cadena vacía para un documento nulo o inválido', () => {
    expect(serializeWritingDocumentOoxml(null)).toBe('');
    expect(serializeWritingDocumentOoxml({ type: 'doc' })).toBe('');
    expect(
      serializeWritingDocumentOoxml({
        type: 'doc',
        content: 'no-array',
      } as unknown as EntityRichTextDocument),
    ).toBe('');
  });

  it('serializa un separador de escena como párrafo centrado con bordes', () => {
    const expected =
      '<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="6" w:space="1" w:color="auto"/><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr><w:jc w:val="center"/></w:pPr><w:r><w:t xml:space="preserve">⁂</w:t></w:r></w:p>';

    expect(serializeWritingDocumentOoxml(doc(paragraph(text('⁂'))))).toBe(
      expected,
    );
    expect(serializeWritingDocumentOoxml(doc(paragraph(text(' ⁂ '))))).toBe(
      expected,
    );
  });

  it('usa y escapa el marcador configurado', () => {
    expect(
      serializeWritingDocumentOoxml(doc(paragraph(text('⁂'))), {
        sceneMarker: 'a&b',
      }),
    ).toBe(
      '<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="6" w:space="1" w:color="auto"/><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr><w:jc w:val="center"/></w:pPr><w:r><w:t xml:space="preserve">a&amp;b</w:t></w:r></w:p>',
    );
  });

  it('no confunde un separador de escena con texto adicional ni con marcas', () => {
    expect(serializeWritingDocumentOoxml(doc(paragraph(text('⁂ extra'))))).toBe(
      '<w:p><w:r><w:t xml:space="preserve">⁂ extra</w:t></w:r></w:p>',
    );
    expect(
      serializeWritingDocumentOoxml(
        doc(paragraph(text('⁂', [{ type: 'bold' }]))),
      ),
    ).toBe(
      '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">⁂</w:t></w:r></w:p>',
    );
  });

  it('aplica el estilo de cita a un separador dentro de un blockquote', () => {
    const expected =
      '<w:p><w:pPr><w:pStyle w:val="Quote"/><w:pBdr><w:top w:val="single" w:sz="6" w:space="1" w:color="auto"/><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr><w:ind w:left="720" w:hanging="360"/><w:jc w:val="center"/></w:pPr><w:r><w:t xml:space="preserve">⁂</w:t></w:r></w:p>';

    expect(
      serializeWritingDocumentOoxml(
        doc({ type: 'blockquote', content: [paragraph(text('⁂'))] }),
      ),
    ).toBe(expected);
    expect(
      serializeWritingDocumentOoxml(
        doc({ type: 'blockquote', content: [paragraph(text(' ⁂ '))] }),
      ),
    ).toBe(expected);
  });

  it('no trata como separador un párrafo con el glifo y un salto', () => {
    expect(
      serializeWritingDocumentOoxml(
        doc(paragraph(text('⁂'), { type: 'hardBreak' })),
      ),
    ).toBe(
      '<w:p><w:r><w:t xml:space="preserve">⁂</w:t></w:r><w:r><w:br/></w:r></w:p>',
    );
  });
});

describe('exportación en formatos de paquete', () => {
  const book: WritingExportBook = {
    title: 'Libro',
    description: 'Descripción.',
  };
  const chapters: readonly WritingExportChapter[] = [
    { title: 'Dos', orderIndex: 1, document: null },
    { title: 'Uno', orderIndex: 0, document: paragraphDocument('Texto.') },
  ];

  it('devuelve el manifiesto JSON en docx, epub y pdf', () => {
    const expected = serializeWritingExportPackage(book, chapters);

    expect(exportWritingBook(book, chapters, 'docx')).toBe(expected);
    expect(exportWritingBook(book, chapters, 'epub')).toBe(expected);
    expect(exportWritingBook(book, chapters, 'pdf')).toBe(expected);
    expect(
      exportWritingBook(book, chapters, 'docx', { omitEmptyChapters: true }),
    ).toBe(
      serializeWritingExportPackage(book, chapters, {
        omitEmptyChapters: true,
      }),
    );
  });
});
