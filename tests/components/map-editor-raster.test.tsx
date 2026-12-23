import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFormatters } from '@/renderer/i18n/formats';
import { I18nProvider } from '@/renderer/i18n/provider';
import { formatScaleBarValue } from '@/renderer/maps/editor/measure';
import { chooseScaleBar } from '@/renderer/maps/editor/scale-bar';
import { es as messages } from '@/renderer/messages/es';
import {
  RASTER_BRUSH_PRESET,
  type RasterEditorActions,
  type RasterEditorState,
} from '@/renderer/hooks/use-raster-editor';
import {
  MapEditorRasterView,
  type MapEditorRasterViewProps,
  type RasterViewActions,
} from '@/renderer/pages/map-editor-raster-view';
import {
  fitCamera,
  zoomPercent,
  type RasterCamera,
} from '@/renderer/raster/camera';
import type {
  MapAssetSummary,
  WorldCraftMapAssetsApi,
} from '@/shared/contracts/map-assets';
import type { MapDetail } from '@/shared/contracts/maps';
import { ipcOk } from '@/shared/contracts/result';
import {
  MAP_DOCUMENT_V4_LIMITS,
  createEmptyMapDocumentV4,
  type MapV4LayerId,
} from '@/shared/maps/document-v4';
import { createDefaultMapStyle } from '@/shared/maps/style';

const COPY = messages.maps.raster;
const FORMATS = createFormatters('es');
const DOCUMENT = createEmptyMapDocumentV4();
const SIZE = DOCUMENT.canvas;

function makeDetail(): MapDetail {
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
  };
}

function makeActions(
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

function makeDocumentState(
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

function renderView(
  overrides: Partial<MapEditorRasterViewProps> = {},
): ReturnType<typeof render> {
  const viewport = { width: 1_000, height: 600 };
  const actions = overrides.actions ?? makeActions();

  return render(
    <I18nProvider locale="es">
      <MapEditorRasterView
        detail={makeDetail()}
        status="ready"
        camera={fitCamera(SIZE, viewport)}
        viewport={viewport}
        actions={actions}
        documentState={makeDocumentState()}
        documentActions={makeDocumentActions()}
        exportPending={false}
        onExport={vi.fn()}
        conflictBanner={null}
        onResolveConflict={vi.fn()}
        setCanvasRef={vi.fn()}
        setOperationsCanvasRef={vi.fn()}
        setContainerRef={vi.fn()}
        onBack={vi.fn()}
        {...overrides}
      />
    </I18nProvider>,
  );
}

describe('editor raster: estados', () => {
  it('loading muestra la placa y no anuncia error', () => {
    renderView({ status: 'loading' });

    expect(screen.getByText(COPY.loading)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-raster-status',
      'loading',
    );
  });

  it('vacío muestra el chip no modal y el lienzo', () => {
    renderView({ status: 'empty' });

    expect(screen.getByText(COPY.empty.badge)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('raster-editor-canvas')).toBeInTheDocument();
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-empty',
      'true',
    );
  });

  it('WebGL2 no disponible explica el problema y permite reintentar', async () => {
    const user = userEvent.setup();
    const recheck = vi.fn();

    renderView({
      status: 'webgl-unsupported',
      actions: makeActions({ recheck }),
    });

    expect(screen.getByRole('alert')).toHaveTextContent(COPY.unsupported.title);
    await user.click(
      screen.getByRole('button', { name: COPY.unsupported.recheck }),
    );
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId('raster-editor-canvas'),
    ).not.toBeInTheDocument();
    // Sin lienzo no se ofrecen controles de cámara muertos.
    expect(
      screen.queryByRole('group', { name: COPY.toolbar.viewGroup }),
    ).not.toBeInTheDocument();
  });

  it('un documento inválido y un error de carga tienen salidas claras', () => {
    const { rerender } = renderView({ status: 'invalid' });

    expect(screen.getByRole('alert')).toHaveTextContent(
      messages.maps.editor.canvas.invalidTitle,
    );

    rerender(
      <I18nProvider locale="es">
        <MapEditorRasterView
          detail={makeDetail()}
          status="load-error"
          camera={fitCamera(SIZE, { width: 1_000, height: 600 })}
          viewport={{ width: 1_000, height: 600 }}
          actions={makeActions()}
          documentState={makeDocumentState()}
          documentActions={makeDocumentActions()}
          conflictBanner={null}
          onResolveConflict={vi.fn()}
          setCanvasRef={vi.fn()}
          setOperationsCanvasRef={vi.fn()}
          setContainerRef={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      messages.maps.editor.canvas.loadErrorTitle,
    );
  });
});

describe('editor raster: controles de cámara', () => {
  it('presenta los cinco controles de cámara y despacha los de vista', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    const viewport = { width: 1_000, height: 600 };

    renderView({ actions, camera: fitCamera(SIZE, viewport) });

    await user.click(screen.getByRole('button', { name: COPY.toolbar.zoomIn }));
    await user.click(
      screen.getByRole('button', { name: COPY.toolbar.actualSizeShort }),
    );
    await user.click(screen.getByRole('button', { name: COPY.toolbar.fit }));

    expect(actions.zoomIn).toHaveBeenCalledTimes(1);
    expect(actions.actualSize).toHaveBeenCalledTimes(1);
    expect(actions.fit).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: COPY.toolbar.zoomOut }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: COPY.toolbar.zoomIn }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: COPY.toolbar.fit }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: COPY.toolbar.actualSizeShort }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: COPY.toolbar.fullscreen }),
    ).toBeEnabled();
  });

  it('la rejilla se alterna con aria-pressed y anuncia el cambio', async () => {
    const user = userEvent.setup();

    renderView();
    const grid = screen.getByRole('button', { name: COPY.toolbar.grid });

    expect(grid).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-grid',
      'on',
    );

    await user.click(grid);

    expect(grid).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-grid',
      'off',
    );
    await waitFor(() => {
      expect(screen.getByText(COPY.announce.gridOff)).toBeInTheDocument();
    });
  });

  it('los atajos del lienzo panean y cambian el zoom', () => {
    const actions = makeActions();
    const viewport = { width: 1_000, height: 600 };

    renderView({ actions, camera: fitCamera(SIZE, viewport) });
    const surface = screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });

    fireEvent.keyDown(surface, { key: 'ArrowRight' });
    fireEvent.keyDown(surface, { key: 'ArrowUp', shiftKey: true });
    fireEvent.keyDown(surface, { key: '+' });
    fireEvent.keyDown(surface, { key: '-' });
    fireEvent.keyDown(surface, { key: '1' });
    fireEvent.keyDown(surface, { key: '0' });

    expect(actions.pan).toHaveBeenNthCalledWith(1, -40, 0);
    expect(actions.pan).toHaveBeenNthCalledWith(2, 0, 160);
    expect(actions.zoomIn).toHaveBeenCalledTimes(1);
    expect(actions.zoomOut).toHaveBeenCalledTimes(1);
    expect(actions.actualSize).toHaveBeenCalledTimes(1);
    expect(actions.fit).toHaveBeenCalledTimes(1);
  });

  it('arrastrar con el botón central y rodar mueven la cámara con el puntero', () => {
    const actions = makeActions();

    renderView({ actions });
    const surface = screen.getByRole('group', {
      name: COPY.canvasLabel('Costa raster'),
    });

    // El botón izquierdo pinta; el paneo por arrastre vive en el botón central.
    fireEvent.pointerDown(surface, {
      button: 1,
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    });
    expect(surface).toHaveFocus();
    fireEvent.pointerMove(surface, {
      pointerId: 1,
      clientX: 140,
      clientY: 120,
    });
    fireEvent.pointerUp(surface, { pointerId: 1 });

    expect(actions.pan).toHaveBeenCalledWith(40, 20);

    fireEvent.wheel(surface, { deltaY: -100, clientX: 200, clientY: 150 });
    expect(actions.zoomAt).toHaveBeenCalledTimes(1);
  });
});

