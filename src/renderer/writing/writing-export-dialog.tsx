/**
 * Diálogo de exportación del libro de escritura.
 *
 * Lee cada capítulo por IPC (`getChapter`), los serializa con el módulo puro
 * `exportWritingBook` y entrega los bytes al proceso principal, que abre el
 * diálogo nativo y escribe el archivo. Un fallo de lectura o de escritura se
 * muestra como error; cancelar el diálogo nativo no lo es: solo cierra. El
 * componente no muta el libro ni sus capítulos y solo toca
 * `window.worldCraft.writing` dentro del envío, para que la portada se pueda
 * probar sin mockear la API.
 */
import { useId, useRef, useState } from 'react';

import {
  WRITING_EXPORT_FILE_NAME_MAX_LENGTH,
  WRITING_EXPORT_FORMATS,
  WRITING_EXPORT_MAX_BYTES,
  type WritingBookSummary,
  type WritingChapterSummary,
  type WritingExportFormat,
} from '../../shared/contracts/writing';
import {
  WRITING_PDF_MARGIN_MAX_MM,
  WRITING_PDF_MARGIN_MIN_MM,
  WRITING_PDF_MARGINS_DEFAULT,
  exportWritingBook,
  isWritingPdfMarginMm,
  type WritingExportChapter,
  type WritingPdfExportOptions,
  type WritingPdfMargins,
} from '../../shared/writing/export';
import {
  WRITING_PAPER_SIZES,
  WRITING_PAPER_SIZE_DEFAULT,
  normalizeWritingPaperSize,
  type WritingPaperSize,
} from '../../shared/writing/paper';
import { Button } from '../components/button';
import { Checkbox } from '../components/checkbox';
import { Dialog } from '../components/dialog';
import { Radio, RadioGroup } from '../components/radio';
import { SelectField } from '../components/select-field';
import { TextField } from '../components/text-field';
import { useI18n } from '../i18n/provider';
import type { MessageCatalog } from '../messages';

/** Problema detectado en el nombre sugerido del archivo. */
type ExportNameIssue = 'required' | 'tooLong' | 'invalid';

type ExportMessages = MessageCatalog['writing']['export'];

/** Campo de margen PDF editable en el diálogo. */
type MarginField = keyof WritingPdfMargins;

/** Texto de cada margen mientras se edita; se valida al enviar. */
type MarginInputs = Readonly<Record<MarginField, string>>;

/** Márgenes en el orden en que se muestran. */
const MARGIN_FIELDS: readonly MarginField[] = [
  'topMm',
  'rightMm',
  'bottomMm',
  'leftMm',
];

/** Caracteres que el proceso principal rechaza en el nombre: `/`, `\` y control. */
const INVALID_NAME_PATTERN = /[/\\\p{Cc}]/u;
const INVALID_NAME_PATTERN_GLOBAL = /[/\\\p{Cc}]/gu;
const SPACE_RUN_PATTERN = /\s+/gu;

export interface WritingExportDialogProps {
  readonly book: WritingBookSummary;
  readonly chapters: readonly WritingChapterSummary[];
  readonly onClose: () => void;
}

/**
 * Deriva el nombre por defecto del título del libro.
 *
 * Sustituye los separadores de ruta y los caracteres de control por espacio,
 * colapsa los espacios repetidos, recorta y limita a la longitud admitida. Si
 * el título solo tenía caracteres no válidos se usa el nombre de reserva.
 */
function exportNameFromTitle(title: string, fallback: string): string {
  const cleaned = title
    .replace(INVALID_NAME_PATTERN_GLOBAL, ' ')
    .replace(SPACE_RUN_PATTERN, ' ')
    .trim()
    .slice(0, WRITING_EXPORT_FILE_NAME_MAX_LENGTH)
    .trim();

  return cleaned.length > 0 ? cleaned : fallback;
}

/** Comprueba el nombre ya recortado contra las reglas del proceso principal. */
function validateExportName(name: string): ExportNameIssue | null {
  if (name.length === 0) {
    return 'required';
  }

  if (name.length > WRITING_EXPORT_FILE_NAME_MAX_LENGTH) {
    return 'tooLong';
  }

  if (INVALID_NAME_PATTERN.test(name)) {
    return 'invalid';
  }

  return null;
}

function exportNameError(
  issue: ExportNameIssue,
  copy: ExportMessages,
  maxLength: string,
): string {
  if (issue === 'required') {
    return copy.nameRequired;
  }

  if (issue === 'tooLong') {
    return copy.nameTooLong(maxLength);
  }

  return copy.nameInvalid;
}

