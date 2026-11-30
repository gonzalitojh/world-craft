import type { ComponentProps } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { describe, expect, it, vi } from 'vitest';

import { MapEditorProperties } from '@/renderer/components/maps/map-editor-properties';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import type { MapFeatureSelection } from '@/renderer/maps/editor/selection';
import type { MapDocument, MapFeature, MapLayer } from '@/shared/maps/document';
import { createDefaultMapLayerStyle } from '@/shared/maps/kinds';
import { createDefaultMapStyle } from '@/shared/maps/style';

const copy = messages.maps.editor.properties;
const labelCopy = messages.maps.editor.label;
const coordinatesCopy = messages.maps.editor.coordinates;
const featuresCopy = messages.maps.editor.features;
const styleCopy = messages.maps.editor.style;

function makeLayer(overrides: Partial<MapLayer> = {}): MapLayer {
  return {
    id: 'regions',
    name: 'Regiones',
    kind: 'region',
    visible: true,
    locked: false,
    style: createDefaultMapLayerStyle(),
    ...overrides,
  };
}

const REGIONS = makeLayer();
const PLACES = makeLayer({ id: 'places', name: 'Lugares', kind: 'point' });

const REGION_FEATURE: MapFeature = {
  id: 'r1',
  layerId: 'regions',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 0],
      ],
    ],
  },
  properties: {},
};

const SECOND_REGION_FEATURE: MapFeature = {
  ...REGION_FEATURE,
  id: 'r2',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [4, 4],
        [6, 4],
        [6, 6],
        [4, 4],
      ],
    ],
  },
};

const POINT_FEATURE: MapFeature = {
  id: 'p1',
  layerId: 'places',
  geometry: { type: 'Point', coordinates: [-3.70379, 40.41678] },
  properties: {},
};

function makeDocument(
  features: readonly MapFeature[] = [REGION_FEATURE],
): MapDocument {
  return {
    format: 'world-craft-map',
    version: 3,
    layers: [REGIONS, PLACES],
    features,
  };
}

const REGION_SELECTION: MapFeatureSelection = {
  featureId: 'r1',
  layerId: 'regions',
  layerName: 'Regiones',
  layerKind: 'region',
  geometry: REGION_FEATURE.geometry,
  geometryKind: 'Polygon',
  visible: true,
  locked: false,
  readOnly: false,
  hasHoles: false,
};

const POINT_SELECTION: MapFeatureSelection = {
  featureId: 'p1',
  layerId: 'places',
  layerName: 'Lugares',
  layerKind: 'point',
  geometry: POINT_FEATURE.geometry,
  geometryKind: 'Point',
  visible: true,
  locked: false,
  readOnly: false,
  hasHoles: false,
};

