/**
 * Barra de controles del Grafo.
 *
 * Agrupa los filtros combinables del modelo, la búsqueda rápida y las acciones
 * de la vista. No guarda estado propio: todo se controla desde la sesión de
 * `graph-view`, que ya es la única fuente de verdad de filtros, foco y
 * posiciones fijadas. Así un control no puede desincronizarse del lienzo que
 * filtra.
 */
import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';

import { Button } from '../components/button';
import { Checkbox } from '../components/checkbox';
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

interface GraphMultiSelectProps {
  /** Nombre del grupo de casillas; se anuncia en el botón y en el panel. */
  readonly label: string;
  readonly options: readonly GraphFilterOption[];
  readonly selectedIds: ReadonlySet<string>;
  /** Texto visible en el botón con la selección actual. */
  readonly summary: string;
  readonly allLabel: string;
  readonly noneLabel: string;
  /** Marca o desmarca un tipo concreto. */
  readonly onToggleOption: (id: string, checked: boolean) => void;
  readonly onSelectAll: () => void;
  readonly onSelectNone: () => void;
}

/**
 * Desplegable local de selección múltiple para los filtros de tipo.
 *
 * El disparador resume la selección y abre un panel con las casillas y los
 * atajos «Todos» y «Ninguno». Se cierra con Escape (devolviendo el foco al
 * botón), con un clic fuera o al abandonar el conjunto con Tab; el panel no
 * atrapa el foco, así que las casillas nativas se recorren en orden. Los ids
 * del disparador y del panel salen de `useId`, así que varias instancias
 * conviven en la misma barra sin repetir `aria-controls`. No es una primitiva
 * compartida: solo lo usa la barra del Grafo.
 */
