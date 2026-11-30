/**
 * Controles de estilo por capa del editor de mapas (#154).
 *
 * Solo roles cerrados (`moss`, `ochre`, `prussian`, `danger`) y métricas con
 * sliders nativos. Los sliders usan un valor borrador visual y confirman al
 * soltar o al salir del control; las pulsaciones de flecha se agrupan en 600 ms
 * para no llenar el historial.
 */
import { useEffect, useId, useRef, useState } from 'react';

import type { MapLayer } from '../../../shared/maps/document';
import { MAP_COLOR_ROLES } from '../../../shared/maps/kinds';
import {
  resolveMapLayerStyle,
  type MapColorRole,
  type MapStyle,
} from '../../../shared/maps/style';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { SelectField } from '../select-field';

/** Milisegundos de agrupación de los sliders; coincide con el hook. */
export const MAP_STYLE_BURST_MS = 600;

export interface MapStyleControlsProps {
  readonly layer: MapLayer;
  readonly style: MapStyle;
  /** Capa bloqueada: se consulta el estilo, pero no se edita. */
  readonly readOnly?: boolean;
  readonly onStyle: (patch: {
    readonly fill?: MapColorRole | null;
    readonly stroke?: MapColorRole | null;
    readonly width?: number | null;
    readonly opacity?: number | null;
  }) => void;
  readonly onReset: () => void;
}

const AUTO_VALUE = 'auto';

function clampPercent(value: number): number {
  const percent = Math.round(value * 100);
  return Math.min(100, Math.max(10, percent));
}

export function MapStyleControls({
  layer,
  style,
  readOnly = false,
  onStyle,
  onReset,
}: MapStyleControlsProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.editor.style;
  const resolved = resolveMapLayerStyle(style, layer);
  const widthId = useId();
  const opacityId = useId();
  const [widthDraft, setWidthDraft] = useState<number | null>(null);
  const [opacityDraft, setOpacityDraft] = useState<number | null>(null);
  const widthValue = widthDraft ?? resolved.width;
  const opacityValue = opacityDraft ?? clampPercent(resolved.opacity);
  const widthTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opacityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const widthPending = useRef<number | null>(null);
  const opacityPending = useRef<number | null>(null);

  const clearTimers = (): void => {
    if (widthTimer.current !== null) {
      clearTimeout(widthTimer.current);
      widthTimer.current = null;
    }

    if (opacityTimer.current !== null) {
      clearTimeout(opacityTimer.current);
      opacityTimer.current = null;
    }
  };

  const commitWidth = (): void => {
    if (widthTimer.current !== null) {
      clearTimeout(widthTimer.current);
      widthTimer.current = null;
    }

    const value = widthPending.current;
    widthPending.current = null;

    if (value !== null) {
      onStyle({ width: value });
      setWidthDraft(null);
    }
  };

  const commitOpacity = (): void => {
    if (opacityTimer.current !== null) {
      clearTimeout(opacityTimer.current);
      opacityTimer.current = null;
    }

    const value = opacityPending.current;
    opacityPending.current = null;

    if (value !== null) {
      onStyle({ opacity: value / 100 });
      setOpacityDraft(null);
    }
  };

  useEffect(() => {
    return () => {
      if (widthTimer.current !== null) {
        clearTimeout(widthTimer.current);
      }

      if (opacityTimer.current !== null) {
        clearTimeout(opacityTimer.current);
      }
    };
  }, []);

  const roleOptions = [
    { value: AUTO_VALUE, label: copy.auto },
    ...MAP_COLOR_ROLES.map((role) => ({
      value: role,
      label: copy.roles[role],
    })),
  ];
  const fillValue = layer.style.fill ?? AUTO_VALUE;
  const strokeValue = layer.style.stroke ?? AUTO_VALUE;
  const widthLabel = copy.widthValue(
    formats.formatNumber(widthValue, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }),
  );
  const opacityLabel = copy.opacityValue(formats.formatNumber(opacityValue));

  return (
    <div className="wc-map-editor__style">
      <h4 className="wc-map-editor__style-title">{copy.title}</h4>

      <SelectField
        label={copy.fillLabel}
        options={roleOptions}
        value={fillValue}
        disabled={readOnly || layer.kind === 'path'}
        hint={
          layer.kind === 'path'
            ? copy.pathFillHint
            : layer.style.fill === null
              ? copy.inherited
              : undefined
        }
        onChange={(event) => {
          const value = event.target.value;

          onStyle({
            fill: value === AUTO_VALUE ? null : (value as MapColorRole),
          });
        }}
      />

      <SelectField
        label={copy.strokeLabel}
        options={roleOptions}
        value={strokeValue}
        disabled={readOnly}
        hint={layer.style.stroke === null ? copy.inherited : undefined}
        onChange={(event) => {
          const value = event.target.value;

          onStyle({
            stroke: value === AUTO_VALUE ? null : (value as MapColorRole),
          });
        }}
      />

      <div className="wc-map-editor__range">
        <div className="wc-map-editor__range-heading">
          <label className="wc-map-editor__control-label" htmlFor={widthId}>
            {copy.widthLabel}
          </label>
          <span className="wc-map-editor__range-value" aria-hidden="true">
            {widthLabel}
          </span>
        </div>
        <input
          id={widthId}
          className="wc-map-editor__range-input"
          type="range"
          min={0.5}
          max={8}
          step={0.5}
          value={widthValue}
          disabled={readOnly}
          aria-valuetext={widthLabel}
          onChange={(event) => {
            const value = Number(event.target.value);

            setWidthDraft(value);
            widthPending.current = value;

            if (widthTimer.current !== null) {
              clearTimeout(widthTimer.current);
            }

            widthTimer.current = setTimeout(commitWidth, MAP_STYLE_BURST_MS);
          }}
          onPointerUp={commitWidth}
          onBlur={commitWidth}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              widthPending.current = null;
              setWidthDraft(null);
            }
          }}
        />
        {layer.style.width === null ? (
          <p className="wc-map-editor__hint">{copy.inherited}</p>
        ) : null}
      </div>

      <div className="wc-map-editor__range">
        <div className="wc-map-editor__range-heading">
          <label className="wc-map-editor__control-label" htmlFor={opacityId}>
            {copy.opacityLabel}
          </label>
          <span className="wc-map-editor__range-value" aria-hidden="true">
            {opacityLabel}
          </span>
        </div>
        <input
          id={opacityId}
          className="wc-map-editor__range-input"
          type="range"
          min={10}
          max={100}
          step={5}
          value={opacityValue}
          disabled={readOnly}
          aria-valuetext={opacityLabel}
          onChange={(event) => {
            const value = Number(event.target.value);

            setOpacityDraft(value);
            opacityPending.current = value;

            if (opacityTimer.current !== null) {
              clearTimeout(opacityTimer.current);
            }

            opacityTimer.current = setTimeout(
              commitOpacity,
              MAP_STYLE_BURST_MS,
            );
          }}
          onPointerUp={commitOpacity}
          onBlur={commitOpacity}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              opacityPending.current = null;
              setOpacityDraft(null);
            }
          }}
        />
        <p className="wc-map-editor__hint">{copy.opacityHint}</p>
      </div>

      <p className="wc-map-editor__hint">{copy.commitHint}</p>

      <Button
        variant="ghost"
        size="sm"
        disabled={readOnly}
        onClick={() => {
          clearTimers();
          widthPending.current = null;
          opacityPending.current = null;
          setWidthDraft(null);
          setOpacityDraft(null);
          onReset();
        }}
      >
        {copy.reset}
      </Button>
    </div>
  );
}
