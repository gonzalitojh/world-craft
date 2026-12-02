/**
 * Editor raster v4 — vista presentacional (#190).
 *
 * No conoce IPC ni WebGL: recibe la cámara, el estado del lienzo y las acciones
 * de la página. Reutiliza la armazón editorial del visor/editor vectorial y
 * añade la barra única de cámara, el papel, la rejilla DOM y los estados. La
 * pantalla completa usa el hook compartido de #163.
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import type { MapDetail } from '../../shared/contracts/maps';
import { MAP_DOCUMENT_V4_CANVAS_PRESET } from '../../shared/maps/document-v4';
import { useFullscreen } from '../hooks/use-fullscreen';
import { useI18n } from '../i18n/provider';
import {
  RASTER_GRID_MAJOR,
  RASTER_GRID_MINOR,
  RASTER_GRID_MIN_SCREEN_GAP,
  RASTER_MAX_SCALE,
  RASTER_WHEEL_STEP,
  fitScale,
  paperRect,
  zoomPercent,
  type RasterCamera,
  type RasterDocumentSize,
  type RasterPoint,
  type RasterViewport,
} from '../raster/camera';
import { Button } from '../components/button';
import { IconButton } from '../components/icon-button';
import { EditorAlert } from '../components/maps/editor-alert';
import {
  ExitFullscreenIcon,
  FitIcon,
  FullscreenIcon,
  GridIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '../components/maps/map-icons';

/** Estado de pantalla del editor raster. */
export type RasterScreenStatus =
  | 'loading'
  | 'ready'
  | 'empty'
  | 'load-error'
  | 'invalid'
  | 'not-found'
  | 'webgl-unsupported'
  | 'lost';

/** Acciones de cámara de la página. */
export interface RasterViewActions {
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
  readonly fit: () => void;
  readonly actualSize: () => void;
  readonly zoomAt: (anchor: RasterPoint, factor: number) => void;
  readonly pan: (deltaX: number, deltaY: number) => void;
  readonly recheck: () => void;
}

export interface MapEditorRasterViewProps {
  readonly detail: MapDetail;
  readonly status: RasterScreenStatus;
  readonly camera: RasterCamera;
  readonly viewport: RasterViewport;
  readonly actions: RasterViewActions;
  readonly setCanvasRef: (node: HTMLCanvasElement | null) => void;
  readonly setContainerRef: (node: HTMLDivElement | null) => void;
  readonly onBack: () => void;
}

/** Color de las líneas de la rejilla: contenido de color constante. */
const GRID_MINOR_COLOR = 'rgba(34, 39, 35, 0.16)';
const GRID_MAJOR_COLOR = 'rgba(34, 39, 35, 0.32)';

const PAN_STEP = 40;
const PAN_STEP_LARGE = 160;

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT')
  );
}

