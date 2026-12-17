/**
 * Barra de controles del Grafo.
 *
 * Agrupa los filtros combinables del modelo, la búsqueda rápida y las acciones
 * de la vista. No guarda estado propio: todo se controla desde la sesión de
 * `graph-view`, que ya es la única fuente de verdad de filtros, foco y
 * posiciones fijadas. Así un control no puede desincronizarse del lienzo que
 * filtra.
 */
import { useId, type ChangeEvent } from 'react';

import { Button } from '../components/button';
import { Checkbox } from '../components/checkbox';
import { SelectField } from '../components/select-field';
import { TextField } from '../components/text-field';
import { useI18n } from '../i18n/provider';
import type { GraphFilterOption, GraphFilters, GraphNode } from './graph-model';

/** Máximo de coincidencias que ofrece la búsqueda rápida. */
export const GRAPH_SEARCH_MATCH_LIMIT = 5;

/**
 * Ids efectivos del filtro de tipos: sin lista se consideran todos los
 * disponibles y, con lista, solo los que existen entre las opciones.
 */
function effectiveTypeIds(
  ids: readonly string[] | undefined,
  options: readonly GraphFilterOption[],
): ReadonlySet<string> {
  if (ids === undefined) {
    return new Set(options.map((option) => option.id));
  }

  return new Set(
    options
      .filter((option) => ids.includes(option.id))
      .map((option) => option.id),
  );
}

/**
 * Filtro normalizado a partir de una selección: cubrir todos los tipos
 * equivale a no filtrar (`undefined`); si no, se emite la lista en el orden
 * de las opciones, vacía incluida.
 */
function normalizedTypeIds(
  selection: ReadonlySet<string>,
  options: readonly GraphFilterOption[],
): readonly string[] | undefined {
  if (options.every((option) => selection.has(option.id))) {
    return undefined;
  }

  return options
    .filter((option) => selection.has(option.id))
    .map((option) => option.id);
}

/**
 * Presentación de los controles: en el flujo de la página o flotando sobre el
 * escenario cuando este ocupa la pantalla completa.
 */
export type GraphControlsVariant = 'inline' | 'floating';

export interface GraphControlsProps {
  /**
   * Presentación del conjunto. `floating` solo cambia la clase del contenedor
   * para anclarlo sobre el lienzo; contenido, orden de foco y semántica son
   * los mismos en ambas variantes.
   *
   * @default 'inline'
   */
  readonly variant?: GraphControlsVariant;
  /** Filtros activos; el control los edita sin guardar copia local. */
  readonly filters: GraphFilters;
  readonly entityTypeOptions: readonly GraphFilterOption[];
  readonly relationTypeOptions: readonly GraphFilterOption[];
  /** Nodos que cumplen la búsqueda actual, en el orden del modelo. */
  readonly searchMatches: readonly GraphNode[];
  /** Nodo al que el lienzo debe apuntar, si hay alguno. */
  readonly focusNodeId: string | null;
  /** Posiciones fijadas por el usuario: habilita restablecer. */
  readonly pinnedCount: number;
  readonly onFiltersChange: (filters: GraphFilters) => void;
  /** Fija o suelta (`null`) el nodo que el lienzo centra. */
  readonly onFocusNode: (nodeId: string | null) => void;
  /** Vacía las posiciones fijadas y conserva cámara y selección. */
  readonly onResetPinned: () => void;
}

/**
 * Controles de filtros, búsqueda y posiciones del Grafo.
 *
 * Los tipos de ficha se eligen con casillas múltiples (con «Todos los tipos»
 * como atajo) y el tipo de relación con un selector único. Casillas, selector
 * y campo de búsqueda reutilizan las primitivas accesibles del sistema de
 * diseño: todo se recorre con teclado. La lista de coincidencias son botones
 * reales, no un listbox propio, para no reimplementar el patrón de combobox;
 * volver a pulsar la coincidencia activa suelta el foco, de modo que pedir el
 * mismo nodo otra vez vuelve a centrarlo.
 *
 * El recorte y el orden de la lista corta de coincidencias los resuelve el
 * modelo (`rankGraphSearchMatches`); este componente solo pinta lo que recibe.
 */
