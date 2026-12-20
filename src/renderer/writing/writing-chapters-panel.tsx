/**
 * Panel de capítulos de la sección de Escritura.
 *
 * Es presentacional: recibe la lista, el capítulo activo y los callbacks, y
 * posee solo el estado de sus dos diálogos (renombrar y eliminar). No llama a
 * la API ni decide qué capítulo queda activo; eso vive en `WritingPage`.
 */
import { useState } from 'react';

import {
  WRITING_CHAPTER_TITLE_MAX_LENGTH,
  type WritingChapterMoveDirection,
  type WritingChapterSummary,
} from '../../shared/contracts/writing';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { IconButton } from '../components/icon-button';
import { Panel } from '../components/panel';
import { TextField } from '../components/text-field';
import { useI18n } from '../i18n/provider';
import { cx } from '../lib/class-names';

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

/** Icono de flecha hacia arriba para subir un capítulo. */
function MoveUpIcon() {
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
      <path d="M10 16V4" />
      <path d="M5.5 8.5L10 4l4.5 4.5" />
    </svg>
  );
}

/** Icono de flecha hacia abajo para bajar un capítulo. */
function MoveDownIcon() {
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
      <path d="M10 4v12" />
      <path d="M5.5 11.5L10 16l4.5-4.5" />
    </svg>
  );
}

/** Icono de papelera para eliminar un capítulo. */
function RemoveIcon() {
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
      <path d="M4 6h12" />
      <path d="M8 6V4h4v2" />
      <path d="M6 6l1 10h6l1-10" />
    </svg>
  );
}

export interface WritingChaptersPanelProps {
  readonly chapters: readonly WritingChapterSummary[];
  readonly activeChapterId: string | null;
  /** Deshabilita toda acción mientras hay una mutación pendiente. */
  readonly busy?: boolean;
  /**
   * Variante compacta para la columna del capítulo.
   *
   * Pinta filas breves (título, palabras y activo) con el alta de capítulos y
   * sin las acciones ni los diálogos de renombrar o eliminar: esos viven en la
   * portada del libro y no se duplican aquí.
   */
  readonly compact?: boolean;
  readonly onSelect: (chapterId: string) => void;
  readonly onCreate: () => void;
  readonly onRename?: ((chapterId: string, title: string) => void) | undefined;
  readonly onMove?:
    | ((chapterId: string, direction: WritingChapterMoveDirection) => void)
    | undefined;
  readonly onDelete?: ((chapterId: string) => void) | undefined;
}

/**
 * Lista de capítulos con sus acciones y diálogos, o su variante compacta.
 *
 * La selección se marca con `aria-current`; subir y bajar se deshabilitan en
 * los extremos y todas las acciones se bloquean con `busy`. El título se
 * valida al enviar (no vacío y dentro del máximo del contrato) y los errores
 * se enlazan al campo, no solo se pintan. En la variante compacta solo se
 * pinta la lista breve y el alta: las acciones llegan como callbacks opcionales
 * y, sin ellas, no se montan sus botones ni sus diálogos.
 */