/** Texto inicial de los campos de margen a partir de sus valores. */
function marginInputsFrom(margins: WritingPdfMargins): MarginInputs {
  return {
    topMm: String(margins.topMm),
    rightMm: String(margins.rightMm),
    bottomMm: String(margins.bottomMm),
    leftMm: String(margins.leftMm),
  };
}

/**
 * Lee un margen escrito por la persona.
 *
 * Cadena vacía, texto no numérico o un valor fuera del rango admitido devuelve
 * `null`: el error se muestra en el propio campo al enviar.
 */
function parseMarginMm(value: string): number | null {
  const trimmed = value.trim();

  if (trimmed.length === 0) {
    return null;
  }

  const parsed = Number(trimmed);

  return isWritingPdfMarginMm(parsed) ? parsed : null;
}

/** Márgenes válidos, o `null` si algún campo no lo es. */
function parseMargins(inputs: MarginInputs): WritingPdfMargins | null {
  const topMm = parseMarginMm(inputs.topMm);
  const rightMm = parseMarginMm(inputs.rightMm);
  const bottomMm = parseMarginMm(inputs.bottomMm);
  const leftMm = parseMarginMm(inputs.leftMm);

  if (
    topMm === null ||
    rightMm === null ||
    bottomMm === null ||
    leftMm === null
  ) {
    return null;
  }

  return { topMm, rightMm, bottomMm, leftMm };
}

/** Mensaje de error por cada margen inválido. */
function marginErrorsFor(
  inputs: MarginInputs,
  message: string,
): Partial<Record<MarginField, string>> {
  const errors: Partial<Record<MarginField, string>> = {};

  for (const field of MARGIN_FIELDS) {
    if (parseMarginMm(inputs[field]) === null) {
      errors[field] = message;
    }
  }

  return errors;
}

/**
 * Diálogo de exportación del libro activo a Markdown, texto, DOCX, EPUB o PDF.
 *
 * Se monta solo mientras está abierto. Al enviar bloquea el diálogo, pide el
 * detalle de cada capítulo en orden, compone la carga del formato (manuscrito o
 * manifiesto del libro), comprueba que no está vacía ni supera el máximo y
 * delega la escritura en el proceso principal. Solo con el formato PDF se
 * ofrecen el tamaño de papel y los márgenes: se validan antes de leer ningún
 * capítulo y viajan como `options.pdf` al serializador.
 */