function renderProperties(
  overrides: Partial<ComponentProps<typeof MapEditorProperties>> = {},
) {
  const selection = overrides.selection ?? null;

  return render(
    <I18nProvider locale="es">
      <MapEditorProperties
        open
        onToggle={vi.fn()}
        document={makeDocument()}
        activeLayer={REGIONS}
        selection={selection}
        selectionIds={selection === null ? [] : [selection.featureId]}
        selectionCount={selection === null ? 0 : 1}
        labelsVisible
        labelCount={0}
        style={createDefaultMapStyle()}
        onSelectFeatures={vi.fn()}
        onToggleFeature={vi.fn()}
        onSetLabel={vi.fn()}
        onSetCoordinates={vi.fn()}
        onShowLabels={vi.fn()}
        onShowLayer={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onDeselect={vi.fn()}
        onUnlockLayer={vi.fn()}
        onStyle={vi.fn()}
        onResetStyle={vi.fn()}
        {...overrides}
      />
    </I18nProvider>,
  );
}

describe('propiedades: lista y vacío', () => {
  it('sin selección muestra la lista y el vacío con el estilo de la capa', () => {
    renderProperties();

    expect(
      screen.getByRole('listbox', { name: featuresCopy.listLabel('Regiones') }),
    ).toBeInTheDocument();
    expect(screen.getByText(copy.emptyTitle)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        name: messages.maps.editor.style.title,
      }),
    ).toBeInTheDocument();
  });

  it('una capa sin elementos muestra el vacío de la lista', () => {
    renderProperties({ document: makeDocument([]) });

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByText(featuresCopy.empty)).toBeInTheDocument();
    expect(screen.getByText(featuresCopy.emptyHint)).toBeInTheDocument();
  });

  it('selecciona desde la lista y deja el foco en ella', async () => {
    const user = userEvent.setup();
    const onSelectFeatures = vi.fn();

    renderProperties({
      document: makeDocument([REGION_FEATURE, SECOND_REGION_FEATURE]),
      onSelectFeatures,
    });

    const listbox = screen.getByRole('listbox', {
      name: featuresCopy.listLabel('Regiones'),
    });

    await user.click(
      screen.getByRole('option', {
        name: `${copy.type.polygon} 2, sin etiqueta`,
      }),
    );

    expect(onSelectFeatures).toHaveBeenCalledWith(['r2']);
    expect(listbox).toHaveFocus();
    expect(listbox).toHaveAttribute('data-active-feature-id', 'r2');
  });
});

