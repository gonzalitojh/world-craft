import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { readFileSync } from 'node:fs';
import type { ReactElement } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  RASTER_BRUSH_PRESET,
  type RasterActiveLayerStatus,
  type RasterAreaBrushConfig,
  type RasterEditorActions,
  type RasterEditorState,
} from '@/renderer/hooks/use-raster-editor';
import { createFormatters } from '@/renderer/i18n/formats';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import { MapEditorRasterPage } from '@/renderer/pages/map-editor-raster-page';
import {
  exportRasterMapPng,
  exportRasterMapThumbnail,
} from '@/renderer/raster/export-png';
import {
  MapEditorRasterView,
  type MapEditorRasterViewProps,
  type RasterViewActions,
} from '@/renderer/pages/map-editor-raster-view';
import {
  RASTER_MAX_SCALE,
  RASTER_MIN_SCALE,
  fitCamera,
  paperRect,
  screenToDocument,
} from '@/renderer/raster/camera';
import {
  useRasterViewport,
  type UseRasterViewportOptions,
} from '@/renderer/raster/use-raster-viewport';
import { tabKey, type ShellTab } from '@/renderer/shell/tabs';
import { useShellTabs } from '@/renderer/shell/use-shell-tabs';
import type { MapDetail } from '@/shared/contracts/maps';
import type { WorldDetail } from '@/shared/contracts/worlds';
import {
  MAP_DOCUMENT_V4_LIMITS,
  createDefaultMapV4Layers,
  createEmptyMapDocumentV4,
  type MapDocumentV4,
  type MapV4BrushOperation,
  type MapV4Layer,
  type MapV4LayerId,
} from '@/shared/maps/document-v4';
import { createDefaultMapStyle } from '@/shared/maps/style';

const COPY = messages.maps.raster;
const FORMATS = createFormatters('es');
const DOCUMENT = createEmptyMapDocumentV4();
const SIZE = DOCUMENT.canvas;
const VIEWPORT = { width: 1_000, height: 600 };

/** Abre el popover de escala de la cabecera y devuelve su campo. */
function openScaleField(container: HTMLElement): HTMLInputElement {
  fireEvent.click(
    container.querySelector('[data-raster-action="metadata"]') as HTMLElement,
  );

  const input = container.querySelector('[data-raster-scale="true"]');

  if (input === null) {
    throw new Error('El campo de escala no está en el popover.');
  }

  return input as HTMLInputElement;
}

interface ActiveStatusCase {
  readonly description: string;
  readonly layer: Partial<MapV4Layer>;
  readonly status: RasterActiveLayerStatus;
  readonly labels: readonly string[];
}

const ACTIVE_STATUS_CASES: readonly ActiveStatusCase[] = [
  {
    description: 'oculta',
    layer: { visible: false },
    status: 'hidden',
    labels: [COPY.layers.hidden],
  },
  {
    description: 'bloqueada',
    layer: { locked: true },
    status: 'locked',
    labels: [COPY.layers.locked],
  },
  {
    description: 'oculta y bloqueada',
    layer: { visible: false, locked: true },
    status: 'hidden-locked',
    labels: [COPY.layers.hidden, COPY.layers.locked],
  },
];

vi.mock('@/renderer/raster/export-png', () => ({
  exportRasterMapPng: vi.fn(),
  exportRasterMapThumbnail: vi.fn(),
}));

vi.mock('@/renderer/raster/use-raster-viewport', () => ({
  useRasterViewport: vi.fn((options: UseRasterViewportOptions) => {
    // Solo se necesita registrar el documento recibido; la vista es simulada.
    void options;

    return {
      status: 'ready' as const,
      camera: { centerX: 1_024, centerY: 576, scale: 0.464 },
      viewport: { width: 1_000, height: 600 },
      actions: {
        zoomIn: vi.fn(),
        zoomOut: vi.fn(),
        fit: vi.fn(),
        actualSize: vi.fn(),
        zoomAt: vi.fn(),
        pan: vi.fn(),
        recheck: vi.fn(),
      },
      setCanvasRef: vi.fn(),
      setOperationsCanvasRef: vi.fn(),
      setContainerRef: vi.fn(),
    };
  }),
}));

function makeDetail(overrides: Partial<MapDetail> = {}): MapDetail {
  return {
    id: 'map-raster',
    worldId: 'world-1',
    name: 'Costa raster',
    description: null,
    layerCount: 0,
    featureCount: 0,
    thumbnailAssetId: null,
    revision: 1,
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
    document: DOCUMENT,
    documentError: null,
    style: createDefaultMapStyle(),
    bounds: null,
    ...overrides,
  };
}

function makeWorld(): WorldDetail {
  return { id: 'world-1' } as WorldDetail;
}

function makeDocumentWithLayers(
  changes: Partial<Record<MapV4LayerId, Partial<MapV4Layer>>> = {},
): MapDocumentV4 {
  return createEmptyMapDocumentV4({
    layers: createDefaultMapV4Layers().map((layer) => {
      const change = changes[layer.id];

      return change === undefined ? layer : { ...layer, ...change };
    }),
  });
}

function makeCameraActions(
  overrides: Partial<RasterViewActions> = {},
): RasterViewActions {
  return {
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    fit: vi.fn(),
    actualSize: vi.fn(),
    zoomAt: vi.fn(),
    pan: vi.fn(),
    recheck: vi.fn(),
    ...overrides,
  };
}

function makeState(
  overrides: Partial<RasterEditorState> = {},
): RasterEditorState {
  return {
    document: DOCUMENT,
    save: {
      state: 'idle',
      revision: 1,
      dirty: false,
      lastSavedAt: null,
      attempts: 0,
    },
    conflictRevision: null,
    measure: {
      active: false,
      mode: 'distance',
      points: [],
      finished: false,
    },
    stroke: {
      active: false,
      layerId: null,
      mode: null,
      brush: null,
      points: [],
    },
    path: { active: false, points: [], color: null, width: null },
    erase: { active: false, layerId: null, points: [], operations: [] },
    area: { active: false, layerId: null, brush: null, points: [] },
    brush: RASTER_BRUSH_PRESET,
    activeLayerId: 'terrain',
    activeLayerStatus: 'editable',
    capacity: {
      level: 'ok',
      quota: 'operations',
      used: 0,
      limit: MAP_DOCUMENT_V4_LIMITS.maxOperations,
      ratio: 0,
    },
    thumbnail: 'idle',
    announcement: '',
    alert: '',
    canUndo: false,
    canRedo: false,
    ...overrides,
  };
}

function makeDocumentActions(
  overrides: Partial<RasterEditorActions> = {},
): RasterEditorActions {
  return {
    setActiveLayer: vi.fn(),
    setBrushSize: vi.fn(),
    setBrushColor: vi.fn(),
    setBrushOpacity: vi.fn(),
    setLayerVisible: vi.fn(),
    setLayerLocked: vi.fn(),
    setLayerOpacity: vi.fn(),
    announceLayerOpacity: vi.fn(),
    moveLayer: vi.fn(),
    setMetersPerPixel: vi.fn(),
    saveNow: vi.fn(async () => ({
      state: 'saved' as const,
      revision: 1,
      dirty: false,
      lastSavedAt: null,
      attempts: 0,
    })),
    retrySave: vi.fn(async () => undefined),
    reloadAfterConflict: vi.fn(async () => undefined),
    discardChanges: vi.fn(async () => undefined),
    saveAsCopy: vi.fn(async () => undefined),
    toggleMeasure: vi.fn(),
    setMeasureMode: vi.fn(),
    addMeasurePoint: vi.fn(),
    finishMeasure: vi.fn(),
    clearMeasure: vi.fn(),
    beginStroke: vi.fn(),
    addStrokePoint: vi.fn(),
    addStrokePoints: vi.fn(),
    commitStroke: vi.fn(),
    cancelStroke: vi.fn(),
    startPath: vi.fn(),
    addPathPoint: vi.fn(),
    commitPath: vi.fn(),
    cancelPath: vi.fn(),
    placeLabel: vi.fn(),
    placeStamp: vi.fn(),
    beginErase: vi.fn(),
    addErasePoints: vi.fn(),
    commitErase: vi.fn(),
    cancelErase: vi.fn(),
    beginArea: vi.fn(),
    addAreaPoints: vi.fn(),
    commitArea: vi.fn(),
    cancelArea: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    captureThumbnail: vi.fn(),
    ...overrides,
  };
}

function viewElement(
  overrides: Partial<MapEditorRasterViewProps> = {},
): ReactElement {
  return (
    <I18nProvider locale="es">
      <MapEditorRasterView
        detail={makeDetail()}
        status="empty"
        camera={fitCamera(SIZE, VIEWPORT)}
        viewport={VIEWPORT}
        actions={makeCameraActions()}
        documentState={makeState()}
        documentActions={makeDocumentActions()}
        conflictBanner={null}
        onResolveConflict={vi.fn()}
        setCanvasRef={vi.fn()}
        setOperationsCanvasRef={vi.fn()}
        setContainerRef={vi.fn()}
        onBack={vi.fn()}
        {...overrides}
      />
    </I18nProvider>
  );
}

function renderView(
  overrides: Partial<MapEditorRasterViewProps> = {},
): ReturnType<typeof render> {
  return render(viewElement(overrides));
}

describe('editor raster: panel de capas', () => {
  it('lista las seis capas de arriba abajo con visibilidad, bloqueo y opacidad', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    const { container } = renderView({ documentActions: actions });
    const panel = screen.getByRole('complementary', {
      name: COPY.layers.panelLabel,
    });
    const rows = within(panel).getAllByRole('listitem');

    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveAttribute('data-layer-id', 'annotations');
    expect(rows[0]).toHaveAttribute('data-visible', 'true');
    expect(rows[0]).toHaveAttribute('data-locked', 'false');
    expect(rows[5]).toHaveAttribute('data-layer-id', 'terrain');

    await user.click(
      within(rows[0] as HTMLElement).getByRole('button', {
        name: COPY.layers.hideNamed('Anotaciones'),
      }),
    );
    expect(actions.setLayerVisible).toHaveBeenCalledWith('annotations', false);

    await user.click(
      within(rows[0] as HTMLElement).getByRole('button', {
        name: COPY.layers.lockNamed('Anotaciones'),
      }),
    );
    expect(actions.setLayerLocked).toHaveBeenCalledWith('annotations', true);

    const opacity = rows[0]?.querySelector(
      '[data-layer-action="opacity"]',
    ) as HTMLInputElement;

    fireEvent.change(opacity, { target: { value: '40' } });
    expect(actions.setLayerOpacity).toHaveBeenCalledWith('annotations', 0.4);

    // La primera fila está arriba del todo: no puede subir y sí bajar.
    expect(
      within(rows[0] as HTMLElement).getByRole('button', {
        name: COPY.layers.moveUpNamed('Anotaciones'),
      }),
    ).toBeDisabled();
    await user.click(
      within(rows[0] as HTMLElement).getByRole('button', {
        name: COPY.layers.moveDownNamed('Anotaciones'),
      }),
    );
    expect(actions.moveLayer).toHaveBeenCalledWith('annotations', 'down');

    expect(
      container.querySelector('[data-raster-panel="true"]'),
    ).not.toBeNull();
    // La cabecera resume las capas visibles; la nota de ayuda se retiró (#478).
    expect(panel).toHaveTextContent(COPY.layers.summary('6', '6'));
    expect(panel).not.toHaveTextContent(COPY.layers.orderNote);
    expect(rows[0]).not.toHaveTextContent(COPY.layers.hidden);
    expect(rows[0]).not.toHaveTextContent(COPY.layers.locked);
    expect(rows[0]).toHaveTextContent(COPY.layers.opacityValue('100'));
  });

  it('permite ordenar con Alt+↑ y Alt+↓ desde una fila', () => {
    const actions = makeDocumentActions();

    const { container } = renderView({ documentActions: actions });
    const row = container.querySelector(
      '[data-layer-id="routes"]',
    ) as HTMLElement;
    const moveDown = row.querySelector(
      '[data-layer-action="move-down"]',
    ) as HTMLButtonElement;

    fireEvent.keyDown(moveDown, { key: 'ArrowDown', altKey: true });
    expect(actions.moveLayer).toHaveBeenCalledWith('routes', 'down');

    fireEvent.keyDown(moveDown, { key: 'ArrowUp', altKey: true });
    expect(actions.moveLayer).toHaveBeenCalledWith('routes', 'up');
  });

  it('marca la capa activa y permite seleccionar otra con clic y teclado', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    const { container } = renderView({ documentActions: actions });
    const terrain = container.querySelector(
      '[data-layer-id="terrain"]',
    ) as HTMLElement;
    const water = container.querySelector(
      '[data-layer-id="water"]',
    ) as HTMLElement;
    const terrainSelect = within(terrain).getByRole('button', {
      name: COPY.layers.selectNamed('Terreno'),
    });
    const waterSelect = within(water).getByRole('button', {
      name: COPY.layers.selectNamed('Agua'),
    });

    expect(terrain).toHaveAttribute('data-active', 'true');
    expect(terrainSelect).toHaveAttribute('aria-pressed', 'true');
    expect(terrainSelect).toHaveAttribute(
      'aria-describedby',
      'wc-raster-layer-status-terrain',
    );
    expect(terrain).toHaveTextContent(COPY.layers.active);
    expect(water).toHaveAttribute('data-active', 'false');
    expect(waterSelect).toHaveAttribute('aria-pressed', 'false');

    await user.click(waterSelect);
    expect(actions.setActiveLayer).toHaveBeenCalledWith('water');

    // Teclado: Enter y Espacio sobre el botón de selección enfocado.
    await user.keyboard('{Enter}');
    expect(actions.setActiveLayer).toHaveBeenCalledTimes(2);

    const routes = container.querySelector(
      '[data-layer-id="routes"]',
    ) as HTMLElement;
    const routesSelect = within(routes).getByRole('button', {
      name: COPY.layers.selectNamed('Caminos'),
    });

    routesSelect.focus();
    await user.keyboard(' ');
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('routes');
  });

  it.each(ACTIVE_STATUS_CASES)(
    'describe la capa activa $description sin deshabilitar su selección',
    ({ layer, status, labels }) => {
      const actions = makeDocumentActions();
      const { container } = renderView({
        documentActions: actions,
        documentState: makeState({
          document: makeDocumentWithLayers({ terrain: layer }),
          activeLayerStatus: status,
        }),
      });
      const row = container.querySelector(
        '[data-layer-id="terrain"]',
      ) as HTMLElement;
      const select = within(row).getByRole('button', {
        name: COPY.layers.selectNamed('Terreno'),
      });
      const stateText = row.querySelector('[data-layer-state]') as HTMLElement;

      expect(row).toHaveTextContent(COPY.layers.active);
      expect(row).toHaveTextContent(COPY.layers.notEditable);

      for (const label of labels) {
        expect(row).toHaveTextContent(label);
      }

      expect(stateText.id).toBe('wc-raster-layer-status-terrain');
      expect(select).toBeEnabled();
      expect(select).toHaveAttribute('aria-pressed', 'true');
      expect(select).toHaveAttribute('aria-describedby', stateText.id);
      expect(select).toHaveAccessibleDescription(
        new RegExp(COPY.layers.notEditable),
      );

      // Seleccionar la capa activa no altera su visibilidad, bloqueo ni opacidad.
      fireEvent.click(select);
      expect(actions.setActiveLayer).toHaveBeenCalledWith('terrain');
      expect(actions.setLayerVisible).not.toHaveBeenCalled();
      expect(actions.setLayerLocked).not.toHaveBeenCalled();
      expect(actions.setLayerOpacity).not.toHaveBeenCalled();
    },
  );

  it('mantiene la capa activa al reordenar las filas', () => {
    const reordered = [...createDefaultMapV4Layers()].reverse();
    const { container } = renderView({
      documentState: makeState({
        document: createEmptyMapDocumentV4({ layers: reordered }),
      }),
    });
    const activeRows = container.querySelectorAll(
      '.wc-raster-editor__layer[data-active="true"]',
    );

    expect(activeRows).toHaveLength(1);
    expect(activeRows[0]).toHaveAttribute('data-layer-id', 'terrain');
  });
});

