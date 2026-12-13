/**
 * Diálogo de fondo raster del editor de mapas (#155, fase F5a).
 *
 * La imagen es un asset local del mundo y su referencia vive en el estilo. El
 * diálogo nunca muestra el `assetId` ni una ruta: solo la vista previa, la
 * opacidad y los límites geográficos. Los cambios se aplican al documento al
 * confirmar cada campo, con validación previa y sin bloquear el cierre salvo
 * mientras hay una importación en curso.
 */
import { useId, useState } from 'react';

import type { MapBounds } from '../../../shared/maps/bounds';
import type {
  MapBackground,
  MapBackgroundBounds,
} from '../../../shared/maps/style';
import { useI18n } from '../../i18n/provider';
import type { MapEditorBackgroundStatus } from '../../maps/editor/background';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { TextField } from '../text-field';

export interface MapBackgroundDialogProps {
  readonly open: boolean;
  readonly status: MapEditorBackgroundStatus;
  readonly background: MapBackground | null;
  readonly dataUrl: string | null;
  /** Encuadre que había al abrir el diálogo, para «Usar la vista actual». */
  readonly viewBounds: MapBounds | null;
  readonly onClose: () => void;
  readonly onImport: () => Promise<void>;
  readonly onRemove: () => void;
  readonly onOpacity: (opacity: number) => void;
  readonly onBounds: (bounds: MapBackgroundBounds) => void;
}

type BoundsKey = 'west' | 'south' | 'east' | 'north';

function parseCoordinate(text: string): number {
  const normalized = text.trim().replace(',', '.');

  if (normalized.length === 0) {
    return Number.NaN;
  }

  return Number(normalized);
}

function isValidBounds(bounds: MapBackgroundBounds): boolean {
  return (
    Number.isFinite(bounds.west) &&
    Number.isFinite(bounds.south) &&
    Number.isFinite(bounds.east) &&
    Number.isFinite(bounds.north) &&
    bounds.west >= -180 &&
    bounds.east <= 180 &&
    bounds.south >= -90 &&
    bounds.north <= 90 &&
    bounds.west < bounds.east &&
    bounds.south < bounds.north
  );
}

