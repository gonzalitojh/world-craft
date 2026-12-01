import { createRef, type ComponentProps, type ReactElement } from 'react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { MapEditorExitDialog } from '@/renderer/components/maps/map-editor-exit-dialog';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import { buildLegendEntries } from '@/renderer/maps/editor/legend';
import { MapEditorView } from '@/renderer/pages/map-editor-view';
import type {
  MapEditorActions,
  MapEditorState,
} from '@/renderer/hooks/use-map-editor';
import type { MapFeatureSelection } from '@/renderer/maps/editor/selection';
import type { MapDetail } from '@/shared/contracts/maps';
import type { MapDocument, MapLayer } from '@/shared/maps/document';
import { createDefaultMapLayerStyle } from '@/shared/maps/kinds';
import { createDefaultMapStyle } from '@/shared/maps/style';

const BASE_TIME = 1_760_000_000_000;

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});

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

const DEFAULT_LAYERS: readonly MapLayer[] = [
  makeLayer(),
  makeLayer({ id: 'paths', name: 'Caminos', kind: 'path' }),
  makeLayer({ id: 'places', name: 'Lugares', kind: 'point' }),
];

const DEFAULT_DOCUMENT: MapDocument = {
  format: 'world-craft-map',
  version: 3,
  layers: DEFAULT_LAYERS,
  features: [
    {
      id: 'p1',
      layerId: 'places',
      geometry: { type: 'Point', coordinates: [-3.70379, 40.41678] },
      properties: {},
    },
    {
      id: 'l1',
      layerId: 'paths',
      geometry: {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
          [2, 2],
        ],
      },
      properties: {},
    },
    {
      id: 'r1',
      layerId: 'regions',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
      properties: {},
    },
  ],
};

function makeDetail(overrides: Partial<MapDetail> = {}): MapDetail {
  return {
    id: 'map-1',
    worldId: 'world-1',
    name: 'Costa norte',
    description: null,
    layerCount: 3,
    featureCount: 3,
    thumbnailAssetId: null,
    revision: 1,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    document: DEFAULT_DOCUMENT,
    documentError: null,
    style: createDefaultMapStyle(),
    bounds: null,
    ...overrides,
  };
}

function makeState(overrides: Partial<MapEditorState> = {}): MapEditorState {
  const selection = overrides.selection ?? null;

  return {
    status: 'ready',
    document: DEFAULT_DOCUMENT,
    activeLayerId: 'regions',
    tool: 'select',
    selection,
    selectionIds:
      overrides.selectionIds ??
      (selection === null ? [] : [selection.featureId]),
    selectionCount: overrides.selectionCount ?? (selection === null ? 0 : 1),
    save: {
      state: 'idle',
      revision: 1,
      dirty: false,
      lastSavedAt: null,
      attempts: 0,
    },
    canUndo: false,
    canRedo: false,
    zoom: 3,
    bounds: null,
    announcement: '',
    alert: '',
    draftVertices: 0,
    labels: [],
    labelCount: 0,
    labelsVisible: true,
    snapEnabled: true,
    snapIndicator: null,
    alignmentGuides: [],
    measure: {
      active: false,
      mode: 'distance',
      points: [],
      distanceMeters: 0,
      areaM2: 0,
      perimeterMeters: 0,
      finished: false,
    },
    backgroundStatus: 'none',
    background: null,
    backgroundDataUrl: null,
    exportStatus: 'idle',
    exportError: null,
    importStatus: 'idle',
    importError: null,
    thumbnailStatus: 'idle',
    conflictRevision: null,
    ...overrides,
  };
}

function makeActions(
  overrides: Partial<MapEditorActions> = {},
): MapEditorActions {
  const layer = DEFAULT_LAYERS[0]!;

  return {
    setTool: vi.fn(),
    setActiveLayer: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    saveNow: vi.fn(async () => {}),
    retrySave: vi.fn(async () => {}),
    duplicateSelected: vi.fn(),
    deleteSelected: vi.fn(),
    deselect: vi.fn(),
    toggleFeatureInSelection: vi.fn(),
    selectFeatures: vi.fn(),
    selectNextFeature: vi.fn(),
    nudgeSelection: vi.fn(),
    setLabelsVisible: vi.fn(),
    setFeatureLabel: vi.fn(),
    setFeatureCoordinates: vi.fn(),
    toggleSnap: vi.fn(),
    setSnapEnabled: vi.fn(),
    clearMeasure: vi.fn(),
    finishMeasure: vi.fn(),
    setMeasureMode: vi.fn(),
    createLayer: vi.fn<MapEditorActions['createLayer']>(() => ({
      ok: true,
      value: layer,
    })),
    renameLayer: vi.fn<MapEditorActions['renameLayer']>(() => ({
      ok: true,
      value: layer,
    })),
    deleteLayer: vi.fn<MapEditorActions['deleteLayer']>(() => ({
      ok: true,
      value: undefined,
    })),
    moveLayer: vi.fn(),
    setLayerVisible: vi.fn(),
    setLayerLocked: vi.fn(),
    setLayerStyle: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    fit: vi.fn(),
    exportMap: vi.fn(async () => 'saved' as const),
    importGeoJson: vi.fn(async () => {}),
    reloadAfterConflict: vi.fn(async () => {}),
    discardChanges: vi.fn(async () => {}),
    saveAsCopy: vi.fn(async () => {}),
    captureThumbnail: vi.fn(),
    retry: vi.fn(),
    ...overrides,
  };
}

const pointSelection: MapFeatureSelection = {
  featureId: 'p1',
  layerId: 'places',
  layerName: 'Lugares',
  layerKind: 'point',
  geometry: { type: 'Point', coordinates: [-3.70379, 40.41678] },
  geometryKind: 'Point',
  visible: true,
  locked: false,
  readOnly: false,
  hasHoles: false,
};

function renderWithI18n(ui: ReactElement) {
  return render(<I18nProvider locale="es">{ui}</I18nProvider>);
}

function renderView(
  overrides: Partial<ComponentProps<typeof MapEditorView>> = {},
) {
  const containerRef = createRef<HTMLDivElement>();
  const state = overrides.state ?? makeState();
  const actions = overrides.actions ?? makeActions();

  return renderWithI18n(
    <MapEditorView
      status="ready"
      detail={makeDetail()}
      state={state}
      actions={actions}
      containerRef={containerRef}
      onBack={vi.fn()}
      onRetryLoad={vi.fn()}
      onRetryEngine={vi.fn()}
      {...overrides}
    />,
  );
}

function root(container: HTMLElement): HTMLElement {
  const element = container.querySelector<HTMLElement>('.wc-map-editor');

  if (element === null) {
    throw new Error('No se encontró la raíz del editor.');
  }

  return element;
}

