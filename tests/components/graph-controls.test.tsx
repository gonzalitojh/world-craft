import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  GraphControls,
  type GraphControlsProps,
} from '@/renderer/graph/graph-controls';
import {
  graphTypeOptions,
  type GraphFilterOption,
  type GraphNode,
} from '@/renderer/graph/graph-model';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';

const entityTypes: readonly GraphFilterOption[] = [
  { id: 'type-character', label: 'Personaje' },
  { id: 'type-city', label: 'Ciudad' },
];
const relationTypes: readonly GraphFilterOption[] = [
  { id: 'rel-located', label: 'Ubicado en' },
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
  it('pinta «Todos los tipos» y una opción por tipo disponible', () => {
    renderControls({
      entityTypeOptions: entityTypes,
      relationTypeOptions: relationTypes,
    });

    const optionTexts = (select: HTMLElement): readonly (string | null)[] =>
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent);

    expect(
      optionTexts(screen.getByLabelText(messages.graph.entityTypeFilter)),
    ).toEqual([messages.graph.allTypes, 'Personaje', 'Ciudad']);
    expect(
      optionTexts(screen.getByLabelText(messages.graph.relationTypeFilter)),
    ).toEqual([messages.graph.allTypes, 'Ubicado en']);
  });

  it('cambiar el tipo de ficha emite los filtros con el id elegido', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { search: 'mara' },
      entityTypeOptions: entityTypes,
    });

    await user.selectOptions(
      screen.getByLabelText(messages.graph.entityTypeFilter),
      'type-city',
    );

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      search: 'mara',
      entityTypeIds: ['type-city'],
    });
  });

  it('volver a «Todos los tipos» quita el filtro de ficha', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({
      filters: { entityTypeIds: ['type-city'] },
      entityTypeOptions: entityTypes,
    });

    await user.selectOptions(
      screen.getByLabelText(messages.graph.entityTypeFilter),
      '',
    );

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      entityTypeIds: undefined,
    });
  });

  it('cambiar el tipo de relación emite los filtros con el id elegido', async () => {
    const user = userEvent.setup();
    const callbacks = renderControls({ relationTypeOptions: relationTypes });

    await user.selectOptions(
      screen.getByLabelText(messages.graph.relationTypeFilter),
      'rel-located',
    );

    expect(callbacks.onFiltersChange).toHaveBeenCalledWith({
      relationTypeIds: ['rel-located'],
    });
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

    for (const label of [
      messages.graph.entityTypeFilter,
      messages.graph.relationTypeFilter,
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
