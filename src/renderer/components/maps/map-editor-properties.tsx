/**
 * Propiedades del editor de mapas (#154).
 *
 * Sin selección muestra la capa activa y su estilo; con selección muestra los
 * datos de la feature y sus acciones. Una capa bloqueada se puede consultar,
 * pero las acciones de edición quedan deshabilitadas y el aviso de solo lectura
 * explica el motivo.
 */
import type { MapDocument, MapLayer } from '../../../shared/maps/document';
import { countMapGeometryVertices } from '../../../shared/maps/document';
import type { MapColorRole, MapStyle } from '../../../shared/maps/style';
import type { MapFeatureSelection } from '../../maps/editor/selection';
import { useI18n } from '../../i18n/provider';
import { Badge } from '../badge';
import { Button } from '../button';
import { DisclosureSection } from '../disclosure-section';
import { MapStyleControls } from './map-style-controls';

export interface MapEditorPropertiesProps {
  readonly open: boolean;
  readonly onToggle: (open: boolean) => void;
  readonly document: MapDocument | null;
  readonly activeLayer: MapLayer | null;
  readonly selection: MapFeatureSelection | null;
  readonly style: MapStyle;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
  readonly onDeselect: () => void;
  readonly onUnlockLayer: () => void;
  readonly onStyle: (patch: {
    readonly fill?: MapColorRole | null;
    readonly stroke?: MapColorRole | null;
    readonly width?: number | null;
    readonly opacity?: number | null;
  }) => void;
  readonly onResetStyle: () => void;
}

function geometryTypeKey(
  kind: MapFeatureSelection['geometryKind'],
): 'point' | 'line' | 'polygon' {
  switch (kind) {
    case 'Point':
      return 'point';
    case 'LineString':
      return 'line';
    case 'Polygon':
      return 'polygon';
  }
}

export function MapEditorProperties({
  open,
  onToggle,
  document,
  activeLayer,
  selection,
  style,
  onDuplicate,
  onDelete,
  onDeselect,
  onUnlockLayer,
  onStyle,
  onResetStyle,
}: MapEditorPropertiesProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.editor.properties;
  const activeCount =
    document === null || activeLayer === null
      ? 0
      : document.features.filter(
          (feature) => feature.layerId === activeLayer.id,
        ).length;
  const activeCountLabel = formats.plural(activeCount, copy.items);
  const vertices =
    selection === null ? 0 : countMapGeometryVertices(selection.geometry);
  const point =
    selection !== null && selection.geometry.type === 'Point'
      ? selection.geometry.coordinates
      : null;
  const coordinate = (value: number): string =>
    formats.formatNumber(value, {
      minimumFractionDigits: 6,
      maximumFractionDigits: 6,
    });
  const coordinateTitle = (value: number): string =>
    formats.formatNumber(value, {
      minimumFractionDigits: 7,
      maximumFractionDigits: 7,
    });

  return (
    <DisclosureSection
      id="wc-map-editor-properties"
      className="wc-map-editor__properties"
      title={copy.title}
      open={open}
      onToggle={onToggle}
      bodyFocusable
      actions={
        selection?.locked === true ? (
          <Badge tone="warning">{messages.maps.editor.layers.locked}</Badge>
        ) : undefined
      }
      dataAttributes={
        selection === null
          ? undefined
          : { 'data-feature-id': selection.featureId }
      }
    >
      {selection === null ? (
        <div className="wc-map-editor__property-body">
          <p className="wc-map-editor__property-summary">
            {activeLayer === null
              ? messages.maps.editor.layers.noActiveLayer
              : copy.activeLayer(
                  activeLayer.name,
                  copy.kind[activeLayer.kind],
                  activeCountLabel,
                )}
          </p>
          <h4 className="wc-map-editor__empty-title">{copy.emptyTitle}</h4>
          <p className="wc-map-editor__hint">{copy.emptyDescription}</p>

          {activeLayer === null ? null : (
            <MapStyleControls
              key={activeLayer.id}
              layer={activeLayer}
              style={style}
              onStyle={onStyle}
              onReset={onResetStyle}
            />
          )}
        </div>
      ) : (
        <div className="wc-map-editor__property-body">
          <p className="wc-map-editor__property-summary">{copy.selected}</p>

          <dl className="wc-map-editor__facts">
            <div className="wc-map-editor__fact">
              <dt>{copy.typeLabel}</dt>
              <dd>{copy.type[geometryTypeKey(selection.geometryKind)]}</dd>
            </div>
            <div className="wc-map-editor__fact">
              <dt>{copy.layerLabel}</dt>
              <dd>{selection.layerName}</dd>
            </div>
            <div className="wc-map-editor__fact">
              <dt>{copy.verticesLabel}</dt>
              <dd>{formats.formatNumber(vertices)}</dd>
            </div>
            {point === null ? null : (
              <div className="wc-map-editor__fact">
                <dt>{copy.coordinatesLabel}</dt>
                <dd>{copy.coordinatesHint}</dd>
              </div>
            )}
            {point === null ? null : (
              <>
                <div className="wc-map-editor__fact">
                  <dt>{copy.longitude}</dt>
                  <dd title={coordinateTitle(point[0])}>
                    {coordinate(point[0])}
                  </dd>
                </div>
                <div className="wc-map-editor__fact">
                  <dt>{copy.latitude}</dt>
                  <dd title={coordinateTitle(point[1])}>
                    {coordinate(point[1])}
                  </dd>
                </div>
              </>
            )}
          </dl>

          {selection.locked ? (
            <div className="wc-map-editor__readonly-notice">
              <p>{copy.readOnlyNotice}</p>
              <Button variant="ghost" size="sm" onClick={onUnlockLayer}>
                {copy.unlockLayer}
              </Button>
            </div>
          ) : null}

          <div className="wc-map-editor__property-actions">
            <Button
              variant="secondary"
              size="sm"
              disabled={selection.locked}
              onClick={onDuplicate}
            >
              {copy.duplicate}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="wc-map-editor__danger-action"
              disabled={selection.locked}
              onClick={onDelete}
            >
              {copy.remove}
            </Button>
            <Button variant="ghost" size="sm" onClick={onDeselect}>
              {copy.deselect}
            </Button>
          </div>
        </div>
      )}
    </DisclosureSection>
  );
}