describe('editor de mapas: estados de pantalla', () => {
  it('muestra la carga sin texto técnico', () => {
    const { container } = renderView({
      status: 'loading',
      detail: null,
      state: makeState({ status: 'loading', document: null }),
    });

    expect(root(container)).toHaveAttribute('data-editor-status', 'loading');
    expect(
      screen.getAllByText(messages.maps.editor.canvas.loading).length,
    ).toBeGreaterThan(0);
  });

  it('muestra el error de carga y reintenta', async () => {
    const user = userEvent.setup();
    const onRetryLoad = vi.fn();

    renderView({ status: 'error', onRetryLoad });

    expect(screen.getByRole('alert')).toHaveTextContent(
      messages.maps.editor.canvas.loadErrorTitle,
    );
    await user.click(
      screen.getByRole('button', { name: messages.maps.editor.canvas.retry }),
    );
    expect(onRetryLoad).toHaveBeenCalledTimes(1);
  });

  it('muestra el mapa inexistente y vuelve', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();

    renderView({ status: 'not-found', detail: null, onBack });

    expect(screen.getByRole('alert')).toHaveTextContent(
      messages.maps.editor.canvas.notFoundTitle,
    );
    await user.click(
      within(screen.getByRole('alert')).getByRole('button', {
        name: messages.maps.editor.canvas.backToMaps,
      }),
    );
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('muestra la placa de vacío y empieza a dibujar con la familia activa', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const emptyDocument: MapDocument = {
      ...DEFAULT_DOCUMENT,
      features: [],
    };

    renderView({ actions, state: makeState({ document: emptyDocument }) });

    expect(
      screen.getByText(messages.maps.editor.canvas.emptyTitle),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.canvas.startDrawing,
      }),
    );
    expect(actions.setTool).toHaveBeenCalledWith('polygon');
  });

  it('muestra la placa sin capas y abre el diálogo de creación', async () => {
    const user = userEvent.setup();
    const document: MapDocument = {
      format: 'world-craft-map',
      version: 3,
      layers: [],
      features: [],
    };

    renderView({ state: makeState({ document, activeLayerId: null }) });

    expect(
      screen.getAllByText(messages.maps.editor.canvas.noLayersTitle).length,
    ).toBeGreaterThan(0);
    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.canvas.createLayer,
      }),
    );
    expect(
      screen.getByRole('dialog', {
        name: messages.maps.editor.layers.create.title,
      }),
    ).toBeVisible();
  });

  it('muestra todas ocultas y vuelve a mostrar cada capa', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const hiddenLayers = DEFAULT_LAYERS.map((layer) => ({
      ...layer,
      visible: false,
    }));

    renderView({
      actions,
      state: makeState({
        document: { ...DEFAULT_DOCUMENT, layers: hiddenLayers },
      }),
    });

    expect(
      screen.getByText(messages.maps.editor.canvas.hiddenTitle),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.canvas.showAll,
      }),
    );

    expect(actions.setLayerVisible).toHaveBeenCalledTimes(3);
  });
});

describe('editor de mapas: accesibilidad', () => {
  it('no tiene violaciones críticas en el estado listo', async () => {
    const { container } = renderView();

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking, JSON.stringify(blocking)).toEqual([]);
  });
});

describe('editor de mapas: banda de instrumentos', () => {
  const toolbar = messages.maps.editor.toolbar;

  function drawGroup(): HTMLElement {
    return screen.getByRole('group', { name: toolbar.drawGroup });
  }

  it('habilita las herramientas de la familia de la capa activa', () => {
    const { container } = renderView();

    expect(root(container)).toHaveAttribute('data-active-tool', 'select');
    expect(
      screen.getByRole('button', { name: toolbar.rectangle }),
    ).toBeEnabled();
    expect(screen.getByRole('button', { name: toolbar.point })).toBeDisabled();
    expect(screen.getByRole('button', { name: toolbar.line })).toBeDisabled();
    expect(
      within(drawGroup()).getAllByRole('button', { pressed: true }),
    ).toHaveLength(1);
  });

  it('cambia de herramienta y marca exactamente un conmutador', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const { container } = renderView({
      actions,
      state: makeState({ tool: 'polygon' }),
    });

    expect(root(container)).toHaveAttribute('data-active-tool', 'polygon');
    await user.click(screen.getByRole('button', { name: toolbar.circle }));

    expect(actions.setTool).toHaveBeenCalledWith('circle');
    expect(
      within(drawGroup()).getAllByRole('button', { pressed: true }),
    ).toHaveLength(1);
  });

  it('adapta las herramientas a una capa de líneas y a una de puntos', () => {
    const { container } = renderView({
      state: makeState({ activeLayerId: 'paths', tool: 'linestring' }),
    });

    expect(root(container)).toHaveAttribute('data-active-tool', 'line');
    expect(screen.getByRole('button', { name: toolbar.line })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: toolbar.polygon }),
    ).toBeDisabled();
  });

  it('habilita Punto en una capa de puntos', () => {
    renderView({
      state: makeState({ activeLayerId: 'places', tool: 'point' }),
    });

    expect(screen.getByRole('button', { name: toolbar.point })).toBeEnabled();
    expect(screen.getByRole('button', { name: toolbar.line })).toBeDisabled();
  });

  it('deshabilita todo el dibujo si la capa activa está oculta o bloqueada', () => {
    const hiddenLayers = DEFAULT_LAYERS.map((layer) =>
      layer.id === 'regions' ? { ...layer, visible: false } : layer,
    );

    const { rerender } = renderView({
      state: makeState({
        document: { ...DEFAULT_DOCUMENT, layers: hiddenLayers },
      }),
    });

    expect(
      screen.getByRole('button', { name: toolbar.polygon }),
    ).toBeDisabled();
    expect(screen.getAllByText(/está oculta/).length).toBeGreaterThan(0);

    const lockedLayers = DEFAULT_LAYERS.map((layer) =>
      layer.id === 'regions' ? { ...layer, locked: true } : layer,
    );

    rerender(
      <I18nProvider locale="es">
        <MapEditorView
          status="ready"
          detail={makeDetail()}
          state={makeState({
            document: { ...DEFAULT_DOCUMENT, layers: lockedLayers },
          })}
          actions={makeActions()}
          containerRef={createRef<HTMLDivElement>()}
          onBack={vi.fn()}
          onRetryLoad={vi.fn()}
          onRetryEngine={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByRole('button', { name: toolbar.polygon }),
    ).toBeDisabled();
    expect(screen.getByText(/está bloqueada/)).toBeInTheDocument();
  });

  it('abre el diálogo de atajos con la tabla completa', async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.shortcuts.open,
      }),
    );

    expect(
      screen.getByRole('dialog', {
        name: messages.maps.editor.shortcuts.title,
      }),
    ).toBeVisible();
    expect(
      screen.getByText(messages.maps.editor.shortcuts.rows.redo),
    ).toBeInTheDocument();
    // La ayuda no anuncia `Retroceso`: Terra Draw 1 no permite quitar el último
    // vértice con una API pública.
    expect(screen.queryByText('Retroceso')).not.toBeInTheDocument();
  });
});

