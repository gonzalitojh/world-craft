/**
 * Panel de capas editable del editor de mapas (#154).
 *
 * La lista presenta las capas en orden de pintado inverso: la primera fila es
 * la que queda encima. El documento conserva su orden y «Subir» acerca al
 * frente. La fila combina botones con nombre accesible, texto de estado y
 * muestra de color; el estado nunca depende solo del color.
 */
import type { MapLayer } from '../../../shared/maps/document';
import { MAP_DOCUMENT_LIMITS } from '../../../shared/maps/document';
import { MAP_COLOR_TOKENS } from '../../../shared/maps/kinds';
import { resolveMapLayerStyle } from '../../../shared/maps/style';
import type { MapStyle } from '../../../shared/maps/style';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { IconButton } from '../icon-button';
import { Menu } from '../menu';
import { EyeIcon, EyeOffIcon, LockIcon, UnlockIcon } from './map-icons';

/** Límite de capas del documento, para el hint visual. */
export const MAP_EDITOR_MAX_LAYERS = MAP_DOCUMENT_LIMITS.maxLayers;

export interface MapEditorLayersProps {
  readonly id: string;
  readonly layers: readonly MapLayer[];
  readonly activeLayerId: string | null;
  readonly counts: Readonly<Record<string, number>>;
  readonly style: MapStyle;
  readonly noticeId: string | null;
  readonly onActivate: (layerId: string) => void;
  readonly onToggleVisible: (layerId: string, visible: boolean) => void;
  readonly onToggleLocked: (layerId: string, locked: boolean) => void;
  readonly onMove: (layerId: string, direction: 'up' | 'down') => void;
  readonly onCreate: () => void;
  readonly onRename: (layer: MapLayer) => void;
  readonly onDelete: (layer: MapLayer) => void;
}

export function MapEditorLayers({
  id,
  layers,
  activeLayerId,
  counts,
  style,
  noticeId,
  onActivate,
  onToggleVisible,
  onToggleLocked,
  onMove,
  onCreate,
  onRename,
  onDelete,
}: MapEditorLayersProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.editor.layers;
  const visible = layers.filter((layer) => layer.visible).length;
  const visibleLabel = formats.formatNumber(visible);
  const totalLabel = formats.formatNumber(layers.length);
  const limitReached = layers.length >= MAP_EDITOR_MAX_LAYERS;
  const frontToBack = [...layers].reverse();

  return (
    <section
      className="wc-map-editor__layers"
      id={id}
      aria-labelledby={`${id}-title`}
      data-layers-panel="true"
    >
      <div className="wc-map-editor__layers-header">
        <div className="wc-map-editor__layers-heading">
          <h3 className="wc-map-editor__section-title" id={`${id}-title`}>
            {copy.title}
          </h3>
          <p className="wc-map-editor__layers-summary">
            {copy.summary(visibleLabel, totalLabel)}
          </p>
        </div>
        <Button
          id="wc-map-editor-new-layer"
          variant="secondary"
          size="sm"
          disabled={limitReached}
          onClick={onCreate}
        >
          {copy.new}
        </Button>
      </div>

      {limitReached ? (
        <p className="wc-map-editor__hint">{copy.limit(totalLabel)}</p>
      ) : null}

      <p className="wc-map-editor__layers-note">{copy.orderNote}</p>

      {frontToBack.length === 0 ? (
        <div className="wc-map-editor__layers-empty">
          <h4 className="wc-map-editor__empty-title">{copy.emptyTitle}</h4>
          <p className="wc-map-editor__hint">{copy.emptyDescription}</p>
          <Button variant="secondary" size="sm" onClick={onCreate}>
            {copy.new}
          </Button>
        </div>
      ) : (
        <ul className="wc-map-editor__layer-list">
          {frontToBack.map((layer) => {
            const index = layers.findIndex((entry) => entry.id === layer.id);
            const count = counts[layer.id] ?? 0;
            const countLabel = formats.plural(count, copy.items);
            const kindLabel = copy.kind[layer.kind];
            const active = layer.id === activeLayerId;
            const canMoveUp = index >= 0 && index < layers.length - 1;
            const canMoveDown = index > 0;
            const token =
              MAP_COLOR_TOKENS[resolveMapLayerStyle(style, layer).fill];

            return (
              <li
                className="wc-map-editor__layer"
                key={layer.id}
                data-layer-id={layer.id}
                data-active={active ? 'true' : 'false'}
                data-visible={layer.visible ? 'true' : 'false'}
                data-locked={layer.locked ? 'true' : 'false'}
              >
                <div className="wc-map-editor__layer-row">
                  <IconButton
                    size="sm"
                    label={
                      layer.visible
                        ? copy.hideNamed(layer.name)
                        : copy.showNamed(layer.name)
                    }
                    tooltip={
                      layer.visible
                        ? copy.hideNamed(layer.name)
                        : copy.showNamed(layer.name)
                    }
                    icon={layer.visible ? <EyeIcon /> : <EyeOffIcon />}
                    pressed={layer.visible}
                    onClick={() => {
                      onToggleVisible(layer.id, !layer.visible);
                    }}
                  />

                  <button
                    type="button"
                    className="wc-map-editor__layer-select"
                    aria-label={copy.selectNamed(layer.name)}
                    aria-pressed={active}
                    aria-describedby={
                      active && noticeId !== null ? noticeId : undefined
                    }
                    onClick={() => {
                      onActivate(layer.id);
                    }}
                  >
                    <span
                      className="wc-map-swatch"
                      style={{ backgroundColor: `var(${token})` }}
                      aria-hidden="true"
                    />
                    <span className="wc-map-editor__layer-name">
                      {layer.name}
                    </span>
                  </button>

                  <Menu
                    label={copy.actionsNamed(layer.name)}
                    triggerTooltip={copy.actionsNamed(layer.name)}
                    align="end"
                    items={[
                      {
                        id: 'rename',
                        label: copy.rename,
                        onSelect: () => {
                          onRename(layer);
                        },
                      },
                      {
                        id: 'move-up',
                        label: copy.moveUp,
                        disabled: !canMoveUp,
                        onSelect: () => {
                          onMove(layer.id, 'up');
                        },
                      },
                      {
                        id: 'move-down',
                        label: copy.moveDown,
                        disabled: !canMoveDown,
                        onSelect: () => {
                          onMove(layer.id, 'down');
                        },
                      },
                      {
                        id: 'remove',
                        label: copy.remove,
                        tone: 'danger',
                        separatorBefore: true,
                        onSelect: () => {
                          onDelete(layer);
                        },
                      },
                    ]}
                  />
                </div>

                <div className="wc-map-editor__layer-meta">
                  <IconButton
                    className="wc-map-editor__layer-lock"
                    size="sm"
                    label={
                      layer.locked
                        ? copy.unlockNamed(layer.name)
                        : copy.lockNamed(layer.name)
                    }
                    tooltip={
                      layer.locked
                        ? copy.unlockNamed(layer.name)
                        : copy.lockNamed(layer.name)
                    }
                    icon={layer.locked ? <LockIcon /> : <UnlockIcon />}
                    pressed={layer.locked}
                    onClick={() => {
                      onToggleLocked(layer.id, !layer.locked);
                    }}
                  />
                  <p className="wc-map-editor__layer-facts">
                    <span>{kindLabel}</span>
                    <span>{countLabel}</span>
                    {active ? <span>{copy.active}</span> : null}
                    {layer.visible ? null : <span>{copy.hidden}</span>}
                    {layer.locked ? <span>{copy.locked}</span> : null}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