describe('editor raster: escala del lienzo', () => {
  it('valida la escala, la envía y resume el tamaño en el mapa', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    const { container } = renderView({ documentActions: actions });
    const input = openScaleField(container);

    expect(screen.getByText(COPY.scale.hint)).toBeInTheDocument();
    expect(
      container.querySelector('[data-raster-scale-summary]'),
    ).toHaveTextContent(/Mapa:/);

    await user.clear(input);
    await user.type(input, '2');

    // No se guarda ni se anuncia en cada pulsación.
    expect(actions.setMetersPerPixel).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(actions.setMetersPerPixel).toHaveBeenCalled();
    expect(vi.mocked(actions.setMetersPerPixel).mock.calls.at(-1)?.[0]).toBe(2);

    await user.clear(input);
    await user.type(input, '0');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByRole('alert')).toHaveTextContent(COPY.scale.invalid);
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('rechaza una escala que redondea a cero y no toca el documento', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    const { container } = renderView({ documentActions: actions });
    const input = openScaleField(container);

    await user.clear(input);
    await user.type(input, '0.000000001');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByRole('alert')).toHaveTextContent(COPY.scale.invalid);
    expect(actions.setMetersPerPixel).not.toHaveBeenCalled();
  });

  it('muestra «< 1 m» en escalas que producirían un tamaño cero', () => {
    const { container } = renderView({
      documentState: makeState({
        document: createEmptyMapDocumentV4({
          canvas: { metersPerPixel: 0.000001 },
        }),
      }),
    });

    openScaleField(container);

    expect(
      container.querySelector('[data-raster-scale-summary]'),
    ).toHaveTextContent('< 1 m');
  });

  it('conserva el borrador al cerrar el popover y lo descarta al cancelar', () => {
    const actions = makeDocumentActions();
    const { container } = renderView({ documentActions: actions });
    let input = openScaleField(container);

    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(
      screen.queryByRole('group', { name: COPY.scale.title }),
    ).not.toBeInTheDocument();

    input = openScaleField(container);

    // El borrador sobrevive al cierre: aún no se ha confirmado nada.
    expect(input).toHaveValue(3);
    expect(actions.setMetersPerPixel).not.toHaveBeenCalled();

    fireEvent.click(
      container.querySelector(
        '[data-raster-action="scale-cancel"]',
      ) as HTMLElement,
    );

    expect(input).toHaveValue(1);
    expect(actions.setMetersPerPixel).not.toHaveBeenCalled();
  });

  it('oculta la escala gráfica en el popover cuando la cámara no tiene escala válida', () => {
    const { container } = renderView({
      camera: { centerX: 1_024, centerY: 576, scale: 0 },
    });

    openScaleField(container);

    expect(
      screen.queryByText(messages.maps.editor.scale.label),
    ).not.toBeInTheDocument();
  });

  it('oculta la escala gráfica con metros por píxel no positivos', () => {
    const { container } = renderView({
      documentState: makeState({
        document: createEmptyMapDocumentV4({
          canvas: { metersPerPixel: 0 },
        }),
      }),
    });

    openScaleField(container);

    expect(
      screen.queryByText(messages.maps.editor.scale.label),
    ).not.toBeInTheDocument();
  });
});

describe('editor raster: guardado y conflictos', () => {
  it('muestra el estado de guardado y despacha Guardar y Ctrl+S', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const state = makeState({
      save: {
        state: 'dirty',
        revision: 1,
        dirty: true,
        lastSavedAt: null,
        attempts: 0,
      },
    });

    const { unmount } = renderView({
      documentState: state,
      documentActions: actions,
    });

    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-save-state',
      'dirty',
    );

    await user.click(screen.getByRole('button', { name: COPY.toolbar.save }));
    expect(actions.saveNow).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(actions.saveNow).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('Ctrl+S guarda también con el foco en el campo de escala', () => {
    const actions = makeDocumentActions();

    const { container } = renderView({ documentActions: actions });
    const input = openScaleField(container);

    input.focus();
    expect(input).toHaveFocus();

    fireEvent.keyDown(input, { key: 's', ctrlKey: true });

    expect(actions.saveNow).toHaveBeenCalledTimes(1);
  });

  it('en error de guardado ofrece reintentar sin perder los cambios', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({
        save: {
          state: 'error',
          revision: 1,
          dirty: true,
          lastSavedAt: null,
          attempts: 4,
        },
      }),
      documentActions: actions,
    });

    const retry = screen.getByRole('button', {
      name: messages.maps.editor.save.retry,
    });

    await user.click(retry);
    expect(actions.retrySave).toHaveBeenCalledTimes(1);
  });

  it('el conflicto bloquea Guardar, explica el bloqueo y vive dentro de la raíz', () => {
    const actions = makeDocumentActions();
    const { container } = renderView({
      documentState: makeState({
        conflictRevision: 4,
        save: {
          state: 'conflict',
          revision: 4,
          dirty: true,
          lastSavedAt: null,
          attempts: 0,
        },
      }),
      documentActions: actions,
      conflictBanner: <div data-testid="banner-in-root" />,
      onResolveConflict: vi.fn(),
    });
    const root = screen.getByTestId('raster-editor');
    const save = screen.getByRole('button', { name: COPY.toolbar.save });

    expect(root).toHaveAttribute('data-conflict', 'true');
    expect(save).toBeDisabled();
    expect(save).toHaveAttribute('title', COPY.save.conflictBlocked);
    expect(save).toHaveAttribute('aria-describedby');
    expect(
      container.querySelector('[data-testid="banner-in-root"]'),
    ).not.toBeNull();
    expect(root).toContainElement(
      container.querySelector('[data-testid="banner-in-root"]'),
    );
  });

  it('reabre el banner con «Resolver conflicto» tras «Seguir editando»', async () => {
    const user = userEvent.setup();
    const onResolveConflict = vi.fn();

    renderView({
      documentState: makeState({
        conflictRevision: 4,
        save: {
          state: 'conflict',
          revision: 4,
          dirty: true,
          lastSavedAt: null,
          attempts: 0,
        },
      }),
      conflictBanner: null,
      onResolveConflict,
    });

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.save.resolveConflict,
      }),
    );

    expect(onResolveConflict).toHaveBeenCalledTimes(1);
  });
});

describe('editor raster: medida', () => {
  it('con Medir activo, el clic izquierdo añade un punto del documento', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({
        measure: {
          active: true,
          mode: 'distance',
          points: [],
          finished: false,
        },
      }),
      documentActions: actions,
    });

    const surface = screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 1,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.addMeasurePoint).toHaveBeenCalledTimes(1);
    const point = vi.mocked(actions.addMeasurePoint).mock.calls[0]?.[0];

    expect(point?.x).toBeGreaterThan(0);
    expect(point?.y).toBeGreaterThan(0);
    expect(point?.x).toBeLessThanOrEqual(SIZE.width);
    expect(point?.y).toBeLessThanOrEqual(SIZE.height);
    // No se inicia paneo al medir.
    expect(surface).toHaveAttribute('data-panning', 'false');
  });

  it('Mayús+Intro termina la medida y Esc la cancela', () => {
    const actions = makeDocumentActions();
    const state = makeState({
      measure: {
        active: true,
        mode: 'area',
        points: [
          { x: 10, y: 10 },
          { x: 100, y: 10 },
          { x: 100, y: 100 },
        ],
        finished: false,
      },
    });

    renderView({ documentState: state, documentActions: actions });

    const surface = screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });

    fireEvent.keyDown(surface, { key: 'Enter', shiftKey: true });
    expect(actions.finishMeasure).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(surface, { key: 'Escape' });
    expect(actions.clearMeasure).toHaveBeenCalledTimes(1);
  });

  it('permite medir solo con teclado: mira con Alt+flechas e Intro añade', () => {
    const actions = makeDocumentActions();

    const { container } = renderView({
      documentState: makeState({
        measure: {
          active: true,
          mode: 'distance',
          points: [],
          finished: false,
        },
      }),
      documentActions: actions,
    });

    const surface = screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });

    expect(
      container.querySelector('[data-raster-measure-cursor]'),
    ).not.toBeNull();

    fireEvent.keyDown(surface, { key: 'ArrowRight', altKey: true });
    fireEvent.keyDown(surface, {
      key: 'ArrowDown',
      altKey: true,
      shiftKey: true,
    });
    fireEvent.keyDown(surface, { key: 'Enter' });

    expect(actions.addMeasurePoint).toHaveBeenCalledTimes(1);
    const point = vi.mocked(actions.addMeasurePoint).mock.calls[0]?.[0];

    const scale = fitCamera(SIZE, VIEWPORT).scale;

    // Parte del centro y avanza 10 px de pantalla en X y 50 con Shift en Y.
    expect(point?.x).toBeCloseTo(1_024 + 10 / scale, 5);
    expect(point?.y).toBeCloseTo(576 + 50 / scale, 5);

    fireEvent.keyDown(surface, { key: 'Enter', shiftKey: true });
    expect(actions.finishMeasure).toHaveBeenCalledTimes(1);
  });

  it('una medida terminada ofrece borrarla y el contador usa singular', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({
        measure: {
          active: true,
          mode: 'distance',
          points: [{ x: 0, y: 0 }],
          finished: true,
        },
      }),
      documentActions: actions,
    });

    expect(screen.getByText('1 punto')).toBeInTheDocument();
    expect(screen.getByText(COPY.measure.finishedLabel)).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: COPY.measure.clearAction }),
    );
    expect(actions.clearMeasure).toHaveBeenCalledTimes(1);
  });

  it('el selector de modo responde a las flechas y mantiene el foco', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({
        measure: {
          active: true,
          mode: 'distance',
          points: [],
          finished: false,
        },
      }),
      documentActions: actions,
    });

    fireEvent.keyDown(
      screen.getByRole('radiogroup', {
        name: messages.maps.editor.measure.modeGroup,
      }),
      { key: 'ArrowRight' },
    );

    expect(actions.setMeasureMode).toHaveBeenCalledWith('area');
  });

  it('ignora clics fuera del papel y recalcula la lectura al cambiar la escala', () => {
    const actions = makeDocumentActions();
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    const { container, rerender } = renderView({
      documentState: makeState({
        measure: { active: true, mode: 'distance', points, finished: true },
      }),
      documentActions: actions,
    });
    const readout = () =>
      container.querySelector('[data-raster-measure-readout]');

    expect(readout()).toHaveAttribute('data-measure-meters', '100.000');

    rerender(
      <I18nProvider locale="es">
        <MapEditorRasterView
          detail={makeDetail()}
          status="empty"
          camera={fitCamera(SIZE, VIEWPORT)}
          viewport={VIEWPORT}
          actions={makeCameraActions()}
          documentState={makeState({
            document: createEmptyMapDocumentV4({
              canvas: { metersPerPixel: 2 },
            }),
            measure: { active: true, mode: 'distance', points, finished: true },
          })}
          documentActions={actions}
          conflictBanner={null}
          onResolveConflict={vi.fn()}
          setCanvasRef={vi.fn()}
          setOperationsCanvasRef={vi.fn()}
          setContainerRef={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(readout()).toHaveAttribute('data-measure-meters', '200.000');

    const surface = screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 2,
      clientX: 100_000,
      clientY: 100_000,
    });
    expect(actions.addMeasurePoint).not.toHaveBeenCalled();
  });

  it('M alterna la herramienta y el overlay pinta puntos y lectura', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({
        measure: {
          active: true,
          mode: 'distance',
          points: [
            { x: 0, y: 0 },
            { x: 2_048, y: 1_152 },
          ],
          finished: true,
        },
      }),
      documentActions: actions,
    });

    expect(
      document.querySelector('[data-raster-measure="overlay"]'),
    ).not.toBeNull();
    expect(
      document.querySelectorAll('.wc-raster-editor__measure-point'),
    ).toHaveLength(2);
    expect(screen.getByText(/Distancia:/)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'm' });
    expect(actions.toggleMeasure).toHaveBeenCalledTimes(1);
  });

  it('en modo área pinta el polígono y anuncia área y perímetro', () => {
    renderView({
      documentState: makeState({
        measure: {
          active: true,
          mode: 'area',
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 100 },
          ],
          finished: true,
        },
      }),
    });

    expect(
      document.querySelector('.wc-raster-editor__measure-area'),
    ).not.toBeNull();
    expect(screen.getByText(/Área:/)).toBeInTheDocument();
  });
});

describe('editor raster: cursor del pincel', () => {
  const RING_CLASS = {
    outer: 'wc-raster-editor__brush-cursor-ring--outer',
    inner: 'wc-raster-editor__brush-cursor-ring--inner',
    dot: 'wc-raster-editor__brush-cursor-dot',
  } as const;

  function surface(): HTMLElement {
    return screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });
  }

  /** Activa la herramienta de borrado: es una de las que llevan pincel. */
  function activateErase(): void {
    fireEvent.click(screen.getByRole('button', { name: COPY.toolbar.erase }));
  }

  function movePointer(clientX: number, clientY: number): void {
    fireEvent.pointerMove(surface(), { pointerId: 3, clientX, clientY });
  }

  function brushCursor(container: HTMLElement): SVGSVGElement | null {
    return container.querySelector<SVGSVGElement>('[data-raster-brush-cursor]');
  }

  function brushRing(
    container: HTMLElement,
    part: keyof typeof RING_CLASS,
  ): SVGCircleElement {
    const ring = container.querySelector<SVGCircleElement>(
      `.${RING_CLASS[part]}`,
    );

    if (ring === null) {
      throw new Error(`Falta el aro ${part} del cursor del pincel.`);
    }

    return ring;
  }

  /**
   * Cuerpo declarado de un bloque CSS. jsdom no calcula layout ni aplica la
   * hoja, así que los contratos solo de estilo (como `pointer-events`) se fijan
   * leyendo el archivo; la comprobación visual pertenece al arnés de e2e.
   */
  function cssBlock(selector: string): string {
    const css = readFileSync('src/renderer/styles/raster-editor.css', 'utf8');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    return new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  }

  it('aparece con aro y punto central al mover el puntero con una herramienta de dibujo', () => {
    const { container } = renderView();

    // Con la herramienta neutra (navegar) no hay aro.
    movePointer(400, 250);
    expect(brushCursor(container)).toBeNull();

    activateErase();
    movePointer(400, 250);

    const cursor = brushCursor(container);

    expect(cursor).not.toBeNull();
    expect(cursor).toHaveAttribute(
      'data-raster-brush-cursor-size',
      String(RASTER_BRUSH_PRESET.size),
    );
    expect(brushRing(container, 'outer')).toHaveAttribute('cx', '400');
    expect(brushRing(container, 'outer')).toHaveAttribute('cy', '250');
    expect(brushRing(container, 'inner')).toHaveAttribute('cx', '400');
    expect(brushRing(container, 'dot')).toHaveAttribute('cx', '400');
    expect(brushRing(container, 'dot')).toHaveAttribute('cy', '250');
    expect(
      Number(brushRing(container, 'dot').getAttribute('r')),
    ).toBeGreaterThan(0);

    // Sigue al puntero, también en los bordes del lienzo.
    movePointer(0, 0);
    expect(brushRing(container, 'outer')).toHaveAttribute('cx', '0');
    expect(brushRing(container, 'outer')).toHaveAttribute('cy', '0');

    movePointer(VIEWPORT.width, VIEWPORT.height);
    expect(brushRing(container, 'outer')).toHaveAttribute(
      'cx',
      String(VIEWPORT.width),
    );
    expect(brushRing(container, 'outer')).toHaveAttribute(
      'cy',
      String(VIEWPORT.height),
    );
  });

  it('el diámetro del aro sigue al tamaño del pincel y al zoom, con sus extremos', () => {
    const view = renderView({
      camera: { centerX: SIZE.width / 2, centerY: SIZE.height / 2, scale: 0.5 },
      documentState: makeState({
        brush: { ...RASTER_BRUSH_PRESET, size: 40 },
      }),
    });

    activateErase();
    movePointer(300, 200);

    expect(
      Number(brushRing(view.container, 'outer').getAttribute('r')),
    ).toBeCloseTo(10, 5);

    // Al cambiar zoom y tamaño en caliente, el aro se recalcula.
    view.rerender(
      viewElement({
        camera: { centerX: SIZE.width / 2, centerY: SIZE.height / 2, scale: 2 },
        documentState: makeState({
          brush: { ...RASTER_BRUSH_PRESET, size: 40 },
        }),
      }),
    );

    expect(brushCursor(view.container)).toHaveAttribute(
      'data-raster-brush-cursor-size',
      '40',
    );
    expect(
      Number(brushRing(view.container, 'outer').getAttribute('r')),
    ).toBeCloseTo(40, 5);

    view.unmount();

    // Extremos del pincel (0,5–1024 en el hook) y del zoom (10 %–800 %).
    const cases: ReadonlyArray<{
      readonly size: number;
      readonly scale: number;
    }> = [
      { size: 0.5, scale: RASTER_MIN_SCALE },
      { size: 1_024, scale: RASTER_MAX_SCALE },
    ];

    for (const { size, scale } of cases) {
      const current = renderView({
        camera: {
          centerX: SIZE.width / 2,
          centerY: SIZE.height / 2,
          scale,
        },
        documentState: makeState({
          brush: { ...RASTER_BRUSH_PRESET, size },
        }),
      });

      activateErase();
      movePointer(300, 200);

      expect(brushCursor(current.container)).toHaveAttribute(
        'data-raster-brush-cursor-size',
        String(size),
      );
      expect(
        Number(brushRing(current.container, 'outer').getAttribute('r')),
      ).toBeCloseTo((size * scale) / 2, 5);
      expect(
        Number(brushRing(current.container, 'inner').getAttribute('r')),
      ).toBeCloseTo((size * scale) / 2, 5);
      current.unmount();
    }
  });

  it('se oculta con la herramienta de medir y al volver a navegar', () => {
    const measuring = renderView({
      documentState: makeState({
        measure: {
          active: true,
          mode: 'distance',
          points: [],
          finished: false,
        },
      }),
    });

    movePointer(400, 250);
    expect(brushCursor(measuring.container)).toBeNull();
    measuring.unmount();

    const { container } = renderView();

    activateErase();
    movePointer(400, 250);
    expect(brushCursor(container)).not.toBeNull();

    // Volver a pulsar Borrar sale del modo: la herramienta pasa a navegar.
    activateErase();
    expect(brushCursor(container)).toBeNull();
  });

  it('se oculta al salir del lienzo', () => {
    const { container } = renderView();

    activateErase();
    movePointer(400, 250);
    expect(brushCursor(container)).not.toBeNull();

    fireEvent.pointerLeave(surface());
    expect(brushCursor(container)).toBeNull();
  });

  it('se oculta durante el paneo y vuelve al soltar', () => {
    const { container } = renderView();

    activateErase();
    movePointer(400, 250);

    fireEvent.pointerDown(surface(), {
      button: 1,
      pointerId: 5,
      clientX: 400,
      clientY: 250,
    });
    expect(surface()).toHaveAttribute('data-panning', 'true');

    movePointer(420, 270);
    expect(brushCursor(container)).toBeNull();

    fireEvent.pointerUp(surface(), {
      button: 1,
      pointerId: 5,
      clientX: 420,
      clientY: 270,
    });
    expect(surface()).toHaveAttribute('data-panning', 'false');
    expect(brushCursor(container)).not.toBeNull();
  });

  it('no intercepta punteros: capa propia, oculta a accesibilidad y pointer-events none', () => {
    const { container } = renderView();

    activateErase();
    movePointer(400, 250);

    const cursor = brushCursor(container);

    expect(cursor).toHaveClass('wc-raster-editor__brush-cursor');
    expect(cursor).toHaveAttribute('aria-hidden', 'true');
    // El aro vive dentro de la superficie que recibe los gestos.
    expect(surface().contains(cursor)).toBe(true);
    expect(cssBlock('.wc-raster-editor__brush-cursor')).toMatch(
      /pointer-events:\s*none/,
    );
  });
});

