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
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { MapCard } from '@/renderer/components/maps/map-card';
import { MapDuplicateDialog } from '@/renderer/components/maps/map-duplicate-dialog';
import { MapFormDialog } from '@/renderer/components/maps/map-form-dialog';
import { MapLayersPanel } from '@/renderer/components/maps/map-layers-panel';
import { MapsPage } from '@/renderer/pages/maps-page';
import { MapViewerView } from '@/renderer/pages/map-viewer-view';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import type {
  MapDetail,
  MapSummary,
  WorldCraftMapsApi,
} from '@/shared/contracts/maps';
import { createEmptyMapDocument } from '@/shared/maps/document';
import { createDefaultMapStyle } from '@/shared/maps/style';
import type { WorldDetail } from '@/shared/contracts/worlds';
import { plainTextToRichTextDocument } from '@/shared/entities/description';

const BASE_TIME = 1_760_000_000_000;
const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const MAP_ID = '01900000-0000-7000-8000-000000000010';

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

function renderWithI18n(ui: ReactElement) {
  return render(<I18nProvider locale="es">{ui}</I18nProvider>);
}

function makeWorld(): WorldDetail {
  return {
    id: WORLD_ID,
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

function makeSummary(overrides: Partial<MapSummary> = {}): MapSummary {
  return {
    id: MAP_ID,
    worldId: WORLD_ID,
    name: 'Costa norte',
    description: 'Mapa de la costa y sus bajíos.',
    layerCount: 3,
    featureCount: 12,
    thumbnailAssetId: null,
    revision: 1,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

function makeDetail(overrides: Partial<MapDetail> = {}): MapDetail {
  const summary = makeSummary();

  return {
    ...summary,
    document: createEmptyMapDocument(),
    documentError: null,
    style: createDefaultMapStyle(),
    bounds: null,
    ...overrides,
  };
}

const noop = (): void => {};

const baseActions = {
  onOpen: noop,
  onEdit: noop,
  onDuplicate: noop,
  onDelete: noop,
};

describe('tarjeta de mapa', () => {
  it('muestra la miniatura, la descripción completa y las acciones del menú', async () => {
    const user = userEvent.setup();
    const map = makeSummary({
      thumbnailAssetId: '01900000-0000-7000-8000-000000000099',
      layerCount: 1,
      featureCount: 0,
    });
    const actions = {
      onOpen: vi.fn(),
      onEdit: vi.fn(),
      onDuplicate: vi.fn(),
      onDelete: vi.fn(),
    };

    const { container } = renderWithI18n(
      <MapCard map={map} actions={actions} now={BASE_TIME} />,
    );

    const image = container.querySelector('img');

    expect(image).toHaveAttribute(
      'src',
      'wc-asset://thumb/01900000-0000-7000-8000-000000000099',
    );
    expect(
      screen.getByRole('heading', { level: 3, name: map.name }),
    ).toBeInTheDocument();
    expect(screen.getByText(map.description ?? '')).toHaveAttribute(
      'title',
      map.description,
    );
    expect(screen.getByText('1 capa')).toBeInTheDocument();
    expect(screen.getByText('Sin elementos')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.card.actionsNamed(map.name),
      }),
    );

    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent),
    ).toEqual([
      messages.maps.card.edit,
      messages.maps.card.duplicate,
      messages.maps.card.delete,
    ]);

    await user.click(
      screen.getByRole('menuitem', { name: messages.maps.card.duplicate }),
    );
    expect(actions.onDuplicate).toHaveBeenCalledWith(map);

    fireEvent.click(
      screen.getByRole('button', {
        name: messages.maps.card.openNamed(map.name),
      }),
    );
    expect(actions.onOpen).toHaveBeenCalledWith(map);
  });

  it('cae en la marca procedural si no hay miniatura o la imagen falla', () => {
    const map = makeSummary({ thumbnailAssetId: null });

    const { container, rerender } = renderWithI18n(
      <MapCard map={map} actions={baseActions} now={BASE_TIME} />,
    );
    const mark = container.querySelector('.wc-map-card__media .wc-world-mark');

    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveAttribute('data-motif');
    expect(mark).toHaveAttribute('data-tone');
    expect(mark?.textContent).toBe('');

    rerender(
      <I18nProvider locale="es">
        <MapCard
          map={makeSummary({ thumbnailAssetId: 'asset-1' })}
          actions={baseActions}
          now={BASE_TIME}
        />
      </I18nProvider>,
    );

    fireEvent.error(container.querySelector('img') as HTMLImageElement);

    expect(
      container.querySelector('.wc-map-card__media .wc-world-mark'),
    ).not.toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('no enseña «0 capas» cuando el contrato no aporta recuento', () => {
    const map = makeSummary({
      layerCount: 0,
      featureCount: 0,
      description: null,
    });

    renderWithI18n(<MapCard map={map} actions={baseActions} now={BASE_TIME} />);

    expect(screen.getByText(messages.maps.card.layersNone)).toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.card.featuresNone),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.card.noDescription),
    ).toBeInTheDocument();
  });
});

