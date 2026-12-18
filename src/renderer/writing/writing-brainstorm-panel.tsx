/**
 * Lluvia de ideas de la sección de Escritura.
 *
 * Es el panel donde se anotan ideas sueltas del mundo sin abandonar el
 * manuscrito: alta rápida, edición en línea, archivo (sin borrar) y eliminación
 * con confirmación. Es autocontenido: posee la lista y las mutaciones, y solo
 * avisa a la vista de los resultados para que los anuncie en su región viva.
 *
 * La lista se identifica por mundo y el token de la última lectura descarta
 * respuestas tardías al cambiar de mundo. El estado transitorio (borrador,
 * edición, errores) también vive ligado al mundo: lo que no coincide con el
 * mundo abierto se deriva vacío en render, sin fijar estado en un efecto.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';

import {
  WRITING_IDEA_TEXT_MAX_LENGTH,
  type WritingIdea,
  type WritingIdeaStatus,
} from '../../shared/contracts/writing';
import { Badge, type BadgeTone } from '../components/badge';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { EmptyState } from '../components/empty-state';
import { Panel } from '../components/panel';
import { Skeleton, SkeletonText } from '../components/skeleton';
import { TextAreaField } from '../components/text-area-field';
import { useI18n } from '../i18n/provider';

export interface WritingBrainstormPanelProps {
  /** Mundo abierto; null no pinta el panel. */
  readonly worldId: string | null;
  /** Anuncia un resultado en la región aria-live de la vista. */
  readonly onNotify: (message: string) => void;
}

/** Estado de la lectura de ideas. */
type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Edición en línea de una idea. */
interface IdeaEdit {
  readonly ideaId: string;
  readonly text: string;
  readonly error: string | null;
}

/**
 * Estado transitorio del panel, ligado al mundo al que pertenece.
 *
 * Se guarda junto a `worldId` para poder descartarlo al cambiar de mundo sin
 * escribir estado desde un efecto: lo que no coincide con el mundo abierto se
 * deriva vacío en render.
 */
interface LocalState {
  readonly worldId: string;
  readonly draft: string;
  readonly draftError: string | null;
  readonly editing: IdeaEdit | null;
  readonly actionError: string | null;
  readonly removeTarget: WritingIdea | null;
  readonly removeError: string | null;
}

type LocalView = Omit<LocalState, 'worldId'>;

const EMPTY_LOCAL: LocalView = {
  draft: '',
  draftError: null,
  editing: null,
  actionError: null,
  removeTarget: null,
  removeError: null,
};

/** Operación en curso: bloquea el resto y pinta solo su indicador. */
type PendingAction =
  | { readonly kind: 'create' }
  | { readonly kind: 'edit' }
  | { readonly kind: 'status'; readonly ideaId: string }
  | { readonly kind: 'remove' };

const STATUS_TONES: Readonly<Record<WritingIdeaStatus, BadgeTone>> = {
  open: 'accent',
  resolved: 'success',
  archived: 'neutral',
};

/** Recorte corto del texto para nombres accesibles y confirmaciones. */
const EXCERPT_MAX_LENGTH = 60;

function excerpt(text: string): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();

  return collapsed.length <= EXCERPT_MAX_LENGTH
    ? collapsed
    : `${collapsed.slice(0, EXCERPT_MAX_LENGTH - 1)}…`;
}