describe('editor raster: página con salida y conflicto', () => {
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

  beforeEach(() => {
    vi.mocked(exportRasterMapPng).mockResolvedValue({
      status: 'ready',
      content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      suggestedName: 'Costa raster',
    });
    vi.mocked(exportRasterMapThumbnail).mockResolvedValue({
      status: 'ready',
      content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });

    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        maps: {
          save: vi.fn(async () => ({
            ok: true,
            data: {
              status: 'saved',
              map: makeDetail({ revision: 2 }),
            },
          })),
          get: vi.fn(async () => ({ ok: true, data: makeDetail() })),
          create: vi.fn(async () => ({
            ok: true,
            data: { status: 'created', map: makeDetail() },
          })),
          export: vi.fn(async () => ({
            ok: true,
            data: { status: 'saved', fileName: 'Costa raster.png' },
          })),
          setThumbnail: vi.fn(async () => ({
            ok: true,
            data: { status: 'saved', map: makeDetail({ revision: 2 }) },
          })),
        },
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // La salida vive en el shell (tira de pestañas y Atrás global): la cabecera
  // del editor ya no pinta un «Volver» persistente. El diálogo de salida con
  // cambios se cubre desde la guardia de cierre de la pestaña.
  it('no muestra un botón «Volver» persistente en la cabecera', () => {
    render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(
      screen.queryByRole('button', { name: messages.maps.editor.back }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Costa raster' }),
    ).toBeInTheDocument();
  });

  it('un conflicto de revisión muestra el banner sin sobrescribir', async () => {
    const save = vi.fn(async () => ({
      ok: true,
      data: { status: 'conflict', revision: 5 },
    }));

    window.worldCraft.maps.save = save as never;

    const { container } = render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={vi.fn()}
        />
      </I18nProvider>,
    );

    const scale = openScaleField(container);

    fireEvent.change(scale, { target: { value: '2' } });
    fireEvent.keyDown(scale, { key: 'Enter' });

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() => {
      expect(screen.getByTestId('raster-editor')).toHaveAttribute(
        'data-conflict',
        'true',
      );
    });
    expect(
      screen.getByRole('alert', {
        name: messages.maps.editor.conflict.title,
      }),
    ).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: COPY.toolbar.save }),
    ).toBeDisabled();
  });

  it('Ctrl+S con foco en escala confirma el borrador y guarda el valor nuevo', async () => {
    const save = vi.fn(async () => ({
      ok: true,
      data: { status: 'saved', map: makeDetail({ revision: 2 }) },
    }));

    window.worldCraft.maps.save = save as never;

    const { container } = render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={vi.fn()}
        />
      </I18nProvider>,
    );

    const input = openScaleField(container);

    fireEvent.change(input, { target: { value: '5' } });
    input.focus();
    fireEvent.keyDown(input, { key: 's', ctrlKey: true });

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      bounds: null,
      document: { canvas: { metersPerPixel: 5 } },
    });
  });

  it('Ctrl+S guarda y actualiza la miniatura tras el guardado explícito', async () => {
    const { container } = render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={vi.fn()}
        />
      </I18nProvider>,
    );

    const input = openScaleField(container);

    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByTestId('raster-editor')).toHaveAttribute(
        'data-save-state',
        'dirty',
      );
    });

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() => {
      expect(screen.getByTestId('raster-editor')).toHaveAttribute(
        'data-save-state',
        'saved',
      );
    });

    await waitFor(() => {
      expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalled();
    });

    expect(exportRasterMapThumbnail).toHaveBeenCalled();
    expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalledWith({
      worldId: 'world-1',
      id: 'map-raster',
      content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });
    expect(
      screen.getByText(messages.maps.viewer.thumbnail.success),
    ).toHaveAttribute('data-raster-thumbnail-state', 'success');
  });

  it('entrega el documento vivo al viewport y lo actualiza al editar', async () => {
    const user = userEvent.setup();
    const viewport = vi.mocked(useRasterViewport);

    viewport.mockClear();

    render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(viewport.mock.calls.at(-1)?.[0].document).toBe(DOCUMENT);

    const panel = screen.getByRole('complementary', {
      name: COPY.layers.panelLabel,
    });
    const annotationsRow = within(panel).getAllByRole('listitem')[0];

    await user.click(
      within(annotationsRow as HTMLElement).getByRole('button', {
        name: COPY.layers.hideNamed('Anotaciones'),
      }),
    );

    await waitFor(() => {
      expect(viewport.mock.calls.at(-1)?.[0].document).not.toBe(DOCUMENT);
    });

    const liveDocument = viewport.mock.calls.at(-1)?.[0].document;

    expect(
      liveDocument.layers.find((layer) => layer.id === 'annotations')?.visible,
    ).toBe(false);
  });

  it('«Seguir editando» oculta el banner y «Resolver conflicto» lo reabre', async () => {
    const user = userEvent.setup();

    window.worldCraft.maps.save = vi.fn(async () => ({
      ok: true,
      data: { status: 'conflict', revision: 5 },
    })) as never;

    const { container } = render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={vi.fn()}
        />
      </I18nProvider>,
    );

    const scale = openScaleField(container);

    fireEvent.change(scale, { target: { value: '2' } });
    fireEvent.keyDown(scale, { key: 'Enter' });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() => {
      expect(screen.getByTestId('raster-editor')).toHaveAttribute(
        'data-conflict',
        'true',
      );
    });

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.conflict.keepEditing,
      }),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.save.resolveConflict,
      }),
    );
    expect(
      screen.getByRole('alert', {
        name: messages.maps.editor.conflict.title,
      }),
    ).toBeInTheDocument();
  });

  it('exporta el documento raster como PNG, anuncia el archivo y captura la miniatura', async () => {
    const user = userEvent.setup();
    const onNotify = vi.fn();
    const exportMap = vi.fn(async () => ({
      ok: true as const,
      data: { status: 'saved' as const, fileName: 'Costa raster.png' },
    }));

    window.worldCraft.maps.export = exportMap as never;

    render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={onNotify}
        />
      </I18nProvider>,
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.export.submit,
      }),
    );

    await waitFor(() => {
      expect(exportMap).toHaveBeenCalledTimes(1);
    });

    expect(exportMap).toHaveBeenCalledWith(
      expect.objectContaining({
        format: 'png',
        suggestedName: 'Costa raster',
      }),
    );
    expect(onNotify).toHaveBeenCalledWith(
      'success',
      messages.maps.editor.export.success('Costa raster.png'),
    );
    await waitFor(() => {
      expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalledWith({
        worldId: 'world-1',
        id: 'map-raster',
        content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      });
    });
  });

  it('cancelar el diálogo nativo de exportación no muestra error ni captura la miniatura', async () => {
    const user = userEvent.setup();
    const onNotify = vi.fn();

    vi.mocked(exportRasterMapThumbnail).mockClear();
    window.worldCraft.maps.export = vi.fn(async () => ({
      ok: true as const,
      data: { status: 'cancelled' as const },
    })) as never;

    render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={onNotify}
        />
      </I18nProvider>,
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.export.submit,
      }),
    );

    await waitFor(() => {
      expect(window.worldCraft.maps.export).toHaveBeenCalledTimes(1);
    });
    // La exportación terminó (el botón deja de estar ocupado) sin capturar.
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: messages.maps.editor.export.submit,
        }),
      ).toBeEnabled();
    });
    expect(onNotify).not.toHaveBeenCalled();
    expect(exportRasterMapThumbnail).not.toHaveBeenCalled();
    expect(window.worldCraft.maps.setThumbnail).not.toHaveBeenCalled();
  });

  it('exportar dos veces sin cambios no duplica la captura de la miniatura', async () => {
    const user = userEvent.setup();

    vi.mocked(exportRasterMapThumbnail).mockClear();

    render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={vi.fn()}
        />
      </I18nProvider>,
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.export.submit,
      }),
    );

    await waitFor(() => {
      expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: messages.maps.editor.export.submit,
        }),
      ).toBeEnabled();
    });

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.export.submit,
      }),
    );

    await waitFor(() => {
      expect(window.worldCraft.maps.export).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: messages.maps.editor.export.submit,
        }),
      ).toBeEnabled();
    });

    // El documento no cambió: el segundo export no recaptura.
    expect(exportRasterMapThumbnail).toHaveBeenCalledTimes(1);
    expect(window.worldCraft.maps.setThumbnail).toHaveBeenCalledTimes(1);
  });

  it('un PNG que supera el máximo se rechaza sin llamar al canal', async () => {
    const user = userEvent.setup();
    const onNotify = vi.fn();
    const exportMap = vi.fn();

    vi.mocked(exportRasterMapPng).mockResolvedValue({ status: 'too-large' });
    window.worldCraft.maps.export = exportMap as never;

    render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={onNotify}
        />
      </I18nProvider>,
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.export.submit,
      }),
    );

    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledWith(
        'error',
        messages.maps.editor.export.tooLarge,
      );
    });
    expect(exportMap).not.toHaveBeenCalled();
  });

  it('un fallo de escritura del canal se comunica como error sin capturar la miniatura', async () => {
    const user = userEvent.setup();
    const onNotify = vi.fn();

    vi.mocked(exportRasterMapThumbnail).mockClear();
    window.worldCraft.maps.export = vi.fn(async () => ({
      ok: false as const,
      error: { code: 'INTERNAL_ERROR' as const },
    })) as never;

    render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail()}
          onBack={vi.fn()}
          onNotify={onNotify}
        />
      </I18nProvider>,
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.export.submit,
      }),
    );

    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledWith(
        'error',
        messages.maps.editor.export.writeError,
      );
    });
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: messages.maps.editor.export.submit,
        }),
      ).toBeEnabled();
    });
    expect(exportRasterMapThumbnail).not.toHaveBeenCalled();
    expect(window.worldCraft.maps.setThumbnail).not.toHaveBeenCalled();
  });

  describe('guardia al cerrar la pestaña', () => {
    const MAP_TAB: ShellTab = {
      kind: 'map',
      worldId: 'world-1',
      mapId: 'map-raster',
    };
    const MAP_KEY = tabKey(MAP_TAB);

    function renderShell(): ReturnType<
      typeof renderHook<ReturnType<typeof useShellTabs>, unknown>
    > {
      const shell = renderHook(() => useShellTabs());

      act(() => {
        shell.result.current.openTab(MAP_TAB);
      });

      return shell;
    }

    function isMapTabOpen(shell: ReturnType<typeof renderShell>): boolean {
      return shell.result.current.tabs.some((tab) => tabKey(tab) === MAP_KEY);
    }

    function renderPage(onBack: () => void): HTMLElement {
      const { container } = render(
        <I18nProvider locale="es">
          <MapEditorRasterPage
            world={makeWorld()}
            detail={makeDetail()}
            onBack={onBack}
            onNotify={vi.fn()}
          />
        </I18nProvider>,
      );

      return container;
    }

    async function makeDirty(container: HTMLElement): Promise<void> {
      const scale = openScaleField(container);

      fireEvent.change(scale, { target: { value: '2' } });
      fireEvent.keyDown(scale, { key: 'Enter' });
      await waitFor(() => {
        expect(screen.getByTestId('raster-editor')).toHaveAttribute(
          'data-save-state',
          'dirty',
        );
      });
    }

    it('cerrar con cambios abre el diálogo y veta el cierre; quedarse lo mantiene', async () => {
      const user = userEvent.setup();
      const shell = renderShell();
      const container = renderPage(vi.fn());

      await makeDirty(container);

      let closed = true;
      act(() => {
        closed = shell.result.current.requestCloseTab(MAP_KEY);
      });

      expect(closed).toBe(false);
      expect(screen.getByRole('dialog')).toHaveTextContent(
        messages.maps.editor.exit.title,
      );
      expect(isMapTabOpen(shell)).toBe(true);

      await user.click(
        screen.getByRole('button', { name: messages.maps.editor.exit.stay }),
      );

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(isMapTabOpen(shell)).toBe(true);
    });

    it('guardar y salir desde la guardia cierra la pestaña', async () => {
      const user = userEvent.setup();
      const shell = renderShell();
      const onBack = vi.fn(() => {
        shell.result.current.requestCloseTab(MAP_KEY);
      });
      const container = renderPage(onBack);

      await makeDirty(container);

      act(() => {
        shell.result.current.requestCloseTab(MAP_KEY);
      });
      await user.click(
        screen.getByRole('button', {
          name: messages.maps.editor.exit.saveAndExit,
        }),
      );

      await waitFor(() => {
        expect(onBack).toHaveBeenCalledTimes(1);
      });
      expect(window.worldCraft.maps.save).toHaveBeenCalled();
      expect(isMapTabOpen(shell)).toBe(false);
    });

    it('descartar y salir desde la guardia cierra la pestaña', async () => {
      const user = userEvent.setup();
      const shell = renderShell();
      const onBack = vi.fn(() => {
        shell.result.current.requestCloseTab(MAP_KEY);
      });
      const container = renderPage(onBack);

      await makeDirty(container);

      act(() => {
        shell.result.current.requestCloseTab(MAP_KEY);
      });
      await user.click(
        screen.getByRole('button', {
          name: messages.maps.editor.exit.discard,
        }),
      );
      // El descarte exige una segunda confirmación en el mismo diálogo.
      await user.click(
        screen.getByRole('button', {
          name: messages.maps.editor.exit.discard,
        }),
      );

      await waitFor(() => {
        expect(onBack).toHaveBeenCalledTimes(1);
      });
      expect(isMapTabOpen(shell)).toBe(false);
    });

    it('un mapa sin cambios se cierra directamente', () => {
      const shell = renderShell();

      renderPage(vi.fn());

      let closed = false;
      act(() => {
        closed = shell.result.current.requestCloseTab(MAP_KEY);
      });

      expect(closed).toBe(true);
      expect(isMapTabOpen(shell)).toBe(false);
    });

    it('al desmontar el editor se retira la guardia', () => {
      const shell = renderShell();
      const { unmount } = render(
        <I18nProvider locale="es">
          <MapEditorRasterPage
            world={makeWorld()}
            detail={makeDetail()}
            onBack={vi.fn()}
            onNotify={vi.fn()}
          />
        </I18nProvider>,
      );

      unmount();

      let closed = false;
      act(() => {
        closed = shell.result.current.requestCloseTab(MAP_KEY);
      });

      expect(closed).toBe(true);
    });

    it('un conflicto de guardado también pide confirmación al cerrar', async () => {
      window.worldCraft.maps.save = vi.fn(async () => ({
        ok: true,
        data: { status: 'conflict', revision: 5 },
      })) as never;

      const shell = renderShell();
      const container = renderPage(vi.fn());

      await makeDirty(container);

      fireEvent.keyDown(window, { key: 's', ctrlKey: true });

      await waitFor(() => {
        expect(screen.getByTestId('raster-editor')).toHaveAttribute(
          'data-conflict',
          'true',
        );
      });

      let closed = true;
      act(() => {
        closed = shell.result.current.requestCloseTab(MAP_KEY);
      });

      expect(closed).toBe(false);
      expect(screen.getByRole('dialog')).toHaveTextContent(
        messages.maps.editor.exit.title,
      );
      expect(isMapTabOpen(shell)).toBe(true);
    });
  });

  it('con la capa de terreno oculta, Tierra/Mar avisa y el pintado no crea trazo', async () => {
    const user = userEvent.setup();

    render(
      <I18nProvider locale="es">
        <MapEditorRasterPage
          world={makeWorld()}
          detail={makeDetail({
            document: makeDocumentWithLayers({ terrain: { visible: false } }),
          })}
          onBack={vi.fn()}
          onNotify={vi.fn()}
        />
      </I18nProvider>,
    );

    await user.click(
      screen.getByRole('button', { name: COPY.earthSea.toggle }),
    );

    expect(screen.getByRole('note')).toHaveTextContent(
      COPY.earthSea.layerUnavailable(COPY.layers.names.terrain),
    );

    fireEvent.pointerDown(
      screen.getByRole('group', { name: COPY.canvasLabel('Costa raster') }),
      { button: 0, pointerId: 5, clientX: 400, clientY: 250 },
    );

    // El hook descarta el inicio sobre una capa no editable: no hay trazo
    // activo ni, por tanto, operación nueva en el historial.
    expect(
      document.querySelector('[data-raster-stroke="overlay"]'),
    ).toBeNull();
  });
});

