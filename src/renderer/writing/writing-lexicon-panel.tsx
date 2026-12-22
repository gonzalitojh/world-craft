/**
 * Léxico del mundo desde la página del capítulo.
 *
 * Es el panel lateral plegable donde se gestionan los nombres propios, lugares
 * y términos del mundo que el corrector debe respetar: alta rápida, renombrado,
 * cambio de categoría y eliminación con confirmación. El léxico pertenece al
 * mundo, no al capítulo, así que ninguna acción de este panel lee ni escribe el
 * documento abierto.
 *
 * Es autocontenido: posee la lista, su lectura y las mutaciones. La carga es
 * perezosa (solo al desplegarlo) y cada mutación correcta recarga la lista; el
 * proceso principal ya sincroniza el corrector en cada operación. Las
 * respuestas tardías se descartan comparando la clave `worldId + token` de la
 * lectura que las pidió con la vigente.
 */
import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';

import {
  WRITING_LEXICON_CATEGORIES,
  WRITING_LEXICON_CATEGORY_DEFAULT,
  WRITING_LEXICON_TERM_MAX_LENGTH,
  WRITING_LEXICON_TERMS_MAX_PER_WORLD,
  type WritingLexiconCategory,
  type WritingLexiconEntry,
} from '../../shared/contracts/writing';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { EmptyState } from '../components/empty-state';
import { IconButton } from '../components/icon-button';
import { SelectField } from '../components/select-field';
import { Skeleton, SkeletonText } from '../components/skeleton';
import { TextField } from '../components/text-field';
import { useI18n } from '../i18n/provider';

export interface WritingLexiconPanelProps {
  /** Mundo del léxico; viaja en cada operación de la API. */
  readonly worldId: string;
  /** Plegado del panel; lo conserva la página entre capítulos. */
  readonly open: boolean;
  readonly onToggle: (open: boolean) => void;
}

/** Estado de la lectura del léxico. */
type LexiconStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Última lectura del léxico y clave a la que pertenece. */
interface LexiconLoadState {
  readonly key: string | null;
  readonly status: LexiconStatus;
}

/** Edición en línea de una entrada del léxico. */
interface EntryEdit {
  readonly entryId: string;
  readonly term: string;
  readonly category: WritingLexiconCategory;
  readonly error: string | null;
}

/** Operación en curso: bloquea el resto y pinta solo su indicador. */
type PendingAction =
  | { readonly kind: 'create' }
  | { readonly kind: 'edit' }
  | { readonly kind: 'remove' };

/**
 * Replica la normalización del servidor: unifica Unicode, colapsa espacios y
 * recorta. No toca mayúsculas: «Mara» y «mara» son términos distintos.
 */
function normalizeTerm(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Aplica un error a la edición solo si sigue siendo la misma entrada. */
function editWithError(
  edit: EntryEdit | null,
  entryId: string,
  error: string | null,
): EntryEdit | null {
  return edit !== null && edit.entryId === entryId ? { ...edit, error } : edit;
}

/**
 * Chevron de plegado de la tarjeta del léxico.
 *
 * Es una tarjeta interna: con el cuerpo abierto apunta hacia arriba (se
 * pliega) y cerrado apunta hacia abajo (se despliega).
 */
function ChevronIcon({ open }: { readonly open: boolean }) {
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
      <path d={open ? 'M5 12.5 10 7.5l5 5' : 'M5 7.5l5 5 5-5'} />
    </svg>
  );
}

/**
 * Panel del léxico del mundo con alta, edición y eliminación.
 *
 * El texto escrito nunca se pierde ante un error; solo se limpia cuando la
 * operación correspondiente termina bien. Un único `pending` bloquea el resto
 * de acciones mientras hay una petición en curso.
 *
 * Está memoizado: la página lo repinta con props estables (mundo, plegado y un
 * callback envuelto en `useCallback`), así escribir en el editor no repinta la
 * lista del léxico.
 */
