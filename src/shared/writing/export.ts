/**
 * Serializadores puros del manuscrito de escritura a Markdown y texto plano.
 *
 * Este módulo no conoce Electron, el DOM ni Node: recibe el documento
 * enriquecido (JSON de ProseMirror) y devuelve una cadena. Tampoco filtra
 * identificadores ni metadatos del documento: solo transforma los nodos que
 * sabe leer (párrafos, títulos, listas, citas, separadores, texto y saltos).
 *
 * La lectura tolera documentos heredados: los nodos desconocidos se recorren
 * por su contenido o por su texto, nunca por sus atributos, y un documento
 * inválido produce una cadena vacía en lugar de una excepción.
 *
 * Los enlaces internos se conservan solo como texto: la exportación no emite
 * URLs. En Markdown se escapan los caracteres reservados de títulos,
 * descripción y resumen. Ningún resultado termina con un salto de línea.
 */
import type {
  EntityRichTextDocument,
  EntityRichTextMark,
  EntityRichTextNode,
} from '../contracts/entities';
import type { WritingExportFormat } from '../contracts/writing';

/** Libro que se exporta: título y descripción corta opcional. */
export interface WritingExportBook {
  readonly title: string;
  readonly description?: string | undefined;
}

/**
 * Capítulo que se exporta.
 *
 * `orderIndex` decide el orden de salida; el número visible se asigna después,
 * de forma secuencial sobre los capítulos incluidos. Un documento `null` o
 * inválido produce cuerpo vacío, nunca una excepción.
 */
export interface WritingExportChapter {
  readonly title: string;
  readonly summary?: string | undefined;
  /** Posición del capítulo dentro del libro; empieza en cero. */
  readonly orderIndex: number;
  readonly document: EntityRichTextDocument | null;
}

/** Opciones de composición de la exportación. */
export interface WritingExportOptions {
  /** Omite capítulos sin resumen ni contenido visible. Por defecto false. */
  readonly omitEmptyChapters?: boolean | undefined;
}

/**
 * Serializa un documento enriquecido a Markdown.
 *
 * Los bloques visibles se separan con una línea en blanco y las marcas de
 * enlace solo aportan su texto. Devuelve cadena vacía para `null` o documentos
 * sin contenido visible, y nunca termina con salto de línea.
 */
export function serializeWritingDocumentMarkdown(
  document: EntityRichTextDocument | null,
): string {
  if (!isRecord(document)) {
    return '';
  }

  return serializeMarkdownBlocks(documentNodes(document)).join('\n\n');
}

/**
 * Serializa un documento enriquecido a texto plano.
 *
 * Sin escapado ni marcas: la negrita, la cursiva y el enlace solo aportan el
 * texto. Devuelve cadena vacía para `null` o documentos sin contenido visible,
 * y nunca termina con salto de línea.
 */
export function serializeWritingDocumentText(
  document: EntityRichTextDocument | null,
): string {
  if (!isRecord(document)) {
    return '';
  }

  return serializeTextBlocks(documentNodes(document)).join('\n\n');
}

/**
 * Compone la exportación completa de un libro en el formato pedido.
 *
 * Un formato desconocido en tiempo de ejecución cae en texto sin lanzar, igual
 * que un documento inválido produce cuerpo vacío. El resultado no termina con
 * salto de línea.
 */
export function exportWritingBook(
  book: WritingExportBook,
  chapters: readonly WritingExportChapter[],
  format: WritingExportFormat,
  options?: WritingExportOptions,
): string {
  return format === 'markdown'
    ? exportWritingBookMarkdown(book, chapters, options)
    : exportWritingBookText(book, chapters, options);
}

/**
 * Compone la exportación de un libro a Markdown.
 *
 * Los capítulos se ordenan por `orderIndex` y se numeran 1..N; con
 * `omitEmptyChapters` se descartan los que no tienen resumen ni cuerpo. Los
 * títulos, la descripción y los resúmenes se escapan. No hay salto de línea
 * final.
 */
export function exportWritingBookMarkdown(
  book: WritingExportBook,
  chapters: readonly WritingExportChapter[],
  options?: WritingExportOptions,
): string {
  const entries = prepareExportEntries(chapters, options, (chapter) =>
    serializeWritingDocumentMarkdown(chapter.document),
  );
  const parts: string[] = [];
  const title = book.title.trim();
  const description = (book.description ?? '').trim();

  if (title.length > 0) {
    parts.push(`# ${escapeMarkdownInlineText(title)}`);
  }

  if (description.length > 0) {
    parts.push(escapeMarkdownBlockText(description));
  }

  entries.forEach((entry, index) => {
    parts.push(serializeMarkdownChapter(entry, index + 1));
  });

  return parts.join('\n\n');
}