export function WritingChaptersPanel({
  chapters,
  activeChapterId,
  busy = false,
  compact = false,
  onSelect,
  onCreate,
  onRename,
  onMove,
  onDelete,
}: WritingChaptersPanelProps) {
  const { messages, formats } = useI18n();
  const writing = messages.writing;
  const maxLength = formats.formatNumber(WRITING_CHAPTER_TITLE_MAX_LENGTH);

  const [renameTargetId, setRenameTargetId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] =
    useState<WritingChapterSummary | null>(null);

  const openRename = (chapter: WritingChapterSummary): void => {
    setRenameTargetId(chapter.id);
    setRenameValue(chapter.title);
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
    if (renameTargetId === null || busy || onRename === undefined) {
      return;
    }

    const title = renameValue.trim();

    if (title.length === 0) {
      setRenameError(writing.chapters.renameRequired);
      return;
    }

    if (title.length > WRITING_CHAPTER_TITLE_MAX_LENGTH) {
      setRenameError(writing.chapters.renameTooLong(maxLength));
      return;
    }

    onRename(renameTargetId, title);
    setRenameTargetId(null);
    setRenameError(null);
  };

  const confirmRemove = (): void => {
    if (removeTarget === null || busy || onDelete === undefined) {
      return;
    }

    onDelete(removeTarget.id);
    setRemoveTarget(null);
  };

  const showActions =
    onRename !== undefined || onMove !== undefined || onDelete !== undefined;

  const list =
    chapters.length === 0 ? (
      <p className="wc-page__note">{writing.chapters.empty}</p>
    ) : (
      <ul
        className={cx(
          'wc-writing-chapter-list',
          compact && 'wc-writing-chapter-list--compact',
        )}
        aria-label={writing.chapters.listLabel}
        aria-busy={busy || undefined}
      >
        {chapters.map((chapter, index) => {
          const isActive = chapter.id === activeChapterId;
          const isFirst = index === 0;
          const isLast = index === chapters.length - 1;

          return (
            <li className="wc-writing-chapter-list__item" key={chapter.id}>
              <div className="wc-writing-chapter">
                <button
                  type="button"
                  className="wc-writing-chapter__select"
                  aria-current={isActive ? 'true' : undefined}
                  disabled={busy}
                  onClick={() => {
                    onSelect(chapter.id);
                  }}
                >
                  <span className="wc-writing-chapter__title">
                    {chapter.title}
                  </span>
                  {compact ||
                  chapter.summary === undefined ||
                  chapter.summary.length === 0 ? null : (
                    <span className="wc-writing-chapter__summary">
                      {chapter.summary}
                    </span>
                  )}
                  <span className="wc-writing-chapter__meta">
                    {compact ? (
                      formats.plural(
                        chapter.wordCount,
                        writing.chapters.wordCount,
                      )
                    ) : (
                      <>
                        {writing.chapters.position(
                          formats.formatNumber(index + 1),
                        )}
                        {' · '}
                        {formats.plural(
                          chapter.wordCount,
                          writing.chapters.wordCount,
                        )}
                      </>
                    )}
                  </span>
                </button>
                {compact || !showActions ? null : (
                  <div className="wc-writing-chapter__actions">
                    {onRename === undefined ? null : (
                      <IconButton
                        label={writing.chapters.renameNamed(chapter.title)}
                        icon={<RenameIcon />}
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          openRename(chapter);
                        }}
                      />
                    )}
                    {onMove === undefined ? null : (
                      <>
                        <IconButton
                          label={writing.chapters.moveUpNamed(chapter.title)}
                          icon={<MoveUpIcon />}
                          size="sm"
                          disabled={busy || isFirst}
                          onClick={() => {
                            onMove(chapter.id, 'up');
                          }}
                        />
                        <IconButton
                          label={writing.chapters.moveDownNamed(chapter.title)}
                          icon={<MoveDownIcon />}
                          size="sm"
                          disabled={busy || isLast}
                          onClick={() => {
                            onMove(chapter.id, 'down');
                          }}
                        />
                      </>
                    )}
                    {onDelete === undefined ? null : (
                      <IconButton
                        label={writing.chapters.removeNamed(chapter.title)}
                        icon={<RemoveIcon />}
                        size="sm"
                        variant="danger"
                        disabled={busy}
                        onClick={() => {
                          setRemoveTarget(chapter);
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );

  if (compact) {
    return (
      <div className="wc-writing-chapters-compact">
        {list}
        <Button size="sm" disabled={busy} onClick={onCreate}>
          {writing.chapters.create}
        </Button>
      </div>
    );
  }

  return (
    <>
      <Panel
        title={writing.chapters.panelTitle}
        description={writing.chapters.panelDescription}
        headingLevel={3}
        actions={
          <Button size="sm" disabled={busy} onClick={onCreate}>
            {writing.chapters.create}
          </Button>
        }
      >
        {list}
      </Panel>

      {onRename === undefined ? null : (
        <Dialog
          open={renameTargetId !== null}
          onClose={closeRename}
          title={writing.chapters.renameTitle}
          dismissible={!busy}
          busy={busy}
          actions={
            <>
              <Button variant="ghost" disabled={busy} onClick={closeRename}>
                {writing.chapters.cancel}
              </Button>
              <Button disabled={busy} onClick={submitRename}>
                {writing.chapters.renameSubmit}
              </Button>
            </>
          }
        >
          <TextField
            label={writing.chapters.renameLabel}
            hint={writing.chapters.renameHint(maxLength)}
            error={renameError ?? undefined}
            value={renameValue}
            onChange={(event) => {
              setRenameValue(event.target.value);
              setRenameError(null);
            }}
            maxLength={WRITING_CHAPTER_TITLE_MAX_LENGTH}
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
      )}

      {onDelete === undefined ? null : (
        <Dialog
          open={removeTarget !== null}
          onClose={() => {
            if (!busy) {
              setRemoveTarget(null);
            }
          }}
          title={writing.chapters.removeTitle}
          dismissible={!busy}
          busy={busy}
          actions={
            <>
              <Button
                variant="ghost"
                data-autofocus
                disabled={busy}
                onClick={() => {
                  setRemoveTarget(null);
                }}
              >
                {writing.chapters.cancel}
              </Button>
              <Button variant="danger" disabled={busy} onClick={confirmRemove}>
                {writing.chapters.removeSubmit}
              </Button>
            </>
          }
        >
          {removeTarget === null ? null : (
            <p>{writing.chapters.removeDescription(removeTarget.title)}</p>
          )}
        </Dialog>
      )}
    </>
  );
}
