import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { describe, expect, it, vi } from 'vitest';

import { MapFeatureList } from '@/renderer/components/maps/map-feature-list';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import type { MapFeature } from '@/shared/maps/document';

const copy = messages.maps.editor.features;

function makePoints(count: number): MapFeature[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index + 1}`,
    layerId: 'places',
    geometry: { type: 'Point', coordinates: [index, 0] },
    properties: {},
  }));
}

interface HarnessProps {
  readonly features: readonly MapFeature[];
  readonly layerVisible?: boolean;
  readonly initialSelection?: readonly string[];
  readonly onSelect?: (featureId: string) => void;
  readonly onToggle?: (featureId: string) => void;
  readonly onDeselect?: () => void;
  readonly onShowLayer?: () => void;
}

function Harness({
  features,
  layerVisible = true,
  initialSelection = [],
  onSelect,
  onToggle,
  onDeselect,
  onShowLayer,
}: HarnessProps) {
  const [selectionIds, setSelectionIds] =
    useState<readonly string[]>(initialSelection);

  return (
    <MapFeatureList
      layerName="Lugares"
      layerVisible={layerVisible}
      features={features}
      selectionIds={selectionIds}
      primaryId={selectionIds[selectionIds.length - 1] ?? null}
      onSelect={(featureId) => {
        setSelectionIds([featureId]);
        onSelect?.(featureId);
      }}
      onToggle={(featureId) => {
        setSelectionIds((current) =>
          current.includes(featureId)
            ? current.filter((entry) => entry !== featureId)
            : [...current, featureId],
        );
        onToggle?.(featureId);
      }}
      onDeselect={() => {
        setSelectionIds([]);
        onDeselect?.();
      }}
      onShowLayer={onShowLayer ?? vi.fn()}
    />
  );
}

function renderList(props: HarnessProps = { features: makePoints(3) }) {
  return render(
    <I18nProvider locale="es">
      <Harness {...props} />
    </I18nProvider>,
  );
}

describe('lista de elementos de la capa activa', () => {
  it('muestra una ventana de 20 filas con posición real y resumen', () => {
    renderList({ features: makePoints(128) });

    const listbox = screen.getByRole('listbox', {
      name: copy.listLabel('Lugares'),
    });

    expect(listbox).toHaveAttribute('aria-multiselectable', 'true');
    expect(listbox).toHaveAttribute('data-feature-list', 'true');
    expect(listbox).toHaveAttribute('data-active-feature-id', 'p1');
    expect(screen.getAllByRole('option')).toHaveLength(20);
    expect(
      screen.getByText(copy.showing('1', '20', '128')),
    ).toBeInTheDocument();

    const first = within(listbox).getAllByRole('option')[0]!;
    expect(first).toHaveAttribute('aria-setsize', '128');
    expect(first).toHaveAttribute('aria-posinset', '1');
  });

  it('recorre con teclado sin cambiar la selección y salta con Inicio/Fin', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    renderList({ features: makePoints(128), onSelect });

    const listbox = screen.getByRole('listbox', {
      name: copy.listLabel('Lugares'),
    });

    await user.click(listbox);
    await user.keyboard('{ArrowDown}');

    expect(listbox).toHaveAttribute('data-active-feature-id', 'p2');
    expect(onSelect).not.toHaveBeenCalled();

    await user.keyboard('{End}');

    expect(listbox).toHaveAttribute('data-active-feature-id', 'p128');
    expect(
      screen.getByText(copy.showing('109', '128', '128')),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: new RegExp('128') }),
    ).toHaveAttribute('aria-posinset', '128');
  });

  it('selecciona con Intro, añade/quita con Shift+Espacio y deselecciona con Esc', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onToggle = vi.fn();

    renderList({ features: makePoints(3), onSelect, onToggle });

    const listbox = screen.getByRole('listbox', {
      name: copy.listLabel('Lugares'),
    });

    await user.click(listbox);
    await user.keyboard('{ArrowDown}{Enter}');

    expect(onSelect).toHaveBeenCalledWith('p2');
    expect(
      screen.getByRole('option', { name: 'Punto 2, sin etiqueta' }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByRole('option', { name: 'Punto 2, sin etiqueta' }),
    ).toHaveAttribute('data-primary', 'true');

    fireEvent.keyDown(listbox, { key: ' ', shiftKey: true });
    expect(onToggle).toHaveBeenCalledWith('p2');
    expect(
      screen.getByRole('option', { name: 'Punto 2, sin etiqueta' }),
    ).toHaveAttribute('aria-selected', 'false');

    fireEvent.keyDown(listbox, { key: 'Escape' });
    expect(
      screen.getByRole('option', { name: 'Punto 1, sin etiqueta' }),
    ).toHaveAttribute('aria-selected', 'false');
  });

  it('selecciona con clic y añade con Shift+clic sin sacar el foco de la lista', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onToggle = vi.fn();

    renderList({ features: makePoints(3), onSelect, onToggle });

    const listbox = screen.getByRole('listbox', {
      name: copy.listLabel('Lugares'),
    });
    const second = screen.getByRole('option', {
      name: 'Punto 2, sin etiqueta',
    });

    await user.click(second);

    expect(onSelect).toHaveBeenCalledWith('p2');
    expect(listbox).toHaveFocus();

    fireEvent.click(second, { shiftKey: true });
    expect(onToggle).toHaveBeenCalledWith('p2');
  });

  it('usa la etiqueta en el nombre visible y accesible', () => {
    const features: MapFeature[] = makePoints(2);
    features[1] = {
      ...features[1]!,
      label: { text: 'Cabo Norte', size: 18, color: null, halo: true },
    };

    renderList({ features });

    const option = screen.getByRole('option', {
      name: 'Punto 2, «Cabo Norte», con etiqueta',
    });

    expect(option).toHaveTextContent('Cabo Norte');
  });

  it('marca los polígonos con agujeros como solo lectura', () => {
    const features: MapFeature[] = [
      {
        id: 'r1',
        layerId: 'regions',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [4, 0],
              [4, 4],
              [0, 0],
            ],
            [
              [1, 1],
              [2, 1],
              [2, 2],
              [1, 1],
            ],
          ],
        },
        properties: {},
      },
    ];

    renderList({ features });

    const option = screen.getByRole('option', {
      name: /Polígono 1, sin etiqueta\. Solo lectura\./,
    });

    expect(option).toHaveAttribute('data-readonly', 'true');
  });

  it('muestra el vacío sin inventar filas', () => {
    renderList({ features: [] });

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByText(copy.empty)).toBeInTheDocument();
    expect(screen.getByText(copy.emptyHint)).toBeInTheDocument();
    expect(screen.getByText(copy.none)).toBeInTheDocument();
  });

  it('avisa de la capa oculta y no permite seleccionar', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    renderList({ features: makePoints(3), layerVisible: false, onSelect });

    expect(screen.getByText(copy.hidden('Lugares'))).toBeInTheDocument();

    const listbox = screen.getByRole('listbox', {
      name: copy.listLabel('Lugares'),
    });

    await user.click(listbox);
    await user.keyboard('{Enter}');

    expect(onSelect).not.toHaveBeenCalled();
    expect(
      screen.getByRole('option', { name: 'Punto 1, sin etiqueta' }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('no tiene violaciones críticas de axe', async () => {
    const { container } = renderList({ features: makePoints(25) });

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking).toEqual([]);
  });
});
