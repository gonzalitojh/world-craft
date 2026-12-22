/**
 * Serializadores puros del manuscrito de escritura a Markdown, texto plano,
 * XHTML y OOXML, más el manifiesto JSON que empaqueta o imprime el proceso
 * principal y las opciones de la exportación PDF.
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
 * URLs ni identificadores. En Markdown se escapan los caracteres reservados de
 * títulos, descripción y resumen; en XHTML y OOXML se escapa todo el texto.
 * Ningún resultado termina con un salto de línea.
 */
import {
  isEntityRichTextDocument,
  type EntityRichTextDocument,
  type EntityRichTextMark,
  type EntityRichTextNode,
} from '../contracts/entities';
import {
  WRITING_BOOK_DESCRIPTION_MAX_LENGTH,
  WRITING_BOOK_TITLE_MAX_LENGTH,
  WRITING_CHAPTERS_MAX_PER_WORLD,
  WRITING_CHAPTER_SUMMARY_MAX_LENGTH,
  WRITING_CHAPTER_TITLE_MAX_LENGTH,
  type WritingExportFormat,
} from '../contracts/writing';
import {
  normalizeWritingPaperSize,
  writingPaperPageSizeCss,
  type WritingPaperSize,
} from './paper';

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

/**
 * Opciones de composición de la exportación.
 *
 * Se mantienen compatibles con los formatos y opciones existentes: las
 * opciones PDF solo se aplican al formato `pdf` y el resto las ignora.
 */
export interface WritingExportOptions {
  /** Omite capítulos sin resumen ni contenido visible. Por defecto false. */
  readonly omitEmptyChapters?: boolean | undefined;
  /**
   * Marcador del separador de escena; por defecto `⁂`.
   *
   * Se normaliza con `normalizeWritingSceneMarker`: un valor no admitido cae
   * en el marcador por defecto y nunca se lanza.
   */
  readonly sceneMarker?: string | undefined;
  /** Opciones propias de la exportación PDF. */
  readonly pdf?: WritingPdfExportOptions | undefined;
}

/** Márgenes PDF en milímetros, uno por lado de la hoja. */
export interface WritingPdfMargins {
  readonly topMm: number;
  readonly rightMm: number;
  readonly bottomMm: number;
  readonly leftMm: number;
}

/**
 * Opciones de la exportación PDF.
 *
 * El tamaño de papel sale del módulo compartido de papel y los márgenes se
 * expresan en milímetros. Un valor desconocido no lanza: se normaliza con
 * `normalizeWritingPdfExportOptions`.
 */
export interface WritingPdfExportOptions {
  /** Tamaño de papel; un valor desconocido cae en A4. */
  readonly paperSize?: WritingPaperSize | undefined;
  /** Márgenes en milímetros; cada lado ausente usa el valor por defecto. */
  readonly marginsMm?: Partial<WritingPdfMargins> | undefined;
  /** Incluye el título numerado de cada capítulo. Por defecto true. */
  readonly includeChapterTitles?: boolean | undefined;
  /** Empieza cada capítulo en una página nueva. Por defecto true. */
  readonly pageBreakBetweenChapters?: boolean | undefined;
}

/** Opciones PDF ya normalizadas, listas para el generador del main. */
export interface WritingPdfExportSettings {
  readonly paperSize: WritingPaperSize;
  readonly marginsMm: WritingPdfMargins;
  readonly includeChapterTitles: boolean;
  readonly pageBreakBetweenChapters: boolean;
}

/** Margen PDF mínimo por lado, en milímetros: sin margen. */
export const WRITING_PDF_MARGIN_MIN_MM = 0;

/**
 * Margen PDF máximo por lado, en milímetros.
 *
 * Con 50 mm por lado la caja de texto sigue siendo legible incluso en A5
 * (148 mm de ancho); por encima, la página quedaría prácticamente vacía.
 */
export const WRITING_PDF_MARGIN_MAX_MM = 50;

/** Márgenes PDF por defecto: 20 mm por lado. */
export const WRITING_PDF_MARGINS_DEFAULT: WritingPdfMargins = Object.freeze({
  topMm: 20,
  rightMm: 20,
  bottomMm: 20,
  leftMm: 20,
});

/** Inclusión del título de capítulo activada por defecto. */
export const WRITING_PDF_INCLUDE_CHAPTER_TITLES_DEFAULT = true;

/** Salto de página entre capítulos activado por defecto. */
export const WRITING_PDF_PAGE_BREAK_BETWEEN_CHAPTERS_DEFAULT = true;

/** Indica si un valor es un margen PDF admitido, en milímetros. */
export function isWritingPdfMarginMm(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= WRITING_PDF_MARGIN_MIN_MM &&
    value <= WRITING_PDF_MARGIN_MAX_MM
  );
}

/** Indica si un valor tiene los cuatro márgenes PDF dentro del rango. */
export function isWritingPdfMargins(
  value: unknown,
): value is WritingPdfMargins {
  return (
    isRecord(value) &&
    isWritingPdfMarginMm(value.topMm) &&
    isWritingPdfMarginMm(value.rightMm) &&
    isWritingPdfMarginMm(value.bottomMm) &&
    isWritingPdfMarginMm(value.leftMm)
  );
}

/**
 * Normaliza márgenes PDF.
 *
 * Un número finito fuera de rango se recorta al límite; un lado que no es
 * número cae en su valor por defecto. Nunca lanza.
 */
