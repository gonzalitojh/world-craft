/**
 * Lista de elementos de la capa activa (#155, §8.2).
 *
 * `listbox` con multiselección, una sola parada de tabulación y ventana de 20
 * filas alrededor de la activa. La ventana evita montar 2.000 opciones y el
 * `aria-setsize`/`aria-posinset` conservan la posición real. La lista no roba
 * el foco al seleccionar desde el mapa: solo cambia la fila activa.
 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';

import type { MapFeature, MapGeometry } from '../../../shared/maps/document';
import { hasMapGeometryHoles } from '../../maps/editor/geometry';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';

/** Filas montadas alrededor de la activa. */
export const MAP_FEATURE_LIST_WINDOW = 20;

export interface MapFeatureListProps {
  readonly layerName: string;
  readonly layerVisible: boolean;
  /** Elementos de la capa activa, en el orden del documento. */
  readonly features: readonly MapFeature[];
  readonly selectionIds: readonly string[];
  /** Selección primaria; puede ser `null` con multiselección vacía. */
  readonly primaryId: string | null;
  readonly onSelect: (featureId: string) => void;
  readonly onToggle: (featureId: string) => void;
  readonly onDeselect: () => void;
  readonly onShowLayer: () => void;
}

type FeatureTypeKey = 'point' | 'line' | 'polygon';

function featureTypeKey(geometry: MapGeometry): FeatureTypeKey {
  switch (geometry.type) {
    case 'Point':
      return 'point';
    case 'LineString':
      return 'line';
    case 'Polygon':
      return 'polygon';
  }
}

