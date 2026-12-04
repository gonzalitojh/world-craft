/**
 * Panel de capas y escala del editor raster v4 (#191).
 *
 * Presenta las seis capas canónicas en orden de pintado inverso (la primera
 * fila queda encima). No crea, renombra ni borra capas: solo selección,
 * visibilidad, bloqueo, opacidad y orden. El estado nunca depende solo del
 * color: cada fila lleva texto, atributos `data-*` y nombres accesibles. La
 * sección de escala edita `canvas.metersPerPixel` y resume el tamaño del
 * lienzo en el mapa.
 */
import { useId, useState } from 'react';
import type { KeyboardEvent } from 'react';

import type {
  MapV4Layer,
  MapV4LayerId,
  MapV4Canvas,
} from '../../../shared/maps/document-v4';
import type { RasterActiveLayerStatus } from '../../hooks/use-raster-editor';
import { useI18n } from '../../i18n/provider';
import {
  formatScaleBarValue,
  type MapMeasureNumberFormat,
  type MapMeasureUnits,
} from '../../maps/editor/measure';
import {
  normalizeRasterScale,
  type RasterLayerDirection,
} from '../../raster/layers';
import { Button } from '../button';
import { IconButton } from '../icon-button';
import { EyeIcon, EyeOffIcon, LockIcon, UnlockIcon } from './map-icons';

export interface RasterLayersPanelProps {
  readonly layers: readonly MapV4Layer[];
  readonly canvas: MapV4Canvas;
  /** Capa que recibirá las próximas acciones de dibujo. */
  readonly activeLayerId: MapV4LayerId;
  /** Editabilidad derivada de la capa activa según el documento actual. */
  readonly activeLayerStatus: RasterActiveLayerStatus;
  readonly onSelectLayer: (layerId: MapV4LayerId) => void;
  readonly onToggleVisible: (layerId: MapV4LayerId, visible: boolean) => void;
  readonly onToggleLocked: (layerId: MapV4LayerId, locked: boolean) => void;
  readonly onOpacityChange: (layerId: MapV4LayerId, opacity: number) => void;
  /** Anuncia una sola vez la opacidad al soltar, salir o terminar la tecla. */
  readonly onOpacityCommit: (layerId: MapV4LayerId) => void;
  readonly onMove: (
    layerId: MapV4LayerId,
    direction: RasterLayerDirection,
  ) => void;
  readonly onMetersPerPixelChange: (metersPerPixel: number) => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT')
  );
}