describe('editor de mapas: capas', () => {
  const copy = messages.maps.editor.layers;

  function layerButtons(): readonly HTMLElement[] {
    return screen.getAllByRole('button', { name: /^Capa «/ });
  }

  it('presenta la lista en orden de pintado inverso', () => {
    renderView();

    expect(layerButtons().map((button) => button.textContent)).toEqual([
      'Lugares',
      'Caminos',
      'Regiones',
    ]);
    expect(screen.getByText(copy.summary('3', '3'))).toBeInTheDocument();
    expect(screen.getByText(copy.orderNote)).toBeInTheDocument();
  });

  it('oculta, bloquea, activa y reordena capas desde la fila', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    renderView({ actions });

    await user.click(
      screen.getByRole('button', { name: copy.hideNamed('Caminos') }),
    );
    expect(actions.setLayerVisible).toHaveBeenCalledWith('paths', false);

    await user.click(
      screen.getByRole('button', { name: copy.lockNamed('Lugares') }),
    );
    expect(actions.setLayerLocked).toHaveBeenCalledWith('places', true);

    await user.click(
      screen.getByRole('button', { name: copy.selectNamed('Lugares') }),
    );
    expect(actions.setActiveLayer).toHaveBeenCalledWith('places');

    await user.click(
      screen.getByRole('button', { name: copy.actionsNamed('Regiones') }),
    );
    await user.click(screen.getByRole('menuitem', { name: copy.moveUp }));
    expect(actions.moveLayer).toHaveBeenCalledWith('regions', 'up');
  });

  it('crea una capa y enfoca la fila nueva', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    renderView({ actions });

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.layers.new,
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: copy.create.title,
    });

    await user.type(
      within(dialog).getByLabelText(copy.create.nameLabel, { exact: false }),
      'Costa sur',
    );
    await user.click(
      within(dialog).getByRole('button', { name: copy.create.submit }),
    );

    expect(actions.createLayer).toHaveBeenCalledWith('Costa sur', 'region');
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: copy.selectNamed('Regiones') }),
      ).toHaveFocus();
    });
  });

  it('renombra una capa con el diálogo', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    renderView({ actions });

    await user.click(
      screen.getByRole('button', { name: copy.actionsNamed('Regiones') }),
    );
    await user.click(screen.getByRole('menuitem', { name: copy.rename }));

    const dialog = screen.getByRole('dialog', {
      name: copy.renameDialog.title('Regiones'),
    });
    const field = within(dialog).getByLabelText(copy.renameDialog.nameLabel, {
      exact: false,
    });

    await user.clear(field);
    await user.type(field, 'Costas');
    await user.click(
      within(dialog).getByRole('button', {
        name: copy.renameDialog.submit,
      }),
    );

    expect(actions.renameLayer).toHaveBeenCalledWith('regions', 'Costas');
  });

  it('elimina una capa con elementos desde el diálogo de confirmación', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    renderView({ actions });

    await user.click(
      screen.getByRole('button', { name: copy.actionsNamed('Caminos') }),
    );
    await user.click(screen.getByRole('menuitem', { name: copy.remove }));

    const dialog = screen.getByRole('dialog', {
      name: copy.deleteDialog.title('Caminos'),
    });

    expect(
      within(dialog).getByText(copy.deleteDialog.body('1 elemento')),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole('button', {
        name: copy.deleteDialog.submit,
      }),
    );

    expect(actions.deleteLayer).toHaveBeenCalledWith('paths');
  });
});

describe('editor de mapas: propiedades y estilo', () => {
  const copy = messages.maps.editor.properties;
  const style = messages.maps.editor.style;

  it('sin selección muestra la capa activa y su estilo', () => {
    renderView();

    expect(
      screen.getByText(copy.activeLayer('Regiones', 'regiones', '1 elemento')),
    ).toBeInTheDocument();
    expect(screen.getByText(copy.emptyTitle)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: style.title }),
    ).toBeInTheDocument();
  });

  it('cambia roles y confirma los sliders al soltar', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    renderView({ actions });

    const fill = screen.getByLabelText(style.fillLabel);
    await user.selectOptions(fill, style.roles.ochre);
    expect(actions.setLayerStyle).toHaveBeenCalledWith('regions', {
      fill: 'ochre',
    });

    const width = screen.getByLabelText(style.widthLabel);
    fireEvent.change(width, { target: { value: '3' } });
    fireEvent.pointerUp(width);

    expect(actions.setLayerStyle).toHaveBeenCalledWith('regions', {
      width: 3,
    });

    await user.click(screen.getByRole('button', { name: style.reset }));
    expect(actions.setLayerStyle).toHaveBeenCalledWith('regions', {
      fill: null,
      stroke: null,
      width: null,
      opacity: null,
    });
  });

  it('deshabilita el relleno en una capa de caminos', () => {
    renderView({ state: makeState({ activeLayerId: 'paths' }) });

    expect(screen.getByLabelText(style.fillLabel)).toBeDisabled();
    expect(screen.getByText(style.pathFillHint)).toBeInTheDocument();
  });

  it('muestra coordenadas de punto editables con siete decimales y acciones', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    const { container } = renderView({
      actions,
      state: makeState({
        activeLayerId: 'places',
        selection: pointSelection,
      }),
    });

    expect(container.querySelector('[data-feature-id="p1"]')).not.toBeNull();
    expect(screen.getByLabelText(copy.longitude)).toHaveValue('-3,7037900');
    expect(screen.getByLabelText(copy.latitude)).toHaveValue('40,4167800');
    expect(screen.getByText(copy.type.point)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: copy.duplicate }));
    expect(actions.duplicateSelected).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: copy.remove }));
    expect(actions.deleteSelected).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: copy.deselect }));
    expect(actions.deselect).toHaveBeenCalledTimes(1);
  });

  it('Esc en la lista deselecciona sin devolver el foco al lienzo', async () => {
    const actions = makeActions();
    const { container } = renderView({
      actions,
      state: makeState({
        activeLayerId: 'places',
        selection: pointSelection,
      }),
    });
    const canvas = container.querySelector<HTMLElement>(
      '.wc-map-viewer__canvas',
    );
    const canvasContainer = document.createElement('div');

    canvasContainer.className = 'maplibregl-canvas-container';
    canvasContainer.tabIndex = 0;
    canvas?.append(canvasContainer);

    const list = screen.getByRole('listbox', {
      name: messages.maps.editor.features.listLabel('Lugares'),
    });

    list.focus();
    expect(list).toHaveFocus();

    fireEvent.keyDown(list, { key: 'Escape' });

    expect(actions.deselect).toHaveBeenCalledTimes(1);
    // §9.4: al deseleccionar desde la lista, el foco se queda en ella.
    await waitFor(() => {
      expect(list).toHaveFocus();
    });
    expect(canvasContainer).not.toHaveFocus();
  });

  it('en una capa bloqueada deja consultar pero no editar', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const lockedLayers = DEFAULT_LAYERS.map((layer) =>
      layer.id === 'places' ? { ...layer, locked: true } : layer,
    );
    const selection: MapFeatureSelection = { ...pointSelection, locked: true };

    renderView({
      actions,
      state: makeState({
        document: { ...DEFAULT_DOCUMENT, layers: lockedLayers },
        activeLayerId: 'places',
        selection,
      }),
    });

    expect(screen.getByText(copy.readOnlyNotice)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: copy.duplicate })).toBeDisabled();
    expect(screen.getByRole('button', { name: copy.remove })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: copy.unlockLayer }));
    expect(actions.setLayerLocked).toHaveBeenCalledWith('places', false);
  });

  it('selecciona desde la lista y actualiza la fila activa de la lista', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const { container } = renderView({ actions });

    await user.click(
      screen.getByRole('option', {
        name: `${copy.type.polygon} 1, sin etiqueta`,
      }),
    );

    expect(actions.selectFeatures).toHaveBeenCalledWith(['r1']);
    expect(
      container.querySelector('[data-feature-list="true"]'),
    ).toHaveAttribute('data-active-feature-id', 'r1');
  });

  it('resume la multiselección y actúa en lote', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    const { container } = renderView({
      actions,
      state: makeState({
        selection: { ...pointSelection, layerId: 'places' },
        selectionIds: ['p1', 'l1'],
        selectionCount: 2,
        activeLayerId: 'places',
      }),
    });

    expect(screen.getByText('2 elementos seleccionados')).toBeInTheDocument();
    expect(screen.getByText(copy.principalLine('Punto 1'))).toBeInTheDocument();
    expect(root(container)).toHaveAttribute('data-multi-select', 'multi');
    expect(root(container)).toHaveAttribute('data-selection-count', '2');

    await user.click(
      screen.getByRole('button', { name: 'Duplicar 2 elementos' }),
    );
    expect(actions.duplicateSelected).toHaveBeenCalledTimes(1);
  });
});

