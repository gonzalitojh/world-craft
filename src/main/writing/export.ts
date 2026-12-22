/**
 * Exportación del manuscrito de escritura a un archivo local (#396, #400).
 *
 * El renderer envía el formato, un nombre sugerido y los bytes ya serializados.
 * Para Markdown y texto son el manuscrito UTF-8; para DOCX, EPUB y PDF son el
 * manifiesto JSON del libro, que este servicio valida. DOCX y EPUB se
 * serializan a OOXML o XHTML y se empaquetan en un ZIP con `yazl`; PDF se
 * compone como HTML y se imprime en una ventana oculta. Después sanea el
 * nombre, pide la ruta al sistema, escribe de forma atómica (temporal +
 * renombrado) y devuelve solo el basename. Las rutas absolutas no salen del
 * proceso principal.
 *
 * El contenido debe ser texto UTF-8 no vacío dentro del tope del contrato: la
 * exportación solo escribe lo que el serializador puro produce, y un documento
 * vacío o binario se rechaza antes de tocar el disco.
 */
import { randomBytes } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { BrowserWindow, dialog, type SaveDialogOptions } from 'electron';
import yazl from 'yazl';

import {
  WRITING_EXPORT_FILE_NAME_MAX_LENGTH,
  WRITING_EXPORT_MAX_BYTES,
  isWritingExportFormat,
  type WritingExportFormat,
  type WritingExportInput,
  type WritingExportResult,
} from '../../shared/contracts/writing';
import {
  WRITING_EXPORT_EXTENSIONS,
  escapeXml,
  isWritingExportPackageFormat,
  normalizeWritingPdfExportOptions,
  parseWritingExportPackage,
  serializeWritingDocumentOoxml,
  serializeWritingDocumentXhtml,
  type WritingExportPackage,
  type WritingExportPackageChapter,
  type WritingExportPackageFormat,
  type WritingPdfExportOptions,
  type WritingPdfExportSettings,
} from '../../shared/writing/export';
import { writingPaperDimensions } from '../../shared/writing/paper';
import { messages } from '../messages/es';
import { sanitizeWindowsFileName } from '../transfer/dialogs';

/** Nombre de reserva si el sugerido queda vacío tras el saneado. */
export const WRITING_FILE_NAME_FALLBACK = 'manuscrito';

/** Códigos estables de fallo de exportación. */
export type WritingExportErrorCode =
  | 'WRITING_EXPORT_INVALID_INPUT'
  | 'WRITING_EXPORT_PDF_FAILED'
  | 'WRITING_EXPORT_WRITE_FAILED'
  | 'WRITING_EXPORT_UNAVAILABLE';

/** Error controlado, sin rutas ni detalles internos en el mensaje. */
export class WritingExportError extends Error {
  readonly code: WritingExportErrorCode;

  constructor(
    code: WritingExportErrorCode,
    options?: { readonly cause?: unknown },
  ) {
    super('No se pudo exportar el manuscrito.', options);
    this.name = 'WritingExportError';
    this.code = code;
  }
}

/** Indica si un error de exportación es de entrada inválida. */
export function isWritingExportInputError(error: unknown): boolean {
  return (
    error instanceof WritingExportError &&
    error.code === 'WRITING_EXPORT_INVALID_INPUT'
  );
}

/** Filtro de un diálogo nativo. */
export interface WritingDialogFilter {
  readonly name: string;
  readonly extensions: readonly string[];
}

/** Opciones mínimas de un diálogo de guardado. */
export interface WritingSaveDialogOptions {
  readonly title: string;
  readonly defaultPath: string;
  readonly filters: readonly WritingDialogFilter[];
}

/** Resultado de un diálogo de guardado. */
export interface WritingSaveDialogResult {
  readonly canceled: boolean;
  /** Ruta elegida; ausente o vacía equivale a cancelar. */
  readonly filePath?: string;
}

/** Puerto de diálogos nativos de la exportación. */
export interface WritingExportDialogPorts {
  showSaveDialog(
    options: WritingSaveDialogOptions,
  ): Promise<WritingSaveDialogResult>;
}

