import { useCallback, useEffect, useRef, useState } from 'react';

import type { MapDetail, MapSummary } from '../../shared/contracts/maps';
import type { WorldDetail } from '../../shared/contracts/worlds';
import { DEFAULT_MAP_STYLE } from '../../shared/maps/style';
import { useI18n } from '../i18n/provider';
import { useMapViewer } from '../hooks/use-map-viewer';
import { MapViewerView } from './map-viewer-view';

type LoadStatus = 'loading' | 'ready' | 'error' | 'not-found';
type NotifyTone = 'success' | 'error' | 'info';

export interface MapViewerPageProps {
  readonly world: WorldDetail;
  readonly mapId: string;
  readonly onBack: () => void;
  readonly onNotify: (tone: NotifyTone, message: string) => void;
}

/**
 * Visor de solo lectura de un mapa.
 *
 * La página carga el detalle por IPC, valida el documento y monta el hook
 * diferido de MapLibre. Un fallo de carga no pisa datos: solo cambia el estado
 * visible y ofrece reintentar o volver. La única escritura es la miniatura, que
 * confirma el hook con el resumen actualizado.
 */
export function MapViewerPage({
  world,
  mapId,
  onBack,
  onNotify,
}: MapViewerPageProps) {
  const { messages } = useI18n();
  const api = window.worldCraft.maps;
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [detail, setDetail] = useState<MapDetail | null>(null);
  const [loadToken, setLoadToken] = useState(0);
  const [layersOpen, setLayersOpen] = useState(true);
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

  const handleThumbnailSaved = useCallback(
    (summary: MapSummary) => {
      setDetail((current) =>
        current === null
          ? current
          : {
              ...current,
              thumbnailAssetId: summary.thumbnailAssetId,
            },
      );
      onNotify('success', messages.maps.viewer.thumbnail.success);
    },
    [messages, onNotify],
  );

  const mapDocument =
    detail !== null && detail.documentError === null && detail.document !== null
      ? detail.document
      : null;

  const viewer = useMapViewer({
    worldId: world.id,
    mapId,
    mapName: detail?.name ?? messages.shell.views.map,
    mapDocument,
    style: detail?.style ?? DEFAULT_MAP_STYLE,
    bounds: detail?.bounds ?? null,
    active: loadStatus === 'ready' && mapDocument !== null,
    retryToken: loadToken,
    onThumbnailSaved: handleThumbnailSaved,
  });

  const status =
    loadStatus === 'loading'
      ? 'loading'
      : loadStatus === 'error'
        ? 'error'
        : loadStatus === 'not-found'
          ? 'not-found'
          : detail === null ||
              detail.document === null ||
              detail.documentError !== null
            ? 'invalid'
            : viewer.state.status === 'webgl'
              ? 'webgl'
              : viewer.state.status === 'engine'
                ? 'engine'
                : 'ready';

  const showAllLayers = (): void => {
    viewer.actions.showAllLayers();

    if (!layersOpen) {
      setLayersOpen(true);
    }

    // El panel puede estar cerrado: se abre y se espera al commit para que la
    // casilla exista y sea enfocable. El doble frame cubre el render del panel.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>('#wc-map-layers input[type="checkbox"]')
          ?.focus();
      });
    });
  };

  return (
    <MapViewerView
      status={status}
      viewerStatus={viewer.state.status}
      detail={detail}
      containerRef={viewer.containerRef}
      visibility={viewer.state.visibility}
      zoom={viewer.state.zoom}
      layersOpen={layersOpen}
      thumbnailStatus={viewer.state.thumbnailStatus}
      announcement={viewer.state.announcement}
      onBack={onBack}
      onRetryLoad={() => {
        setLoadStatus('loading');
        setLoadToken((current) => current + 1);
      }}
      onRetryViewer={viewer.actions.retry}
      onToggleLayers={() => {
        setLayersOpen((current) => !current);
      }}
      onZoomIn={viewer.actions.zoomIn}
      onZoomOut={viewer.actions.zoomOut}
      onFit={viewer.actions.fit}
      onToggleLayer={viewer.actions.toggleLayer}
      onShowAllLayers={showAllLayers}
      onCaptureThumbnail={viewer.actions.captureThumbnail}
    />
  );
}