describe('diálogo de metadatos del mapa', () => {
  it('valida el nombre y envía los datos normalizados', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => 'saved' as const);

    renderWithI18n(
      <MapFormDialog
        open
        mode="create"
        worldId={WORLD_ID}
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    const name = screen.getByLabelText(messages.maps.form.nameLabel, {
      exact: false,
    });

    expect(name).toHaveFocus();

    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(
      screen.getByText(messages.maps.form.nameRequired),
    ).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(onSubmit).not.toHaveBeenCalled();

    await user.type(name, '  Costa norte  ');
    await user.type(
      screen.getByLabelText(messages.maps.form.descriptionLabel),
      'Bajíos y rutas.',
    );

    expect(
      screen.getByText(messages.maps.form.counter('15', '1.000')),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      name: 'Costa norte',
      description: 'Bajíos y rutas.',
    });
  });

  it('muestra el nombre ocupado como error de campo y el fallo como alerta', async () => {
    const user = userEvent.setup();
    const onSubmit = vi
      .fn()
      .mockResolvedValueOnce('name-taken')
      .mockResolvedValueOnce('failed');

    renderWithI18n(
      <MapFormDialog
        open
        mode="create"
        worldId={WORLD_ID}
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    const name = screen.getByLabelText(messages.maps.form.nameLabel, {
      exact: false,
    });

    await user.type(name, 'Costa norte');
    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(screen.getByText(messages.maps.form.nameTaken)).toBeInTheDocument();
    expect(name).toHaveFocus();

    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      messages.maps.form.createError,
    );
  });

  it('precarga el mapa en edición y bloquea el cierre mientras guarda', () => {
    const map = makeDetail({ name: 'Costa norte', description: 'Bajíos' });

    renderWithI18n(
      <MapFormDialog
        open
        mode="edit"
        worldId={WORLD_ID}
        map={map}
        pending
        onClose={noop}
        onSubmit={async () => 'saved'}
      />,
    );

    expect(
      screen.getByRole('dialog', { name: messages.maps.form.editTitle }),
    ).toBeVisible();
    expect(
      screen.getByLabelText(messages.maps.form.nameLabel, { exact: false }),
    ).toHaveValue('Costa norte');
    expect(
      screen.getByLabelText(messages.maps.form.descriptionLabel),
    ).toHaveValue('Bajíos');
    expect(
      screen.getByRole('button', { name: messages.maps.form.cancel }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: messages.maps.form.editSubmit }),
    ).toBeDisabled();
  });
});