describe('editor raster: controles de pincel', () => {
  const LABEL = messages.maps.editor.label;

  /**
   * Abre el panel de propiedades: los ajustes avanzados del pincel viven ahí
   * y el panel arranca cerrado. Espera a que sus controles estén montados.
   */
  async function openProperties(
    user: ReturnType<typeof userEvent.setup>,
  ): Promise<void> {
    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.properties.title,
      }),
    );
    await screen.findByRole('slider', { name: LABEL.sizeLabel });
  }

  it('expone tamaño, color y opacidad accesibles dentro del grupo de pincel', async () => {
    const user = userEvent.setup();
    const { container } = renderView();

    await openProperties(user);

    const size = screen.getByRole('slider', { name: LABEL.sizeLabel });
    const opacity = screen.getByRole('slider', {
      name: COPY.layers.opacityShort,
    });
    const color = screen.getByLabelText(LABEL.colorLabel);
    const group = container.querySelector('[data-raster-brush="true"]');

    expect(size).toHaveAttribute('data-raster-brush', 'size');
    expect(opacity).toHaveAttribute('data-raster-brush', 'opacity');
    expect(color).toHaveAttribute('type', 'color');
    expect(color).toHaveAttribute('data-raster-brush', 'color');
    expect(group).toContainElement(size);
    expect(group).toContainElement(opacity);
    expect(group).toContainElement(color);

    // Sin trazo activo los controles reflejan el preset.
    expect((size as HTMLInputElement).value).toBe('24');
    expect((opacity as HTMLInputElement).value).toBe('80');
    expect((color as HTMLInputElement).value).toBe('#2e5b45');
  });

  it('despacha tamaño, opacidad y color a las acciones del documento', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });
    await openProperties(user);

    fireEvent.change(screen.getByRole('slider', { name: LABEL.sizeLabel }), {
      target: { value: '48' },
    });
    expect(actions.setBrushSize).toHaveBeenCalledWith(48);

    fireEvent.change(
      screen.getByRole('slider', { name: COPY.layers.opacityShort }),
      { target: { value: '35' } },
    );
    expect(actions.setBrushOpacity).toHaveBeenCalledWith(0.35);

    fireEvent.change(screen.getByLabelText(LABEL.colorLabel), {
      target: { value: '#ff8800' },
    });
    expect(actions.setBrushColor).toHaveBeenCalledWith('#ff8800');
  });

  it('la previsualización usa la instantánea del trazo, no la configuración actual', () => {
    const { container } = renderView({
      documentState: makeState({
        brush: {
          ...RASTER_BRUSH_PRESET,
          size: 90,
          color: '#ff0000',
          opacity: 0.1,
        },
        stroke: {
          active: true,
          layerId: 'terrain',
          mode: null,
          brush: RASTER_BRUSH_PRESET,
          points: [{ x: 100, y: 100 }],
        },
      }),
    });

    const overlay = container.querySelector('[data-raster-stroke="overlay"]');

    expect(overlay).toHaveAttribute('data-raster-stroke-size', '24');
    expect(overlay).toHaveAttribute('data-raster-stroke-color', '#2e5b45');
    expect(overlay).toHaveAttribute('data-raster-stroke-opacity', '0.8');
  });

  it('sin trazo activo los controles muestran la configuración actual', async () => {
    const user = userEvent.setup();
    const { container } = renderView({
      documentState: makeState({
        brush: {
          ...RASTER_BRUSH_PRESET,
          size: 48,
          color: '#ff8800',
          opacity: 0.35,
        },
      }),
    });

    await openProperties(user);

    expect(
      container.querySelector('[data-raster-stroke="overlay"]'),
    ).toBeNull();
    expect(
      (
        screen.getByRole('slider', {
          name: LABEL.sizeLabel,
        }) as HTMLInputElement
      ).value,
    ).toBe('48');
    expect(
      (
        screen.getByRole('slider', {
          name: COPY.layers.opacityShort,
        }) as HTMLInputElement
      ).value,
    ).toBe('35');
    expect(
      (screen.getByLabelText(LABEL.colorLabel) as HTMLInputElement).value,
    ).toBe('#ff8800');
  });
});

describe('editor raster: herramienta Tierra/Mar', () => {
  const earthSeaButton = (): HTMLElement =>
    screen.getByRole('button', { name: COPY.earthSea.toggle });
  const modeOption = (name: string): HTMLElement =>
    screen.getByRole('radio', { name });

  /** Vista con las mismas props que `renderView`, reutilizable en rerenders. */
  function viewElement(
    overrides: Partial<MapEditorRasterViewProps> = {},
  ) {
    return (
      <I18nProvider locale="es">
        <MapEditorRasterView
          detail={makeDetail()}
          status="empty"
          camera={fitCamera(SIZE, VIEWPORT)}
          viewport={VIEWPORT}
          actions={makeCameraActions()}
          documentState={makeState()}
          documentActions={makeDocumentActions()}
          conflictBanner={null}
          onResolveConflict={vi.fn()}
          setCanvasRef={vi.fn()}
          setOperationsCanvasRef={vi.fn()}
          setContainerRef={vi.fn()}
          onBack={vi.fn()}
          {...overrides}
        />
      </I18nProvider>
    );
  }

  it('Tierra fuerza terrain, Mar water y Suavizar conserva la capa con pincel suave', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    render(viewElement({ documentActions: actions }));

    const root = screen.getByTestId('raster-editor');

    await user.click(earthSeaButton());

    expect(
      screen.getByRole('radiogroup', { name: COPY.earthSea.modeGroup }),
    ).toBeInTheDocument();
    expect(modeOption(COPY.earthSea.land)).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(root).toHaveAttribute('data-earth-sea-mode', 'land');
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(1, 'terrain');

    await user.click(modeOption(COPY.earthSea.sea));

    expect(modeOption(COPY.earthSea.land)).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(modeOption(COPY.earthSea.sea)).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(root).toHaveAttribute('data-earth-sea-mode', 'sea');
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(2, 'water');

    await user.click(modeOption(COPY.earthSea.smooth));

    expect(root).toHaveAttribute('data-earth-sea-mode', 'smooth');
    // Suavizar no cambia de capa: aplica un pincel amplio y translúcido.
    expect(actions.setActiveLayer).toHaveBeenCalledTimes(2);
    expect(actions.setBrushSize).toHaveBeenLastCalledWith(128);
    expect(actions.setBrushOpacity).toHaveBeenLastCalledWith(0.2);
    expect(screen.getByText(COPY.earthSea.smoothHint)).toBeInTheDocument();

    await user.click(modeOption(COPY.earthSea.land));

    // Al abandonar Suavizar se restaura la configuración previa del pincel.
    expect(actions.setBrushSize).toHaveBeenLastCalledWith(
      RASTER_BRUSH_PRESET.size,
    );
    expect(actions.setBrushOpacity).toHaveBeenLastCalledWith(
      RASTER_BRUSH_PRESET.opacity,
    );
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('terrain');
  });

  it('las flechas ciclan el submodo y llevan el foco a la opción activa', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const frames: FrameRequestCallback[] = [];

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);

      return frames.length;
    });

    render(viewElement({ documentActions: actions }));

    await user.click(earthSeaButton());

    const group = screen.getByRole('radiogroup', {
      name: COPY.earthSea.modeGroup,
    });
    const flush = (): void => {
      for (const callback of frames.splice(0)) {
        callback(performance.now());
      }
    };

    expect(modeOption(COPY.earthSea.land)).toHaveAttribute('tabindex', '0');
    expect(modeOption(COPY.earthSea.sea)).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(group, { key: 'ArrowRight' });
    flush();

    expect(modeOption(COPY.earthSea.sea)).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(modeOption(COPY.earthSea.sea)).toHaveFocus();
    expect(modeOption(COPY.earthSea.sea)).toHaveAttribute('tabindex', '0');
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('water');

    fireEvent.keyDown(group, { key: 'ArrowRight' });
    flush();

    expect(modeOption(COPY.earthSea.smooth)).toHaveFocus();
    expect(actions.setBrushSize).toHaveBeenLastCalledWith(128);

    fireEvent.keyDown(group, { key: 'ArrowRight' });
    flush();

    expect(modeOption(COPY.earthSea.land)).toHaveFocus();

    // Flecha izquierda retrocede y da la vuelta desde el primero.
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    flush();

    expect(modeOption(COPY.earthSea.smooth)).toHaveFocus();
  });

  it('Escape sale de la herramienta y restaura la capa previa', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const { rerender } = render(
      viewElement({
        documentActions: actions,
        documentState: makeState({ activeLayerId: 'water' }),
      }),
    );

    await user.click(earthSeaButton());
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(1, 'terrain');

    // El hook real habría activado terrain; se sincroniza como en sellos.
    rerender(
      viewElement({
        documentActions: actions,
        documentState: makeState({ activeLayerId: 'terrain' }),
      }),
    );

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-earth-sea-active',
      'false',
    );
    expect(actions.setActiveLayer).toHaveBeenCalledTimes(2);
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(2, 'water');

    // En Suavizar, salir también devuelve el pincel a su configuración previa.
    await user.click(earthSeaButton());
    await user.click(modeOption(COPY.earthSea.smooth));
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(actions.setBrushSize).toHaveBeenLastCalledWith(
      RASTER_BRUSH_PRESET.size,
    );
    expect(actions.setBrushOpacity).toHaveBeenLastCalledWith(
      RASTER_BRUSH_PRESET.opacity,
    );
  });

  it('al salir de Bosque activado desde Tierra/Mar recupera la capa original', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const view = (activeLayerId: MapV4LayerId) =>
      viewElement({
        documentActions: actions,
        documentState: makeState({ activeLayerId }),
      });
    const { rerender } = render(view('water'));

    await user.click(earthSeaButton());
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('terrain');

    // El hook real habría activado terrain; se sincroniza como en sellos.
    rerender(view('terrain'));

    const forestButton = screen.getByRole('button', {
      name: COPY.toolbar.forest,
    });

    await user.click(forestButton);
    // El sello pinta en su capa (vegetación) sin perder la capa original.
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('vegetation');

    rerender(view('vegetation'));
    await user.click(forestButton);

    // Regresión #482: la capa previa a Tierra/Mar (agua) manda sobre terrain.
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('water');
  });

  it('al salir de la brocha de área activada desde Tierra/Mar recupera la capa original', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const view = (activeLayerId: MapV4LayerId) =>
      viewElement({
        documentActions: actions,
        documentState: makeState({ activeLayerId }),
      });
    const { rerender } = render(view('water'));

    await user.click(earthSeaButton());
    rerender(view('terrain'));

    const areaButton = screen.getByRole('button', { name: COPY.area.toggle });

    await user.click(areaButton);
    // La brocha arranca en su sello por defecto (bosque ⇒ vegetación).
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('vegetation');

    rerender(view('vegetation'));
    await user.click(areaButton);

    // Regresión #482: al cerrar la brocha vuelve el agua, no terrain.
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('water');
  });

  it('al salir de Etiqueta activada desde Tierra/Mar recupera la capa original', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const view = (activeLayerId: MapV4LayerId) =>
      viewElement({
        documentActions: actions,
        documentState: makeState({ activeLayerId }),
      });
    const { rerender } = render(view('water'));

    await user.click(earthSeaButton());
    rerender(view('terrain'));

    const labelButton = screen.getByRole('button', {
      name: messages.maps.editor.label.title,
    });

    await user.click(labelButton);
    // La etiqueta pinta en la capa de anotaciones.
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('annotations');

    rerender(view('annotations'));
    await user.click(labelButton);

    // Regresión #482: al cerrar la etiqueta vuelve el agua, no terrain.
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('water');
  });

  it('salir con el botón del rail restaura capa y pincel previos', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const view = (activeLayerId: MapV4LayerId) =>
      viewElement({
        documentActions: actions,
        documentState: makeState({ activeLayerId }),
      });
    const { rerender } = render(view('water'));

    await user.click(earthSeaButton());
    rerender(view('terrain'));
    await user.click(modeOption(COPY.earthSea.smooth));

    expect(actions.setBrushSize).toHaveBeenLastCalledWith(128);

    // El botón del rail pasa por la misma salida que Escape.
    await user.click(earthSeaButton());

    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-earth-sea-active',
      'false',
    );
    expect(actions.setActiveLayer).toHaveBeenLastCalledWith('water');
    expect(actions.setBrushSize).toHaveBeenLastCalledWith(
      RASTER_BRUSH_PRESET.size,
    );
    expect(actions.setBrushOpacity).toHaveBeenLastCalledWith(
      RASTER_BRUSH_PRESET.opacity,
    );
  });

  it('con una capa ajena a las máscaras avisa aunque sea editable', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const view = (activeLayerId: MapV4LayerId) =>
      viewElement({
        documentActions: actions,
        documentState: makeState({ activeLayerId }),
      });
    const { rerender } = render(view('water'));

    await user.click(earthSeaButton());
    // El usuario cambia a una capa que no es terrain/water desde el panel.
    rerender(view('vegetation'));

    expect(screen.getByRole('note')).toHaveTextContent(
      COPY.earthSea.layerUnavailable(COPY.layers.names.vegetation),
    );
  });

  it('con la capa activa oculta o bloqueada avisa y no confirma operación', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const unavailable = COPY.earthSea.layerUnavailable(
      COPY.layers.names.terrain,
    );
    const { container, rerender } = render(
      viewElement({
        documentActions: actions,
        documentState: makeState({
          document: makeDocumentWithLayers({ terrain: { visible: false } }),
          // El estado del hook deriva de la capa activa: oculta ⇒ hidden.
          activeLayerStatus: 'hidden',
        }),
      }),
    );

    await user.click(earthSeaButton());

    const note = screen.getByRole('note');

    expect(note).toHaveTextContent(unavailable);
    expect(
      container.querySelector('[data-raster-earth-sea-controls]'),
    ).toHaveAttribute('aria-describedby', note.id);

    fireEvent.pointerDown(
      screen.getByRole('group', { name: COPY.canvasLabel('Costa raster') }),
      { button: 0, pointerId: 3, clientX: 400, clientY: 250 },
    );

    // El pincel genérico delega en el hook: la vista inicia el gesto, pero el
    // hook lo descarta sobre una capa no editable (use-raster-editor.ts) y no
    // llega a haber trazo activo ni operación en el historial.
    expect(actions.beginStroke).toHaveBeenCalledTimes(1);
    expect(actions.addStrokePoints).not.toHaveBeenCalled();
    expect(actions.commitStroke).not.toHaveBeenCalled();
    expect(actions.cancelStroke).not.toHaveBeenCalled();
    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.redo).not.toHaveBeenCalled();
    expect(
      container.querySelector('[data-raster-stroke="overlay"]'),
    ).toBeNull();

    rerender(
      viewElement({
        documentActions: actions,
        documentState: makeState({
          document: makeDocumentWithLayers({ terrain: { locked: true } }),
          activeLayerStatus: 'locked',
        }),
      }),
    );

    expect(screen.getByRole('note')).toHaveTextContent(unavailable);
  });

  it('cambiar de submodo no toca otras capas ni vacía el historial', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const { container } = render(
      viewElement({
        documentActions: actions,
        documentState: makeState({ canUndo: true, canRedo: true }),
      }),
    );

    await user.click(earthSeaButton());
    await user.click(modeOption(COPY.earthSea.sea));
    await user.click(modeOption(COPY.earthSea.smooth));
    await user.click(modeOption(COPY.earthSea.land));

    expect(actions.setLayerVisible).not.toHaveBeenCalled();
    expect(actions.setLayerLocked).not.toHaveBeenCalled();
    expect(actions.setLayerOpacity).not.toHaveBeenCalled();
    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.redo).not.toHaveBeenCalled();
    expect(container.querySelector('[data-raster-action="undo"]')).toBeEnabled();
    expect(container.querySelector('[data-raster-action="redo"]')).toBeEnabled();
    // Solo la capa activa cambia: activación, Mar y vuelta a Tierra.
    expect(actions.setActiveLayer).toHaveBeenCalledTimes(3);
    // Sigue siendo el mapa vacío, sin operaciones nuevas.
    expect(screen.getByText(COPY.empty.badge)).toBeInTheDocument();
    expect(actions.beginStroke).not.toHaveBeenCalled();
    expect(actions.commitStroke).not.toHaveBeenCalled();
  });

  it('cambiar de submodo con un trazo activo no confirma ni cancela el trazo', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const { container } = render(
      viewElement({
        documentActions: actions,
        documentState: makeState({
          stroke: {
            active: true,
            layerId: 'terrain',
            mode: null,
            brush: RASTER_BRUSH_PRESET,
            points: [{ x: 100, y: 100 }],
          },
        }),
      }),
    );

    await user.click(earthSeaButton());
    await user.click(modeOption(COPY.earthSea.sea));
    await user.click(modeOption(COPY.earthSea.smooth));

    expect(actions.commitStroke).not.toHaveBeenCalled();
    expect(actions.cancelStroke).not.toHaveBeenCalled();
    expect(
      container.querySelector('[data-raster-stroke="overlay"]'),
    ).toHaveAttribute('data-raster-stroke-points', '1');
  });

  it('el pointer down pasa el submodo activo al trazo', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    render(viewElement({ documentActions: actions }));

    const surface = screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });
    const point = screenToDocument(fitCamera(SIZE, VIEWPORT), VIEWPORT, {
      x: 400,
      y: 250,
    });
    const paint = (pointerId: number): void => {
      fireEvent.pointerDown(surface, {
        button: 0,
        pointerId,
        clientX: 400,
        clientY: 250,
      });
      fireEvent.pointerUp(surface, { pointerId });
    };

    // Sin Tierra/Mar el submodo llega como undefined explícito.
    paint(1);
    expect(actions.beginStroke).toHaveBeenLastCalledWith(point, undefined);

    await user.click(earthSeaButton());
    paint(2);
    expect(actions.beginStroke).toHaveBeenLastCalledWith(point, 'land');

    await user.click(modeOption(COPY.earthSea.sea));
    paint(3);
    expect(actions.beginStroke).toHaveBeenLastCalledWith(point, 'sea');

    await user.click(modeOption(COPY.earthSea.smooth));
    paint(4);
    expect(actions.beginStroke).toHaveBeenLastCalledWith(point, 'smooth');
  });

  it('en modo Tierra con la capa activa Mar avisa y Suavizar la rehabilita', async () => {
    const user = userEvent.setup();

    render(
      viewElement({
        documentState: makeState({ activeLayerId: 'water' }),
      }),
    );

    await user.click(earthSeaButton());

    expect(screen.getByRole('note')).toHaveTextContent(
      COPY.earthSea.layerUnavailable(COPY.layers.names.water),
    );

    await user.click(modeOption(COPY.earthSea.smooth));

    // Suavizar admite terrain y water: con agua activa no hay aviso.
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('con el trazo suave activo no se pinta el overlay SVG del trazo', () => {
    const { container } = renderView({
      documentState: makeState({
        stroke: {
          active: true,
          layerId: 'terrain',
          mode: 'smooth',
          brush: {
            ...RASTER_BRUSH_PRESET,
            size: 128,
            opacity: 0.2,
          },
          points: [{ x: 100, y: 100 }],
        },
      }),
    });

    expect(
      container.querySelector('[data-raster-stroke="overlay"]'),
    ).toBeNull();
  });

  it('cambiar de Suavizar a Tierra no reexpone el overlay de un trazo suave capturado', async () => {
    const user = userEvent.setup();
    const { container } = renderView({
      documentState: makeState({
        stroke: {
          active: true,
          layerId: 'terrain',
          mode: 'smooth',
          brush: { ...RASTER_BRUSH_PRESET, size: 128, opacity: 0.2 },
          points: [{ x: 100, y: 100 }],
        },
      }),
    });

    expect(
      container.querySelector('[data-raster-stroke="overlay"]'),
    ).toBeNull();

    await user.click(earthSeaButton());
    await user.click(modeOption(COPY.earthSea.smooth));
    await user.click(modeOption(COPY.earthSea.land));

    // El submodo quedó capturado en el trazo: el overlay sigue oculto.
    expect(
      container.querySelector('[data-raster-stroke="overlay"]'),
    ).toBeNull();
  });

  it('Medir y Tierra/Mar son excluyentes en ambos sentidos', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    render(
      viewElement({
        documentActions: actions,
        documentState: makeState({
          measure: {
            active: true,
            mode: 'distance',
            points: [],
            finished: false,
          },
        }),
      }),
    );

    await user.click(earthSeaButton());

    // Al activarse, Tierra/Mar apaga la medida en curso.
    expect(actions.toggleMeasure).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-earth-sea-active',
      'true',
    );

    await user.click(
      screen.getByRole('button', { name: COPY.toolbar.measure }),
    );

    expect(actions.toggleMeasure).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-earth-sea-active',
      'false',
    );
  });
});