export function GraphControls({
  variant = 'inline',
  filters,
  entityTypeOptions,
  relationTypeOptions,
  searchMatches,
  focusNodeId,
  pinnedCount,
  onFiltersChange,
  onFocusNode,
  onResetPinned,
}: GraphControlsProps) {
  const { messages } = useI18n();
  const matchesLabelId = useId();
  const search = filters.search ?? '';
  const searching = search.trim().length > 0;
  const selectedEntityTypeIds = effectiveTypeIds(
    filters.entityTypeIds,
    entityTypeOptions,
  );
  const allEntityTypesChecked =
    filters.entityTypeIds === undefined
      ? true
      : entityTypeOptions.length > 0 &&
        entityTypeOptions.every((option) =>
          selectedEntityTypeIds.has(option.id),
        );
  const relationTypeValue = filters.relationTypeIds?.[0] ?? '';

  const patchFilters = (patch: Partial<GraphFilters>): void => {
    onFiltersChange({ ...filters, ...patch });
  };

  const handleEntityType = (event: ChangeEvent<HTMLInputElement>): void => {
    const selection = new Set(selectedEntityTypeIds);

    if (event.target.checked) {
      selection.add(event.target.value);
    } else {
      selection.delete(event.target.value);
    }

    patchFilters({
      entityTypeIds: normalizedTypeIds(selection, entityTypeOptions),
    });
  };

  const handleAllEntityTypes = (event: ChangeEvent<HTMLInputElement>): void => {
    patchFilters({ entityTypeIds: event.target.checked ? undefined : [] });
  };

  const handleRelationType = (event: ChangeEvent<HTMLSelectElement>): void => {
    const value = event.target.value;

    patchFilters({ relationTypeIds: value === '' ? undefined : [value] });
  };

  const handleSearch = (event: ChangeEvent<HTMLInputElement>): void => {
    const value = event.target.value;

    patchFilters({ search: value === '' ? undefined : value });
  };

  return (
    <div
      className={
        variant === 'floating'
          ? 'wc-graph-controls wc-graph-controls--floating'
          : 'wc-graph-controls'
      }
      role="group"
      aria-label={messages.graph.controlsGroup}
    >
      <fieldset className="wc-graph-controls__types">
        <legend className="wc-graph-controls__types-legend">
          {messages.graph.entityTypeFilter}
        </legend>
        <div className="wc-graph-controls__types-options">
          <Checkbox
            label={messages.graph.allTypes}
            checked={allEntityTypesChecked}
            onChange={handleAllEntityTypes}
          />
          {entityTypeOptions.map((option) => (
            <Checkbox
              key={option.id}
              label={option.label}
              value={option.id}
              checked={selectedEntityTypeIds.has(option.id)}
              onChange={handleEntityType}
            />
          ))}
        </div>
      </fieldset>
      <SelectField
        className="wc-graph-controls__field"
        label={messages.graph.relationTypeFilter}
        value={relationTypeValue}
        onChange={handleRelationType}
        options={[
          { value: '', label: messages.graph.allTypes },
          ...relationTypeOptions.map((option) => ({
            value: option.id,
            label: option.label,
          })),
        ]}
      />
      <div className="wc-graph-controls__isolated">
        <Checkbox
          label={messages.graph.hideIsolated}
          checked={filters.hideIsolated === true}
          onChange={(event) => {
            patchFilters({
              hideIsolated: event.target.checked ? true : undefined,
            });
          }}
        />
      </div>
      <div className="wc-graph-controls__search">
        <TextField
          label={messages.graph.searchLabel}
          type="search"
          placeholder={messages.graph.searchPlaceholder}
          value={search}
          onChange={handleSearch}
        />
        {searching ? (
          <div className="wc-graph-controls__matches">
            {searchMatches.length === 0 ? (
              <p className="wc-graph-controls__empty" role="status">
                {messages.graph.searchNoMatches}
              </p>
            ) : (
              <>
                {/* Cambia con cada tecla: se anuncia sin mover el foco. */}
                <p className="wc-visually-hidden" role="status">
                  {messages.graph.searchMatchCount(searchMatches.length)}
                </p>
                <p
                  className="wc-graph-controls__matches-label"
                  id={matchesLabelId}
                >
                  {messages.graph.searchMatches}
                </p>
                <ul
                  className="wc-graph-controls__match-list"
                  aria-labelledby={matchesLabelId}
                >
                  {searchMatches.map((node) => {
                    const focused = focusNodeId === node.id;

                    return (
                      <li key={node.id}>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-pressed={focused}
                          data-graph-match={node.id}
                          onClick={() => {
                            onFocusNode(focused ? null : node.id);
                          }}
                        >
                          {node.name}
                          <span className="wc-graph-controls__match-type">
                            {node.typeName}
                          </span>
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        ) : null}
      </div>
      <div className="wc-graph-controls__actions">
        <Button
          variant="secondary"
          size="sm"
          disabled={pinnedCount === 0}
          onClick={onResetPinned}
        >
          {messages.graph.resetPinned}
        </Button>
      </div>
    </div>
  );
}