describe('diálogo de duplicado', () => {
  it('propone «Copia de» y devuelve el nombre nuevo', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => 'saved' as const);
    const map = makeSummary();

    renderWithI18n(
      <MapDuplicateDialog
        open
        map={map}
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    const name = screen.getByLabelText(messages.maps.duplicate.nameLabel, {
      exact: false,
    });

    expect(name).toHaveValue(messages.maps.duplicate.defaultName(map.name));

    await user.clear(name);
    await user.type(name, 'Costa sur');
    await user.click(
      screen.getByRole('button', { name: messages.maps.duplicate.submit }),
    );

    expect(onSubmit).toHaveBeenCalledWith('Costa sur');
  });

  it('muestra el nombre ocupado sin cerrar', async () => {
    const user = userEvent.setup();

    renderWithI18n(
      <MapDuplicateDialog
        open
        map={makeSummary()}
        pending={false}
        onClose={noop}
        onSubmit={async () => 'name-taken'}
      />,
    );

    await user.click(
      screen.getByRole('button', { name: messages.maps.duplicate.submit }),
    );

    expect(screen.getByText(messages.maps.form.nameTaken)).toBeInTheDocument();
  });
});

describe('panel de capas', () => {
  const layers = [
    { id: 'regions', name: 'Regiones', kind: 'region' as const, visible: true },
    { id: 'paths', name: 'Caminos', kind: 'path' as const, visible: true },
    { id: 'places', name: 'Lugares', kind: 'place' as const, visible: true },
  ];

  it('resume las capas visibles, pinta la muestra y no persiste', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();

    renderWithI18n(
      <MapLayersPanel
        id="wc-map-layers"
        layers={layers}
        visibility={{ regions: true, paths: true, places: false }}
        counts={{ regions: 3, paths: 0, places: 1 }}
        style={createDefaultMapStyle()}
        hidden={false}
        onToggle={onToggle}
      />,
    );

    expect(
      screen.getByRole('heading', {
        level: 3,
        name: messages.maps.viewer.layersTitle,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('2 de 3 capas visibles')).toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.viewer.layersNote),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        messages.maps.viewer.layerHint('Regiones', '3 elementos'),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        messages.maps.viewer.layerHint(
          'Caminos',
          messages.maps.card.featuresNone,
        ),
      ),
    ).toBeInTheDocument();

    const swatches = document.querySelectorAll('.wc-map-layers__swatch');

    expect(swatches).toHaveLength(3);
    expect(swatches[0]?.getAttribute('style')).toContain('--entity-moss');

    await user.click(screen.getByRole('checkbox', { name: 'Regiones' }));
    expect(onToggle).toHaveBeenCalledWith('regions', false);
  });

  it('muestra su vacío sin capas', () => {
    renderWithI18n(
      <MapLayersPanel
        id="wc-map-layers"
        layers={[]}
        visibility={{}}
        counts={{}}
        style={createDefaultMapStyle()}
        hidden={false}
        onToggle={noop}
      />,
    );

    expect(
      screen.getByRole('heading', {
        level: 4,
        name: messages.maps.viewer.layersEmptyTitle,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.viewer.layersEmptyDescription),
    ).toBeInTheDocument();
  });
});