/** Puerto de escritura inyectable; permite probar la atomicidad. */
export interface WritingExportFileSystem {
  writeFile(filePath: string, content: Uint8Array): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(filePath: string): Promise<void>;
}

/** Petición de impresión del libro a PDF. */
export interface WritingPdfPrintRequest {
  readonly html: string;
  readonly settings: WritingPdfExportSettings;
}

/** Puerto de impresión a PDF; el servicio real usa una ventana oculta. */
export interface WritingPdfPrinter {
  print(request: WritingPdfPrintRequest): Promise<Uint8Array>;
}

/** Servicio de exportación. */
export interface WritingExportService {
  export(input: WritingExportInput): Promise<WritingExportResult>;
}

/** Opciones del servicio; el diálogo, el destino y el sistema se inyectan. */
export interface WritingExportServiceOptions {
  readonly showSaveDialog: (
    options: WritingSaveDialogOptions,
  ) => Promise<WritingSaveDialogResult>;
  /** Carpeta inicial del diálogo; nunca se devuelve al renderer. */
  readonly documentsDir: string;
  readonly fs?: Partial<WritingExportFileSystem>;
  readonly randomToken?: () => string;
  /** Reloj inyectable para fechas deterministas de los metadatos. */
  readonly now?: () => Date;
  /** Opciones de la exportación PDF; por defecto las del contrato. */
  readonly pdfOptions?: WritingPdfExportOptions;
  /** Impresora PDF inyectable; por defecto una ventana oculta. */
  readonly pdfPrinter?: WritingPdfPrinter;
}

/**
 * Comprueba que los bytes son texto UTF-8 válido.
 *
 * El serializador del renderer siempre produce UTF-8; un contenido binario o
 * truncado indica una llamada manipulada y se rechaza antes del diálogo.
 */
export function isUtf8TextContent(content: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(content);

    return true;
  } catch {
    return false;
  }
}

/**
 * Valida la entrada antes de tocar el disco.
 *
 * Lanza `WritingExportError('WRITING_EXPORT_INVALID_INPUT')` si el formato, el
 * nombre, el tamaño o el contenido no son admisibles. El nombre debe viajar
 * sin rutas ni caracteres de control; la extensión la pone el proceso
 * principal. En DOCX, EPUB y PDF el contenido es el manifiesto del libro y
 * debe parsear entero.
 */
export function assertValidWritingExportInput(
  input: unknown,
): asserts input is WritingExportInput {
  if (typeof input !== 'object' || input === null) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  const candidate = input as {
    readonly format?: unknown;
    readonly suggestedName?: unknown;
    readonly content?: unknown;
  };

  if (!isWritingExportFormat(candidate.format)) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  if (typeof candidate.suggestedName !== 'string') {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  const suggestedName = candidate.suggestedName.trim();

  if (
    suggestedName.length < 1 ||
    suggestedName.length > WRITING_EXPORT_FILE_NAME_MAX_LENGTH ||
    /[\p{Cc}]/u.test(suggestedName) ||
    suggestedName.includes('/') ||
    suggestedName.includes('\\')
  ) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  if (!(candidate.content instanceof Uint8Array)) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  const content = candidate.content;

  if (
    content.byteLength < 1 ||
    content.byteLength > WRITING_EXPORT_MAX_BYTES ||
    !isUtf8TextContent(content)
  ) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  // DOCX, EPUB y PDF transportan el manifiesto del libro: se valida entero
  // antes del diálogo para que el empaquetado o la impresión nunca vean datos
  // a medias.
  if (
    (isWritingExportPackageFormat(candidate.format) ||
      candidate.format === 'pdf') &&
    parseWritingExportPackage(content) === null
  ) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }
}

/**
 * Compone el nombre por defecto de la exportación con su extensión.
 *
 * Se descarta una extensión final conocida (`.md`, `.markdown`, `.txt`,
 * `.text`, `.docx`, `.epub`, `.pdf`) por si llega en el nombre sugerido y se
 * sanea para Windows: nunca se devuelve una ruta.
 */
