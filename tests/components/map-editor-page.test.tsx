import { createRef } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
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
import type {
  MapConvertResult,
  MapDetail,
  WorldCraftMapsApi,
} from '@/shared/contracts/maps';
import { MAP_NAME_MAX_LENGTH } from '@/shared/contracts/maps';
import type { IpcResult } from '@/shared/contracts/result';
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

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

/** Promesa con resolución manual para comprobar el estado pendiente del IPC. */
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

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
    convert: vi.fn<WorldCraftMapsApi['convert']>(async () => ({
      ok: true,
      data: { status: 'name-taken' },
    })),
    save: async () => ({ ok: true, data: { status: 'not-found' } }),
    setThumbnail: async () => ({ ok: true, data: { status: 'not-found' } }),
    remove: async () => ({ ok: true, data: { status: 'not-found' } }),
    export: async () => ({ ok: true, data: { status: 'cancelled' } }),
    importGeoJson: async () => ({ ok: true, data: { status: 'cancelled' } }),
    ...overrides,
  };
}

function renderPage(onBack = vi.fn(), onNotify = vi.fn(), mapId = 'map-1') {
  return render(
    <I18nProvider locale="es">
      <MapEditorPage
        world={makeWorld()}
        mapId={mapId}
        onBack={onBack}
        onNotify={onNotify}
      />
    </I18nProvider>,
  );
}

/** Instala un mock de `convert` con la respuesta indicada. */
function installConvert(
  result: IpcResult<MapConvertResult>,
): WorldCraftMapsApi['convert'] {
  const convert = vi
    .fn<WorldCraftMapsApi['convert']>()
    .mockResolvedValue(result);

  window.worldCraft.maps.convert = convert;

  return convert;
}

beforeEach(() => {
  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { maps: createMapsApi() },
  });
  mockedUseMapEditor.mockClear();
  mockedUseMapEditor.mockReturnValue({
    containerRef: createRef<HTMLDivElement>(),
    state: makeState(),
    actions: makeActions(),
  });
});

