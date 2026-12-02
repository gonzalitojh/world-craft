import { createRef } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import { MapEditorPage } from '@/renderer/pages/map-editor-page';
import { useMapEditor } from '@/renderer/hooks/use-map-editor';
import type {
  MapEditorActions,
  MapEditorState,
} from '@/renderer/hooks/use-map-editor';
import type { MapDetail, WorldCraftMapsApi } from '@/shared/contracts/maps';
import { createEmptyMapDocument } from '@/shared/maps/document';
import { createEmptyMapDocumentV4 } from '@/shared/maps/document-v4';
import { createDefaultMapStyle } from '@/shared/maps/style';
import type { WorldDetail } from '@/shared/contracts/worlds';
import { plainTextToRichTextDocument } from '@/shared/entities/description';

vi.mock('@/renderer/hooks/use-map-editor', () => ({
  useMapEditor: vi.fn(),
}));

const BASE_TIME = 1_760_000_000_000;
const mockedUseMapEditor = vi.mocked(useMapEditor);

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

function makeWorld(): WorldDetail {
  return {
    id: 'world-1',
    name: 'Las Mareas Grises',
    slug: 'las-mareas-grises',
    summary: 'Una historia de mareas.',
    description: plainTextToRichTextDocument('Descripción.'),
    genres: [],
    language: 'es',
    status: 'active',
    coverAssetId: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    archivedAt: null,
  };
}

function makeDetail(overrides: Partial<MapDetail> = {}): MapDetail {
  return {
    id: 'map-1',
    worldId: 'world-1',
    name: 'Costa norte',
    description: null,
    layerCount: 0,
    featureCount: 0,
    thumbnailAssetId: null,
    revision: 1,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    document: createEmptyMapDocument(),
    documentError: null,
    style: createDefaultMapStyle(),
    bounds: null,
    ...overrides,
  };
}

