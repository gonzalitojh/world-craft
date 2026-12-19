/**
 * Notas al margen del capítulo activo.
 *
 * Es el panel lateral plegable de la página de capítulo donde se anotan dudas,
 * giros o recordatorios de trabajo: alta rápida, edición en línea, marcar
 * resuelta (y reabrir) y eliminación con confirmación. Las notas son metadatos
 * del capítulo, no parte de su documento exportable, así que ninguna acción de
 * este panel toca el editor.
 *
 * La página es dueña de la lista y del plegado: el panel recibe las notas ya
 * leídas y avisa con `onChanged` tras cada mutación para que solo se recarguen
 * ellas. El estado transitorio (borrador, edición, confirmación y errores) vive
 * aquí y se reinicia al cambiar de capítulo porque la página lo remonta con una
 * clave por capítulo.
 */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';

import {
  WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH,
  type WritingMarginNote,
} from '../../shared/contracts/writing';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { EmptyState } from '../components/empty-state';
import { Skeleton, SkeletonText } from '../components/skeleton';
import { TextAreaField } from '../components/text-area-field';
import { useI18n } from '../i18n/provider';

/** Estado de la lectura de notas que la página entrega al panel. */
export type MarginNotesStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface WritingMarginNotesProps {
  /** Mundo del capítulo; viaja en cada operación de la API. */
  readonly worldId: string;
  /** Capítulo activo; define a qué notas pertenecen las operaciones. */
  readonly chapterId: string;
  /** Plegado del panel; la página lo conserva entre cambios de capítulo. */
  readonly open: boolean;
  readonly onToggle: (open: boolean) => void;
  /** Notas del capítulo activo, en el orden que decide el panel. */
  readonly notes: readonly WritingMarginNote[];
  readonly status: MarginNotesStatus;
  /** Reintenta la lectura tras un error de IPC. */
  readonly onRetry: () => void;
  /** Tras una mutación correcta: la página recarga solo las notas. */
  readonly onChanged: () => void;
}

/** Edición en línea de una nota. */
interface NoteEdit {
  readonly noteId: string;
  readonly text: string;
  readonly error: string | null;
}

/** Operación en curso: bloquea el resto y pinta solo su indicador. */
type PendingAction =
  | { readonly kind: 'create' }
  | { readonly kind: 'edit' }
  | { readonly kind: 'resolve'; readonly noteId: string }
  | { readonly kind: 'remove' };

/** Recorte corto del texto para nombres accesibles y confirmaciones. */
const EXCERPT_MAX_LENGTH = 60;

function excerpt(text: string): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();

  return collapsed.length <= EXCERPT_MAX_LENGTH
    ? collapsed
    : `${collapsed.slice(0, EXCERPT_MAX_LENGTH - 1)}…`;
}

/**
 * Replica el orden del servidor: pendientes antes que resueltas, más recientes
 * primero y, a igualdad, por id descendente.
 */
function orderNotes(
  notes: readonly WritingMarginNote[],
): readonly WritingMarginNote[] {
  return [...notes].sort((left, right) => {
    if (left.resolved !== right.resolved) {
      return left.resolved ? 1 : -1;
    }

    if (left.createdAt !== right.createdAt) {
      return right.createdAt - left.createdAt;
    }

    return left.id < right.id ? 1 : left.id > right.id ? -1 : 0;
  });
}

/** Aplica un error a la edición solo si sigue siendo la misma nota. */
function editWithError(
  edit: NoteEdit | null,
  noteId: string,
  error: string | null,
): NoteEdit | null {
  return edit !== null && edit.noteId === noteId ? { ...edit, error } : edit;
}

/**
 * Panel de notas al margen con alta, edición, resolución y eliminación.
 *
 * Las notas resueltas no desaparecen: quedan al final con su insignia y se
 * pueden reabrir. El texto escrito nunca se pierde ante un error; solo se
 * limpia cuando la operación correspondiente termina bien.
 */