export function normalizeWritingPdfMargins(value: unknown): WritingPdfMargins {
  const record = isRecord(value) ? value : {};

  return {
    topMm: normalizePdfMargin(record.topMm, WRITING_PDF_MARGINS_DEFAULT.topMm),
    rightMm: normalizePdfMargin(
      record.rightMm,
      WRITING_PDF_MARGINS_DEFAULT.rightMm,
    ),
    bottomMm: normalizePdfMargin(
      record.bottomMm,
      WRITING_PDF_MARGINS_DEFAULT.bottomMm,
    ),
    leftMm: normalizePdfMargin(
      record.leftMm,
      WRITING_PDF_MARGINS_DEFAULT.leftMm,
    ),
  };
}

/**
 * Normaliza las opciones de exportación PDF.
 *
 * El papel desconocido cae en A4, los márgenes se recortan a su rango y las
 * banderas no booleanas usan su valor por defecto. Nunca lanza.
 */
export function normalizeWritingPdfExportOptions(
  value?: WritingPdfExportOptions | null,
): WritingPdfExportSettings {
  const record = isRecord(value) ? value : {};

  return {
    paperSize: normalizeWritingPaperSize(record.paperSize),
    marginsMm: normalizeWritingPdfMargins(record.marginsMm),
    includeChapterTitles: readPdfFlag(
      record.includeChapterTitles,
      WRITING_PDF_INCLUDE_CHAPTER_TITLES_DEFAULT,
    ),
    pageBreakBetweenChapters: readPdfFlag(
      record.pageBreakBetweenChapters,
      WRITING_PDF_PAGE_BREAK_BETWEEN_CHAPTERS_DEFAULT,
    ),
  };
}

/**
 * Regla CSS `@page` para imprimir el HTML del libro como PDF.
 *
 * Declara el tamaño de la hoja (el mismo del módulo compartido de papel) y los
 * márgenes normalizados en milímetros, en orden vertical/horizontal.
 */
export function writingPdfPageCss(
  value?: WritingPdfExportOptions | null,
): string {
  const settings = normalizeWritingPdfExportOptions(value);
  const { topMm, rightMm, bottomMm, leftMm } = settings.marginsMm;

  return `@page { size: ${writingPaperPageSizeCss(
    settings.paperSize,
  )}; margin: ${topMm}mm ${rightMm}mm ${bottomMm}mm ${leftMm}mm; }`;
}

function normalizePdfMargin(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(
    WRITING_PDF_MARGIN_MAX_MM,
    Math.max(WRITING_PDF_MARGIN_MIN_MM, value),
  );
}

function readPdfFlag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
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
  options?: WritingExportOptions,
): string {
  if (!isRecord(document)) {
    return '';
  }

  return serializeMarkdownBlocks(
    documentNodes(document),
    normalizeWritingSceneMarker(options?.sceneMarker),
  ).join('\n\n');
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
  options?: WritingExportOptions,
): string {
  if (!isRecord(document)) {
    return '';
  }

  return serializeTextBlocks(
    documentNodes(document),
    normalizeWritingSceneMarker(options?.sceneMarker),
  ).join('\n\n');
}

/**
 * Compone la exportación completa de un libro en el formato pedido.
 *
 * Markdown y texto se serializan aquí; `docx`, `epub` y `pdf` devuelven el
 * manifiesto JSON del libro, que el proceso principal valida y empaqueta o
 * imprime. Un formato desconocido en tiempo de ejecución cae en texto sin
 * lanzar, igual que un documento inválido produce cuerpo vacío. El resultado
 * no termina con salto de línea.
 */
