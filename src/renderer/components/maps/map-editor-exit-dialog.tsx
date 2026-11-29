/**
 * Diálogo de salida con cambios del editor de mapas (#154).
 *
 * Se interpone en «Volver a los mapas» cuando el documento está sucio o el
 * último guardado falló o hay conflicto. «Guardar y salir» solo aparece si el
 * estado permite guardar; el descarte exige una segunda confirmación.
 */
import { useState } from 'react';

import type { MapAutosaveState } from '../../maps/editor/autosave';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { Dialog } from '../dialog';

export interface MapEditorExitDialogProps {
  readonly open: boolean;
  readonly saveState: MapAutosaveState;
  readonly pending: boolean;
  readonly onStay: () => void;
  readonly onSaveAndExit: () => void;
  readonly onDiscardAndExit: () => void;
}

export function MapEditorExitDialog({
  open,
  saveState,
  pending,
  onStay,
  onSaveAndExit,
  onDiscardAndExit,
}: MapEditorExitDialogProps) {
  const { messages } = useI18n();
  const copy = messages.maps.editor.exit;
  const [discarding, setDiscarding] = useState(false);
  const canSave = saveState !== 'error' && saveState !== 'conflict';
  const body =
    saveState === 'conflict'
      ? copy.conflictBody
      : saveState === 'error'
        ? copy.errorBody
        : copy.body;

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!pending) {
          onStay();
        }
      }}
      title={copy.title}
      dismissible={!pending}
      busy={pending}
      focusKey={discarding ? 'discard' : 'stay'}
      actions={
        <>
          <Button
            variant="ghost"
            onClick={onStay}
            disabled={pending}
            data-autofocus={discarding ? undefined : 'true'}
          >
            {copy.stay}
          </Button>
          {discarding ? (
            <Button
              variant="danger"
              loading={pending}
              onClick={onDiscardAndExit}
              data-autofocus="true"
            >
              {copy.discard}
            </Button>
          ) : (
            <>
              {canSave ? (
                <Button loading={pending} onClick={onSaveAndExit}>
                  {pending ? copy.pending : copy.saveAndExit}
                </Button>
              ) : null}
              <Button
                variant="danger"
                onClick={() => {
                  setDiscarding(true);
                }}
                disabled={pending}
              >
                {copy.discard}
              </Button>
            </>
          )}
        </>
      }
    >
      <p>{discarding ? copy.discardConfirm : body}</p>
    </Dialog>
  );
}
