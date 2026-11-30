/**
 * Propiedades del editor de mapas (#154, ampliadas en #155).
 *
 * La lista de elementos de la capa activa vive arriba y siempre visible; los
 * detalles (selección, etiqueta, coordenadas, acciones y estilo) tienen su
 * propio scroll debajo. Una capa bloqueada se puede consultar, pero sus campos
 * y acciones quedan en solo lectura.
 */
import { useMemo } from 'react';

import type {
  MapDocument,
  MapFeature,
  MapLabel,
  MapLayer,
  MapPosition,
} from '../../../shared/maps/document';
import { countMapGeometryVertices } from '../../../shared/maps/document';
import type { MapColorRole, MapStyle } from '../../../shared/maps/style';
import type { MapFeatureSelection } from '../../maps/editor/selection';
import { useI18n } from '../../i18n/provider';
import { Badge } from '../badge';
import { Button } from '../button';
import { DisclosureSection } from '../disclosure-section';
import { MapCoordinatesEditor } from './map-coordinates-editor';
import { MapFeatureList } from './map-feature-list';
import { MapLabelControls } from './map-label-controls';
import { MapStyleControls } from './map-style-controls';

export interface MapEditorPropertiesProps {
  readonly open: boolean;
  readonly onToggle: (open: boolean) => void;
  readonly document: MapDocument | null;
  readonly activeLayer: MapLayer | null;
  readonly selection: MapFeatureSelection | null;
  readonly selectionIds: readonly string[];
  readonly selectionCount: number;
  readonly labelsVisible: boolean;
  readonly labelCount: number;
  readonly style: MapStyle;
  readonly onSelectFeatures: (ids: readonly string[]) => void;
  readonly onToggleFeature: (featureId: string) => void;
  readonly onSetLabel: (featureId: string, label: MapLabel | null) => void;
  readonly onSetCoordinates: (featureId: string, position: MapPosition) => void;
  readonly onShowLabels: () => void;
  readonly onShowLayer: () => void;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
  readonly onDeselect: () => void;
  /**
   * Deselección desde la lista de elementos. No mueve el foco al lienzo
   * (§9.4); si no se indica, se usa `onDeselect`.
   */
  readonly onDeselectFromList?: (() => void) | undefined;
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
  selectionIds,
  selectionCount,
  labelsVisible,
  labelCount,
  style,
  onSelectFeatures,
  onToggleFeature,
  onSetLabel,
  onSetCoordinates,
  onShowLabels,
  onShowLayer,
  onDuplicate,
  onDelete,
  onDeselect,
  onDeselectFromList,
  onUnlockLayer,
  onStyle,
  onResetStyle,
}: MapEditorPropertiesProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.editor.properties;
  const featureCopy = messages.maps.editor.features;
  const layerFeatures: readonly MapFeature[] = useMemo(
    () =>
      document === null || activeLayer === null
        ? []
        : document.features.filter(
            (feature) => feature.layerId === activeLayer.id,
          ),
    [document, activeLayer],
  );
  const activeCount = layerFeatures.length;
  const activeCountLabel = formats.plural(activeCount, copy.items);
  const vertices =
    selection === null ? 0 : countMapGeometryVertices(selection.geometry);
  const point =
    selection !== null && selection.geometry.type === 'Point'
      ? selection.geometry.coordinates
      : null;
  const primaryFeature =
    selection === null
      ? undefined
      : layerFeatures.find((feature) => feature.id === selection.featureId);
  const primaryIndex =
    selection === null
      ? -1
      : layerFeatures.findIndex(
          (feature) => feature.id === selection.featureId,
        );
  const primaryName =
    selection === null || primaryIndex < 0
      ? (selection?.layerName ?? '')
      : `${copy.type[geometryTypeKey(selection.geometryKind)]} ${formats.formatNumber(primaryIndex + 1)}`;
  const multi = selectionCount > 1;
  const isPoint = point !== null;
  const dataAttributes: Record<string, string> = {
    'data-selection-count': String(selectionCount),
  };

  if (selection !== null) {
    dataAttributes['data-feature-id'] = selection.featureId;
  }

  return (
    <DisclosureSection
      id="wc-map-editor-properties"
      className="wc-map-editor__properties"
      title={copy.title}
      open={open}
      onToggle={onToggle}
      actions={
        selection?.locked === true ? (
          <Badge tone="warning">{messages.maps.editor.layers.locked}</Badge>
        ) : undefined
      }
      dataAttributes={dataAttributes}
    >
      <div className="wc-map-editor__properties-body">
        <p className="wc-map-editor__property-summary">
          {activeLayer === null
            ? messages.maps.editor.layers.noActiveLayer
            : copy.activeLayer(
                activeLayer.name,
                copy.kind[activeLayer.kind],
                activeCountLabel,
              )}
        </p>

        {activeLayer === null ? null : (
          <MapFeatureList
            layerName={activeLayer.name}
            layerVisible={activeLayer.visible}
            features={layerFeatures}
            selectionIds={selectionIds}
            primaryId={selection?.featureId ?? null}
            onSelect={(featureId) => {
              onSelectFeatures([featureId]);
            }}
            onToggle={onToggleFeature}
            onDeselect={onDeselectFromList ?? onDeselect}
            onShowLayer={onShowLayer}
          />
        )}

        <div
          className="wc-map-editor__details"
          tabIndex={activeLayer === null ? 0 : undefined}
        >
          {selection === null ? (
            <div className="wc-map-editor__property-body">
              <h4 className="wc-map-editor__empty-title">{copy.emptyTitle}</h4>
              <p className="wc-map-editor__hint">{copy.emptyDescription}</p>
            </div>
          ) : (
            <div className="wc-map-editor__property-body">
              <p className="wc-map-editor__property-summary">
                {multi
                  ? formats.plural(selectionCount, copy.multiSummary)
                  : copy.selected}
              </p>

              {multi ? (
                <p className="wc-map-editor__principal">
                  {copy.principalLine(primaryName)}
                </p>
              ) : null}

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
              </dl>

              {selection.locked ? (
                <div className="wc-map-editor__readonly-notice">
                  <p>{copy.readOnlyNotice}</p>
                  <Button variant="ghost" size="sm" onClick={onUnlockLayer}>
                    {copy.unlockLayer}
                  </Button>
                </div>
              ) : null}

              {selection.hasHoles ? (
                <div className="wc-map-editor__readonly-notice">
                  <p>{copy.holesNotice}</p>
                </div>
              ) : null}

              {multi ? (
                <p className="wc-map-editor__hint">{featureCopy.multiHint}</p>
              ) : (
                <>
                  <MapLabelControls
                    key={selection.featureId}
                    featureId={selection.featureId}
                    label={primaryFeature?.label}
                    readOnly={selection.locked}
                    labelCount={labelCount}
                    labelsVisible={labelsVisible}
                    onSetLabel={onSetLabel}
                    onShowLabels={onShowLabels}
                  />

                  {point === null ? null : (
                    <MapCoordinatesEditor
                      longitude={point[0]}
                      latitude={point[1]}
                      readOnly={selection.locked}
                      onApply={(position) => {
                        onSetCoordinates(selection.featureId, position);
                      }}
                    />
                  )}

                  {!isPoint ? (
                    <p className="wc-map-editor__hint">
                      {messages.maps.editor.coordinates.nonPoint}
                    </p>
                  ) : null}
                </>
              )}

              <div className="wc-map-editor__property-actions">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={selection.locked}
                  onClick={onDuplicate}
                >
                  {multi
                    ? formats.plural(selectionCount, copy.duplicateMany)
                    : copy.duplicate}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="wc-map-editor__danger-action"
                  disabled={selection.locked}
                  onClick={onDelete}
                >
                  {multi
                    ? formats.plural(selectionCount, copy.removeMany)
                    : copy.remove}
                </Button>
                <Button variant="ghost" size="sm" onClick={onDeselect}>
                  {multi ? copy.deselectAll : copy.deselect}
                </Button>
              </div>
            </div>
          )}

          {activeLayer === null ? null : (
            <MapStyleControls
              key={activeLayer.id}
              layer={activeLayer}
              style={style}
              readOnly={activeLayer.locked}
              onStyle={onStyle}
              onReset={onResetStyle}
            />
          )}
        </div>
      </div>
    </DisclosureSection>
  );
}