export function exportWritingBook(
  book: WritingExportBook,
  chapters: readonly WritingExportChapter[],
  format: WritingExportFormat,
  options?: WritingExportOptions,
): string {
  switch (format) {
    case 'markdown':
      return exportWritingBookMarkdown(book, chapters, options);

    case 'docx':
    case 'epub':
    case 'pdf':
      // DOCX y EPUB se empaquetan en el main; el PDF se imprime allí mismo a
      // partir del HTML/XHTML serializado. Los tres viajan como manifiesto.
      return serializeWritingExportPackage(book, chapters, options);

    default:
      return exportWritingBookText(book, chapters, options);
  }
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
    serializeWritingDocumentMarkdown(chapter.document, options),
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
    serializeWritingDocumentText(chapter.document, options),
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

/** Extensiones canónicas por formato de exportación. */
export const WRITING_EXPORT_EXTENSIONS: Readonly<
  Record<WritingExportFormat, string>
> = Object.freeze({
  markdown: 'md',
  text: 'txt',
  docx: 'docx',
  epub: 'epub',
  pdf: 'pdf',
});

/**
 * Formatos que viajan como manifiesto JSON y se empaquetan en el main.
 *
 * El renderer no pre-renderiza HTML ni OOXML: solo describe el libro, y el
 * proceso principal escapa cada texto al construir el paquete.
 */
export const WRITING_EXPORT_PACKAGE_FORMATS = ['docx', 'epub'] as const;

export type WritingExportPackageFormat =
  (typeof WRITING_EXPORT_PACKAGE_FORMATS)[number];

/** Indica si un formato se transporta como manifiesto y se empaqueta. */
export function isWritingExportPackageFormat(
  value: unknown,
): value is WritingExportPackageFormat {
  return (
    typeof value === 'string' &&
    (WRITING_EXPORT_PACKAGE_FORMATS as readonly string[]).includes(value)
  );
}

/**
 * Capítulo del manifiesto de exportación.
 *
 * No lleva `orderIndex`: el manifiesto ya viaja ordenado. `document` es el
 * documento enriquecido validado o `null` cuando el capítulo no tiene cuerpo.
 */
export interface WritingExportPackageChapter {
  readonly title: string;
  readonly summary?: string | undefined;
  readonly document: EntityRichTextDocument | null;
}

/** Manifiesto completo de un libro listo para empaquetar en DOCX o EPUB. */
export interface WritingExportPackage {
  readonly title: string;
  readonly description?: string | undefined;
  /**
   * Marcador del separador de escena; ausente equivale al de por defecto.
   *
   * Viaja en el manifiesto porque el XHTML y el OOXML se serializan en el
   * proceso principal, lejos de las opciones originales de exportación.
   */
  readonly sceneMarker?: string | undefined;
  readonly chapters: readonly WritingExportPackageChapter[];
}

/**
 * Compone el manifiesto de exportación de un libro.
 *
 * Ordena por `orderIndex`, aplica `omitEmptyChapters` con el mismo criterio
 * que la exportación de texto (resumen o cuerpo visible) y recorta título,
 * descripción y resumen. Las cadenas opcionales vacías se omiten en lugar de
 * viajar como `undefined` explícito.
 */
export function buildWritingExportPackage(
  book: WritingExportBook,
  chapters: readonly WritingExportChapter[],
  options?: WritingExportOptions,
): WritingExportPackage {
  const title = book.title.trim();
  const description = (book.description ?? '').trim();
  const sceneMarker = normalizeWritingSceneMarker(options?.sceneMarker);
  // Misma preparación que la exportación de texto: orden por `orderIndex` y
  // descarte de capítulos vacíos cuando se pide.
  const entries = prepareExportEntries(chapters, options, (chapter) =>
    serializeWritingDocumentText(chapter.document, options),
  );

  return {
    title,
    ...(description.length > 0 ? { description } : {}),
    // El marcador por defecto no viaja: el manifiesto mínimo no cambia.
    ...(sceneMarker === WRITING_SCENE_MARKER_DEFAULT ? {} : { sceneMarker }),
    chapters: entries.map(({ chapter }) => {
      const summary = (chapter.summary ?? '').trim();

      return {
        title: chapter.title.trim(),
        ...(summary.length > 0 ? { summary } : {}),
        document: chapter.document,
      };
    }),
  };
}

/** Serializa el manifiesto de exportación a JSON para transportarlo. */
export function serializeWritingExportPackage(
  book: WritingExportBook,
  chapters: readonly WritingExportChapter[],
  options?: WritingExportOptions,
): string {
  return JSON.stringify(buildWritingExportPackage(book, chapters, options));
}

/**
 * Lee y valida un manifiesto de exportación.
 *
 * Acepta bytes UTF-8 (con decodificación fatal) o una cadena, tolera un BOM
 * inicial y exige solo claves conocidas con longitudes dentro del contrato.
 * Devuelve una copia normalizada o `null` si algo no encaja: nunca lanza.
 */
export function parseWritingExportPackage(
  value: Uint8Array | string,
): WritingExportPackage | null {
  const json = typeof value === 'string' ? stripBom(value) : decodeUtf8(value);

  if (json === null) {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }

  if (
    !isRecord(parsed) ||
    !hasOnlyKeys(parsed, ['title', 'description', 'sceneMarker', 'chapters'])
  ) {
    return null;
  }

  const title = readPackageText(parsed.title, WRITING_BOOK_TITLE_MAX_LENGTH);

  if (title === null) {
    return null;
  }

  const sceneMarker =
    parsed.sceneMarker === undefined
      ? undefined
      : readPackageSceneMarker(parsed.sceneMarker);

  if (sceneMarker === null) {
    return null;
  }

  const description =
    parsed.description === undefined
      ? undefined
      : readPackageText(
          parsed.description,
          WRITING_BOOK_DESCRIPTION_MAX_LENGTH,
        );

  if (description === null) {
    return null;
  }

  if (
    !Array.isArray(parsed.chapters) ||
    parsed.chapters.length > WRITING_CHAPTERS_MAX_PER_WORLD
  ) {
    return null;
  }

  const chapters: WritingExportPackageChapter[] = [];

  for (const chapter of parsed.chapters) {
    const parsedChapter = parsePackageChapter(chapter);

    if (parsedChapter === null) {
      return null;
    }

    chapters.push(parsedChapter);
  }

  return {
    title,
    ...(description !== undefined && description.length > 0
      ? { description }
      : {}),
    ...(sceneMarker !== undefined ? { sceneMarker } : {}),
    chapters,
  };
}

/**
 * Lee el marcador de escena de un manifiesto.
 *
 * Devuelve `null` si no es una cadena admitida: el manifiesto manipulable no
 * se corrige en silencio, se rechaza entero.
 */
function readPackageSceneMarker(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const marker = value.trim();

  return isWritingSceneMarker(marker) ? marker : null;
}

/**
 * Serializa un documento enriquecido a un fragmento XHTML seguro.
 *
 * Escapa siempre el texto y descarta los caracteres de control que XML 1.0 no
 * admite. Los enlaces internos y las menciones solo aportan su texto, nunca
 * `href` ni identificadores. Devuelve cadena vacía para `null` o documentos
 * inválidos y recorre los nodos desconocidos por su contenido o su texto.
 */
export function serializeWritingDocumentXhtml(
  document: EntityRichTextDocument | null,
  options?: WritingExportOptions,
): string {
  if (!isRecord(document)) {
    return '';
  }

  return serializeXhtmlBlocks(
    documentNodes(document),
    normalizeWritingSceneMarker(options?.sceneMarker),
  );
}

/**
 * Serializa un documento enriquecido a un fragmento WordprocessingML.
 *
 * Devuelve solo elementos `<w:p>` (y los runs que contienen). Aplica las mismas
 * reglas de tolerancia y escapado que el XHTML: nada del documento se emite sin
 * escapar y un documento inválido produce cadena vacía.
 */
export function serializeWritingDocumentOoxml(
  document: EntityRichTextDocument | null,
  options?: WritingExportOptions,
): string {
  if (!isRecord(document)) {
    return '';
  }

  return serializeOoxmlBlocks(
    documentNodes(document),
    0,
    normalizeWritingSceneMarker(options?.sceneMarker),
  );
}

function parsePackageChapter(
  value: unknown,
): WritingExportPackageChapter | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ['title', 'summary', 'document'])
  ) {
    return null;
  }

  const title = readPackageText(value.title, WRITING_CHAPTER_TITLE_MAX_LENGTH);

  if (title === null) {
    return null;
  }

  const summary =
    value.summary === undefined
      ? undefined
      : readPackageText(value.summary, WRITING_CHAPTER_SUMMARY_MAX_LENGTH);

  if (summary === null) {
    return null;
  }

  const candidateDocument = value.document;
  let document: EntityRichTextDocument | null = null;

  if (candidateDocument !== null) {
    if (
      !isEntityRichTextDocument(candidateDocument) ||
      !isBoundedDocument(candidateDocument)
    ) {
      return null;
    }

    document = candidateDocument;
  }

  return {
    title,
    ...(summary !== undefined && summary.length > 0 ? { summary } : {}),
    document,
  };
}