/**
 * Compone la exportación de un libro a texto plano.
 *
 * Los capítulos se ordenan por `orderIndex` y se numeran 1..N; con
 * `omitEmptyChapters` se descartan los que no tienen resumen ni cuerpo. No hay
 * salto de línea final.
 */
export function exportWritingBookText(
  book: WritingExportBook,
  chapters: readonly WritingExportChapter[],
  options?: WritingExportOptions,
): string {
  const entries = prepareExportEntries(chapters, options, (chapter) =>
    serializeWritingDocumentText(chapter.document),
  );
  const parts: string[] = [];
  const title = book.title.trim();
  const description = (book.description ?? '').trim();

  if (title.length > 0) {
    parts.push(title);
  }

  if (description.length > 0) {
    parts.push(description);
  }

  entries.forEach((entry, index) => {
    parts.push(serializeTextChapter(entry, index + 1));
  });

  return parts.join('\n\n');
}

interface ExportChapterEntry {
  readonly chapter: WritingExportChapter;
  readonly body: string;
}

function prepareExportEntries(
  chapters: readonly WritingExportChapter[],
  options: WritingExportOptions | undefined,
  bodyOf: (chapter: WritingExportChapter) => string,
): readonly ExportChapterEntry[] {
  const entries = [...chapters]
    .sort((left, right) => left.orderIndex - right.orderIndex)
    .map((chapter) => ({ chapter, body: bodyOf(chapter) }));

  if (options?.omitEmptyChapters !== true) {
    return entries;
  }

  return entries.filter(
    (entry) =>
      (entry.chapter.summary ?? '').trim().length > 0 ||
      entry.body.trim().length > 0,
  );
}

function serializeMarkdownChapter(
  entry: ExportChapterEntry,
  position: number,
): string {
  const title = entry.chapter.title.trim();
  const summary = (entry.chapter.summary ?? '').trim();
  const parts: string[] = [
    title.length > 0
      ? `## ${position}. ${escapeMarkdownInlineText(title)}`
      : `## ${position}`,
  ];

  if (summary.length > 0) {
    parts.push(`*${escapeMarkdownBlockText(summary)}*`);
  }

  if (entry.body.length > 0) {
    parts.push(entry.body);
  }

  return parts.join('\n\n');
}

function serializeTextChapter(
  entry: ExportChapterEntry,
  position: number,
): string {
  const title = entry.chapter.title.trim();
  const summary = (entry.chapter.summary ?? '').trim();
  const parts: string[] = [
    title.length > 0 ? `${position}. ${title}` : `${position}`,
  ];

  if (summary.length > 0) {
    parts.push(summary);
  }

  if (entry.body.length > 0) {
    parts.push(entry.body);
  }

  return parts.join('\n\n');
}

interface MarkdownLineState {
  atLineStart: boolean;
}

