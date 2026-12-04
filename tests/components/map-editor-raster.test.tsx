import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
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
import { fitCamera } from '@/renderer/raster/camera';
import type { MapDetail } from '@/shared/contracts/maps';
import { createEmptyMapDocumentV4 } from '@/shared/maps/document-v4';
import { createDefaultMapStyle } from '@/shared/maps/style';

const COPY = messages.maps.raster;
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
    stroke: { active: false, layerId: null, brush: null, points: [] },
    brush: RASTER_BRUSH_PRESET,
    activeLayerId: 'terrain',
    activeLayerStatus: 'editable',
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
    undo: vi.fn(),
    redo: vi.fn(),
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
    expect(screen.getByText(COPY.status.gridOff)).toBeInTheDocument();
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
