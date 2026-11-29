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
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { MapEditorExitDialog } from '@/renderer/components/maps/map-editor-exit-dialog';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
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
  version: 2,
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
  return {
    status: 'ready',
    document: DEFAULT_DOCUMENT,
    activeLayerId: 'regions',
    tool: 'select',
    selection: null,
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
      version: 2,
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
    expect(screen.getByText(/está oculta/)).toBeInTheDocument();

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

  it('muestra coordenadas de punto con seis decimales y acciones', async () => {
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
    expect(screen.getByText('-3,703790')).toBeInTheDocument();
    expect(screen.getByText('40,416780')).toBeInTheDocument();
    expect(screen.getByText(copy.type.point)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: copy.duplicate }));
    expect(actions.duplicateSelected).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: copy.remove }));
    expect(actions.deleteSelected).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: copy.deselect }));
    expect(actions.deselect).toHaveBeenCalledTimes(1);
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

    expect(actions.exportMap).toHaveBeenCalledWith('png', 'Costa exportada');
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