export function MapEditorRasterView({
  detail,
  status,
  camera,
  viewport,
  actions,
  setCanvasRef,
  setContainerRef,
  onBack,
}: MapEditorRasterViewProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.raster;
  const [gridVisible, setGridVisible] = useState(true);
  const [announcement, setAnnouncement] = useState('');
  const [panning, setPanning] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const fullscreenButtonRef = useRef<HTMLButtonElement | null>(null);
  const panOriginRef = useRef<RasterPoint | null>(null);
  const helpId = useId();
  const summaryId = useId();
  const actualSizeHintId = useId();

  const ready = status === 'ready' || status === 'empty';
  const documentV4 = detail.document;
  const size: RasterDocumentSize =
    documentV4 !== null && documentV4.version === 4
      ? documentV4.canvas
      : MAP_DOCUMENT_V4_CANVAS_PRESET;
  const widthLabel = formats.formatNumber(size.width);
  const heightLabel = formats.formatNumber(size.height);
  const sizePlain = `${widthLabel} × ${heightLabel}`;
  const sizeLabel = copy.status.size(widthLabel, heightLabel);
  const title = detail.name.length > 0 ? detail.name : copy.titleFallback;
  const fit = fitScale(size, viewport);
  const minZoom = fit;
  const maxZoom = RASTER_MAX_SCALE;
  const atMin = camera.scale <= minZoom + 1e-6;
  const atMax = camera.scale >= maxZoom - 1e-6;
  const movable = ready;

  const focusSurface = useCallback((): void => {
    surfaceRef.current?.focus();
  }, []);

  const fullscreen = useFullscreen({
    rootRef,
    buttonRef: fullscreenButtonRef,
    enabled: ready,
    copy: messages.maps.editor.fullscreen,
    focusOnEnter: focusSurface,
    announce: setAnnouncement,
  });

  const announce = (message: string): void => {
    // Dos mensajes iguales seguidos seguirían siendo válidos; se limpia antes
    // para que la región viva vuelva a leer el cambio.
    setAnnouncement('');
    window.requestAnimationFrame(() => {
      setAnnouncement(message);
    });
  };

  const toggleGrid = (): void => {
    const next = !gridVisible;

    setGridVisible(next);
    announce(next ? copy.announce.gridOn : copy.announce.gridOff);
  };

  // Espacio + arrastre: se sigue el estado global, pero solo actúa cuando el
  // foco está en la superficie del lienzo para no romper botones ni campos.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || event.defaultPrevented) {
        return;
      }

      const target = event.target;

      if (
        target !== surfaceRef.current &&
        target !== document.body &&
        target !== document.documentElement
      ) {
        return;
      }

      setSpacePressed(true);
      event.preventDefault();
    };
    const handleKeyUp = (event: KeyboardEvent): void => {
      if (event.code === 'Space') {
        setSpacePressed(false);
      }
    };
    const handleBlur = (): void => {
      setSpacePressed(false);
      panOriginRef.current = null;
      setPanning(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  // La rueda debe poder cancelar el scroll de la página: listener no pasivo.
  useEffect(() => {
    const surface = wheelRef.current;

    if (surface === null) {
      return;
    }

    const handleWheel = (event: WheelEvent): void => {
      event.preventDefault();

      if (!ready) {
        return;
      }

      const rect = surface.getBoundingClientRect();
      const factor =
        event.deltaY < 0 ? RASTER_WHEEL_STEP : 1 / RASTER_WHEEL_STEP;

      actions.zoomAt(
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        factor,
      );
    };

    surface.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      surface.removeEventListener('wheel', handleWheel);
    };
  }, [actions, ready]);

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): void => {
    if (!movable || (event.button !== 0 && event.button !== 1)) {
      return;
    }

    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    panOriginRef.current = { x: event.clientX, y: event.clientY };
    setPanning(true);
  };

  const handlePointerMove = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): void => {
    const origin = panOriginRef.current;

    if (origin === null) {
      return;
    }

    actions.pan(event.clientX - origin.x, event.clientY - origin.y);
    panOriginRef.current = { x: event.clientX, y: event.clientY };
  };

  const endPan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    panOriginRef.current = null;
    setPanning(false);

    if (event.currentTarget.hasPointerCapture?.(event.pointerId) === true) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
  };

  const handleSurfaceKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
  ): void => {
    if (!movable || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    if (isEditableTarget(event.target)) {
      return;
    }

    const step = event.shiftKey ? PAN_STEP_LARGE : PAN_STEP;

    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        actions.pan(step, 0);
        return;
      case 'ArrowRight':
        event.preventDefault();
        actions.pan(-step, 0);
        return;
      case 'ArrowUp':
        event.preventDefault();
        actions.pan(0, step);
        return;
      case 'ArrowDown':
        event.preventDefault();
        actions.pan(0, -step);
        return;
      case '+':
      case '=':
        event.preventDefault();
        actions.zoomIn();
        return;
      case '-':
        event.preventDefault();
        actions.zoomOut();
        return;
      case '0':
        event.preventDefault();
        actions.fit();
        announce(copy.announce.fit);
        return;
      case '1':
        event.preventDefault();
        actions.actualSize();
        announce(copy.announce.actualSize);
        return;
      default:
        return;
    }
  };

  const majorGap = RASTER_GRID_MAJOR * camera.scale;
  const minorGap = RASTER_GRID_MINOR * camera.scale;
  const showMajor = majorGap >= RASTER_GRID_MIN_SCREEN_GAP;
  const showMinor = minorGap >= RASTER_GRID_MIN_SCREEN_GAP;
  const paper = paperRect(camera, viewport, size);
  const gridImage: string[] = [];
  const gridSize: string[] = [];

  if (showMajor) {
    gridImage.push(
      `linear-gradient(to right, ${GRID_MAJOR_COLOR} 1px, transparent 1px)`,
      `linear-gradient(to bottom, ${GRID_MAJOR_COLOR} 1px, transparent 1px)`,
    );
    gridSize.push(`${majorGap}px ${majorGap}px`);
  }

  if (showMinor) {
    gridImage.push(
      `linear-gradient(to right, ${GRID_MINOR_COLOR} 1px, transparent 1px)`,
      `linear-gradient(to bottom, ${GRID_MINOR_COLOR} 1px, transparent 1px)`,
    );
    gridSize.push(`${minorGap}px ${minorGap}px`);
  }

  const showGrid = gridVisible && ready && gridImage.length > 0;
  const fatal =
    status === 'load-error' ||
    status === 'invalid' ||
    status === 'not-found' ||
    status === 'webgl-unsupported' ||
    status === 'lost';

  return (
    <div
      ref={rootRef}
      className="wc-page wc-map-viewer wc-raster-editor"
      data-testid="raster-editor"
      data-raster-status={status}
      data-zoom={camera.scale.toFixed(3)}
      data-grid={gridVisible ? 'on' : 'off'}
      data-empty={status === 'empty' ? 'true' : 'false'}
      data-fullscreen={fullscreen.mode === null ? 'false' : 'true'}
      data-fullscreen-mode={fullscreen.mode ?? undefined}
      data-fullscreen-pending={fullscreen.pending ? 'true' : undefined}
    >
      <header className="wc-page__header wc-map-viewer__bar wc-raster-editor__bar">
        <Button variant="ghost" onClick={onBack}>
          {messages.maps.editor.back}
        </Button>

        <div className="wc-map-viewer__identity">
          <h2 className="wc-map-viewer__title" id="wc-map-title" tabIndex={-1}>
            {title}
          </h2>
          <p className="wc-map-viewer__meta">
            <span className="wc-map-viewer__meta-item">
              {messages.maps.form.typeRaster}
            </span>
            <span className="wc-map-viewer__meta-item" data-raster-size="true">
              {sizeLabel}
            </span>
          </p>
        </div>
      </header>

      {fatal ? null : (
        <div className="wc-raster-editor__toolbar" role="presentation">
          <div
            className="wc-raster-editor__toolbar-group"
            role="group"
            aria-label={copy.toolbar.viewGroup}
          >
            <IconButton
              label={copy.toolbar.zoomOut}
              tooltip={copy.toolbar.withShortcut(copy.toolbar.zoomOut, '-')}
              icon={<ZoomOutIcon />}
              disabled={!ready || atMin}
              aria-keyshortcuts="-"
              data-raster-action="zoom-out"
              onClick={actions.zoomOut}
            />
            <IconButton
              label={copy.toolbar.zoomIn}
              tooltip={copy.toolbar.withShortcut(copy.toolbar.zoomIn, '+')}
              icon={<ZoomInIcon />}
              disabled={!ready || atMax}
              aria-keyshortcuts="+"
              data-raster-action="zoom-in"
              onClick={actions.zoomIn}
            />
            <IconButton
              label={copy.toolbar.fit}
              tooltip={copy.toolbar.withShortcut(copy.toolbar.fit, '0')}
              icon={<FitIcon />}
              disabled={!ready}
              aria-keyshortcuts="0"
              data-raster-action="fit"
              onClick={() => {
                actions.fit();
                announce(copy.announce.fit);
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              className="wc-raster-editor__actual-size"
              aria-describedby={actualSizeHintId}
              aria-keyshortcuts="1"
              title={copy.toolbar.withShortcut(copy.toolbar.actualSize, '1')}
              disabled={!ready}
              data-raster-action="actual-size"
              onClick={() => {
                actions.actualSize();
                announce(copy.announce.actualSize);
              }}
            >
              {copy.toolbar.actualSizeShort}
            </Button>
            <p className="wc-visually-hidden" id={actualSizeHintId}>
              {copy.toolbar.actualSize}
            </p>
            <IconButton
              ref={fullscreenButtonRef}
              data-fullscreen-toggle="true"
              label={
                fullscreen.mode === null
                  ? copy.toolbar.fullscreen
                  : copy.toolbar.exitFullscreen
              }
              tooltip={copy.toolbar.withShortcut(
                fullscreen.mode === null
                  ? copy.toolbar.fullscreen
                  : copy.toolbar.exitFullscreen,
                'F11',
              )}
              icon={
                fullscreen.mode === null ? (
                  <FullscreenIcon />
                ) : (
                  <ExitFullscreenIcon />
                )
              }
              pressed={fullscreen.mode !== null}
              loading={fullscreen.pending}
              disabled={!ready}
              aria-keyshortcuts="F11"
              onClick={fullscreen.toggle}
            />
          </div>

          <div
            className="wc-raster-editor__toolbar-group"
            role="group"
            aria-label={copy.toolbar.grid}
          >
            <IconButton
              label={copy.toolbar.grid}
              tooltip={copy.toolbar.grid}
              icon={<GridIcon />}
              pressed={gridVisible}
              disabled={!ready}
              aria-pressed={gridVisible}
              data-raster-action="grid"
              onClick={toggleGrid}
            />
          </div>
        </div>
      )}

      {fatal ? (
        <section className="wc-map-viewer__stage wc-raster-editor__stage">
          {status === 'not-found' ? (
            <EditorAlert
              title={messages.maps.editor.canvas.notFoundTitle}
              description={messages.maps.editor.canvas.notFoundDescription}
            >
              <Button variant="secondary" onClick={onBack}>
                {messages.maps.editor.canvas.backToMaps}
              </Button>
            </EditorAlert>
          ) : status === 'invalid' ? (
            <EditorAlert
              title={messages.maps.editor.canvas.invalidTitle}
              description={messages.maps.editor.canvas.invalidDescription}
            >
              <Button variant="secondary" onClick={onBack}>
                {messages.maps.editor.canvas.backToMaps}
              </Button>
            </EditorAlert>
          ) : status === 'load-error' ? (
            <EditorAlert
              title={messages.maps.editor.canvas.loadErrorTitle}
              description={messages.maps.editor.canvas.loadErrorDescription}
            >
              <Button variant="secondary" onClick={actions.recheck}>
                {messages.maps.editor.canvas.retry}
              </Button>
              <Button variant="ghost" onClick={onBack}>
                {messages.maps.editor.canvas.backToMaps}
              </Button>
            </EditorAlert>
          ) : status === 'lost' ? (
            <EditorAlert
              title={copy.lost.title}
              description={copy.lost.description}
            >
              <Button variant="secondary" onClick={actions.recheck}>
                {copy.unsupported.recheck}
              </Button>
              <Button variant="ghost" onClick={onBack}>
                {messages.maps.editor.canvas.backToMaps}
              </Button>
            </EditorAlert>
          ) : (
            <EditorAlert
              title={copy.unsupported.title}
              description={copy.unsupported.description}
            >
              <Button variant="secondary" onClick={actions.recheck}>
                {copy.unsupported.recheck}
              </Button>
              <Button variant="ghost" onClick={onBack}>
                {messages.maps.editor.canvas.backToMaps}
              </Button>
            </EditorAlert>
          )}
        </section>
      ) : (
        <div className="wc-map-viewer__body wc-raster-editor__body">
          <section
            className="wc-map-viewer__stage wc-raster-editor__stage"
            aria-labelledby="wc-map-title"
            aria-busy={status === 'loading' ? true : undefined}
          >
            <div className="wc-map-viewer__canvas-frame">
              <div
                ref={(node) => {
                  wheelRef.current = node;
                  surfaceRef.current = node;
                  setContainerRef(node);
                }}
                className="wc-map-viewer__canvas wc-raster-editor__surface"
                role="group"
                tabIndex={ready ? 0 : -1}
                aria-label={copy.canvasLabel(title)}
                aria-describedby={`${helpId} ${summaryId}`}
                data-panning={panning ? 'true' : 'false'}
                data-space-pan={spacePressed ? 'true' : 'false'}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={endPan}
                onPointerCancel={endPan}
                onPointerLeave={() => {
                  if (panOriginRef.current === null) {
                    setPanning(false);
                  }
                }}
                onKeyDown={handleSurfaceKeyDown}
              >
                <canvas
                  ref={setCanvasRef}
                  className="wc-raster-editor__canvas"
                  data-testid="raster-editor-canvas"
                  aria-hidden="true"
                />

                <div
                  className="wc-raster-editor__paper"
                  aria-hidden="true"
                  style={{
                    left: `${paper.left}px`,
                    top: `${paper.top}px`,
                    width: `${paper.width}px`,
                    height: `${paper.height}px`,
                  }}
                >
                  {showGrid ? (
                    <span
                      className="wc-raster-editor__grid"
                      style={{
                        backgroundImage: gridImage.join(', '),
                        backgroundSize: gridSize.join(', '),
                      }}
                    />
                  ) : null}
                </div>

                {status === 'empty' ? (
                  <div className="wc-raster-editor__empty" data-empty-badge>
                    <p className="wc-raster-editor__empty-title">
                      {copy.empty.badge}
                    </p>
                    <p className="wc-raster-editor__empty-description">
                      {copy.empty.description}
                    </p>
                  </div>
                ) : null}
              </div>

              {status === 'loading' ? (
                <div className="wc-map-viewer__plate" role="status">
                  <p className="wc-map-viewer__plate-title">{copy.loading}</p>
                </div>
              ) : null}

              <p className="wc-visually-hidden" id={summaryId}>
                {copy.canvasSummary(sizePlain)}
              </p>
            </div>

            <div className="wc-raster-editor__statusbar">
              <span data-raster-zoom>
                {copy.status.zoom(String(zoomPercent(camera)))}
              </span>
              <span>{sizeLabel}</span>
              <span>
                {gridVisible ? copy.status.gridOn : copy.status.gridOff}
              </span>
            </div>

            <div className="wc-raster-editor__help-row">
              <p className="wc-map-viewer__help" id={helpId}>
                {copy.help}
              </p>
              {fullscreen.mode === 'window' ? (
                <p
                  className="wc-raster-editor__fullscreen-notice"
                  data-fullscreen-notice="window"
                >
                  {messages.maps.editor.fullscreen.windowFallback}
                </p>
              ) : null}
            </div>
          </section>
        </div>
      )}

      <p
        className="wc-visually-hidden"
        id="wc-raster-editor-announcer"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </p>
    </div>
  );
}