/**
 * Cotas del documento enriquecido de un manifiesto.
 *
 * Los serializadores XHTML/OOXML recorren el documento en recursión: un
 * manifiesto manipulado con anidamiento desmedido agotaría la pila del proceso
 * principal. Un documento real de escritura queda muy por debajo de ambas.
 */
const WRITING_EXPORT_DOCUMENT_MAX_DEPTH = 100;
const WRITING_EXPORT_DOCUMENT_MAX_NODES = 500_000;

/**
 * Recorre el documento de forma iterativa y comprueba sus cotas.
 *
 * No sustituye a `isEntityRichTextDocument`: lo complementa para que el
 * proceso principal no confíe en la profundidad de un JSON ajeno.
 */
function isBoundedDocument(document: EntityRichTextDocument): boolean {
  const pending: Array<{ readonly node: unknown; readonly depth: number }> = [
    { node: document, depth: 0 },
  ];
  let visited = 0;

  while (pending.length > 0) {
    const entry = pending.pop();

    if (entry === undefined) {
      break;
    }

    visited += 1;

    if (
      entry.depth > WRITING_EXPORT_DOCUMENT_MAX_DEPTH ||
      visited > WRITING_EXPORT_DOCUMENT_MAX_NODES
    ) {
      return false;
    }

    if (!isRecord(entry.node) || !Array.isArray(entry.node.content)) {
      continue;
    }

    for (const child of entry.node.content) {
      pending.push({ node: child, depth: entry.depth + 1 });
    }
  }

  return true;
}

function readPackageText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string' || value.length > maxLength) {
    return null;
  }

  return value.trim();
}

function hasOnlyKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
): boolean {
  return Object.keys(record).every((key) => allowed.includes(key));
}

function stripBom(value: string): string {
  return value.startsWith('\uFEFF') ? value.slice(1) : value;
}

/**
 * Decodifica bytes UTF-8 de forma fatal.
 *
 * `TextDecoder` ya descarta un BOM inicial; los bytes truncados o binarios
 * devuelven `null` en lugar de una cadena con reemplazos.
 */
function decodeUtf8(value: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(value);
  } catch {
    return null;
  }
}

/**
 * Glifo que marca un separador de escena en el manuscrito.
 *
 * El editor de escritura representa el separador como un párrafo con este
 * único glifo; la exportación lo reconoce por la forma del nodo, sin depender
 * de metadatos del capítulo.
 */
const SCENE_SEPARATOR_TEXT = '⁂';

/** Marcador que se dibuja en el separador de escena si no se configura otro. */
export const WRITING_SCENE_MARKER_DEFAULT = SCENE_SEPARATOR_TEXT;

/** Longitud máxima del marcador del separador de escena. */
export const WRITING_SCENE_MARKER_MAX_LENGTH = 8;

// Caracteres de control y abridores de marcado HTML: un marcador nunca
// introduce controles ni etiquetas, y aun así se escapa al serializarlo.
const INVALID_SCENE_MARKER_CHARS = /[\p{Cc}<>]/u;

/** Indica si un valor es un marcador de escena admitido. */
export function isWritingSceneMarker(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= WRITING_SCENE_MARKER_MAX_LENGTH &&
    !INVALID_SCENE_MARKER_CHARS.test(value)
  );
}

/**
 * Normaliza el marcador del separador de escena.
 *
 * Recorta los espacios de los bordes y cae en el marcador por defecto si el
 * valor no es una cadena, queda vacío, excede la cota o contiene controles o
 * `<`/`>`. Nunca lanza.
 */
export function normalizeWritingSceneMarker(value: unknown): string {
  if (typeof value !== 'string') {
    return WRITING_SCENE_MARKER_DEFAULT;
  }

  const marker = value.trim();

  return isWritingSceneMarker(marker) ? marker : WRITING_SCENE_MARKER_DEFAULT;
}

