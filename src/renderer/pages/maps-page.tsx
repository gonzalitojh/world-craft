import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  MapCreateInput,
  MapDetail,
  MapSummary,
  MapUpdateInput,
} from '../../shared/contracts/maps';
import type { WorldDetail } from '../../shared/contracts/worlds';
import { MAP_DOCUMENT_V4_VERSION } from '../../shared/maps/document-v4';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import { EmptyState } from '../components/empty-state';
import { MapCard, type MapCardActions } from '../components/maps/map-card';
import { MapConvertDialog } from '../components/maps/map-convert-dialog';
import {
  MapDuplicateDialog,
  type MapDuplicateSubmitResult,
} from '../components/maps/map-duplicate-dialog';
import {
  MapFormDialog,
  type MapFormSubmitResult,
} from '../components/maps/map-form-dialog';
import { Skeleton } from '../components/skeleton';
import { WorldConfirmDialog } from '../components/worlds/world-confirm-dialog';
import { useI18n } from '../i18n/provider';

/** Mapas por página; el cursor lo decide el proceso principal. */
const MAPS_PAGE_LIMIT = 24;

type ListStatus = 'loading' | 'ready' | 'error' | 'unavailable';
type NotifyTone = 'success' | 'error' | 'info';

type DialogState =
  | { readonly kind: 'create' }
  | { readonly kind: 'edit'; readonly map: MapDetail }
  | { readonly kind: 'duplicate'; readonly map: MapSummary }
  | { readonly kind: 'convert'; readonly map: MapDetail }
  | { readonly kind: 'delete'; readonly map: MapSummary }
  | null;

export interface MapsPageProps {
  readonly world: WorldDetail;
  readonly onBack: () => void;
  readonly onOpenMap: (mapId: string) => void;
  readonly onNotify: (tone: NotifyTone, message: string) => void;
}

function toSummary(detail: MapDetail): MapSummary {
  return {
    id: detail.id,
    worldId: detail.worldId,
    name: detail.name,
    description: detail.description,
    layerCount: detail.layerCount,
    featureCount: detail.featureCount,
    thumbnailAssetId: detail.thumbnailAssetId,
    revision: detail.revision,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

function focusLater(selector: string): void {
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(selector)?.focus();
  });
}

/**
 * Lista de mapas de un mundo.
 *
 * La página posee la lista y los diálogos; cada mutación actualiza la tarjeta
 * en su sitio para no perder el foco ni recargar la rejilla. La paginación usa
 * cursor y una única región viva. La visibilidad y el contenido del mapa no se
 * tocan aquí: eso pertenece al visor.
 */