describe('propiedades: etiqueta', () => {
  it('crea una etiqueta normalizando el texto con Ctrl+Intro', async () => {
    const user = userEvent.setup();
    const onSetLabel = vi.fn();

    renderProperties({
      activeLayer: PLACES,
      selection: POINT_SELECTION,
      onSetLabel,
    });

    const textarea = screen.getByLabelText(labelCopy.textLabel);
    await user.type(textarea, '  Cabo   Norte  ');
    await user.keyboard('{Control>}{Enter}{/Control}');

    expect(onSetLabel).toHaveBeenCalledWith('p1', {
      text: 'Cabo Norte',
      size: 18,
      color: null,
      halo: true,
    });
  });

  it('confirma el texto al salir del campo', async () => {
    const user = userEvent.setup();
    const onSetLabel = vi.fn();

    renderProperties({
      activeLayer: PLACES,
      selection: POINT_SELECTION,
      onSetLabel,
    });

    const textarea = screen.getByLabelText(labelCopy.textLabel);
    fireEvent.change(textarea, { target: { value: 'Faro' } });
    textarea.focus();
    await user.tab();

    expect(onSetLabel).toHaveBeenCalledWith('p1', {
      text: 'Faro',
      size: 18,
      color: null,
      halo: true,
    });
  });

  it('no guarda un texto vacío y muestra el error', async () => {
    const user = userEvent.setup();
    const onSetLabel = vi.fn();

    renderProperties({
      activeLayer: PLACES,
      selection: POINT_SELECTION,
      onSetLabel,
    });

    const textarea = screen.getByLabelText(labelCopy.textLabel);
    await user.type(textarea, '   ');
    await user.keyboard('{Control>}{Enter}{/Control}');

    expect(onSetLabel).not.toHaveBeenCalled();
    expect(screen.getByText(labelCopy.textRequired)).toBeInTheDocument();
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
  });

  it('edita tamaño, color y halo de una etiqueta existente', async () => {
    const user = userEvent.setup();
    const onSetLabel = vi.fn();
    const labelledPoint: MapFeature = {
      ...POINT_FEATURE,
      label: { text: 'Cabo', size: 18, color: null, halo: true },
    };

    renderProperties({
      document: makeDocument([labelledPoint]),
      activeLayer: PLACES,
      selection: POINT_SELECTION,
      onSetLabel,
    });

    expect(screen.getByLabelText(labelCopy.textLabel)).toHaveValue('Cabo');

    const size = screen.getByLabelText(labelCopy.sizeLabel);
    fireEvent.change(size, { target: { value: '24' } });
    fireEvent.pointerUp(size);
    expect(onSetLabel).toHaveBeenLastCalledWith('p1', {
      text: 'Cabo',
      size: 24,
      color: null,
      halo: true,
    });

    await user.selectOptions(
      screen.getByLabelText(labelCopy.colorLabel),
      'ochre',
    );
    expect(onSetLabel).toHaveBeenLastCalledWith('p1', {
      text: 'Cabo',
      size: 18,
      color: 'ochre',
      halo: true,
    });

    await user.click(screen.getByLabelText(labelCopy.haloLabel));
    expect(onSetLabel).toHaveBeenLastCalledWith('p1', {
      text: 'Cabo',
      size: 18,
      color: 'ochre',
      halo: false,
    });

    await user.click(screen.getByRole('button', { name: labelCopy.remove }));
    expect(onSetLabel).toHaveBeenLastCalledWith('p1', null);
  });

  it('deshabilita el texto al llegar al máximo de 500 etiquetas', () => {
    renderProperties({
      activeLayer: PLACES,
      selection: POINT_SELECTION,
      labelCount: 500,
    });

    expect(screen.getByLabelText(labelCopy.textLabel)).toBeDisabled();
    expect(screen.getByText(labelCopy.limit('500'))).toBeInTheDocument();
  });

  it('avisa de etiquetas ocultas y permite mostrarlas', async () => {
    const user = userEvent.setup();
    const onShowLabels = vi.fn();

    renderProperties({
      activeLayer: PLACES,
      selection: POINT_SELECTION,
      labelsVisible: false,
      onShowLabels,
    });

    expect(screen.getByText(labelCopy.hiddenNotice)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: labelCopy.show }));
    expect(onShowLabels).toHaveBeenCalledTimes(1);
  });

  it('en una capa bloqueada deja la etiqueta en solo lectura', () => {
    const lockedSelection: MapFeatureSelection = {
      ...POINT_SELECTION,
      locked: true,
      readOnly: true,
    };

    renderProperties({
      document: makeDocument([POINT_FEATURE]),
      activeLayer: { ...PLACES, locked: true },
      selection: lockedSelection,
    });

    expect(screen.getByText(copy.readOnlyNotice)).toBeInTheDocument();
    expect(screen.getByLabelText(labelCopy.textLabel)).toHaveAttribute(
      'readonly',
    );
    expect(screen.getByLabelText(labelCopy.sizeLabel)).toBeDisabled();
    expect(screen.getByRole('button', { name: copy.duplicate })).toBeDisabled();
    expect(screen.getByRole('button', { name: copy.remove })).toBeDisabled();
    expect(screen.getByLabelText(coordinatesCopy.longitude)).toHaveAttribute(
      'readonly',
    );
    expect(screen.getByLabelText(styleCopy.fillLabel)).toBeDisabled();
    expect(screen.getByLabelText(styleCopy.strokeLabel)).toBeDisabled();
    expect(
      screen.getByRole('option', {
        name: `${copy.type.point} 1, sin etiqueta`,
      }),
    ).not.toHaveAttribute('aria-disabled');
  });
});

