import { useId, useState } from 'react';

import type { MapSummary } from '../../../shared/contracts/maps';
import { useI18n } from '../../i18n/provider';
import { assetUrl } from '../../lib/asset-url';
import { Menu } from '../menu';
import { MapMark } from './map-mark';

/** Acciones que una tarjeta de mapa puede lanzar. */
export interface MapCardActions {
  readonly onOpen: (map: MapSummary) => void;
  readonly onEdit: (map: MapSummary) => void;
  readonly onDuplicate: (map: MapSummary) => void;
  readonly onConvert: (map: MapSummary) => void;
  readonly onDelete: (map: MapSummary) => void;
}

export interface MapCardProps {
  readonly map: MapSummary;
  readonly actions: MapCardActions;
  /** Referencia temporal de la fecha relativa; por defecto, ahora. */
  readonly now?: number | undefined;
}

/**
 * Tarjeta de un mapa en la lista del mundo.
 *
 * El título es el único destino de apertura: un botón con `::after` absoluto
 * estira su clic sobre toda la tarjeta y el menú `⋯` se eleva por encima para
 * seguir siendo clicable. El encabezado conserva el nombre del mapa como
 * nombre accesible mientras el botón se anuncia como «Abrir …». La miniatura
 * es decorativa: la marca procedural ocupa siempre el hueco 16:9 como base y
 * la imagen se superpone encima mientras carga y una vez cargada; si falla,
 * se retira una sola vez y queda la marca, sin icono roto ni reintentos. El
 * `article` no es interactivo: sin `role` ni `onClick`.
 */
export function MapCard({ map, actions, now }: MapCardProps) {
  const { messages, formats } = useI18n();
  const titleId = useId();
  const [failedAssetId, setFailedAssetId] = useState<string | null>(null);
  const description = map.description?.trim() ?? '';
  const thumbnailAssetId = map.thumbnailAssetId;
  const showImage =
    thumbnailAssetId !== null && failedAssetId !== thumbnailAssetId;
  const relative = formats.formatRelativeTime(map.updatedAt, now);

  return (
    <article className="wc-map-card" aria-labelledby={titleId}>
      <div className="wc-map-card__media" aria-hidden="true">
        <MapMark mapId={map.id} />
        {showImage && thumbnailAssetId !== null ? (
          <img
            className="wc-map-card__image"
            src={assetUrl(thumbnailAssetId, 'thumb')}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => {
              setFailedAssetId(thumbnailAssetId);
            }}
          />
        ) : null}
      </div>

      <div className="wc-map-card__body">
        <div className="wc-map-card__heading">
          <h3 className="wc-map-card__title" id={titleId} aria-label={map.name}>
            <button
              type="button"
              className="wc-map-card__title-button"
              data-map-open={map.id}
              aria-label={messages.maps.card.openNamed(map.name)}
              onClick={() => {
                actions.onOpen(map);
              }}
            >
              {map.name}
            </button>
          </h3>
        </div>

        <p
          className="wc-map-card__description"
          title={description.length > 0 ? description : undefined}
        >
          {description.length > 0
            ? description
            : messages.maps.card.noDescription}
        </p>

        <p className="wc-map-card__meta">
          <span className="wc-map-card__meta-item">
            {map.layerCount === 0
              ? messages.maps.card.layersNone
              : formats.plural(map.layerCount, messages.maps.card.layers)}
          </span>
          <span className="wc-map-card__meta-item">
            {map.featureCount === 0
              ? messages.maps.card.featuresNone
              : formats.plural(map.featureCount, messages.maps.card.features)}
          </span>
          <time
            className="wc-map-card__meta-item"
            dateTime={new Date(map.updatedAt).toISOString()}
            title={formats.formatDateTime(map.updatedAt)}
          >
            {messages.maps.relativeUpdated(relative)}
          </time>
        </p>
      </div>

      <div className="wc-map-card__actions">
        <Menu
          label={messages.maps.card.actionsNamed(map.name)}
          align="end"
          items={[
            {
              id: 'edit',
              label: messages.maps.card.edit,
              onSelect: () => {
                actions.onEdit(map);
              },
            },
            {
              id: 'duplicate',
              label: messages.maps.card.duplicate,
              onSelect: () => {
                actions.onDuplicate(map);
              },
            },
            {
              id: 'convert',
              label: messages.maps.card.convert,
              onSelect: () => {
                actions.onConvert(map);
              },
            },
            {
              id: 'delete',
              label: messages.maps.card.delete,
              tone: 'danger',
              onSelect: () => {
                actions.onDelete(map);
              },
            },
          ]}
        />
      </div>
    </article>
  );
}
