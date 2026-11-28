import { useId, useState, type FormEvent } from 'react';

import {
  MAP_NAME_MAX_LENGTH,
  type MapSummary,
} from '../../../shared/contracts/maps';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { TextField } from '../text-field';

/** Resultado de duplicar desde el diálogo. */
export type MapDuplicateSubmitResult = 'saved' | 'name-taken' | 'failed';

export interface MapDuplicateDialogProps {
  readonly open: boolean;
  readonly map: MapSummary | null;
  readonly pending: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (name: string) => Promise<MapDuplicateSubmitResult>;
}

/**
 * Diálogo de duplicado de un mapa.
 *
 * Copia el contenido y pide un nombre nuevo. El nombre propuesto se recorta al
 * límite del contrato para que el prefijo «Copia de» no lo haga inválido.
 */
export function MapDuplicateDialog({
  open,
  map,
  pending,
  onClose,
  onSubmit,
}: MapDuplicateDialogProps) {
  const { messages, formats } = useI18n();
  const formId = useId();
  const [name, setName] = useState(() =>
    map === null
      ? ''
      : messages.maps.duplicate
          .defaultName(map.name)
          .slice(0, MAP_NAME_MAX_LENGTH),
  );
  const [error, setError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const trimmed = name.trim();

    if (trimmed.length === 0) {
      setError(messages.maps.form.nameRequired);
      return;
    }

    if (trimmed.length > MAP_NAME_MAX_LENGTH) {
      setError(
        messages.maps.form.nameTooLong(
          formats.formatNumber(MAP_NAME_MAX_LENGTH),
        ),
      );
      return;
    }

    const outcome = await onSubmit(trimmed);

    if (outcome === 'name-taken') {
      setError(messages.maps.form.nameTaken);
      return;
    }

    if (outcome === 'failed') {
      setFormError(messages.maps.duplicate.error);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        map === null
          ? messages.maps.duplicate.submit
          : messages.maps.duplicate.title(map.name)
      }
      dismissible={!pending}
      busy={pending}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {messages.maps.duplicate.cancel}
          </Button>
          <Button type="submit" form={formId} loading={pending}>
            {messages.maps.duplicate.submit}
          </Button>
        </>
      }
    >
      <form className="wc-form" id={formId} onSubmit={handleSubmit} noValidate>
        <p>{messages.maps.duplicate.body}</p>
        <TextField
          label={messages.maps.duplicate.nameLabel}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(undefined);
            setFormError(undefined);
          }}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
          autoFocusOnOpen
          maxLength={MAP_NAME_MAX_LENGTH}
          required
          error={error}
        />
        {formError !== undefined ? (
          <p className="wc-form__error" role="alert">
            {formError}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