export function buildWritingExportFileName(
  format: WritingExportFormat,
  suggestedName: string,
): string {
  const withoutExtension = suggestedName
    .trim()
    .replace(/\.(md|markdown|txt|text|docx|epub|pdf)$/i, '');
  const safe = sanitizeWindowsFileName(
    withoutExtension,
    WRITING_FILE_NAME_FALLBACK,
  );

  return `${safe}.${WRITING_EXPORT_EXTENSIONS[format]}`;
}

/** Añade la extensión del formato si la ruta elegida no la lleva. */
export function ensureWritingExportExtension(
  format: WritingExportFormat,
  filePath: string,
): string {
  const suffix = `.${WRITING_EXPORT_EXTENSIONS[format]}`;

  return filePath.toLowerCase().endsWith(suffix)
    ? filePath
    : `${filePath}${suffix}`;
}

/** Filtros del diálogo de exportación por formato. */
export function writingExportDialogFilters(
  format: WritingExportFormat,
): readonly WritingDialogFilter[] {
  return [
    {
      name: messages.writing.exportFilterNames[format],
      extensions: [WRITING_EXPORT_EXTENSIONS[format]],
    },
  ];
}

/** Título del diálogo de exportación. */
export const WRITING_EXPORT_DIALOG_TITLE = messages.writing.exportDialogTitle;

/** Entrada de un paquete ZIP de exportación (DOCX o EPUB). */
export interface WritingPackageEntry {
  readonly path: string;
  readonly content: string;
  /** Por defecto true; `mimetype` de EPUB debe viajar sin comprimir. */
  readonly compress?: boolean;
}

/** Opciones de composición de las entradas del paquete. */
export interface WritingExportEntryOptions {
  /** Fecha de los metadatos; inyectable para pruebas deterministas. */
  readonly now: Date;
}

/** Opciones del empaquetado completo. */
export interface WritingExportPackageOptions {
  readonly now?: Date;
}

/**
 * Compone las entradas del paquete (DOCX o EPUB) a partir del manifiesto.
 *
 * Es pura: no toca el disco ni el reloj, y recibe `now` para que las fechas de
 * los metadatos sean deterministas en las pruebas.
 */
export function buildWritingExportEntries(
  format: WritingExportPackageFormat,
  manifest: WritingExportPackage,
  options: WritingExportEntryOptions,
): readonly WritingPackageEntry[] {
  switch (format) {
    case 'docx':
      return buildDocxEntries(manifest, options.now);

    case 'epub':
      return buildEpubEntries(manifest, options.now);

    default: {
      // Un formato nuevo sin empaquetado debe romper el typecheck, no caer en EPUB.
      const exhaustive: never = format;

      return exhaustive;
    }
  }
}

/** Empaqueta el manifiesto en un ZIP (DOCX o EPUB) en memoria. */
export async function packageWritingExport(
  format: WritingExportPackageFormat,
  manifest: WritingExportPackage,
  options: WritingExportPackageOptions = {},
): Promise<Uint8Array> {
  const now = options.now ?? new Date();

  return zipWritingEntries(
    buildWritingExportEntries(format, manifest, { now }),
  );
}

/**
 * Empaqueta el manifiesto ya validado de una entrada.
 *
 * `assertValidWritingExportInput` garantiza que parsea; si aun así no lo
 * hiciera, se rechaza como entrada inválida en lugar de empaquetar a medias.
 */
async function packageWritingContent(
  format: WritingExportPackageFormat,
  content: Uint8Array,
  now: Date,
): Promise<Uint8Array> {
  const manifest = parseWritingExportPackage(content);

  if (manifest === null) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  return packageWritingExport(format, manifest, { now });
}

/** Fecha fija de los metadatos ZIP (mínimo DOS: 1980-01-01). */
const FIXED_ZIP_MTIME = new Date('1980-01-01T00:00:00.000Z');

function zipWritingEntries(
  entries: readonly WritingPackageEntry[],
): Promise<Uint8Array> {
  const zip = new yazl.ZipFile();

  for (const entry of entries) {
    zip.addBuffer(Buffer.from(entry.content, 'utf8'), entry.path, {
      mtime: FIXED_ZIP_MTIME,
      mode: 0o644,
      forceDosTimestamp: true,
      compress: entry.compress ?? true,
    });
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];

    zip.outputStream.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    zip.outputStream.on('end', () => {
      resolve(new Uint8Array(Buffer.concat(chunks)));
    });
    zip.outputStream.on('error', reject);
    zip.end();
  });
}

