import { useRef, useState } from 'react';

import type { AssetSummary } from '../../../shared/contracts/assets';
import { Badge } from '../badge';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { assetUrl } from '../../lib/asset-url';
import { useI18n } from '../../i18n/provider';

export interface EntityResourcesSectionProps {
  readonly mainAssetId: string | null;
  readonly gallery: readonly AssetSummary[];
  readonly pending: boolean;
  readonly onRemoveImage: (assetId: string) => void;
}

/**
 * Galería de Recursos.
 *
 * La sección solo importa y quita imágenes. Elegir o cambiar la portada es una
 * acción del panel de propiedades; aquí la miniatura que ya es portada muestra
 * una insignia y el nombre accesible del botón advierte de que también se
 * quitará la portada.
 */
export function EntityResourcesSection({
  mainAssetId,
  gallery,
  pending,
  onRemoveImage,
}: EntityResourcesSectionProps) {
  const { messages } = useI18n();
  const [removal, setRemoval] = useState<{
    readonly asset: AssetSummary;
    readonly label: string;
  } | null>(null);
  const confirmedRef = useRef(false);

  if (gallery.length === 0) {
    return (
      <p className="wc-entity-resources__empty">
        {messages.entities.detail.galleryEmpty}
      </p>
    );
  }

  const requestRemoval = (asset: AssetSummary, label: string): void => {
    confirmedRef.current = false;
    setRemoval({ asset, label });
  };

  const closeRemoval = (): void => {
    confirmedRef.current = false;
    setRemoval(null);
  };

  const confirmRemoval = (): void => {
    if (removal === null || pending || confirmedRef.current) {
      return;
    }

    // El diálogo se cierra al confirmar; el guard evita que un doble clic
    // vuelva a quitar la misma imagen antes del siguiente render.
    confirmedRef.current = true;
    onRemoveImage(removal.asset.id);
    setRemoval(null);
  };

  const removalIsCover = removal?.asset.id === mainAssetId;

  return (
    <>
      <ul className="wc-gallery">
        {gallery.map((asset, index) => {
          const label =
            asset.alt ?? messages.entities.detail.imageOption(index + 1);
          const isCover = asset.id === mainAssetId;

          return (
            <li className="wc-gallery__item" key={asset.id}>
              <div className="wc-gallery__media">
                <img
                  className="wc-gallery__thumb"
                  src={assetUrl(asset.id, 'thumb')}
                  alt=""
                  loading="lazy"
                />
                {isCover ? (
                  <Badge tone="accent" className="wc-gallery__badge">
                    {messages.entities.detail.coverBadge}
                  </Badge>
                ) : null}
              </div>
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                aria-label={
                  isCover
                    ? messages.entities.detail.removeCoverNamed(label)
                    : messages.entities.detail.removeImageNamed(label)
                }
                onClick={() => {
                  requestRemoval(asset, label);
                }}
              >
                {messages.entities.detail.removeFromGallery}
              </Button>
            </li>
          );
        })}
      </ul>
      <Dialog
        open={removal !== null}
        onClose={closeRemoval}
        title={
          removal === null
            ? ''
            : messages.entities.detail.removeTitle(removal.label)
        }
        dismissible={!pending}
        busy={pending}
        actions={
          removal === null ? undefined : (
            <>
              <Button
                variant="ghost"
                data-autofocus
                disabled={pending}
                onClick={closeRemoval}
              >
                {messages.entities.detail.removeCancel}
              </Button>
              <Button
                variant="danger"
                loading={pending}
                onClick={confirmRemoval}
              >
                {messages.entities.detail.removeSubmit}
              </Button>
            </>
          )
        }
      >
        {removal === null ? null : (
          <>
            <p>{messages.entities.detail.removeBody}</p>
            {removalIsCover ? (
              <p className="wc-alert wc-alert--inline">
                {messages.entities.detail.removeCoverWarning}
              </p>
            ) : null}
          </>
        )}
      </Dialog>
    </>
  );
}
