/**
 * Diálogo de exportación del editor de mapas (#154, ampliado en #155).
 *
 * Se exportan solo las capas visibles. El encuadre puede ser el actual o la
 * extensión completa del contenido visible; etiquetas, escala y leyenda se
 * eligen por separado y GeoJSON las deshabilita con su ayuda. El nombre se
 * valida aquí; la extensión la añade el proceso principal.
 */
import { useState } from 'react';

import {
  MAP_EXPORT_FORMATS,
  type MapExportFormat,
} from '../../../shared/contracts/maps';
import type { MapEditorBackgroundStatus } from '../../maps/editor/background';
import {
  backgroundDataUrlFits,
  MAP_EXPORT_NAME_MAX_LENGTH,
  suggestMapExportName,
  type MapEditorExportOptions,
} from '../../maps/editor/export-plan';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { Checkbox } from '../checkbox';
import { Dialog } from '../dialog';
import { Radio, RadioGroup } from '../radio';
import { TextField } from '../text-field';

export interface MapExportDialogProps {
  readonly open: boolean;
  readonly mapName: string;
  readonly exporting: boolean;
  readonly error: string | null;
  readonly hasVisibleLayers: boolean;
  /** Etiquetas del documento: decide el valor por defecto de la casilla. */
  readonly labelCount: number;
  readonly backgroundStatus: MapEditorBackgroundStatus;
  readonly backgroundDataUrl: string | null;
  readonly onClose: () => void;
  readonly onSubmit: (
    format: MapExportFormat,
    name: string,
    options: MapEditorExportOptions,
  ) => void;
}

type ExtentValue = 'current' | 'full';

export function MapExportDialog({
  open,
  mapName,
  exporting,
  error,
  hasVisibleLayers,
  labelCount,
  backgroundStatus,
  backgroundDataUrl,
  onClose,
  onSubmit,
}: MapExportDialogProps) {
  const { messages } = useI18n();
  const copy = messages.maps.editor.export;
  const [format, setFormat] = useState<MapExportFormat>('geojson');
  const [extent, setExtent] = useState<ExtentValue>('current');
  const [includeLabels, setIncludeLabels] = useState(labelCount > 0);
  const [includeScale, setIncludeScale] = useState(true);
  const [includeLegend, setIncludeLegend] = useState(true);
  const [name, setName] = useState(suggestMapExportName(mapName));
  const [nameError, setNameError] = useState<string | null>(null);

  const isGeoJson = format === 'geojson';
  const hasLabels = labelCount > 0;
  const labelsDisabled = exporting || isGeoJson || !hasLabels;
  const overlaysDisabled = exporting || isGeoJson;
  const backgroundMissing =
    backgroundStatus !== 'ready' || backgroundDataUrl === null;
  const largeBackground =
    format === 'svg' &&
    backgroundStatus === 'ready' &&
    backgroundDataUrl !== null &&
    !backgroundDataUrlFits(backgroundDataUrl);

  const submit = (): void => {
    const trimmed = name.trim();

    if (trimmed.length === 0) {
      setNameError(copy.nameRequired);
      return;
    }

    if ([...trimmed].length > MAP_EXPORT_NAME_MAX_LENGTH) {
      setNameError(copy.nameTooLong(String(MAP_EXPORT_NAME_MAX_LENGTH)));
      return;
    }

    onSubmit(format, trimmed, {
      extent: isGeoJson ? 'current' : extent,
      includeLabels: !isGeoJson && includeLabels && hasLabels,
      includeScaleBar: !isGeoJson && includeScale,
      includeLegend: !isGeoJson && includeLegend,
    });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={copy.title}
      dismissible={!exporting}
      busy={exporting}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} disabled={exporting}>
            {copy.cancel}
          </Button>
          <Button
            onClick={submit}
            loading={exporting}
            disabled={!hasVisibleLayers}
          >
            {exporting ? copy.pending : copy.submit}
          </Button>
        </>
      }
    >
      <div
        data-export-status={exporting ? 'exporting' : 'idle'}
        data-export-extent={extent}
        data-export-labels={includeLabels && hasLabels ? 'true' : 'false'}
      >
        <p className="wc-map-editor__hint">{copy.lead}</p>

        <RadioGroup legend={copy.formatLegend}>
          {MAP_EXPORT_FORMATS.map((value) => (
            <div className="wc-map-editor__format" key={value}>
              <Radio
                label={copy.formats[value].label}
                value={value}
                checked={format === value}
                disabled={exporting}
                onChange={() => {
                  setFormat(value);
                }}
              />
              <p className="wc-map-editor__format-description">
                {copy.formats[value].description}
              </p>
            </div>
          ))}
        </RadioGroup>

        <RadioGroup
          legend={copy.extentLegend}
          hint={isGeoJson ? copy.geojsonNoExtent : undefined}
        >
          {(
            [
              ['current', copy.extent.current],
              ['full', copy.extent.full],
            ] as const
          ).map(([value, option]) => (
            <div className="wc-map-editor__format" key={value}>
              <Radio
                label={option.label}
                value={value}
                checked={extent === value}
                disabled={exporting || isGeoJson}
                onChange={() => {
                  setExtent(value);
                }}
              />
              <p className="wc-map-editor__format-description">
                {option.description}
              </p>
            </div>
          ))}
        </RadioGroup>

        <fieldset className="wc-map-editor__export-content">
          <legend>{copy.contentLegend}</legend>

          <Checkbox
            label={copy.includeLabels}
            checked={includeLabels}
            disabled={labelsDisabled}
            hint={
              isGeoJson
                ? copy.geojsonNoOptions
                : hasLabels
                  ? copy.includeLabelsHint
                  : copy.noLabels
            }
            onChange={(event) => {
              setIncludeLabels(event.target.checked);
            }}
          />

          <Checkbox
            label={copy.includeScale}
            checked={includeScale}
            disabled={overlaysDisabled}
            hint={isGeoJson ? copy.geojsonNoOptions : copy.overlaysOnlyRaster}
            onChange={(event) => {
              setIncludeScale(event.target.checked);
            }}
          />

          <Checkbox
            label={copy.includeLegend}
            checked={includeLegend}
            disabled={overlaysDisabled}
            hint={isGeoJson ? copy.geojsonNoOptions : copy.overlaysOnlyRaster}
            onChange={(event) => {
              setIncludeLegend(event.target.checked);
            }}
          />
        </fieldset>

        <p className="wc-map-editor__hint">{copy.hiddenNote}</p>
        <p className="wc-map-editor__hint">{copy.backgroundNote}</p>

        {backgroundMissing ? (
          <p className="wc-map-editor__export-warning" role="status">
            {copy.backgroundMissing}
          </p>
        ) : null}

        {largeBackground ? (
          <p className="wc-map-editor__export-warning" role="status">
            {copy.largeBackgroundWarning}
          </p>
        ) : null}

        <TextField
          label={copy.nameLabel}
          hint={copy.nameHint}
          value={name}
          required
          disabled={exporting}
          maxLength={MAP_EXPORT_NAME_MAX_LENGTH}
          autoFocusOnOpen
          error={nameError ?? undefined}
          onChange={(event) => {
            setName(event.target.value);
            setNameError(null);
          }}
        />

        {error === null ? null : (
          <p className="wc-map-editor__form-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
