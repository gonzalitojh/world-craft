/**
 * Diálogo de exportación del editor de mapas (#154).
 *
 * Solo capas visibles y encuadre actual. El nombre se valida en la interfaz; la
 * extensión la añade el proceso principal y el renderer nunca ve rutas.
 */
import { useState } from 'react';

import {
  MAP_EXPORT_FORMATS,
  type MapExportFormat,
} from '../../../shared/contracts/maps';
import { suggestMapExportName } from '../../maps/editor/export-plan';
import { MAP_EXPORT_NAME_MAX_LENGTH } from '../../maps/editor/export-plan';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { Radio, RadioGroup } from '../radio';
import { TextField } from '../text-field';

export interface MapExportDialogProps {
  readonly open: boolean;
  readonly mapName: string;
  readonly exporting: boolean;
  readonly error: string | null;
  readonly hasVisibleLayers: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (format: MapExportFormat, name: string) => void;
}

export function MapExportDialog({
  open,
  mapName,
  exporting,
  error,
  hasVisibleLayers,
  onClose,
  onSubmit,
}: MapExportDialogProps) {
  const { messages } = useI18n();
  const copy = messages.maps.editor.export;
  const [format, setFormat] = useState<MapExportFormat>('geojson');
  const [name, setName] = useState(suggestMapExportName(mapName));
  const [nameError, setNameError] = useState<string | null>(null);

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

    onSubmit(format, trimmed);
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
      <div data-export-status={exporting ? 'exporting' : 'idle'}>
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

        <p className="wc-map-editor__hint">{copy.hiddenNote}</p>
        <p className="wc-map-editor__hint">{copy.note}</p>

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