describe('editor de mapas: guardado y conflicto', () => {
  it.each([
    ['idle', messages.maps.editor.save.idle],
    ['dirty', messages.maps.editor.save.dirty],
    ['saving', messages.maps.editor.save.saving],
    ['saved', messages.maps.editor.save.saved],
    ['error', messages.maps.editor.save.error],
    ['conflict', messages.maps.editor.save.conflict],
  ] as const)('pinta el estado %s', (state, text) => {
    const { container } = renderView({
      state: makeState({
        save: {
          state,
          revision: 1,
          dirty: state === 'dirty' || state === 'saving',
          lastSavedAt: state === 'saved' ? BASE_TIME : null,
          attempts: state === 'error' ? 3 : 0,
        },
      }),
    });

    expect(root(container)).toHaveAttribute('data-save-state', state);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('reintenta el guardado y resuelve el conflicto', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    const { rerender } = renderView({
      actions,
      state: makeState({
        save: {
          state: 'error',
          revision: 1,
          dirty: true,
          lastSavedAt: null,
          attempts: 3,
        },
      }),
    });

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.save.retry,
      }),
    );
    expect(actions.retrySave).toHaveBeenCalledTimes(1);

    rerender(
      <I18nProvider locale="es">
        <MapEditorView
          status="ready"
          detail={makeDetail()}
          state={makeState({
            save: {
              state: 'conflict',
              revision: 2,
              dirty: true,
              lastSavedAt: null,
              attempts: 0,
            },
            conflictRevision: 2,
          })}
          actions={actions}
          containerRef={createRef<HTMLDivElement>()}
          onBack={vi.fn()}
          onRetryLoad={vi.fn()}
          onRetryEngine={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByText(messages.maps.editor.conflict.title),
    ).toBeInTheDocument();
  });

  it('oculta el banner con «Seguir editando» sin desbloquear el guardado', async () => {
    const user = userEvent.setup();

    renderView({
      state: makeState({
        save: {
          state: 'conflict',
          revision: 2,
          dirty: true,
          lastSavedAt: null,
          attempts: 0,
        },
      }),
    });

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.conflict.keepEditing,
      }),
    );

    expect(
      screen.queryByText(messages.maps.editor.conflict.title),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: messages.maps.editor.save.resolveConflict,
      }),
    ).toBeInTheDocument();
  });

  it('recarga tras confirmar el descarte del conflicto', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    renderView({
      actions,
      state: makeState({
        save: {
          state: 'conflict',
          revision: 2,
          dirty: true,
          lastSavedAt: null,
          attempts: 0,
        },
      }),
    });

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.conflict.reload,
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.maps.editor.conflict.reloadDialog.title,
    });
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.maps.editor.conflict.reloadDialog.discard,
      }),
    );

    await waitFor(() => {
      expect(actions.reloadAfterConflict).toHaveBeenCalledTimes(1);
    });
  });
});

describe('editor de mapas: anuncios vivos', () => {
  it('anuncia el error definitivo de guardado en una región assertive única', () => {
    const announce = messages.maps.editor.save.announceError;

    const { container } = renderView({
      state: makeState({
        alert: announce,
        save: {
          state: 'error',
          revision: 1,
          dirty: true,
          lastSavedAt: null,
          attempts: 3,
        },
      }),
    });

    const alerts = within(container).getAllByRole('alert');

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveAttribute('aria-atomic', 'true');
    expect(alerts[0]).toHaveClass('wc-visually-hidden');
    expect(alerts[0]).toHaveTextContent(announce);
    // El texto visible no se duplica en otra región con el mismo contenido.
    expect(
      within(container).getAllByText(messages.maps.editor.save.error),
    ).toHaveLength(1);
  });

  it('no mantiene la región assertive cuando no hay error', () => {
    const { container } = renderView();

    expect(within(container).queryByRole('alert')).toBeNull();
  });
});

describe('editor de mapas: exportación e importación', () => {
  it('exporta con formato y nombre validados', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    renderView({ actions });

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.toolbar.export,
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.maps.editor.export.title,
    });

    await user.click(
      within(dialog).getByLabelText(
        messages.maps.editor.export.formats.png.label,
      ),
    );
    const name = within(dialog).getByLabelText(
      messages.maps.editor.export.nameLabel,
      { exact: false },
    );

    await user.clear(name);
    await user.type(name, 'Costa exportada');
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.maps.editor.export.submit,
      }),
    );

    expect(actions.exportMap).toHaveBeenCalledWith('png', 'Costa exportada', {
      extent: 'current',
      includeLabels: false,
      includeScaleBar: true,
      includeLegend: true,
    });
  });

  it('muestra el error de exportación dentro del diálogo', async () => {
    const user = userEvent.setup();
    const { rerender } = renderView();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.toolbar.export,
      }),
    );

    rerender(
      <I18nProvider locale="es">
        <MapEditorView
          status="ready"
          detail={makeDetail()}
          state={makeState({
            exportStatus: 'error',
            exportError: messages.maps.editor.export.writeError,
          })}
          actions={makeActions()}
          containerRef={createRef<HTMLDivElement>()}
          onBack={vi.fn()}
          onRetryLoad={vi.fn()}
          onRetryEngine={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      messages.maps.editor.export.writeError,
    );
  });

  it('muestra el estado de exportación en curso', async () => {
    const user = userEvent.setup();
    const { rerender } = renderView();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.toolbar.export,
      }),
    );

    rerender(
      <I18nProvider locale="es">
        <MapEditorView
          status="ready"
          detail={makeDetail()}
          state={makeState({ exportStatus: 'exporting' })}
          actions={makeActions()}
          containerRef={createRef<HTMLDivElement>()}
          onBack={vi.fn()}
          onRetryLoad={vi.fn()}
          onRetryEngine={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByRole('button', {
        name: messages.maps.editor.export.pending,
      }),
    ).toBeDisabled();
    expect(screen.getByText(messages.maps.editor.export.pending)).toBeVisible();
  });

  it('importa en la capa activa', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    renderView({ actions });

    expect(
      screen.getByText(messages.maps.editor.import.directNote, {
        exact: false,
      }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.toolbar.import,
      }),
    );

    expect(actions.importGeoJson).toHaveBeenCalledWith('regions');
  });

  it('deshabilita la importación si la capa activa está bloqueada', () => {
    const lockedDocument: MapDocument = {
      ...DEFAULT_DOCUMENT,
      layers: DEFAULT_DOCUMENT.layers.map((layer) =>
        layer.id === 'regions' ? { ...layer, locked: true } : layer,
      ),
    };

    renderView({ state: makeState({ document: lockedDocument }) });

    expect(
      screen.getByRole('button', {
        name: messages.maps.editor.toolbar.import,
      }),
    ).toBeDisabled();
  });
});