/**
 * Indica si un nodo es un separador de escena.
 *
 * Exige un párrafo con un único nodo de texto recortado igual al glifo y sin
 * marcas: no concatena el texto de los hijos, así que un párrafo con texto
 * adicional, varias partes de texto o negrita no se confunde con un separador.
 * Es solo una comprobación de exportación: el documento y el editor no cambian.
 */
function isSceneSeparatorParagraph(node: Record<string, unknown>): boolean {
  if (node.type !== 'paragraph') {
    return false;
  }

  const content = blockContent(node);

  if (content.length !== 1) {
    return false;
  }

  const [child] = content;

  if (!isRecord(child) || child.type !== 'text') {
    return false;
  }

  return (
    typeof child.text === 'string' &&
    child.text.trim() === SCENE_SEPARATOR_TEXT &&
    markTypes(child.marks).size === 0
  );
}

function serializeXhtmlBlocks(
  nodes: readonly unknown[],
  sceneMarker: string,
): string {
  const blocks: string[] = [];

  for (const node of nodes) {
    const block = serializeXhtmlBlock(node, sceneMarker);

    if (block.length > 0) {
      blocks.push(block);
    }
  }

  return blocks.join('\n');
}

/**
 * Serializa un separador de escena como bloque XHTML.
 *
 * Un `div` con `role="separator"` y tres hijos reales: la línea izquierda, el
 * marcador y la línea derecha. Las líneas son `span` vacíos decorativos y el
 * marcador se escapa siempre. El CSS estiliza los hijos, así que el documento
 * ya contiene el separador completo sin depender de pseudo-elementos.
 */
function serializeXhtmlSceneSeparator(sceneMarker: string): string {
  const line =
    '<span class="scene-separator-line" aria-hidden="true"></span>';

  return `<div role="separator" aria-label="Separador de escena" class="scene-separator">${line}<span class="scene-separator-marker">${escapeXml(
    sceneMarker,
  )}</span>${line}</div>`;
}

function serializeXhtmlBlock(node: unknown, sceneMarker: string): string {
  if (!isRecord(node)) {
    return '';
  }

  switch (node.type) {
    case 'paragraph': {
      if (isSceneSeparatorParagraph(node)) {
        return serializeXhtmlSceneSeparator(sceneMarker);
      }

      const inner = serializeXhtmlInline(blockContent(node));

      return inner.trim().length === 0 ? '' : `<p>${inner}</p>`;
    }

    case 'heading': {
      const inner = serializeXhtmlInline(blockContent(node));

      if (inner.trim().length === 0) {
        return '';
      }

      const level = headingLevel(node.attrs);

      return `<h${level}>${inner}</h${level}>`;
    }

    case 'bulletList': {
      return serializeXhtmlList(node, false, sceneMarker);
    }

    case 'orderedList': {
      return serializeXhtmlList(node, true, sceneMarker);
    }

    case 'listItem': {
      return serializeXhtmlBlocks(blockContent(node), sceneMarker);
    }

    case 'blockquote': {
      const inner = serializeXhtmlBlocks(blockContent(node), sceneMarker);

      return inner.length === 0 ? '' : `<blockquote>${inner}</blockquote>`;
    }

    case 'horizontalRule': {
      return '<hr/>';
    }

    case 'hardBreak': {
      return '<br/>';
    }

    case 'text': {
      return serializeXhtmlInline([node]);
    }

    default: {
      return serializeUnknownXhtmlBlock(node, sceneMarker);
    }
  }
}

function serializeXhtmlList(
  node: Record<string, unknown>,
  ordered: boolean,
  sceneMarker: string,
): string {
  const tag = ordered ? 'ol' : 'ul';
  const start = ordered ? orderedListStart(node.attrs) : 1;
  const startAttribute = ordered && start > 1 ? ` start="${start}"` : '';
  const items = blockContent(node).map((item) =>
    serializeXhtmlListItem(item, sceneMarker),
  );

  if (items.length === 0) {
    return '';
  }

  return `<${tag}${startAttribute}>\n${items.join('\n')}\n</${tag}>`;
}

function serializeXhtmlListItem(item: unknown, sceneMarker: string): string {
  const inner = isRecord(item)
    ? serializeXhtmlBlocks(blockContent(item), sceneMarker)
    : '';

  return `<li>${inner}</li>`;
}

function serializeXhtmlInline(nodes: readonly unknown[]): string {
  const parts: string[] = [];

  for (const node of nodes) {
    if (!isRecord(node)) {
      continue;
    }

    switch (node.type) {
      case 'text': {
        const escaped = escapeXml(
          typeof node.text === 'string' ? node.text : '',
        );

        parts.push(wrapXhtmlMarks(escaped, node.marks));
        break;
      }

      case 'hardBreak': {
        parts.push('<br/>');
        break;
      }

      default: {
        parts.push(serializeUnknownXhtmlInline(node));
        break;
      }
    }
  }

  return parts.join('');
}

function serializeUnknownXhtmlInline(node: Record<string, unknown>): string {
  if (Array.isArray(node.content)) {
    return serializeXhtmlInline(node.content);
  }

  return typeof node.text === 'string' ? escapeXml(node.text) : '';
}

function serializeUnknownXhtmlBlock(
  node: Record<string, unknown>,
  sceneMarker: string,
): string {
  if (Array.isArray(node.content)) {
    if (node.content.every(isInlineNode)) {
      return serializeXhtmlInline(node.content);
    }

    return serializeXhtmlBlocks(node.content, sceneMarker);
  }

  if (typeof node.text === 'string') {
    return `<p>${escapeXml(node.text)}</p>`;
  }

  return '';
}