describe('propiedades: coordenadas', () => {
  it('aplica longitud y latitud con Intro', async () => {
    const user = userEvent.setup();
    const onSetCoordinates = vi.fn();

    renderProperties({
      activeLayer: PLACES,
      selection: POINT_SELECTION,
      onSetCoordinates,
    });

    const longitude = screen.getByLabelText(coordinatesCopy.longitude);
    expect(longitude).toHaveValue('-3,7037900');

    await user.clear(longitude);
    await user.type(longitude, '-4,5');
    await user.keyboard('{Enter}');

    expect(onSetCoordinates).toHaveBeenCalledWith('p1', [-4.5, 40.41678]);
  });

  it('rechaza una longitud fuera de rango con error asociado', async () => {
    const user = userEvent.setup();
    const onSetCoordinates = vi.fn();

    renderProperties({
      activeLayer: PLACES,
      selection: POINT_SELECTION,
      onSetCoordinates,
    });

    const longitude = screen.getByLabelText(coordinatesCopy.longitude);
    await user.clear(longitude);
    await user.type(longitude, '200');
    await user.keyboard('{Enter}');

    expect(onSetCoordinates).not.toHaveBeenCalled();
    expect(screen.getByText(coordinatesCopy.invalidLongitude)).toBeVisible();
    expect(longitude).toHaveAttribute('aria-invalid', 'true');
  });

  it('Esc revierte las coordenadas de entrada', () => {
    renderProperties({
      activeLayer: PLACES,
      selection: POINT_SELECTION,
    });

    const longitude = screen.getByLabelText(coordinatesCopy.longitude);
    fireEvent.change(longitude, { target: { value: '-4' } });
    fireEvent.keyDown(longitude, { key: 'Escape' });

    expect(longitude).toHaveValue('-3,7037900');
  });

  it('no ofrece campos de coordenadas para líneas y polígonos', () => {
    renderProperties({ selection: REGION_SELECTION });

    expect(
      screen.queryByLabelText(coordinatesCopy.longitude),
    ).not.toBeInTheDocument();
    expect(screen.getByText(coordinatesCopy.nonPoint)).toBeInTheDocument();
  });

  it('avisa de que un polígono con agujeros es solo lectura', () => {
    const holesSelection: MapFeatureSelection = {
      ...REGION_SELECTION,
      readOnly: true,
      hasHoles: true,
    };

    renderProperties({ selection: holesSelection });

    expect(screen.getByText(copy.holesNotice)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: copy.duplicate })).toBeEnabled();
  });
});

describe('propiedades: multiselección', () => {
  it('resume la selección, nombra la primaria y actúa en lote', async () => {
    const user = userEvent.setup();
    const onDuplicate = vi.fn();
    const onDelete = vi.fn();

    renderProperties({
      document: makeDocument([REGION_FEATURE, SECOND_REGION_FEATURE]),
      selection: REGION_SELECTION,
      selectionIds: ['r1', 'r2'],
      selectionCount: 2,
      onDuplicate,
      onDelete,
    });

    expect(screen.getByText('2 elementos seleccionados')).toBeInTheDocument();
    expect(
      screen.getByText(copy.principalLine('Polígono 1')),
    ).toBeInTheDocument();
    expect(screen.getByText(featuresCopy.multiHint)).toBeInTheDocument();
    expect(screen.queryByText(labelCopy.title)).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Duplicar 2 elementos' }),
    );
    expect(onDuplicate).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: 'Borrar 2 elementos' }),
    );
    expect(onDelete).toHaveBeenCalledTimes(1);

    expect(
      screen.getByRole('button', { name: copy.deselectAll }),
    ).toBeInTheDocument();
  });

  it('Esc en la lista usa la deselección de la lista, no la del panel', async () => {
    const onDeselect = vi.fn();
    const onDeselectFromList = vi.fn();

    renderProperties({
      selection: REGION_SELECTION,
      onDeselect,
      onDeselectFromList,
    });

    const list = screen.getByRole('listbox', {
      name: featuresCopy.listLabel('Regiones'),
    });

    list.focus();
    fireEvent.keyDown(list, { key: 'Escape' });

    expect(onDeselectFromList).toHaveBeenCalledTimes(1);
    expect(onDeselect).not.toHaveBeenCalled();
  });
});

describe('propiedades: accesibilidad', () => {
  it('no tiene violaciones críticas con una etiqueta seleccionada', async () => {
    const { container } = renderProperties({
      activeLayer: PLACES,
      selection: POINT_SELECTION,
    });

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking).toEqual([]);
    expect(
      within(container).getByRole('region', { name: copy.title }),
    ).toBeInTheDocument();
  });
});
