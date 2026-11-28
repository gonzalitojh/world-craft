import type { ReactNode, RefObject } from 'react';

import type { MapDetail } from '../../shared/contracts/maps';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import { IconButton } from '../components/icon-button';
import { MapLayersPanel } from '../components/maps/map-layers-panel';
import { Menu } from '../components/menu';
import {
  formatZoomLabel,
  MAP_CANVAS_HELP_ID,
} from '../maps/accessibility';
import {
  countFeaturesByLayer,
  hasVisibleFeatures,
  visibleFeatureCount,
} from '../maps/layers';
import type {
  MapThumbnailStatus,
  MapViewerStatus,
} from '../hooks/use-map-viewer';
import { useI18n } from '../i18n/provider';

/** Estado de pantalla del visor, ya resuelto por la página. */
export type MapViewerScreenStatus =
  | 'loading'
  | 'ready'
  | 'error'
  | 'not-found'
  | 'invalid'
  | 'webgl'
  | 'engine';

export interface MapViewerViewProps {
  readonly status: MapViewerScreenStatus;
  readonly viewerStatus: MapViewerStatus;
  readonly detail: MapDetail | null;
  readonly containerRef: RefObject<HTMLDivElement | null>;
  readonly visibility: Readonly<Record<string, boolean>>;
  readonly zoom: number | null;
  readonly layersOpen: boolean;
  readonly thumbnailStatus: MapThumbnailStatus;
  readonly announcement: string;
  readonly onBack: () => void;
  readonly onRetryLoad: () => void;
  readonly onRetryViewer: () => void;
  readonly onToggleLayers: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onFit: () => void;
  readonly onToggleLayer: (layerId: string, visible: boolean) => void;
  readonly onShowAllLayers: () => void;
  readonly onCaptureThumbnail: () => void;
}

function ZoomInIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8.5" cy="8.5" r="5" />
      <path d="M12.2 12.2 16 16M8.5 6.4v4.2M6.4 8.5h4.2" />
    </svg>
  );
}

function ZoomOutIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8.5" cy="8.5" r="5" />
      <path d="M12.2 12.2 16 16M6.4 8.5h4.2" />
    </svg>
  );
}

function FitIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4" />
      <path d="m3.8 3.8 3.2 3.2M16.2 3.8l-3.2 3.2M16.2 16.2l-3.2-3.2M3.8 16.2l3.2-3.2" />
    </svg>
  );
}

interface ViewerAlertProps {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}

function ViewerAlert({ title, description, children }: ViewerAlertProps) {
  return (
    <section className="wc-alert" role="alert">
      <h3 className="wc-alert__title">{title}</h3>
      <p>{description}</p>
      <div className="wc-alert__actions">{children}</div>
    </section>
  );
}

/**
 * Pintura del visor de solo lectura.
 *
 * Presentacional: recibe el estado ya resuelto y las acciones del hook. El
 * lienzo y las placas nunca mezclan texto con el mapa: toda la información va
 * sobre `--surface-raised` opaco o debajo del lienzo. «Editar» es el único
 * control previsto y explica su estado con insignia y texto visible.
 */