function wrapXhtmlMarks(text: string, marks: unknown): string {
  const types = markTypes(marks);
  let result = text;

  if (types.has('italic')) {
    result = `<em>${result}</em>`;
  }

  if (types.has('bold')) {
    result = `<strong>${result}</strong>`;
  }

  return result;
}

const OOXML_HORIZONTAL_RULE =
  '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>';

interface OoxmlParagraphOptions {
  readonly style?: string;
  /** Nivel de sangría de lista; ausente en párrafos normales. */
  readonly indentation?: number;
  /** Marcador textual que abre el primer run. */
  readonly marker?: string;
}

function serializeOoxmlBlocks(
  nodes: readonly unknown[],
  depth: number,
  sceneMarker: string,
): string {
  return nodes
    .map((node) => serializeOoxmlBlock(node, depth, sceneMarker))
    .join('');
}

function serializeOoxmlBlock(
  node: unknown,
  depth: number,
  sceneMarker: string,
): string {
  if (!isRecord(node)) {
    return '';
  }

  switch (node.type) {
    case 'paragraph': {
      return isSceneSeparatorParagraph(node)
        ? serializeOoxmlSceneSeparator(sceneMarker)
        : serializeOoxmlParagraph(node, {});
    }

    case 'heading': {
      return serializeOoxmlParagraph(node, {
        style: `Heading${headingLevel(node.attrs)}`,
      });
    }

    case 'bulletList': {
      return serializeOoxmlList(node, false, depth, sceneMarker);
    }

    case 'orderedList': {
      return serializeOoxmlList(node, true, depth, sceneMarker);
    }

    case 'listItem': {
      return serializeOoxmlBlocks(blockContent(node), depth, sceneMarker);
    }

    case 'blockquote': {
      return serializeOoxmlQuote(node, depth, sceneMarker);
    }

    case 'horizontalRule': {
      return OOXML_HORIZONTAL_RULE;
    }

    case 'hardBreak': {
      return '<w:p><w:r><w:br/></w:r></w:p>';
    }

    case 'text': {
      return serializeOoxmlParagraph(
        { type: 'paragraph', content: [node] },
        {},
      );
    }

    default: {
      return serializeUnknownOoxmlBlock(node, depth, sceneMarker);
    }
  }
}

/**
 * Serializa un separador de escena como párrafo OOXML.
 *
 * Un párrafo centrado con bordes superior e inferior: las dos líneas que
 * enmarcan el marcador. El marcador se escapa siempre.
 */
function serializeOoxmlSceneSeparator(
  sceneMarker: string,
  options: OoxmlParagraphOptions = {},
): string {
  const properties = [
    options.style === undefined ? '' : `<w:pStyle w:val="${options.style}"/>`,
    '<w:pBdr><w:top w:val="single" w:sz="6" w:space="1" w:color="auto"/><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>',
    options.indentation === undefined
      ? ''
      : `<w:ind w:left="${720 * (options.indentation + 1)}" w:hanging="360"/>`,
    '<w:jc w:val="center"/>',
  ].join('');

  return `<w:p><w:pPr>${properties}</w:pPr><w:r><w:t xml:space="preserve">${escapeXml(
    sceneMarker,
  )}</w:t></w:r></w:p>`;
}

function serializeOoxmlParagraph(
  node: Record<string, unknown>,
  options: OoxmlParagraphOptions,
): string {
  const properties = [
    options.style === undefined ? '' : `<w:pStyle w:val="${options.style}"/>`,
    options.indentation === undefined
      ? ''
      : `<w:ind w:left="${720 * (options.indentation + 1)}" w:hanging="360"/>`,
  ].join('');
  const paragraphProperties =
    properties.length === 0 ? '' : `<w:pPr>${properties}</w:pPr>`;

  return `<w:p>${paragraphProperties}${serializeOoxmlInline(
    blockContent(node),
    options.marker,
  )}</w:p>`;
}

function serializeOoxmlList(
  node: Record<string, unknown>,
  ordered: boolean,
  depth: number,
  sceneMarker: string,
): string {
  let position = ordered ? orderedListStart(node.attrs) : 1;
  const parts: string[] = [];

  for (const item of blockContent(node)) {
    const marker = ordered ? `${position}. ` : '• ';

    parts.push(serializeOoxmlListItem(item, depth, marker, sceneMarker));
    position += 1;
  }

  return parts.join('');
}

function serializeOoxmlListItem(
  item: unknown,
  depth: number,
  marker: string,
  sceneMarker: string,
): string {
  if (!isRecord(item)) {
    return '';
  }

  const parts: string[] = [];
  let pendingMarker: string | undefined = marker;

  for (const block of blockContent(item)) {
    if (!isRecord(block)) {
      continue;
    }

    if (block.type === 'bulletList' || block.type === 'orderedList') {
      parts.push(serializeOoxmlBlock(block, depth + 1, sceneMarker));
      continue;
    }

    if (pendingMarker !== undefined) {
      parts.push(
        serializeOoxmlMarkerBlock(block, depth, pendingMarker, sceneMarker),
      );
      pendingMarker = undefined;
      continue;
    }

    parts.push(serializeOoxmlBlock(block, depth, sceneMarker));
  }

  return parts.join('');
}