/** Replica el orden del servidor: más reciente primero y, a igualdad, por id. */
function orderIdeas(ideas: readonly WritingIdea[]): readonly WritingIdea[] {
  return [...ideas].sort((left, right) => {
    if (left.updatedAt !== right.updatedAt) {
      return right.updatedAt - left.updatedAt;
    }

    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

/** Aplica un error a la edición solo si sigue siendo la misma idea. */
function editWithError(
  edit: IdeaEdit | null,
  ideaId: string,
  error: string | null,
): IdeaEdit | null {
  return edit !== null && edit.ideaId === ideaId ? { ...edit, error } : edit;
}

/**
 * Panel de ideas con alta rápida, edición, archivo y eliminación.
 *
 * Las ideas archivadas no desaparecen: quedan en la lista con su insignia y se
 * pueden restaurar. El texto escrito nunca se pierde ante un error; solo se
 * limpia cuando la operación correspondiente termina bien.
 */
export function WritingBrainstormPanel({
  worldId,
  onNotify,
}: WritingBrainstormPanelProps) {
  const { messages, formats } = useI18n();
  const ideas = messages.writing.ideas;
  const api = window.worldCraft.writing;

  const [items, setItems] = useState<readonly WritingIdea[]>([]);
  // Última lectura y mundo al que pertenece. El estado «cargando» inicial se
  // deriva en render cuando la clave no coincide, sin setState en efecto.
  const [loadState, setLoadState] = useState<{
    readonly key: string | null;
    readonly status: LoadStatus;
  }>({ key: null, status: 'idle' });
  const [loadToken, setLoadToken] = useState(0);
  const [localState, setLocalState] = useState<LocalState | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  // Token de la última lectura: solo la respuesta más reciente escribe estado.
  const requestRef = useRef(0);
  // Guardia síncrona de las mutaciones: el estado de React llega tarde a un
  // doble clic o a dos Enter seguidos.
  const pendingRef = useRef(false);
  // Una respuesta que llega tras desmontar no anuncia nada.
  const mountedRef = useRef(true);
  // Mundo de la operación en curso: su respuesta no se aplica en otro mundo.
  const worldIdRef = useRef<string | null>(worldId);

  const local: LocalView =
    worldId !== null && localState !== null && localState.worldId === worldId
      ? localState
      : EMPTY_LOCAL;

  const status: LoadStatus =
    worldId === null
      ? 'idle'
      : loadState.key === worldId
        ? loadState.status
        : 'loading';

  const busy = pending !== null;
  const maxLength = formats.formatNumber(WRITING_IDEA_TEXT_MAX_LENGTH);

  useEffect(() => {
    worldIdRef.current = worldId;
  }, [worldId]);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async (): Promise<void> => {
    if (worldId === null) {
      return;
    }

    const key = worldId;
    requestRef.current += 1;
    const request = requestRef.current;
    const result = await api.listIdeas({ worldId: key });

    if (request !== requestRef.current) {
      return;
    }

    if (!result.ok) {
      setLoadState({ key, status: 'error' });
      return;
    }

    setItems(result.data);
    setLoadState({ key, status: 'ready' });
  }, [api, worldId]);

  useEffect(() => {
    if (worldId === null) {
      return;
    }

    // Carga diferida para no fijar estado de forma síncrona en el efecto.
    const timer = window.setTimeout(() => {
      void load();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      // Cambiar de mundo invalida la lectura en vuelo.
      requestRef.current += 1;
    };
  }, [load, loadToken, worldId]);

  const retry = (): void => {
    if (worldId === null) {
      return;
    }

    // Reintentar sí marca «cargando»: es una acción de la persona usuaria y el
    // esqueleto comunica que hay una lectura nueva en curso.
    setLoadState({ key: worldId, status: 'loading' });
    setLoadToken((current) => current + 1);
  };

  /**
   * Actualiza el estado transitorio del mundo abierto.
   *
   * Si el estado guardado es de otro mundo, parte del estado vacío: cambiar de
   * mundo nunca arrastra el borrador, la edición ni los errores anteriores.
   */
  const updateLocal = (
    update: (current: LocalView) => Partial<LocalView>,
  ): void => {
    if (worldId === null) {
      return;
    }

    const targetWorldId = worldId;

    setLocalState((state) => {
      const current =
        state !== null && state.worldId === targetWorldId ? state : EMPTY_LOCAL;

      return { worldId: targetWorldId, ...current, ...update(current) };
    });
  };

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
    if (worldId === null) {
      return;
    }

    const text = local.draft.trim();

    if (text.length === 0) {
      updateLocal(() => ({ draftError: ideas.compose.required }));
      return;
    }

    if (text.length > WRITING_IDEA_TEXT_MAX_LENGTH) {
      updateLocal(() => ({ draftError: ideas.compose.tooLong(maxLength) }));
      return;
    }

    const targetWorldId = worldId;

    if (!beginPending({ kind: 'create' })) {
      return;
    }

    // Una mutación invalida la lectura en vuelo: su respuesta tardía no debe
    // pisar la lista local.
    requestRef.current += 1;
    updateLocal(() => ({ draftError: null, actionError: null }));
    const result = await api.createIdea({ worldId: targetWorldId, text });
    endPending();

    if (!mountedRef.current || worldIdRef.current !== targetWorldId) {
      return;
    }

    if (!result.ok) {
      updateLocal(() => ({ draftError: ideas.compose.error }));

      // La lectura invalidada al mutar se reanuda si seguía en curso: un alta
      // fallida no debe dejar el esqueleto colgado.
      if (loadState.key !== targetWorldId || loadState.status === 'loading') {
        setLoadToken((current) => current + 1);
      }

      return;
    }

    const created = result.data;
    setItems((current) =>
      orderIdeas([created, ...current.filter((idea) => idea.id !== created.id)]),
    );
    // El texto solo se limpia tras el éxito: un error nunca lo pierde.
    updateLocal(() => ({ draft: '' }));
    onNotify(ideas.compose.done);

    // Si la lista no estaba lista (carga descartada o en error), se marca
    // lista y se refresca en silencio para reconciliar con el servidor: el
    // esqueleto no reaparece porque la clave ya coincide.
    if (loadState.key !== targetWorldId || loadState.status !== 'ready') {
      setLoadState({ key: targetWorldId, status: 'ready' });
      setLoadToken((current) => current + 1);
    }
  };

  const startEdit = (idea: WritingIdea): void => {
    // Una edición abierta no se reemplaza: se perdería el texto sin guardar.
    if (pendingRef.current || local.editing !== null) {
      return;
    }

    updateLocal(() => ({
      editing: { ideaId: idea.id, text: idea.text, error: null },
    }));
  };

  const cancelEdit = (): void => {
    if (pendingRef.current) {
      return;
    }

    updateLocal(() => ({ editing: null }));
  };

  const submitEdit = async (): Promise<void> => {
    if (worldId === null || local.editing === null) {
      return;
    }

    const targetWorldId = worldId;
    const ideaId = local.editing.ideaId;
    const text = local.editing.text.trim();

    if (text.length === 0) {
      updateLocal((current) => ({
        editing: editWithError(current.editing, ideaId, ideas.edit.required),
      }));
      return;
    }

    if (text.length > WRITING_IDEA_TEXT_MAX_LENGTH) {
      updateLocal((current) => ({
        editing: editWithError(
          current.editing,
          ideaId,
          ideas.edit.tooLong(maxLength),
        ),
      }));
      return;
    }

    if (!beginPending({ kind: 'edit' })) {
      return;
    }

    // Una mutación invalida la lectura en vuelo: su respuesta tardía no debe
    // pisar la lista local.
    requestRef.current += 1;
    updateLocal((current) => ({
      editing: editWithError(current.editing, ideaId, null),
      actionError: null,
    }));
    const result = await api.updateIdea({
      worldId: targetWorldId,
      ideaId,
      text,
    });
    endPending();

    if (!mountedRef.current || worldIdRef.current !== targetWorldId) {
      return;
    }

    if (!result.ok) {
      updateLocal((current) => ({
        editing: editWithError(current.editing, ideaId, ideas.edit.error),
      }));
      return;
    }

    if (result.data === null) {
      updateLocal((current) => ({
        editing: editWithError(current.editing, ideaId, ideas.missing),
      }));
      return;
    }

    const updated = result.data;
    setItems((current) =>
      orderIdeas(
        current.map((idea) => (idea.id === updated.id ? updated : idea)),
      ),
    );
    updateLocal(() => ({ editing: null }));
    onNotify(ideas.edit.done);
  };

  const changeStatus = async (
    idea: WritingIdea,
    next: WritingIdeaStatus,
  ): Promise<void> => {
    if (worldId === null) {
      return;
    }

    const targetWorldId = worldId;

    if (!beginPending({ kind: 'status', ideaId: idea.id })) {
      return;
    }

    // Una mutación invalida la lectura en vuelo: su respuesta tardía no debe
    // pisar la lista local.
    requestRef.current += 1;
    updateLocal(() => ({ actionError: null }));
    const result = await api.setIdeaStatus({
      worldId: targetWorldId,
      ideaId: idea.id,
      status: next,
    });
    endPending();

    if (!mountedRef.current || worldIdRef.current !== targetWorldId) {
      return;
    }

    if (!result.ok) {
      updateLocal(() => ({
        actionError:
          next === 'archived' ? ideas.archiveError : ideas.restoreError,
      }));
      return;
    }

    if (result.data === null) {
      updateLocal(() => ({ actionError: ideas.missing }));
      return;
    }

    const updated = result.data;
    setItems((current) =>
      orderIdeas(
        current.map((item) => (item.id === updated.id ? updated : item)),
      ),
    );
    onNotify(next === 'archived' ? ideas.archiveDone : ideas.restoreDone);
  };

  const openRemove = (idea: WritingIdea): void => {
    if (pendingRef.current) {
      return;
    }

    updateLocal(() => ({ removeTarget: idea, removeError: null }));
  };

  const closeRemove = (): void => {
    if (pendingRef.current) {
      return;
    }

    updateLocal(() => ({ removeTarget: null, removeError: null }));
  };

  const submitRemove = async (): Promise<void> => {
    if (worldId === null || local.removeTarget === null) {
      return;
    }

    const targetWorldId = worldId;
    const target = local.removeTarget;

    if (!beginPending({ kind: 'remove' })) {
      return;
    }

    // Una mutación invalida la lectura en vuelo: su respuesta tardía no debe
    // pisar la lista local.
    requestRef.current += 1;
    updateLocal(() => ({ removeError: null, actionError: null }));
    const result = await api.removeIdea({
      worldId: targetWorldId,
      ideaId: target.id,
    });
    endPending();

    if (!mountedRef.current || worldIdRef.current !== targetWorldId) {
      return;
    }

    if (!result.ok) {
      updateLocal(() => ({ removeError: ideas.remove.error }));
      return;
    }

    // `removed: false` significa que ya no existía: la lista estaba vieja y
    // también se limpia, sin fingir un error que no ocurrió.
    setItems((current) => current.filter((idea) => idea.id !== target.id));
    updateLocal(() => ({ removeTarget: null }));
    onNotify(ideas.remove.done);
  };

  const handleComposerKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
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

  // Después de los hooks: sin mundo no hay ideas que pedir.
  if (worldId === null) {
    return null;
  }

  return (
    <Panel
      title={ideas.title}
      description={ideas.description}
      headingLevel={3}
      className="wc-writing-ideas"
    >
      <div className="wc-writing-ideas__composer">
        <div onKeyDown={handleComposerKeyDown}>
          <TextAreaField
            label={ideas.compose.label}
            hint={ideas.compose.hint(maxLength)}
            error={local.draftError ?? undefined}
            placeholder={ideas.compose.placeholder}
            rows={2}
            maxLength={WRITING_IDEA_TEXT_MAX_LENGTH}
            value={local.draft}
            disabled={busy}
            onChange={(event) => {
              const value = event.currentTarget.value;
              updateLocal(() => ({ draft: value, draftError: null }));
            }}
          />
        </div>
        <div className="wc-writing-ideas__composer-actions">
          <Button
            size="sm"
            loading={pending?.kind === 'create'}
            disabled={busy}
            onClick={() => {
              void submitCreate();
            }}
          >
            {ideas.compose.submit}
          </Button>
        </div>
      </div>

      {status === 'loading' ? (
        <div className="wc-writing-ideas__loading" aria-busy="true">
          <span className="wc-visually-hidden">{ideas.loading}</span>
          <SkeletonText lines={2} />
          <Skeleton width="40%" height="1rem" />
        </div>
      ) : status === 'error' ? (
        <div className="wc-alert wc-alert--inline" role="alert">
          <p>{ideas.loadError}</p>
          <div className="wc-alert__actions">
            <Button variant="secondary" size="sm" onClick={retry}>
              {ideas.retry}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {local.actionError === null ? null : (
            <p className="wc-form__error" role="alert">
              {local.actionError}
            </p>
          )}

          {items.length === 0 ? (
            <EmptyState
              title={ideas.emptyTitle}
              description={ideas.emptyDescription}
              headingLevel={4}
            />
          ) : (
            <>
              <p className="wc-writing-ideas__count">
                {formats.plural(items.length, ideas.count)}
              </p>
              <ul
                className="wc-writing-ideas__list"
                aria-label={ideas.listLabel}
                aria-busy={busy || undefined}
              >
                {items.map((idea) => {
                  const date = formats.formatDateTime(idea.updatedAt);
                  const isEditing = local.editing?.ideaId === idea.id;
                  const statusPending =
                    pending !== null &&
                    pending.kind === 'status' &&
                    pending.ideaId === idea.id;

                  return (
                    <li className="wc-writing-ideas-item" key={idea.id}>
                      {isEditing ? (
                        <div className="wc-writing-ideas-item__editor">
                          <TextAreaField
                            label={ideas.edit.label}
                            error={local.editing?.error ?? undefined}
                            maxLength={WRITING_IDEA_TEXT_MAX_LENGTH}
                            value={local.editing?.text ?? ''}
                            rows={2}
                            autoFocus
                            disabled={busy}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              updateLocal((current) =>
                                current.editing === null
                                  ? {}
                                  : {
                                      editing: {
                                        ...current.editing,
                                        text: value,
                                        error: null,
                                      },
                                    },
                              );
                            }}
                            onKeyDown={(event) => {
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
                            }}
                          />
                          <div className="wc-writing-ideas-item__editor-actions">
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              onClick={cancelEdit}
                            >
                              {ideas.edit.cancel}
                            </Button>
                            <Button
                              size="sm"
                              loading={pending?.kind === 'edit'}
                              disabled={busy}
                              onClick={() => {
                                void submitEdit();
                              }}
                            >
                              {ideas.edit.save}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="wc-writing-ideas-item__head">
                            <Badge tone={STATUS_TONES[idea.status]}>
                              {ideas.status[idea.status]}
                            </Badge>
                            <time
                              className="wc-writing-ideas-item__date"
                              dateTime={new Date(idea.updatedAt).toISOString()}
                            >
                              {date}
                            </time>
                          </div>
                          <p className="wc-writing-ideas-item__text">
                            {idea.text}
                          </p>
                          <div className="wc-writing-ideas-item__actions">
                            {idea.status === 'archived' ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                loading={statusPending}
                                disabled={busy}
                                aria-label={ideas.restoreNamed(
                                  excerpt(idea.text),
                                )}
                                onClick={() => {
                                  void changeStatus(idea, 'open');
                                }}
                              >
                                {ideas.actionRestore}
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                loading={statusPending}
                                disabled={busy}
                                aria-label={ideas.archiveNamed(
                                  excerpt(idea.text),
                                )}
                                onClick={() => {
                                  void changeStatus(idea, 'archived');
                                }}
                              >
                                {ideas.actionArchive}
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy || local.editing !== null}
                              aria-label={ideas.editNamed(excerpt(idea.text))}
                              onClick={() => {
                                startEdit(idea);
                              }}
                            >
                              {ideas.actionEdit}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              aria-label={ideas.removeNamed(
                                excerpt(idea.text),
                              )}
                              onClick={() => {
                                openRemove(idea);
                              }}
                            >
                              {ideas.actionRemove}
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
      )}

      <Dialog
        open={local.removeTarget !== null}
        onClose={closeRemove}
        title={ideas.remove.title}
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
              {ideas.remove.cancel}
            </Button>
            <Button
              variant="danger"
              loading={pending?.kind === 'remove'}
              disabled={busy}
              onClick={() => {
                void submitRemove();
              }}
            >
              {ideas.remove.submit}
            </Button>
          </>
        }
      >
        {local.removeTarget === null ? null : (
          <p>{ideas.remove.description(excerpt(local.removeTarget.text))}</p>
        )}
        {local.removeError === null ? null : (
          <p className="wc-field__error" role="alert">
            {local.removeError}
          </p>
        )}
      </Dialog>
    </Panel>
  );
}
