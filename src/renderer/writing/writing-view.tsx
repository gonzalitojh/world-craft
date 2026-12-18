/**
 * Sección de Escritura de un mundo.
 *
 * Es una sección del mundo, no una pestaña propia: no llama a la API de
 * pestañas. La vista es dueña de la lista de capítulos: los carga por IPC,
 * bloquea mutaciones concurrentes y recarga tras cada cambio conservando el
 * capítulo activo. El editor de contenido llega en una issue posterior; aquí
 * solo se muestra su vista previa.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { WorldDetail } from '../../shared/contracts/worlds';
import type {
  WritingChapterMoveDirection,
  WritingChapterSummary,
} from '../../shared/contracts/writing';
import { Button } from '../components/button';
import { EmptyState } from '../components/empty-state';
import { useI18n } from '../i18n/provider';
import { WritingChaptersPanel } from './writing-chapters-panel';

/** Estado de la lista de capítulos. */
type ChaptersStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Resultado interno de una lectura de capítulos. */
type ChaptersRequest =
  | {
      readonly status: 'ok';
      readonly chapters: readonly WritingChapterSummary[];
    }
  | { readonly status: 'error' }
  /** La respuesta llegó tarde: otro mundo o otra carga ya manda. */
  | { readonly status: 'stale' };

export interface WritingPageProps {
  /** Mundo de la sección; `null` cuando todavía no hay ninguno abierto. */
  readonly world: WorldDetail | null;
  /**
   * Abre la pestaña de una ficha existente (menciones, ideas o referencias).
   *
   * Contrato para las rebanadas siguientes: esta vista aún no tiene contenido
   * interactivo, así que no se desestructura.
   */
  readonly onOpenEntity?: (entityId: string) => void;
  /**
   * Abre un capítulo en el editor.
   *
   * Contrato para las rebanadas siguientes: el editor todavía no existe.
   */
  readonly onOpenChapter?: (chapterId: string) => void;
}

/**
 * Sección de Escritura de un mundo.
 *
 * Carga los capítulos del mundo activo al montarse y al cambiar de mundo
 * (la vista no se remonta entre mundos, así que un token descarta respuestas
 * obsoletas). Las mutaciones se serializan con un bloqueo síncrono y, al
 * terminar, recargan la lista; el manuscrito nunca se queda sin capítulos.
 */