describe('diálogo de salida con cambios', () => {
  it('ofrece guardar y salir cuando el estado lo permite', async () => {
    const user = userEvent.setup();
    const onSaveAndExit = vi.fn();

    renderWithI18n(
      <MapEditorExitDialog
        open
        saveState="dirty"
        pending={false}
        onStay={vi.fn()}
        onSaveAndExit={onSaveAndExit}
        onDiscardAndExit={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.exit.saveAndExit,
      }),
    );
    expect(onSaveAndExit).toHaveBeenCalledTimes(1);
  });

  it('pide confirmación antes de descartar', async () => {
    const user = userEvent.setup();
    const onDiscardAndExit = vi.fn();
    const copy = messages.maps.editor.exit;

    renderWithI18n(
      <MapEditorExitDialog
        open
        saveState="dirty"
        pending={false}
        onStay={vi.fn()}
        onSaveAndExit={vi.fn()}
        onDiscardAndExit={onDiscardAndExit}
      />,
    );

    await user.click(screen.getByRole('button', { name: copy.discard }));
    expect(screen.getByText(copy.discardConfirm)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: copy.discard }));
    expect(onDiscardAndExit).toHaveBeenCalledTimes(1);
  });

  it('omite «Guardar y salir» en error y conflicto', () => {
    const { rerender } = renderWithI18n(
      <MapEditorExitDialog
        open
        saveState="error"
        pending={false}
        onStay={vi.fn()}
        onSaveAndExit={vi.fn()}
        onDiscardAndExit={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole('button', {
        name: messages.maps.editor.exit.saveAndExit,
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.editor.exit.errorBody),
    ).toBeInTheDocument();

    rerender(
      <I18nProvider locale="es">
        <MapEditorExitDialog
          open
          saveState="conflict"
          pending={false}
          onStay={vi.fn()}
          onSaveAndExit={vi.fn()}
          onDiscardAndExit={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByText(messages.maps.editor.exit.conflictBody),
    ).toBeInTheDocument();
  });
});

describe('editor de mapas: cartografía de #155', () => {
  const toolbar = messages.maps.editor.toolbar;
  const cartography = messages.maps.editor.cartography;

  it('alterna la herramienta Medir con su estado y su atajo', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const { container } = renderView({ actions });

    const measure = screen.getByRole('button', { name: toolbar.measure });

    expect(measure).toHaveAttribute('aria-keyshortcuts', 'M');
    expect(measure).toHaveAttribute('aria-pressed', 'false');
    expect(root(container)).toHaveAttribute('data-active-tool', 'select');

    await user.click(measure);
    expect(actions.setTool).toHaveBeenCalledWith('measure');
  });

  it('marca Medir como activo y permite volver a Seleccionar', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const { container } = renderView({
      actions,
      state: makeState({ tool: 'measure' }),
    });

    const measure = screen.getByRole('button', { name: toolbar.measure });

    expect(measure).toHaveAttribute('aria-pressed', 'true');
    expect(root(container)).toHaveAttribute('data-active-tool', 'measure');

    await user.click(measure);
    expect(actions.setTool).toHaveBeenCalledWith('select');
  });

  it('expone los conmutadores de sesión en el menú Cartografía', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const { container } = renderView({
      actions,
      state: makeState({ labelCount: 1 }),
    });

    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );

    expect(
      screen.getByRole('menuitemcheckbox', { name: cartography.labels }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('menuitemcheckbox', {
        name: toolbar.withShortcut(cartography.snap, 'A'),
      }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('menuitemcheckbox', { name: cartography.scale }),
    ).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.getByRole('menuitemcheckbox', { name: cartography.legend }),
    ).toHaveAttribute('aria-checked', 'false');

    await user.click(
      screen.getByRole('menuitemcheckbox', { name: cartography.scale }),
    );
    expect(root(container)).toHaveAttribute('data-scale', 'on');

    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );
    await user.click(
      screen.getByRole('menuitemcheckbox', { name: cartography.legend }),
    );
    expect(root(container)).toHaveAttribute('data-legend', 'on');

    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );
    await user.click(
      screen.getByRole('menuitemcheckbox', {
        name: toolbar.withShortcut(cartography.snap, 'A'),
      }),
    );
    expect(actions.toggleSnap).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );
    await user.click(
      screen.getByRole('menuitemcheckbox', { name: cartography.labels }),
    );
    expect(actions.setLabelsVisible).toHaveBeenCalledWith(false);
  });

  it('deshabilita «Mostrar etiquetas» si el mapa no tiene etiquetas', async () => {
    const user = userEvent.setup();

    renderView({ state: makeState({ labelCount: 0 }) });

    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );

    expect(
      screen.getByRole('menuitemcheckbox', {
        name: new RegExp(cartography.labels),
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole('menuitemcheckbox', {
        name: new RegExp(cartography.labelsEmpty),
      }),
    ).toBeDisabled();
  });

  it('abre el diálogo de fondo desde el menú', async () => {
    const user = userEvent.setup();

    renderView();

    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: cartography.background }),
    );

    expect(
      screen.getByRole('dialog', {
        name: messages.maps.editor.background.title,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: messages.maps.editor.background.choose,
      }),
    ).toBeInTheDocument();
  });

  it('incluye los atajos nuevos y la limitación del dibujo con ratón', async () => {
    const user = userEvent.setup();

    renderView();

    await user.click(
      screen.getByRole('button', { name: messages.maps.editor.shortcuts.open }),
    );

    expect(
      screen.getByText(messages.maps.editor.shortcuts.rows.measure),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.editor.shortcuts.rows.snap),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.editor.shortcuts.rows.features),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.editor.shortcuts.rows.nudge),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.editor.shortcuts.rows.addPoint),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.editor.shortcuts.pointerLimit),
    ).toBeInTheDocument();
  });
});