export function MapBackgroundDialog({
  open,
  status,
  background,
  dataUrl,
  viewBounds,
  onClose,
  onImport,
  onRemove,
  onOpacity,
  onBounds,
}: MapBackgroundDialogProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.editor.background;
  const closeLabel = messages.components.dialog.close;
  const opacityId = useId();
  const boundsErrorId = useId();
  const busy = status === 'loading';
  const formatCoordinate = (value: number): string =>
    formats.formatNumber(value, {
      minimumFractionDigits: 7,
      maximumFractionDigits: 7,
      useGrouping: false,
    });
  const [opacity, setOpacity] = useState(() =>
    background === null ? 0 : Math.round(background.opacity * 100),
  );
  const [fields, setFields] = useState<Record<BoundsKey, string>>(() =>
    background === null
      ? { west: '', south: '', east: '', north: '' }
      : {
          west: formatCoordinate(background.bounds.west),
          south: formatCoordinate(background.bounds.south),
          east: formatCoordinate(background.bounds.east),
          north: formatCoordinate(background.bounds.north),
        },
  );
  const [boundsError, setBoundsError] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const updateField = (key: BoundsKey, value: string): void => {
    setFields((current) => ({ ...current, [key]: value }));
    setBoundsError(false);
  };

  const applyBounds = (): void => {
    const bounds: MapBackgroundBounds = {
      west: parseCoordinate(fields.west),
      south: parseCoordinate(fields.south),
      east: parseCoordinate(fields.east),
      north: parseCoordinate(fields.north),
    };

    if (!isValidBounds(bounds)) {
      setBoundsError(true);
      return;
    }

    setBoundsError(false);
    onBounds(bounds);
  };

  const useCurrentView = (): void => {
    if (viewBounds === null) {
      return;
    }

    const bounds: MapBackgroundBounds = {
      west: viewBounds.west,
      south: viewBounds.south,
      east: viewBounds.east,
      north: viewBounds.north,
    };

    setFields({
      west: formatCoordinate(bounds.west),
      south: formatCoordinate(bounds.south),
      east: formatCoordinate(bounds.east),
      north: formatCoordinate(bounds.north),
    });
    setBoundsError(false);
    onBounds(bounds);
  };

  const requestRemove = (): void => {
    setConfirmRemove(true);
  };

  const confirmRemoveNow = (): void => {
    setConfirmRemove(false);
    onRemove();
  };

  const boundsFields = (
    <fieldset className="wc-map-editor__background-bounds">
      <legend className="wc-map-editor__control-label">
        {copy.boundsLegend}
      </legend>
      <p className="wc-map-editor__hint">{copy.boundsHint}</p>
      <div className="wc-map-editor__background-grid">
        {(
          [
            ['west', copy.bounds.west],
            ['south', copy.bounds.south],
            ['east', copy.bounds.east],
            ['north', copy.bounds.north],
          ] as const
        ).map(([key, label]) => (
          <TextField
            key={key}
            label={label}
            value={fields[key]}
            disabled={busy}
            invalid={boundsError}
            describedBy={boundsError ? boundsErrorId : undefined}
            onChange={(event) => {
              updateField(key, event.target.value);
            }}
            onBlur={applyBounds}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                applyBounds();
              }
            }}
          />
        ))}
      </div>
      <div className="wc-map-editor__background-actions">
        <Button
          variant="ghost"
          size="sm"
          disabled={busy || viewBounds === null}
          onClick={useCurrentView}
        >
          {copy.useView}
        </Button>
      </div>
      {boundsError ? (
        <p
          className="wc-map-editor__form-error"
          id={boundsErrorId}
          role="alert"
        >
          {copy.invalidBounds}
        </p>
      ) : null}
    </fieldset>
  );

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={copy.title}
        dismissible={!busy}
        busy={busy}
        actions={
          <>
            {background === null ? null : (
              <Button
                variant="ghost"
                className="wc-map-editor__danger-action"
                disabled={busy}
                onClick={requestRemove}
              >
                {copy.remove}
              </Button>
            )}
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              {closeLabel}
            </Button>
          </>
        }
      >
        <p className="wc-map-editor__hint">{copy.lead}</p>

        {status === 'loading' ? (
          <p className="wc-map-editor__background-status" role="status">
            {copy.loading}
          </p>
        ) : null}

        {status === 'missing' ? (
          <div className="wc-map-editor__background-state">
            <h3 className="wc-map-editor__empty-title">{copy.missingTitle}</h3>
            <p className="wc-map-editor__hint">{copy.missingDescription}</p>
            <div className="wc-map-editor__background-actions">
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  void onImport();
                }}
              >
                {copy.chooseOther}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="wc-map-editor__danger-action"
                disabled={busy}
                onClick={requestRemove}
              >
                {copy.removeReference}
              </Button>
            </div>
          </div>
        ) : null}

        {status === 'error' ? (
          <div className="wc-map-editor__background-state">
            <p className="wc-map-editor__form-error" role="alert">
              {copy.renderError}
            </p>
            <div className="wc-map-editor__background-actions">
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  void onImport();
                }}
              >
                {copy.retry}
              </Button>
              {background === null ? null : (
                <Button
                  variant="ghost"
                  size="sm"
                  className="wc-map-editor__danger-action"
                  disabled={busy}
                  onClick={requestRemove}
                >
                  {copy.removeReference}
                </Button>
              )}
            </div>
          </div>
        ) : null}

        {background === null && status === 'none' ? (
          <div className="wc-map-editor__background-state">
            <h3 className="wc-map-editor__empty-title">{copy.emptyTitle}</h3>
            <p className="wc-map-editor__hint">{copy.emptyDescription}</p>
            <p className="wc-map-editor__hint">{copy.formatsHint}</p>
            <div className="wc-map-editor__background-actions">
              <Button
                variant="secondary"
                data-autofocus={status === 'none' ? 'true' : undefined}
                disabled={busy}
                onClick={() => {
                  void onImport();
                }}
              >
                {copy.choose}
              </Button>
            </div>
          </div>
        ) : null}

        {background !== null && (status === 'ready' || status === 'none') ? (
          <div className="wc-map-editor__background-state">
            {dataUrl === null ? (
              <p className="wc-map-editor__background-status" role="status">
                {copy.loading}
              </p>
            ) : (
              <img
                className="wc-map-editor__background-preview"
                src={dataUrl}
                alt={copy.previewAlt}
              />
            )}

            <div className="wc-map-editor__background-actions">
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  void onImport();
                }}
              >
                {copy.replace}
              </Button>
            </div>
            <p className="wc-map-editor__hint">{copy.replaceNotice}</p>

            <div className="wc-map-editor__range">
              <div className="wc-map-editor__range-heading">
                <label
                  className="wc-map-editor__control-label"
                  htmlFor={opacityId}
                >
                  {copy.opacityLabel}
                </label>
                <span className="wc-map-editor__range-value" aria-hidden="true">
                  {copy.opacityValue(formats.formatNumber(opacity))}
                </span>
              </div>
              <input
                id={opacityId}
                className="wc-map-editor__range-input"
                type="range"
                min={0}
                max={100}
                step={5}
                value={opacity}
                disabled={busy}
                data-autofocus="true"
                aria-valuetext={copy.opacityValue(
                  formats.formatNumber(opacity),
                )}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setOpacity(value);
                  onOpacity(value / 100);
                }}
              />
              <p className="wc-map-editor__hint">{copy.opacityHint}</p>
            </div>

            {boundsFields}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={confirmRemove}
        onClose={() => {
          setConfirmRemove(false);
        }}
        title={copy.removeDialog.title}
        dismissible={!busy}
        actions={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setConfirmRemove(false);
              }}
              disabled={busy}
            >
              {copy.removeDialog.cancel}
            </Button>
            <Button variant="danger" onClick={confirmRemoveNow} disabled={busy}>
              {copy.removeDialog.confirm}
            </Button>
          </>
        }
      >
        <p>{copy.removeDialog.body}</p>
      </Dialog>
    </>
  );
}