function serializeOoxmlMarkerBlock(
  block: Record<string, unknown>,
  depth: number,
  marker: string,
  sceneMarker: string,
): string {
  if (block.type === 'paragraph') {
    return serializeOoxmlParagraph(block, { indentation: depth, marker });
  }

  if (block.type === 'heading') {
    return serializeOoxmlParagraph(block, {
      style: `Heading${headingLevel(block.attrs)}`,
      indentation: depth,
      marker,
    });
  }

  if (block.type === 'text') {
    return serializeOoxmlParagraph(
      { type: 'paragraph', content: [block] },
      { indentation: depth, marker },
    );
  }

  // Un bloque no textual (cita, regla) conserva su forma y pierde el marcador.
  return serializeOoxmlBlock(block, depth, sceneMarker);
}

function serializeOoxmlQuote(
  node: Record<string, unknown>,
  depth: number,
  sceneMarker: string,
): string {
  return blockContent(node)
    .map((block) => {
      if (!isRecord(block)) {
        return '';
      }

      if (block.type === 'paragraph' && isSceneSeparatorParagraph(block)) {
        return serializeOoxmlSceneSeparator(sceneMarker, {
          style: 'Quote',
          indentation: depth,
        });
      }

      if (block.type === 'paragraph' || block.type === 'heading') {
        return serializeOoxmlParagraph(block, {
          style: 'Quote',
          indentation: depth,
        });
      }

      return serializeOoxmlBlock(block, depth, sceneMarker);
    })
    .join('');
}

function serializeUnknownOoxmlBlock(
  node: Record<string, unknown>,
  depth: number,
  sceneMarker: string,
): string {
  if (Array.isArray(node.content)) {
    if (node.content.every(isInlineNode)) {
      return serializeOoxmlParagraph(
        { type: 'paragraph', content: node.content },
        {},
      );
    }

    return serializeOoxmlBlocks(node.content, depth, sceneMarker);
  }

  if (typeof node.text === 'string') {
    return serializeOoxmlParagraph({ type: 'paragraph', content: [node] }, {});
  }

  return '';
}

function serializeOoxmlInline(
  nodes: readonly unknown[],
  marker?: string,
): string {
  const parts: string[] = [];
  let pendingMarker = marker;

  for (const node of nodes) {
    if (!isRecord(node)) {
      continue;
    }

    switch (node.type) {
      case 'text': {
        const text = typeof node.text === 'string' ? node.text : '';

        parts.push(
          serializeOoxmlRun(
            pendingMarker === undefined ? text : `${pendingMarker}${text}`,
            node.marks,
          ),
        );
        pendingMarker = undefined;
        break;
      }

      case 'hardBreak': {
        parts.push('<w:r><w:br/></w:r>');
        break;
      }

      default: {
        const nested = serializeUnknownOoxmlInline(node, pendingMarker);

        pendingMarker = undefined;
        parts.push(nested);
        break;
      }
    }
  }

  if (pendingMarker !== undefined) {
    parts.push(serializeOoxmlRun(pendingMarker, undefined));
  }

  return parts.join('');
}

function serializeUnknownOoxmlInline(
  node: Record<string, unknown>,
  marker?: string,
): string {
  if (Array.isArray(node.content)) {
    return serializeOoxmlInline(node.content, marker);
  }

  if (typeof node.text === 'string') {
    return serializeOoxmlRun(
      marker === undefined ? node.text : `${marker}${node.text}`,
      node.marks,
    );
  }

  return '';
}

function serializeOoxmlRun(text: string, marks: unknown): string {
  if (text.length === 0) {
    return '';
  }

  const types = markTypes(marks);
  const properties = [
    types.has('bold') ? '<w:b/>' : '',
    types.has('italic') ? '<w:i/>' : '',
  ].join('');
  const runProperties =
    properties.length === 0 ? '' : `<w:rPr>${properties}</w:rPr>`;
  // Un salto de línea del texto se convierte en `<w:br/>` para que Word lo
  // respete: dentro de `<w:t>` se colapsaría como espacio.
  const content = text
    .split('\n')
    .map(
      (segment, index) =>
        `${index === 0 ? '' : '<w:br/>'}<w:t xml:space="preserve">${escapeXml(
          segment,
        )}</w:t>`,
    )
    .join('');

  return `<w:r>${runProperties}${content}</w:r>`;
}

// Caracteres que XML 1.0 no admite: controles salvo tabulador, salto y retorno,
// más los no caracteres finales.
const INVALID_XML_CHARS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFE\uFFFF]/g;
const LONE_SURROGATES = /\p{Cs}/gu;

/**
 * Escapa un texto para XML 1.0 (sirve para contenido y atributos).
 *
 * Elimina primero los caracteres no admitidos (controles, sustitutos sueltos)
 * y escapa después `&`, `<`, `>`, `"` y `'`. Lo comparten el XHTML/OOXML de
 * este módulo y las plantillas del proceso principal para que todo texto se
 * escape igual.
 */