export function WritingExportDialog({
  book,
  chapters,
  onClose,
}: WritingExportDialogProps) {
  const { messages, formats } = useI18n();
  const copy = messages.writing.export;
  const maxLength = formats.formatNumber(WRITING_EXPORT_FILE_NAME_MAX_LENGTH);
  const minMargin = formats.formatNumber(WRITING_PDF_MARGIN_MIN_MM);
  const maxMargin = formats.formatNumber(WRITING_PDF_MARGIN_MAX_MM);
  const marginsHintId = useId();

  const [format, setFormat] = useState<WritingExportFormat>('markdown');
  const [paperSize, setPaperSize] = useState<WritingPaperSize>(
    WRITING_PAPER_SIZE_DEFAULT,
  );
  const [margins, setMargins] = useState<MarginInputs>(() =>
    marginInputsFrom(WRITING_PDF_MARGINS_DEFAULT),
  );
  const [marginErrors, setMarginErrors] = useState<
    Partial<Record<MarginField, string>>
  >({});
  const [name, setName] = useState(() =>
    exportNameFromTitle(book.title, copy.defaultName),
  );
  const [omitEmptyChapters, setOmitEmptyChapters] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  // Guardia síncrona: el estado de React llega tarde a un doble Enter o clic.
  const submittingRef = useRef(false);

  const submit = async (): Promise<void> => {
    if (submittingRef.current) {
      return;
    }

    const suggestedName = name.trim();
    const issue = validateExportName(suggestedName);

    if (issue !== null) {
      setNameError(exportNameError(issue, copy, maxLength));
      return;
    }

    let pdfOptions: WritingPdfExportOptions | undefined;

    if (format === 'pdf') {
      const marginsMm = parseMargins(margins);

      if (marginsMm === null) {
        const message = copy.pdfMarginInvalid(minMargin, maxMargin);

        setMarginErrors(marginErrorsFor(margins, message));
        return;
      }

      pdfOptions = { paperSize, marginsMm };
    }

    submittingRef.current = true;
    setPending(true);
    setError(null);
    setNameError(null);
    setMarginErrors({});

    try {
      const api = window.worldCraft.writing;
      const entries: WritingExportChapter[] = [];
      const ordered = [...chapters].sort(
        (left, right) => left.orderIndex - right.orderIndex,
      );

      for (const chapter of ordered) {
        const result = await api.getChapter({
          worldId: book.worldId,
          bookId: book.id,
          chapterId: chapter.id,
        });

        if (!result.ok) {
          setError(copy.error);
          return;
        }

        // Un capítulo borrado entre la lista y la lectura se omite.
        if (result.data === null) {
          continue;
        }

        entries.push({
          title: result.data.title,
          summary: result.data.summary,
          orderIndex: result.data.orderIndex,
          document: result.data.document,
        });
      }

      const payload = exportWritingBook(
        { title: book.title, description: book.description },
        entries,
        format,
        { omitEmptyChapters, pdf: pdfOptions },
      );
      const content = new TextEncoder().encode(payload);

      if (content.byteLength === 0) {
        setError(copy.emptyError);
        return;
      }

      if (content.byteLength > WRITING_EXPORT_MAX_BYTES) {
        setError(copy.tooLargeError);
        return;
      }

      const result = await api.export({ format, suggestedName, content });

      if (!result.ok) {
        setError(copy.error);
        return;
      }

      // `saved` y `cancelled` cierran igual: cancelar no es un error.
      onClose();
    } catch {
      // Un rechazo inesperado del IPC se comunica como error, no se silencia.
      setError(copy.error);
    } finally {
      submittingRef.current = false;
      setPending(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => {
        if (!pending) {
          onClose();
        }
      }}
      title={copy.dialogTitle}
      dismissible={!pending}
      busy={pending}
      actions={
        <>
          <Button variant="ghost" disabled={pending} onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button
            loading={pending}
            onClick={() => {
              void submit();
            }}
          >
            {copy.submit}
          </Button>
        </>
      }
    >
      <RadioGroup legend={copy.formatLegend}>
        {WRITING_EXPORT_FORMATS.map((value) => (
          <Radio
            key={value}
            label={copy.formats[value]}
            value={value}
            checked={format === value}
            onChange={() => {
              setFormat(value);
              setMarginErrors({});
            }}
            disabled={pending}
          />
        ))}
      </RadioGroup>

      {format === 'pdf' ? (
        <>
          <SelectField
            label={copy.pdfPaperSize}
            options={WRITING_PAPER_SIZES.map((size) => ({
              value: size,
              label: copy.pdfPaperSizes[size],
            }))}
            value={paperSize}
            onChange={(event) => {
              setPaperSize(normalizeWritingPaperSize(event.target.value));
            }}
            disabled={pending}
          />

          <fieldset className="wc-field-group" aria-describedby={marginsHintId}>
            <legend className="wc-field__label">{copy.pdfMarginsLegend}</legend>
            <p className="wc-field__hint" id={marginsHintId}>
              {copy.pdfMarginHint(minMargin, maxMargin)}
            </p>
            <div className="wc-form-grid">
              {MARGIN_FIELDS.map((field) => (
                <TextField
                  key={field}
                  type="number"
                  label={copy.pdfMargins[field]}
                  value={margins[field]}
                  error={marginErrors[field]}
                  disabled={pending}
                  onChange={(event) => {
                    const value = event.target.value;

                    setMargins((current) => ({ ...current, [field]: value }));
                    setMarginErrors((current) => {
                      if (current[field] === undefined) {
                        return current;
                      }

                      const next = { ...current };

                      delete next[field];

                      return next;
                    });
                  }}
                />
              ))}
            </div>
          </fieldset>
        </>
      ) : null}

      <TextField
        label={copy.nameLabel}
        hint={copy.nameHint(maxLength)}
        error={nameError ?? undefined}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          setNameError(null);
        }}
        maxLength={WRITING_EXPORT_FILE_NAME_MAX_LENGTH}
        autoFocusOnOpen
        disabled={pending}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void submit();
          }
        }}
      />

      <Checkbox
        label={copy.omitEmptyLabel}
        hint={copy.omitEmptyHint}
        checked={omitEmptyChapters}
        onChange={(event) => {
          setOmitEmptyChapters(event.target.checked);
        }}
        disabled={pending}
      />

      {pending ? (
        <p className="wc-page__note" role="status">
          {copy.pending}
        </p>
      ) : null}

      {error !== null ? (
        <p className="wc-form__error" role="alert">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