describe('editor raster: exportación PNG', () => {
  it('el botón Exportar despacha la acción y muestra el estado pendiente', async () => {
    const user = userEvent.setup();
    const onExport = vi.fn();

    const { rerender } = renderView({ onExport });

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.export.submit,
      }),
    );
    expect(onExport).toHaveBeenCalledTimes(1);

    rerender(
      <I18nProvider locale="es">
        <MapEditorRasterView
          detail={makeDetail()}
          status="ready"
          camera={fitCamera(SIZE, { width: 1_000, height: 600 })}
          viewport={{ width: 1_000, height: 600 }}
          actions={makeActions()}
          documentState={makeDocumentState()}
          documentActions={makeDocumentActions()}
          exportPending
          onExport={onExport}
          conflictBanner={null}
          onResolveConflict={vi.fn()}
          setCanvasRef={vi.fn()}
          setOperationsCanvasRef={vi.fn()}
          setContainerRef={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>,
    );

    const pending = screen.getByRole('button', {
      name: messages.maps.editor.export.pending,
    });

    expect(pending).toBeDisabled();
    expect(pending).toHaveAttribute('aria-busy', 'true');
  });
});

describe('editor raster: pantalla completa', () => {
  it('entra en modo ventana, mueve el foco y sale con Esc', async () => {
    const user = userEvent.setup();

    renderView();
    const root = screen.getByTestId('raster-editor');
    const toggle = screen.getByRole('button', {
      name: COPY.toolbar.fullscreen,
    });

    await user.click(toggle);

    expect(root).toHaveAttribute('data-fullscreen', 'true');
    expect(root).toHaveAttribute('data-fullscreen-mode', 'window');
    expect(
      screen
        .getByTestId('raster-editor')
        .querySelector('[data-fullscreen-notice="window"]'),
    ).not.toBeNull();
    expect(
      screen.getByRole('group', { name: COPY.canvasLabel('Costa raster') }),
    ).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(root).toHaveAttribute('data-fullscreen', 'false');
    expect(toggle).toHaveFocus();
  });
});