describe('editor raster: trazo', () => {
  const camera = fitCamera(SIZE, VIEWPORT);

  function strokeSurface(): HTMLElement {
    return screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });
  }

  interface StrokeFrames {
    /** Ejecuta una sola vez las callbacks de rAF pendientes. */
    readonly flush: () => void;
    readonly pending: () => number;
    readonly cancelled: readonly number[];
  }

  /**
   * Control determinista de requestAnimationFrame: las callbacks quedan
   * retenidas hasta `flush` y se registra cada id cancelado. `restoreMocks`
   * devuelve los spies a su implementación real entre pruebas.
   */
  function controlStrokeFrames(): StrokeFrames {
    const callbacks = new Map<number, FrameRequestCallback>();
    const cancelled: number[] = [];
    let nextId = 1;

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      const id = nextId;

      nextId += 1;
      callbacks.set(id, callback);

      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      cancelled.push(id);
      callbacks.delete(id);
    });

    return {
      flush() {
        const pendingCallbacks = [...callbacks.values()];

        callbacks.clear();

        for (const callback of pendingCallbacks) {
          callback(performance.now());
        }
      },
      pending: () => callbacks.size,
      cancelled,
    };
  }

  function makePointerSample(clientX: number, clientY: number): PointerEvent {
    return new PointerEvent('pointermove', { clientX, clientY });
  }

  /**
   * Despacha un pointermove nativo con `getCoalescedEvents` inyectado: jsdom
   * no expone muestras reales, así que se simulan (o se simula su fallo).
   * El retorno es `unknown` para poder simular respuestas inválidas.
   */
  function firePointerMoveWithSamples(
    surface: HTMLElement,
    init: { pointerId: number; clientX: number; clientY: number },
    getCoalescedEvents: () => unknown,
  ): void {
    const event = new PointerEvent('pointermove', {
      bubbles: true,
      cancelable: true,
      composed: true,
      ...init,
    });

    Object.defineProperty(event, 'getCoalescedEvents', {
      value: getCoalescedEvents,
    });
    fireEvent(surface, event);
  }

  it('pinta con el botón izquierdo y confirma al soltar sin panear', () => {
    const actions = makeDocumentActions();
    const cameraActions = makeCameraActions();
    const frames = controlStrokeFrames();

    renderView({ documentActions: actions, actions: cameraActions });

    const surface = strokeSurface();
    const down = screenToDocument(camera, VIEWPORT, { x: 400, y: 250 });
    const move = screenToDocument(camera, VIEWPORT, { x: 420, y: 270 });

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 7,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.beginStroke).toHaveBeenCalledTimes(1);
    // Sin Tierra/Mar el submodo llega como undefined explícito.
    expect(actions.beginStroke).toHaveBeenCalledWith(down, undefined);

    fireEvent.pointerMove(surface, {
      pointerId: 7,
      clientX: 420,
      clientY: 270,
    });

    // La muestra queda encolada hasta que corre el frame programado.
    expect(actions.addStrokePoints).not.toHaveBeenCalled();

    act(() => {
      frames.flush();
    });

    expect(actions.addStrokePoints).toHaveBeenCalledTimes(1);
    expect(actions.addStrokePoints).toHaveBeenCalledWith([move]);

    // El pointerup aporta su propia muestra; al coincidir con la última
    // posición, el hook real la deduplica, pero el mock registra el envío.
    fireEvent.pointerUp(surface, {
      pointerId: 7,
      clientX: 420,
      clientY: 270,
    });

    expect(actions.addStrokePoints).toHaveBeenCalledTimes(2);
    expect(actions.addStrokePoints).toHaveBeenLastCalledWith([move]);
    expect(actions.commitStroke).toHaveBeenCalledTimes(1);
    expect(cameraActions.pan).not.toHaveBeenCalled();

    // La liberación de captura posterior al soltar no cancela el trazo ya
    // confirmado.
    fireEvent.lostPointerCapture(surface, { pointerId: 7 });
    expect(actions.cancelStroke).not.toHaveBeenCalled();
  });

  it('envía las muestras coalesced de un pointermove en orden y convertidas', () => {
    const actions = makeDocumentActions();
    const frames = controlStrokeFrames();

    renderView({ documentActions: actions });

    const surface = strokeSurface();

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 7,
      clientX: 400,
      clientY: 250,
    });

    firePointerMoveWithSamples(
      surface,
      { pointerId: 7, clientX: 420, clientY: 270 },
      () => [
        makePointerSample(405, 255),
        makePointerSample(410, 260),
        makePointerSample(420, 270),
      ],
    );

    expect(actions.addStrokePoints).not.toHaveBeenCalled();

    act(() => {
      frames.flush();
    });

    expect(actions.addStrokePoints).toHaveBeenCalledTimes(1);
    expect(actions.addStrokePoints).toHaveBeenCalledWith([
      screenToDocument(camera, VIEWPORT, { x: 405, y: 255 }),
      screenToDocument(camera, VIEWPORT, { x: 410, y: 260 }),
      screenToDocument(camera, VIEWPORT, { x: 420, y: 270 }),
    ]);
  });

  const COALESCED_FALLBACK_CASES: readonly {
    description: string;
    fire: (surface: HTMLElement) => void;
  }[] = [
    {
      description: 'el evento no expone getCoalescedEvents',
      fire: (surface) => {
        // Un navegador sin el método: MouseEvent con pointerId añadido.
        const event = new MouseEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          clientX: 420,
          clientY: 270,
        });

        Object.defineProperty(event, 'pointerId', { value: 7 });
        fireEvent(surface, event);
      },
    },
    {
      description: 'getCoalescedEvents devuelve una lista vacía',
      fire: (surface) => {
        firePointerMoveWithSamples(
          surface,
          { pointerId: 7, clientX: 420, clientY: 270 },
          () => [],
        );
      },
    },
    {
      description: 'getCoalescedEvents devuelve null',
      fire: (surface) => {
        firePointerMoveWithSamples(
          surface,
          { pointerId: 7, clientX: 420, clientY: 270 },
          () => null,
        );
      },
    },
    {
      description: 'getCoalescedEvents devuelve undefined',
      fire: (surface) => {
        firePointerMoveWithSamples(
          surface,
          { pointerId: 7, clientX: 420, clientY: 270 },
          () => undefined,
        );
      },
    },
    {
      description: 'getCoalescedEvents devuelve un valor que no es un array',
      fire: (surface) => {
        firePointerMoveWithSamples(
          surface,
          { pointerId: 7, clientX: 420, clientY: 270 },
          // Un objeto «array-like» tampoco es válido: debe ignorarse.
          () => ({ 0: makePointerSample(410, 260), length: 1 }),
        );
      },
    },
    {
      description: 'getCoalescedEvents lanza una excepción',
      fire: (surface) => {
        firePointerMoveWithSamples(
          surface,
          { pointerId: 7, clientX: 420, clientY: 270 },
          () => {
            throw new Error('getCoalescedEvents no disponible');
          },
        );
      },
    },
  ];

  it.each(COALESCED_FALLBACK_CASES)(
    'usa el evento actual cuando $description',
    ({ fire }) => {
      const actions = makeDocumentActions();
      const frames = controlStrokeFrames();

      renderView({ documentActions: actions });

      const surface = strokeSurface();

      fireEvent.pointerDown(surface, {
        button: 0,
        pointerId: 7,
        clientX: 400,
        clientY: 250,
      });
      fire(surface);

      act(() => {
        frames.flush();
      });

      expect(actions.addStrokePoints).toHaveBeenCalledTimes(1);
      expect(actions.addStrokePoints).toHaveBeenCalledWith([
        screenToDocument(camera, VIEWPORT, { x: 420, y: 270 }),
      ]);
    },
  );

  it('agrupa varios pointermove del mismo frame en una única publicación', () => {
    const actions = makeDocumentActions();
    const frames = controlStrokeFrames();

    renderView({ documentActions: actions });

    const surface = strokeSurface();

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 7,
      clientX: 400,
      clientY: 250,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 7,
      clientX: 410,
      clientY: 260,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 7,
      clientX: 420,
      clientY: 270,
    });

    // Solo un frame pendiente y ninguna publicación hasta ejecutarlo. Se
    // cuenta con el helper para no sumar rAF ajenos (p. ej. announce).
    expect(frames.pending()).toBe(1);
    expect(actions.addStrokePoints).not.toHaveBeenCalled();

    act(() => {
      frames.flush();
    });

    expect(actions.addStrokePoints).toHaveBeenCalledTimes(1);
    expect(actions.addStrokePoints).toHaveBeenCalledWith([
      screenToDocument(camera, VIEWPORT, { x: 410, y: 260 }),
      screenToDocument(camera, VIEWPORT, { x: 420, y: 270 }),
    ]);
  });

  it('publica en frames consecutivos con una sola cola pendiente a la vez', () => {
    const actions = makeDocumentActions();
    const frames = controlStrokeFrames();

    renderView({ documentActions: actions });

    const surface = strokeSurface();
    const toDocument = (x: number, y: number) =>
      screenToDocument(camera, VIEWPORT, { x, y });

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 7,
      clientX: 400,
      clientY: 250,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 7,
      clientX: 410,
      clientY: 260,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 7,
      clientX: 420,
      clientY: 270,
    });

    expect(frames.pending()).toBe(1);

    act(() => {
      frames.flush();
    });

    expect(actions.addStrokePoints).toHaveBeenCalledTimes(1);
    expect(actions.addStrokePoints).toHaveBeenNthCalledWith(1, [
      toDocument(410, 260),
      toDocument(420, 270),
    ]);
    expect(frames.pending()).toBe(0);

    fireEvent.pointerMove(surface, {
      pointerId: 7,
      clientX: 430,
      clientY: 280,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 7,
      clientX: 440,
      clientY: 290,
    });

    // El segundo lote programa un frame nuevo, también único.
    expect(frames.pending()).toBe(1);
    expect(actions.addStrokePoints).toHaveBeenCalledTimes(1);

    act(() => {
      frames.flush();
    });

    expect(actions.addStrokePoints).toHaveBeenCalledTimes(2);
    expect(actions.addStrokePoints).toHaveBeenNthCalledWith(2, [
      toDocument(430, 280),
      toDocument(440, 290),
    ]);
    expect(frames.pending()).toBe(0);
  });

  it('pointerup publica la cola pendiente antes de confirmar el trazo', () => {
    const actions = makeDocumentActions();
    const frames = controlStrokeFrames();

    renderView({ documentActions: actions });

    const surface = strokeSurface();
    const move = screenToDocument(camera, VIEWPORT, { x: 420, y: 270 });
    const up = screenToDocument(camera, VIEWPORT, { x: 430, y: 280 });

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 7,
      clientX: 400,
      clientY: 250,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 7,
      clientX: 420,
      clientY: 270,
    });

    expect(frames.pending()).toBe(1);
    expect(actions.addStrokePoints).not.toHaveBeenCalled();

    fireEvent.pointerUp(surface, {
      pointerId: 7,
      clientX: 430,
      clientY: 280,
    });

    // La cola pendiente y la muestra del pointerup salen en una sola
    // publicación, antes del commit.
    expect(actions.addStrokePoints).toHaveBeenCalledTimes(1);
    expect(actions.addStrokePoints).toHaveBeenCalledWith([move, up]);
    expect(actions.commitStroke).toHaveBeenCalledTimes(1);

    const addOrder =
      vi.mocked(actions.addStrokePoints).mock.invocationCallOrder[0] ?? 0;
    const commitOrder =
      vi.mocked(actions.commitStroke).mock.invocationCallOrder[0] ?? 0;

    expect(addOrder).toBeLessThan(commitOrder);

    // El frame programado se cancela: no queda publicación pendiente.
    expect(frames.pending()).toBe(0);
    expect(frames.cancelled).toHaveLength(1);

    act(() => {
      frames.flush();
    });

    expect(actions.addStrokePoints).toHaveBeenCalledTimes(1);
  });

  it('la muestra del pointerup se publica antes del commit aunque el frame ya corriera', () => {
    const actions = makeDocumentActions();
    const frames = controlStrokeFrames();

    renderView({ documentActions: actions });

    const surface = strokeSurface();
    const move = screenToDocument(camera, VIEWPORT, { x: 420, y: 270 });
    const up = screenToDocument(camera, VIEWPORT, { x: 440, y: 290 });

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 7,
      clientX: 400,
      clientY: 250,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 7,
      clientX: 420,
      clientY: 270,
    });

    act(() => {
      frames.flush();
    });

    expect(actions.addStrokePoints).toHaveBeenCalledTimes(1);
    expect(actions.addStrokePoints).toHaveBeenNthCalledWith(1, [move]);

    // Coordenada distinta a la última move: la muestra del pointerup debe
    // aparecer publicada antes de confirmar el trazo.
    fireEvent.pointerUp(surface, {
      pointerId: 7,
      clientX: 440,
      clientY: 290,
    });

    expect(actions.addStrokePoints).toHaveBeenCalledTimes(2);
    expect(actions.addStrokePoints).toHaveBeenNthCalledWith(2, [up]);
    expect(actions.commitStroke).toHaveBeenCalledTimes(1);

    const addOrder =
      vi.mocked(actions.addStrokePoints).mock.invocationCallOrder[1] ?? 0;
    const commitOrder =
      vi.mocked(actions.commitStroke).mock.invocationCallOrder[0] ?? 0;

    expect(addOrder).toBeLessThan(commitOrder);

    // El frame que programó la enqueue del pointerup queda cancelado.
    expect(frames.pending()).toBe(0);
    expect(frames.cancelled).toHaveLength(1);

    act(() => {
      frames.flush();
    });

    expect(actions.addStrokePoints).toHaveBeenCalledTimes(2);
  });

  const DISCARD_CASES: readonly {
    description: string;
    fire: (surface: HTMLElement) => void;
  }[] = [
    {
      description: 'pointercancel',
      fire: (surface) => {
        fireEvent.pointerCancel(surface, { pointerId: 8 });
      },
    },
    {
      description: 'lostpointercapture',
      fire: (surface) => {
        fireEvent.lostPointerCapture(surface, { pointerId: 8 });
      },
    },
  ];

  it.each(DISCARD_CASES)(
    '$description descarta la cola pendiente y cancela el frame',
    ({ fire }) => {
      const actions = makeDocumentActions();
      const frames = controlStrokeFrames();

      renderView({ documentActions: actions });

      const surface = strokeSurface();

      fireEvent.pointerDown(surface, {
        button: 0,
        pointerId: 8,
        clientX: 300,
        clientY: 200,
      });
      fireEvent.pointerMove(surface, {
        pointerId: 8,
        clientX: 320,
        clientY: 220,
      });

      expect(frames.pending()).toBe(1);

      fire(surface);

      expect(actions.cancelStroke).toHaveBeenCalledTimes(1);
      expect(actions.addStrokePoints).not.toHaveBeenCalled();
      expect(frames.pending()).toBe(0);
      expect(frames.cancelled).toHaveLength(1);

      act(() => {
        frames.flush();
      });

      expect(actions.addStrokePoints).not.toHaveBeenCalled();
      expect(actions.commitStroke).not.toHaveBeenCalled();
    },
  );

  it('desmontar con cola pendiente descarta los puntos y cancela el frame', () => {
    const actions = makeDocumentActions();
    const frames = controlStrokeFrames();

    const { unmount } = renderView({ documentActions: actions });

    const surface = strokeSurface();

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 8,
      clientX: 300,
      clientY: 200,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 8,
      clientX: 320,
      clientY: 220,
    });

    expect(frames.pending()).toBe(1);

    unmount();

    expect(frames.pending()).toBe(0);
    expect(frames.cancelled).toHaveLength(1);

    act(() => {
      frames.flush();
    });

    expect(actions.addStrokePoints).not.toHaveBeenCalled();
    expect(actions.commitStroke).not.toHaveBeenCalled();
  });

  it('ignora un segundo puntero durante el trazo y confirma solo con el original', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    const surface = strokeSurface();

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 1,
      clientX: 300,
      clientY: 200,
    });
    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 2,
      clientX: 320,
      clientY: 220,
    });

    expect(actions.beginStroke).toHaveBeenCalledTimes(1);

    fireEvent.pointerUp(surface, {
      pointerId: 2,
      clientX: 320,
      clientY: 220,
    });
    expect(actions.commitStroke).not.toHaveBeenCalled();

    fireEvent.pointerUp(surface, {
      pointerId: 1,
      clientX: 300,
      clientY: 200,
    });
    expect(actions.commitStroke).toHaveBeenCalledTimes(1);
  });

  it('con Medir activo el clic izquierdo mide y no pinta', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({
        measure: {
          active: true,
          mode: 'distance',
          points: [],
          finished: false,
        },
      }),
      documentActions: actions,
    });

    fireEvent.pointerDown(strokeSurface(), {
      button: 0,
      pointerId: 3,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.addMeasurePoint).toHaveBeenCalledTimes(1);
    expect(actions.beginStroke).not.toHaveBeenCalled();
  });

  it('panea con espacio+izquierdo y con el botón central sin pintar', () => {
    const actions = makeDocumentActions();
    const cameraActions = makeCameraActions();

    renderView({ documentActions: actions, actions: cameraActions });

    const surface = strokeSurface();

    surface.focus();

    fireEvent.keyDown(surface, { code: 'Space' });
    expect(surface).toHaveAttribute('data-space-pan', 'true');

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 4,
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 4,
      clientX: 240,
      clientY: 220,
    });
    fireEvent.pointerUp(surface, { pointerId: 4 });
    fireEvent.keyUp(surface, { code: 'Space' });

    expect(cameraActions.pan).toHaveBeenCalledWith(40, 20);
    expect(actions.beginStroke).not.toHaveBeenCalled();

    fireEvent.pointerDown(surface, {
      button: 1,
      pointerId: 5,
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 5,
      clientX: 210,
      clientY: 215,
    });
    fireEvent.pointerUp(surface, { pointerId: 5 });

    expect(cameraActions.pan).toHaveBeenLastCalledWith(10, 15);
    expect(actions.beginStroke).not.toHaveBeenCalled();
  });

  it('cancela el trazo con pointercancel o al perder la captura', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    const surface = strokeSurface();

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 8,
      clientX: 300,
      clientY: 200,
    });
    fireEvent.pointerCancel(surface, { pointerId: 8 });

    expect(actions.cancelStroke).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 9,
      clientX: 300,
      clientY: 200,
    });
    fireEvent.lostPointerCapture(surface, { pointerId: 9 });

    expect(actions.cancelStroke).toHaveBeenCalledTimes(2);
    expect(actions.commitStroke).not.toHaveBeenCalled();
  });

  it('dibuja un círculo con un punto y expone la raíz activa', () => {
    const { container } = renderView({
      documentState: makeState({
        stroke: {
          active: true,
          layerId: 'terrain',
          mode: null,
          brush: RASTER_BRUSH_PRESET,
          points: [{ x: 100, y: 100 }],
        },
      }),
    });

    const root = screen.getByTestId('raster-editor');
    const overlay = container.querySelector('[data-raster-stroke="overlay"]');

    expect(root).toHaveAttribute('data-stroke-active', 'true');
    expect(root).toHaveAttribute('data-stroke-layer', 'terrain');
    expect(overlay).not.toBeNull();
    expect(overlay).toHaveAttribute('data-raster-stroke-points', '1');
    expect(overlay?.querySelector('circle')).not.toBeNull();
    expect(overlay?.querySelector('polyline')).toBeNull();
  });

  it('dibuja una polilínea con dos puntos', () => {
    const { container } = renderView({
      documentState: makeState({
        stroke: {
          active: true,
          layerId: 'water',
          mode: null,
          brush: RASTER_BRUSH_PRESET,
          points: [
            { x: 100, y: 100 },
            { x: 200, y: 150 },
          ],
        },
      }),
    });

    const overlay = container.querySelector('[data-raster-stroke="overlay"]');

    expect(overlay).toHaveAttribute('data-raster-stroke-points', '2');
    expect(overlay?.querySelector('polyline')).not.toBeNull();
    expect(overlay?.querySelector('circle')).toBeNull();
  });

  it('sin trazo activo no hay previsualización', () => {
    const { container } = renderView();

    expect(
      container.querySelector('[data-raster-stroke="overlay"]'),
    ).toBeNull();
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-stroke-active',
      'false',
    );
  });
});

