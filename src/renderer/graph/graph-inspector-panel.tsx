/**
 * Panel de inspección del Grafo.
 *
 * Muestra la ficha de un nodo seleccionado sin abandonar el lienzo: portada,
 * nombre, tipo, resumen, estado de favorita y etiquetas, con un acceso directo
 * a la pestaña de la ficha. Es presentacional: la vista decide qué nodos se
 * inspeccionan, en qué lado y cuándo se cierran.
 *
 * Reutiliza las clases del sistema de diseño (`.wc-panel`, `.wc-tag`,
 * `.wc-entity-card__media`…) y no añade estilos de contenido propios; el ancho
 * y la posición del panel los fija la vista.
 */
import type { EntitySummary } from '../../shared/contracts/entities';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import { TypeIcon } from '../components/entities/type-icon';
import { IconButton } from '../components/icon-button';
import { Panel } from '../components/panel';
import { useI18n } from '../i18n/provider';
import { assetUrl } from '../lib/asset-url';

/** Lado del lienzo en el que se ancla el panel. */
export type GraphInspectorSide = 'left' | 'right';

export interface GraphInspectorPanelProps {
  /** Ficha del nodo inspeccionado, con portada, resumen y etiquetas. */
  readonly entity: EntitySummary;
  readonly side: GraphInspectorSide;
  /** Se pide cerrar el panel: la vista libera su lado. */
  readonly onClose: () => void;
  /** Abre la pestaña existente de la ficha sin cerrar el grafo. */
  readonly onOpenEntity: (entityId: string) => void;
}

function CloseIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      focusable="false"
    >
      <path d="M5 5l10 10M15 5L5 15" />
    </svg>
  );
}

/**
 * Ficha resumida de un nodo, en su lado del lienzo.
 *
 * El `Panel` ya anuncia la sección como región con el nombre de la ficha como
 * nombre accesible, así que el cierre y la apertura de la pestaña son botones
 * reales con etiqueta propia. La portada es decorativa (el nombre va al lado) y
 * las etiquetas se listan solo si existen, envolviéndose cuando son muchas.
 */
export function GraphInspectorPanel({
  entity,
  side,
  onClose,
  onOpenEntity,
}: GraphInspectorPanelProps) {
  const { messages } = useI18n();
  const closeLabel = messages.graph.inspectorClose(entity.name);

  return (
    <Panel
      className={`wc-graph-inspector wc-graph-inspector--${side}`}
      title={entity.name}
      description={entity.summary ?? messages.entities.card.noSummary}
      headingLevel={3}
      actions={
        <IconButton
          label={closeLabel}
          tooltip={closeLabel}
          icon={<CloseIcon />}
          size="sm"
          onClick={onClose}
        />
      }
      footer={
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            onOpenEntity(entity.id);
          }}
        >
          {messages.graph.inspectorOpen}
        </Button>
      }
    >
      <div className="wc-page__section">
        <div className="wc-entity-card__media">
          {entity.imageAssetId !== null ? (
            <img
              className="wc-entity-card__image"
              src={assetUrl(entity.imageAssetId, 'thumb')}
              alt=""
              loading="lazy"
            />
          ) : (
            <span className="wc-entity-card__icon" aria-hidden="true">
              <TypeIcon name={entity.typeIcon} />
            </span>
          )}
        </div>

        <div className="wc-entity-card__heading">
          <Badge tone="neutral" className="wc-entity-card__type">
            <TypeIcon name={entity.typeIcon} className="wc-badge__icon" />
            {entity.typeName}
          </Badge>
          <Badge tone={entity.isFavorite ? 'warning' : 'neutral'}>
            <span aria-hidden="true">{entity.isFavorite ? '★' : '☆'}</span>{' '}
            {entity.isFavorite
              ? messages.graph.inspectorFavorite
              : messages.graph.inspectorNotFavorite}
          </Badge>
        </div>

        {entity.tags.length > 0 ? (
          <ul
            className="wc-tag-list"
            aria-label={messages.entities.detail.tagsTitle}
          >
            {entity.tags.map((tag) => (
              <li key={tag.id}>
                <span className={`wc-tag wc-tag--${tag.color}`}>
                  {tag.name}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Panel>
  );
}
