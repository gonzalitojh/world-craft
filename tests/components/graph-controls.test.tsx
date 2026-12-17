import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  GraphControls,
  type GraphControlsProps,
} from '@/renderer/graph/graph-controls';
import {
  graphTypeOptions,
  type GraphFilterOption,
  type GraphFilters,
  type GraphNode,
} from '@/renderer/graph/graph-model';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';

const entityTypes: readonly GraphFilterOption[] = [
  { id: 'type-character', label: 'Personaje' },
  { id: 'type-city', label: 'Ciudad' },
];
const threeEntityTypes: readonly GraphFilterOption[] = [
  ...entityTypes,
  { id: 'type-forest', label: 'Bosque' },
];
const relationTypes: readonly GraphFilterOption[] = [
  { id: 'rel-located', label: 'Ubicado en' },
  { id: 'rel-near', label: 'Cerca de' },
];
const threeRelationTypes: readonly GraphFilterOption[] = [
  ...relationTypes,
  { id: 'rel-rival', label: 'Rival de' },
];

function makeNode(id: string, name: string, typeName = 'Personaje'): GraphNode {
  return {
    id,
    name,
    typeId: 'type-character',
    typeKey: 'character',
    typeName,
    typeIcon: 'user-round',
    typeColor: 'moss',
    imageAssetId: null,
    isFavorite: false,
  };
}

function renderWithI18n(ui: ReactElement) {
  return render(<I18nProvider locale="es">{ui}</I18nProvider>);
}

interface ControlsCallbacks {
  readonly onFiltersChange: ReturnType<typeof vi.fn>;
  readonly onFocusNode: ReturnType<typeof vi.fn>;
  readonly onResetPinned: ReturnType<typeof vi.fn>;
}

/** Monta los controles con valores mínimos y devuelve sus callbacks. */
function renderControls(
  overrides: Partial<GraphControlsProps> = {},
): ControlsCallbacks {
  const callbacks: ControlsCallbacks = {
    onFiltersChange: vi.fn(),
    onFocusNode: vi.fn(),
    onResetPinned: vi.fn(),
  };

  renderWithI18n(
    <GraphControls
      filters={{}}
      entityTypeOptions={[]}
      relationTypeOptions={[]}
      searchMatches={[]}
      focusNodeId={null}
      pinnedCount={0}
      {...callbacks}
      {...overrides}
    />,
  );

  return callbacks;
}

/**
 * Monta los controles con estado real de filtros: cada cambio se refleja en la
 * interfaz, como en la sesión del grafo. Sirve para comprobar el resumen del
 * botón tras marcar varios tipos.
 */
function renderStatefulControls(
  initialFilters: GraphFilters = {},
  entityTypeOptions: readonly GraphFilterOption[] = entityTypes,
  relationTypeOptions: readonly GraphFilterOption[] = [],
): { readonly onFiltersChange: ReturnType<typeof vi.fn> } {
  const onFiltersChange = vi.fn();

  function StatefulControls(): ReactElement {
    const [filters, setFilters] = useState<GraphFilters>(initialFilters);

    return (
      <GraphControls
        filters={filters}
        entityTypeOptions={entityTypeOptions}
        relationTypeOptions={relationTypeOptions}
        searchMatches={[]}
        focusNodeId={null}
        pinnedCount={0}
        onFiltersChange={(next) => {
          onFiltersChange(next);
          setFilters(next);
        }}
        onFocusNode={vi.fn()}
        onResetPinned={vi.fn()}
      />
    );
  }

  renderWithI18n(<StatefulControls />);

  return { onFiltersChange };
}

/** Filtro de tipo al que apuntan los helpers: fichas o relaciones. */
type TypeFilterKind = 'entity' | 'relation';

const typeFilterLabels: Record<TypeFilterKind, string> = {
  entity: messages.graph.entityTypeFilter,
  relation: messages.graph.relationTypeFilter,
};

/** Nombre accesible del botón y del panel del filtro de tipos. */
function typeFilterName(kind: TypeFilterKind = 'entity'): RegExp {
  return new RegExp(`^${typeFilterLabels[kind]}:`);
}

function typeFilterTrigger(kind: TypeFilterKind = 'entity'): HTMLElement {
  return screen.getByRole('button', { name: typeFilterName(kind) });
}

function typeFilterPanel(kind: TypeFilterKind = 'entity'): HTMLElement {
  return screen.getByRole('group', { name: typeFilterName(kind) });
}

