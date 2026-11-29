/**
 * Diálogos de capa del editor de mapas (#154).
 *
 * Crear, renombrar y eliminar. El foco inicial va al nombre (o a Cancelar en la
 * eliminación) y los errores se muestran en el propio diálogo sin cerrarlo.
 */
import { useState } from 'react';

import type { MapLayer } from '../../../shared/maps/document';
import { MAP_DOCUMENT_LIMITS } from '../../../shared/maps/document';
import type { MapLayerKind } from '../../../shared/maps/kinds';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { Radio, RadioGroup } from '../radio';
import { TextField } from '../text-field';
import { WorldConfirmDialog } from '../worlds/world-confirm-dialog';

const NAME_MAX = MAP_DOCUMENT_LIMITS.maxLayerNameLength;

export interface MapLayerCreateDialogProps {
  readonly open: boolean;
  readonly pending: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (name: string, kind: MapLayerKind) => boolean;
}

/** Diálogo «Crear capa» con nombre y tipo. */
export function MapLayerCreateDialog({
  open,
  pending,
  onClose,
  onSubmit,
}: MapLayerCreateDialogProps) {
  const { messages } = useI18n();
  const copy = messages.maps.editor.layers.create;
  const [name, setName] = useState('');
  const [kind, setKind] = useState<MapLayerKind>('region');
  const [error, setError] = useState<string | null>(null);

  const submit = (): void => {
    const trimmed = name.trim();

    if (trimmed.length === 0) {
      setError(copy.nameRequired);
      return;
    }

    if ([...trimmed].length > NAME_MAX) {
      setError(copy.nameTooLong(String(NAME_MAX)));
      return;
    }

    const done = onSubmit(trimmed, kind);

    if (!done) {
      setError(copy.error);
      return;
    }

    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={copy.title}
      dismissible={!pending}
      busy={pending}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {copy.cancel}
          </Button>
          <Button onClick={submit} loading={pending}>
            {copy.submit}
          </Button>
        </>
      }
    >
      <p className="wc-map-editor__hint">{copy.lead}</p>
      <TextField
        label={copy.nameLabel}
        placeholder={copy.namePlaceholder}
        value={name}
        maxLength={NAME_MAX}
        required
        autoFocusOnOpen
        error={error ?? undefined}
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
      />
      <RadioGroup legend={copy.kindLegend} hint={copy.kindHint}>
        {(['region', 'path', 'point'] as const).map((value) => (
          <Radio
            key={value}
            label={copy.kind[value]}
            value={value}
            checked={kind === value}
            onChange={() => {
              setKind(value);
            }}
          />
        ))}
      </RadioGroup>
    </Dialog>
  );
}

export interface MapLayerRenameDialogProps {
  readonly open: boolean;
  readonly layer: MapLayer | null;
  readonly pending: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (name: string) => boolean;
}

/** Diálogo «Renombrar capa». */
export function MapLayerRenameDialog({
  open,
  layer,
  pending,
  onClose,
  onSubmit,
}: MapLayerRenameDialogProps) {
  const { messages } = useI18n();
  const copy = messages.maps.editor.layers.renameDialog;
  const [name, setName] = useState(layer?.name ?? '');
  const [error, setError] = useState<string | null>(null);

  const submit = (): void => {
    const trimmed = name.trim();

    if (trimmed.length === 0) {
      setError(copy.nameRequired);
      return;
    }

    if ([...trimmed].length > NAME_MAX) {
      setError(copy.nameTooLong(String(NAME_MAX)));
      return;
    }

    const done = onSubmit(trimmed);

    if (!done) {
      setError(copy.error);
      return;
    }

    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={copy.title(layer?.name ?? '')}
      dismissible={!pending}
      busy={pending}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {copy.cancel}
          </Button>
          <Button onClick={submit} loading={pending}>
            {copy.submit}
          </Button>
        </>
      }
    >
      <TextField
        label={copy.nameLabel}
        value={name}
        hint={copy.hint}
        maxLength={NAME_MAX}
        required
        autoFocusOnOpen
        error={error ?? undefined}
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
      />
    </Dialog>
  );
}

export interface MapLayerDeleteDialogProps {
  readonly open: boolean;
  readonly layer: MapLayer | null;
  readonly countLabel: string;
  readonly pending: boolean;
  readonly error: string | undefined;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}

/** Confirmación de eliminación con el recuento de elementos. */
export function MapLayerDeleteDialog({
  open,
  layer,
  countLabel,
  pending,
  error,
  onClose,
  onConfirm,
}: MapLayerDeleteDialogProps) {
  const { messages } = useI18n();
  const copy = messages.maps.editor.layers.deleteDialog;

  return (
    <WorldConfirmDialog
      open={open}
      title={copy.title(layer?.name ?? '')}
      body={copy.body(countLabel)}
      confirmLabel={copy.submit}
      tone="danger"
      pending={pending}
      error={error}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
