/**
 * Editor de la etiqueta de un elemento (#155, §4.2).
 *
 * Solo se monta con un elemento seleccionado. El texto se confirma al salir del
 * campo o con Ctrl+Intro; `Esc` revierte. Tamaño, color y halo son pasos
 * discretos y el slider agrupa las pulsaciones en 600 ms. La vista previa es
 * decorativa: el valor se comunica por los campos.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import {
  MAP_DOCUMENT_LIMITS,
  normalizeMapLabelText,
  type MapLabel,
} from '../../../shared/maps/document';
import {
  MAP_LABEL_COLOR_ROLES,
  MAP_LABEL_SIZE_MAX,
  MAP_LABEL_SIZE_MIN,
  MAP_LABEL_TEXT_MAX_LENGTH,
  type MapLabelColorRole,
} from '../../../shared/maps/kinds';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { Checkbox } from '../checkbox';
import { SelectField } from '../select-field';
import { TextAreaField } from '../text-area-field';

/** Tamaño inicial de una etiqueta nueva, en px de pantalla. */
export const MAP_LABEL_DEFAULT_SIZE = 18;
/** Halo por defecto: reforzado (nunca se puede quitar del todo). */
export const MAP_LABEL_DEFAULT_HALO = true;
/** Milisegundos para agrupar el slider de tamaño en un paso. */
export const MAP_LABEL_SIZE_BURST_MS = 600;

const AUTO_COLOR = 'auto';

export interface MapLabelControlsProps {
  readonly featureId: string;
  readonly label: MapLabel | undefined;
  /** Capa bloqueada: los campos se muestran, pero no se editan. */
  readonly readOnly: boolean;
  /** Etiquetas actuales del documento, para el límite de 500. */
  readonly labelCount: number;
  readonly labelsVisible: boolean;
  readonly onSetLabel: (featureId: string, label: MapLabel | null) => void;
  readonly onShowLabels: () => void;
}

type ColorValue = MapLabelColorRole | typeof AUTO_COLOR;

function initialColor(label: MapLabel | undefined): ColorValue {
  return label === undefined || label.color === null
    ? AUTO_COLOR
    : label.color;
}