describe('editor raster: borrado', () => {
  const camera = fitCamera(SIZE, VIEWPORT);

  function eraseSurface(): HTMLElement {
    return screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });
  }

  function activateErase(): void {
    fireEvent.click(screen.getByRole('button', { name: COPY.toolbar.erase }));
  }

  it('activa el modo y un gesto inicia, acumula y confirma una sola vez', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });
    activateErase();

    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-erase-active',
      'true',
    );

    const surface = eraseSurface();
    const down = screenToDocument(camera, VIEWPORT, { x: 400, y: 250 });
    const move = screenToDocument(camera, VIEWPORT, { x: 420, y: 270 });
    const up = screenToDocument(camera, VIEWPORT, { x: 440, y: 290 });

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 9,
      clientX: 400,
      clientY: 250,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 9,
      clientX: 420,
      clientY: 270,
    });
    fireEvent.pointerUp(surface, {
      pointerId: 9,
      clientX: 440,
      clientY: 290,
    });

    expect(actions.beginErase).toHaveBeenCalledTimes(1);
    expect(actions.beginErase).toHaveBeenCalledWith(down);
    expect(actions.addErasePoints).toHaveBeenCalledWith([move]);
    expect(actions.addErasePoints).toHaveBeenCalledWith([up]);
    // Un único commit por gesto: el hook agrupa el borrado en un paso.
    expect(actions.commitErase).toHaveBeenCalledTimes(1);
    expect(actions.beginStroke).not.toHaveBeenCalled();
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-erase-points',
      '0',
    );
  });

  it('con la capa activa bloqueada no inicia el gesto y lo anuncia', async () => {
    const actions = makeDocumentActions();

    renderView({
      documentActions: actions,
      documentState: makeState({ activeLayerStatus: 'locked' }),
    });
    activateErase();

    fireEvent.pointerDown(eraseSurface(), {
      button: 0,
      pointerId: 9,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.beginErase).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(
        document.getElementById('wc-raster-editor-announcer'),
      ).toHaveTextContent(COPY.layers.notEditable);
    });
  });

  it('cancelar o perder la captura descarta el gesto sin borrar', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });
    activateErase();

    const surface = eraseSurface();

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 9,
      clientX: 400,
      clientY: 250,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 9,
      clientX: 420,
      clientY: 270,
    });
    fireEvent.pointerCancel(surface, { pointerId: 9 });

    expect(actions.commitErase).not.toHaveBeenCalled();
    expect(actions.cancelErase).toHaveBeenCalled();
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-erase-points',
      '0',
    );

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 10,
      clientX: 400,
      clientY: 250,
    });
    fireEvent.lostPointerCapture(surface, { pointerId: 10 });

    expect(actions.commitErase).not.toHaveBeenCalled();
  });

  it('con la cuota llena el borrado sigue disponible', () => {
    const actions = makeDocumentActions();
    const limit = MAP_DOCUMENT_V4_LIMITS.maxOperations;

    renderView({
      documentActions: actions,
      documentState: makeState({
        capacity: {
          level: 'full',
          quota: 'operations',
          used: limit,
          limit,
          ratio: 1,
        },
      }),
    });
    activateErase();

    const surface = eraseSurface();

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 9,
      clientX: 400,
      clientY: 250,
    });
    fireEvent.pointerUp(surface, {
      pointerId: 9,
      clientX: 420,
      clientY: 270,
    });

    expect(actions.commitErase).toHaveBeenCalledTimes(1);
  });

  it('Esc sale del modo y descarta el gesto pendiente', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });
    activateErase();

    const surface = eraseSurface();

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 9,
      clientX: 400,
      clientY: 250,
    });
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(actions.cancelErase).toHaveBeenCalled();
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-erase-active',
      'false',
    );
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-erase-points',
      '0',
    );
  });

  it('previsualiza las operaciones acumuladas con el damero del borrador', () => {
    const operation: MapV4BrushOperation = {
      id: 'erase-op',
      kind: 'brush',
      layerId: 'terrain',
      points: [
        { x: 200, y: 200 },
        { x: 260, y: 240 },
      ],
      size: 24,
      opacity: 0.8,
      roughness: 0.3,
      density: 0.5,
      color: '#2e5b45',
      variant: 0,
      seed: 7,
    };

    const { container } = renderView({
      documentState: makeState({
        erase: {
          active: true,
          layerId: 'terrain',
          points: [
            { x: 200, y: 200 },
            { x: 260, y: 240 },
          ],
          operations: [operation],
        },
      }),
    });
    activateErase();

    const overlay = container.querySelector('[data-raster-erase="overlay"]');

    expect(overlay).not.toBeNull();
    expect(overlay).toHaveAttribute('data-raster-erase-operations', '1');
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-erase-operations',
      '1',
    );

    const preview = container.querySelector(
      '[data-raster-erase-operation="erase-op"]',
    );

    expect(preview).not.toBeNull();
    // La zona a borrar se rellena con el damero, no con pintura sólida.
    expect(preview?.getAttribute('fill')).toMatch(/^url\(#erase-checker-/);
  });
});

describe('editor raster: deshacer y rehacer', () => {
  const EDITOR = messages.maps.editor;

  function historyButtons(container: HTMLElement): {
    undo: HTMLButtonElement;
    redo: HTMLButtonElement;
  } {
    const undo = container.querySelector(
      '[data-raster-action="undo"]',
    ) as HTMLButtonElement;
    const redo = container.querySelector(
      '[data-raster-action="redo"]',
    ) as HTMLButtonElement;

    expect(undo).not.toBeNull();
    expect(redo).not.toBeNull();

    return { undo, redo };
  }

  it('expone botones accesibles en el grupo de historial y despacha las acciones', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const { container } = renderView({
      documentState: makeState({ canUndo: true, canRedo: true }),
      documentActions: actions,
    });
    const group = screen.getByRole('group', {
      name: EDITOR.toolbar.historyGroup,
    });
    const { undo, redo } = historyButtons(container);

    expect(group).toContainElement(undo);
    expect(group).toContainElement(redo);
    expect(undo).toHaveAccessibleName(EDITOR.toolbar.undo);
    expect(redo).toHaveAccessibleName(EDITOR.toolbar.redo);
    expect(undo).toHaveAttribute('aria-keyshortcuts', 'Control+Z Meta+Z');
    expect(redo).toHaveAttribute(
      'aria-keyshortcuts',
      'Control+Shift+Z Meta+Shift+Z Control+Y',
    );
    expect(undo).toBeEnabled();
    expect(redo).toBeEnabled();

    await user.click(undo);
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(actions.redo).not.toHaveBeenCalled();

    await user.click(redo);
    expect(actions.redo).toHaveBeenCalledTimes(1);
  });

  it('sin historial los dos botones están deshabilitados', () => {
    const { container } = renderView();
    const { undo, redo } = historyButtons(container);

    expect(undo).toBeDisabled();
    expect(redo).toBeDisabled();
  });

  it('habilita cada botón según canUndo y canRedo por separado', () => {
    const onlyUndo = renderView({
      documentState: makeState({ canUndo: true }),
    });
    const undoButtons = historyButtons(onlyUndo.container);

    expect(undoButtons.undo).toBeEnabled();
    expect(undoButtons.redo).toBeDisabled();
    onlyUndo.unmount();

    const onlyRedo = renderView({
      documentState: makeState({ canRedo: true }),
    });
    const redoButtons = historyButtons(onlyRedo.container);

    expect(redoButtons.undo).toBeDisabled();
    expect(redoButtons.redo).toBeEnabled();
  });

  it('un trazo activo deshabilita los botones aunque haya historial', () => {
    const { container } = renderView({
      documentState: makeState({
        canUndo: true,
        canRedo: true,
        stroke: {
          active: true,
          layerId: 'terrain',
          mode: null,
          brush: RASTER_BRUSH_PRESET,
          points: [{ x: 100, y: 100 }],
        },
      }),
    });
    const { undo, redo } = historyButtons(container);

    expect(undo).toBeDisabled();
    expect(redo).toBeDisabled();
  });

  it('un conflicto de guardado deshabilita los botones aunque haya historial', () => {
    const { container } = renderView({
      documentState: makeState({
        canUndo: true,
        canRedo: true,
        conflictRevision: 4,
        save: {
          state: 'conflict',
          revision: 4,
          dirty: true,
          lastSavedAt: null,
          attempts: 0,
        },
      }),
    });
    const { undo, redo } = historyButtons(container);

    expect(undo).toBeDisabled();
    expect(redo).toBeDisabled();
  });

  it('Ctrl/Cmd+Z deshace y Ctrl/Cmd+Shift+Z y Ctrl+Y rehacen', () => {
    const actions = makeDocumentActions();
    const { container } = renderView({
      documentState: makeState({ canUndo: true, canRedo: true }),
      documentActions: actions,
    });

    // El atajo se previene para no dejar el comportamiento nativo del navegador.
    expect(fireEvent.keyDown(window, { key: 'z', ctrlKey: true })).toBe(false);
    expect(actions.undo).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    expect(actions.undo).toHaveBeenCalledTimes(2);

    expect(
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true }),
    ).toBe(false);
    expect(actions.redo).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Z', metaKey: true, shiftKey: true });
    expect(actions.redo).toHaveBeenCalledTimes(2);

    expect(fireEvent.keyDown(window, { key: 'y', ctrlKey: true })).toBe(false);
    expect(actions.redo).toHaveBeenCalledTimes(3);
    expect(actions.undo).toHaveBeenCalledTimes(2);

    // También funciona con el foco en un botón no editable de la barra.
    const { undo } = historyButtons(container);

    fireEvent.keyDown(undo, { key: 'z', ctrlKey: true });
    expect(actions.undo).toHaveBeenCalledTimes(3);
  });

  it('los atajos no se ejecutan desde un editable, un diálogo o un menú', () => {
    const actions = makeDocumentActions();
    const { container } = renderView({
      documentState: makeState({ canUndo: true, canRedo: true }),
      documentActions: actions,
    });

    const input = openScaleField(container);

    input.focus();
    fireEvent.keyDown(input, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(input, { key: 'z', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(input, { key: 'y', ctrlKey: true });

    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.redo).not.toHaveBeenCalled();

    // Ctrl+S sigue funcionando con el foco en el editable.
    fireEvent.keyDown(input, { key: 's', ctrlKey: true });
    expect(actions.saveNow).toHaveBeenCalledTimes(1);

    const overlay = document.createElement('div');
    const overlayButton = document.createElement('button');

    overlay.appendChild(overlayButton);
    container.appendChild(overlay);

    overlay.setAttribute('role', 'dialog');
    fireEvent.keyDown(overlayButton, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(overlayButton, { key: 'y', ctrlKey: true });

    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.redo).not.toHaveBeenCalled();

    overlay.setAttribute('role', 'menu');
    fireEvent.keyDown(overlayButton, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(overlayButton, {
      key: 'z',
      ctrlKey: true,
      shiftKey: true,
    });

    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.redo).not.toHaveBeenCalled();

    // Fuera del diálogo/menu el atajo vuelve a despacharse.
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(actions.undo).toHaveBeenCalledTimes(1);
  });
});