export function MapViewerView({
  status,
  viewerStatus,
  detail,
  containerRef,
  visibility,
  zoom,
  layersOpen,
  thumbnailStatus,
  announcement,
  onBack,
  onRetryLoad,
  onRetryViewer,
  onToggleLayers,
  onZoomIn,
  onZoomOut,
  onFit,
  onToggleLayer,
  onShowAllLayers,
  onCaptureThumbnail,
}: MapViewerViewProps) {
  const { messages, formats } = useI18n();
  const mapDocument = detail?.document ?? null;
  const layers = mapDocument?.layers ?? [];
  const counts = countFeaturesByLayer(mapDocument);
  const title = detail?.name ?? messages.shell.views.map;
  const ready = status === 'ready';
  const mapReady = ready && viewerStatus === 'ready';
  const canFit = hasVisibleFeatures(mapDocument, visibility);
  const visibleFeatures = visibleFeatureCount(mapDocument, visibility);
  const totalLayers = layers.length;
  const emptyMap =
    mapDocument !== null &&
    (totalLayers === 0 || mapDocument.features.length === 0);
  const allHidden =
    mapDocument !== null &&
    totalLayers > 0 &&
    mapDocument.features.length > 0 &&
    visibleFeatures === 0;
  const showEmptyPlate = mapReady && emptyMap && !allHidden;
  const showHiddenPlate = mapReady && allHidden;
  const captureDisabled =
    !mapReady || !canFit || thumbnailStatus === 'pending';
  const relative =
    detail === null ? null : formats.formatRelativeTime(detail.updatedAt);
  const zoomLabel =
    zoom === null ? null : formatZoomLabel(zoom, formats.formatNumber);

  return (
    <div
      className="wc-page wc-map-viewer"
      data-viewer-status={status}
      data-map-ready={mapReady ? 'true' : undefined}
    >
      <div className="wc-page__header wc-map-viewer__bar">
        {status === 'ready' || status === 'loading' ? (
          <Button variant="ghost" onClick={onBack}>
            {messages.maps.viewer.back}
          </Button>
        ) : null}

        <div className="wc-map-viewer__identity">
          <h2
            className="wc-map-viewer__title"
            id="wc-map-title"
            tabIndex={-1}
          >
            {title}
          </h2>
          {detail === null ? null : (
            <p className="wc-map-viewer__meta">
              <span className="wc-map-viewer__meta-item">
                {detail.layerCount === 0
                  ? messages.maps.card.layersNone
                  : formats.plural(
                      detail.layerCount,
                      messages.maps.card.layers,
                    )}
              </span>
              <span className="wc-map-viewer__meta-item">
                {detail.featureCount === 0
                  ? messages.maps.card.featuresNone
                  : formats.plural(
                      detail.featureCount,
                      messages.maps.card.features,
                    )}
              </span>
              {relative === null ? null : (
                <time
                  className="wc-map-viewer__meta-item"
                  dateTime={new Date(detail.updatedAt).toISOString()}
                  title={formats.formatDateTime(detail.updatedAt)}
                >
                  {messages.maps.relativeUpdated(relative)}
                </time>
              )}
            </p>
          )}
        </div>

        {ready ? (
          <div className="wc-map-viewer__tools">
            <div
              className="wc-map-viewer__edit"
              role="group"
              aria-label={messages.maps.viewer.editGroupLabel}
            >
              <Button
                variant="secondary"
                disabled
                aria-describedby="wc-map-planned-hint"
              >
                {messages.maps.viewer.plannedEdit}
              </Button>
              <Badge tone="neutral">
                {messages.maps.viewer.plannedBadge}
              </Badge>
            </div>

            <div
              className="wc-map-viewer__zoom"
              role="group"
              aria-label={messages.maps.viewer.viewGroupLabel}
            >
              <IconButton
                label={messages.maps.viewer.zoomOut}
                tooltip={messages.maps.viewer.zoomOut}
                icon={<ZoomOutIcon />}
                onClick={onZoomOut}
                disabled={!mapReady}
              />
              <IconButton
                label={messages.maps.viewer.zoomIn}
                tooltip={messages.maps.viewer.zoomIn}
                icon={<ZoomInIcon />}
                onClick={onZoomIn}
                disabled={!mapReady}
              />
              <IconButton
                label={messages.maps.viewer.fit}
                tooltip={messages.maps.viewer.fit}
                icon={<FitIcon />}
                onClick={onFit}
                disabled={!canFit || !mapReady}
              />
            </div>

            <Button
              variant="secondary"
              aria-expanded={layersOpen}
              aria-controls="wc-map-layers"
              onClick={onToggleLayers}
            >
              {messages.maps.viewer.layersToggle}
            </Button>

            <span
              className="wc-map-viewer__menu"
              aria-busy={thumbnailStatus === 'pending' ? true : undefined}
            >
              <Menu
                label={messages.maps.viewer.thumbnail.menuLabel}
                triggerTooltip={messages.maps.viewer.thumbnail.menuLabel}
                align="end"
                disabled={captureDisabled}
                items={[
                  {
                    id: 'capture-thumbnail',
                    label: messages.maps.viewer.thumbnail.action,
                    disabled: captureDisabled,
                    onSelect: onCaptureThumbnail,
                  },
                ]}
              />
            </span>
          </div>
        ) : null}
      </div>

      {ready ? (
        <p className="wc-map-viewer__hint" id="wc-map-planned-hint">
          {messages.maps.viewer.plannedHint}
        </p>
      ) : null}

      {thumbnailStatus === 'pending' ? (
        <p className="wc-map-viewer__thumbnail-status" role="status">
          {messages.maps.viewer.thumbnail.pending}
        </p>
      ) : null}

      {thumbnailStatus === 'error' ? (
        <p
          className="wc-map-viewer__thumbnail-status wc-map-viewer__thumbnail-status--error"
          role="alert"
        >
          {messages.maps.viewer.thumbnail.error}
        </p>
      ) : null}

      {status === 'loading' ? (
        <p className="wc-page__status" role="status">
          {messages.maps.viewer.loading}
        </p>
      ) : null}

      {status === 'error' ? (
        <ViewerAlert
          title={messages.maps.viewer.errorTitle}
          description={messages.maps.viewer.errorDescription}
        >
          <Button variant="secondary" onClick={onRetryLoad}>
            {messages.maps.viewer.retry}
          </Button>
          <Button variant="ghost" onClick={onBack}>
            {messages.maps.viewer.backToMaps}
          </Button>
        </ViewerAlert>
      ) : null}

      {status === 'not-found' ? (
        <ViewerAlert
          title={messages.maps.viewer.notFoundTitle}
          description={messages.maps.viewer.notFoundDescription}
        >
          <Button variant="secondary" onClick={onBack}>
            {messages.maps.viewer.backToMaps}
          </Button>
        </ViewerAlert>
      ) : null}

      {status === 'invalid' ? (
        <ViewerAlert
          title={messages.maps.viewer.invalidTitle}
          description={messages.maps.viewer.invalidDescription}
        >
          <Button variant="secondary" onClick={onBack}>
            {messages.maps.viewer.backToMaps}
          </Button>
        </ViewerAlert>
      ) : null}

      {status === 'webgl' ? (
        <ViewerAlert
          title={messages.maps.viewer.webglTitle}
          description={messages.maps.viewer.webglDescription}
        >
          <Button variant="secondary" onClick={onRetryViewer}>
            {messages.maps.viewer.recheck}
          </Button>
          <Button variant="ghost" onClick={onBack}>
            {messages.maps.viewer.backToMaps}
          </Button>
        </ViewerAlert>
      ) : null}

      {status === 'engine' ? (
        <ViewerAlert
          title={messages.maps.viewer.engineTitle}
          description={messages.maps.viewer.engineDescription}
        >
          <Button variant="secondary" onClick={onRetryViewer}>
            {messages.maps.viewer.retry}
          </Button>
          <Button variant="ghost" onClick={onBack}>
            {messages.maps.viewer.backToMaps}
          </Button>
        </ViewerAlert>
      ) : null}

      {ready && detail !== null ? (
        <div
          className="wc-map-viewer__body"
          data-layers={layersOpen ? 'open' : 'closed'}
        >
          <section
            className="wc-map-viewer__stage"
            aria-labelledby="wc-map-title"
            aria-busy={!mapReady ? true : undefined}
          >
            <div className="wc-map-viewer__canvas-frame">
              <div className="wc-map-viewer__canvas" ref={containerRef} />

              {!mapReady ? (
                <div className="wc-map-viewer__plate" role="status">
                  <p className="wc-map-viewer__plate-title">
                    {messages.maps.viewer.loading}
                  </p>
                </div>
              ) : null}

              {showEmptyPlate ? (
                <div className="wc-map-viewer__plate">
                  <p className="wc-map-viewer__plate-title">
                    {messages.maps.viewer.emptyTitle}
                  </p>
                  <p>{messages.maps.viewer.emptyDescription}</p>
                </div>
              ) : null}

              {showHiddenPlate ? (
                <div className="wc-map-viewer__plate">
                  <p className="wc-map-viewer__plate-title">
                    {messages.maps.viewer.allHiddenTitle}
                  </p>
                  <p>{messages.maps.viewer.allHiddenDescription}</p>
                  <Button variant="secondary" onClick={onShowAllLayers}>
                    {messages.maps.viewer.showAllLayers}
                  </Button>
                </div>
              ) : null}
            </div>

            {zoomLabel === null ? null : (
              <p className="wc-map-viewer__status">
                {messages.maps.viewer.status(zoomLabel)}
              </p>
            )}
            <p className="wc-map-viewer__help" id={MAP_CANVAS_HELP_ID}>
              {messages.maps.viewer.help}
            </p>
          </section>

          <MapLayersPanel
            id="wc-map-layers"
            layers={layers}
            visibility={visibility}
            counts={counts}
            style={detail.style}
            hidden={!layersOpen}
            onToggle={onToggleLayer}
          />
        </div>
      ) : null}

      <p
        className="wc-visually-hidden"
        id="wc-map-announcer"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </p>
    </div>
  );
}