function GraphMultiSelect({
  label,
  options,
  selectedIds,
  summary,
  allLabel,
  noneLabel,
  onToggleOption,
  onSelectAll,
  onSelectNone,
}: GraphMultiSelectProps) {
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const panelId = `${baseId}-panel`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  // Cierra al pulsar fuera o con Escape; Escape devuelve el foco al botón.
  useEffect(() => {
    if (!open) {
      return;
    }

    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target;

      if (
        target instanceof Node &&
        containerRef.current?.contains(target) !== true
      ) {
        setOpen(false);
      }
    };
    const handleFocusIn = (event: FocusEvent): void => {
      const target = event.target;

      if (
        target instanceof Node &&
        containerRef.current?.contains(target) !== true
      ) {
        setOpen(false);
      }
    };
    const handleEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  // Al abrir, el foco entra en el panel para que el teclado lo recorra.
  useEffect(() => {
    if (!open) {
      return;
    }

    panelRef.current?.querySelector<HTMLElement>('button, input')?.focus();
  }, [open]);

  return (
    <div ref={containerRef} className="wc-graph-controls__multiselect">
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className="wc-graph-controls__multiselect-trigger"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`${label}: ${summary}`}
        onClick={() => {
          setOpen((value) => !value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="wc-graph-controls__multiselect-summary">
          {summary}
        </span>
        <svg
          className="wc-graph-controls__multiselect-caret"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          className="wc-graph-controls__multiselect-panel"
          role="group"
          aria-labelledby={triggerId}
        >
          <div className="wc-graph-controls__multiselect-actions">
            <button
              type="button"
              className="wc-graph-controls__multiselect-action"
              onClick={onSelectAll}
            >
              {allLabel}
            </button>
            <button
              type="button"
              className="wc-graph-controls__multiselect-action"
              onClick={onSelectNone}
            >
              {noneLabel}
            </button>
          </div>
          <div className="wc-graph-controls__multiselect-options">
            {options.map((option) => (
              <Checkbox
                key={option.id}
                label={option.label}
                checked={selectedIds.has(option.id)}
                onChange={(event) => {
                  onToggleOption(option.id, event.target.checked);
                }}
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Controles de filtros, búsqueda y posiciones del Grafo.
 *
 * Los tipos de ficha y los de relación se eligen en desplegables de casillas
 * múltiples (con «Todos» y «Ninguno» como atajos). Casillas y campo de
 * búsqueda reutilizan las primitivas accesibles del sistema de diseño: todo se
 * recorre con teclado. La lista de coincidencias son botones reales, no un
 * listbox propio, para no reimplementar el patrón de combobox; volver a pulsar
 * la coincidencia activa suelta el foco, de modo que pedir el mismo nodo otra
 * vez vuelve a centrarlo.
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
  const selectedEntityTypeLabels = entityTypeOptions
    .filter((option) => selectedEntityTypeIds.has(option.id))
    .map((option) => option.label);
  const entityTypeSummary = allEntityTypesChecked
    ? messages.graph.allTypes
    : selectedEntityTypeLabels.length === 0
      ? messages.graph.noneTypes
      : selectedEntityTypeLabels.join(', ');
  const selectedRelationTypeIds = effectiveTypeIds(
    filters.relationTypeIds,
    relationTypeOptions,
  );
  const allRelationTypesChecked =
    filters.relationTypeIds === undefined
      ? true
      : relationTypeOptions.length > 0 &&
        relationTypeOptions.every((option) =>
          selectedRelationTypeIds.has(option.id),
        );
  const selectedRelationTypeLabels = relationTypeOptions
    .filter((option) => selectedRelationTypeIds.has(option.id))
    .map((option) => option.label);
  const relationTypeSummary = allRelationTypesChecked
    ? messages.graph.allTypes
    : selectedRelationTypeLabels.length === 0
      ? messages.graph.noneTypes
      : selectedRelationTypeLabels.join(', ');

  const patchFilters = (patch: Partial<GraphFilters>): void => {
    onFiltersChange({ ...filters, ...patch });
  };

  const handleEntityType = (id: string, checked: boolean): void => {
    const selection = new Set(selectedEntityTypeIds);

    if (checked) {
      selection.add(id);
    } else {
      selection.delete(id);
    }

    patchFilters({
      entityTypeIds: normalizedTypeIds(selection, entityTypeOptions),
    });
  };

  const handleAllEntityTypes = (): void => {
    patchFilters({ entityTypeIds: undefined });
  };

  const handleNoEntityTypes = (): void => {
    patchFilters({ entityTypeIds: [] });
  };

  const handleRelationType = (id: string, checked: boolean): void => {
    const selection = new Set(selectedRelationTypeIds);

    if (checked) {
      selection.add(id);
    } else {
      selection.delete(id);
    }

    patchFilters({
      relationTypeIds: normalizedTypeIds(selection, relationTypeOptions),
    });
  };

  const handleAllRelationTypes = (): void => {
    patchFilters({ relationTypeIds: undefined });
  };

  const handleNoRelationTypes = (): void => {
    patchFilters({ relationTypeIds: [] });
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
        <GraphMultiSelect
          label={messages.graph.entityTypeFilter}
          options={entityTypeOptions}
          selectedIds={selectedEntityTypeIds}
          summary={entityTypeSummary}
          allLabel={messages.graph.allTypes}
          noneLabel={messages.graph.noneTypes}
          onToggleOption={handleEntityType}
          onSelectAll={handleAllEntityTypes}
          onSelectNone={handleNoEntityTypes}
        />
      </fieldset>
      <fieldset className="wc-graph-controls__types">
        <legend className="wc-graph-controls__types-legend">
          {messages.graph.relationTypeFilter}
        </legend>
        <GraphMultiSelect
          label={messages.graph.relationTypeFilter}
          options={relationTypeOptions}
          selectedIds={selectedRelationTypeIds}
          summary={relationTypeSummary}
          allLabel={messages.graph.allTypes}
          noneLabel={messages.graph.noneTypes}
          onToggleOption={handleRelationType}
          onSelectAll={handleAllRelationTypes}
          onSelectNone={handleNoRelationTypes}
        />
      </fieldset>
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