/** Convierte el texto del campo a un número positivo, o `null` si no lo es. */
function parseScale(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');

  if (trimmed.length === 0) {
    return null;
  }

  const value = Number(trimmed);

  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Formatea el tamaño del lienzo en el mapa.
 *
 * Una escala muy pequeña produciría «0 m»; se muestra «< 1 m» para no dar una
 * lectura falsa de tamaño cero.
 */
function formatCanvasSize(
  meters: number,
  format: MapMeasureNumberFormat,
  units: MapMeasureUnits,
): string {
  if (meters > 0 && meters < 1) {
    return `< 1 ${units.m}`;
  }

  return formatScaleBarValue(meters, format, units);
}

export function RasterLayersPanel({
  layers,
  canvas,
  activeLayerId,
  activeLayerStatus,
  onSelectLayer,
  onToggleVisible,
  onToggleLocked,
  onOpacityChange,
  onOpacityCommit,
  onMove,
  onMetersPerPixelChange,
}: RasterLayersPanelProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.raster;
  const units = messages.maps.editor.measure.unit;
  const scaleId = useId();
  const scaleHelpId = useId();
  const scaleErrorId = useId();
  const [scaleDraft, setScaleDraft] = useState<{
    readonly source: number;
    readonly text: string;
  } | null>(null);
  const [scaleAttempted, setScaleAttempted] = useState(false);

  // El campo es controlado por un borrador local. Si la escala guardada cambia
  // (por recarga o copia), el borrador deja de aplicar y se muestra el valor
  // nuevo sin un efecto que provoque renders en cascada.
  const draftActive =
    scaleDraft !== null && scaleDraft.source === canvas.metersPerPixel;
  const scaleText = draftActive
    ? scaleDraft.text
    : String(canvas.metersPerPixel);
  const parsedScale = parseScale(scaleText);
  const normalizedScale =
    parsedScale === null ? null : normalizeRasterScale(parsedScale);
  // El error aparece solo tras intentar confirmar o salir del campo.
  const scaleError =
    scaleAttempted && draftActive && normalizedScale === null
      ? copy.scale.invalid
      : null;

  const frontToBack = [...layers].reverse();
  const visibleCount = layers.filter((layer) => layer.visible).length;
  const widthSize = formatCanvasSize(
    canvas.width * canvas.metersPerPixel,
    formats.formatNumber,
    units,
  );
  const heightSize = formatCanvasSize(
    canvas.height * canvas.metersPerPixel,
    formats.formatNumber,
    units,
  );

  const commitScale = (): void => {
    setScaleAttempted(true);

    if (normalizedScale === null) {
      return;
    }

    setScaleAttempted(false);
    onMetersPerPixelChange(normalizedScale);
  };

  const handleRowKeyDown = (
    event: KeyboardEvent<HTMLLIElement>,
    layer: MapV4Layer,
    canMoveUp: boolean,
    canMoveDown: boolean,
  ): void => {
    if (
      !event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      isEditableTarget(event.target)
    ) {
      return;
    }

    if (event.key === 'ArrowUp' && canMoveUp) {
      event.preventDefault();
      onMove(layer.id, 'up');
      return;
    }

    if (event.key === 'ArrowDown' && canMoveDown) {
      event.preventDefault();
      onMove(layer.id, 'down');
    }
  };

  return (
    <aside
      className="wc-raster-editor__panel"
      aria-label={copy.layers.panelLabel}
      data-raster-panel="true"
    >
      <section className="wc-raster-editor__panel-section wc-raster-editor__panel-layers">
        <div className="wc-raster-editor__panel-heading">
          <h3 className="wc-raster-editor__panel-title">{copy.layers.title}</h3>
          <p className="wc-raster-editor__panel-summary">
            {copy.layers.summary(
              formats.formatNumber(visibleCount),
              formats.formatNumber(layers.length),
            )}
          </p>
        </div>
        <p className="wc-raster-editor__panel-note">{copy.layers.orderNote}</p>

        <ul className="wc-raster-editor__layer-list">
          {frontToBack.map((layer) => {
            const index = layers.findIndex((entry) => entry.id === layer.id);
            const canMoveUp = index >= 0 && index < layers.length - 1;
            const canMoveDown = index > 0;
            const name = copy.layers.names[layer.id];
            const percent = formats.formatNumber(
              Math.round(layer.opacity * 100),
            );
            const active = layer.id === activeLayerId;
            // Los indicadores salen del documento; `activeLayerStatus` solo
            // decide si la capa activa puede recibir dibujo.
            const hidden = !layer.visible;
            const locked = layer.locked;
            const statusId = `wc-raster-layer-status-${layer.id}`;
            const stateLabels: string[] = [];

            if (active) {
              stateLabels.push(copy.layers.active);
            }

            if (hidden) {
              stateLabels.push(copy.layers.hidden);
            }

            if (locked) {
              stateLabels.push(copy.layers.locked);
            }

            if (active && activeLayerStatus !== 'editable') {
              stateLabels.push(copy.layers.notEditable);
            }

            const stateLabel =
              stateLabels.length === 0 ? null : stateLabels.join(' · ');

            return (
              <li
                key={layer.id}
                className="wc-raster-editor__layer"
                data-layer-id={layer.id}
                data-active={active ? 'true' : 'false'}
                data-visible={layer.visible ? 'true' : 'false'}
                data-locked={layer.locked ? 'true' : 'false'}
                onKeyDown={(event) => {
                  handleRowKeyDown(event, layer, canMoveUp, canMoveDown);
                }}
              >
                <div className="wc-raster-editor__layer-row">
                  <IconButton
                    size="sm"
                    label={
                      layer.visible
                        ? copy.layers.hideNamed(name)
                        : copy.layers.showNamed(name)
                    }
                    tooltip={
                      layer.visible
                        ? copy.layers.hideNamed(name)
                        : copy.layers.showNamed(name)
                    }
                    icon={layer.visible ? <EyeIcon /> : <EyeOffIcon />}
                    data-layer-action="visible"
                    onClick={() => {
                      onToggleVisible(layer.id, !layer.visible);
                    }}
                  />
                  <button
                    type="button"
                    className="wc-raster-editor__layer-select"
                    aria-label={copy.layers.selectNamed(name)}
                    aria-pressed={active}
                    aria-describedby={
                      active && stateLabel !== null ? statusId : undefined
                    }
                    onClick={() => {
                      onSelectLayer(layer.id);
                    }}
                  >
                    <span className="wc-raster-editor__layer-name">{name}</span>
                  </button>
                  <IconButton
                    size="sm"
                    label={
                      layer.locked
                        ? copy.layers.unlockNamed(name)
                        : copy.layers.lockNamed(name)
                    }
                    tooltip={
                      layer.locked
                        ? copy.layers.unlockNamed(name)
                        : copy.layers.lockNamed(name)
                    }
                    icon={layer.locked ? <LockIcon /> : <UnlockIcon />}
                    data-layer-action="locked"
                    onClick={() => {
                      onToggleLocked(layer.id, !layer.locked);
                    }}
                  />
                  <div className="wc-raster-editor__layer-move">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={copy.layers.moveUpNamed(name)}
                      disabled={!canMoveUp}
                      data-layer-action="move-up"
                      onClick={() => {
                        onMove(layer.id, 'up');
                      }}
                    >
                      <span aria-hidden="true">↑</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={copy.layers.moveDownNamed(name)}
                      disabled={!canMoveDown}
                      data-layer-action="move-down"
                      onClick={() => {
                        onMove(layer.id, 'down');
                      }}
                    >
                      <span aria-hidden="true">↓</span>
                    </Button>
                  </div>
                </div>
                {stateLabel === null ? null : (
                  <span
                    className="wc-raster-editor__layer-state"
                    id={statusId}
                    data-layer-state={stateLabel}
                  >
                    {stateLabel}
                  </span>
                )}
                <div className="wc-raster-editor__layer-opacity">
                  <span className="wc-raster-editor__layer-opacity-label">
                    {copy.layers.opacityShort}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(layer.opacity * 100)}
                    aria-label={copy.layers.opacityLabel(name)}
                    aria-valuetext={copy.layers.opacityValue(percent)}
                    data-layer-action="opacity"
                    onChange={(event) => {
                      onOpacityChange(
                        layer.id,
                        Number(event.target.value) / 100,
                      );
                    }}
                    onPointerUp={() => {
                      onOpacityCommit(layer.id);
                    }}
                    onBlur={() => {
                      onOpacityCommit(layer.id);
                    }}
                  />
                  <span
                    className="wc-raster-editor__layer-opacity-value"
                    aria-hidden="true"
                  >
                    {copy.layers.opacityValue(percent)}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section
        className="wc-raster-editor__panel-section wc-raster-editor__panel-scale"
        aria-labelledby={`${scaleId}-title`}
      >
        <h3 className="wc-raster-editor__panel-title" id={`${scaleId}-title`}>
          {copy.scale.title}
        </h3>
        <label className="wc-raster-editor__scale-field">
          <span>{copy.scale.label}</span>
          <span className="wc-raster-editor__scale-input">
            <input
              id={scaleId}
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              value={scaleText}
              aria-describedby={`${scaleHelpId}${scaleError === null ? '' : ` ${scaleErrorId}`}`}
              aria-invalid={scaleError === null ? undefined : true}
              data-raster-scale="true"
              onChange={(event) => {
                setScaleDraft({
                  source: canvas.metersPerPixel,
                  text: event.target.value,
                });
                setScaleAttempted(false);
              }}
              onBlur={commitScale}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitScale();
                }
              }}
            />
            <span aria-hidden="true">{copy.scale.unit}</span>
          </span>
        </label>
        <p className="wc-raster-editor__panel-hint" id={scaleHelpId}>
          {copy.scale.hint}
        </p>
        {scaleError === null ? null : (
          <p
            className="wc-raster-editor__panel-error"
            id={scaleErrorId}
            role="alert"
          >
            {scaleError}
          </p>
        )}
        <p
          className="wc-raster-editor__panel-summary"
          data-raster-scale-summary
        >
          {copy.scale.summary(copy.scale.sizeValue(widthSize, heightSize))}
        </p>
      </section>
    </aside>
  );
}