export function MapsPage({
  world,
  onBack,
  onOpenMap,
  onNotify,
}: MapsPageProps) {
  const { messages, formats } = useI18n();
  const api = window.worldCraft.maps;
  const [items, setItems] = useState<readonly MapSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<ListStatus>('loading');
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [liveMessage, setLiveMessage] = useState('');
  const [dialog, setDialog] = useState<DialogState>(null);
  const [pending, setPending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [convertError, setConvertError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);

  const loadFirstPage = useCallback(async (): Promise<void> => {
    requestRef.current += 1;
    const request = requestRef.current;
    setLoadMoreError(false);

    const result = await api.list({
      worldId: world.id,
      limit: MAPS_PAGE_LIMIT,
    });

    if (request !== requestRef.current) {
      return;
    }

    if (!result.ok) {
      setStatus('error');
      return;
    }

    if (!result.data.available) {
      setItems([]);
      setNextCursor(null);
      setStatus('unavailable');
      return;
    }

    setItems(result.data.items);
    setNextCursor(result.data.nextCursor);
    setStatus('ready');
  }, [api, world.id]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadFirstPage();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loadFirstPage]);

  const loadMore = async (): Promise<void> => {
    if (nextCursor === null || loadingMore) {
      return;
    }

    setLoadingMore(true);
    setLoadMoreError(false);

    const result = await api.list({
      worldId: world.id,
      cursor: nextCursor,
      limit: MAPS_PAGE_LIMIT,
    });

    if (!result.ok) {
      setLoadingMore(false);
      setLoadMoreError(true);
      return;
    }

    const nextItems = [...items, ...result.data.items];
    setItems(nextItems);
    setNextCursor(result.data.nextCursor);
    setLoadingMore(false);

    if (result.data.items.length > 0) {
      setLiveMessage(
        formats.plural(result.data.items.length, messages.maps.list.loadedMore),
      );
    }

    window.requestAnimationFrame(() => {
      if (result.data.nextCursor === null) {
        const last = nextItems[nextItems.length - 1];

        if (last !== undefined) {
          focusLater(`[data-map-open="${last.id}"]`);
        }
      } else {
        moreButtonRef.current?.focus();
      }
    });
  };

  const openEdit = async (map: MapSummary): Promise<void> => {
    const result = await api.get({ worldId: world.id, id: map.id });

    if (!result.ok || result.data === null) {
      onNotify('error', messages.maps.form.editError);
      return;
    }

    setDialog({ kind: 'edit', map: result.data });
  };

  /**
   * Comprueba que el mapa origen siga siendo un v3 antes de abrir el diálogo:
   * un mapa ya ilustrado (v4) no se convierte y un documento ilegible no
   * permite copiarlo.
   */
  const openConvert = async (map: MapSummary): Promise<void> => {
    const result = await api.get({ worldId: world.id, id: map.id });

    if (!result.ok || result.data === null) {
      onNotify('error', messages.maps.convert.error);
      return;
    }

    const detail = result.data;

    if (detail.document === null) {
      onNotify('error', messages.maps.convert.error);
      return;
    }

    if (detail.document.version === MAP_DOCUMENT_V4_VERSION) {
      onNotify('info', messages.maps.convert.alreadyConverted(detail.name));
      return;
    }

    setConvertError(null);
    setDialog({ kind: 'convert', map: detail });
  };

  const closeForm = (): void => {
    if (pending) {
      return;
    }

    const active = dialog;
    setDialog(null);
    setConvertError(null);

    if (
      active?.kind === 'edit' ||
      active?.kind === 'duplicate' ||
      active?.kind === 'convert'
    ) {
      focusLater(`[data-map-open="${active.map.id}"]`);
    } else if (active?.kind === 'create') {
      focusLater('#wc-maps-create, #wc-maps-empty-create');
    }
  };

  const submitCreate = async (
    input: MapCreateInput | MapUpdateInput,
  ): Promise<MapFormSubmitResult> => {
    if (pending || 'id' in input) {
      return 'failed';
    }

    setPending(true);
    const result = await api.create(input);
    setPending(false);

    if (!result.ok) {
      return 'failed';
    }

    if (result.data.status === 'name-taken') {
      return 'name-taken';
    }

    if (result.data.status === 'not-found') {
      return 'failed';
    }

    const summary = toSummary(result.data.map);
    setItems((current) => [summary, ...current]);
    setStatus('ready');
    setDialog(null);
    onNotify('success', messages.maps.form.created(summary.name));
    focusLater(`[data-map-open="${summary.id}"]`);
    return 'saved';
  };

  const submitEdit = async (
    input: MapCreateInput | MapUpdateInput,
  ): Promise<MapFormSubmitResult> => {
    if (pending || !('id' in input)) {
      return 'failed';
    }

    setPending(true);
    const result = await api.update(input);
    setPending(false);

    if (!result.ok) {
      return 'failed';
    }

    if (result.data.status === 'name-taken') {
      return 'name-taken';
    }

    if (result.data.status === 'not-found') {
      return 'failed';
    }

    const summary = toSummary(result.data.map);
    setItems((current) =>
      current.map((item) => (item.id === summary.id ? summary : item)),
    );
    setDialog(null);
    onNotify('success', messages.maps.form.updated(summary.name));
    focusLater(`[data-map-open="${summary.id}"]`);
    return 'saved';
  };

  const submitDuplicate = async (
    name: string,
  ): Promise<MapDuplicateSubmitResult> => {
    if (pending || dialog?.kind !== 'duplicate') {
      return 'failed';
    }

    const map = dialog.map;
    setPending(true);
    const result = await api.duplicate({
      worldId: world.id,
      id: map.id,
      name,
    });
    setPending(false);

    if (!result.ok) {
      return 'failed';
    }

    if (result.data.status === 'name-taken') {
      return 'name-taken';
    }

    if (result.data.status === 'not-found') {
      return 'failed';
    }

    const summary = toSummary(result.data.map);
    setItems((current) => [summary, ...current]);
    setStatus('ready');
    setDialog(null);
    onNotify('success', messages.maps.duplicate.duplicated(summary.name));
    focusLater(`[data-map-open="${summary.id}"]`);
    return 'saved';
  };

  const submitConvert = async (name: string): Promise<void> => {
    if (pending || dialog?.kind !== 'convert') {
      return;
    }

    const map = dialog.map;
    setPending(true);
    setConvertError(null);
    const result = await api.convert({
      worldId: world.id,
      id: map.id,
      name,
    });
    setPending(false);

    if (result.ok && result.data.status === 'name-taken') {
      setConvertError(messages.maps.form.nameTaken);
      return;
    }

    if (result.ok && result.data.status === 'created') {
      const summary = toSummary(result.data.map);
      setItems((current) => [summary, ...current]);
      setStatus('ready');
      setDialog(null);
      onNotify('success', messages.maps.convert.converted(summary.name));
      focusLater(`[data-map-open="${summary.id}"]`);
      return;
    }

    onNotify('error', messages.maps.convert.error);
    setDialog(null);
    focusLater(`[data-map-open="${map.id}"]`);
  };

  const confirmDelete = async (): Promise<void> => {
    if (pending || dialog?.kind !== 'delete') {
      return;
    }

    const map = dialog.map;
    const index = items.findIndex((item) => item.id === map.id);
    setPending(true);
    setDeleteError(null);
    const result = await api.remove({ worldId: world.id, id: map.id });
    setPending(false);

    if (!result.ok || result.data.status !== 'deleted') {
      setDeleteError(messages.maps.delete.error);
      return;
    }

    const remaining = items.filter((item) => item.id !== map.id);
    setItems(remaining);
    setDialog(null);
    onNotify('success', messages.maps.delete.deleted(map.name));

    if (remaining.length === 0) {
      focusLater('#wc-maps-empty-create');
      return;
    }

    const target = remaining[Math.min(index, remaining.length - 1)];

    if (target !== undefined) {
      focusLater(`[data-map-open="${target.id}"]`);
    }
  };

  const actions: MapCardActions = {
    onOpen: (map) => {
      onOpenMap(map.id);
    },
    onEdit: (map) => {
      void openEdit(map);
    },
    onDuplicate: (map) => {
      setDialog({ kind: 'duplicate', map });
    },
    onConvert: (map) => {
      void openConvert(map);
    },
    onDelete: (map) => {
      setDeleteError(null);
      setDialog({ kind: 'delete', map });
    },
  };

  const showHeaderCreate = status === 'ready' && items.length > 0;
  const countLabel =
    nextCursor === null
      ? formats.plural(items.length, messages.maps.list.count)
      : messages.maps.list.countAtLeast(formats.formatNumber(items.length));

  return (
    <div className="wc-page wc-page--maps">
      <div className="wc-page__header">
        <Button variant="ghost" onClick={onBack}>
          {messages.maps.list.backToWorld}
        </Button>
        {showHeaderCreate ? (
          <Button
            id="wc-maps-create"
            onClick={() => {
              setDialog({ kind: 'create' });
            }}
          >
            {messages.maps.list.create}
          </Button>
        ) : null}
      </div>

      <header className="wc-page__intro">
        <h2 className="wc-page__title" id="wc-maps-title" tabIndex={-1}>
          {messages.maps.list.title}
        </h2>
        <p className="wc-page__lead">{messages.maps.list.lead}</p>
      </header>

      {status === 'ready' && items.length > 0 ? (
        <div className="wc-maps__meta">
          <Badge tone="neutral">{countLabel}</Badge>
          <p className="wc-page__note">{messages.maps.list.trashNote}</p>
        </div>
      ) : null}

      {status === 'loading' ? (
        <div className="wc-maps__loading" aria-busy="true">
          <ul className="wc-map-grid" aria-hidden="true">
            {[0, 1, 2, 3].map((index) => (
              <li className="wc-map-card wc-map-card--skeleton" key={index}>
                <Skeleton variant="block" height="auto" />
                <div className="wc-map-card__body">
                  <Skeleton width="65%" height="1.25rem" />
                  <Skeleton width="90%" height="0.9rem" />
                  <Skeleton width="50%" height="0.75rem" />
                </div>
              </li>
            ))}
          </ul>
          <p className="wc-visually-hidden" role="status">
            {messages.maps.list.loading}
          </p>
        </div>
      ) : null}

      {status === 'error' ? (
        <section className="wc-alert" role="alert">
          <h3 className="wc-alert__title">{messages.maps.list.errorTitle}</h3>
          <p>{messages.maps.list.errorDescription}</p>
          <div className="wc-alert__actions">
            <Button
              variant="secondary"
              onClick={() => {
                setStatus('loading');
                void loadFirstPage();
              }}
            >
              {messages.maps.list.retry}
            </Button>
            <Button variant="ghost" onClick={onBack}>
              {messages.maps.list.backToWorld}
            </Button>
          </div>
        </section>
      ) : null}

      {status === 'unavailable' ? (
        <section className="wc-alert" role="alert">
          <h3 className="wc-alert__title">{messages.maps.safeMode.title}</h3>
          <p>{messages.maps.safeMode.description}</p>
          <div className="wc-alert__actions">
            <Button variant="ghost" onClick={onBack}>
              {messages.maps.list.backToWorld}
            </Button>
          </div>
        </section>
      ) : null}

      {status === 'ready' && items.length === 0 ? (
        <div id="wc-maps-empty" tabIndex={-1}>
          <EmptyState
            title={messages.maps.list.emptyTitle}
            description={messages.maps.list.emptyDescription}
            action={
              <Button
                id="wc-maps-empty-create"
                onClick={() => {
                  setDialog({ kind: 'create' });
                }}
              >
                {messages.maps.list.create}
              </Button>
            }
          />
        </div>
      ) : null}

      {status === 'ready' && items.length > 0 ? (
        <>
          <ul className="wc-map-grid">
            {items.map((map) => (
              <li className="wc-map-grid__item" key={map.id}>
                <MapCard map={map} actions={actions} />
              </li>
            ))}
          </ul>

          {nextCursor === null ? null : (
            <div className="wc-maps__more">
              <Button
                ref={moreButtonRef}
                variant="secondary"
                loading={loadingMore}
                onClick={() => {
                  void loadMore();
                }}
              >
                {messages.maps.list.loadMore}
              </Button>
              {loadMoreError ? (
                <p className="wc-field__error" role="alert">
                  {messages.maps.list.loadMoreError}
                </p>
              ) : null}
            </div>
          )}

          <p className="wc-visually-hidden" role="status" aria-live="polite">
            {liveMessage}
          </p>
        </>
      ) : null}

      {dialog?.kind === 'create' ? (
        <MapFormDialog
          open
          mode="create"
          worldId={world.id}
          pending={pending}
          onClose={closeForm}
          onSubmit={submitCreate}
        />
      ) : null}

      {dialog?.kind === 'edit' ? (
        <MapFormDialog
          open
          mode="edit"
          worldId={world.id}
          map={dialog.map}
          pending={pending}
          onClose={closeForm}
          onSubmit={submitEdit}
        />
      ) : null}

      {dialog?.kind === 'duplicate' ? (
        <MapDuplicateDialog
          open
          map={dialog.map}
          pending={pending}
          onClose={closeForm}
          onSubmit={submitDuplicate}
        />
      ) : null}

      {dialog?.kind === 'convert' ? (
        <MapConvertDialog
          open
          mapName={dialog.map.name}
          defaultName={messages.maps.convert.defaultName(dialog.map.name)}
          pending={pending}
          error={convertError ?? undefined}
          onClose={closeForm}
          onSubmit={(name) => {
            void submitConvert(name);
          }}
        />
      ) : null}

      {dialog?.kind === 'delete' ? (
        <WorldConfirmDialog
          open
          title={messages.maps.delete.title(dialog.map.name)}
          body={messages.maps.delete.body}
          confirmLabel={messages.maps.delete.submit}
          tone="danger"
          pending={pending}
          error={deleteError ?? undefined}
          onClose={() => {
            if (!pending) {
              const map = dialog.map;
              setDialog(null);
              focusLater(`[data-map-open="${map.id}"]`);
            }
          }}
          onConfirm={() => {
            void confirmDelete();
          }}
        />
      ) : null}
    </div>
  );
}
