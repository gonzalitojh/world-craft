/**
 * Host del editor de mapas (#154, despacho por versión desde #190).
 *
 * Carga el detalle por IPC, resuelve los estados de pantalla (carga, error, no
 * encontrado, inválido) y elige el editor según `document.version`:
 * - v3 → `map-editor-vector-page` (MapLibre/Terra Draw, chunk propio).
 * - v4 → `map-editor-raster-page` (WebGL2, sin MapLibre ni Terra Draw).
 *
 * Ambos editores se cargan con `lazy()` para que el chunk raster no arrastre el
 * motor vectorial ni al revés.
 */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { MapDetail } from '../../shared/contracts/maps';
import type { WorldDetail } from '../../shared/contracts/worlds';
import { useI18n } from '../i18n/provider';
import { Button } from '../components/button';
import { EditorAlert } from '../components/maps/editor-alert';

const MapEditorVectorPage = lazy(async () => {
  const module = await import('./map-editor-vector-page');

  return { default: module.MapEditorVectorPage };
});

const MapEditorRasterPage = lazy(async () => {
  const module = await import('./map-editor-raster-page');

  return { default: module.MapEditorRasterPage };
});

type LoadStatus = 'loading' | 'ready' | 'error' | 'not-found';
type NotifyTone = 'success' | 'error' | 'info';

export interface MapEditorPageProps {
  readonly world: WorldDetail;
  readonly mapId: string;
  readonly onBack: () => void;
  readonly onNotify: (tone: NotifyTone, message: string) => void;
}

interface HostStateProps {
  readonly status: 'loading' | 'error' | 'not-found' | 'invalid';
  readonly detail: MapDetail | null;
  readonly onBack: () => void;
  readonly onRetry: () => void;
}

/**
 * Estados que no llegan a ningún editor. Comparten la armazón de página para
 * que «Volver» y el título sigan disponibles y no haya saltos de layout.
 */
function MapEditorHostState({
  status,
  detail,
  onBack,
  onRetry,
}: HostStateProps) {
  const { messages } = useI18n();
  const copy = messages.maps.editor.canvas;
  const title = detail?.name ?? messages.maps.editor.fallbackTitle;

  return (
    <div
      className="wc-page wc-map-viewer wc-map-editor"
      data-editor-status={status === 'not-found' ? 'not-found' : status}
    >
      <header className="wc-page__header wc-map-viewer__bar wc-map-editor__bar">
        <Button variant="ghost" onClick={onBack}>
          {messages.maps.editor.back}
        </Button>
        <div className="wc-map-viewer__identity">
          <h2 className="wc-map-viewer__title" id="wc-map-title" tabIndex={-1}>
            {title}
          </h2>
        </div>
      </header>

      {status === 'loading' ? (
        <p className="wc-page__status" role="status">
          {messages.maps.editor.loading}
        </p>
      ) : status === 'not-found' ? (
        <EditorAlert
          title={copy.notFoundTitle}
          description={copy.notFoundDescription}
        >
          <Button variant="secondary" onClick={onBack}>
            {copy.backToMaps}
          </Button>
        </EditorAlert>
      ) : status === 'error' ? (
        <EditorAlert
          title={copy.loadErrorTitle}
          description={copy.loadErrorDescription}
        >
          <Button variant="secondary" onClick={onRetry}>
            {copy.retry}
          </Button>
          <Button variant="ghost" onClick={onBack}>
            {copy.backToMaps}
          </Button>
        </EditorAlert>
      ) : (
        <EditorAlert
          title={copy.invalidTitle}
          description={copy.invalidDescription}
        >
          <Button variant="secondary" onClick={onBack}>
            {copy.backToMaps}
          </Button>
        </EditorAlert>
      )}
    </div>
  );
}

export function MapEditorPage({
  world,
  mapId,
  onBack,
  onNotify,
}: MapEditorPageProps) {
  const { messages } = useI18n();
  const api = window.worldCraft.maps;
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [detail, setDetail] = useState<MapDetail | null>(null);
  const [loadToken, setLoadToken] = useState(0);
  const requestRef = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    requestRef.current += 1;
    const request = requestRef.current;
    const result = await api.get({ worldId: world.id, id: mapId });

    if (request !== requestRef.current) {
      return;
    }

    if (!result.ok) {
      setDetail(null);
      // El contrato de `get` no distingue el modo seguro; si no se puede leer,
      // se ofrece reintentar o volver sin inventar un banner global.
      setLoadStatus('error');
      return;
    }

    if (result.data === null) {
      setDetail(null);
      setLoadStatus('not-found');
      return;
    }

    setDetail(result.data);
    setLoadStatus('ready');
  }, [api, mapId, world.id]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [load, loadToken]);

  const retryLoad = (): void => {
    setLoadStatus('loading');
    setLoadToken((current) => current + 1);
  };

  const documentVersion =
    detail === null || detail.documentError !== null || detail.document === null
      ? null
      : detail.document.version;

  if (
    loadStatus !== 'ready' ||
    detail === null ||
    documentVersion === null ||
    (documentVersion !== 3 && documentVersion !== 4)
  ) {
    return (
      <MapEditorHostState
        status={
          loadStatus === 'ready'
            ? 'invalid'
            : loadStatus === 'loading'
              ? 'loading'
              : loadStatus === 'not-found'
                ? 'not-found'
                : 'error'
        }
        detail={detail}
        onBack={onBack}
        onRetry={retryLoad}
      />
    );
  }

  return (
    <Suspense
      fallback={
        <p className="wc-page__status" role="status">
          {messages.maps.editor.loading}
        </p>
      }
    >
      {documentVersion === 3 ? (
        <MapEditorVectorPage
          world={world}
          detail={detail}
          onBack={onBack}
          onNotify={onNotify}
        />
      ) : (
        <MapEditorRasterPage
          world={world}
          detail={detail}
          onBack={onBack}
          onNotify={onNotify}
        />
      )}
    </Suspense>
  );
}