describe('editor de mapas: modos de medida de #162', () => {
  const copy = messages.maps.editor.measure;
  const toolbar = messages.maps.editor.toolbar;

  function measureState(overrides: Partial<MapEditorState['measure']> = {}) {
    return makeState({
      tool: 'measure',
      measure: {
        active: true,
        mode: 'distance',
        points: [],
        distanceMeters: 0,
        areaM2: 0,
        perimeterMeters: 0,
        finished: false,
        ...overrides,
      },
    });
  }

  it('oculta el selector sin Medir y lo expone como radiogroup con Medir', () => {
    const { container, rerender } = renderView();

    expect(
      screen.queryByRole('radiogroup', { name: copy.modeGroup }),
    ).not.toBeInTheDocument();
    expect(root(container)).toHaveAttribute('data-measure-mode', 'distance');

    rerender(
      <I18nProvider locale="es">
        <MapEditorView
          status="ready"
          detail={makeDetail()}
          state={measureState()}
          actions={makeActions()}
          containerRef={createRef<HTMLDivElement>()}
          onBack={vi.fn()}
          onRetryLoad={vi.fn()}
          onRetryEngine={vi.fn()}
        />
      </I18nProvider>,
    );

    const group = screen.getByRole('radiogroup', { name: copy.modeGroup });

    expect(group).toHaveAttribute('data-measure-mode-selector', 'true');
    expect(
      within(group).getByRole('radio', { name: copy.distance }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      within(group).getByRole('radio', { name: copy.area }),
    ).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(copy.emptyHint)).toBeInTheDocument();
  });

  it('recorre las opciones con flechas, Inicio, Fin y Espacio', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const view = (mode: 'distance' | 'area') => (
      <I18nProvider locale="es">
        <MapEditorView
          status="ready"
          detail={makeDetail()}
          state={measureState({ mode })}
          actions={actions}
          containerRef={createRef<HTMLDivElement>()}
          onBack={vi.fn()}
          onRetryLoad={vi.fn()}
          onRetryEngine={vi.fn()}
        />
      </I18nProvider>
    );

    const { rerender } = render(view('distance'));

    const distance = screen.getByRole('radio', { name: copy.distance });
    const area = screen.getByRole('radio', { name: copy.area });

    distance.focus();
    await user.keyboard('{ArrowRight}');
    expect(actions.setMeasureMode).toHaveBeenCalledWith('area');
    rerender(view('area'));
    expect(area).toHaveFocus();

    await user.keyboard('{Home}');
    expect(actions.setMeasureMode).toHaveBeenLastCalledWith('distance');
    rerender(view('distance'));
    expect(distance).toHaveFocus();

    await user.keyboard('{End}');
    expect(actions.setMeasureMode).toHaveBeenLastCalledWith('area');
    rerender(view('area'));
    expect(area).toHaveFocus();

    // Espacio selecciona la opción enfocada si no estaba marcada.
    rerender(view('distance'));
    screen.getByRole('radio', { name: copy.area }).focus();
    await user.keyboard(' ');
    expect(actions.setMeasureMode).toHaveBeenLastCalledWith('area');
    expect(actions.setMeasureMode).toHaveBeenCalledTimes(4);

    // Clic en la opción ya marcada: no hay cambio ni reanuncio.
    rerender(view('area'));
    await user.click(screen.getByRole('radio', { name: copy.area }));
    expect(actions.setMeasureMode).toHaveBeenCalledTimes(4);
  });

  it('muestra área en curso sin mezclar la distancia', async () => {
    const user = userEvent.setup();
    const actions = makeActions();

    renderView({
      actions,
      state: measureState({
        mode: 'area',
        points: [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
        areaM2: 32_500,
        perimeterMeters: 240_000,
      }),
    });

    expect(screen.getByText('3 puntos')).toBeInTheDocument();
    expect(screen.getByText('3,25 ha')).toBeInTheDocument();
    expect(screen.queryByText(/^Distancia:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Perímetro:/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: copy.distance }));
    expect(actions.setMeasureMode).toHaveBeenCalledWith('distance');
  });

  it('compone el vacío y la lectura terminada por modo', () => {
    const { rerender } = renderView({ state: measureState({ mode: 'area' }) });

    expect(screen.getAllByText(copy.area).length).toBeGreaterThan(0);
    expect(screen.getByText(copy.emptyHint)).toBeInTheDocument();

    rerender(
      <I18nProvider locale="es">
        <MapEditorView
          status="ready"
          detail={makeDetail()}
          state={measureState({
            points: [
              [0, 0],
              [0, 1],
            ],
            distanceMeters: 12_400,
            finished: true,
          })}
          actions={makeActions()}
          containerRef={createRef<HTMLDivElement>()}
          onBack={vi.fn()}
          onRetryLoad={vi.fn()}
          onRetryEngine={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(screen.getByText('Distancia: 12,4 km')).toBeInTheDocument();
    expect(screen.queryByText(/^Área:/)).not.toBeInTheDocument();
  });

  it('mantiene el selector visible con el aviso de capa oculta', () => {
    const hiddenLayers = DEFAULT_LAYERS.map((layer) =>
      layer.id === 'regions' ? { ...layer, visible: false } : layer,
    );

    renderView({
      state: makeState({
        tool: 'measure',
        document: { ...DEFAULT_DOCUMENT, layers: hiddenLayers },
        measure: {
          active: true,
          mode: 'area',
          points: [],
          distanceMeters: 0,
          areaM2: 0,
          perimeterMeters: 0,
          finished: false,
        },
      }),
    });

    expect(
      screen.getByRole('radiogroup', { name: copy.modeGroup }),
    ).toBeVisible();
    expect(screen.getByRole('radio', { name: copy.area })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getAllByText(/está oculta/).length).toBeGreaterThan(0);
  });

  it('devuelve el foco al conmutador Medir al desmontarse el selector', async () => {
    const { rerender } = renderView({ state: measureState() });

    screen.getByRole('radio', { name: copy.area }).focus();
    expect(screen.getByRole('radio', { name: copy.area })).toHaveFocus();

    rerender(
      <I18nProvider locale="es">
        <MapEditorView
          status="ready"
          detail={makeDetail()}
          state={makeState({ tool: 'select' })}
          actions={makeActions()}
          containerRef={createRef<HTMLDivElement>()}
          onBack={vi.fn()}
          onRetryLoad={vi.fn()}
          onRetryEngine={vi.fn()}
        />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: toolbar.measure }),
      ).toHaveFocus();
    });
    expect(
      screen.queryByRole('radiogroup', { name: copy.modeGroup }),
    ).not.toBeInTheDocument();
  });
});

