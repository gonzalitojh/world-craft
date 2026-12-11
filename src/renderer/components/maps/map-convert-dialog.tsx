import { useEffect, useId, useState, type FormEvent } from 'react';

import { MAP_NAME_MAX_LENGTH } from '../../../shared/contracts/maps';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { TextField } from '../text-field';

export interface MapConvertDialogProps {
  readonly open: boolean;
  /** Nombre del mapa origen (v3) que se va a convertir. */
  readonly mapName: string;
  /** Nombre propuesto para el mapa nuevo. */
  readonly defaultName: string;
  readonly pending: boolean;
  /** Error de campo devuelto por el llamador (por ejemplo, nombre ocupado). */
  readonly error?: string | undefined;
  readonly onClose: () => void;
  readonly onSubmit: (name: string) => void;
}

/**
 * Diálogo de conversión de un mapa a mapa ilustrado.
 *
 * Crea un mapa nuevo (documento v4) con una copia del contenido del mapa
 * original, que se conserva intacto como v3. El nombre propuesto viene
 * precargado y, si el llamador detecta que está ocupado, lo devuelve en
 * `error` para que se pinte como error de campo sin cerrar el diálogo.
 */
export function MapConvertDialog({
  open,
  mapName,
  defaultName,
  pending,
  error,
  onClose,
  onSubmit,
}: MapConvertDialogProps) {
  const { messages, formats } = useI18n();
  const formId = useId();
  const nameId = useId();
  // El nombre propuesto se recorta al límite para que el campo no nazca
  // inválido cuando el nombre de origen es muy largo.
  const [name, setName] = useState(() =>
    defaultName.slice(0, MAP_NAME_MAX_LENGTH),
  );
  const [validationError, setValidationError] = useState<string | undefined>(
    undefined,
  );
  const [acknowledgedError, setAcknowledgedError] = useState<
    string | undefined
  >(undefined);

  // El error del llamador solo se oculta cuando el usuario edita el campo;
  // `acknowledgedError` deja de coincidir con `error` para poder ocultarlo
  // sin mutar la prop.
  const fieldError =
    validationError ??
    (error !== undefined && error !== acknowledgedError ? error : undefined);

  useEffect(() => {
    if (error !== undefined) {
      document.getElementById(nameId)?.focus();
    }
  }, [error, nameId]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (pending) {
      return;
    }

    setAcknowledgedError(undefined);

    const trimmed = name.trim();

    if (trimmed.length === 0) {
      setValidationError(messages.maps.form.nameRequired);
      document.getElementById(nameId)?.focus();
      return;
    }

    if (trimmed.length > MAP_NAME_MAX_LENGTH) {
      setValidationError(
        messages.maps.form.nameTooLong(
          formats.formatNumber(MAP_NAME_MAX_LENGTH),
        ),
      );
      document.getElementById(nameId)?.focus();
      return;
    }

    onSubmit(trimmed);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={messages.maps.convert.title(mapName)}
      dismissible={!pending}
      busy={pending}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {messages.maps.convert.cancel}
          </Button>
          <Button type="submit" form={formId} loading={pending}>
            {messages.maps.convert.submit}
          </Button>
        </>
      }
    >
      <form className="wc-form" id={formId} onSubmit={handleSubmit} noValidate>
        <p>{messages.maps.convert.body}</p>
        <TextField
          id={nameId}
          label={messages.maps.convert.nameLabel}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setValidationError(undefined);
            setAcknowledgedError(error);
          }}
          autoFocusOnOpen
          maxLength={MAP_NAME_MAX_LENGTH}
          required
          error={fieldError}
        />
      </form>
    </Dialog>
  );
}