function FeatureTypeIcon({ type }: { readonly type: FeatureTypeKey }) {
  return (
    <svg
      className="wc-map-editor__feature-icon"
      viewBox="0 0 12 12"
      focusable="false"
      aria-hidden="true"
    >
      {type === 'point' ? (
        <circle cx="6" cy="6" r="3" fill="currentColor" />
      ) : type === 'line' ? (
        <path
          d="M1 9 11 3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M2 3h8v6H2z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
        />
      )}
    </svg>
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function MapFeatureList({
  layerName,
  layerVisible,
  features,
  selectionIds,
  primaryId,
  onSelect,
  onToggle,
  onDeselect,
  onShowLayer,
}: MapFeatureListProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.editor.features;
  const typeCopy = messages.maps.editor.properties.type;
  const listRef = useRef<HTMLUListElement | null>(null);
  const [focused, setFocused] = useState(false);
  /**
   * Navegación de teclado efímera. `baseId` es la primaria cuando se movió la
   * fila activa; si la selección cambia, la lista vuelve a seguir a la primaria
   * sin efectos ni estado duplicado.
   */
  const [navigation, setNavigation] = useState<{
    readonly baseId: string | null;
    readonly id: string;
  } | null>(null);
  const total = features.length;
  const selected = useMemo(() => new Set(selectionIds), [selectionIds]);
  const baseId = 'wc-map-feature-list';

  const primaryIndex = features.findIndex(
    (feature) => feature.id === primaryId,
  );
  const activeId =
    navigation !== null && navigation.baseId === primaryId
      ? navigation.id
      : primaryId;
  const requestedIndex = features.findIndex(
    (feature) => feature.id === activeId,
  );
  const activeIndex =
    requestedIndex >= 0 ? requestedIndex : primaryIndex >= 0 ? primaryIndex : 0;
  const windowSize = Math.min(MAP_FEATURE_LIST_WINDOW, total);
  const start =
    total <= windowSize
      ? 0
      : clamp(
          activeIndex - Math.floor(MAP_FEATURE_LIST_WINDOW / 2),
          0,
          total - windowSize,
        );
  const windowFeatures = features.slice(start, start + windowSize);

  if (total === 0) {
    return (
      <section className="wc-map-editor__features">
        <h4 className="wc-map-editor__features-title">{copy.title}</h4>
        <p className="wc-map-editor__features-summary">{copy.none}</p>
        <p className="wc-map-editor__features-empty">{copy.empty}</p>
        <p className="wc-map-editor__hint">{copy.emptyHint}</p>
      </section>
    );
  }

  const summary =
    total <= MAP_FEATURE_LIST_WINDOW
      ? formats.plural(total, copy.items)
      : copy.showing(
          formats.formatNumber(start + 1),
          formats.formatNumber(start + windowSize),
          formats.formatNumber(total),
        );

  const moveActive = (nextIndex: number): void => {
    const target = features[clamp(nextIndex, 0, total - 1)];

    if (target !== undefined) {
      setNavigation({ baseId: primaryId, id: target.id });
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLUListElement>): void => {
    const activeFeature = features[activeIndex];

    if (activeFeature === undefined) {
      return;
    }

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveActive(activeIndex + 1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        moveActive(activeIndex - 1);
        return;
      case 'Home':
        event.preventDefault();
        moveActive(0);
        return;
      case 'End':
        event.preventDefault();
        moveActive(total - 1);
        return;
      case 'PageDown':
        event.preventDefault();
        moveActive(activeIndex + MAP_FEATURE_LIST_WINDOW);
        return;
      case 'PageUp':
        event.preventDefault();
        moveActive(activeIndex - MAP_FEATURE_LIST_WINDOW);
        return;
      case 'Escape':
        event.preventDefault();
        onDeselect();
        return;
      case 'Enter':
        event.preventDefault();

        if (layerVisible) {
          onSelect(activeFeature.id);
        }

        return;
      case ' ':
        event.preventDefault();

        if (!layerVisible) {
          return;
        }

        if (event.shiftKey) {
          onToggle(activeFeature.id);
        } else {
          onSelect(activeFeature.id);
        }

        return;
      default:
    }
  };

  const activeRowId =
    windowFeatures.length === 0
      ? undefined
      : `${baseId}-${clamp(activeIndex, start, start + windowSize - 1)}`;
  const activeFeature = features[activeIndex];

  return (
    <section className="wc-map-editor__features">
      <h4 className="wc-map-editor__features-title">{copy.title}</h4>
      <p className="wc-map-editor__features-summary">{summary}</p>

      {layerVisible ? null : (
        <div className="wc-map-editor__features-notice">
          <p>{copy.hidden(layerName)}</p>
          <Button variant="secondary" size="sm" onClick={onShowLayer}>
            {copy.showLayer}
          </Button>
        </div>
      )}

      <ul
        ref={listRef}
        className="wc-map-editor__feature-list"
        role="listbox"
        aria-label={copy.listLabel(layerName)}
        aria-multiselectable="true"
        aria-activedescendant={activeRowId}
        aria-disabled={layerVisible ? undefined : true}
        tabIndex={0}
        data-feature-list="true"
        data-active-feature-id={activeFeature?.id}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          setFocused(true);
        }}
        onBlur={() => {
          setFocused(false);
        }}
      >
        {windowFeatures.map((feature, offset) => {
          const index = start + offset;
          const type = featureTypeKey(feature.geometry);
          const typeLabel = typeCopy[type];
          const readOnly = hasMapGeometryHoles(feature.geometry);
          const accessibleName =
            feature.label === undefined
              ? copy.itemAccessibleNoLabel(typeLabel, String(index + 1))
              : copy.itemAccessibleWithLabel(
                  typeLabel,
                  String(index + 1),
                  feature.label.text,
                );
          const isPrimary = feature.id === primaryId;

          return (
            <li
              key={feature.id}
              id={`${baseId}-${index}`}
              className="wc-map-editor__feature"
              role="option"
              aria-selected={selected.has(feature.id)}
              aria-setsize={total}
              aria-posinset={index + 1}
              aria-disabled={layerVisible ? undefined : true}
              aria-label={
                readOnly
                  ? `${accessibleName}. ${copy.readOnlyItem}.`
                  : accessibleName
              }
              data-feature-id={feature.id}
              data-active={index === activeIndex}
              data-selected={selected.has(feature.id)}
              data-primary={isPrimary ? 'true' : undefined}
              data-readonly={readOnly ? 'true' : undefined}
              onClick={(event) => {
                // El foco se queda en la lista al seleccionar con el ratón.
                listRef.current?.focus();

                if (!layerVisible) {
                  return;
                }

                setNavigation({ baseId: primaryId, id: feature.id });

                if (event.shiftKey) {
                  onToggle(feature.id);
                } else {
                  onSelect(feature.id);
                }
              }}
            >
              <FeatureTypeIcon type={type} />
              <span className="wc-map-editor__feature-name">
                {feature.label === undefined
                  ? copy.item(typeLabel, String(index + 1))
                  : feature.label.text}
              </span>
              {readOnly ? (
                <span className="wc-map-editor__feature-flag">
                  {copy.readOnlyItem}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>

      {focused ? (
        <p className="wc-map-editor__features-hint">{copy.hint}</p>
      ) : null}
    </section>
  );
}