describe('editor de mapas: overlays de cartografía', () => {
  const toolbar = messages.maps.editor.toolbar;
  const cartography = messages.maps.editor.cartography;

  it('pinta las etiquetas como SVG escapado y con halo', () => {
    const { container } = renderView({
      state: makeState({
        labels: [
          {
            featureId: 'p1',
            layerId: 'places',
            text: 'Cabo <Norte>',
            size: 18,
            color: 'ink',
            halo: true,
            x: 40,
            y: 30,
          },
        ],
        labelsVisible: true,
        labelCount: 1,
      }),
    });

    const svg = container.querySelector('svg.wc-map-editor__labels');

    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute('aria-hidden', 'true');

    const text = svg?.querySelector('text');

    expect(text).not.toBeNull();
    expect(text).toHaveTextContent('Cabo <Norte>');
    expect(text).toHaveAttribute('x', '40');
    expect(text).toHaveAttribute('y', '30');
    expect(text).toHaveAttribute('font-size', '18');
    expect(text).toHaveAttribute('text-anchor', 'middle');
    expect(text).toHaveAttribute('paint-order', 'stroke fill');
    expect(text).toHaveClass('wc-map-editor__label-text');
    expect(text).toHaveAttribute('data-label-color', 'ink');
  });

  it('oculta las etiquetas sin borrarlas cuando el toggle está apagado', () => {
    const { container } = renderView({
      state: makeState({
        labels: [
          {
            featureId: 'p1',
            layerId: 'places',
            text: 'Cabo Norte',
            size: 18,
            color: 'ink',
            halo: true,
            x: 40,
            y: 30,
          },
        ],
        labelsVisible: false,
      }),
    });

    expect(container.querySelector('svg.wc-map-editor__labels')).toBeNull();
  });

  it('pinta el indicador de ajuste y como máximo dos guías', () => {
    const { container } = renderView({
      state: makeState({
        snapEnabled: true,
        snapIndicator: { x: 12, y: 24 },
        alignmentGuides: [
          { orientation: 'horizontal', x1: 0, y1: 10, x2: 40, y2: 10 },
          { orientation: 'vertical', x1: 20, y1: 0, x2: 20, y2: 40 },
          { orientation: 'vertical', x1: 80, y1: 0, x2: 80, y2: 40 },
        ],
      }),
    });

    const snap = container.querySelector('.wc-map-editor__snap');

    expect(snap).not.toBeNull();
    expect(snap).toHaveAttribute('aria-hidden', 'true');
    expect((snap as HTMLElement).style.left).toBe('12px');
    expect((snap as HTMLElement).style.top).toBe('24px');
    expect(
      container.querySelectorAll('.wc-map-editor__guides line'),
    ).toHaveLength(4);
  });

  it('oculta el ajuste cuando está desactivado', () => {
    const { container } = renderView({
      state: makeState({
        snapEnabled: false,
        snapIndicator: { x: 12, y: 24 },
        alignmentGuides: [
          { orientation: 'horizontal', x1: 0, y1: 10, x2: 40, y2: 10 },
        ],
      }),
    });

    expect(container.querySelector('.wc-map-editor__snap')).toBeNull();
    expect(container.querySelector('.wc-map-editor__guides')).toBeNull();
  });

  it('pinta la escala como imagen accesible y la leyenda agrupada', async () => {
    const user = userEvent.setup();
    const style = createDefaultMapStyle();
    const entries = buildLegendEntries(
      DEFAULT_DOCUMENT,
      DEFAULT_LAYERS.filter((layer) => layer.visible).map((layer) => layer.id),
      style,
    );

    const { container } = renderView({
      state: makeState({
        zoom: 5,
        bounds: { west: -10, south: 35, east: 10, north: 45, zoom: 5 },
      }),
    });

    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );
    await user.click(
      screen.getByRole('menuitemcheckbox', { name: cartography.scale }),
    );

    expect(root(container)).toHaveAttribute('data-scale', 'on');
    expect(
      screen.getByRole('img', { name: /^Escala gráfica: / }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );
    await user.click(
      screen.getByRole('menuitemcheckbox', { name: cartography.legend }),
    );

    expect(root(container)).toHaveAttribute('data-legend', 'on');

    const legend = screen.getByRole('group', {
      name: messages.maps.editor.legend.title,
    });

    for (const entry of entries) {
      expect(
        within(legend).getByText(
          messages.maps.editor.legend.row(
            entry.name,
            messages.maps.editor.style.roles[entry.role],
            '1 elemento',
          ),
        ),
      ).toBeInTheDocument();
    }
  });

  it('sustituye la herramienta por la lectura de medida en la barra', () => {
    renderView({
      state: makeState({
        tool: 'measure',
        measure: {
          active: true,
          mode: 'distance',
          points: [
            [0, 0],
            [0, 1],
          ],
          distanceMeters: 12_400,
          areaM2: 0,
          perimeterMeters: 0,
          finished: false,
        },
      }),
    });

    expect(
      screen.getByText(messages.maps.editor.measure.tool),
    ).toBeInTheDocument();
    expect(screen.getByText('2 puntos')).toBeInTheDocument();
    expect(screen.getByText('12,4 km')).toBeInTheDocument();
  });

  it('muestra el área terminada con su perímetro', () => {
    renderView({
      state: makeState({
        tool: 'measure',
        measure: {
          active: true,
          mode: 'area',
          points: [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
          distanceMeters: 0,
          areaM2: 32_500,
          perimeterMeters: 240_000,
          finished: true,
        },
      }),
    });

    expect(screen.getByText(`Área: 3,25 ha`)).toBeInTheDocument();
    expect(screen.getByText(`Perímetro: 240 km`)).toBeInTheDocument();
    expect(screen.queryByText(/^Distancia:/)).not.toBeInTheDocument();
  });

  it('publica los atributos estables del contrato §13', () => {
    const { container } = renderView({
      state: makeState({
        tool: 'measure',
        labelsVisible: false,
        labelCount: 4,
        snapEnabled: false,
        backgroundStatus: 'ready',
        background: {
          assetId: 'asset-1',
          bounds: { west: -1, south: 0, east: 1, north: 2 },
          opacity: 0.5,
        },
        backgroundDataUrl: 'data:image/webp;base64,AAAA',
      }),
    });

    const element = root(container);

    expect(element).toHaveAttribute('data-active-tool', 'measure');
    expect(element).toHaveAttribute('data-measure', 'idle');
    expect(element).toHaveAttribute('data-snap', 'off');
    expect(element).toHaveAttribute('data-labels', 'hidden');
    expect(element).toHaveAttribute('data-label-count', '4');
    expect(element).toHaveAttribute('data-scale', 'off');
    expect(element).toHaveAttribute('data-legend', 'off');
    expect(element).toHaveAttribute('data-background', 'ready');
    expect(element).toHaveAttribute('data-background-visible', 'true');
  });

  it('no tiene violaciones críticas con overlays y el diálogo de fondo', async () => {
    const user = userEvent.setup();
    const { container } = renderView({
      state: makeState({
        tool: 'measure',
        labels: [
          {
            featureId: 'p1',
            layerId: 'places',
            text: 'Cabo Norte',
            size: 18,
            color: 'moss',
            halo: false,
            x: 40,
            y: 30,
          },
        ],
        labelCount: 1,
        zoom: 5,
        bounds: { west: -10, south: 35, east: 10, north: 45, zoom: 5 },
      }),
    });

    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );
    await user.click(
      screen.getByRole('menuitemcheckbox', { name: cartography.scale }),
    );
    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );
    await user.click(
      screen.getByRole('menuitemcheckbox', { name: cartography.legend }),
    );
    await user.click(
      screen.getByRole('button', { name: toolbar.cartographyMenu }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: cartography.background }),
    );

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking, JSON.stringify(blocking)).toEqual([]);
  });
});