/** Abre el desplegable de tipos y devuelve su panel. */
async function openTypeFilter(
  user: ReturnType<typeof userEvent.setup>,
  kind: TypeFilterKind = 'entity',
): Promise<HTMLElement> {
  await user.click(typeFilterTrigger(kind));

  return typeFilterPanel(kind);
}

function matchList(): HTMLElement {
  return screen.getByRole('list', { name: messages.graph.searchMatches });
}

describe('opciones de tipo del grafo', () => {
  it('deduplica por tipo y ordena por nombre en español', () => {
    expect(
      graphTypeOptions([
        { typeId: 'type-city', typeName: 'Ciudad' },
        { typeId: 'type-tree', typeName: 'Árbol' },
        { typeId: 'type-city', typeName: 'Ciudad' },
        { typeId: 'type-ship', typeName: 'Barco' },
      ]),
    ).toEqual([
      { id: 'type-tree', label: 'Árbol' },
      { id: 'type-ship', label: 'Barco' },
      { id: 'type-city', label: 'Ciudad' },
    ]);
  });

  it('conserva la primera etiqueta de un tipo repetido', () => {
    expect(
      graphTypeOptions([
        { typeId: 'type-character', typeName: 'Personaje' },
        { typeId: 'type-character', typeName: 'Otro nombre' },
      ]),
    ).toEqual([{ id: 'type-character', label: 'Personaje' }]);
  });

  it('sin entradas no hay opciones', () => {
    expect(graphTypeOptions([])).toEqual([]);
  });
});

