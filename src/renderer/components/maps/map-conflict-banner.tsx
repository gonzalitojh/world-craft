/**
 * Banner de conflicto del editor de mapas (#154).
 *
 * No modal: informa sin bloquear el documento. «Recargar el mapa» confirma la
 * pérdida de cambios locales; «Guardar como copia» crea un mapa nuevo y el
 * original conserva la versión más reciente. «Seguir editando» oculta el banner
 * solo en esta sesión, pero el guardado del documento sigue bloqueado.
 */
import { useState } from 'react';

import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { TextField } from '../text-field';

export interface MapConflictBannerProps {
  readonly mapName: string;
  readonly onReload: () => Promise<void>;
  readonly onSaveCopy: (name: string) => Promise<void>;
  readonly onKeepEditing: () => void;
}

export function MapConflictBanner({
  mapName,
  onReload,
  onSaveCopy,
  onKeepEditing,
}: MapConflictBannerProps) {
  const { messages } = useI18n();
  const copy = messages.maps.editor.conflict;
  const [reloadOpen, setReloadOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [reloadPending, setReloadPending] = useState(false);
  const [copyPending, setCopyPending] = useState(false);
  const [copyName, setCopyName] = useState(
    copy.copyDialog.defaultName(mapName),
  );
  const [copyError, setCopyError] = useState<string | null>(null);

  return (
    <>
      <section
        className="wc-map-editor__conflict"
        role="alert"
        aria-labelledby="wc-map-conflict-title"
        aria-describedby="wc-map-conflict-description"
      >
        <div className="wc-map-editor__conflict-text">
          <h2
            className="wc-map-editor__conflict-title"
            id="wc-map-conflict-title"
          >
            {copy.title}
          </h2>
          <p id="wc-map-conflict-description">{copy.description}</p>
        </div>
        <div className="wc-map-editor__conflict-actions">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setReloadOpen(true);
            }}
          >
            {copy.reload}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setCopyName(copy.copyDialog.defaultName(mapName));
              setCopyError(null);
              setCopyOpen(true);
            }}
          >
            {copy.saveCopy}
          </Button>
          <Button variant="ghost" size="sm" onClick={onKeepEditing}>
            {copy.keepEditing}
          </Button>
        </div>
      </section>

      <Dialog
        open={reloadOpen}
        onClose={() => {
          if (!reloadPending) {
            setReloadOpen(false);
          }
        }}
        title={copy.reloadDialog.title}
        dismissible={!reloadPending}
        busy={reloadPending}
        actions={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setReloadOpen(false);
              }}
              disabled={reloadPending}
              data-autofocus
            >
              {copy.reloadDialog.stay}
            </Button>
            <Button
              variant="danger"
              loading={reloadPending}
              onClick={() => {
                setReloadPending(true);
                void onReload().finally(() => {
                  setReloadPending(false);
                  setReloadOpen(false);
                });
              }}
            >
              {reloadPending
                ? copy.reloadDialog.pending
                : copy.reloadDialog.discard}
            </Button>
          </>
        }
      >
        <p>{copy.reloadDialog.body}</p>
      </Dialog>

      <Dialog
        open={copyOpen}
        onClose={() => {
          if (!copyPending) {
            setCopyOpen(false);
          }
        }}
        title={copy.copyDialog.title}
        dismissible={!copyPending}
        busy={copyPending}
        actions={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setCopyOpen(false);
              }}
              disabled={copyPending}
            >
              {copy.copyDialog.cancel}
            </Button>
            <Button
              loading={copyPending}
              onClick={() => {
                const trimmed = copyName.trim();

                if (trimmed.length === 0) {
                  setCopyError(copy.copyDialog.error);
                  return;
                }

                setCopyPending(true);
                setCopyError(null);
                void onSaveCopy(trimmed).finally(() => {
                  setCopyPending(false);
                  setCopyOpen(false);
                });
              }}
            >
              {copyPending ? copy.copyDialog.pending : copy.copyDialog.submit}
            </Button>
          </>
        }
      >
        <p className="wc-map-editor__hint">{copy.copyDialog.lead}</p>
        <TextField
          label={copy.copyDialog.nameLabel}
          value={copyName}
          maxLength={120}
          required
          autoFocusOnOpen
          onChange={(event) => {
            setCopyName(event.target.value);
            setCopyError(null);
          }}
        />
        {copyError === null ? null : (
          <p className="wc-map-editor__form-error" role="alert">
            {copyError}
          </p>
        )}
      </Dialog>
    </>
  );
}