const MARKDOWN_INLINE_ESCAPES = /[\\`*_[\]<]/g;
const MARKDOWN_LINE_START_CHARS = '#>+=-~';

function serializeMarkdownBlocks(nodes: readonly unknown[]): string[] {
  const blocks: string[] = [];

  for (const node of nodes) {
    const block = serializeMarkdownBlock(node);

    if (block.trim().length > 0) {
      blocks.push(block);
    }
  }

  return blocks;
}

function serializeMarkdownBlock(node: unknown): string {
  if (!isRecord(node)) {
    return '';
  }

  switch (node.type) {
    case 'paragraph': {
      return serializeMarkdownParagraph(node);
    }

    case 'heading': {
      return serializeMarkdownHeading(node);
    }

    case 'bulletList': {
      return serializeMarkdownList(node, false);
    }

    case 'orderedList': {
      return serializeMarkdownList(node, true);
    }

    case 'listItem': {
      return serializeMarkdownBlocks(blockContent(node)).join('\n\n');
    }

    case 'blockquote': {
      return serializeMarkdownBlockquote(node);
    }

    case 'horizontalRule': {
      return '---';
    }

    case 'hardBreak': {
      return '';
    }

    case 'text': {
      return serializeMarkdownInline([node]).trimEnd();
    }

    default: {
      return serializeUnknownMarkdownBlock(node);
    }
  }
}

function serializeMarkdownParagraph(node: Record<string, unknown>): string {
  const inline = serializeMarkdownInline(blockContent(node)).trimEnd();

  return inline.trim().length === 0 ? '' : inline;
}

function serializeMarkdownHeading(node: Record<string, unknown>): string {
  const inline = serializeMarkdownInline(blockContent(node)).trimEnd();

  if (inline.trim().length === 0) {
    return '';
  }

  return `${'#'.repeat(headingLevel(node.attrs))} ${inline}`;
}

function serializeMarkdownList(
  node: Record<string, unknown>,
  ordered: boolean,
): string {
  const lines: string[] = [];
  let position = ordered ? orderedListStart(node.attrs) : 1;

  for (const item of blockContent(node)) {
    const marker = ordered ? `${position}. ` : '- ';
    const inner =
      isRecord(item) && Array.isArray(item.content)
        ? serializeMarkdownBlocks(item.content).join('\n\n')
        : serializeMarkdownBlock(item);

    lines.push(applyListMarker(inner, marker));
    position += 1;
  }

  return lines.join('\n');
}

function serializeMarkdownBlockquote(node: Record<string, unknown>): string {
  const inner = serializeMarkdownBlocks(blockContent(node)).join('\n\n');

  if (inner.length === 0) {
    return '';
  }

  return inner
    .split('\n')
    .map((line) => (line.length === 0 ? '>' : `> ${line}`))
    .join('\n');
}

function serializeUnknownMarkdownBlock(node: Record<string, unknown>): string {
  if (Array.isArray(node.content)) {
    if (node.content.every(isInlineNode)) {
      return serializeMarkdownInline(node.content).trimEnd();
    }

    return serializeMarkdownBlocks(node.content).join('\n\n');
  }

  if (typeof node.text === 'string') {
    return serializeMarkdownInline([node]).trimEnd();
  }

  return '';
}

function serializeMarkdownInline(nodes: readonly unknown[]): string {
  return serializeMarkdownInlineNodes(nodes, { atLineStart: true });
}

function serializeMarkdownInlineNodes(
  nodes: readonly unknown[],
  state: MarkdownLineState,
): string {
  const parts: string[] = [];

  for (const node of nodes) {
    if (!isRecord(node)) {
      continue;
    }

    switch (node.type) {
      case 'text': {
        const text = typeof node.text === 'string' ? node.text : '';
        const escaped = appendMarkdownText(text, state);

        parts.push(wrapMarkdownMarks(escaped, node.marks));
        break;
      }

      case 'hardBreak': {
        parts.push('  \n');
        state.atLineStart = true;
        break;
      }

      default: {
        parts.push(serializeUnknownMarkdownInline(node, state));
        break;
      }
    }
  }

  return parts.join('');
}

function serializeUnknownMarkdownInline(
  node: Record<string, unknown>,
  state: MarkdownLineState,
): string {
  if (Array.isArray(node.content)) {
    return serializeMarkdownInlineNodes(node.content, state);
  }

  if (typeof node.text === 'string') {
    return appendMarkdownText(node.text, state);
  }

  return '';
}

function appendMarkdownText(text: string, state: MarkdownLineState): string {
  const lines = text.split('\n');
  const parts: string[] = [];

  lines.forEach((line, index) => {
    const escaped = line.replace(
      MARKDOWN_INLINE_ESCAPES,
      (char) => `\\${char}`,
    );

    parts.push(
      index > 0 || state.atLineStart
        ? escapeMarkdownLineStart(escaped)
        : escaped,
    );

    if (index < lines.length - 1) {
      parts.push('\n');
    }
  });

  const last = lines[lines.length - 1] ?? '';
  state.atLineStart = /^ *$/.test(last);

  return parts.join('');
}

function escapeMarkdownLineStart(line: string): string {
  const match = /^( *)(.*)$/s.exec(line);

  if (match === null) {
    return line;
  }

  const indent = match[1] ?? '';
  const rest = match[2] ?? '';

  if (rest.length === 0) {
    return line;
  }

  const first = rest.charAt(0);

  if (MARKDOWN_LINE_START_CHARS.includes(first)) {
    return `${indent}\\${rest}`;
  }

  const ordered = /^(\d+)([.)])(?=\s|$)/.exec(rest);

  if (ordered === null) {
    return line;
  }

  const digits = ordered[1] ?? '';

  return `${indent}${digits}\\${rest.slice(digits.length)}`;
}

function wrapMarkdownMarks(text: string, marks: unknown): string {
  const match = /^(\s*)(.*?)(\s*)$/s.exec(text);

  if (match === null) {
    return text;
  }

  const leading = match[1] ?? '';
  const core = match[2] ?? '';
  const trailing = match[3] ?? '';

  if (core.length === 0) {
    return text;
  }

  const types = markTypes(marks);
  const bold = types.has('bold');
  const italic = types.has('italic');

  if (!bold && !italic) {
    return text;
  }

  const delimiter = bold && italic ? '***' : bold ? '**' : '*';

  return `${leading}${delimiter}${core}${delimiter}${trailing}`;
}

function markTypes(marks: unknown): ReadonlySet<string> {
  const types = new Set<string>();

  if (!Array.isArray(marks)) {
    return types;
  }

  for (const mark of marks as readonly EntityRichTextMark[]) {
    if (isRecord(mark) && typeof mark.type === 'string') {
      types.add(mark.type);
    }
  }

  return types;
}

function serializeTextBlocks(nodes: readonly unknown[]): string[] {
  const blocks: string[] = [];

  for (const node of nodes) {
    const block = serializeTextBlock(node);

    if (block.trim().length > 0) {
      blocks.push(block);
    }
  }

  return blocks;
}

function serializeTextBlock(node: unknown): string {
  if (!isRecord(node)) {
    return '';
  }

  switch (node.type) {
    case 'paragraph':
    case 'heading': {
      const inline = serializeTextInline(blockContent(node)).trimEnd();

      return inline.trim().length === 0 ? '' : inline;
    }

    case 'bulletList': {
      return serializeTextList(node, false);
    }

    case 'orderedList': {
      return serializeTextList(node, true);
    }

    case 'listItem': {
      return serializeTextBlocks(blockContent(node)).join('\n\n');
    }

    case 'blockquote': {
      return serializeTextBlocks(blockContent(node)).join('\n\n');
    }

    case 'horizontalRule': {
      return '---';
    }

    case 'hardBreak': {
      return '';
    }

    case 'text': {
      return typeof node.text === 'string' ? node.text : '';
    }

    default: {
      return serializeUnknownTextBlock(node);
    }
  }
}

function serializeTextList(
  node: Record<string, unknown>,
  ordered: boolean,
): string {
  const lines: string[] = [];
  let position = ordered ? orderedListStart(node.attrs) : 1;

  for (const item of blockContent(node)) {
    const marker = ordered ? `${position}. ` : '• ';
    const inner =
      isRecord(item) && Array.isArray(item.content)
        ? serializeTextBlocks(item.content).join('\n\n')
        : serializeTextBlock(item);

    lines.push(applyListMarker(inner, marker));
    position += 1;
  }

  return lines.join('\n');
}

function serializeUnknownTextBlock(node: Record<string, unknown>): string {
  if (Array.isArray(node.content)) {
    if (node.content.every(isInlineNode)) {
      return serializeTextInline(node.content).trimEnd();
    }

    return serializeTextBlocks(node.content).join('\n\n');
  }

  return typeof node.text === 'string' ? node.text : '';
}

function serializeTextInline(nodes: readonly unknown[]): string {
  const parts: string[] = [];

  for (const node of nodes) {
    if (!isRecord(node)) {
      continue;
    }

    switch (node.type) {
      case 'text': {
        parts.push(typeof node.text === 'string' ? node.text : '');
        break;
      }

      case 'hardBreak': {
        parts.push('\n');
        break;
      }

      default: {
        if (Array.isArray(node.content)) {
          parts.push(serializeTextInline(node.content));
        } else if (typeof node.text === 'string') {
          parts.push(node.text);
        }
        break;
      }
    }
  }

  return parts.join('');
}

function applyListMarker(inner: string, marker: string): string {
  const indent = ' '.repeat(marker.length);

  return inner
    .split('\n')
    .map((line, index) => {
      if (index === 0) {
        return line.length === 0 ? marker.trimEnd() : `${marker}${line}`;
      }

      return line.length === 0 ? '' : `${indent}${line}`;
    })
    .join('\n');
}

function escapeMarkdownBlockText(text: string): string {
  return appendMarkdownText(text, { atLineStart: true });
}

/**
 * Escapa un texto que no abre un bloque, como un título ya precedido por `#`.
 *
 * No aplica el escapado de abridores de bloque porque el texto no está al
 * inicio de la línea.
 */
function escapeMarkdownInlineText(text: string): string {
  return appendMarkdownText(text, { atLineStart: false });
}

function isInlineNode(node: unknown): boolean {
  return isRecord(node) && (node.type === 'text' || node.type === 'hardBreak');
}

function headingLevel(attrs: unknown): number {
  if (
    isRecord(attrs) &&
    typeof attrs.level === 'number' &&
    Number.isInteger(attrs.level) &&
    attrs.level >= 1 &&
    attrs.level <= 6
  ) {
    return attrs.level;
  }

  return 1;
}

function orderedListStart(attrs: unknown): number {
  if (
    isRecord(attrs) &&
    typeof attrs.start === 'number' &&
    Number.isInteger(attrs.start) &&
    attrs.start >= 1
  ) {
    return attrs.start;
  }

  return 1;
}

function blockContent(node: Record<string, unknown>): readonly unknown[] {
  return Array.isArray(node.content) ? node.content : [];
}

function documentNodes(
  document: EntityRichTextDocument,
): readonly EntityRichTextNode[] {
  const content: unknown = document.content;

  return Array.isArray(content)
    ? (content as readonly EntityRichTextNode[])
    : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
