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
import { useRef, useState } from 'react';

import {
  WRITING_EXPORT_FILE_NAME_MAX_LENGTH,
  WRITING_EXPORT_FORMATS,
  WRITING_EXPORT_MAX_BYTES,
  type WritingBookSummary,
  type WritingChapterSummary,
  type WritingExportFormat,
} from '../../shared/contracts/writing';
import {
  exportWritingBook,
  type WritingExportChapter,
} from '../../shared/writing/export';
import { Button } from '../components/button';
import { Checkbox } from '../components/checkbox';
import { Dialog } from '../components/dialog';
import { Radio, RadioGroup } from '../components/radio';
import { TextField } from '../components/text-field';
import { useI18n } from '../i18n/provider';
import type { MessageCatalog } from '../messages';

/** Problema detectado en el nombre sugerido del archivo. */
type ExportNameIssue = 'required' | 'tooLong' | 'invalid';

type ExportMessages = MessageCatalog['writing']['export'];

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

/**
 * Diálogo de exportación del libro activo a Markdown, texto, DOCX o EPUB.
 *
 * Se monta solo mientras está abierto. Al enviar bloquea el diálogo, pide el
 * detalle de cada capítulo en orden, compone la carga del formato (manuscrito o
 * manifiesto del libro), comprueba que no está vacía ni supera el máximo y
 * delega la escritura en el proceso principal.
 */
export function WritingExportDialog({
  book,
  chapters,
  onClose,
}: WritingExportDialogProps) {
  const { messages, formats } = useI18n();
  const copy = messages.writing.export;
  const maxLength = formats.formatNumber(WRITING_EXPORT_FILE_NAME_MAX_LENGTH);

  const [format, setFormat] = useState<WritingExportFormat>('markdown');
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

    submittingRef.current = true;
    setPending(true);
    setError(null);
    setNameError(null);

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
        { omitEmptyChapters },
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
            }}
            disabled={pending}
          />
        ))}
      </RadioGroup>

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
