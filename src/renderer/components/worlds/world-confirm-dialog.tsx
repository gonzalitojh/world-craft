import { useMessages } from '../../i18n/provider';
import { Button, type ButtonVariant } from '../button';
import { Dialog } from '../dialog';

export interface WorldConfirmDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly body: string;
  readonly confirmLabel: string;
  readonly pending: boolean;
  readonly tone?: Extract<ButtonVariant, 'primary' | 'danger'>;
  readonly onClose: () => void;
  /** Error inline de la confirmación; no cierra el diálogo. */
  readonly error?: string | undefined;
  /** La confirmación la ejecuta el padre y cierra el diálogo si termina bien. */
  readonly onConfirm: () => void;
}

/**
 * Diálogo de confirmación para archivar, restaurar o mover a la papelera.
 *
 * El texto explica qué ocurre y si hay recuperación. El botón destructivo usa
 * la variante de peligro y el foco inicial está en Cancelar mediante
 * `data-autofocus`, nunca en la acción destructiva.
 */
export function WorldConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  pending,
  tone = 'primary',
  onClose,
  onConfirm,
  error,
}: WorldConfirmDialogProps) {
  const messages = useMessages();

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      dismissible={!pending}
      busy={pending}
      actions={
        <>
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={pending}
            data-autofocus
          >
            {messages.worlds.confirm.cancel}
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={pending}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p>{body}</p>
      {error === undefined ? null : (
        <p className="wc-form__error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