describe('controles del grafo', () => {
  it('resume «Todos los tipos» y despliega una casilla marcada por tipo', async () => {
    const user = userEvent.setup();
    renderControls({
      entityTypeOptions: entityTypes,
      relationTypeOptions: relationTypes,
    });

    const trigger = typeFilterTrigger();

    expect(trigger).toHaveAccessibleName(
      `${messages.graph.entityTypeFilter}: ${messages.graph.allTypes}`,
    );
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).not.toHaveAttribute('aria-controls');

    const panel = await openTypeFilter(user);

    expect(typeFilterTrigger()).toHaveAttribute('aria-expanded', 'true');
    expect(typeFilterTrigger()).toHaveAttribute('aria-controls', panel.id);
    expect(
      within(panel).getByRole('button', { name: messages.graph.allTypes }),
    ).toBeInTheDocument();
    expect(
      within(panel).getByRole('button', { name: messages.graph.noneTypes }),
    ).toBeInTheDocument();

    for (const name of ['Personaje', 'Ciudad']) {
      expect(within(panel).getByRole('checkbox', { name })).toBeChecked();
    }

    const relationPanel = await openTypeFilter(user, 'relation');

    for (const name of ['Ubicado en', 'Cerca de']) {
      expect(within(relationPanel).getByRole('checkbox', { name })).toBeChecked();
    }
  });

  it('cambiar el tipo de ficha emite los filtros con el id elegido', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      // Sin tipos marcados: marcar uno emite solo ese id y conserva la búsqueda.
      filters: { search: 'mara', entityTypeIds: [] },
      entityTypeOptions: entityTypes,
    });
    const panel = await openTypeFilter(user);

    await user.click(within(panel).getByRole('checkbox', { name: 'Ciudad' }));

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      search: 'mara',
      entityTypeIds: ['type-city'],
    });
  });

  it('«Todos los tipos» quita el filtro de ficha', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { entityTypeIds: ['type-city'] },
      entityTypeOptions: entityTypes,
    });
    const panel = await openTypeFilter(user);

    await user.click(
      within(panel).getByRole('button', { name: messages.graph.allTypes }),
    );

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      entityTypeIds: undefined,
    });
  });

  it('«Ninguno» deja la selección vacía', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({ entityTypeOptions: entityTypes });
    const panel = await openTypeFilter(user);

    await user.click(
      within(panel).getByRole('button', { name: messages.graph.noneTypes }),
    );

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      entityTypeIds: [],
    });
  });

  it('desmarcar el último tipo marcado emite la lista vacía', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { entityTypeIds: ['type-city'] },
      entityTypeOptions: entityTypes,
    });
    const panel = await openTypeFilter(user);

    await user.click(within(panel).getByRole('checkbox', { name: 'Ciudad' }));

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      entityTypeIds: [],
    });
  });

  it('marcar el tipo que completa la selección normaliza a sin filtro', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { entityTypeIds: ['type-city'] },
      entityTypeOptions: entityTypes,
    });
    const panel = await openTypeFilter(user);

    await user.click(within(panel).getByRole('checkbox', { name: 'Personaje' }));

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      entityTypeIds: undefined,
    });
  });

  it('desmarcar un tipo de la selección completa conserva el resto', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({ entityTypeOptions: entityTypes });
    const panel = await openTypeFilter(user);

    await user.click(within(panel).getByRole('checkbox', { name: 'Ciudad' }));

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      entityTypeIds: ['type-character'],
    });
  });

  it('marcar varios tipos actualiza el resumen del botón', async () => {
    const user = userEvent.setup();
    const { onFiltersChange } = renderStatefulControls(
      { entityTypeIds: [] },
      threeEntityTypes,
    );

    await openTypeFilter(user);

    await user.click(screen.getByRole('checkbox', { name: 'Personaje' }));

    expect(typeFilterTrigger()).toHaveAccessibleName(
      `${messages.graph.entityTypeFilter}: Personaje`,
    );

    await user.click(screen.getByRole('checkbox', { name: 'Ciudad' }));

    expect(typeFilterTrigger()).toHaveAccessibleName(
      `${messages.graph.entityTypeFilter}: Personaje, Ciudad`,
    );
    expect(onFiltersChange).toHaveBeenNthCalledWith(1, {
      entityTypeIds: ['type-character'],
    });
    expect(onFiltersChange).toHaveBeenNthCalledWith(2, {
      entityTypeIds: ['type-character', 'type-city'],
    });
  });

  it('con selección parcial el botón no dice «Todos» y cada casilla va según su estado', async () => {
    const user = userEvent.setup();
    renderControls({
      filters: { entityTypeIds: ['type-city'] },
      entityTypeOptions: entityTypes,
    });

    expect(typeFilterTrigger()).toHaveAccessibleName(
      `${messages.graph.entityTypeFilter}: Ciudad`,
    );

    const panel = await openTypeFilter(user);

    expect(
      within(panel).getByRole('checkbox', { name: 'Ciudad' }),
    ).toBeChecked();
    expect(
      within(panel).getByRole('checkbox', { name: 'Personaje' }),
    ).not.toBeChecked();
  });

  it('resume la selección vacía como «Ninguno»', () => {
    renderControls({
      filters: { entityTypeIds: [] },
      entityTypeOptions: entityTypes,
    });

    expect(typeFilterTrigger()).toHaveAccessibleName(
      `${messages.graph.entityTypeFilter}: ${messages.graph.noneTypes}`,
    );
  });

  it('con teclado, ArrowDown abre el panel y el foco entra en él', async () => {
    const user = userEvent.setup();
    renderControls({ entityTypeOptions: entityTypes });

    typeFilterTrigger().focus();
    await user.keyboard('{ArrowDown}');

    const panel = typeFilterPanel();

    expect(panel).toBeInTheDocument();
    expect(
      within(panel).getByRole('button', { name: messages.graph.allTypes }),
    ).toHaveFocus();
  });

  it('con teclado, Enter abre el panel', async () => {
    const user = userEvent.setup();
    renderControls({ entityTypeOptions: entityTypes });

    typeFilterTrigger().focus();
    await user.keyboard('{Enter}');

    expect(typeFilterPanel()).toBeInTheDocument();
  });

  it('con teclado, espacio marca el tipo enfocado', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { entityTypeIds: [] },
      entityTypeOptions: entityTypes,
    });

    typeFilterTrigger().focus();
    await user.keyboard('{ArrowDown}');
    // El foco entra en «Todos los tipos»: dos Tabs llegan a la primera casilla.
    await user.tab();
    await user.tab();
    await user.keyboard(' ');

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      entityTypeIds: ['type-character'],
    });
  });

  it('con teclado, espacio desmarca el tipo enfocado', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({ entityTypeOptions: entityTypes });

    typeFilterTrigger().focus();
    await user.keyboard('{ArrowDown}');
    // El foco entra en «Todos los tipos»: dos Tabs llegan a la primera casilla.
    await user.tab();
    await user.tab();
    await user.keyboard(' ');

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      entityTypeIds: ['type-city'],
    });
  });

  it('con teclado, espacio en «Todos los tipos» quita el filtro', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { entityTypeIds: ['type-city'] },
      entityTypeOptions: entityTypes,
    });

    await openTypeFilter(user);
    await user.keyboard(' ');

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      entityTypeIds: undefined,
    });
  });

  it('Escape cierra el panel y devuelve el foco al botón', async () => {
    const user = userEvent.setup();
    renderControls({ entityTypeOptions: entityTypes });

    await openTypeFilter(user);
    await user.keyboard('{Escape}');

    expect(
      screen.queryByRole('group', { name: typeFilterName() }),
    ).toBeNull();
    expect(typeFilterTrigger()).toHaveFocus();
  });

  it('un clic fuera cierra el panel', async () => {
    const user = userEvent.setup();
    renderControls({ entityTypeOptions: entityTypes });

    await openTypeFilter(user);
    await user.click(screen.getByLabelText(messages.graph.searchLabel));

    expect(
      screen.queryByRole('group', { name: typeFilterName() }),
    ).toBeNull();
  });

  it('al salir del conjunto con Tab el panel se cierra por pérdida de foco', async () => {
    const user = userEvent.setup();
    renderControls({ entityTypeOptions: entityTypes });

    await openTypeFilter(user);
    expect(typeFilterPanel()).toBeInTheDocument();

    // El foco entra en «Todos los tipos»; después van «Ninguno», las dos
    // casillas y, por último, el tipo de relación, ya fuera del desplegable.
    await user.tab();
    await user.tab();
    await user.tab();
    await user.tab();

    expect(
      screen.queryByRole('group', { name: typeFilterName() }),
    ).toBeNull();
  });

  it('cambiar el tipo de relación emite los filtros con el id elegido', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { relationTypeIds: [] },
      relationTypeOptions: relationTypes,
    });
    const panel = await openTypeFilter(user, 'relation');

    await user.click(within(panel).getByRole('checkbox', { name: 'Ubicado en' }));

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      relationTypeIds: ['rel-located'],
    });
  });

  it('marcar varios tipos de relación emite la lista en el orden de las opciones', async () => {
    const user = userEvent.setup();
    const { onFiltersChange } = renderStatefulControls(
      { relationTypeIds: [] },
      entityTypes,
      threeRelationTypes,
    );

    await openTypeFilter(user, 'relation');
    await user.click(screen.getByRole('checkbox', { name: 'Rival de' }));

    expect(typeFilterTrigger('relation')).toHaveAccessibleName(
      `${messages.graph.relationTypeFilter}: Rival de`,
    );

    await user.click(screen.getByRole('checkbox', { name: 'Ubicado en' }));

    expect(typeFilterTrigger('relation')).toHaveAccessibleName(
      `${messages.graph.relationTypeFilter}: Ubicado en, Rival de`,
    );
    expect(onFiltersChange).toHaveBeenNthCalledWith(1, {
      relationTypeIds: ['rel-rival'],
    });
    expect(onFiltersChange).toHaveBeenNthCalledWith(2, {
      relationTypeIds: ['rel-located', 'rel-rival'],
    });
  });

  it('desmarcar hasta ninguno resume «Ninguno» y emite la lista vacía', async () => {
    const user = userEvent.setup();
    const { onFiltersChange } = renderStatefulControls(
      {},
      entityTypes,
      relationTypes,
    );

    await openTypeFilter(user, 'relation');
    await user.click(screen.getByRole('checkbox', { name: 'Ubicado en' }));
    await user.click(screen.getByRole('checkbox', { name: 'Cerca de' }));

    expect(typeFilterTrigger('relation')).toHaveAccessibleName(
      `${messages.graph.relationTypeFilter}: ${messages.graph.noneTypes}`,
    );
    expect(onFiltersChange).toHaveBeenNthCalledWith(1, {
      relationTypeIds: ['rel-near'],
    });
    expect(onFiltersChange).toHaveBeenNthCalledWith(2, {
      relationTypeIds: [],
    });
  });

  it('«Todos los tipos» quita el filtro de relación', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { relationTypeIds: ['rel-located'] },
      relationTypeOptions: relationTypes,
    });
    const panel = await openTypeFilter(user, 'relation');

    await user.click(
      within(panel).getByRole('button', { name: messages.graph.allTypes }),
    );

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      relationTypeIds: undefined,
    });
  });

  it('«Ninguno» deja la selección de relación vacía', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({ relationTypeOptions: relationTypes });
    const panel = await openTypeFilter(user, 'relation');

    await user.click(
      within(panel).getByRole('button', { name: messages.graph.noneTypes }),
    );

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      relationTypeIds: [],
    });
  });

  it('marcar el tipo que completa las relaciones normaliza a sin filtro', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { relationTypeIds: ['rel-located'] },
      relationTypeOptions: relationTypes,
    });
    const panel = await openTypeFilter(user, 'relation');

    await user.click(within(panel).getByRole('checkbox', { name: 'Cerca de' }));

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      relationTypeIds: undefined,
    });
  });

  it('los filtros de ficha y relación conviven sin pisarse', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { entityTypeIds: ['type-city'], relationTypeIds: [] },
      entityTypeOptions: entityTypes,
      relationTypeOptions: relationTypes,
    });

    const entityPanel = await openTypeFilter(user);
    const relationPanel = await openTypeFilter(user, 'relation');

    // Cada desplegable usa ids propios y abrir uno cierra el otro.
    expect(relationPanel.id).not.toBe(entityPanel.id);
    expect(screen.queryByRole('group', { name: typeFilterName() })).toBeNull();

    await user.click(
      within(relationPanel).getByRole('checkbox', { name: 'Cerca de' }),
    );

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      entityTypeIds: ['type-city'],
      relationTypeIds: ['rel-near'],
    });
  });

  it('con teclado, Enter y espacio abren el panel de relación', async () => {
    const user = userEvent.setup();
    renderControls({ relationTypeOptions: relationTypes });

    typeFilterTrigger('relation').focus();
    await user.keyboard('{Enter}');

    expect(typeFilterPanel('relation')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await user.keyboard(' ');

    expect(typeFilterPanel('relation')).toBeInTheDocument();
  });

  it('Escape cierra el panel de relación y devuelve el foco al botón', async () => {
    const user = userEvent.setup();
    renderControls({ relationTypeOptions: relationTypes });

    await openTypeFilter(user, 'relation');
    await user.keyboard('{Escape}');

    expect(
      screen.queryByRole('group', { name: typeFilterName('relation') }),
    ).toBeNull();
    expect(typeFilterTrigger('relation')).toHaveFocus();
  });

  it('un clic fuera cierra el panel de relación', async () => {
    const user = userEvent.setup();
    renderControls({ relationTypeOptions: relationTypes });

    await openTypeFilter(user, 'relation');
    await user.click(screen.getByLabelText(messages.graph.searchLabel));

    expect(
      screen.queryByRole('group', { name: typeFilterName('relation') }),
    ).toBeNull();
  });

  it('la casilla de aislados se marca y se desmarca', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls();
    const checkbox = screen.getByLabelText(messages.graph.hideIsolated);

    expect(checkbox).not.toBeChecked();

    await user.click(checkbox);

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      hideIsolated: true,
    });
  });

  it('desmarcar la casilla de aislados quita el filtro', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({ filters: { hideIsolated: true } });
    const checkbox = screen.getByLabelText(messages.graph.hideIsolated);

    expect(checkbox).toBeChecked();

    await user.click(checkbox);

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      hideIsolated: undefined,
    });
  });

  it('escribir en la búsqueda emite el término', () => {
    const callbacks = renderControls();

    fireEvent.change(screen.getByLabelText(messages.graph.searchLabel), {
      target: { value: 'mara' },
    });

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({ search: 'mara' });
  });

  it('vaciar la búsqueda quita el filtro', () => {
    const callbacks = renderControls({ filters: { search: 'mara' } });

    fireEvent.change(screen.getByLabelText(messages.graph.searchLabel), {
      target: { value: '' },
    });

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      search: undefined,
    });
  });

  it('un texto solo de espacios no abre la lista de coincidencias', () => {
    renderControls({
      filters: { search: '   ' },
      searchMatches: [makeNode('entity-mara', 'Mara Viento')],
    });

    expect(
      screen.queryByRole('list', { name: messages.graph.searchMatches }),
    ).toBeNull();
  });

  it('pulsar una coincidencia fija el nodo para centrarlo', () => {
    const match = makeNode('entity-mara', 'Mara Viento');
    const callbacks = renderControls({
      filters: { search: 'mara' },
      searchMatches: [match],
    });
    const button = within(matchList()).getByRole('button', {
      name: /Mara Viento/,
    });

    expect(button).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(button);

    expect(callbacks.onFocusNode).toHaveBeenCalledWith('entity-mara');
  });

  it('pulsar la coincidencia ya fijada la suelta', () => {
    const match = makeNode('entity-mara', 'Mara Viento');
    const callbacks = renderControls({
      filters: { search: 'mara' },
      searchMatches: [match],
      focusNodeId: 'entity-mara',
    });
    const button = within(matchList()).getByRole('button', {
      name: /Mara Viento/,
    });

    expect(button).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(button);

    expect(callbacks.onFocusNode).toHaveBeenCalledWith(null);
  });

  it('sin coincidencias muestra el estado en lugar de la lista', () => {
    renderControls({ filters: { search: 'zzz' } });

    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      messages.graph.searchNoMatches,
    );
  });

  it('restablecer posiciones está deshabilitado sin nodos fijados', () => {
    renderControls({ pinnedCount: 0 });

    expect(
      screen.getByRole('button', { name: messages.graph.resetPinned }),
    ).toBeDisabled();
  });

  it('restablecer posiciones se habilita con fijados y avisa al pulsarlo', () => {
    const callbacks = renderControls({ pinnedCount: 2 });
    const reset = screen.getByRole('button', {
      name: messages.graph.resetPinned,
    });

    expect(reset).toBeEnabled();

    fireEvent.click(reset);

    expect(callbacks.onResetPinned).toHaveBeenCalledTimes(1);
  });

  it('el grupo tiene nombre y cada control su etiqueta asociada', () => {
    renderControls();

    expect(
      screen.getByRole('group', { name: messages.graph.controlsGroup }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('group', { name: messages.graph.entityTypeFilter }),
    ).toBeInTheDocument();
    expect(typeFilterTrigger()).toHaveAccessibleName(
      `${messages.graph.entityTypeFilter}: ${messages.graph.allTypes}`,
    );
    expect(
      screen.getByRole('group', { name: messages.graph.relationTypeFilter }),
    ).toBeInTheDocument();
    expect(typeFilterTrigger('relation')).toHaveAccessibleName(
      `${messages.graph.relationTypeFilter}: ${messages.graph.allTypes}`,
    );

    for (const label of [
      messages.graph.hideIsolated,
      messages.graph.searchLabel,
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });

  it('la lista de coincidencias se anuncia con su etiqueta', () => {
    renderControls({
      filters: { search: 'mara' },
      searchMatches: [makeNode('entity-mara', 'Mara Viento')],
    });

    expect(matchList()).toBeInTheDocument();
    expect(screen.getByText(messages.graph.searchMatches)).toBeInTheDocument();
  });
});

describe('presentación de los controles', () => {
  it('por defecto se pinta en el flujo, sin la clase flotante', () => {
    renderControls();

    const group = screen.getByRole('group', {
      name: messages.graph.controlsGroup,
    });

    expect(group).toHaveClass('wc-graph-controls');
    expect(group).not.toHaveClass('wc-graph-controls--floating');
  });

  it('con variant="floating" añade la clase flotante sin duplicar el grupo', () => {
    renderControls({ variant: 'floating' });

    const groups = screen.getAllByRole('group', {
      name: messages.graph.controlsGroup,
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveClass('wc-graph-controls');
    expect(groups[0]).toHaveClass('wc-graph-controls--floating');
  });

  it('la variante flotante conserva el contenido y la semántica', () => {
    renderControls({ variant: 'floating' });

    const group = screen.getByRole('group', {
      name: messages.graph.controlsGroup,
    });

    expect(
      within(group).getByLabelText(messages.graph.searchLabel),
    ).toBeInTheDocument();
    expect(
      within(group).getByRole('group', {
        name: messages.graph.entityTypeFilter,
      }),
    ).toBeInTheDocument();
    expect(typeFilterTrigger()).toBeInTheDocument();
    expect(
      within(group).getByRole('group', {
        name: messages.graph.relationTypeFilter,
      }),
    ).toBeInTheDocument();
    expect(typeFilterTrigger('relation')).toBeInTheDocument();
    expect(
      within(group).getByLabelText(messages.graph.hideIsolated),
    ).toBeInTheDocument();
    expect(
      within(group).getByRole('button', { name: messages.graph.resetPinned }),
    ).toBeInTheDocument();
  });
});
