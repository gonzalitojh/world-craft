/**
 * Panel de libros de la sección de Escritura.
 *
 * Es presentacional: recibe la lista, el libro activo y los callbacks, y posee
 * solo el estado de su diálogo de renombrado. No llama a la API ni decide qué
 * libro queda activo; eso vive en `WritingPage`.
 */
import { useState } from 'react';

import {
  WRITING_BOOK_TITLE_MAX_LENGTH,
  type WritingBookSummary,
} from '../../shared/contracts/writing';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { IconButton } from '../components/icon-button';
import { Panel } from '../components/panel';
import { TextField } from '../components/text-field';
import { useI18n } from '../i18n/provider';

/** Icono de lápiz para renombrar. */
function RenameIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      <path d="M3.5 16.5l1-4 9-9 3 3-9 9-4 1z" />
      <path d="M11.5 5.5l3 3" />
    </svg>
  );
}

export interface WritingBooksPanelProps {
  readonly books: readonly WritingBookSummary[];
  readonly activeBookId: string | null;
  /** Deshabilita toda acción mientras hay una mutación pendiente. */
  readonly busy?: boolean;
  readonly onSelect: (bookId: string) => void;
  readonly onCreate: () => void;
  readonly onRename: (bookId: string, title: string) => void;
}

/**
 * Lista de libros con sus acciones y su diálogo de renombrado.
 *
 * La selección se marca con `aria-current` y todas las acciones se bloquean
 * con `busy`. El título se valida al enviar (no vacío y dentro del máximo del
 * contrato) y el error se enlaza al campo, no solo se pinta.
 */
export function WritingBooksPanel({
  books,
  activeBookId,
  busy = false,
  onSelect,
  onCreate,
  onRename,
}: WritingBooksPanelProps) {
  const { messages, formats } = useI18n();
  const writing = messages.writing;
  const maxLength = formats.formatNumber(WRITING_BOOK_TITLE_MAX_LENGTH);

  const [renameTargetId, setRenameTargetId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);

  const openRename = (book: WritingBookSummary): void => {
    setRenameTargetId(book.id);
    setRenameValue(book.title);
    setRenameError(null);
  };

  const closeRename = (): void => {
    if (busy) {
      return;
    }

    setRenameTargetId(null);
    setRenameError(null);
  };

  const submitRename = (): void => {
    if (renameTargetId === null || busy) {
      return;
    }

    const title = renameValue.trim();

    if (title.length === 0) {
      setRenameError(writing.books.renameRequired);
      return;
    }

    if (title.length > WRITING_BOOK_TITLE_MAX_LENGTH) {
      setRenameError(writing.books.renameTooLong(maxLength));
      return;
    }

    onRename(renameTargetId, title);
    setRenameTargetId(null);
    setRenameError(null);
  };

  return (
    <>
      <Panel
        title={writing.books.panelTitle}
        description={writing.books.panelDescription}
        headingLevel={3}
        actions={
          <Button size="sm" disabled={busy} onClick={onCreate}>
            {writing.books.create}
          </Button>
        }
      >
        {books.length === 0 ? (
          <p className="wc-page__note">{writing.books.empty}</p>
        ) : (
          <ul
            className="wc-writing-book-list"
            aria-label={writing.books.listLabel}
            aria-busy={busy || undefined}
          >
            {books.map((book) => {
              const isActive = book.id === activeBookId;

              return (
                <li className="wc-writing-book-list__item" key={book.id}>
                  <div className="wc-writing-book">
                    <button
                      type="button"
                      className="wc-writing-book__select"
                      aria-current={isActive ? 'true' : undefined}
                      disabled={busy}
                      onClick={() => {
                        onSelect(book.id);
                      }}
                    >
                      <span className="wc-writing-book__title">
                        {book.title}
                      </span>
                      <span className="wc-writing-book__meta">
                        {formats.plural(
                          book.chapterCount,
                          writing.books.chapterCount,
                        )}
                        {' · '}
                        {formats.plural(
                          book.wordCount,
                          writing.books.wordCount,
                        )}
                      </span>
                    </button>
                    <div className="wc-writing-book__actions">
                      <IconButton
                        label={writing.books.renameNamed(book.title)}
                        icon={<RenameIcon />}
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          openRename(book);
                        }}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Dialog
        open={renameTargetId !== null}
        onClose={closeRename}
        title={writing.books.renameTitle}
        dismissible={!busy}
        busy={busy}
        actions={
          <>
            <Button variant="ghost" disabled={busy} onClick={closeRename}>
              {writing.books.cancel}
            </Button>
            <Button disabled={busy} onClick={submitRename}>
              {writing.books.renameSubmit}
            </Button>
          </>
        }
      >
        <TextField
          label={writing.books.renameLabel}
          hint={writing.books.renameHint(maxLength)}
          error={renameError ?? undefined}
          value={renameValue}
          onChange={(event) => {
            setRenameValue(event.target.value);
            setRenameError(null);
          }}
          maxLength={WRITING_BOOK_TITLE_MAX_LENGTH}
          autoFocusOnOpen
          disabled={busy}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submitRename();
            }
          }}
        />
      </Dialog>
    </>
  );
}