export function WritingPage({ world }: WritingPageProps) {
  const { messages, formats } = useI18n();
  const writing = messages.writing;
  const api = window.worldCraft.writing;

  const [chapters, setChapters] = useState<readonly WritingChapterSummary[]>(
    [],
  );
  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  // Resultado de la última carga y mundo al que pertenece. El estado «cargando»
  // se deriva en render cuando aún no hay resultado para el mundo abierto, para
  // no fijar estado de forma síncrona dentro del efecto.
  const [loadState, setLoadState] = useState<{
    readonly worldId: string | null;
    readonly status: ChaptersStatus;
  }>({ worldId: null, status: 'idle' });
  const [pending, setPending] = useState(false);
  const [operationError, setOperationError] = useState(false);
  const [liveMessage, setLiveMessage] = useState('');

  const worldId = world?.id ?? null;
  // Sin resultado para el mundo abierto se pinta «cargando»: el efecto no
  // fija estado de forma síncrona.
  const status: ChaptersStatus =
    worldId === null
      ? 'idle'
      : loadState.worldId === worldId
        ? loadState.status
        : 'loading';
  // Token de la última lectura: solo la respuesta más reciente escribe estado.
  const loadTokenRef = useRef(0);
  // Mundo al que pertenece el token; una mutación del mundo anterior no debe
  // pisar la carga del nuevo.
  const worldIdRef = useRef<string | null>(worldId);
  // Bloqueo síncrono: `pending` llega tarde a los dobles clics.
  const pendingRef = useRef(false);

  const requestChapters = useCallback(
    async (targetWorldId: string): Promise<ChaptersRequest> => {
      // Una operación pendiente de un mundo que ya no está abierto no recarga.
      if (worldIdRef.current !== targetWorldId) {
        return { status: 'stale' };
      }

      loadTokenRef.current += 1;
      const token = loadTokenRef.current;
      const result = await api.listChapters({ worldId: targetWorldId });

      if (
        token !== loadTokenRef.current ||
        worldIdRef.current !== targetWorldId
      ) {
        return { status: 'stale' };
      }

      if (!result.ok) {
        return { status: 'error' };
      }

      setChapters(result.data);
      return { status: 'ok', chapters: result.data };
    },
    [api],
  );

  const loadChapters = useCallback(
    async (targetWorldId: string): Promise<void> => {
      const request = await requestChapters(targetWorldId);

      if (request.status === 'stale') {
        return;
      }

      if (request.status === 'error') {
        setLoadState({ worldId: targetWorldId, status: 'error' });
        return;
      }

      setActiveChapterId((current) =>
        current !== null &&
        request.chapters.some((chapter) => chapter.id === current)
          ? current
          : (request.chapters[0]?.id ?? null),
      );
      setLoadState({ worldId: targetWorldId, status: 'ready' });
      setOperationError(false);
    },
    [requestChapters],
  );

  useEffect(() => {
    worldIdRef.current = worldId;

    if (worldId === null) {
      // Sin mundo no se pinta la lista; invalidar el token descarta cualquier
      // carga en vuelo sin tocar estado desde el efecto.
      loadTokenRef.current += 1;
      return;
    }

    // La carga se difiere para no fijar estado de forma síncrona en el efecto
    // (mismo patrón que la lista de mapas).
    const timer = window.setTimeout(() => {
      void loadChapters(worldId);
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [worldId, loadChapters]);

  const announce = (message: string): void => {
    setLiveMessage(message);
  };

  const beginPending = (): boolean => {
    if (pendingRef.current) {
      return false;
    }

    pendingRef.current = true;
    setPending(true);
    setOperationError(false);
    return true;
  };

  const endPending = (): void => {
    pendingRef.current = false;
    setPending(false);
  };

  /**
   * Decide el capítulo activo tras una recarga.
   *
   * Conserva el actual (o `preferredId`) si sigue existiendo; si no, cae en
   * `fallbackIndex` acotado a la lista. Así, al eliminar el activo, se elige
   * el vecino de la misma posición o el anterior si era el último.
   */
  const reconcileActive = (
    list: readonly WritingChapterSummary[],
    preferredId: string | null = null,
    fallbackIndex = 0,
  ): void => {
    setActiveChapterId((current) => {
      // Se prefiere el id pedido y, si ya no existe, el activo anterior: una
      // recarga no debe perder la selección si el capítulo sigue ahí.
      for (const candidate of [preferredId, current]) {
        if (
          candidate !== null &&
          list.some((chapter) => chapter.id === candidate)
        ) {
          return candidate;
        }
      }

      const index = Math.min(Math.max(fallbackIndex, 0), list.length - 1);

      return list[index]?.id ?? null;
    });
  };

  const handleCreate = async (): Promise<void> => {
    if (worldId === null || !beginPending()) {
      return;
    }

    const created = await api.createChapter({ worldId });

    if (!created.ok) {
      endPending();
      setOperationError(true);
      return;
    }

    const request = await requestChapters(worldId);
    endPending();

    if (request.status === 'error') {
      setOperationError(true);
      return;
    }

    if (request.status === 'ok') {
      reconcileActive(request.chapters, created.data.id);
      announce(writing.chapters.created(created.data.title));
    }
  };

  const handleRename = async (
    chapterId: string,
    title: string,
  ): Promise<void> => {
    if (worldId === null || !beginPending()) {
      return;
    }

    const result = await api.renameChapter({ worldId, chapterId, title });

    if (!result.ok || result.data === null) {
      endPending();
      setOperationError(true);
      return;
    }

    const request = await requestChapters(worldId);
    endPending();

    if (request.status === 'error') {
      setOperationError(true);
      return;
    }

    if (request.status === 'ok') {
      reconcileActive(request.chapters);
      announce(writing.chapters.renamed(result.data.title));
    }
  };

  const handleMove = async (
    chapterId: string,
    direction: WritingChapterMoveDirection,
  ): Promise<void> => {
    if (worldId === null || !beginPending()) {
      return;
    }

    const result = await api.reorderChapter({ worldId, chapterId, direction });

    if (worldIdRef.current !== worldId) {
      endPending();
      return;
    }

    endPending();

    if (!result.ok) {
      setOperationError(true);
      return;
    }

    // La respuesta ya trae la lista ordenada: no hace falta recargar.
    setChapters(result.data);
    const moved = result.data.find((chapter) => chapter.id === chapterId);

    if (moved !== undefined) {
      announce(writing.chapters.moved(moved.title));
    }
  };

  const handleDelete = async (chapterId: string): Promise<void> => {
    if (worldId === null || !beginPending()) {
      return;
    }

    const deletedIndex = chapters.findIndex(
      (chapter) => chapter.id === chapterId,
    );
    const removedTitle = chapters[deletedIndex]?.title;
    const result = await api.removeChapter({ worldId, chapterId });

    if (!result.ok || !result.data.deleted) {
      endPending();
      setOperationError(true);
      return;
    }

    const request = await requestChapters(worldId);

    if (request.status === 'error') {
      endPending();
      setOperationError(true);
      return;
    }

    if (request.status === 'stale') {
      endPending();
      return;
    }

    if (request.chapters.length === 0) {
      // El manuscrito nunca se queda sin capítulos: se crea uno vacío.
      const created = await api.createChapter({ worldId });

      if (!created.ok) {
        endPending();
        setOperationError(true);
        return;
      }

      const afterCreate = await requestChapters(worldId);
      endPending();

      if (afterCreate.status === 'error') {
        setOperationError(true);
        return;
      }

      if (afterCreate.status === 'ok') {
        reconcileActive(afterCreate.chapters, created.data.id);
      }
    } else {
      endPending();
      reconcileActive(request.chapters, null, deletedIndex);
    }

    if (removedTitle !== undefined && worldIdRef.current === worldId) {
      announce(writing.chapters.removed(removedTitle));
    }
  };

  const activeIndex = chapters.findIndex(
    (chapter) => chapter.id === activeChapterId,
  );
  const activeChapter =
    activeIndex === -1 ? null : (chapters[activeIndex] ?? null);

  const retryLoad = (): void => {
    if (worldId !== null) {
      setLoadState({ worldId, status: 'loading' });
      void loadChapters(worldId);
    }
  };

  return (
    <div className="wc-page">
      <header className="wc-page__intro">
        <h2 className="wc-page__title">{writing.title}</h2>
        <p className="wc-page__section-lead">{writing.lead}</p>
      </header>

      {world === null ? (
        <EmptyState
          title={writing.noWorldTitle}
          description={writing.noWorldDescription}
          headingLevel={3}
        />
      ) : status === 'loading' ? (
        <p className="wc-page__status" role="status">
          {writing.loading}
        </p>
      ) : status === 'error' ? (
        <section className="wc-alert" role="alert">
          <h3 className="wc-alert__title">{writing.errorTitle}</h3>
          <p>{writing.errorDescription}</p>
          <div className="wc-alert__actions">
            <Button variant="secondary" onClick={retryLoad}>
              {writing.retry}
            </Button>
          </div>
        </section>
      ) : (
        <div className="wc-writing">
          <WritingChaptersPanel
            chapters={chapters}
            activeChapterId={activeChapterId}
            busy={pending}
            onSelect={setActiveChapterId}
            onCreate={() => {
              void handleCreate();
            }}
            onRename={(chapterId, title) => {
              void handleRename(chapterId, title);
            }}
            onMove={(chapterId, direction) => {
              void handleMove(chapterId, direction);
            }}
            onDelete={(chapterId) => {
              void handleDelete(chapterId);
            }}
          />

          <div className="wc-writing__main">
            {operationError ? (
              <p className="wc-form__error" role="alert">
                {writing.chapters.operationError}
              </p>
            ) : null}

            {activeChapter === null ? (
              <EmptyState
                title={writing.emptyTitle}
                description={writing.emptyDescription(world.name)}
                headingLevel={3}
              />
            ) : (
              <>
                <h3 className="wc-page__section-title">
                  {activeChapter.title}
                </h3>
                <p className="wc-page__note">
                  {writing.chapters.position(
                    formats.formatNumber(activeIndex + 1),
                  )}
                  {' · '}
                  {formats.plural(
                    activeChapter.wordCount,
                    writing.chapters.wordCount,
                  )}
                </p>
                {activeChapter.textPreview.length === 0 ? null : (
                  <p className="wc-writing__preview">
                    {activeChapter.textPreview}
                  </p>
                )}
                <p className="wc-page__note">
                  {writing.chapters.editorPendingDescription}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      <p className="wc-visually-hidden" role="status" aria-live="polite">
        {liveMessage}
      </p>
    </div>
  );
}