describe('página del editor de mapas', () => {
  it('carga el detalle y pinta el nombre del mapa', async () => {
    const { container } = renderPage();

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Costa norte' }),
    ).toBeInTheDocument();
    expect(container.querySelector('.wc-map-editor')).toHaveAttribute(
      'data-editor-status',
      'convert',
    );
  });

  // El host ya no monta el editor vectorial: en v3 «Volver» y «Cancelar»
  // salen directamente, sin el diálogo de cambios sin guardar de #154.
  it('sale de la pantalla de conversión con «Volver» sin diálogo de cambios', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();

    renderPage(onBack);
    await screen.findByRole('heading', { level: 2, name: 'Costa norte' });

    await user.click(
      screen.getByRole('button', { name: messages.maps.editor.back }),
    );

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('dialog', {
        name: messages.maps.editor.exit.title,
      }),
    ).not.toBeInTheDocument();
    expect(mockedUseMapEditor).not.toHaveBeenCalled();
  });

  it('sale de la pantalla de conversión con «Cancelar» sin convertir', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();

    renderPage(onBack);
    await screen.findByRole('heading', { level: 2, name: 'Costa norte' });

    await user.click(
      screen.getByRole('button', { name: messages.maps.convert.cancel }),
    );

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(window.worldCraft.maps.convert).not.toHaveBeenCalled();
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
      expect(container.querySelector('.wc-map-editor__stage')).toBeNull();
      expect(
        screen.queryByRole('group', {
          name: messages.maps.editor.toolbar.drawGroup,
        }),
      ).not.toBeInTheDocument();
      // El host resuelve el inválido antes de cargar ningún editor.
      expect(mockedUseMapEditor).not.toHaveBeenCalled();
    },
  );

  it('un documento v4 abre el editor raster y no monta el motor v3', async () => {
    window.worldCraft.maps.get = async () => ({
      ok: true,
      data: makeDetail({
        document: createEmptyMapDocumentV4(),
        layerCount: 6,
      }),
    });

    const { container } = renderPage();

    await waitFor(() => {
      expect(
        container.querySelector('[data-testid="raster-editor"]'),
      ).not.toBeNull();
    });

    const root = container.querySelector('[data-testid="raster-editor"]');

    await waitFor(() => {
      expect(root).toHaveAttribute('data-raster-status', 'webgl-unsupported');
    });
    expect(container.querySelector('.wc-map-editor')).toBeNull();
    expect(mockedUseMapEditor).not.toHaveBeenCalled();
  });

  describe('conversión de un mapa v3 (#229)', () => {
    it('muestra la pantalla de conversión sin montar ningún editor', async () => {
      const { container } = renderPage();

      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: 'Costa norte',
        }),
      ).toBeInTheDocument();
      expect(container.querySelector('.wc-map-editor')).toHaveAttribute(
        'data-editor-status',
        'convert',
      );
      expect(
        container.querySelector('[data-testid="raster-editor"]'),
      ).toBeNull();
      expect(container.querySelector('.wc-map-editor__stage')).toBeNull();
      expect(mockedUseMapEditor).not.toHaveBeenCalled();
      expect(
        container.querySelector('[data-map-convert-target]'),
      ).toHaveTextContent(messages.maps.convert.defaultName('Costa norte'));
      expect(
        screen.getByRole('heading', {
          level: 2,
          name: messages.maps.convert.title('Costa norte'),
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: messages.maps.convert.submit }),
      ).toBeEnabled();
      expect(
        screen.getByRole('button', { name: messages.maps.convert.cancel }),
      ).toBeInTheDocument();
    });

    it('convierte el mapa y vuelve con la notificación de éxito', async () => {
      const user = userEvent.setup();
      const onBack = vi.fn();
      const onNotify = vi.fn();
      const createdName = 'Costa norte ilustrada';
      const convert = installConvert({
        ok: true,
        data: {
          status: 'created',
          map: makeDetail({
            name: createdName,
            document: createEmptyMapDocumentV4(),
          }),
        },
      });

      renderPage(onBack, onNotify);
      await screen.findByRole('heading', { level: 2, name: 'Costa norte' });

      await user.click(
        screen.getByRole('button', { name: messages.maps.convert.submit }),
      );

      await waitFor(() => {
        expect(onBack).toHaveBeenCalledTimes(1);
      });
      expect(convert).toHaveBeenCalledTimes(1);
      expect(convert).toHaveBeenCalledWith({
        worldId: 'world-1',
        id: 'map-1',
        name: messages.maps.convert.defaultName('Costa norte'),
      });
      expect(onNotify).toHaveBeenCalledTimes(1);
      expect(onNotify).toHaveBeenCalledWith(
        'success',
        messages.maps.convert.converted(createdName),
      );
    });

    it('muestra el error ante un fallo del IPC y permite reintentar', async () => {
      const user = userEvent.setup();
      const onBack = vi.fn();
      const onNotify = vi.fn();
      const createdName = 'Costa norte ilustrada';
      const convert = vi
        .fn<WorldCraftMapsApi['convert']>()
        .mockResolvedValueOnce({ ok: false, error: { code: 'INTERNAL_ERROR' } })
        .mockResolvedValueOnce({
          ok: true,
          data: { status: 'created', map: makeDetail({ name: createdName }) },
        });

      window.worldCraft.maps.convert = convert;
      renderPage(onBack, onNotify);
      await screen.findByRole('heading', { level: 2, name: 'Costa norte' });

      const submit = screen.getByRole('button', {
        name: messages.maps.convert.submit,
      });

      await user.click(submit);

      expect(
        await screen.findByText(messages.maps.convert.error),
      ).toHaveAttribute('role', 'alert');
      expect(onBack).not.toHaveBeenCalled();
      expect(onNotify).not.toHaveBeenCalled();
      expect(submit).toBeEnabled();

      await user.click(submit);

      await waitFor(() => {
        expect(onBack).toHaveBeenCalledTimes(1);
      });
      expect(convert).toHaveBeenCalledTimes(2);
      expect(onNotify).toHaveBeenCalledWith(
        'success',
        messages.maps.convert.converted(createdName),
      );
    });

    it('recorta el nombre por defecto al máximo del contrato', async () => {
      const user = userEvent.setup();
      const longName = `${'Costa norte '.repeat(11).trim()} y algo más`;
      expect(longName.length).toBeGreaterThan(MAP_NAME_MAX_LENGTH);
      window.worldCraft.maps.get = async () => ({
        ok: true,
        data: makeDetail({ name: longName }),
      });
      const convert = installConvert({
        ok: true,
        data: { status: 'created', map: makeDetail({ id: 'map-2' }) },
      });

      renderPage();
      await screen.findByRole('heading', { level: 2, name: longName });

      await user.click(
        screen.getByRole('button', { name: messages.maps.convert.submit }),
      );

      await waitFor(() => {
        expect(convert).toHaveBeenCalledTimes(1);
      });
      const sent = convert.mock.calls[0]?.[0];
      expect(sent?.name).toHaveLength(MAP_NAME_MAX_LENGTH);
      expect(sent?.name).toBe(
        messages.maps.convert
          .defaultName(longName)
          .slice(0, MAP_NAME_MAX_LENGTH),
      );
    });

    it.each([
      ['name-taken', { status: 'name-taken' }, messages.maps.form.nameTaken],
      [
        'document-invalid',
        { status: 'document-invalid' },
        messages.maps.convert.error,
      ],
      ['not-found', { status: 'not-found' }, messages.maps.convert.error],
    ] as const satisfies ReadonlyArray<
      readonly [string, MapConvertResult, string]
    >)(
      'un resultado %s muestra el error sin navegar',
      async (_label, data, expectedMessage) => {
        const user = userEvent.setup();
        const onBack = vi.fn();
        const convert = installConvert({ ok: true, data });

        renderPage(onBack);
        await screen.findByRole('heading', { level: 2, name: 'Costa norte' });

        await user.click(
          screen.getByRole('button', { name: messages.maps.convert.submit }),
        );

        expect(await screen.findByText(expectedMessage)).toHaveAttribute(
          'role',
          'alert',
        );
        expect(onBack).not.toHaveBeenCalled();
        expect(convert).toHaveBeenCalledTimes(1);
      },
    );

    it('bloquea «Convertir mapa», «Cancelar» y «Volver» mientras el IPC está pendiente', async () => {
      const user = userEvent.setup();
      const onBack = vi.fn();
      const gate = deferred<IpcResult<MapConvertResult>>();
      const convert = vi
        .fn<WorldCraftMapsApi['convert']>()
        .mockImplementation(() => gate.promise);

      window.worldCraft.maps.convert = convert;
      renderPage(onBack);
      await screen.findByRole('heading', { level: 2, name: 'Costa norte' });

      await user.click(
        screen.getByRole('button', { name: messages.maps.convert.submit }),
      );

      const busy = await screen.findByRole('button', {
        name: messages.maps.convert.pending,
      });

      expect(busy).toHaveAttribute('aria-busy', 'true');
      expect(busy).toBeDisabled();
      expect(
        screen.getByRole('button', { name: messages.maps.convert.cancel }),
      ).toBeDisabled();
      expect(
        screen.getByRole('button', { name: messages.maps.editor.back }),
      ).toBeDisabled();
      expect(onBack).not.toHaveBeenCalled();
      expect(convert).toHaveBeenCalledTimes(1);

      await act(async () => {
        gate.resolve({
          ok: true,
          data: {
            status: 'created',
            map: makeDetail({ name: 'Costa norte ilustrada' }),
          },
        });
      });

      await waitFor(() => {
        expect(onBack).toHaveBeenCalledTimes(1);
      });
    });

    it('resetea el error de conversión al cambiar de mapa', async () => {
      const user = userEvent.setup();
      installConvert({ ok: true, data: { status: 'name-taken' } });

      const { rerender } = renderPage();
      await screen.findByRole('heading', { level: 2, name: 'Costa norte' });
      await user.click(
        screen.getByRole('button', { name: messages.maps.convert.submit }),
      );
      expect(
        await screen.findByText(messages.maps.form.nameTaken),
      ).toBeInTheDocument();

      // El estado de conversión va ligado al mapa que lo originó.
      window.worldCraft.maps.get = async () => ({
        ok: true,
        data: makeDetail({ id: 'map-2', name: 'Costa sur' }),
      });
      rerender(
        <I18nProvider locale="es">
          <MapEditorPage
            world={makeWorld()}
            mapId="map-2"
            onBack={vi.fn()}
            onNotify={vi.fn()}
          />
        </I18nProvider>,
      );

      expect(
        await screen.findByRole('heading', { level: 2, name: 'Costa sur' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(messages.maps.convert.error),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: messages.maps.convert.submit }),
      ).toBeEnabled();
    });
  });
});