describe('visor de solo lectura', () => {
  function renderView(
    overrides: Partial<ComponentProps<typeof MapViewerView>> = {},
  ) {
    const containerRef = createRef<HTMLDivElement>();

    return renderWithI18n(
      <MapViewerView
        status="ready"
        viewerStatus="ready"
        detail={makeDetail()}
        containerRef={containerRef}
        visibility={{ regions: true, paths: true, places: true }}
        zoom={3.4}
        layersOpen
        thumbnailStatus="idle"
        announcement=""
        onBack={noop}
        onRetryLoad={noop}
        onRetryViewer={noop}
        onToggleLayers={noop}
        onZoomIn={noop}
        onZoomOut={noop}
        onFit={noop}
        onToggleLayer={noop}
        onShowAllLayers={noop}
        onCaptureThumbnail={noop}
        {...overrides}
      />,
    );
  }

  it('marca Editar como previsto y explica la solo lectura', () => {
    renderView();

    const edit = screen.getByRole('button', {
      name: messages.maps.viewer.plannedEdit,
    });

    expect(edit).toBeDisabled();
    expect(
      screen.getByText(messages.maps.viewer.plannedBadge),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.maps.viewer.plannedHint),
    ).toBeInTheDocument();
    expect(edit).toHaveAttribute('aria-describedby', 'wc-map-planned-hint');
    expect(screen.getByText('Zoom 3,4 · norte arriba')).toBeInTheDocument();
    expect(screen.getByText(messages.maps.viewer.help)).toBeInTheDocument();
  });

  it('muestra la placa de vacío y deshabilita la miniatura sin elementos', () => {
    renderView();

    expect(
      screen.getByText(messages.maps.viewer.emptyTitle),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: messages.maps.viewer.thumbnail.menuLabel,
      }),
    ).toBeDisabled();
  });

  it('muestra todas ocultas y permite volver a mostrarlas', async () => {
    const user = userEvent.setup();
    const onShowAllLayers = vi.fn();
    const detail = makeDetail({
      document: {
        ...createEmptyMapDocument(),
        features: [
          {
            id: 'p1',
            layerId: 'places',
            geometry: { type: 'Point', coordinates: [0, 0] },
            properties: {},
          },
        ],
      },
    });

    renderView({
      detail,
      visibility: { regions: true, paths: true, places: false },
      onShowAllLayers,
    });

    expect(
      screen.getByText(messages.maps.viewer.allHiddenTitle),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.viewer.showAllLayers,
      }),
    );
    expect(onShowAllLayers).toHaveBeenCalledTimes(1);
  });

  it('anuncia la captura pendiente y el error inline', () => {
    const { rerender } = renderView();
    const containerRef = createRef<HTMLDivElement>();

    rerender(
      <I18nProvider locale="es">
        <MapViewerView
          status="ready"
          viewerStatus="ready"
          detail={makeDetail()}
          containerRef={containerRef}
          visibility={{ regions: true, paths: true, places: true }}
          zoom={3}
          layersOpen
          thumbnailStatus="pending"
          announcement=""
          onBack={noop}
          onRetryLoad={noop}
          onRetryViewer={noop}
          onToggleLayers={noop}
          onZoomIn={noop}
          onZoomOut={noop}
          onFit={noop}
          onToggleLayer={noop}
          onShowAllLayers={noop}
          onCaptureThumbnail={noop}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByText(messages.maps.viewer.thumbnail.pending),
    ).toBeInTheDocument();

    rerender(
      <I18nProvider locale="es">
        <MapViewerView
          status="ready"
          viewerStatus="ready"
          detail={makeDetail()}
          containerRef={containerRef}
          visibility={{ regions: true, paths: true, places: true }}
          zoom={3}
          layersOpen
          thumbnailStatus="error"
          announcement=""
          onBack={noop}
          onRetryLoad={noop}
          onRetryViewer={noop}
          onToggleLayers={noop}
          onZoomIn={noop}
          onZoomOut={noop}
          onFit={noop}
          onToggleLayer={noop}
          onShowAllLayers={noop}
          onCaptureThumbnail={noop}
        />
      </I18nProvider>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      messages.maps.viewer.thumbnail.error,
    );
  });

  it.each([
    ['error', messages.maps.viewer.errorTitle],
    ['not-found', messages.maps.viewer.notFoundTitle],
    ['invalid', messages.maps.viewer.invalidTitle],
    ['webgl', messages.maps.viewer.webglTitle],
    ['engine', messages.maps.viewer.engineTitle],
  ] as const)('muestra el estado %s sin texto técnico', (status, title) => {
    renderView({
      status,
      detail: status === 'not-found' ? null : makeDetail(),
    });

    expect(screen.getByRole('alert')).toHaveTextContent(title);
    expect(
      screen.getAllByRole('button', { name: messages.maps.viewer.backToMaps }),
    ).not.toHaveLength(0);
  });
});