const DOCX_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

const DOCX_ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

const DOCX_DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

const DOCX_APP_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
<Application>World Craft</Application>
</Properties>`;

const DOCX_HEADING_SIZES = [32, 28, 26, 24, 22, 20] as const;

function buildDocxEntries(
  manifest: WritingExportPackage,
  now: Date,
): readonly WritingPackageEntry[] {
  return [
    { path: '[Content_Types].xml', content: DOCX_CONTENT_TYPES },
    { path: '_rels/.rels', content: DOCX_ROOT_RELS },
    { path: 'word/document.xml', content: buildDocxDocumentXml(manifest) },
    { path: 'word/styles.xml', content: buildDocxStylesXml() },
    { path: 'word/_rels/document.xml.rels', content: DOCX_DOCUMENT_RELS },
    { path: 'docProps/core.xml', content: buildDocxCoreXml(manifest, now) },
    { path: 'docProps/app.xml', content: DOCX_APP_XML },
  ];
}

function buildDocxDocumentXml(manifest: WritingExportPackage): string {
  const parts: string[] = [];
  const title = manifest.title.trim();
  const description = (manifest.description ?? '').trim();

  if (title.length > 0) {
    parts.push(docxStyledParagraph('Title', title));
  }

  if (description.length > 0) {
    parts.push(docxStyledParagraph('Summary', description));
  }

  manifest.chapters.forEach((chapter, index) => {
    parts.push(
      docxStyledParagraph('Heading1', chapterLabel(chapter, index + 1)),
    );

    const summary = (chapter.summary ?? '').trim();

    if (summary.length > 0) {
      parts.push(docxStyledParagraph('Summary', summary));
    }

    parts.push(
      serializeWritingDocumentOoxml(chapter.document, {
        sceneMarker: manifest.sceneMarker,
      }),
    );
  });

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>
${parts.join('\n')}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>
</w:body>
</w:document>`;
}