export function MapLabelControls({
  featureId,
  label,
  readOnly,
  labelCount,
  labelsVisible,
  onSetLabel,
  onShowLabels,
}: MapLabelControlsProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.editor.label;
  const headingId = useId();
  const sizeId = useId();
  /**
   * Borradores nulos hasta que el usuario edita. Sin efectos: cada valor se
   * deriva del modelo y el borrador lo sustituye mientras dura la edición; al
   * confirmar se descarta el del texto para mostrar el normalizado.
   */
  const [textDraft, setTextDraft] = useState<string | null>(null);
  const [textError, setTextError] = useState<string | null>(null);
  const [sizeDraft, setSizeDraft] = useState<number | null>(null);
  const [colorDraft, setColorDraft] = useState<ColorValue | null>(null);
  const [haloDraft, setHaloDraft] = useState<boolean | null>(null);
  const text = textDraft ?? label?.text ?? '';
  const size = sizeDraft ?? label?.size ?? MAP_LABEL_DEFAULT_SIZE;
  const color = colorDraft ?? initialColor(label);
  const halo = haloDraft ?? label?.halo ?? MAP_LABEL_DEFAULT_HALO;
  const sizeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sizePending = useRef<number | null>(null);

  const clearSizeTimer = (): void => {
    if (sizeTimer.current !== null) {
      clearTimeout(sizeTimer.current);
      sizeTimer.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (sizeTimer.current !== null) {
        clearTimeout(sizeTimer.current);
      }
    };
  }, []);

  const hasLabel = label !== undefined;
  const limitReached =
    !hasLabel && labelCount >= MAP_DOCUMENT_LIMITS.maxLabels;
  const disabled = readOnly || limitReached;
  const atLimitHelp = copy.limit(String(MAP_DOCUMENT_LIMITS.maxLabels));

  const buildWith = (patch: Partial<MapLabel>): MapLabel => ({
    text: label?.text ?? '',
    size: label?.size ?? size,
    color: label?.color ?? (color === AUTO_COLOR ? null : color),
    halo: label?.halo ?? halo,
    ...patch,
  });

  /** Aplica un cambio discreto solo si ya existe una etiqueta. */
  const applyDiscrete = (patch: Partial<MapLabel>): boolean => {
    if (readOnly || !hasLabel) {
      return false;
    }

    onSetLabel(featureId, buildWith(patch));

    return true;
  };

  const commitSize = (): void => {
    clearSizeTimer();

    const value = sizePending.current;
    sizePending.current = null;

    if (value !== null) {
      applyDiscrete({ size: value });
    }
  };

  const commitText = (): void => {
    if (readOnly) {
      return;
    }

    const normalized = normalizeMapLabelText(text);

    if (normalized.length === 0) {
      setTextError(copy.textRequired);
      return;
    }

    setTextError(null);

    if (normalized === label?.text) {
      setTextDraft(null);
      return;
    }

    onSetLabel(featureId, {
      text: normalized,
      size,
      color: color === AUTO_COLOR ? null : color,
      halo,
    });
    setTextDraft(null);
  };

  const revertText = (): void => {
    setTextDraft(null);
    setTextError(null);
  };

  const sizeLabel = copy.sizeValue(
    formats.formatNumber(size, { maximumFractionDigits: 0 }),
  );
  const previewHalo = Math.max(1, Math.round(size * (halo ? 0.22 : 0.08)));
  const previewStyle = {
    fontSize: `${size}px`,
    '--wc-label-preview-halo': `${previewHalo}px`,
  } as CSSProperties;
  const colorOptions = [
    { value: AUTO_COLOR, label: copy.colorAuto },
    ...MAP_LABEL_COLOR_ROLES.map((role) => ({
      value: role,
      label: copy.colorRoles[role],
    })),
  ];

  return (
    <section
      className="wc-map-editor__label"
      aria-labelledby={headingId}
      data-readonly={readOnly ? 'true' : undefined}
    >
      <div className="wc-map-editor__label-heading">
        <h4 className="wc-map-editor__label-title" id={headingId}>
          {copy.title}
        </h4>
        {hasLabel ? (
          <span className="wc-map-editor__label-badge">{copy.hasLabel}</span>
        ) : null}
      </div>

      {!labelsVisible ? (
        <div className="wc-map-editor__label-hidden">
          <p>{copy.hiddenNotice}</p>
          <Button variant="secondary" size="sm" onClick={onShowLabels}>
            {copy.show}
          </Button>
        </div>
      ) : null}

      <div
        onBlurCapture={(event) => {
          const next = event.relatedTarget;

          if (next instanceof Node && event.currentTarget.contains(next)) {
            return;
          }

          commitText();
        }}
        onKeyDownCapture={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            revertText();
            return;
          }

          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            commitText();
          }
        }}
      >
        <TextAreaField
          label={copy.textLabel}
          hint={limitReached ? atLimitHelp : copy.textHint}
          error={textError ?? undefined}
          rows={2}
          maxLength={MAP_LABEL_TEXT_MAX_LENGTH}
          value={text}
          readOnly={readOnly}
          disabled={limitReached}
          onChange={(event) => {
            setTextDraft(event.target.value);
            setTextError(null);
          }}
        />
      </div>

      <div
        className="wc-map-editor__label-preview"
        aria-hidden="true"
        data-label-preview="true"
      >
        <span
          className="wc-map-editor__label-preview-text"
          data-label-color={color}
          style={previewStyle}
        >
          {text.length === 0 ? copy.previewLabel : text}
        </span>
      </div>

      <div className="wc-map-editor__range">
        <div className="wc-map-editor__range-heading">
          <label className="wc-map-editor__control-label" htmlFor={sizeId}>
            {copy.sizeLabel}
          </label>
          <span className="wc-map-editor__range-value" aria-hidden="true">
            {sizeLabel}
          </span>
        </div>
        <input
          id={sizeId}
          className="wc-map-editor__range-input"
          type="range"
          min={MAP_LABEL_SIZE_MIN}
          max={MAP_LABEL_SIZE_MAX}
          step={1}
          value={size}
          disabled={disabled}
          aria-valuetext={sizeLabel}
          onChange={(event) => {
            const value = Number(event.target.value);

            setSizeDraft(value);
            sizePending.current = value;

            clearSizeTimer();
            sizeTimer.current = setTimeout(commitSize, MAP_LABEL_SIZE_BURST_MS);
          }}
          onPointerUp={commitSize}
          onBlur={commitSize}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              sizePending.current = null;
              setSizeDraft(null);
            }
          }}
        />
        <p className="wc-map-editor__hint">{copy.sizeHint}</p>
      </div>

      <SelectField
        label={copy.colorLabel}
        options={colorOptions}
        value={color}
        disabled={disabled}
        hint={copy.colorHint}
        onChange={(event) => {
          const value = event.target.value as ColorValue;

          setColorDraft(value);
          applyDiscrete({
            color: value === AUTO_COLOR ? null : value,
          });
        }}
      />

      <Checkbox
        label={copy.haloLabel}
        hint={copy.haloHint}
        checked={halo}
        disabled={disabled}
        onChange={(event) => {
          const checked = event.target.checked;

          setHaloDraft(checked);
          applyDiscrete({ halo: checked });
        }}
      />

      {hasLabel ? (
        <Button
          variant="ghost"
          size="sm"
          className="wc-map-editor__danger-action"
          disabled={readOnly}
          onClick={() => {
            setTextDraft(null);
            setTextError(null);
            onSetLabel(featureId, null);
          }}
        >
          {copy.remove}
        </Button>
      ) : null}
    </section>
  );
}