function makeState(overrides: Partial<MapEditorState> = {}): MapEditorState {
  return {
    status: 'ready',
    document: createEmptyMapDocument(),
    activeLayerId: null,
    tool: 'select',
    selection: null,
    selectionIds: [],
    selectionCount: 0,
    save: {
      state: 'dirty',
      revision: 1,
      dirty: true,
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
    createLayer: vi.fn<MapEditorActions['createLayer']>(),
    renameLayer: vi.fn<MapEditorActions['renameLayer']>(),
    deleteLayer: vi.fn<MapEditorActions['deleteLayer']>(),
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

function createMapsApi(
  overrides: Partial<WorldCraftMapsApi> = {},
): WorldCraftMapsApi {
  return {
    list: async () => ({
      ok: true,
      data: { items: [], nextCursor: null, available: true },
    }),
    get: async () => ({ ok: true, data: makeDetail() }),
    create: async () => ({ ok: true, data: { status: 'not-found' } }),
    update: async () => ({ ok: true, data: { status: 'not-found' } }),
    duplicate: async () => ({ ok: true, data: { status: 'not-found' } }),
    save: async () => ({ ok: true, data: { status: 'not-found' } }),
    setThumbnail: async () => ({ ok: true, data: { status: 'not-found' } }),
    remove: async () => ({ ok: true, data: { status: 'not-found' } }),
    export: async () => ({ ok: true, data: { status: 'cancelled' } }),
    importGeoJson: async () => ({ ok: true, data: { status: 'cancelled' } }),
    ...overrides,
  };
}

function renderPage(onBack = vi.fn()) {
  return render(
    <I18nProvider locale="es">
      <MapEditorPage
        world={makeWorld()}
        mapId="map-1"
        onBack={onBack}
        onNotify={vi.fn()}
      />
    </I18nProvider>,
  );
}

beforeEach(() => {
  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { maps: createMapsApi() },
  });
  mockedUseMapEditor.mockReturnValue({
    containerRef: createRef<HTMLDivElement>(),
    state: makeState(),
    actions: makeActions(),
  });
});

describe('página del editor de mapas', () => {
  it('carga el detalle y pinta el nombre del mapa', async () => {
    renderPage();

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Costa norte' }),
    ).toBeInTheDocument();
  });

  it('intercepta «Volver» con cambios y permite seguir editando', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();

    renderPage(onBack);
    await screen.findByRole('heading', { level: 2, name: 'Costa norte' });

    await user.click(
      screen.getByRole('button', { name: messages.maps.editor.back }),
    );

    expect(
      screen.getByRole('dialog', {
        name: messages.maps.editor.exit.title,
      }),
    ).toBeVisible();
    expect(onBack).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', { name: messages.maps.editor.exit.stay }),
    );

    expect(
      screen.queryByRole('dialog', {
        name: messages.maps.editor.exit.title,
      }),
    ).not.toBeInTheDocument();
    expect(onBack).not.toHaveBeenCalled();
  });

  it('descarta los cambios con confirmación y sale', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    const discardChanges = vi.fn(async () => {});

    mockedUseMapEditor.mockReturnValue({
      containerRef: createRef<HTMLDivElement>(),
      state: makeState(),
      actions: makeActions({ discardChanges }),
    });

    renderPage(onBack);
    await screen.findByRole('heading', { level: 2, name: 'Costa norte' });

    await user.click(
      screen.getByRole('button', { name: messages.maps.editor.back }),
    );
    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.exit.discard,
      }),
    );
    await user.click(
      screen.getByRole('button', {
        name: messages.maps.editor.exit.discard,
      }),
    );

    await waitFor(() => {
      expect(discardChanges).toHaveBeenCalledTimes(1);
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('muestra el error de carga y reintenta', async () => {
    const user = userEvent.setup();
    const get = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: { code: 'INTERNAL_ERROR' } })
      .mockResolvedValueOnce({ ok: true, data: makeDetail() });

    window.worldCraft.maps.get = get;
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      messages.maps.editor.canvas.loadErrorTitle,
    );

    await user.click(
      screen.getByRole('button', { name: messages.maps.editor.canvas.retry }),
    );

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Costa norte' }),
    ).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it.each([
    'MAP_DOCUMENT_UNSUPPORTED_VERSION',
    'MAP_DOCUMENT_INVALID',
  ] as const)(
    'un documento con error (%s) no monta el editor y lo explica sin prometer solo lectura',
    async (code) => {
      window.worldCraft.maps.get = async () => ({
        ok: true,
        data: makeDetail({ document: null, documentError: code }),
      });

      const { container } = renderPage();
      const alert = await screen.findByRole('alert');

      expect(alert).toHaveTextContent(messages.maps.editor.canvas.invalidTitle);
      expect(alert).toHaveTextContent(
        messages.maps.editor.canvas.invalidDescription,
      );
      // v3+ cae en `invalid`: no hay proyección de solo lectura en #154.
      expect(alert.textContent).not.toMatch(/solo lectura/i);

      const root = container.querySelector('.wc-map-editor');

      expect(root).toHaveAttribute('data-editor-status', 'invalid');
      expect(root).toHaveAttribute('data-editor-mode', 'invalid');
      expect(container.querySelector('.wc-map-editor__stage')).toBeNull();
      expect(
        screen.queryByRole('group', {
          name: messages.maps.editor.toolbar.drawGroup,
        }),
      ).not.toBeInTheDocument();
      expect(mockedUseMapEditor).toHaveBeenLastCalledWith(
        expect.objectContaining({ active: false }),
      );
    },
  );

  it('un documento v4 cae en invalid y no monta el motor v3', async () => {
    window.worldCraft.maps.get = async () => ({
      ok: true,
      data: makeDetail({
        document: createEmptyMapDocumentV4(),
        layerCount: 6,
      }),
    });

    const { container } = renderPage();
    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.maps.editor.canvas.invalidTitle);
    expect(alert.textContent).not.toMatch(/solo lectura/i);

    const root = container.querySelector('.wc-map-editor');

    expect(root).toHaveAttribute('data-editor-status', 'invalid');
    expect(root).toHaveAttribute('data-editor-mode', 'invalid');
    expect(container.querySelector('.wc-map-editor__stage')).toBeNull();
    expect(
      screen.queryByRole('group', {
        name: messages.maps.editor.toolbar.drawGroup,
      }),
    ).not.toBeInTheDocument();
    // El hook v3 recibe el documento vacío, nunca el v4.
    expect(mockedUseMapEditor).toHaveBeenLastCalledWith(
      expect.objectContaining({
        active: false,
        initialDocument: createEmptyMapDocument(),
      }),
    );
  });
});