describe('página de mapas', () => {
  function createMapsApi(
    overrides: Partial<WorldCraftMapsApi> = {},
  ): WorldCraftMapsApi {
    return {
      list: async () => ({
        ok: true,
        data: { items: [], nextCursor: null, available: true },
      }),
      get: async () => ({ ok: true, data: null }),
      create: async () => ({ ok: true, data: { status: 'not-found' } }),
      update: async () => ({ ok: true, data: { status: 'not-found' } }),
      duplicate: async () => ({ ok: true, data: { status: 'not-found' } }),
      save: async () => ({ ok: true, data: { status: 'not-found' } }),
      setThumbnail: async () => ({ ok: true, data: { status: 'not-found' } }),
      remove: async () => ({ ok: true, data: { status: 'not-found' } }),
      ...overrides,
    };
  }

  beforeEach(() => {
    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: { maps: createMapsApi() },
    });
  });

  function renderPage(
    overrides: Partial<ComponentProps<typeof MapsPage>> = {},
  ) {
    return renderWithI18n(
      <MapsPage
        world={makeWorld()}
        onBack={noop}
        onOpenMap={noop}
        onNotify={noop}
        {...overrides}
      />,
    );
  }

  it('carga la lista, muestra el recuento y abre un mapa', async () => {
    const map = makeSummary();
    const onOpenMap = vi.fn();

    window.worldCraft.maps.list = async () => ({
      ok: true,
      data: { items: [map], nextCursor: null, available: true },
    });

    renderPage({ onOpenMap });

    expect(
      screen.getByRole('heading', { level: 2, name: messages.maps.list.title }),
    ).toBeInTheDocument();
    expect(await screen.findByText(map.name)).toBeInTheDocument();
    expect(screen.getByText('1 mapa')).toBeInTheDocument();
    expect(screen.getByText(messages.maps.list.trashNote)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: messages.maps.card.openNamed(map.name),
      }),
    );
    expect(onOpenMap).toHaveBeenCalledWith(map.id);
  });

  it('muestra el vacío con la primaria dentro y sin duplicarla arriba', async () => {
    renderPage();

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: messages.maps.list.emptyTitle,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: messages.maps.list.create }),
    ).toHaveAttribute('id', 'wc-maps-empty-create');
    expect(document.getElementById('wc-maps-create')).toBeNull();
  });

  it('muestra el error y reintenta', async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: { code: 'INTERNAL_ERROR' } })
      .mockResolvedValueOnce({
        ok: true,
        data: { items: [], nextCursor: null, available: true },
      });

    window.worldCraft.maps.list = list;
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      messages.maps.list.errorTitle,
    );

    fireEvent.click(
      screen.getByRole('button', { name: messages.maps.list.retry }),
    );

    expect(
      await screen.findByRole('heading', {
        name: messages.maps.list.emptyTitle,
      }),
    ).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('no tiene violaciones críticas de axe en el error de carga', async () => {
    window.worldCraft.maps.list = async () => ({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });

    const { container } = renderPage();

    await screen.findByRole('alert');

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking, JSON.stringify(blocking)).toEqual([]);
  });

  it('carga más mapas y anuncia los añadidos', async () => {
    const first = makeSummary();
    const second = makeSummary({
      id: '01900000-0000-7000-8000-000000000011',
      name: 'Costa sur',
    });
    const list = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        data: { items: [first], nextCursor: 'cursor-1', available: true },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { items: [second], nextCursor: null, available: true },
      });

    window.worldCraft.maps.list = list;
    renderPage();

    expect(await screen.findByText(first.name)).toBeInTheDocument();
    expect(screen.getByText('1 o más mapas')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: messages.maps.list.loadMore }),
    );

    expect(await screen.findByText(second.name)).toBeInTheDocument();
    expect(
      screen.getByText(
        messages.maps.list.loadedMore.one.replace('{count}', '1'),
      ),
    ).toBeInTheDocument();
  });

  it('crea un mapa, cierra el diálogo y enfoca la tarjeta nueva', async () => {
    const user = userEvent.setup();
    const created = makeDetail({ name: 'Costa nueva' });
    const create = vi.fn(async () => ({
      ok: true as const,
      data: { status: 'created' as const, map: created },
    }));
    const onNotify = vi.fn();

    window.worldCraft.maps.list = async () => ({
      ok: true,
      data: { items: [], nextCursor: null, available: true },
    });
    window.worldCraft.maps.create = create;
    renderPage({ onNotify });

    await screen.findByRole('heading', {
      name: messages.maps.list.emptyTitle,
    });
    await user.click(
      screen.getByRole('button', { name: messages.maps.list.create }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.maps.form.createTitle,
    });

    await user.type(
      within(dialog).getByLabelText(messages.maps.form.nameLabel, {
        exact: false,
      }),
      'Costa nueva',
    );
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.maps.form.createSubmit,
      }),
    );

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        name: 'Costa nueva',
        description: null,
      });
    });
    expect(onNotify).toHaveBeenCalledWith(
      'success',
      messages.maps.form.created('Costa nueva'),
    );
    expect(await screen.findByText('Costa nueva')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: messages.maps.card.openNamed('Costa nueva'),
        }),
      ).toHaveFocus();
    });
  });

  it('edita, duplica y elimina una tarjeta sin reordenar la lista', async () => {
    const user = userEvent.setup();
    const map = makeSummary();
    const edited = makeDetail({ name: 'Costa este' });
    const duplicate = makeDetail({
      id: '01900000-0000-7000-8000-000000000012',
      name: 'Copia de Costa norte',
    });
    const onNotify = vi.fn();

    window.worldCraft.maps.list = async () => ({
      ok: true,
      data: { items: [map], nextCursor: null, available: true },
    });
    window.worldCraft.maps.get = async () => ({ ok: true, data: makeDetail() });
    window.worldCraft.maps.update = async () => ({
      ok: true,
      data: { status: 'updated', map: edited },
    });
    window.worldCraft.maps.duplicate = async () => ({
      ok: true,
      data: { status: 'duplicated', map: duplicate },
    });
    window.worldCraft.maps.remove = async () => ({
      ok: true,
      data: { status: 'deleted' },
    });

    renderPage({ onNotify });

    await screen.findByText(map.name);

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.card.actionsNamed(map.name),
      }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.maps.card.edit }),
    );

    const editDialog = await screen.findByRole('dialog', {
      name: messages.maps.form.editTitle,
    });
    const nameInput = within(editDialog).getByLabelText(
      messages.maps.form.nameLabel,
      { exact: false },
    );

    await user.clear(nameInput);
    await user.type(nameInput, 'Costa este');
    await user.click(
      within(editDialog).getByRole('button', {
        name: messages.maps.form.editSubmit,
      }),
    );

    expect(await screen.findByText('Costa este')).toBeInTheDocument();
    expect(onNotify).toHaveBeenCalledWith(
      'success',
      messages.maps.form.updated('Costa este'),
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.card.actionsNamed('Costa este'),
      }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.maps.card.duplicate }),
    );

    const duplicateDialog = await screen.findByRole('dialog', {
      name: messages.maps.duplicate.title('Costa este'),
    });

    await user.click(
      within(duplicateDialog).getByRole('button', {
        name: messages.maps.duplicate.submit,
      }),
    );

    expect(await screen.findByText('Copia de Costa norte')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.card.actionsNamed('Copia de Costa norte'),
      }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.maps.card.delete }),
    );

    const deleteDialog = screen.getByRole('dialog', {
      name: messages.maps.delete.title('Copia de Costa norte'),
    });

    await user.click(
      within(deleteDialog).getByRole('button', {
        name: messages.maps.delete.submit,
      }),
    );

    await waitFor(() => {
      expect(
        screen.queryByText('Copia de Costa norte'),
      ).not.toBeInTheDocument();
    });
    expect(onNotify).toHaveBeenCalledWith(
      'success',
      messages.maps.delete.deleted('Copia de Costa norte'),
    );
  });
});