describe('editor de mapas: pantalla completa', () => {
  const toolbar = messages.maps.editor.toolbar;
  const fullscreenCopy = messages.maps.editor.fullscreen;
  const requestDescriptor = Object.getOwnPropertyDescriptor(
    Element.prototype,
    'requestFullscreen',
  );
  const exitDescriptor = Object.getOwnPropertyDescriptor(
    document,
    'exitFullscreen',
  );
  const elementDescriptor = Object.getOwnPropertyDescriptor(
    document,
    'fullscreenElement',
  );
  const enabledDescriptor = Object.getOwnPropertyDescriptor(
    document,
    'fullscreenEnabled',
  );

  function restore(
    target: object,
    key: string,
    descriptor: PropertyDescriptor | undefined,
  ): void {
    if (descriptor === undefined) {
      Reflect.deleteProperty(target, key);
      return;
    }

    Object.defineProperty(target, key, descriptor);
  }

  /** Lienzo de MapLibre mínimo: el foco de entrada se comprueba sobre él. */
  function attachCanvas(container: HTMLElement): HTMLElement {
    const canvas = document.createElement('div');

    canvas.className = 'maplibregl-canvas-container';
    canvas.tabIndex = 0;

    const host = container.querySelector('.wc-map-viewer__canvas');

    if (host === null) {
      throw new Error('No se encontró el contenedor del lienzo.');
    }

    host.append(canvas);

    return canvas;
  }

  /** Nodos del shell que el modo de ventana debe aislar con `inert`. */
  function appendShell(): {
    readonly skip: HTMLElement;
    readonly rail: HTMLElement;
    readonly topbar: HTMLElement;
  } {
    const skip = document.createElement('a');
    const rail = document.createElement('aside');
    const topbar = document.createElement('header');

    skip.className = 'wc-skip-link';
    skip.href = '#wc-main';
    skip.dataset.testid = 'fullscreen-shell';
    rail.className = 'wc-shell__rail';
    rail.dataset.testid = 'fullscreen-shell';
    topbar.className = 'wc-topbar';
    topbar.dataset.testid = 'fullscreen-shell';
    document.body.append(skip, rail, topbar);

    return { skip, rail, topbar };
  }

  function announcer(): HTMLElement {
    const element = document.getElementById('wc-map-editor-announcer');

    if (element === null) {
      throw new Error('No se encontró la región de anuncios.');
    }

    return element;
  }

  function notice(container: HTMLElement): HTMLElement | null {
    return container.querySelector<HTMLElement>(
      '[data-fullscreen-notice="window"]',
    );
  }

  afterEach(() => {
    restore(Element.prototype, 'requestFullscreen', requestDescriptor);
    restore(document, 'exitFullscreen', exitDescriptor);
    restore(document, 'fullscreenElement', elementDescriptor);
    restore(document, 'fullscreenEnabled', enabledDescriptor);

    for (const element of document.querySelectorAll(
      '[data-testid^="fullscreen-"]',
    )) {
      element.remove();
    }
  });

  it('sin Fullscreen API usa el modo de ventana, aísla el shell y F11/Esc lo abren y cierran', async () => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value: undefined,
    });

    const user = userEvent.setup();
    const view = renderView();
    const { container } = view;
    const canvas = attachCanvas(container);
    const { skip, rail, topbar } = appendShell();

    // Valor previo que debe restaurarse tal cual al salir.
    topbar.setAttribute('inert', '');

    const button = screen.getByRole('button', { name: toolbar.fullscreen });

    expect(root(container)).toHaveAttribute('data-fullscreen', 'false');
    expect(button).toHaveAttribute('aria-pressed', 'false');

    await user.click(button);

    expect(root(container)).toHaveAttribute('data-fullscreen', 'true');
    expect(root(container)).toHaveAttribute('data-fullscreen-mode', 'window');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveAttribute('aria-label', toolbar.fullscreen);
    expect(announcer()).toHaveTextContent(fullscreenCopy.windowFallback);
    expect(notice(container)).toHaveTextContent(fullscreenCopy.windowFallback);
    expect(skip).toHaveAttribute('inert');
    expect(rail).toHaveAttribute('inert');
    expect(topbar).toHaveAttribute('inert');
    await waitFor(() => {
      expect(canvas).toHaveFocus();
    });

    // F11 sale del modo de ventana y devuelve el foco al control.
    expect(fireEvent.keyDown(document.body, { key: 'F11' })).toBe(false);
    expect(root(container)).toHaveAttribute('data-fullscreen', 'false');
    expect(announcer()).toHaveTextContent(fullscreenCopy.exited);
    expect(button).toHaveFocus();
    expect(skip).not.toHaveAttribute('inert');
    expect(rail).not.toHaveAttribute('inert');
    // El valor previo se conserva: solo se retira lo que añadió el editor.
    expect(topbar).toHaveAttribute('inert');

    // Al desmontar con el modo activo también se restaura el shell.
    expect(fireEvent.keyDown(document.body, { key: 'F11' })).toBe(false);
    expect(skip).toHaveAttribute('inert');
    view.unmount();
    expect(skip).not.toHaveAttribute('inert');
    expect(rail).not.toHaveAttribute('inert');
    expect(topbar).toHaveAttribute('inert');
  });

  it('si requestFullscreen rechaza activa el modo de ventana y lo anuncia', async () => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value: () => Promise.reject(new Error('denegado')),
    });
    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => true,
    });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    });

    const user = userEvent.setup();
    const { container } = renderView();
    const button = screen.getByRole('button', { name: toolbar.fullscreen });

    await user.click(button);

    await waitFor(() => {
      expect(root(container)).toHaveAttribute('data-fullscreen-mode', 'window');
    });
    expect(announcer()).toHaveTextContent(fullscreenCopy.windowFallback);
    expect(notice(container)).toHaveTextContent(fullscreenCopy.windowFallback);
    expect(root(container)).not.toHaveAttribute('data-fullscreen-pending');
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveAttribute('aria-label', toolbar.fullscreen);
  });

  it('muestra el estado pendiente y cae al modo de ventana si la API no resuelve', async () => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value: () => new Promise<void>(() => {}),
    });
    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => true,
    });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    });

    const user = userEvent.setup();
    const { container } = renderView();
    const button = screen.getByRole('button', { name: toolbar.fullscreen });

    await user.click(button);

    expect(root(container)).toHaveAttribute('data-fullscreen-pending', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
    // La región viva no queda dentro de un `aria-busy`.
    expect(root(container)).not.toHaveAttribute('aria-busy');
    expect(announcer()).toHaveTextContent(fullscreenCopy.activating);
    expect(root(container)).toHaveAttribute('data-fullscreen', 'false');

    // Un segundo intento mientras se resuelve se ignora.
    expect(fireEvent.keyDown(document.body, { key: 'F11' })).toBe(false);
    expect(root(container)).toHaveAttribute('data-fullscreen-pending', 'true');

    await waitFor(
      () => {
        expect(root(container)).toHaveAttribute(
          'data-fullscreen-mode',
          'window',
        );
      },
      { timeout: 2_000 },
    );

    expect(root(container)).not.toHaveAttribute('data-fullscreen-pending');
    expect(button).not.toHaveAttribute('aria-busy');
    expect(root(container)).not.toHaveAttribute('aria-busy');
    expect(button).toBeEnabled();
    expect(announcer()).toHaveTextContent(fullscreenCopy.windowFallback);
    expect(notice(container)).toHaveTextContent(fullscreenCopy.windowFallback);
  });

  it('deshabilita la pantalla completa hasta que el mapa está listo', () => {
    const { container } = renderView({
      status: 'loading',
      detail: null,
      state: makeState({ status: 'loading', document: null }),
    });

    expect(
      screen.getByRole('button', { name: toolbar.fullscreen }),
    ).toBeDisabled();

    // F11 tampoco entra mientras el motor no ha publicado el lienzo.
    expect(fireEvent.keyDown(document.body, { key: 'F11' })).toBe(false);
    expect(root(container)).toHaveAttribute('data-fullscreen', 'false');
    expect(root(container)).not.toHaveAttribute('data-fullscreen-mode');
    expect(root(container)).not.toHaveAttribute('data-fullscreen-pending');
  });

  it('sincroniza la API nativa, enfoca el lienzo y vuelve al botón al salir', async () => {
    let current: Element | null = null;
    const exit = vi.fn(() => {
      current = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    });

    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => true,
    });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => current,
    });
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value(this: Element) {
        // El stub necesita el elemento con el que se invoca requestFullscreen.
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        current = this;
        document.dispatchEvent(new Event('fullscreenchange'));
        return Promise.resolve();
      },
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exit,
    });

    const user = userEvent.setup();
    const { container } = renderView();
    const canvas = attachCanvas(container);
    const button = screen.getByRole('button', { name: toolbar.fullscreen });

    await user.click(button);

    expect(root(container)).toHaveAttribute('data-fullscreen-mode', 'native');
    expect(root(container)).not.toHaveAttribute('data-fullscreen-pending');
    expect(announcer()).toHaveTextContent(fullscreenCopy.entered);
    await waitFor(() => {
      expect(canvas).toHaveFocus();
    });

    // La etiqueta accesible no cambia; el estado lo expresa `aria-pressed`.
    await user.click(screen.getByRole('button', { name: toolbar.fullscreen }));

    expect(exit).toHaveBeenCalledTimes(1);
    expect(root(container)).toHaveAttribute('data-fullscreen', 'false');
    expect(announcer()).toHaveTextContent(fullscreenCopy.exited);
    await waitFor(() => {
      expect(button).toHaveFocus();
    });
  });

  it('Esc respeta menús abiertos, ignora diálogos y F11 funciona desde un campo', async () => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value: undefined,
    });

    const user = userEvent.setup();
    const { container } = renderView();

    await user.click(screen.getByRole('button', { name: toolbar.fullscreen }));
    expect(root(container)).toHaveAttribute('data-fullscreen', 'true');

    const dialog = document.createElement('dialog');
    const dialogButton = document.createElement('button');

    dialog.dataset.testid = 'fullscreen-dialog';
    dialog.append(dialogButton);
    document.body.append(dialog);

    fireEvent.keyDown(dialogButton, { key: 'Escape' });
    expect(root(container)).toHaveAttribute('data-fullscreen', 'true');
    fireEvent.keyDown(dialogButton, { key: 'F11' });
    expect(root(container)).toHaveAttribute('data-fullscreen', 'true');
    dialog.remove();

    const menu = document.createElement('div');

    menu.setAttribute('role', 'menu');
    menu.dataset.testid = 'fullscreen-menu';
    document.body.append(menu);

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(root(container)).toHaveAttribute('data-fullscreen', 'true');
    menu.remove();

    // F11 no es una tecla de texto: funciona aunque el foco esté en un campo.
    const input = document.createElement('input');

    input.dataset.testid = 'fullscreen-input';
    document.body.append(input);
    input.focus();
    expect(fireEvent.keyDown(input, { key: 'F11' })).toBe(false);
    expect(root(container)).toHaveAttribute('data-fullscreen', 'false');
  });
});