export function WritingMarginNotes({
  worldId,
  chapterId,
  open,
  onToggle,
  notes,
  status,
  onRetry,
  onChanged,
}: WritingMarginNotesProps) {
  const { messages, formats } = useI18n();
  const notesText = messages.writing.marginNotes;
  const api = window.worldCraft.writing;

  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [editing, setEditing] = useState<NoteEdit | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<WritingMarginNote | null>(
    null,
  );
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  // Guardia síncrona de las mutaciones: el estado de React llega tarde a un
  // doble clic o a dos Enter seguidos.
  const pendingRef = useRef(false);
  // Una respuesta que llega tras desmontar no escribe estado ni avisa.
  const mountedRef = useRef(true);

  const titleId = useId();
  const bodyId = useId();
  const maxLength = formats.formatNumber(WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH);
  const ordered = useMemo(() => orderNotes(notes), [notes]);
  const busy = pending !== null;

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  const beginPending = (action: PendingAction): boolean => {
    if (pendingRef.current) {
      return false;
    }

    pendingRef.current = true;
    setPending(action);
    return true;
  };

  const endPending = (): void => {
    pendingRef.current = false;
    setPending(null);
  };

  const submitCreate = async (): Promise<void> => {
    const text = draft.trim();

    if (text.length === 0) {
      setDraftError(notesText.compose.required);
      return;
    }

    if (text.length > WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH) {
      setDraftError(notesText.compose.tooLong(maxLength));
      return;
    }

    if (!beginPending({ kind: 'create' })) {
      return;
    }

    setDraftError(null);
    setActionError(null);
    const result = await api.createMarginNote({ worldId, chapterId, text });
    endPending();

    if (!mountedRef.current) {
      return;
    }

    if (!result.ok) {
      setDraftError(notesText.compose.error);
      return;
    }

    // El texto solo se limpia tras el éxito: un error nunca lo pierde.
    setDraft('');
    onChanged();
  };

  const startEdit = (note: WritingMarginNote): void => {
    // Una edición abierta no se reemplaza: se perdería el texto sin guardar.
    if (pendingRef.current || editing !== null) {
      return;
    }

    setEditing({ noteId: note.id, text: note.text, error: null });
  };

  const cancelEdit = (): void => {
    if (pendingRef.current) {
      return;
    }

    setEditing(null);
  };

  const submitEdit = async (): Promise<void> => {
    if (editing === null) {
      return;
    }

    const noteId = editing.noteId;
    const text = editing.text.trim();

    if (text.length === 0) {
      setEditing((current) =>
        editWithError(current, noteId, notesText.edit.required),
      );
      return;
    }

    if (text.length > WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH) {
      setEditing((current) =>
        editWithError(current, noteId, notesText.edit.tooLong(maxLength)),
      );
      return;
    }

    if (!beginPending({ kind: 'edit' })) {
      return;
    }

    setActionError(null);
    const result = await api.updateMarginNote({
      worldId,
      chapterId,
      noteId,
      text,
    });
    endPending();

    if (!mountedRef.current) {
      return;
    }

    if (!result.ok) {
      setEditing((current) =>
        editWithError(current, noteId, notesText.edit.error),
      );
      return;
    }

    if (result.data === null) {
      setEditing((current) =>
        editWithError(current, noteId, notesText.missing),
      );
      return;
    }

    setEditing(null);
    onChanged();
  };

  const toggleResolved = async (note: WritingMarginNote): Promise<void> => {
    if (!beginPending({ kind: 'resolve', noteId: note.id })) {
      return;
    }

    setActionError(null);
    const result = await api.updateMarginNote({
      worldId,
      chapterId,
      noteId: note.id,
      resolved: !note.resolved,
    });
    endPending();

    if (!mountedRef.current) {
      return;
    }

    if (!result.ok) {
      setActionError(notesText.resolveError);
      return;
    }

    if (result.data === null) {
      setActionError(notesText.missing);
      return;
    }

    onChanged();
  };

  const openRemove = (note: WritingMarginNote): void => {
    if (pendingRef.current) {
      return;
    }

    setRemoveTarget(note);
    setRemoveError(null);
  };

  const closeRemove = (): void => {
    if (pendingRef.current) {
      return;
    }

    setRemoveTarget(null);
    setRemoveError(null);
  };

  const submitRemove = async (): Promise<void> => {
    if (removeTarget === null) {
      return;
    }

    const noteId = removeTarget.id;

    if (!beginPending({ kind: 'remove' })) {
      return;
    }

    setRemoveError(null);
    const result = await api.removeMarginNote({
      worldId,
      chapterId,
      noteId,
    });
    endPending();

    if (!mountedRef.current) {
      return;
    }

    if (!result.ok) {
      setRemoveError(notesText.remove.error);
      return;
    }

    // `removed: false` significa que ya no existía: se cierra igual y la
    // recarga de la página reconcilia la lista sin fingir un error.
    setRemoveTarget(null);
    onChanged();
  };

  const handleComposeKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>,
  ): void => {
    if (
      event.key !== 'Enter' ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }

    event.preventDefault();
    void submitCreate();
  };

  const handleEditKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>,
  ): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submitEdit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelEdit();
    }
  };

  return (
    <section
      className="wc-writing-margin-notes"
      aria-labelledby={titleId}
      data-open={open}
    >
      <header className="wc-writing-margin-notes__header">
        <h3 className="wc-writing-margin-notes__title" id={titleId}>
          {notesText.title}
        </h3>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => {
            onToggle(!open);
          }}
        >
          {open ? notesText.collapse : notesText.expand}
        </Button>
      </header>

      <div className="wc-writing-margin-notes__body" id={bodyId} hidden={!open}>
        <div className="wc-writing-margin-notes__composer">
          <TextAreaField
            label={notesText.compose.label}
            hint={notesText.compose.hint(maxLength)}
            error={draftError ?? undefined}
            placeholder={notesText.compose.placeholder}
            rows={2}
            maxLength={WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH}
            value={draft}
            disabled={busy}
            onChange={(event) => {
              setDraft(event.currentTarget.value);
              setDraftError(null);
            }}
            onKeyDown={handleComposeKeyDown}
          />
          <div className="wc-writing-margin-notes__composer-actions">
            <Button
              size="sm"
              loading={pending?.kind === 'create'}
              disabled={busy}
              onClick={() => {
                void submitCreate();
              }}
            >
              {notesText.compose.submit}
            </Button>
          </div>
        </div>

        {status === 'loading' ? (
          <div className="wc-writing-margin-notes__loading" aria-busy="true">
            <span className="wc-visually-hidden">{notesText.loading}</span>
            <SkeletonText lines={2} />
            <Skeleton width="40%" height="1rem" />
          </div>
        ) : status === 'error' ? (
          <div className="wc-alert wc-alert--inline" role="alert">
            <p>{notesText.loadError}</p>
            <div className="wc-alert__actions">
              <Button variant="secondary" size="sm" onClick={onRetry}>
                {notesText.retry}
              </Button>
            </div>
          </div>
        ) : status === 'ready' ? (
          <>
            {actionError === null ? null : (
              <p className="wc-form__error" role="alert">
                {actionError}
              </p>
            )}

            {ordered.length === 0 ? (
              <EmptyState
                title={notesText.emptyTitle}
                description={notesText.emptyDescription}
                headingLevel={4}
              />
            ) : (
              <>
                <p className="wc-writing-margin-notes__count" role="status">
                  {formats.plural(ordered.length, notesText.count)}
                </p>
                <ul
                  className="wc-writing-margin-notes__list"
                  aria-label={notesText.listLabel}
                  aria-busy={busy || undefined}
                >
                  {ordered.map((note) => {
                    const summary = excerpt(note.text);
                    const isEditing = editing?.noteId === note.id;
                    const resolvePending =
                      pending !== null &&
                      pending.kind === 'resolve' &&
                      pending.noteId === note.id;

                    return (
                      <li
                        className={
                          note.resolved
                            ? 'wc-writing-margin-note wc-writing-margin-note--resolved'
                            : 'wc-writing-margin-note'
                        }
                        key={note.id}
                      >
                        {isEditing ? (
                          <div className="wc-writing-margin-note__editor">
                            <TextAreaField
                              label={notesText.edit.label}
                              error={editing?.error ?? undefined}
                              maxLength={WRITING_MARGIN_NOTE_TEXT_MAX_LENGTH}
                              value={editing?.text ?? ''}
                              rows={2}
                              autoFocus
                              disabled={busy}
                              onChange={(event) => {
                                const value = event.currentTarget.value;

                                setEditing((current) =>
                                  current === null
                                    ? null
                                    : {
                                        ...current,
                                        text: value,
                                        error: null,
                                      },
                                );
                              }}
                              onKeyDown={handleEditKeyDown}
                            />
                            <div className="wc-writing-margin-note__editor-actions">
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                onClick={cancelEdit}
                              >
                                {notesText.edit.cancel}
                              </Button>
                              <Button
                                size="sm"
                                loading={pending?.kind === 'edit'}
                                disabled={busy}
                                onClick={() => {
                                  void submitEdit();
                                }}
                              >
                                {notesText.edit.save}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="wc-writing-margin-note__head">
                              {note.resolved ? (
                                <Badge tone="success">
                                  {notesText.resolved}
                                </Badge>
                              ) : null}
                              <time
                                className="wc-writing-margin-note__date"
                                dateTime={new Date(
                                  note.createdAt,
                                ).toISOString()}
                              >
                                {formats.formatDateTime(note.createdAt)}
                              </time>
                            </div>
                            <p className="wc-writing-margin-note__text">
                              {note.text}
                            </p>
                            <div className="wc-writing-margin-note__actions">
                              <Button
                                variant="ghost"
                                size="sm"
                                loading={resolvePending}
                                disabled={busy}
                                aria-label={
                                  note.resolved
                                    ? notesText.reopenNamed(summary)
                                    : notesText.resolveNamed(summary)
                                }
                                onClick={() => {
                                  void toggleResolved(note);
                                }}
                              >
                                {note.resolved
                                  ? notesText.reopen
                                  : notesText.resolve}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy || editing !== null}
                                aria-label={notesText.editNamed(summary)}
                                onClick={() => {
                                  startEdit(note);
                                }}
                              >
                                {notesText.edit.action}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                aria-label={notesText.remove.named(summary)}
                                onClick={() => {
                                  openRemove(note);
                                }}
                              >
                                {notesText.remove.action}
                              </Button>
                            </div>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </>
        ) : null}
      </div>

      <Dialog
        open={removeTarget !== null}
        onClose={closeRemove}
        title={notesText.remove.title}
        dismissible={!busy}
        busy={busy}
        actions={
          <>
            <Button
              variant="ghost"
              data-autofocus
              disabled={busy}
              onClick={closeRemove}
            >
              {notesText.remove.cancel}
            </Button>
            <Button
              variant="danger"
              loading={pending?.kind === 'remove'}
              disabled={busy}
              onClick={() => {
                void submitRemove();
              }}
            >
              {notesText.remove.submit}
            </Button>
          </>
        }
      >
        {removeTarget === null ? null : (
          <p>{notesText.remove.description(excerpt(removeTarget.text))}</p>
        )}
        {removeError === null ? null : (
          <p className="wc-field__error" role="alert">
            {removeError}
          </p>
        )}
      </Dialog>
    </section>
  );
}