export function escapeXml(value: string): string {
  return value
    .replace(INVALID_XML_CHARS, '')
    .replace(LONE_SURROGATES, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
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

function serializeMarkdownBlocks(
  nodes: readonly unknown[],
  sceneMarker: string,
): string[] {
  const blocks: string[] = [];

  for (const node of nodes) {
    const block = serializeMarkdownBlock(node, sceneMarker);

    if (block.trim().length > 0) {
      blocks.push(block);
    }
  }

  return blocks;
}

function serializeMarkdownBlock(node: unknown, sceneMarker: string): string {
  if (!isRecord(node)) {
    return '';
  }

  switch (node.type) {
    case 'paragraph': {
      return isSceneSeparatorParagraph(node)
        ? serializeMarkdownSceneSeparator(sceneMarker)
        : serializeMarkdownParagraph(node);
    }

    case 'heading': {
      return serializeMarkdownHeading(node);
    }

    case 'bulletList': {
      return serializeMarkdownList(node, false, sceneMarker);
    }

    case 'orderedList': {
      return serializeMarkdownList(node, true, sceneMarker);
    }

    case 'listItem': {
      return serializeMarkdownBlocks(blockContent(node), sceneMarker).join(
        '\n\n',
      );
    }

    case 'blockquote': {
      return serializeMarkdownBlockquote(node, sceneMarker);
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
      return serializeUnknownMarkdownBlock(node, sceneMarker);
    }
  }
}

/**
 * Serializa un separador de escena como bloque Markdown.
 *
 * Una línea temática (`---`) seguida del marcador en su propio bloque. El
 * marcador se escapa como cualquier texto del manuscrito.
 */
function serializeMarkdownSceneSeparator(sceneMarker: string): string {
  return `---\n\n${escapeMarkdownBlockText(sceneMarker)}`;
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
  sceneMarker: string,
): string {
  const lines: string[] = [];
  let position = ordered ? orderedListStart(node.attrs) : 1;

  for (const item of blockContent(node)) {
    const marker = ordered ? `${position}. ` : '- ';
    const inner =
      isRecord(item) && Array.isArray(item.content)
        ? serializeMarkdownBlocks(item.content, sceneMarker).join('\n\n')
        : serializeMarkdownBlock(item, sceneMarker);

    lines.push(applyListMarker(inner, marker));
    position += 1;
  }

  return lines.join('\n');
}

function serializeMarkdownBlockquote(
  node: Record<string, unknown>,
  sceneMarker: string,
): string {
  const inner = serializeMarkdownBlocks(blockContent(node), sceneMarker).join(
    '\n\n',
  );

  if (inner.length === 0) {
    return '';
  }

  return inner
    .split('\n')
    .map((line) => (line.length === 0 ? '>' : `> ${line}`))
    .join('\n');
}

function serializeUnknownMarkdownBlock(
  node: Record<string, unknown>,
  sceneMarker: string,
): string {
  if (Array.isArray(node.content)) {
    if (node.content.every(isInlineNode)) {
      return serializeMarkdownInline(node.content).trimEnd();
    }

    return serializeMarkdownBlocks(node.content, sceneMarker).join('\n\n');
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

/** Ancho de la línea de guiones que enmarca el marcador en texto plano. */
const TEXT_SCENE_SEPARATOR_WIDTH = 40;

function serializeTextBlocks(
  nodes: readonly unknown[],
  sceneMarker: string,
): string[] {
  const blocks: string[] = [];

  for (const node of nodes) {
    const block = serializeTextBlock(node, sceneMarker);

    if (block.trim().length > 0) {
      blocks.push(block);
    }
  }

  return blocks;
}

/**
 * Serializa un separador de escena como bloque de texto plano.
 *
 * Una línea de guiones con el marcador centrado. Un marcador más ancho que la
 * línea conserva al menos un guion a cada lado.
 */
function serializeTextSceneSeparator(sceneMarker: string): string {
  const label = ` ${sceneMarker} `;
  const side = Math.max(
    1,
    Math.floor((TEXT_SCENE_SEPARATOR_WIDTH - label.length) / 2),
  );
  const line = '-'.repeat(side);

  return `${line}${label}${line}`;
}

function serializeTextBlock(node: unknown, sceneMarker: string): string {
  if (!isRecord(node)) {
    return '';
  }

  switch (node.type) {
    case 'paragraph': {
      if (isSceneSeparatorParagraph(node)) {
        return serializeTextSceneSeparator(sceneMarker);
      }

      return serializeTextInlineBlock(node);
    }

    case 'heading': {
      return serializeTextInlineBlock(node);
    }

    case 'bulletList': {
      return serializeTextList(node, false, sceneMarker);
    }

    case 'orderedList': {
      return serializeTextList(node, true, sceneMarker);
    }

    case 'listItem': {
      return serializeTextBlocks(blockContent(node), sceneMarker).join('\n\n');
    }

    case 'blockquote': {
      return serializeTextBlocks(blockContent(node), sceneMarker).join('\n\n');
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
      return serializeUnknownTextBlock(node, sceneMarker);
    }
  }
}

/** Serializa el contenido de un párrafo o título de texto plano. */
function serializeTextInlineBlock(node: Record<string, unknown>): string {
  const inline = serializeTextInline(blockContent(node)).trimEnd();

  return inline.trim().length === 0 ? '' : inline;
}

function serializeTextList(
  node: Record<string, unknown>,
  ordered: boolean,
  sceneMarker: string,
): string {
  const lines: string[] = [];
  let position = ordered ? orderedListStart(node.attrs) : 1;

  for (const item of blockContent(node)) {
    const marker = ordered ? `${position}. ` : '• ';
    const inner =
      isRecord(item) && Array.isArray(item.content)
        ? serializeTextBlocks(item.content, sceneMarker).join('\n\n')
        : serializeTextBlock(item, sceneMarker);

    lines.push(applyListMarker(inner, marker));
    position += 1;
  }

  return lines.join('\n');
}

function serializeUnknownTextBlock(
  node: Record<string, unknown>,
  sceneMarker: string,
): string {
  if (Array.isArray(node.content)) {
    if (node.content.every(isInlineNode)) {
      return serializeTextInline(node.content).trimEnd();
    }

    return serializeTextBlocks(node.content, sceneMarker).join('\n\n');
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
