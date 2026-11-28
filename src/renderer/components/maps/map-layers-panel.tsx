import type { MapLayer } from '../../../shared/maps/document';
import {
  resolveMapColorToken,
  type MapStyle,
} from '../../../shared/maps/style';
import { useI18n } from '../../i18n/provider';
import { Checkbox } from '../checkbox';

export interface MapLayersPanelProps {
  /** Id del `aside`, enlazado desde el botón «Capas». */
  readonly id: string;
  readonly layers: readonly MapLayer[];
  readonly visibility: Readonly<Record<string, boolean>>;
  readonly counts: Readonly<Record<string, number>>;
  readonly style: MapStyle;
  readonly hidden: boolean;
  readonly onToggle: (layerId: string, visible: boolean) => void;
}

/**
 * Panel de capas del visor.
 *
 * La visibilidad es de sesión y no se guarda: el documento solo aporta el
 * estado inicial. La muestra de color es una marca, nunca el único indicador;
 * el nombre, el tipo, el recuento y la casilla comunican el estado. Con muchas
 * capas, solo la lista desplaza; la cabecera y la nota quedan fuera del scroll.
 */
export function MapLayersPanel({
  id,
  layers,
  visibility,
  counts,
  style,
  hidden,
  onToggle,
}: MapLayersPanelProps) {
  const { messages, formats } = useI18n();
  const visible = layers.filter(
    (layer) => visibility[layer.id] ?? layer.visible,
  ).length;
  const visibleLabel = formats.formatNumber(visible);
  const totalLabel = formats.formatNumber(layers.length);

  return (
    <aside
      className="wc-map-layers"
      id={id}
      aria-labelledby={`${id}-title`}
      hidden={hidden}
      data-layers-panel="true"
    >
      <header className="wc-map-layers__header">
        <h3 className="wc-map-layers__title" id={`${id}-title`}>
          {messages.maps.viewer.layersTitle}
        </h3>
        <p className="wc-map-layers__summary">
          {messages.maps.viewer.layerSummary(visibleLabel, totalLabel)}
        </p>
      </header>

      {layers.length === 0 ? (
        <div className="wc-map-layers__empty">
          <h4 className="wc-map-layers__empty-title">
            {messages.maps.viewer.layersEmptyTitle}
          </h4>
          <p className="wc-page__note">
            {messages.maps.viewer.layersEmptyDescription}
          </p>
        </div>
      ) : (
        <ul className="wc-map-layers__list">
          {layers.map((layer) => {
            const count = counts[layer.id] ?? 0;
            const countLabel =
              count === 0
                ? messages.maps.card.featuresNone
                : formats.plural(count, messages.maps.viewer.layerItems);
            const kindLabel = messages.maps.viewer.layerKind[layer.kind];
            const token = resolveMapColorToken(style, layer.kind);

            return (
              <li className="wc-map-layers__item" key={layer.id}>
                <Checkbox
                  className="wc-map-layers__checkbox"
                  label={layer.name}
                  hint={messages.maps.viewer.layerHint(kindLabel, countLabel)}
                  checked={visibility[layer.id] ?? layer.visible}
                  onChange={(event) => {
                    onToggle(layer.id, event.target.checked);
                  }}
                  leading={
                    <span
                      className="wc-map-layers__swatch"
                      style={{ backgroundColor: `var(${token})` }}
                    />
                  }
                />
              </li>
            );
          })}
        </ul>
      )}

      <p className="wc-map-layers__note">
        {messages.maps.viewer.layersNote}
      </p>
    </aside>
  );
}