export const WritingLexiconPanel = memo(function WritingLexiconPanel({
  worldId,
  open,
  onToggle,
}: WritingLexiconPanelProps) {
  const { messages, formats } = useI18n();
  const text = messages.writing.lexicon;
  const api = window.worldCraft.writing;

  const [entries, setEntries] = useState<readonly WritingLexiconEntry[]>([]);
  // Última lectura y clave a la que pertenece: lo que no coincide con la
  // lectura vigente se pinta como «cargando» sin fijar estado en el efecto.
  const [loadState, setLoadState] = useState<LexiconLoadState>({
    key: null,
    status: 'idle',
  });
  const [loadToken, setLoadToken] = useState(0);

  const [draftTerm, setDraftTerm] = useState('');
  const [draftCategory, setDraftCategory] = useState<WritingLexiconCategory>(
    WRITING_LEXICON_CATEGORY_DEFAULT,
  );
  const [draftError, setDraftError] = useState<string | null>(null);
  const [editing, setEditing] = useState<EntryEdit | null>(null);
  const [removeTarget, setRemoveTarget] = useState<WritingLexiconEntry | null>(
    null,
  );
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);

  // Guardia síncrona de las mutaciones: el estado de React llega tarde a un
  // doble clic o a dos Enter seguidos.
  const pendingRef = useRef(false);
  // Una respuesta que llega tras desmontar no escribe estado.
  const mountedRef = useRef(true);
  // Clave de la lectura en vuelo: una respuesta de otro mundo o token no pisa
  // la lista vigente.
  const requestRef = useRef<string | null>(null);

  const titleId = useId();
  const bodyId = useId();
  const maxLength = formats.formatNumber(WRITING_LEXICON_TERM_MAX_LENGTH);

  // La clave incluye el token para que una recarga invalide la anterior.
  const loadKey = `${worldId}\u0000${loadToken}`;
  const status: LexiconStatus = !open
    ? 'idle'
    : loadState.key === loadKey
      ? loadState.status
      : 'loading';
  const busy = pending !== null;

  const categoryOptions = WRITING_LEXICON_CATEGORIES.map((category) => ({
    value: category,
    label: text.categories[category],
  }));

  // Agrupado por categoría conservando el orden del servidor (término ASC).
  const groups = useMemo(
    () =>
      WRITING_LEXICON_CATEGORIES.map((category) => ({
        category,
        entries: entries.filter((entry) => entry.category === category),
      })).filter((group) => group.entries.length > 0),
    [entries],
  );

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    const key = `${worldId}\u0000${loadToken}`;
    requestRef.current = key;

    // Carga diferida para no fijar estado de forma síncrona en el efecto.
    const timer = window.setTimeout(() => {
      void api
        .listLexicon({ worldId })
        .then((result) => {
          // Respuesta de otra lectura: se descarta sin tocar la lista.
          if (requestRef.current !== key) {
            return;
          }

          if (!result.ok) {
            setLoadState({ key, status: 'error' });
            return;
          }

          setEntries(result.data);
          setLoadState({ key, status: 'ready' });
        })
        .catch(() => {
          if (requestRef.current === key) {
            setLoadState({ key, status: 'error' });
          }
        });
    }, 0);

    return () => {
      window.clearTimeout(timer);

      // Cerrar el panel o cambiar de lectura invalida la respuesta en vuelo.
      if (requestRef.current === key) {
        requestRef.current = null;
      }
    };
  }, [api, loadToken, open, worldId]);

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

  /** Reintento y recarga tras mutar: la clave nueva invalida la lectura vieja. */
  const reload = (): void => {
    setLoadToken((token) => token + 1);
  };

  const submitCreate = async (): Promise<void> => {
    const term = normalizeTerm(draftTerm);

    // El servidor responde INVALID_INPUT a todo, así que la UI valida antes:
    // vacío, largo, duplicado y límite se explican en el propio campo.
    if (term.length === 0) {
      setDraftError(text.compose.required);
      return;
    }

    if (term.length > WRITING_LEXICON_TERM_MAX_LENGTH) {
      setDraftError(text.compose.tooLong(maxLength));
      return;
    }

    if (entries.some((entry) => entry.term === term)) {
      setDraftError(text.compose.duplicate);
      return;
    }

    if (entries.length >= WRITING_LEXICON_TERMS_MAX_PER_WORLD) {
      setDraftError(text.compose.limit);
      return;
    }

    if (!beginPending({ kind: 'create' })) {
      return;
    }

    setDraftError(null);
    const result = await api.createLexiconEntry({
      worldId,
      term,
      category: draftCategory,
    });
    endPending();

    if (!mountedRef.current) {
      return;
    }

    if (!result.ok) {
      setDraftError(text.compose.error);
      return;
    }

    // El texto solo se limpia tras el éxito: un error nunca lo pierde.
    setDraftTerm('');
    reload();
  };

  const startEdit = (entry: WritingLexiconEntry): void => {
    // Una edición abierta no se reemplaza: se perdería el texto sin guardar.
    if (pendingRef.current || editing !== null) {
      return;
    }

    setEditing({
      entryId: entry.id,
      term: entry.term,
      category: entry.category,
      error: null,
    });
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

    const entryId = editing.entryId;
    const term = normalizeTerm(editing.term);

    if (term.length === 0) {
      setEditing((current) =>
        editWithError(current, entryId, text.edit.required),
      );
      return;
    }

    if (term.length > WRITING_LEXICON_TERM_MAX_LENGTH) {
      setEditing((current) =>
        editWithError(current, entryId, text.edit.tooLong(maxLength)),
      );
      return;
    }

    if (entries.some((entry) => entry.id !== entryId && entry.term === term)) {
      setEditing((current) =>
        editWithError(current, entryId, text.edit.duplicate),
      );
      return;
    }

    const existing = entries.find((entry) => entry.id === entryId);
    const termChanged = existing === undefined || term !== existing.term;
    const categoryChanged =
      existing === undefined || editing.category !== existing.category;

    // Sin cambios no hay petición: el servicio rechaza la actualización vacía.
    if (!termChanged && !categoryChanged) {
      setEditing(null);
      return;
    }

    if (!beginPending({ kind: 'edit' })) {
      return;
    }

    const result = await api.updateLexiconEntry({
      worldId,
      entryId,
      ...(termChanged ? { term } : {}),
      ...(categoryChanged ? { category: editing.category } : {}),
    });
    endPending();

    if (!mountedRef.current) {
      return;
    }

    if (!result.ok) {
      setEditing((currentEdit) =>
        editWithError(currentEdit, entryId, text.edit.error),
      );
      return;
    }

    if (result.data === null) {
      setEditing((currentEdit) =>
        editWithError(currentEdit, entryId, text.missing),
      );
      return;
    }

    setEditing(null);
    reload();
  };

  const openRemove = (entry: WritingLexiconEntry): void => {
    if (pendingRef.current) {
      return;
    }

    setRemoveTarget(entry);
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

    const entryId = removeTarget.id;

    if (!beginPending({ kind: 'remove' })) {
      return;
    }

    setRemoveError(null);
    const result = await api.removeLexiconEntry({ worldId, entryId });
    endPending();

    if (!mountedRef.current) {
      return;
    }

    if (!result.ok) {
      setRemoveError(text.remove.error);
      return;
    }

    // `removed: false` significa que ya no existía: se cierra igual y la
    // recarga reconcilia la lista sin fingir un error.
    setRemoveTarget(null);
    // Si se estaba editando justo esa entrada, su editor ya no tiene fila.
    setEditing((current) =>
      current !== null && current.entryId === entryId ? null : current,
    );
    reload();
  };

  const handleComposeKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
  ): void => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
      return;
    }

    event.preventDefault();
    void submitCreate();
  };

  const handleEditKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) {
      return;
    }

    event.preventDefault();
    cancelEdit();
  };

  return (
    <section
      className="wc-writing-lexicon-panel"
      aria-labelledby={titleId}
      data-open={open}
    >
      <header className="wc-writing-lexicon-panel__header">
        <h3 className="wc-writing-lexicon-panel__title" id={titleId}>
          {text.title}
        </h3>
        <IconButton
          label={open ? text.collapse : text.expand}
          icon={<ChevronIcon open={open} />}
          size="sm"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => {
            onToggle(!open);
          }}
        />
      </header>

      <div
        className="wc-writing-lexicon-panel__body"
        id={bodyId}
        hidden={!open}
      >
        <div className="wc-writing-lexicon-panel__composer">
          <TextField
            label={text.compose.label}
            hint={text.compose.hint(maxLength)}
            error={draftError ?? undefined}
            maxLength={WRITING_LEXICON_TERM_MAX_LENGTH}
            value={draftTerm}
            disabled={busy}
            onChange={(event) => {
              setDraftTerm(event.currentTarget.value);
              setDraftError(null);
            }}
            onKeyDown={handleComposeKeyDown}
          />
          <SelectField
            label={text.compose.categoryLabel}
            options={categoryOptions}
            value={draftCategory}
            disabled={busy}
            onChange={(event) => {
              setDraftCategory(
                event.currentTarget.value as WritingLexiconCategory,
              );
            }}
          />
          <div className="wc-writing-lexicon-panel__composer-actions">
            <Button
              size="sm"
              loading={pending?.kind === 'create'}
              disabled={busy}
              onClick={() => {
                void submitCreate();
              }}
            >
              {text.compose.submit}
            </Button>
          </div>
        </div>

        {status === 'loading' && entries.length === 0 ? (
          <div className="wc-writing-lexicon-panel__loading" aria-busy="true">
            <span className="wc-visually-hidden">{text.loading}</span>
            <SkeletonText lines={2} />
            <Skeleton width="40%" height="1rem" />
          </div>
        ) : status === 'error' ? (
          <div className="wc-alert wc-alert--inline" role="alert">
            <p>{text.loadError}</p>
            <div className="wc-alert__actions">
              <Button variant="secondary" size="sm" onClick={reload}>
                {text.retry}
              </Button>
            </div>
          </div>
        ) : status === 'ready' ||
          (status === 'loading' && entries.length > 0) ? (
          <>
            {entries.length === 0 ? (
              <EmptyState
                title={text.emptyTitle}
                description={text.emptyDescription}
                headingLevel={4}
              />
            ) : (
              <>
                <p className="wc-writing-lexicon-panel__count" role="status">
                  {formats.plural(entries.length, text.count)}
                </p>
                <div
                  className="wc-writing-lexicon-panel__groups"
                  role="group"
                  aria-label={text.listLabel}
                  aria-busy={status === 'loading' || busy || undefined}
                >
                  {groups.map((group) => {
                    const groupTitleId = `${titleId}-${group.category}`;

                    return (
                      <section
                        className="wc-writing-lexicon-group"
                        key={group.category}
                        aria-labelledby={groupTitleId}
                      >
                        <h4
                          className="wc-writing-lexicon-group__title"
                          id={groupTitleId}
                        >
                          {text.categories[group.category]}
                        </h4>
                        <ul
                          className="wc-writing-lexicon-group__list"
                          aria-label={text.groupLabel(
                            text.categories[group.category],
                          )}
                        >
                          {group.entries.map((entry) => {
                            const isEditing = editing?.entryId === entry.id;

                            return (
                              <li
                                className="wc-writing-lexicon-term"
                                key={entry.id}
                              >
                                {isEditing ? (
                                  <div
                                    className="wc-writing-lexicon-term__editor"
                                    onKeyDown={handleEditKeyDown}
                                  >
                                    <TextField
                                      label={text.edit.label}
                                      error={editing?.error ?? undefined}
                                      maxLength={
                                        WRITING_LEXICON_TERM_MAX_LENGTH
                                      }
                                      value={editing?.term ?? ''}
                                      autoFocus
                                      disabled={busy}
                                      onChange={(event) => {
                                        const value = event.currentTarget.value;

                                        setEditing((currentEdit) =>
                                          currentEdit === null
                                            ? null
                                            : {
                                                ...currentEdit,
                                                term: value,
                                                error: null,
                                              },
                                        );
                                      }}
                                      onKeyDown={(event) => {
                                        if (
                                          event.key !== 'Enter' ||
                                          event.nativeEvent.isComposing
                                        ) {
                                          return;
                                        }

                                        event.preventDefault();
                                        void submitEdit();
                                      }}
                                    />
                                    <SelectField
                                      label={text.edit.categoryLabel}
                                      options={categoryOptions}
                                      value={
                                        editing?.category ??
                                        WRITING_LEXICON_CATEGORY_DEFAULT
                                      }
                                      disabled={busy}
                                      onChange={(event) => {
                                        const value = event.currentTarget
                                          .value as WritingLexiconCategory;

                                        setEditing((currentEdit) =>
                                          currentEdit === null
                                            ? null
                                            : {
                                                ...currentEdit,
                                                category: value,
                                                error: null,
                                              },
                                        );
                                      }}
                                    />
                                    <div className="wc-writing-lexicon-term__editor-actions">
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={busy}
                                        onClick={cancelEdit}
                                      >
                                        {text.edit.cancel}
                                      </Button>
                                      <Button
                                        size="sm"
                                        loading={pending?.kind === 'edit'}
                                        disabled={busy}
                                        onClick={() => {
                                          void submitEdit();
                                        }}
                                      >
                                        {text.edit.save}
                                      </Button>
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <div className="wc-writing-lexicon-term__head">
                                      <span className="wc-writing-lexicon-term__text">
                                        {entry.term}
                                      </span>
                                      <Badge>
                                        {text.categories[entry.category]}
                                      </Badge>
                                    </div>
                                    <div className="wc-writing-lexicon-term__actions">
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={busy || editing !== null}
                                        aria-label={text.editNamed(entry.term)}
                                        onClick={() => {
                                          startEdit(entry);
                                        }}
                                      >
                                        {text.edit.action}
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={busy}
                                        aria-label={text.remove.named(
                                          entry.term,
                                        )}
                                        onClick={() => {
                                          openRemove(entry);
                                        }}
                                      >
                                        {text.remove.action}
                                      </Button>
                                    </div>
                                  </>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              </>
            )}
          </>
        ) : null}
      </div>

      <Dialog
        open={removeTarget !== null}
        onClose={closeRemove}
        title={text.remove.title}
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
              {text.remove.cancel}
            </Button>
            <Button
              variant="danger"
              loading={pending?.kind === 'remove'}
              disabled={busy}
              onClick={() => {
                void submitRemove();
              }}
            >
              {text.remove.submit}
            </Button>
          </>
        }
      >
        {removeTarget === null ? null : (
          <p>{text.remove.description(removeTarget.term)}</p>
        )}
        {removeError === null ? null : (
          <p className="wc-field__error" role="alert">
            {removeError}
          </p>
        )}
      </Dialog>
    </section>
  );
});