describe('editor raster: overlay de operaciones', () => {
  it('monta el canvas de operaciones después del papel y conserva el WebGL', () => {
    renderView();

    const root = screen.getByTestId('raster-editor');
    const overlay = screen.getByTestId('raster-editor-operations');
    const webglCanvas = screen.getByTestId('raster-editor-canvas');
    const paper = root.querySelector('.wc-raster-editor__paper');

    expect(overlay).toHaveAttribute('aria-hidden', 'true');
    expect(overlay).toHaveClass('wc-raster-editor__canvas');
    expect(overlay).toHaveClass('wc-raster-editor__operations');
    expect(webglCanvas).toBeInTheDocument();
    expect(paper).not.toBeNull();

    if (paper === null) {
      throw new Error('El papel raster no está en el DOM.');
    }

    const relation = paper.compareDocumentPosition(overlay);

    // El overlay se monta después del papel para quedar por encima en el
    // apilado DOM, igual que en la vista real.
    expect(relation & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
});

describe('editor raster: escala gráfica', () => {
  const viewport = { width: 1_000, height: 600 };
  const camera = fitCamera(SIZE, viewport);

  function view(
    withCamera: RasterCamera,
    state: RasterEditorState = makeDocumentState(),
  ) {
    return (
      <I18nProvider locale="es">
        <MapEditorRasterView
          detail={makeDetail()}
          status="ready"
          camera={withCamera}
          viewport={viewport}
          actions={makeActions()}
          documentState={state}
          documentActions={makeDocumentActions()}
          exportPending={false}
          onExport={vi.fn()}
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

  /** Etiqueta esperada con la misma lógica pura que usa la vista. */
  function expectedScaleLabel(metersPerPixel: number, scale: number) {
    const bar = chooseScaleBar(metersPerPixel / scale);

    if (bar === null) {
      throw new Error(
        'Los datos de la prueba deben producir una barra válida.',
      );
    }

    return formatScaleBarValue(
      bar.meters,
      FORMATS.formatNumber,
      messages.maps.editor.measure.unit,
    );
  }

  function openPopover(container: HTMLElement): void {
    fireEvent.click(
      container.querySelector('[data-raster-action="metadata"]') as HTMLElement,
    );
  }

  it('no pinta la escala gráfica sobre el papel', () => {
    const { container } = render(view(camera));
    const paper = container.querySelector('.wc-raster-editor__paper');

    expect(paper).not.toBeNull();
    expect(paper?.querySelector('.wc-raster-editor__scale-bar')).toBeNull();
    expect(
      screen.queryByRole('img', { name: /^Escala gráfica: / }),
    ).not.toBeInTheDocument();
  });

  it('recalcula la escala del popover al cambiar el zoom', () => {
    const zoomedScale = camera.scale * 2;
    const { container, rerender } = render(view(camera));

    openPopover(container);

    expect(
      screen.getByText(
        expectedScaleLabel(DOCUMENT.canvas.metersPerPixel, camera.scale),
      ),
    ).toBeInTheDocument();

    rerender(view({ ...camera, scale: zoomedScale }));

    expect(
      screen.getByText(
        expectedScaleLabel(DOCUMENT.canvas.metersPerPixel, zoomedScale),
      ),
    ).toBeInTheDocument();
  });

  it('actualiza el resumen al cambiar la escala del documento', () => {
    const metersPerPixel = DOCUMENT.canvas.metersPerPixel * 2;
    const document = createEmptyMapDocumentV4({ canvas: { metersPerPixel } });
    const { container, rerender } = render(view(camera));

    openPopover(container);

    expect(
      screen.getByText(
        expectedScaleLabel(DOCUMENT.canvas.metersPerPixel, camera.scale),
      ),
    ).toBeInTheDocument();

    rerender(view(camera, makeDocumentState({ document })));

    expect(
      screen.getByText(expectedScaleLabel(metersPerPixel, camera.scale)),
    ).toBeInTheDocument();
  });
});

describe('editor raster: sellos', () => {
  /**
   * Renderiza la vista con acciones simuladas y permite sincronizar la capa
   * activa con un rerender: en el editor real, `setActiveLayer` actualiza la
   * prop `activeLayerId` desde el hook, pero aquí el mock no lo hace y la
   * restauración solo ocurre si la capa activa sigue siendo la del sello.
   */
  function renderStampView(initialState: Partial<RasterEditorState> = {}) {
    const actions = makeDocumentActions();
    const viewport = { width: 1_000, height: 600 };
    const camera = fitCamera(SIZE, viewport);
    const view = (state: Partial<RasterEditorState>) => (
      <I18nProvider locale="es">
        <MapEditorRasterView
          detail={makeDetail()}
          status="ready"
          camera={camera}
          viewport={viewport}
          actions={makeActions()}
          documentState={makeDocumentState(state)}
          documentActions={actions}
          conflictBanner={null}
          onResolveConflict={vi.fn()}
          setCanvasRef={vi.fn()}
          setOperationsCanvasRef={vi.fn()}
          setContainerRef={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>
    );
    const result = render(view(initialState));

    return {
      actions,
      syncActiveLayer: (activeLayerId: MapV4LayerId): void => {
        result.rerender(view({ ...initialState, activeLayerId }));
      },
    };
  }

  it('expone Bosque y Montaña en el grupo de sellos con selección exclusiva', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    renderView({ documentActions: actions });

    const group = screen.getByRole('group', { name: COPY.toolbar.stampGroup });
    const forest = within(group).getByRole('button', {
      name: COPY.toolbar.forest,
    });
    const mountain = within(group).getByRole('button', {
      name: COPY.toolbar.mountain,
    });
    const root = screen.getByTestId('raster-editor');

    expect(forest).toHaveAttribute('data-raster-action', 'stamp-forest');
    expect(mountain).toHaveAttribute('data-raster-action', 'stamp-mountain');
    expect(forest).toHaveAttribute('aria-pressed', 'false');
    expect(mountain).toHaveAttribute('aria-pressed', 'false');
    expect(root).not.toHaveAttribute('data-stamp-kind');

    await user.click(forest);

    expect(forest).toHaveAttribute('aria-pressed', 'true');
    expect(mountain).toHaveAttribute('aria-pressed', 'false');
    expect(root).toHaveAttribute('data-stamp-kind', 'forest');

    await user.click(mountain);

    expect(forest).toHaveAttribute('aria-pressed', 'false');
    expect(mountain).toHaveAttribute('aria-pressed', 'true');
    expect(root).toHaveAttribute('data-stamp-kind', 'mountain');
  });

  it('seleccionar un sello activa su capa y al deseleccionar restaura la previa', async () => {
    const user = userEvent.setup();
    const { actions, syncActiveLayer } = renderStampView();

    const forest = screen.getByRole('button', { name: COPY.toolbar.forest });
    const root = screen.getByTestId('raster-editor');

    await user.click(forest);
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(1, 'vegetation');

    // El hook habría activado vegetation; se simula antes de deseleccionar.
    syncActiveLayer('vegetation');

    await user.click(forest);

    expect(forest).toHaveAttribute('aria-pressed', 'false');
    expect(root).not.toHaveAttribute('data-stamp-kind');
    expect(actions.setActiveLayer).toHaveBeenCalledTimes(2);
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(2, 'terrain');
  });

  it('restaura la capa previa aunque no fuera terrain', async () => {
    const user = userEvent.setup();
    const { actions, syncActiveLayer } = renderStampView({
      activeLayerId: 'water',
    });

    const forest = screen.getByRole('button', { name: COPY.toolbar.forest });

    await user.click(forest);
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(1, 'vegetation');

    syncActiveLayer('vegetation');
    await user.click(forest);

    expect(actions.setActiveLayer).toHaveBeenCalledTimes(2);
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(2, 'water');
  });

  it('pulsar Medir con un sello activo restaura la capa previa', async () => {
    const user = userEvent.setup();
    const { actions, syncActiveLayer } = renderStampView();

    await user.click(screen.getByRole('button', { name: COPY.toolbar.forest }));
    syncActiveLayer('vegetation');

    await user.click(
      screen.getByRole('button', { name: COPY.toolbar.measure }),
    );

    expect(actions.toggleMeasure).toHaveBeenCalledTimes(1);
    expect(actions.setActiveLayer).toHaveBeenCalledTimes(2);
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(2, 'terrain');
    expect(screen.getByTestId('raster-editor')).not.toHaveAttribute(
      'data-stamp-kind',
    );

    // La restauración ocurre antes de despachar el alternado de Medir.
    const restoreOrder =
      vi.mocked(actions.setActiveLayer).mock.invocationCallOrder[1] ?? 0;
    const measureOrder =
      vi.mocked(actions.toggleMeasure).mock.invocationCallOrder[0] ?? 0;

    expect(restoreOrder).toBeLessThan(measureOrder);
  });

  it('la tecla M con un sello activo también restaura la capa previa', async () => {
    const user = userEvent.setup();
    const { actions, syncActiveLayer } = renderStampView();

    await user.click(screen.getByRole('button', { name: COPY.toolbar.forest }));
    syncActiveLayer('vegetation');

    fireEvent.keyDown(window, { key: 'm' });

    expect(actions.toggleMeasure).toHaveBeenCalledTimes(1);
    expect(actions.setActiveLayer).toHaveBeenCalledTimes(2);
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(2, 'terrain');
  });

  it('cambiar de bosque a montaña no recaptura la capa previa', async () => {
    const user = userEvent.setup();
    const { actions, syncActiveLayer } = renderStampView();

    const forest = screen.getByRole('button', { name: COPY.toolbar.forest });
    const mountain = screen.getByRole('button', {
      name: COPY.toolbar.mountain,
    });

    await user.click(forest);
    syncActiveLayer('vegetation');
    await user.click(mountain);

    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(1, 'vegetation');
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(2, 'relief');

    syncActiveLayer('relief');
    await user.click(mountain);

    // Se restaura terrain, la capa previa original, no vegetation.
    expect(actions.setActiveLayer).toHaveBeenCalledTimes(3);
    expect(actions.setActiveLayer).toHaveBeenNthCalledWith(3, 'terrain');
  });

  it('no pisa la capa activa si el usuario la cambió durante el modo sello', async () => {
    const user = userEvent.setup();
    const { actions, syncActiveLayer } = renderStampView();

    const forest = screen.getByRole('button', { name: COPY.toolbar.forest });

    await user.click(forest);
    // El usuario selecciona water manualmente con el sello activo.
    syncActiveLayer('water');

    await user.click(forest);

    expect(forest).toHaveAttribute('aria-pressed', 'false');
    expect(actions.setActiveLayer).toHaveBeenCalledTimes(1);
  });

  it('con Medir activo, seleccionar un sello desactiva la medida', async () => {
    const user = userEvent.setup();
    const actions = makeDocumentActions();

    renderView({
      documentState: makeDocumentState({
        measure: {
          active: true,
          mode: 'distance',
          points: [],
          finished: false,
        },
      }),
      documentActions: actions,
    });

    const forest = screen.getByRole('button', { name: COPY.toolbar.forest });

    await user.click(forest);

    expect(actions.toggleMeasure).toHaveBeenCalledTimes(1);
    expect(actions.setActiveLayer).toHaveBeenCalledWith('vegetation');
    expect(forest).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('editor raster: estado de la miniatura', () => {
  it('anuncia pendiente y éxito en la barra de estado', () => {
    const copy = messages.maps.viewer.thumbnail;
    const { rerender } = renderView({
      documentState: makeDocumentState({ thumbnail: 'pending' }),
    });

    const pending = screen.getByText(copy.pending);

    expect(pending).toHaveAttribute('role', 'status');
    expect(pending).toHaveAttribute('data-raster-thumbnail-state', 'pending');
    expect(screen.queryByText(copy.success)).not.toBeInTheDocument();

    rerender(
      <I18nProvider locale="es">
        <MapEditorRasterView
          detail={makeDetail()}
          status="ready"
          camera={fitCamera(SIZE, { width: 1_000, height: 600 })}
          viewport={{ width: 1_000, height: 600 }}
          actions={makeActions()}
          documentState={makeDocumentState({ thumbnail: 'success' })}
          documentActions={makeDocumentActions()}
          exportPending={false}
          onExport={vi.fn()}
          conflictBanner={null}
          onResolveConflict={vi.fn()}
          setCanvasRef={vi.fn()}
          setOperationsCanvasRef={vi.fn()}
          setContainerRef={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>,
    );

    const success = screen.getByText(copy.success);

    expect(success).toHaveAttribute('role', 'status');
    expect(success).toHaveAttribute('data-raster-thumbnail-state', 'success');
    expect(screen.queryByText(copy.pending)).not.toBeInTheDocument();
  });

  it('el error ofrece reintentar la captura de la miniatura', async () => {
    const user = userEvent.setup();
    const captureThumbnail = vi.fn();

    renderView({
      documentState: makeDocumentState({ thumbnail: 'error' }),
      documentActions: makeDocumentActions({ captureThumbnail }),
    });

    const error = screen.getByText(messages.maps.viewer.thumbnail.error);

    expect(error).toHaveAttribute('role', 'status');
    expect(error).toHaveAttribute('data-raster-thumbnail-state', 'error');

    const retry = screen.getByRole('button', {
      name: messages.maps.editor.save.retry,
    });

    expect(retry).toHaveAttribute('data-raster-action', 'retry-thumbnail');
    await user.click(retry);
    expect(captureThumbnail).toHaveBeenCalledTimes(1);
  });

  it('en reposo no pinta el indicador de miniatura', () => {
    renderView();

    expect(document.querySelector('[data-raster-thumbnail-state]')).toBeNull();
    expect(
      screen.queryByText(messages.maps.viewer.thumbnail.pending),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: messages.maps.editor.save.retry,
      }),
    ).not.toBeInTheDocument();
  });
});

describe('editor raster: biblioteca de assets', () => {
  const ASSET: MapAssetSummary = {
    id: 'asset-raster-1',
    worldId: 'world-1',
    name: 'Sello del faro',
    category: 'stamp',
    pivot: { x: 0.25, y: 0.75 },
    thumbnailAssetId: 'thumb-raster-1',
    image: { width: 320, height: 240, mimeType: 'image/png', byteSize: 4_096 },
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
  };

  /** Instala solo la API de assets que consume el panel. */
  function installMapAssetsApi(): WorldCraftMapAssetsApi {
    const mapAssets: WorldCraftMapAssetsApi = {
      list: async () => ipcOk<readonly MapAssetSummary[]>([ASSET]),
      import: async () => ipcOk({ status: 'cancelled' as const }),
      update: async () => ipcOk({ status: 'updated' as const, asset: ASSET }),
      delete: async () => ipcOk({ status: 'deleted' as const }),
    };

    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: { mapAssets },
    });

    return mapAssets;
  }

  afterEach(() => {
    Reflect.deleteProperty(window, 'worldCraft');
  });

  it('abre la biblioteca desde el rail dentro del inspector y la cierra', async () => {
    const user = userEvent.setup();

    installMapAssetsApi();

    const { container } = renderView();
    const root = screen.getByTestId('raster-editor');
    const toggle = screen.getByRole('button', { name: COPY.assets.title });

    // Ya no hay una caja permanente sobre el lienzo.
    expect(container.querySelector('[data-assets-panel]')).toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(root).toHaveAttribute('data-assets-open', 'false');

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(root).toHaveAttribute('data-assets-open', 'true');
    expect(container.querySelector('[data-assets-drawer]')).not.toBeNull();
    expect(container.querySelector('[data-assets-panel]')).not.toBeNull();
    expect(
      screen.getByRole('complementary', { name: COPY.assets.panelLabel }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('list', { name: COPY.assets.listLabel }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: COPY.assets.collapse }),
    );

    expect(container.querySelector('[data-assets-panel]')).toBeNull();
    expect(root).toHaveAttribute('data-assets-open', 'false');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('Escape cierra el cajón cuando el foco está dentro', async () => {
    const user = userEvent.setup();

    installMapAssetsApi();

    const { container } = renderView();

    await user.click(screen.getByRole('button', { name: COPY.assets.title }));
    await screen.findByRole('list', { name: COPY.assets.listLabel });

    screen
      .getByRole('button', { name: `${COPY.assets.filters.all} (1)` })
      .focus();
    await user.keyboard('{Escape}');

    expect(container.querySelector('[data-assets-panel]')).toBeNull();
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-assets-open',
      'false',
    );
  });

  it('elegir un sello abre la biblioteca en el inspector', async () => {
    const user = userEvent.setup();

    installMapAssetsApi();

    renderView();

    expect(document.querySelector('[data-assets-panel]')).toBeNull();

    await user.click(screen.getByRole('button', { name: COPY.toolbar.forest }));

    expect(document.querySelector('[data-assets-panel]')).not.toBeNull();
    expect(screen.getByTestId('raster-editor')).toHaveAttribute(
      'data-assets-open',
      'true',
    );
  });

  it('elegir un asset pinta el chip y su botón lo retira', async () => {
    const user = userEvent.setup();

    installMapAssetsApi();

    renderView();

    const root = screen.getByTestId('raster-editor');

    expect(root).not.toHaveAttribute('data-active-asset-id');

    await user.click(screen.getByRole('button', { name: COPY.assets.title }));
    await screen.findByRole('list', { name: COPY.assets.listLabel });
    await user.click(
      screen.getByRole('button', { name: COPY.assets.selectNamed(ASSET.name) }),
    );

    expect(root).toHaveAttribute('data-active-asset-id', ASSET.id);
    expect(root).toHaveAttribute('data-active-asset-category', ASSET.category);

    const chip = root.querySelector(`[data-active-asset="${ASSET.id}"]`);

    expect(chip).not.toBeNull();
    expect(chip).toHaveAttribute('data-asset-pivot-x', '0.25');
    expect(chip).toHaveAttribute('data-asset-pivot-y', '0.75');
    expect(
      screen.getByRole('group', { name: COPY.assets.toolGroup }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByText(COPY.assets.announcedActive(ASSET.name)),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: COPY.assets.clearNamed(ASSET.name) }),
    );

    expect(root).not.toHaveAttribute('data-active-asset-id');
    expect(chip).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByText(COPY.assets.announcedCleared),
      ).toBeInTheDocument();
    });
  });

  it('sin API de assets la vista sigue renderizando y el panel avisa', async () => {
    const user = userEvent.setup();

    renderView();

    expect(screen.getByTestId('raster-editor')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: COPY.assets.title }));

    expect(screen.getByText(COPY.assets.unavailable)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('editor raster: ergonomía de la barra y paneles', () => {
  const EDITOR = messages.maps.editor;
  const propertiesToggle = (): HTMLElement =>
    screen.getByRole('button', { name: EDITOR.properties.title });
  const layersToggle = (): HTMLElement =>
    screen.getByRole('button', { name: COPY.layers.title });

  it('agrupa Documento, Sellos, Cartografía, Vista y Paneles con sus controles', () => {
    renderView();

    const documentGroup = screen.getByRole('group', {
      name: COPY.toolbar.documentGroup,
    });
    const stampGroup = screen.getByRole('group', {
      name: COPY.toolbar.stampGroup,
    });
    const cartographyGroup = screen.getByRole('group', {
      name: EDITOR.toolbar.cartographyGroup,
    });
    const viewGroup = screen.getByRole('group', {
      name: COPY.toolbar.viewGroup,
    });
    // La cámara vive en la píldora del pie y usa el grupo compartido del
    // editor; el grupo del toolbar conserva tamaño real y pantalla completa.
    const pillViewGroup = screen.getByRole('group', {
      name: EDITOR.toolbar.viewGroup,
    });
    const panelsGroup = screen.getByRole('group', {
      name: EDITOR.toolbar.panelsGroup,
    });

    // Los ajustes esenciales están a la vista sin abrir Propiedades.
    expect(
      within(stampGroup).getByRole('button', { name: COPY.toolbar.forest }),
    ).toBeInTheDocument();
    expect(
      within(cartographyGroup).getByRole('button', {
        name: COPY.toolbar.measure,
      }),
    ).toBeInTheDocument();
    expect(
      within(pillViewGroup).getByRole('button', { name: COPY.toolbar.grid }),
    ).toBeInTheDocument();
    // La rejilla ya no se duplica en el grupo del toolbar superior.
    expect(
      within(viewGroup).queryByRole('button', { name: COPY.toolbar.grid }),
    ).not.toBeInTheDocument();

    // Deshacer y Rehacer comparten el subgrupo Historial dentro de Documento.
    const historyGroup = within(documentGroup).getByRole('group', {
      name: EDITOR.toolbar.historyGroup,
    });

    expect(
      within(historyGroup).getByRole('button', { name: EDITOR.toolbar.undo }),
    ).toBeInTheDocument();
    expect(
      within(historyGroup).getByRole('button', { name: EDITOR.toolbar.redo }),
    ).toBeInTheDocument();

    expect(
      within(panelsGroup).getByRole('button', { name: COPY.layers.title }),
    ).toBeInTheDocument();
    expect(
      within(panelsGroup).getByRole('button', {
        name: EDITOR.properties.title,
      }),
    ).toBeInTheDocument();
  });

  it('el conmutador de Propiedades alterna aria-expanded, la raíz y el panel', async () => {
    const user = userEvent.setup();
    const { container } = renderView();
    const root = screen.getByTestId('raster-editor');
    const toggle = propertiesToggle();

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(root).toHaveAttribute('data-properties-open', 'false');
    expect(container.querySelector('[data-properties-panel]')).toBeNull();
    expect(container.querySelector('[data-raster-brush="true"]')).toBeNull();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(root).toHaveAttribute('data-properties-open', 'true');
    expect(container.querySelector('[data-properties-panel]')).not.toBeNull();
    expect(
      container.querySelector('[data-raster-brush="true"]'),
    ).not.toBeNull();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(root).toHaveAttribute('data-properties-open', 'false');
    expect(container.querySelector('[data-properties-panel]')).toBeNull();
    expect(container.querySelector('[data-raster-brush="true"]')).toBeNull();
  });

  it('activar Área o Etiqueta abre Propiedades con sus controles', async () => {
    const user = userEvent.setup();
    const { container } = renderView();

    await user.click(screen.getByRole('button', { name: COPY.area.toggle }));

    expect(container.querySelector('[data-properties-panel]')).not.toBeNull();
    expect(
      container.querySelector('[data-raster-area-controls]'),
    ).not.toBeNull();
    expect(propertiesToggle()).toHaveAttribute('aria-expanded', 'true');

    await user.click(screen.getByRole('button', { name: EDITOR.label.title }));

    // Etiqueta sale de Área; Propiedades sigue abierto y su input conserva
    // el foco para escribir sin un clic extra.
    expect(container.querySelector('[data-raster-area-controls]')).toBeNull();

    const input = screen.getByLabelText(EDITOR.label.textLabel);

    expect(input).toHaveAttribute('data-raster-label', 'text');
    expect(input).toHaveFocus();
  });

  it('el inspector contextual muestra solo los parámetros de la herramienta activa', async () => {
    const user = userEvent.setup();
    const { container } = renderView();
    const root = screen.getByTestId('raster-editor');

    // Sello: sin parámetros propios (el asset se elige en su biblioteca).
    await user.click(screen.getByRole('button', { name: COPY.toolbar.forest }));

    expect(root).toHaveAttribute('data-active-tool', 'forest');
    expect(container.querySelector('[data-raster-brush="true"]')).toBeNull();
    expect(
      container.querySelector('[data-inspector-empty="true"]'),
    ).not.toBeNull();

    // Cerrar el inspector no desactiva la herramienta; reabrirlo la conserva.
    await user.click(propertiesToggle());

    expect(container.querySelector('[data-properties-panel]')).toBeNull();
    expect(
      screen.getByRole('button', { name: COPY.toolbar.forest }),
    ).toHaveAttribute('aria-pressed', 'true');

    await user.click(propertiesToggle());

    expect(root).toHaveAttribute('data-active-tool', 'forest');

    // Borrar trazos usa el tamaño del pincel, no su color ni su opacidad.
    await user.click(screen.getByRole('button', { name: COPY.toolbar.erase }));

    expect(root).toHaveAttribute('data-active-tool', 'erase');
    expect(
      container.querySelector('[data-raster-brush="size"]'),
    ).not.toBeNull();
    expect(container.querySelector('[data-raster-brush="color"]')).toBeNull();
    expect(container.querySelector('[data-raster-brush="opacity"]')).toBeNull();

    // Etiqueta suma su campo de texto y conserva tamaño y color del pincel.
    await user.click(screen.getByRole('button', { name: EDITOR.label.title }));

    expect(root).toHaveAttribute('data-active-tool', 'label');
    expect(
      container.querySelector('[data-raster-brush="size"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-raster-brush="color"]'),
    ).not.toBeNull();
    expect(container.querySelector('[data-raster-brush="opacity"]')).toBeNull();
    expect(
      container.querySelector('[data-raster-label="text"]'),
    ).not.toBeNull();

    // Área sustituye el pincel por sus propios parámetros.
    await user.click(screen.getByRole('button', { name: COPY.area.toggle }));

    expect(root).toHaveAttribute('data-active-tool', 'area');
    expect(container.querySelector('[data-raster-brush="true"]')).toBeNull();
    expect(
      container.querySelector('[data-raster-area-controls]'),
    ).not.toBeNull();
  });

  it('el conmutador de Capas desmonta y remonta el panel', async () => {
    const user = userEvent.setup();
    const { container } = renderView();
    const root = screen.getByTestId('raster-editor');
    const toggle = layersToggle();

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(root).toHaveAttribute('data-layers-open', 'true');
    expect(
      container.querySelector('[data-raster-panel="true"]'),
    ).not.toBeNull();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(root).toHaveAttribute('data-layers-open', 'false');
    expect(container.querySelector('[data-raster-panel="true"]')).toBeNull();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(root).toHaveAttribute('data-layers-open', 'true');
    expect(
      container.querySelector('[data-raster-panel="true"]'),
    ).not.toBeNull();
  });

  it('mantiene el canvas estable y los paneles fuera del grid del cuerpo', async () => {
    const user = userEvent.setup();
    const { container } = renderView();
    const canvas = screen.getByTestId('raster-editor-canvas');
    const body = container.querySelector(
      '.wc-raster-editor__body',
    ) as HTMLElement;

    await user.click(propertiesToggle());

    // Con Propiedades y Capas abiertos, ambos paneles cuelgan del stage:
    // no son hermanos de grid del lienzo dentro del cuerpo del editor.
    for (const selector of ['[data-properties-panel]', '[data-layers-dock]']) {
      const panel = body.querySelector(selector);

      expect(panel).not.toBeNull();
      expect(panel?.parentElement).not.toBe(body);
      expect(Array.from(body.children)).not.toContain(panel);
    }

    await user.click(propertiesToggle());
    await user.click(layersToggle());

    expect(container.querySelector('[data-properties-panel]')).toBeNull();
    expect(container.querySelector('[data-layers-dock]')).toBeNull();
    expect(screen.getByTestId('raster-editor-canvas')).toBe(canvas);
  });
});

describe('editor raster: píldora inferior', () => {
  const EDITOR = messages.maps.editor;

  /** Grupo de la píldora con los controles de cámara. */
  const pillViewGroup = (): HTMLElement =>
    screen.getByRole('group', { name: EDITOR.toolbar.viewGroup });

  /** Grupo del popover de atajos, solo visible cuando está abierto. */
  const shortcutsGroup = (): HTMLElement | null =>
    screen.queryByRole('group', { name: EDITOR.shortcuts.title });

  it('la píldora reúne cámara, zoom y estado de guardado dentro del lienzo', () => {
    const { container } = renderView();
    const pill = container.querySelector('[data-raster-pill]');
    const canvasFrame = container.querySelector('.wc-map-viewer__canvas-frame');

    // El pie flota dentro del marco del lienzo, no sobre el rail.
    expect(pill).not.toBeNull();
    expect(canvasFrame).not.toBeNull();
    expect(canvasFrame?.contains(pill)).toBe(true);

    const viewGroup = pillViewGroup();

    for (const name of [
      COPY.toolbar.zoomOut,
      COPY.toolbar.zoomIn,
      COPY.toolbar.fit,
      COPY.toolbar.grid,
    ]) {
      expect(
        within(viewGroup).getByRole('button', { name }),
      ).toBeInTheDocument();
    }

    expect(container.querySelector('[data-raster-zoom]')?.textContent).toMatch(
      /^Zoom \d+ %$/,
    );

    const saveState = pill?.querySelector('[data-save-state]');

    expect(saveState).not.toBeNull();
    expect(saveState).toHaveAttribute('data-save-state', 'idle');
    expect(saveState).toHaveTextContent(EDITOR.save.idle);
    expect(
      within(pill as HTMLElement).getByRole('group', {
        name: EDITOR.save.groupLabel,
      }),
    ).toBeInTheDocument();
  });

  it('sin readouts transitorios no hay barra de estado; con la miniatura pendiente sí', () => {
    const copy = messages.maps.viewer.thumbnail;
    const { container, rerender } = renderView();

    // El pie permanente es una sola píldora.
    expect(container.querySelector('.wc-raster-editor__statusbar')).toBeNull();
    expect(container.querySelector('[data-raster-pill]')).not.toBeNull();

    rerender(
      <I18nProvider locale="es">
        <MapEditorRasterView
          detail={makeDetail()}
          status="ready"
          camera={fitCamera(SIZE, { width: 1_000, height: 600 })}
          viewport={{ width: 1_000, height: 600 }}
          actions={makeActions()}
          documentState={makeDocumentState({ thumbnail: 'pending' })}
          documentActions={makeDocumentActions()}
          exportPending={false}
          onExport={vi.fn()}
          conflictBanner={null}
          onResolveConflict={vi.fn()}
          setCanvasRef={vi.fn()}
          setOperationsCanvasRef={vi.fn()}
          setContainerRef={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>,
    );

    const statusbar = container.querySelector('.wc-raster-editor__statusbar');

    expect(statusbar).not.toBeNull();
    expect(statusbar).toHaveTextContent(copy.pending);
  });

  it('el popover de atajos se abre, se cierra con su botón y con Escape', async () => {
    const user = userEvent.setup();

    renderView();

    const trigger = screen.getByRole('button', { name: EDITOR.shortcuts.open });

    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(shortcutsGroup()).toBeNull();

    await user.click(trigger);

    const popover = screen.getByRole('group', {
      name: EDITOR.shortcuts.title,
    });

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', popover.id);
    expect(popover).toHaveTextContent(COPY.help);

    await user.click(
      within(popover).getByRole('button', { name: EDITOR.shortcuts.close }),
    );

    expect(shortcutsGroup()).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();

    // Escape cierra igualmente, devuelve el foco y no llega a la ventana.
    await user.click(trigger);
    expect(shortcutsGroup()).not.toBeNull();

    const windowKeyDown = vi.fn();

    window.addEventListener('keydown', windowKeyDown);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    window.removeEventListener('keydown', windowKeyDown);

    expect(windowKeyDown).not.toHaveBeenCalled();
    expect(shortcutsGroup()).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
  });

  it('el popover de atajos se cierra al salir el foco del contenedor', async () => {
    const user = userEvent.setup();

    renderView();

    const trigger = screen.getByRole('button', { name: EDITOR.shortcuts.open });

    await user.click(trigger);
    expect(shortcutsGroup()).not.toBeNull();

    // Un control de la píldora queda fuera del contenedor de atajos.
    await user.click(screen.getByRole('button', { name: COPY.toolbar.zoomIn }));

    expect(shortcutsGroup()).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('el readout de zoom de la píldora se actualiza al cambiar la cámara', () => {
    const viewport = { width: 1_000, height: 600 };
    const initialCamera = fitCamera(SIZE, viewport);
    const zoomedCamera = fitCamera(SIZE, { width: 500, height: 300 });
    const { container, rerender } = renderView({ camera: initialCamera });
    const readout = (): string | null | undefined =>
      container.querySelector('[data-raster-zoom]')?.textContent;

    expect(readout()).toBe(
      COPY.status.zoom(String(zoomPercent(initialCamera))),
    );

    rerender(
      <I18nProvider locale="es">
        <MapEditorRasterView
          detail={makeDetail()}
          status="ready"
          camera={zoomedCamera}
          viewport={viewport}
          actions={makeActions()}
          documentState={makeDocumentState()}
          documentActions={makeDocumentActions()}
          exportPending={false}
          onExport={vi.fn()}
          conflictBanner={null}
          onResolveConflict={vi.fn()}
          setCanvasRef={vi.fn()}
          setOperationsCanvasRef={vi.fn()}
          setContainerRef={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(readout()).toBe(COPY.status.zoom(String(zoomPercent(zoomedCamera))));
    expect(readout()).not.toBe(
      COPY.status.zoom(String(zoomPercent(initialCamera))),
    );
  });

  it('con la medida activa el popover muestra el hint de la mira', async () => {
    const user = userEvent.setup();

    renderView({
      documentState: makeDocumentState({
        measure: {
          active: true,
          mode: 'distance',
          points: [],
          finished: false,
        },
      }),
    });

    await user.click(
      screen.getByRole('button', { name: EDITOR.shortcuts.open }),
    );

    const popover = screen.getByRole('group', {
      name: EDITOR.shortcuts.title,
    });

    expect(popover).toHaveTextContent(COPY.measure.cursorHintDistance);
    expect(popover).not.toHaveTextContent(COPY.help);
  });
});

describe('editor raster: cabecera compacta', () => {
  const EDITOR = messages.maps.editor;

  /** Cabecera de la vista: la barra superior del editor raster. */
  function headerOf(container: HTMLElement): HTMLElement {
    const header = container.querySelector('header.wc-raster-editor__bar');

    if (header === null) {
      throw new Error('La cabecera raster no está en el DOM.');
    }

    return header as HTMLElement;
  }

  /** Disparador del popover de metadatos y escala. */
  function metadataTrigger(container: HTMLElement): HTMLButtonElement {
    const trigger = headerOf(container).querySelector(
      '[data-raster-action="metadata"]',
    );

    if (trigger === null) {
      throw new Error('El disparador de metadatos no está en la cabecera.');
    }

    return trigger as HTMLButtonElement;
  }

  it('mantiene Documento e Historial en la cabecera sin duplicarlos en la toolbar', () => {
    const { container } = renderView();
    const header = headerOf(container);
    const toolbar = container.querySelector(
      '.wc-raster-editor__toolbar',
    ) as HTMLElement;

    // El grupo Documento y su subgrupo Historial viven en la cabecera.
    const documentGroup = within(header).getByRole('group', {
      name: COPY.toolbar.documentGroup,
    });

    expect(
      within(documentGroup).getByRole('group', {
        name: EDITOR.toolbar.historyGroup,
      }),
    ).toBeInTheDocument();

    // Las herramientas se mudan al rail vertical derecho…
    const rail = container.querySelector(
      '.wc-raster-editor__rail',
    ) as HTMLElement;

    expect(rail).toHaveAttribute('role', 'group');
    expect(rail).toHaveAccessibleName(EDITOR.toolbar.cartographyGroup);
    expect(
      within(toolbar).queryByRole('group', {
        name: EDITOR.toolbar.cartographyGroup,
      }),
    ).not.toBeInTheDocument();

    // …y la toolbar inferior conserva Vista y Paneles.
    expect(
      within(toolbar).getByRole('group', { name: COPY.toolbar.viewGroup }),
    ).toBeInTheDocument();
    expect(
      within(toolbar).getByRole('group', {
        name: EDITOR.toolbar.panelsGroup,
      }),
    ).toBeInTheDocument();

    // …y no repite documento ni historial.
    expect(
      within(toolbar).queryByRole('group', {
        name: COPY.toolbar.documentGroup,
      }),
    ).not.toBeInTheDocument();
    expect(
      within(toolbar).queryByRole('group', {
        name: EDITOR.toolbar.historyGroup,
      }),
    ).not.toBeInTheDocument();

    // Cada acción de documento existe una sola vez en toda la vista.
    for (const name of [
      COPY.toolbar.save,
      EDITOR.export.submit,
      EDITOR.toolbar.undo,
      EDITOR.toolbar.redo,
    ]) {
      expect(screen.getAllByRole('button', { name })).toHaveLength(1);
    }
  });

  it('estructura la cabecera en una franja: identidad truncable y acciones al final', () => {
    const { container } = renderView();
    const header = headerOf(container);
    const identity = header.children[0] as HTMLElement;
    const actions = header.children[1] as HTMLElement;
    const widthLabel = FORMATS.formatNumber(SIZE.width);
    const heightLabel = FORMATS.formatNumber(SIZE.height);

    // Una sola cabecera con dos zonas en la misma franja: identidad flexible
    // y acciones al final. En jsdom no hay layout: que la franja no salte de
    // línea a 1280 px depende del CSS (`flex-wrap: nowrap`), no de medidas
    // reales comprobables aquí.
    expect(header.children).toHaveLength(2);
    expect(identity).toHaveClass('wc-raster-editor__identity');
    expect(actions).toHaveClass('wc-raster-editor__bar-actions');

    // El título es el encabezado accesible de la página; el tamaño queda en
    // el disparador de metadatos, que puede ceder espacio con el título.
    expect(
      within(identity).getByRole('heading', {
        level: 2,
        name: 'Costa raster',
      }),
    ).toHaveClass('wc-map-viewer__title');

    const trigger = metadataTrigger(container);

    expect(trigger).toHaveAttribute(
      'title',
      COPY.canvasSummary(`${widthLabel} × ${heightLabel}`),
    );
    expect(
      identity.querySelector('[data-raster-size="true"]'),
    ).toHaveTextContent(COPY.status.size(widthLabel, heightLabel));

    // Las acciones quedan después de la identidad en el DOM.
    expect(
      identity.compareDocumentPosition(actions) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  });

  it('el disparador de metadatos alterna aria-expanded y controla el popover', async () => {
    const user = userEvent.setup();
    const { container } = renderView({ status: 'empty' });
    const trigger = metadataTrigger(container);

    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).not.toHaveAttribute('aria-controls');
    expect(
      container.querySelector('.wc-raster-editor__meta-popover'),
    ).toBeNull();

    await user.click(trigger);

    const popover = screen.getByRole('group', { name: COPY.scale.title });

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', popover.id);
    expect(popover).toHaveClass('wc-raster-editor__meta-popover');

    // La fila de metros por píxel está siempre presente…
    expect(popover).toHaveTextContent(COPY.scale.label);
    expect(popover).toHaveTextContent(
      `${FORMATS.formatNumber(SIZE.metersPerPixel)} ${COPY.scale.unit}`,
    );

    // …y la escala gráfica aparece cuando la cámara produce una barra válida.
    const bar = chooseScaleBar(
      SIZE.metersPerPixel /
        fitCamera(SIZE, { width: 1_000, height: 600 }).scale,
    );

    if (bar === null) {
      throw new Error('Los datos de la prueba deben producir una barra.');
    }

    expect(popover).toHaveTextContent(EDITOR.scale.label);
    expect(popover).toHaveTextContent(
      formatScaleBarValue(
        bar.meters,
        FORMATS.formatNumber,
        EDITOR.measure.unit,
      ),
    );

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('group', { name: COPY.scale.title }),
    ).not.toBeInTheDocument();
  });

  it('sin escala de cámara válida el popover solo muestra metros por píxel', async () => {
    const user = userEvent.setup();
    const { container } = renderView({
      camera: { centerX: 1_024, centerY: 576, scale: 0 },
    });

    await user.click(metadataTrigger(container));

    const popover = screen.getByRole('group', { name: COPY.scale.title });

    expect(popover).toHaveTextContent(COPY.scale.label);
    expect(popover).not.toHaveTextContent(EDITOR.scale.label);
  });

  it('Escape cierra el popover de metadatos y devuelve el foco al disparador', async () => {
    const user = userEvent.setup();
    const { container } = renderView();
    const trigger = metadataTrigger(container);

    await user.click(trigger);
    expect(trigger).toHaveFocus();
    expect(
      screen.getByRole('group', { name: COPY.scale.title }),
    ).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('group', { name: COPY.scale.title }),
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('al salir el foco del popover se cierra', async () => {
    const user = userEvent.setup();
    const { container } = renderView();
    const trigger = metadataTrigger(container);

    await user.click(trigger);
    expect(
      screen.getByRole('group', { name: COPY.scale.title }),
    ).toBeInTheDocument();

    // El popover contiene campo, aplicar y cancelar: el foco sale del
    // contenedor tras recorrerlos.
    for (let step = 0; step < 4; step += 1) {
      await user.tab();
    }

    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('group', { name: COPY.scale.title }),
    ).not.toBeInTheDocument();
  });

  it('conserva nombre accesible, atajos y estados de las acciones de documento', () => {
    renderView({
      documentState: makeDocumentState({ canUndo: true, canRedo: true }),
    });

    const save = screen.getByRole('button', { name: COPY.toolbar.save });
    const exportButton = screen.getByRole('button', {
      name: EDITOR.export.submit,
    });
    const undo = screen.getByRole('button', { name: EDITOR.toolbar.undo });
    const redo = screen.getByRole('button', { name: EDITOR.toolbar.redo });

    expect(save).toBeEnabled();
    expect(exportButton).toBeEnabled();
    expect(undo).toBeEnabled();
    expect(redo).toBeEnabled();
    expect(save).toHaveAttribute('aria-keyshortcuts', 'Control+S');
    expect(undo).toHaveAttribute('aria-keyshortcuts', 'Control+Z Meta+Z');
    expect(redo).toHaveAttribute(
      'aria-keyshortcuts',
      'Control+Shift+Z Meta+Shift+Z Control+Y',
    );
  });

  it('sin historial disponible Deshacer y Rehacer están deshabilitados', () => {
    renderView();

    expect(
      screen.getByRole('button', { name: EDITOR.toolbar.undo }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: EDITOR.toolbar.redo }),
    ).toBeDisabled();
  });

  it('en carga deshabilita Guardar, Exportar, Deshacer y Rehacer', () => {
    renderView({
      status: 'loading',
      documentState: makeDocumentState({ canUndo: true, canRedo: true }),
    });

    for (const name of [
      COPY.toolbar.save,
      EDITOR.export.submit,
      EDITOR.toolbar.undo,
      EDITOR.toolbar.redo,
    ]) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
  });

  it('el conflicto bloquea Guardar, Deshacer y Rehacer con su explicación', () => {
    renderView({
      documentState: makeDocumentState({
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

    const save = screen.getByRole('button', { name: COPY.toolbar.save });

    expect(save).toBeDisabled();
    expect(save).toHaveAttribute('title', COPY.save.conflictBlocked);
    expect(save).toHaveAttribute('aria-describedby');
    expect(
      screen.getByRole('button', { name: EDITOR.toolbar.undo }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: EDITOR.toolbar.redo }),
    ).toBeDisabled();
  });

  it('las acciones de documento e historial despachan solo su callback', async () => {
    const user = userEvent.setup();
    const documentActions = makeDocumentActions();
    const onExport = vi.fn();
    const documentState = makeDocumentState({ canUndo: true, canRedo: true });
    const { container } = renderView({
      documentActions,
      documentState,
      onExport,
    });
    const root = screen.getByTestId('raster-editor');

    await user.click(screen.getByRole('button', { name: COPY.toolbar.save }));
    await user.click(
      screen.getByRole('button', { name: EDITOR.export.submit }),
    );
    await user.click(screen.getByRole('button', { name: EDITOR.toolbar.undo }));
    await user.click(screen.getByRole('button', { name: EDITOR.toolbar.redo }));

    expect(documentActions.saveNow).toHaveBeenCalledTimes(1);
    expect(onExport).toHaveBeenCalledTimes(1);
    expect(documentActions.undo).toHaveBeenCalledTimes(1);
    expect(documentActions.redo).toHaveBeenCalledTimes(1);

    // La vista no despacha nada más del documento ni del historial.
    expect(documentActions.setActiveLayer).not.toHaveBeenCalled();
    expect(documentActions.commitStroke).not.toHaveBeenCalled();
    expect(documentActions.toggleMeasure).not.toHaveBeenCalled();
    expect(documentActions.cancelPath).not.toHaveBeenCalled();
    expect(documentActions.setMetersPerPixel).not.toHaveBeenCalled();

    // El estado recibido no se muta: las marcas de la raíz siguen igual.
    expect(root).toHaveAttribute('data-save-state', 'idle');
    expect(root).toHaveAttribute('data-measure-active', 'false');
    expect(root).not.toHaveAttribute('data-stamp-kind');
    expect(
      container.querySelector('[data-raster-action="metadata"]'),
    ).toHaveAttribute('aria-expanded', 'false');
  });

  it('abrir y cerrar el popover de metadatos no toca documento ni historial', async () => {
    const user = userEvent.setup();
    const documentActions = makeDocumentActions();
    const onExport = vi.fn();
    const { container } = renderView({ documentActions, onExport });
    const trigger = metadataTrigger(container);

    await user.click(trigger);
    await user.keyboard('{Escape}');

    expect(documentActions.saveNow).not.toHaveBeenCalled();
    expect(documentActions.undo).not.toHaveBeenCalled();
    expect(documentActions.redo).not.toHaveBeenCalled();
    expect(documentActions.setMetersPerPixel).not.toHaveBeenCalled();
    expect(onExport).not.toHaveBeenCalled();
  });
});

describe('editor raster: rail vertical de herramientas', () => {
  const EDITOR = messages.maps.editor;

  function railOf(container: HTMLElement): HTMLElement {
    const rail = container.querySelector('.wc-raster-editor__rail');

    if (rail === null) {
      throw new Error('El rail de herramientas no está en el DOM.');
    }

    return rail as HTMLElement;
  }

  const TOOL_NAMES = [
    COPY.toolbar.forest,
    COPY.toolbar.mountain,
    COPY.earthSea.toggle,
    COPY.area.toggle,
    EDITOR.toolbar.line,
    COPY.toolbar.erase,
    EDITOR.label.title,
    COPY.toolbar.measure,
    COPY.toolbar.navigate,
  ];

  it('reúne las nueve herramientas en el rail y ninguna en la toolbar', () => {
    const { container } = renderView();
    const rail = railOf(container);
    const toolbar = container.querySelector(
      '.wc-raster-editor__toolbar',
    ) as HTMLElement;

    for (const name of TOOL_NAMES) {
      expect(within(rail).getByRole('button', { name })).toHaveAttribute(
        'aria-pressed',
      );
      expect(
        within(toolbar).queryByRole('button', { name }),
      ).not.toBeInTheDocument();
    }

    // Navegar es el modo neutro inicial: ninguna otra herramienta está activa.
    expect(
      within(rail).getByRole('button', { name: COPY.toolbar.navigate }),
    ).toHaveAttribute('aria-pressed', 'true');

    for (const name of TOOL_NAMES.slice(0, -1)) {
      expect(within(rail).getByRole('button', { name })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    }
  });

  it('mantiene una sola herramienta activa y Navegar las limpia sin tocar el historial', async () => {
    const user = userEvent.setup();
    const documentActions = makeDocumentActions();
    const { container } = renderView({ documentActions });
    const rail = railOf(container);
    const button = (name: string): HTMLElement =>
      within(rail).getByRole('button', { name });
    const forest = button(COPY.toolbar.forest);
    const mountain = button(COPY.toolbar.mountain);
    const area = button(COPY.area.toggle);
    const erase = button(COPY.toolbar.erase);
    const label = button(EDITOR.label.title);
    const navigate = button(COPY.toolbar.navigate);

    await user.click(forest);
    expect(forest).toHaveAttribute('aria-pressed', 'true');
    expect(navigate).toHaveAttribute('aria-pressed', 'false');

    await user.click(mountain);
    expect(forest).toHaveAttribute('aria-pressed', 'false');
    expect(mountain).toHaveAttribute('aria-pressed', 'true');

    await user.click(area);
    expect(mountain).toHaveAttribute('aria-pressed', 'false');
    expect(area).toHaveAttribute('aria-pressed', 'true');

    await user.click(erase);
    expect(area).toHaveAttribute('aria-pressed', 'false');
    expect(erase).toHaveAttribute('aria-pressed', 'true');

    await user.click(label);
    expect(erase).toHaveAttribute('aria-pressed', 'false');
    expect(label).toHaveAttribute('aria-pressed', 'true');

    await user.click(navigate);
    expect(label).toHaveAttribute('aria-pressed', 'false');
    expect(navigate).toHaveAttribute('aria-pressed', 'true');

    // Los modos de borrado y etiqueta también se descartan al navegar.
    expect(documentActions.cancelErase).toHaveBeenCalled();

    // Ningún gesto ni operación del documento y nada al historial.
    expect(documentActions.placeStamp).not.toHaveBeenCalled();
    expect(documentActions.beginArea).not.toHaveBeenCalled();
    expect(documentActions.undo).not.toHaveBeenCalled();
    expect(documentActions.redo).not.toHaveBeenCalled();
  });

  it('Navegar cancela el borrador de camino y desactiva Medir', async () => {
    const user = userEvent.setup();
    const documentActions = makeDocumentActions();
    const { container } = renderView({
      documentActions,
      documentState: makeDocumentState({
        path: { active: true, points: [], color: null, width: null },
        measure: {
          active: true,
          mode: 'distance',
          points: [],
          finished: false,
        },
      }),
    });

    await user.click(
      within(railOf(container)).getByRole('button', {
        name: COPY.toolbar.navigate,
      }),
    );

    expect(documentActions.cancelPath).toHaveBeenCalledTimes(1);
    expect(documentActions.toggleMeasure).toHaveBeenCalledTimes(1);
    expect(documentActions.undo).not.toHaveBeenCalled();
    expect(documentActions.redo).not.toHaveBeenCalled();
  });

  it('los conmutadores del rail responden a Intro y Espacio', async () => {
    const user = userEvent.setup();
    const { container } = renderView();
    const forest = within(railOf(container)).getByRole('button', {
      name: COPY.toolbar.forest,
    });

    forest.focus();
    await user.keyboard('{Enter}');
    expect(forest).toHaveAttribute('aria-pressed', 'true');

    await user.keyboard(' ');
    expect(forest).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('editor raster: herramienta Tierra/Mar en el rail', () => {
  const earthSeaButton = (): HTMLElement =>
    screen.getByRole('button', { name: COPY.earthSea.toggle });

  it('activa la herramienta con clic y es exclusiva con el resto del rail', async () => {
    const user = userEvent.setup();
    const documentActions = makeDocumentActions();

    renderView({ documentActions });

    const root = screen.getByTestId('raster-editor');
    const earthSea = earthSeaButton();

    expect(earthSea).toHaveAttribute('data-raster-action', 'earth-sea');
    expect(earthSea).toHaveAttribute('aria-pressed', 'false');
    expect(root).toHaveAttribute('data-earth-sea-active', 'false');
    expect(root).not.toHaveAttribute('data-earth-sea-mode');

    await user.click(earthSea);

    expect(earthSea).toHaveAttribute('aria-pressed', 'true');
    expect(root).toHaveAttribute('data-active-tool', 'earth-sea');
    expect(root).toHaveAttribute('data-earth-sea-active', 'true');
    expect(root).toHaveAttribute('data-earth-sea-mode', 'land');
    expect(documentActions.setActiveLayer).toHaveBeenCalledWith('terrain');
    // El foco pasa al lienzo para pintar sin un clic extra.
    expect(
      screen.getByRole('group', { name: COPY.canvasLabel('Costa raster') }),
    ).toHaveFocus();

    await user.click(
      screen.getByRole('button', { name: COPY.toolbar.forest }),
    );

    expect(earthSea).toHaveAttribute('aria-pressed', 'false');
    expect(root).toHaveAttribute('data-earth-sea-active', 'false');
    expect(root).not.toHaveAttribute('data-earth-sea-mode');

    await user.click(earthSea);

    expect(earthSea).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('button', { name: COPY.toolbar.forest }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(documentActions.undo).not.toHaveBeenCalled();
    expect(documentActions.redo).not.toHaveBeenCalled();
  });

  it('el conmutador Tierra/Mar responde a Intro y Espacio', async () => {
    const user = userEvent.setup();

    renderView();

    const earthSea = earthSeaButton();

    earthSea.focus();
    await user.keyboard('{Enter}');
    expect(earthSea).toHaveAttribute('aria-pressed', 'true');

    // Al activar, el foco se mueve al lienzo: se devuelve para el segundo gesto.
    earthSea.focus();
    await user.keyboard(' ');
    expect(earthSea).toHaveAttribute('aria-pressed', 'false');
  });
});