function docxStyledParagraph(style: string, text: string): string {
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function buildDocxStylesXml(): string {
  const headings = DOCX_HEADING_SIZES.map((size, index) => {
    const level = index + 1;

    return `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${index}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="48"/></w:rPr></w:style>
${headings}
<w:style w:type="paragraph" w:styleId="Summary"><w:name w:val="Summary"/><w:basedOn w:val="Normal"/><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
</w:styles>`;
}

function buildDocxCoreXml(manifest: WritingExportPackage, now: Date): string {
  const modified = formatW3cDateTime(now);
  const title = manifest.title.trim();
  const description = (manifest.description ?? '').trim();
  const titleXml =
    title.length > 0 ? `<dc:title>${escapeXml(title)}</dc:title>` : '';
  const descriptionXml =
    description.length > 0
      ? `<dc:description>${escapeXml(description)}</dc:description>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
${titleXml}
${descriptionXml}
<dc:creator>World Craft</dc:creator>
<cp:lastModifiedBy>World Craft</cp:lastModifiedBy>
<dcterms:created xsi:type="dcterms:W3CDTF">${modified}</dcterms:created>
<dcterms:modified xsi:type="dcterms:W3CDTF">${modified}</dcterms:modified>
</cp:coreProperties>`;
}

const EPUB_CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>`;

const EPUB_STYLESHEET = `body {
  font-family: serif;
  line-height: 1.6;
  margin: 0 5%;
}

.chapter-title {
  font-size: 1.6em;
  margin: 1.5em 0 0.5em;
}

.summary {
  font-style: italic;
  color: #555555;
  margin-bottom: 1.5em;
}

blockquote {
  margin: 1em 1.5em;
  font-style: italic;
}

hr {
  border: none;
  border-top: 1px solid #999999;
  margin: 1.5em 0;
}

.scene-separator {
  margin: 1.5em 0;
  text-align: center;
  break-inside: avoid;
}

.scene-separator-line {
  border-top: 1px solid #999999;
  display: inline-block;
  vertical-align: middle;
  width: 25%;
}

.scene-separator-marker {
  background: none;
  display: inline-block;
  padding: 0 1em;
  vertical-align: middle;
}
`;

function buildEpubEntries(
  manifest: WritingExportPackage,
  now: Date,
): readonly WritingPackageEntry[] {
  const chapters = epubChapters(manifest);
  const identifier = `urn:world-craft:${fnv1a(JSON.stringify(manifest))}`;
  const modified = formatW3cDateTime(now);

  return [
    // `mimetype` debe ser la primera entrada y viajar sin comprimir.
    { path: 'mimetype', content: 'application/epub+zip', compress: false },
    { path: 'META-INF/container.xml', content: EPUB_CONTAINER },
    {
      path: 'OEBPS/content.opf',
      content: buildEpubPackageDocument(
        manifest,
        chapters,
        identifier,
        modified,
      ),
    },
    { path: 'OEBPS/nav.xhtml', content: buildEpubNav(manifest, chapters) },
    { path: 'OEBPS/style.css', content: EPUB_STYLESHEET },
    ...chapters.map((chapter, index) => ({
      path: `OEBPS/chapter-${index + 1}.xhtml`,
      content: buildEpubChapterDocument(
        chapter,
        index + 1,
        manifest.sceneMarker,
      ),
    })),
  ];
}

/**
 * Capítulos efectivos del EPUB: si el libro no tiene ninguno se genera uno de
 * reserva para que el spine nunca quede vacío.
 */
function epubChapters(
  manifest: WritingExportPackage,
): readonly WritingExportPackageChapter[] {
  if (manifest.chapters.length > 0) {
    return manifest.chapters;
  }

  return [{ title: manifest.title.trim(), document: null }];
}

function chapterLabel(
  chapter: WritingExportPackageChapter,
  position: number,
): string {
  const title = chapter.title.trim();

  return title.length > 0 ? `${position}. ${title}` : `${position}`;
}

function buildEpubChapterDocument(
  chapter: WritingExportPackageChapter,
  position: number,
  sceneMarker?: string,
): string {
  const label = chapterLabel(chapter, position);
  const summary = (chapter.summary ?? '').trim();
  const body = serializeWritingDocumentXhtml(chapter.document, { sceneMarker });
  const summaryXml =
    summary.length > 0 ? `<p class="summary">${escapeXml(summary)}</p>` : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="es" xml:lang="es">
<head>
<meta charset="utf-8"/>
<title>${escapeXml(label)}</title>
<link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
<h1 class="chapter-title">${escapeXml(label)}</h1>
${summaryXml}
${body}
</body>
</html>`;
}

function buildEpubPackageDocument(
  manifest: WritingExportPackage,
  chapters: readonly WritingExportPackageChapter[],
  identifier: string,
  modified: string,
): string {
  const title = manifest.title.trim();
  const description = (manifest.description ?? '').trim();
  const items = chapters
    .map(
      (_, index) =>
        `<item id="chapter-${index + 1}" href="chapter-${index + 1}.xhtml" media-type="application/xhtml+xml"/>`,
    )
    .join('\n');
  const spine = chapters
    .map((_, index) => `<itemref idref="chapter-${index + 1}"/>`)
    .join('\n');
  const descriptionXml =
    description.length > 0
      ? `<dc:description>${escapeXml(description)}</dc:description>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="publication-id" xml:lang="es">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="publication-id">${escapeXml(identifier)}</dc:identifier>
<dc:title>${escapeXml(title.length > 0 ? title : 'Manuscrito')}</dc:title>
<dc:language>es</dc:language>
<dc:creator>World Craft</dc:creator>
${descriptionXml}
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="style" href="style.css" media-type="text/css"/>
${items}
</manifest>
<spine>
${spine}
</spine>
</package>`;
}

function buildEpubNav(
  manifest: WritingExportPackage,
  chapters: readonly WritingExportPackageChapter[],
): string {
  const title = manifest.title.trim();
  const items = chapters
    .map(
      (chapter, index) =>
        `<li><a href="chapter-${index + 1}.xhtml">${escapeXml(
          chapterLabel(chapter, index + 1),
        )}</a></li>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="es" xml:lang="es">
<head>
<meta charset="utf-8"/>
<title>${escapeXml(title.length > 0 ? title : 'Manuscrito')}</title>
</head>
<body>
<nav epub:type="toc" id="toc">
<h1>Índice</h1>
<ol>
${items}
</ol>
</nav>
</body>
</html>`;
}

/**
 * Identificador estable del libro: FNV-1a de 32 bits sobre el manifiesto.
 *
 * No es criptografía: solo busca que dos exportaciones del mismo contenido
 * compartan identificador y que uno distinto cambie.
 */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }

  return hash.toString(16).padStart(8, '0');
}

/** Fecha W3CDTF en UTC, sin milisegundos: `YYYY-MM-DDTHH:mm:ssZ`. */
function formatW3cDateTime(date: Date): string {
  return `${date.toISOString().slice(0, 19)}Z`;
}

/** Milímetros por pulgada: `printToPDF` mide la hoja y los márgenes así. */
const MM_PER_INCH = 25.4;

/**
 * Compone el HTML completo del libro para imprimirlo a PDF.
 *
 * Es pura: normaliza las opciones, escapa todo texto del usuario y delega el
 * cuerpo de cada capítulo en el serializador XHTML. El tamaño de hoja y los
 * márgenes no se declaran aquí: los aplica `printToPDF`.
 */
export function buildWritingPdfHtml(
  manifest: WritingExportPackage,
  options?: WritingPdfExportOptions | null,
): string {
  const settings = normalizeWritingPdfExportOptions(options);
  const title = manifest.title.trim();
  const description = (manifest.description ?? '').trim();
  const body: string[] = [];

  if (title.length > 0) {
    body.push(`<h1 class="book-title">${escapeXml(title)}</h1>`);
  }

  if (description.length > 0) {
    body.push(`<p class="book-description">${escapeXml(description)}</p>`);
  }

  manifest.chapters.forEach((chapter, index) => {
    body.push(
      buildWritingPdfChapterHtml(
        chapter,
        index + 1,
        settings,
        manifest.sceneMarker,
      ),
    );
  });

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8"/>
<title>${escapeXml(title.length > 0 ? title : 'Manuscrito')}</title>
<style>
${buildWritingPdfStyles(settings)}
</style>
</head>
<body>
${body.join('\n')}
</body>
</html>`;
}

function buildWritingPdfChapterHtml(
  chapter: WritingExportPackageChapter,
  position: number,
  settings: WritingPdfExportSettings,
  sceneMarker?: string,
): string {
  const parts: string[] = [];
  const summary = (chapter.summary ?? '').trim();

  if (settings.includeChapterTitles) {
    parts.push(
      `<h2 class="chapter-title">${escapeXml(
        chapterLabel(chapter, position),
      )}</h2>`,
    );
  }

  if (summary.length > 0) {
    parts.push(`<p class="chapter-summary">${escapeXml(summary)}</p>`);
  }

  parts.push(serializeWritingDocumentXhtml(chapter.document, { sceneMarker }));

  const inner = parts.filter((part) => part.length > 0).join('\n');

  return `<section class="chapter">
${inner}
</section>`;
}

function buildWritingPdfStyles(settings: WritingPdfExportSettings): string {
  // Sin regla `@page`: la hoja y los márgenes los fija `printToPDF`.
  const chapterBreak = settings.pageBreakBetweenChapters
    ? `
.chapter + .chapter {
  break-before: page;
}
`
    : '';

  return `body {
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 12pt;
  line-height: 1.6;
  margin: 0;
}

h1,
h2,
h3,
h4,
h5,
h6 {
  break-after: avoid;
  line-height: 1.25;
}

p {
  margin: 0 0 0.8em;
  orphans: 3;
  widows: 3;
}

ul,
ol {
  margin: 0 0 0.8em;
  padding-left: 1.5em;
}

li {
  margin-bottom: 0.25em;
}

blockquote {
  border-left: 3px solid #999999;
  margin: 1em 0;
  padding-left: 1em;
  font-style: italic;
}

hr {
  border: none;
  border-top: 1px solid #999999;
  margin: 1.5em 0;
}

.book-title {
  font-size: 2em;
  margin: 0 0 0.5em;
  text-align: center;
}

.book-description {
  font-style: italic;
  color: #555555;
  margin: 0 0 2em;
  text-align: center;
}

.chapter-title {
  font-size: 1.5em;
  margin: 1.5em 0 0.5em;
}

.chapter-summary {
  font-style: italic;
  color: #555555;
  margin: 0 0 1em;
}

.scene-separator {
  margin: 1.5em 0;
  text-align: center;
  break-inside: avoid;
}

.scene-separator-line {
  border-top: 1px solid #999999;
  display: inline-block;
  vertical-align: middle;
  width: 25%;
}

.scene-separator-marker {
  background: none;
  display: inline-block;
  padding: 0 1em;
  vertical-align: middle;
}
${chapterBreak}`;
}

/**
 * Compone e imprime el manifiesto del libro como PDF.
 *
 * La entrada ya se validó antes del diálogo; si aun así no parsea, si la
 * impresión falla o si devuelve bytes vacíos, se lanza un error estable y no
 * se escribe nada: nunca queda un PDF parcial en disco.
 */
async function generateWritingPdfContent(
  content: Uint8Array,
  settings: WritingPdfExportSettings,
  printer: WritingPdfPrinter,
): Promise<Uint8Array> {
  const manifest = parseWritingExportPackage(content);

  if (manifest === null) {
    throw new WritingExportError('WRITING_EXPORT_INVALID_INPUT');
  }

  const html = buildWritingPdfHtml(manifest, settings);
  const data = await printWritingPdf(printer, { html, settings });

  if (!(data instanceof Uint8Array) || data.byteLength === 0) {
    throw new WritingExportError('WRITING_EXPORT_PDF_FAILED');
  }

  return data;
}

/**
 * Imprime el HTML con el puerto y envuelve cualquier fallo.
 *
 * El error original viaja como causa; hacia fuera solo se expone un código
 * estable para que la impresión nunca filtre detalles internos.
 */
async function printWritingPdf(
  printer: WritingPdfPrinter,
  request: WritingPdfPrintRequest,
): Promise<Uint8Array> {
  try {
    return await printer.print(request);
  } catch (error) {
    throw new WritingExportError('WRITING_EXPORT_PDF_FAILED', {
      cause: error,
    });
  }
}

/**
 * Crea la impresora PDF real sobre una ventana oculta.
 *
 * La ventana no se muestra, queda aislada del proceso principal y sin acceso
 * remoto: el HTML viaja como data URL en memoria y nunca se escribe en disco.
 * Se destruye siempre, también cuando la carga o la impresión fallan.
 */
export function createWritingPdfPrinter(): WritingPdfPrinter {
  return {
    async print({
      html,
      settings,
    }: WritingPdfPrintRequest): Promise<Uint8Array> {
      const window = new BrowserWindow({
        show: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          javascript: false,
          webviewTag: false,
          allowRunningInsecureContent: false,
        },
      });

      try {
        const dataUrl = `data:text/html;charset=utf-8;base64,${Buffer.from(
          html,
          'utf8',
        ).toString('base64')}`;

        await window.loadURL(dataUrl);

        const { widthMm, heightMm } = writingPaperDimensions(
          settings.paperSize,
        );
        const { topMm, rightMm, bottomMm, leftMm } = settings.marginsMm;
        const data = await window.webContents.printToPDF({
          pageSize: {
            width: widthMm / MM_PER_INCH,
            height: heightMm / MM_PER_INCH,
          },
          margins: {
            top: topMm / MM_PER_INCH,
            right: rightMm / MM_PER_INCH,
            bottom: bottomMm / MM_PER_INCH,
            left: leftMm / MM_PER_INCH,
          },
          printBackground: true,
        });

        return new Uint8Array(data);
      } finally {
        // La ventana oculta se cierra pase lo que pase.
        if (!window.isDestroyed()) {
          window.destroy();
        }
      }
    },
  };
}

/**
 * Crea el servicio real.
 *
 * `documentsDir` debe ser una ruta absoluta utilizable; si no, el servicio
 * queda inerte con un error controlado (el diálogo no se abre).
 */
export function createWritingExportService(
  options: WritingExportServiceOptions,
): WritingExportService {
  if (
    typeof options.documentsDir !== 'string' ||
    options.documentsDir.trim().length === 0 ||
    options.documentsDir.includes('\0')
  ) {
    throw new WritingExportError('WRITING_EXPORT_UNAVAILABLE');
  }

  const fs: WritingExportFileSystem = {
    writeFile: (filePath, content) =>
      writeFile(filePath, content, { mode: 0o600 }),
    rename: (from, to) => rename(from, to),
    remove: (filePath) => rm(filePath, { force: true }),
    ...options.fs,
  };
  const randomToken =
    options.randomToken ?? (() => randomBytes(6).toString('hex'));
  const now = options.now ?? (() => new Date());
  const documentsDir = options.documentsDir;
  const pdfSettings = normalizeWritingPdfExportOptions(options.pdfOptions);
  const pdfPrinter = options.pdfPrinter ?? createWritingPdfPrinter();

  return {
    async export(input: WritingExportInput): Promise<WritingExportResult> {
      assertValidWritingExportInput(input);

      const fileName = buildWritingExportFileName(
        input.format,
        input.suggestedName,
      );
      const result = await options.showSaveDialog({
        title: WRITING_EXPORT_DIALOG_TITLE,
        defaultPath: join(documentsDir, fileName),
        filters: writingExportDialogFilters(input.format),
      });

      if (
        result.canceled ||
        result.filePath === undefined ||
        result.filePath.trim().length === 0
      ) {
        return { status: 'cancelled' };
      }

      const targetPath = ensureWritingExportExtension(
        input.format,
        result.filePath,
      );
      const temporaryPath = `${targetPath}.${randomToken()}.tmp`;

      try {
        let content = input.content;

        if (isWritingExportPackageFormat(input.format)) {
          content = await packageWritingContent(
            input.format,
            input.content,
            now(),
          );
        } else if (input.format === 'pdf') {
          content = await generateWritingPdfContent(
            input.content,
            pdfSettings,
            pdfPrinter,
          );
        }

        await fs.writeFile(temporaryPath, content);
        await fs.rename(temporaryPath, targetPath);
      } catch (error) {
        try {
          await fs.remove(temporaryPath);
        } catch {
          // La limpieza no debe ocultar el fallo original.
        }

        // Un error ya tipado conserva su código; cualquier fallo del
        // empaquetado o del disco se traduce a uno estable de exportación.
        throw error instanceof WritingExportError
          ? error
          : new WritingExportError('WRITING_EXPORT_WRITE_FAILED');
      }

      return { status: 'saved', fileName: basename(targetPath) };
    },
  };
}

/** Servicio inerte para modo seguro o composición incompleta. */
export function createUnavailableWritingExportService(): WritingExportService {
  return {
    async export(): Promise<WritingExportResult> {
      throw new WritingExportError('WRITING_EXPORT_UNAVAILABLE');
    },
  };
}

/** Construye el puerto de diálogos nativos sobre la ventana principal. */
export function createWritingExportDialogPorts(
  getWindow: () => BrowserWindow | null,
): WritingExportDialogPorts {
  return {
    async showSaveDialog(
      options: WritingSaveDialogOptions,
    ): Promise<WritingSaveDialogResult> {
      const electronOptions: SaveDialogOptions = {
        title: options.title,
        defaultPath: options.defaultPath,
        filters: options.filters.map((filter) => ({
          name: filter.name,
          extensions: [...filter.extensions],
        })),
      };
      const window = getWindow();
      const result =
        window === null
          ? await dialog.showSaveDialog(electronOptions)
          : await dialog.showSaveDialog(window, electronOptions);

      return {
        canceled: result.canceled,
        ...(result.filePath === undefined ? {} : { filePath: result.filePath }),
      };
    },
  };
}