describe('editor raster: sellos', () => {
  const camera = fitCamera(SIZE, VIEWPORT);

  function stampSurface(): HTMLElement {
    return screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });
  }

  function selectStamp(label: string): void {
    fireEvent.click(screen.getByRole('button', { name: label }));
  }

  const STAMP_CASES: readonly {
    kind: 'forest' | 'mountain';
    label: string;
    layerId: 'vegetation' | 'relief';
  }[] = [
    { kind: 'forest', label: COPY.toolbar.forest, layerId: 'vegetation' },
    { kind: 'mountain', label: COPY.toolbar.mountain, layerId: 'relief' },
  ];

  it.each(STAMP_CASES)(
    'el sello $kind coloca en $layerId con clic izquierdo dentro del papel',
    ({ kind, label, layerId }) => {
      const actions = makeDocumentActions();

      renderView({ documentActions: actions });
      selectStamp(label);

      expect(actions.setActiveLayer).toHaveBeenCalledWith(layerId);
      expect(screen.getByTestId('raster-editor')).toHaveAttribute(
        'data-stamp-kind',
        kind,
      );

      const surface = stampSurface();
      const point = screenToDocument(camera, VIEWPORT, { x: 400, y: 250 });

      fireEvent.pointerDown(surface, {
        button: 0,
        pointerId: 1,
        clientX: 400,
        clientY: 250,
      });

      expect(actions.placeStamp).toHaveBeenCalledTimes(1);
      expect(actions.placeStamp).toHaveBeenCalledWith(kind, point);
      expect(actions.beginStroke).not.toHaveBeenCalled();
      expect(actions.setLayerVisible).not.toHaveBeenCalled();
      expect(actions.setLayerLocked).not.toHaveBeenCalled();
      expect(surface).toHaveAttribute('data-panning', 'false');
    },
  );

  const BLOCKED_CASES: readonly {
    description: string;
    label: string;
    doc: MapDocumentV4;
  }[] = [
    {
      description: 'vegetation oculta',
      label: COPY.toolbar.forest,
      doc: makeDocumentWithLayers({ vegetation: { visible: false } }),
    },
    {
      description: 'relief bloqueada',
      label: COPY.toolbar.mountain,
      doc: makeDocumentWithLayers({ relief: { locked: true } }),
    },
  ];

  it.each(BLOCKED_CASES)(
    'con $description no coloca el sello ni altera la capa',
    ({ label, doc }) => {
      const actions = makeDocumentActions();

      renderView({
        documentState: makeState({ document: doc }),
        documentActions: actions,
      });
      selectStamp(label);

      fireEvent.pointerDown(stampSurface(), {
        button: 0,
        pointerId: 1,
        clientX: 400,
        clientY: 250,
      });

      expect(actions.placeStamp).not.toHaveBeenCalled();
      expect(actions.beginStroke).not.toHaveBeenCalled();
      expect(actions.setLayerVisible).not.toHaveBeenCalled();
      expect(actions.setLayerLocked).not.toHaveBeenCalled();
    },
  );

  it('ignora el clic fuera del papel con un sello activo', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });
    selectStamp(COPY.toolbar.forest);

    fireEvent.pointerDown(stampSurface(), {
      button: 0,
      pointerId: 1,
      clientX: 100_000,
      clientY: 100_000,
    });

    expect(actions.placeStamp).not.toHaveBeenCalled();
    expect(actions.beginStroke).not.toHaveBeenCalled();
  });

  it('con sello activo el botón central y espacio+arrastre siguen paneando', () => {
    const actions = makeDocumentActions();
    const cameraActions = makeCameraActions();

    renderView({ documentActions: actions, actions: cameraActions });
    selectStamp(COPY.toolbar.forest);

    const surface = stampSurface();

    fireEvent.pointerDown(surface, {
      button: 1,
      pointerId: 4,
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 4,
      clientX: 240,
      clientY: 220,
    });
    fireEvent.pointerUp(surface, { pointerId: 4 });

    expect(cameraActions.pan).toHaveBeenCalledWith(40, 20);
    expect(actions.placeStamp).not.toHaveBeenCalled();

    surface.focus();
    fireEvent.keyDown(surface, { code: 'Space' });
    expect(surface).toHaveAttribute('data-space-pan', 'true');

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 5,
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 5,
      clientX: 210,
      clientY: 215,
    });
    fireEvent.pointerUp(surface, { pointerId: 5 });
    fireEvent.keyUp(surface, { code: 'Space' });

    expect(cameraActions.pan).toHaveBeenLastCalledWith(10, 15);
    expect(actions.placeStamp).not.toHaveBeenCalled();
    expect(actions.beginStroke).not.toHaveBeenCalled();
  });

  it('Medir tiene prioridad sobre el sello seleccionado', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({
        measure: {
          active: true,
          mode: 'distance',
          points: [],
          finished: false,
        },
      }),
      documentActions: actions,
    });

    // El sello queda seleccionado en el estado local de la vista aunque la
    // prop `measure.active` siga en true (toggleMeasure es un mock).
    selectStamp(COPY.toolbar.forest);
    expect(actions.toggleMeasure).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-stamp-kind',
      'forest',
    );

    fireEvent.pointerDown(stampSurface(), {
      button: 0,
      pointerId: 3,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.addMeasurePoint).toHaveBeenCalledTimes(1);
    expect(actions.placeStamp).not.toHaveBeenCalled();
    expect(actions.beginStroke).not.toHaveBeenCalled();
  });

  it('al deseleccionar el sello el clic izquierdo vuelve a iniciar trazo', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    const forest = screen.getByRole('button', { name: COPY.toolbar.forest });

    fireEvent.click(forest);
    fireEvent.click(forest);

    expect(forest).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('raster-editor')).not.toHaveAttribute(
      'data-stamp-kind',
    );

    const point = screenToDocument(camera, VIEWPORT, { x: 400, y: 250 });

    fireEvent.pointerDown(stampSurface(), {
      button: 0,
      pointerId: 1,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.beginStroke).toHaveBeenCalledTimes(1);
    expect(actions.beginStroke).toHaveBeenCalledWith(point, undefined);
    expect(actions.placeStamp).not.toHaveBeenCalled();
  });
});

describe('editor raster: caminos', () => {
  const camera = fitCamera(SIZE, VIEWPORT);
  const LINE_LABEL = messages.maps.editor.toolbar.line;

  function pathSurface(): HTMLElement {
    return screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });
  }

  function activePath(
    overrides: Partial<RasterEditorState['path']> = {},
  ): RasterEditorState['path'] {
    return {
      active: true,
      points: [],
      color: '#2e5b45',
      width: 24,
      ...overrides,
    };
  }

  /** Punto de pantalla seguro fuera del papel. */
  function surfacePointOutsidePaper(): { x: number; y: number } {
    const paper = paperRect(camera, VIEWPORT, SIZE);

    return {
      x: Math.max(1, paper.left - 5),
      y: Math.max(1, paper.top - 5),
    };
  }

  it('el botón de caminos inicia el borrador sobre routes', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    const group = screen.getByRole('group', {
      name: COPY.layers.names.routes,
    });
    const button = within(group).getByRole('button', { name: LINE_LABEL });

    expect(button).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(button);

    expect(actions.startPath).toHaveBeenCalledTimes(1);
    expect(actions.cancelPath).not.toHaveBeenCalled();
    expect(actions.toggleMeasure).not.toHaveBeenCalled();
  });

  it.each([
    { description: 'oculta', layer: { visible: false } },
    { description: 'bloqueada', layer: { locked: true } },
  ])(
    'con routes $description el botón de caminos está deshabilitado',
    ({ layer }) => {
      renderView({
        documentState: makeState({
          document: makeDocumentWithLayers({ routes: layer }),
        }),
      });

      expect(screen.getByRole('button', { name: LINE_LABEL })).toBeDisabled();
    },
  );

  it('con el modo activo, clic izquierdo añade un punto y no pinta', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({ path: activePath() }),
      documentActions: actions,
    });

    const surface = pathSurface();
    const point = screenToDocument(camera, VIEWPORT, { x: 400, y: 250 });

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 1,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.addPathPoint).toHaveBeenCalledTimes(1);
    expect(actions.addPathPoint).toHaveBeenCalledWith(point);
    expect(actions.beginStroke).not.toHaveBeenCalled();
    expect(actions.placeStamp).not.toHaveBeenCalled();
    expect(surface).toHaveAttribute('data-panning', 'false');
  });

  it('un clic fuera del papel no añade puntos de camino', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({ path: activePath() }),
      documentActions: actions,
    });

    const outside = surfacePointOutsidePaper();

    fireEvent.pointerDown(pathSurface(), {
      button: 0,
      pointerId: 1,
      clientX: outside.x,
      clientY: outside.y,
    });

    expect(actions.addPathPoint).not.toHaveBeenCalled();
    expect(actions.beginStroke).not.toHaveBeenCalled();
  });

  it('con routes oculta el clic no añade puntos', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({
        document: makeDocumentWithLayers({ routes: { visible: false } }),
        path: activePath(),
      }),
      documentActions: actions,
    });

    fireEvent.pointerDown(pathSurface(), {
      button: 0,
      pointerId: 1,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.addPathPoint).not.toHaveBeenCalled();
    expect(actions.beginStroke).not.toHaveBeenCalled();
  });

  it('Enter confirma el borrador y Escape lo cancela', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({
        path: activePath({
          points: [
            { x: 100, y: 100 },
            { x: 300, y: 200 },
          ],
        }),
      }),
      documentActions: actions,
    });

    const surface = pathSurface();

    fireEvent.keyDown(surface, { key: 'Enter' });

    expect(actions.commitPath).toHaveBeenCalledTimes(1);
    expect(actions.beginStroke).not.toHaveBeenCalled();

    fireEvent.keyDown(surface, { key: 'Escape' });

    expect(actions.cancelPath).toHaveBeenCalledTimes(1);
  });

  it('Escape global cancela el borrador aunque el foco esté en la banda', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({ path: activePath() }),
      documentActions: actions,
    });

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(actions.cancelPath).toHaveBeenCalledTimes(1);
  });

  it('pointercancel cancela el borrador sin persistirlo', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({ path: activePath() }),
      documentActions: actions,
    });

    fireEvent.pointerCancel(pathSurface(), { pointerId: 1 });

    expect(actions.cancelPath).toHaveBeenCalledTimes(1);
    expect(actions.commitPath).not.toHaveBeenCalled();
  });

  it('previsualiza el camino con el color y el ancho capturados', () => {
    const { container } = renderView({
      documentState: makeState({
        path: activePath({
          points: [
            { x: 100, y: 100 },
            { x: 300, y: 200 },
          ],
          color: '#112233',
          width: 20,
        }),
      }),
    });

    const overlay = container.querySelector('[data-raster-path="overlay"]');

    expect(overlay).not.toBeNull();
    expect(overlay).toHaveAttribute('data-raster-path-points', '2');

    const polyline = overlay?.querySelector('polyline');

    expect(polyline).toHaveAttribute('stroke', '#112233');
    expect(Number(polyline?.getAttribute('stroke-width'))).toBeCloseTo(
      20 * camera.scale,
    );
  });

  it('con un solo punto no dibuja la polilínea del camino', () => {
    const { container } = renderView({
      documentState: makeState({
        path: activePath({ points: [{ x: 100, y: 100 }] }),
      }),
    });

    const overlay = container.querySelector('[data-raster-path="overlay"]');

    expect(overlay).not.toBeNull();
    expect(overlay?.querySelector('polyline')).toBeNull();
    expect(overlay?.querySelectorAll('circle')).toHaveLength(1);
  });

  it('sin el modo activo el clic sigue pintando con el pincel', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    const point = screenToDocument(camera, VIEWPORT, { x: 400, y: 250 });

    fireEvent.pointerDown(pathSurface(), {
      button: 0,
      pointerId: 1,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.beginStroke).toHaveBeenCalledWith(point, undefined);
    expect(actions.addPathPoint).not.toHaveBeenCalled();
  });

  it('con Medir activo el clic añade medida y no puntos de camino', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({
        measure: {
          active: true,
          mode: 'distance',
          points: [],
          finished: false,
        },
      }),
      documentActions: actions,
    });

    fireEvent.pointerDown(pathSurface(), {
      button: 0,
      pointerId: 1,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.addMeasurePoint).toHaveBeenCalledTimes(1);
    expect(actions.addPathPoint).not.toHaveBeenCalled();
  });

  it('activar un sello o Medir cancela el borrador de caminos', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({ path: activePath() }),
      documentActions: actions,
    });

    fireEvent.click(screen.getByRole('button', { name: COPY.toolbar.forest }));

    expect(actions.cancelPath).toHaveBeenCalledTimes(1);
    expect(actions.setActiveLayer).toHaveBeenCalledWith('vegetation');
  });
});

describe('editor raster: etiquetas', () => {
  const camera = fitCamera(SIZE, VIEWPORT);
  const LABEL_COPY = messages.maps.editor.label;
  const LABEL_TEXT = 'Puerto Norte';

  function labelSurface(): HTMLElement {
    return screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });
  }

  function labelButton(): HTMLElement {
    return screen.getByRole('button', { name: LABEL_COPY.title });
  }

  function activateLabelMode(): void {
    fireEvent.click(labelButton());
  }

  /** Punto de pantalla seguro fuera del papel. */
  function surfacePointOutsidePaper(): { x: number; y: number } {
    const paper = paperRect(camera, VIEWPORT, SIZE);

    return {
      x: Math.max(1, paper.left - 5),
      y: Math.max(1, paper.top - 5),
    };
  }

  it('el botón Etiqueta activa el modo y selecciona annotations', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    expect(labelButton()).toHaveAttribute('aria-pressed', 'false');

    activateLabelMode();

    expect(labelButton()).toHaveAttribute('aria-pressed', 'true');
    expect(actions.setActiveLayer).toHaveBeenCalledWith('annotations');
    expect(actions.beginStroke).not.toHaveBeenCalled();
  });

  it('muestra un campo de texto accesible limitado al máximo v4', () => {
    renderView();

    activateLabelMode();

    const input = screen.getByLabelText(LABEL_COPY.textLabel);

    expect(input).toHaveAttribute(
      'maxLength',
      String(MAP_DOCUMENT_V4_LIMITS.maxTextLength),
    );
    expect(input).toHaveFocus();
  });

  it('escribir en el campo no dispara los atajos del lienzo', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    activateLabelMode();

    const input = screen.getByLabelText(LABEL_COPY.textLabel);

    fireEvent.keyDown(input, { key: 'm' });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(actions.toggleMeasure).not.toHaveBeenCalled();
    expect(labelButton()).toHaveAttribute('aria-pressed', 'true');
  });

  it('un clic con texto válido coloca la etiqueta y conserva el texto', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    activateLabelMode();

    const input = screen.getByLabelText(LABEL_COPY.textLabel);

    fireEvent.change(input, { target: { value: LABEL_TEXT } });

    const point = screenToDocument(camera, VIEWPORT, { x: 400, y: 250 });

    fireEvent.pointerDown(labelSurface(), {
      button: 0,
      pointerId: 1,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.placeLabel).toHaveBeenCalledTimes(1);
    expect(actions.placeLabel).toHaveBeenCalledWith(LABEL_TEXT, point);
    expect(actions.beginStroke).not.toHaveBeenCalled();
    expect(actions.placeStamp).not.toHaveBeenCalled();
    expect(input).toHaveValue(LABEL_TEXT);
  });

  it('un clic con texto vacío o solo espacios no crea etiqueta y avisa', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    activateLabelMode();

    const input = screen.getByLabelText(LABEL_COPY.textLabel);

    fireEvent.change(input, { target: { value: '   \n  ' } });
    fireEvent.pointerDown(labelSurface(), {
      button: 0,
      pointerId: 1,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.placeLabel).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      LABEL_COPY.textRequired,
    );
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveFocus();
  });

  it('un clic fuera del papel no coloca etiquetas', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    activateLabelMode();
    fireEvent.change(screen.getByLabelText(LABEL_COPY.textLabel), {
      target: { value: LABEL_TEXT },
    });

    const outside = surfacePointOutsidePaper();

    fireEvent.pointerDown(labelSurface(), {
      button: 0,
      pointerId: 1,
      clientX: outside.x,
      clientY: outside.y,
    });

    expect(actions.placeLabel).not.toHaveBeenCalled();
    expect(actions.beginStroke).not.toHaveBeenCalled();
  });

  it.each([
    { description: 'oculta', layer: { visible: false } },
    { description: 'bloqueada', layer: { locked: true } },
    {
      description: 'oculta y bloqueada',
      layer: { visible: false, locked: true },
    },
  ])(
    'con annotations $description el clic no coloca etiquetas',
    ({ layer }) => {
      const actions = makeDocumentActions();

      renderView({
        documentState: makeState({
          document: makeDocumentWithLayers({ annotations: layer }),
        }),
        documentActions: actions,
      });

      activateLabelMode();
      fireEvent.change(screen.getByLabelText(LABEL_COPY.textLabel), {
        target: { value: LABEL_TEXT },
      });
      fireEvent.pointerDown(labelSurface(), {
        button: 0,
        pointerId: 1,
        clientX: 400,
        clientY: 250,
      });

      expect(actions.placeLabel).not.toHaveBeenCalled();
      expect(actions.beginStroke).not.toHaveBeenCalled();
    },
  );

  it('activar Medir abandona el modo Etiqueta', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    activateLabelMode();

    fireEvent.click(screen.getByRole('button', { name: COPY.toolbar.measure }));

    expect(actions.toggleMeasure).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-label-active',
      'false',
    );
  });

  it('activar un sello abandona el modo Etiqueta', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    activateLabelMode();

    fireEvent.click(screen.getByRole('button', { name: COPY.toolbar.forest }));

    expect(actions.setActiveLayer).toHaveBeenCalledWith('vegetation');
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-label-active',
      'false',
    );
  });

  it('Escape sale del modo Etiqueta', () => {
    renderView();

    activateLabelMode();

    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-label-active',
      'true',
    );

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-label-active',
      'false',
    );
  });
});

