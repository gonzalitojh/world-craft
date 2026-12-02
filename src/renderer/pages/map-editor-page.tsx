/**
 * Página del editor de mapas (#154).
 *
 * Carga el detalle por IPC y monta el hook diferido de MapLibre/Terra Draw. La
 * página resuelve los estados de pantalla, intercepta «Volver» con cambios y
 * confirma el descarte; la vista presentacional no conoce el motor ni el IPC.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { MapDetail, MapSummary } from '../../shared/contracts/maps';
import type { WorldDetail } from '../../shared/contracts/worlds';
import { createEmptyMapDocument } from '../../shared/maps/document';
import { DEFAULT_MAP_STYLE } from '../../shared/maps/style';
import { useI18n } from '../i18n/provider';
import { useMapEditor } from '../hooks/use-map-editor';
import { MapEditorExitDialog } from '../components/maps/map-editor-exit-dialog';
import { MapEditorView, type MapEditorScreenStatus } from './map-editor-view';

type LoadStatus = 'loading' | 'ready' | 'error' | 'not-found' | 'safe-mode';
type NotifyTone = 'success' | 'error' | 'info';

/** Documento vacío estable para el hook mientras la carga no ha terminado. */
const EMPTY_DOCUMENT = createEmptyMapDocument();

export interface MapEditorPageProps {
  readonly world: WorldDetail;
  readonly mapId: string;
  readonly onBack: () => void;
  readonly onNotify: (tone: NotifyTone, message: string) => void;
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
  const [exitOpen, setExitOpen] = useState(false);
  const [exitPending, setExitPending] = useState(false);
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

  const handleThumbnailSaved = useCallback((summary: MapSummary) => {
    setDetail((current) =>
      current === null
        ? current
        : { ...current, thumbnailAssetId: summary.thumbnailAssetId },
    );
  }, []);

  const mapDocument =
    detail !== null &&
    detail.documentError === null &&
    detail.document !== null &&
    detail.document.version === 3
      ? detail.document
      : null;

  const editor = useMapEditor({
    worldId: world.id,
    mapId,
    mapName: detail?.name ?? messages.maps.editor.fallbackTitle,
    initialDocument: mapDocument ?? EMPTY_DOCUMENT,
    initialRevision: detail?.revision ?? 1,
    style: detail?.style ?? DEFAULT_MAP_STYLE,
    bounds: detail?.bounds ?? null,
    active: loadStatus === 'ready' && mapDocument !== null,
    retryToken: loadToken,
    onThumbnailSaved: handleThumbnailSaved,
    onNotify,
  });

  const saveRef = useRef(editor.state.save);

  useEffect(() => {
    saveRef.current = editor.state.save;
  }, [editor.state.save]);

  const status: MapEditorScreenStatus =
    loadStatus === 'loading'
      ? 'loading'
      : loadStatus === 'error'
        ? 'error'
        : loadStatus === 'not-found'
          ? 'not-found'
          : loadStatus === 'safe-mode'
            ? 'safe-mode'
            : detail === null ||
                detail.document === null ||
                detail.documentError !== null ||
                detail.document.version !== 3
              ? 'invalid'
              : editor.state.status === 'webgl'
                ? 'webgl'
                : editor.state.status === 'engine' ||
                    editor.state.status === 'tools-error'
                  ? 'engine'
                  : 'ready';

  const retryLoad = (): void => {
    setLoadStatus('loading');
    setLoadToken((current) => current + 1);
  };

  const handleBack = (): void => {
    const save = saveRef.current;

    if (save.dirty || save.state === 'error' || save.state === 'conflict') {
      setExitOpen(true);
      return;
    }

    onBack();
  };

  const handleSaveAndExit = async (): Promise<void> => {
    setExitPending(true);
    await editor.actions.saveNow();
    // Se deja un turno para que el hook publique el estado del guardado antes
    // de decidir si se puede navegar.
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
    const current = saveRef.current;
    setExitPending(false);

    if (
      current.dirty ||
      current.state === 'error' ||
      current.state === 'conflict'
    ) {
      return;
    }

    setExitOpen(false);
    onBack();
  };

  const handleDiscardAndExit = async (): Promise<void> => {
    setExitPending(true);
    await editor.actions.discardChanges();
    setExitPending(false);
    setExitOpen(false);
    onBack();
  };

  return (
    <>
      <MapEditorView
        status={status}
        detail={detail}
        state={editor.state}
        actions={editor.actions}
        containerRef={editor.containerRef}
        onBack={handleBack}
        onRetryLoad={retryLoad}
        onRetryEngine={editor.actions.retry}
      />
      {exitOpen ? (
        <MapEditorExitDialog
          open
          saveState={editor.state.save.state}
          pending={exitPending}
          onStay={() => {
            if (!exitPending) {
              setExitOpen(false);
            }
          }}
          onSaveAndExit={() => {
            void handleSaveAndExit();
          }}
          onDiscardAndExit={() => {
            void handleDiscardAndExit();
          }}
        />
      ) : null}
    </>
  );
}
