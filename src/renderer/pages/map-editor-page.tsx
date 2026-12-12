/**
 * Host del editor de mapas (#154, despacho por versión desde #190, #229).
 *
 * Carga el detalle por IPC, resuelve los estados de pantalla (carga, error, no
 * encontrado, inválido) y despacha según `document.version`:
 * - v3 → pantalla de conversión a mapa ilustrado (#229): el original se
 *   conserva y el editor vectorial ya no se monta desde el host.
 * - v4 → `map-editor-raster-page` (WebGL2, sin MapLibre ni Terra Draw), con
 *   chunk propio cargado con `lazy()`.
 */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  MAP_NAME_MAX_LENGTH,
  type MapDetail,
} from '../../shared/contracts/maps';
import type { WorldDetail } from '../../shared/contracts/worlds';
import { useI18n } from '../i18n/provider';
import { Button } from '../components/button';
import { EditorAlert } from '../components/maps/editor-alert';

const MapEditorRasterPage = lazy(async () => {
  const module = await import('./map-editor-raster-page');

  return { default: module.MapEditorRasterPage };
});

type LoadStatus = 'loading' | 'ready' | 'error' | 'not-found';
type ConvertStatus = 'idle' | 'pending' | 'error' | 'name-taken';
/**
 * Conversión ligada al mapa que la originó: al cambiar de mapa se resetea
 * sin arrastrar el estado anterior.
 */
interface ConvertState {
  readonly mapId: string;
  readonly status: ConvertStatus;
}
type EditorScreenStatus =
  'loading' | 'error' | 'not-found' | 'invalid' | 'convert';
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

interface FrameProps {
  readonly status: EditorScreenStatus;
  readonly title: string;
  readonly onBack: () => void;
  /** Bloquea «Volver» mientras una conversión está en curso. */
  readonly backDisabled?: boolean;
  readonly children: ReactNode;
}

/**
 * Armazón compartido por los estados del host y la pantalla de conversión:
 * barra con «Volver» y título, más el cuerpo. Evita duplicar el JSX y los
 * saltos de layout entre estados.
 */
function MapEditorFrame({
  status,
  title,
  onBack,
  backDisabled = false,
  children,
}: FrameProps) {
  const { messages } = useI18n();

  return (
    <div
      className="wc-page wc-map-viewer wc-map-editor"
      data-editor-status={status}
    >
      <header className="wc-page__header wc-map-viewer__bar wc-map-editor__bar">
        <Button variant="ghost" onClick={onBack} disabled={backDisabled}>
          {messages.maps.editor.back}
        </Button>
        <div className="wc-map-viewer__identity">
          <h2 className="wc-map-viewer__title" id="wc-map-title" tabIndex={-1}>
            {title}
          </h2>
        </div>
      </header>
      {children}
    </div>
  );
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
    <MapEditorFrame status={status} title={title} onBack={onBack}>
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
    </MapEditorFrame>
  );
}

interface ConvertStateProps {
  readonly detail: MapDetail;
  readonly status: ConvertStatus;
  /** Nombre que tendrá el mapa convertido, recortado al máximo del contrato. */
  readonly targetName: string;
  readonly onBack: () => void;
  readonly onConvert: () => void;
}

/**
 * Pantalla de conversión de un mapa legacy v3 (#229). Sustituye al editor
 * vectorial dentro de la misma armazón del host: ofrece convertir el mapa a
 * ilustrado (v4) dejando el original intacto.
 */
function MapEditorConvertState({
  detail,
  status,
  targetName,
  onBack,
  onConvert,
}: ConvertStateProps) {
  const { messages } = useI18n();
  const pending = status === 'pending';

  return (
    <MapEditorFrame
      status="convert"
      title={detail.name}
      onBack={onBack}
      backDisabled={pending}
    >
      <p className="wc-page__status">
        {messages.maps.convert.nameLabel}:{' '}
        <span data-map-convert-target>{targetName}</span>
      </p>
      <EditorAlert
        title={messages.maps.convert.title(detail.name)}
        description={messages.maps.convert.body}
      >
        <Button variant="primary" loading={pending} onClick={onConvert}>
          {pending
            ? messages.maps.convert.pending
            : messages.maps.convert.submit}
        </Button>
        <Button variant="ghost" onClick={onBack} disabled={pending}>
          {messages.maps.convert.cancel}
        </Button>
      </EditorAlert>
      {status === 'name-taken' || status === 'error' ? (
        <p className="wc-page__status" role="alert">
          {status === 'name-taken'
            ? messages.maps.form.nameTaken
            : messages.maps.convert.error}
        </p>
      ) : null}
    </MapEditorFrame>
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
  const [convertState, setConvertState] = useState<ConvertState>({
    mapId,
    status: 'idle',
  });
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

  // La conversión pertenece al mapa que la originó: al cambiar de mapa se
  // deriva 'idle' sin arrastrar errores previos (sin efecto: el lint prohíbe
  // llamar a setState síncronamente dentro de un efecto).
  const convertStatus: ConvertStatus =
    convertState.mapId === mapId ? convertState.status : 'idle';

  const setConvertStatus = (status: ConvertStatus): void => {
    setConvertState({ mapId, status });
  };

  const retryLoad = (): void => {
    setLoadStatus('loading');
    setLoadToken((current) => current + 1);
  };

  // Mismo nombre que propone el diálogo de conversión y recortado al máximo del
  // contrato para que mapas con nombres largos no fallen al validar en el main.
  const convertName = (name: string): string =>
    messages.maps.convert.defaultName(name).slice(0, MAP_NAME_MAX_LENGTH);

  const handleConvert = async (): Promise<void> => {
    if (convertStatus === 'pending' || detail === null) {
      return;
    }

    setConvertStatus('pending');

    try {
      const result = await api.convert({
        worldId: world.id,
        id: detail.id,
        name: convertName(detail.name),
      });

      if (!result.ok) {
        setConvertStatus('error');
        return;
      }

      if (result.data.status === 'created') {
        onNotify(
          'success',
          messages.maps.convert.converted(result.data.map.name),
        );
        onBack();
        return;
      }

      // El mapa original no se toca: el usuario puede volver o reintentar. Si el
      // nombre ya existe, el error es determinista y se explica como tal.
      setConvertStatus(
        result.data.status === 'name-taken' ? 'name-taken' : 'error',
      );
    } catch {
      setConvertStatus('error');
    }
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

  if (documentVersion === 3) {
    return (
      <MapEditorConvertState
        detail={detail}
        status={convertStatus}
        targetName={convertName(detail.name)}
        onBack={onBack}
        onConvert={() => {
          void handleConvert();
        }}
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
      <MapEditorRasterPage
        world={world}
        detail={detail}
        onBack={onBack}
        onNotify={onNotify}
      />
    </Suspense>
  );
}