describe('editor raster: capacidad del documento', () => {
  const WARNING_CAPACITY: RasterEditorState['capacity'] = {
    level: 'warning',
    quota: 'strokes',
    used: 4_500,
    limit: MAP_DOCUMENT_V4_LIMITS.maxBrushOperations,
    ratio: 0.9,
  };
  const FULL_CAPACITY: RasterEditorState['capacity'] = {
    level: 'full',
    quota: 'strokes',
    used: MAP_DOCUMENT_V4_LIMITS.maxBrushOperations,
    limit: MAP_DOCUMENT_V4_LIMITS.maxBrushOperations,
    ratio: 1,
  };

  it('muestra y anuncia el aviso con la cuota más restrictiva', () => {
    const { container } = renderView({
      documentState: makeState({ capacity: WARNING_CAPACITY }),
    });
    const root = screen.getByTestId('raster-editor');
    const indicator = container.querySelector(
      '[data-raster-capacity-indicator="warning"]',
    );
    const announcer = container.querySelector(
      '[data-raster-capacity-announcer="warning"]',
    );

    expect(root).toHaveAttribute('data-raster-capacity', 'warning');
    expect(root).toHaveAttribute('data-raster-capacity-quota', 'strokes');
    expect(root).toHaveAttribute('data-raster-capacity-used', '4500');
    expect(root).toHaveAttribute(
      'data-raster-capacity-limit',
      String(MAP_DOCUMENT_V4_LIMITS.maxBrushOperations),
    );
    expect(indicator).toHaveTextContent('trazos:');
    expect(indicator).toHaveTextContent(
      `${FORMATS.formatNumber(4_500)} / ${FORMATS.formatNumber(5_000)}`,
    );
    expect(indicator).toHaveTextContent('guardar puede fallar');
    expect(announcer).toHaveTextContent(
      `límite ${FORMATS.formatNumber(5_000)}`,
    );
    expect(announcer).toHaveTextContent('guardar puede fallar');
    // El consumo no viaja en la región viva: así no se reanuncia cada trazo.
    expect(announcer).not.toHaveTextContent(FORMATS.formatNumber(4_500));
  });

  it('con warning permite pintar y las altas siguen habilitadas', () => {
    const actions = makeDocumentActions();

    renderView({
      documentState: makeState({ capacity: WARNING_CAPACITY }),
      documentActions: actions,
    });

    expect(
      screen.getByRole('button', { name: COPY.toolbar.forest }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', {
        name: messages.maps.editor.toolbar.line,
      }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: messages.maps.editor.label.title }),
    ).toBeEnabled();

    fireEvent.pointerDown(
      screen.getByRole('group', { name: COPY.canvasLabel('Costa raster') }),
      { button: 0, pointerId: 1, clientX: 400, clientY: 250 },
    );

    expect(actions.beginStroke).toHaveBeenCalledTimes(1);
  });

  it('con full deshabilita las altas y descarta el gesto de pintura', () => {
    const actions = makeDocumentActions();
    const { container } = renderView({
      documentState: makeState({ capacity: FULL_CAPACITY }),
      documentActions: actions,
    });
    const raf = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        callback(0);

        return 0;
      });

    const root = screen.getByTestId('raster-editor');

    expect(root).toHaveAttribute('data-raster-capacity', 'full');
    expect(
      screen.getByRole('button', { name: COPY.toolbar.forest }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: COPY.toolbar.mountain }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', {
        name: messages.maps.editor.toolbar.line,
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: messages.maps.editor.label.title }),
    ).toBeDisabled();

    fireEvent.pointerDown(
      screen.getByRole('group', { name: COPY.canvasLabel('Costa raster') }),
      { button: 0, pointerId: 1, clientX: 400, clientY: 250 },
    );

    expect(actions.beginStroke).not.toHaveBeenCalled();
    // El intento descartado vuelve a anunciar el aviso sin iniciar el trazo.
    expect(
      container.querySelector('#wc-raster-editor-announcer'),
    ).toHaveTextContent('no se pueden crear más elementos');

    raf.mockRestore();
  });
});

describe('editor raster: brocha de área', () => {
  const camera = fitCamera(SIZE, VIEWPORT);
  // Configuración por defecto de la vista: el test la repite para comprobar
  // que el gesto captura exactamente lo que muestran los controles.
  const AREA_BRUSH: RasterAreaBrushConfig = {
    stamp: 'forest',
    density: 12,
    radius: 24,
    minScale: 0.6,
    maxScale: 1.4,
    minSeparation: 12,
    seed: 1,
  };

  function areaView(
    documentState: RasterEditorState,
    documentActions: RasterEditorActions = makeDocumentActions(),
  ) {
    return (
      <I18nProvider locale="es">
        <MapEditorRasterView
          detail={makeDetail()}
          status="empty"
          camera={camera}
          viewport={VIEWPORT}
          actions={makeCameraActions()}
          documentState={documentState}
          documentActions={documentActions}
          conflictBanner={null}
          onResolveConflict={vi.fn()}
          setCanvasRef={vi.fn()}
          setOperationsCanvasRef={vi.fn()}
          setContainerRef={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>
    );
  }

  function areaSurface(): HTMLElement {
    return screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });
  }

  function activateArea(): void {
    fireEvent.click(screen.getByRole('button', { name: COPY.area.toggle }));
  }

  function areaControl(
    container: HTMLElement,
    id: string,
  ): HTMLInputElement | HTMLSelectElement {
    const control = container.querySelector(`[data-raster-area="${id}"]`);

    expect(control).not.toBeNull();

    return control as HTMLInputElement | HTMLSelectElement;
  }

  /** Estado del gesto de área con la configuración por defecto de la vista. */
  function areaState(
    overrides: Partial<RasterEditorState['area']> = {},
    brushOverrides: Partial<RasterAreaBrushConfig> = {},
  ): RasterEditorState['area'] {
    return {
      active: true,
      layerId: 'vegetation',
      brush: { ...AREA_BRUSH, ...brushOverrides },
      points: [
        { x: 400, y: 300 },
        { x: 600, y: 400 },
      ],
      ...overrides,
    };
  }

  /** Centros de los sellos dibujados, en orden, para comparar repartos. */
  function stampCenters(overlay: Element | null): string {
    return Array.from(overlay?.querySelectorAll('circle') ?? [])
      .map(
        (circle) => `${circle.getAttribute('cx')},${circle.getAttribute('cy')}`,
      )
      .join(' ');
  }

  it('el modo Área muestra los controles y activa la capa del sello', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();
    const { container } = renderView({ documentActions: actions });
    const root = screen.getByTestId('raster-editor');

    expect(root).toHaveAttribute('data-area-active', 'false');
    expect(container.querySelector('[data-raster-area-controls]')).toBeNull();

    await user.click(screen.getByRole('button', { name: COPY.area.toggle }));

    expect(root).toHaveAttribute('data-area-active', 'true');
    expect(root).toHaveAttribute('data-area-tool', 'paint');
    expect(root).toHaveAttribute('data-area-stamp', 'forest');
    expect(
      container.querySelector('[data-raster-area-controls]'),
    ).not.toBeNull();
    expect(actions.setActiveLayer).toHaveBeenCalledWith('vegetation');
  });

  it('Área y sello son excluyentes en ambos sentidos', async () => {
    const user = userEvent.setup();

    renderView();

    const root = screen.getByTestId('raster-editor');

    await user.click(screen.getByRole('button', { name: COPY.area.toggle }));
    expect(root).toHaveAttribute('data-area-active', 'true');

    await user.click(screen.getByRole('button', { name: COPY.toolbar.forest }));
    expect(root).toHaveAttribute('data-area-active', 'false');
    expect(root).toHaveAttribute('data-stamp-kind', 'forest');

    await user.click(screen.getByRole('button', { name: COPY.area.toggle }));
    expect(root).toHaveAttribute('data-area-active', 'true');
    expect(root).not.toHaveAttribute('data-stamp-kind');
  });

  it('cada parámetro de los controles viaja al gesto iniciado', () => {
    const actions = makeDocumentActions();
    const { container } = renderView({ documentActions: actions });

    activateArea();

    fireEvent.change(areaControl(container, 'stamp'), {
      target: { value: 'mountain' },
    });
    fireEvent.change(areaControl(container, 'radius'), {
      target: { value: '40' },
    });
    fireEvent.change(areaControl(container, 'density'), {
      target: { value: '30' },
    });
    fireEvent.change(areaControl(container, 'min-scale'), {
      target: { value: '0.8' },
    });
    fireEvent.change(areaControl(container, 'max-scale'), {
      target: { value: '2.5' },
    });
    fireEvent.change(areaControl(container, 'separation'), {
      target: { value: '20' },
    });

    fireEvent.pointerDown(areaSurface(), {
      button: 0,
      pointerId: 3,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.beginArea).toHaveBeenCalledTimes(1);
    expect(actions.beginArea).toHaveBeenCalledWith(
      {
        stamp: 'mountain',
        density: 30,
        radius: 40,
        minScale: 0.8,
        maxScale: 2.5,
        minSeparation: 20,
        seed: 1,
      },
      screenToDocument(camera, VIEWPORT, { x: 400, y: 250 }),
    );
  });

  it('mantiene la coherencia entre escala mínima y máxima', () => {
    const { container } = renderView();

    activateArea();

    const min = areaControl(container, 'min-scale') as HTMLInputElement;
    const max = areaControl(container, 'max-scale') as HTMLInputElement;

    // Subir la mínima por encima de la máxima arrastra la máxima.
    fireEvent.change(min, { target: { value: '3' } });
    expect(min.value).toBe('3');
    expect(max.value).toBe('3');

    // Bajar la máxima por debajo de la mínima arrastra la mínima.
    fireEvent.change(max, { target: { value: '1' } });
    expect(max.value).toBe('1');
    expect(min.value).toBe('1');
  });

  it('regenerar semilla avanza de forma determinista desde la misma semilla', () => {
    const { container } = renderView();
    const root = screen.getByTestId('raster-editor');
    const regenerate = (): void => {
      fireEvent.click(
        screen.getByRole('button', { name: COPY.area.regenerateSeed }),
      );
    };

    activateArea();

    const seedInput = areaControl(container, 'seed') as HTMLInputElement;

    regenerate();
    const first = root.getAttribute('data-area-seed');

    regenerate();
    const second = root.getAttribute('data-area-seed');

    expect(first).not.toBe('1');
    expect(second).not.toBe(first);

    // Volver a la semilla inicial reproduce exactamente la misma secuencia.
    fireEvent.change(seedInput, { target: { value: '1' } });
    expect(root).toHaveAttribute('data-area-seed', '1');

    regenerate();
    expect(root).toHaveAttribute('data-area-seed', first ?? '');

    regenerate();
    expect(root).toHaveAttribute('data-area-seed', second ?? '');
  });

  it('el gesto pintar inicia, acumula y confirma el área una sola vez', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });
    activateArea();

    const surface = areaSurface();
    const down = screenToDocument(camera, VIEWPORT, { x: 400, y: 250 });
    const move = screenToDocument(camera, VIEWPORT, { x: 420, y: 270 });
    const up = screenToDocument(camera, VIEWPORT, { x: 440, y: 290 });

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 5,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.beginArea).toHaveBeenCalledTimes(1);
    expect(actions.beginArea).toHaveBeenCalledWith(
      expect.objectContaining({ stamp: 'forest' }),
      down,
    );

    fireEvent.pointerMove(surface, {
      pointerId: 5,
      clientX: 420,
      clientY: 270,
    });
    expect(actions.addAreaPoints).toHaveBeenCalledWith([move]);

    fireEvent.pointerUp(surface, {
      pointerId: 5,
      clientX: 440,
      clientY: 290,
    });
    expect(actions.addAreaPoints).toHaveBeenCalledWith([up]);
    // Un único commit por gesto: el hook agrupa los sellos en un paso.
    expect(actions.commitArea).toHaveBeenCalledTimes(1);
    expect(actions.beginStroke).not.toHaveBeenCalled();
  });

  it('Esc sale del modo área y cancela el gesto pendiente', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });
    activateArea();

    fireEvent.pointerDown(areaSurface(), {
      button: 0,
      pointerId: 6,
      clientX: 400,
      clientY: 250,
    });
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(actions.cancelArea).toHaveBeenCalled();
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-area-active',
      'false',
    );
  });

  it('el modo borrar reutiliza el gesto de borrado de la capa activa', () => {
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });
    activateArea();
    fireEvent.click(screen.getByRole('radio', { name: COPY.area.erase }));

    const surface = areaSurface();
    const down = screenToDocument(camera, VIEWPORT, { x: 400, y: 250 });

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 7,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.beginErase).toHaveBeenCalledWith(down);
    expect(actions.beginArea).not.toHaveBeenCalled();

    fireEvent.pointerUp(surface, {
      pointerId: 7,
      clientX: 440,
      clientY: 290,
    });

    expect(actions.commitErase).toHaveBeenCalledTimes(1);
  });

  it('previsualiza el reparto solo al pintar y con gesto activo', () => {
    const { container, rerender } = render(
      areaView(makeState({ area: areaState() })),
    );

    activateArea();

    const overlay = container.querySelector('[data-raster-area="overlay"]');
    const stamps = Number(overlay?.getAttribute('data-raster-area-stamps'));

    expect(overlay).not.toBeNull();
    expect(stamps).toBeGreaterThan(0);
    expect(overlay?.querySelectorAll('circle')).toHaveLength(stamps);
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-area-preview-stamps',
      String(stamps),
    );

    // En modo borrar no hay reparto que previsualizar.
    fireEvent.click(screen.getByRole('radio', { name: COPY.area.erase }));
    expect(container.querySelector('[data-raster-area="overlay"]')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: COPY.area.paint }));

    // Densidad 0: el overlay existe, pero no pide ni dibuja sellos.
    rerender(areaView(makeState({ area: areaState({}, { density: 0 }) })));

    const emptyOverlay = container.querySelector(
      '[data-raster-area="overlay"]',
    );

    expect(emptyOverlay).toHaveAttribute('data-raster-area-stamps', '0');
    expect(emptyOverlay?.querySelectorAll('circle')).toHaveLength(0);

    // La semilla cambia el reparto: mismos parámetros, otra posición.
    rerender(areaView(makeState({ area: areaState({}, { seed: 1 }) })));
    const seedOne = stampCenters(
      container.querySelector('[data-raster-area="overlay"]'),
    );

    rerender(areaView(makeState({ area: areaState({}, { seed: 2 }) })));
    const seedTwo = stampCenters(
      container.querySelector('[data-raster-area="overlay"]'),
    );

    expect(seedOne).not.toBe('');
    expect(seedTwo).not.toBe(seedOne);

    // El reparto puede pedir miles de sellos: el DOM se corta en 600.
    rerender(
      areaView(
        makeState({
          area: areaState(
            {
              points: [
                { x: 0, y: 0 },
                { x: SIZE.width, y: SIZE.height },
              ],
            },
            { density: 100, minSeparation: 0 },
          ),
        }),
      ),
    );

    const cappedOverlay = container.querySelector(
      '[data-raster-area="overlay"]',
    );

    expect(
      Number(cappedOverlay?.getAttribute('data-raster-area-stamps')),
    ).toBeGreaterThan(600);
    expect(cappedOverlay?.querySelectorAll('circle')).toHaveLength(600);
  });

  it('con la capa del sello oculta o bloqueada avisa y no inicia el gesto', async () => {
    const actions = makeDocumentActions();
    const { rerender } = render(
      areaView(
        makeState({
          document: makeDocumentWithLayers({ vegetation: { visible: false } }),
        }),
        actions,
      ),
    );
    const unavailable = COPY.area.layerUnavailable(
      COPY.layers.names.vegetation,
    );

    activateArea();

    expect(screen.getByRole('note')).toHaveTextContent(unavailable);

    fireEvent.pointerDown(areaSurface(), {
      button: 0,
      pointerId: 8,
      clientX: 400,
      clientY: 250,
    });

    expect(actions.beginArea).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(
        document.getElementById('wc-raster-editor-announcer'),
      ).toHaveTextContent(unavailable);
    });

    rerender(
      areaView(
        makeState({
          document: makeDocumentWithLayers({ vegetation: { locked: true } }),
        }),
        actions,
      ),
    );

    expect(screen.getByRole('note')).toHaveTextContent(unavailable);

    fireEvent.pointerDown(areaSurface(), {
      button: 0,
      pointerId: 9,
      clientX: 420,
      clientY: 260,
    });

    expect(actions.beginArea).not.toHaveBeenCalled();
  });

  it('deshabilita deshacer y rehacer mientras hay gesto de área', () => {
    const { container, rerender } = render(
      areaView(makeState({ canUndo: true, canRedo: true, area: areaState() })),
    );

    expect(
      container.querySelector('[data-raster-action="undo"]'),
    ).toBeDisabled();
    expect(
      container.querySelector('[data-raster-action="redo"]'),
    ).toBeDisabled();

    rerender(areaView(makeState({ canUndo: true, canRedo: true })));

    expect(
      container.querySelector('[data-raster-action="undo"]'),
    ).toBeEnabled();
    expect(
      container.querySelector('[data-raster-action="redo"]'),
    ).toBeEnabled();
  });

  it('expone el segmentado y los controles con nombres accesibles', () => {
    render(areaView(makeState()));

    activateArea();

    const modeGroup = screen.getByRole('radiogroup', {
      name: COPY.area.modeGroup,
    });
    const paint = within(modeGroup).getByRole('radio', {
      name: COPY.area.paint,
    });
    const erase = within(modeGroup).getByRole('radio', {
      name: COPY.area.erase,
    });

    expect(paint).toHaveAttribute('aria-checked', 'true');
    expect(erase).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(erase);

    expect(erase).toHaveAttribute('aria-checked', 'true');
    expect(paint).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(paint);

    for (const label of [
      COPY.area.stampLabel,
      COPY.area.radiusLabel,
      COPY.area.densityLabel,
      COPY.area.minScaleLabel,
      COPY.area.maxScaleLabel,
      COPY.area.separationLabel,
      COPY.area.seedLabel,
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });

  it('no tiene violaciones críticas de axe con la brocha activa', async () => {
    const { container } = render(areaView(makeState()));

    activateArea();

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
