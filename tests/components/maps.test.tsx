import type { ComponentProps, ReactElement } from 'react';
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
import { MapConvertDialog } from '@/renderer/components/maps/map-convert-dialog';
import { MapDuplicateDialog } from '@/renderer/components/maps/map-duplicate-dialog';
import { MapFormDialog } from '@/renderer/components/maps/map-form-dialog';
import { MapsPage } from '@/renderer/pages/maps-page';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import { MAP_NAME_MAX_LENGTH } from '@/shared/contracts/maps';
import type {
  MapDetail,
  MapSummary,
  WorldCraftMapsApi,
} from '@/shared/contracts/maps';
import { createEmptyMapDocument } from '@/shared/maps/document';
import {
  createEmptyMapDocumentV4,
  MAP_DOCUMENT_V4_CANVAS_PRESET,
} from '@/shared/maps/document-v4';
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
  onConvert: noop,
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
      onConvert: vi.fn(),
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

    // En jsdom no hay hit-testing del `::after`; el botón del título es el
    // proxy del overlay.
    const open = screen.getByRole('button', {
      name: messages.maps.card.openNamed(map.name),
    });
    expect(open).toHaveTextContent(map.name);
    expect(
      within(screen.getByRole('heading', { level: 3 })).getByRole('button', {
        name: messages.maps.card.openNamed(map.name),
      }),
    ).toBe(open);
    // El botón Abrir visible ya no se pinta.
    expect(
      screen.queryByRole('button', { name: messages.maps.card.open }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.card.actionsNamed(map.name),
      }),
    );

    // Abrir el menú no dispara la apertura del mapa.
    expect(actions.onOpen).not.toHaveBeenCalled();

    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent),
    ).toEqual([
      messages.maps.card.edit,
      messages.maps.card.duplicate,
      messages.maps.card.convert,
      messages.maps.card.delete,
    ]);

    await user.click(
      screen.getByRole('menuitem', { name: messages.maps.card.convert }),
    );
    expect(actions.onConvert).toHaveBeenCalledWith(map);
    expect(actions.onOpen).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.card.actionsNamed(map.name),
      }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.maps.card.duplicate }),
    );
    expect(actions.onDuplicate).toHaveBeenCalledWith(map);
    expect(actions.onOpen).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.card.actionsNamed(map.name),
      }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.maps.card.edit }),
    );
    expect(actions.onEdit).toHaveBeenCalledWith(map);
    expect(actions.onOpen).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', {
        name: messages.maps.card.actionsNamed(map.name),
      }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.maps.card.delete }),
    );
    expect(actions.onDelete).toHaveBeenCalledWith(map);
    expect(actions.onOpen).not.toHaveBeenCalled();

    fireEvent.click(open);
    expect(actions.onOpen).toHaveBeenCalledTimes(1);
    expect(actions.onOpen).toHaveBeenCalledWith(map);
  });

  it('abre el mapa con Enter y Espacio tras llegar con Tabulación al control de apertura', async () => {
    const user = userEvent.setup();
    const map = makeSummary();
    const actions = {
      onOpen: vi.fn(),
      onEdit: vi.fn(),
      onDuplicate: vi.fn(),
      onConvert: vi.fn(),
      onDelete: vi.fn(),
    };

    renderWithI18n(<MapCard map={map} actions={actions} now={BASE_TIME} />);

    const open = screen.getByRole('button', {
      name: messages.maps.card.openNamed(map.name),
    });

    await user.tab();

    expect(open).toHaveFocus();
    expect(document.activeElement).toBe(open);

    await user.keyboard('{Enter}');

    expect(actions.onOpen).toHaveBeenCalledTimes(1);
    expect(actions.onOpen).toHaveBeenCalledWith(map);

    actions.onOpen.mockClear();

    await user.keyboard(' ');

    expect(actions.onOpen).toHaveBeenCalledTimes(1);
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

  it('mantiene la marca de base y no reintenta la miniatura fallida', () => {
    const actions = {
      onOpen: vi.fn(),
      onEdit: vi.fn(),
      onDuplicate: vi.fn(),
      onConvert: vi.fn(),
      onDelete: vi.fn(),
    };
    const map = makeSummary({ thumbnailAssetId: 'asset-1' });

    const { container, rerender } = renderWithI18n(
      <MapCard map={map} actions={actions} now={BASE_TIME} />,
    );

    // Cargando: la marca ya cubre el hueco y la imagen se superpone.
    expect(
      container.querySelector('.wc-map-card__media .wc-world-mark'),
    ).not.toBeNull();
    const image = container.querySelector('img') as HTMLImageElement;

    expect(image).toHaveAttribute('src', 'wc-asset://thumb/asset-1');

    fireEvent.error(image);

    // Un solo intento por asset: la imagen se retira y la marca permanece.
    expect(container.querySelector('img')).toBeNull();
    expect(
      container.querySelector('.wc-map-card__media .wc-world-mark'),
    ).not.toBeNull();

    rerender(
      <I18nProvider locale="es">
        <MapCard map={map} actions={actions} now={BASE_TIME} />
      </I18nProvider>,
    );

    expect(container.querySelector('img')).toBeNull();

    // El resto de la tarjeta sigue accesible e interactivo.
    expect(
      screen.getByRole('button', {
        name: messages.maps.card.openNamed(map.name),
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: messages.maps.card.actionsNamed(map.name),
      }),
    ).toBeInTheDocument();

    // Un asset distinto sí es un intento nuevo, no un bucle de reintento.
    rerender(
      <I18nProvider locale="es">
        <MapCard
          map={makeSummary({ thumbnailAssetId: 'asset-2' })}
          actions={actions}
          now={BASE_TIME}
        />
      </I18nProvider>,
    );

    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      'wc-asset://thumb/asset-2',
    );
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
      documentVersion: 4,
      canvas: { preset: MAP_DOCUMENT_V4_CANVAS_PRESET.id },
      base: 'land',
    });
  });

  it('crea siempre un mapa raster sin selector de tipo y envía la versión del documento', async () => {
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

    expect(screen.getByText(/Se creará un mapa raster/)).toBeInTheDocument();
    expect(screen.queryByText('Vectorial')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('radio', { name: /vectorial/i }),
    ).not.toBeInTheDocument();

    await user.type(
      screen.getByLabelText(messages.maps.form.nameLabel, { exact: false }),
      'Costa raster',
    );
    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      name: 'Costa raster',
      description: null,
      documentVersion: 4,
      canvas: { preset: MAP_DOCUMENT_V4_CANVAS_PRESET.id },
      base: 'land',
    });
  });

  it('envía el preset de lienzo por defecto y la base tierra', async () => {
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

    expect(
      screen.getByLabelText(messages.maps.form.canvasLabel),
    ).toHaveValue(MAP_DOCUMENT_V4_CANVAS_PRESET.id);
    expect(
      screen.getByRole('radio', { name: messages.maps.form.baseLand }),
    ).toBeChecked();

    await user.type(
      screen.getByLabelText(messages.maps.form.nameLabel, { exact: false }),
      'Costa norte',
    );
    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      name: 'Costa norte',
      description: null,
      documentVersion: 4,
      canvas: { preset: MAP_DOCUMENT_V4_CANVAS_PRESET.id },
      base: 'land',
    });
  });

  it('envía otro preset de lienzo cuando se elige', async () => {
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

    await user.selectOptions(
      screen.getByLabelText(messages.maps.form.canvasLabel),
      '1024x576',
    );
    await user.type(
      screen.getByLabelText(messages.maps.form.nameLabel, { exact: false }),
      'Costa norte',
    );
    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      name: 'Costa norte',
      description: null,
      documentVersion: 4,
      canvas: { preset: '1024x576' },
      base: 'land',
    });
  });

  it('pasa a dimensiones propias con el preset vigente como punto de partida', async () => {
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

    await user.selectOptions(
      screen.getByLabelText(messages.maps.form.canvasLabel),
      '1024x576',
    );
    await user.selectOptions(
      screen.getByLabelText(messages.maps.form.canvasLabel),
      'custom',
    );

    const width = screen.getByLabelText(messages.maps.form.widthLabel);
    const height = screen.getByLabelText(messages.maps.form.heightLabel);

    expect(width).toHaveValue(1024);
    expect(height).toHaveValue(576);

    await user.clear(width);
    await user.type(width, '800');
    await user.clear(height);
    await user.type(height, '600');
    await user.type(
      screen.getByLabelText(messages.maps.form.nameLabel, { exact: false }),
      'Costa norte',
    );
    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      name: 'Costa norte',
      description: null,
      documentVersion: 4,
      canvas: { width: 800, height: 600 },
      base: 'land',
    });
  });

  it('rechaza dimensiones propias no válidas y enfoca el primer campo', async () => {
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

    await user.selectOptions(
      screen.getByLabelText(messages.maps.form.canvasLabel),
      'custom',
    );

    const width = screen.getByLabelText(messages.maps.form.widthLabel);
    const height = screen.getByLabelText(messages.maps.form.heightLabel);

    await user.clear(width);
    fireEvent.change(width, { target: { value: '12.5' } });
    await user.clear(height);
    await user.type(
      screen.getByLabelText(messages.maps.form.nameLabel, { exact: false }),
      'Costa norte',
    );
    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(onSubmit).not.toHaveBeenCalled();
    expect(
      screen.getAllByText(
        messages.maps.form.canvasDimensionInvalid('256', '2.048'),
      ),
    ).toHaveLength(2);
    expect(width).toHaveFocus();

    await user.clear(width);
    await user.type(width, '2049');
    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(onSubmit).not.toHaveBeenCalled();
    expect(width).toHaveAttribute('aria-invalid', 'true');
    expect(width).toHaveFocus();
  });

  it('envía la base mar cuando se elige', async () => {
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

    await user.click(
      screen.getByRole('radio', { name: messages.maps.form.baseSea }),
    );
    await user.type(
      screen.getByLabelText(messages.maps.form.nameLabel, { exact: false }),
      'Mar abierto',
    );
    await user.click(
      screen.getByRole('button', { name: messages.maps.form.createSubmit }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      name: 'Mar abierto',
      description: null,
      documentVersion: 4,
      canvas: { preset: MAP_DOCUMENT_V4_CANVAS_PRESET.id },
      base: 'sea',
    });
  });

  it('en edición no muestra los controles de lienzo ni de base', () => {
    renderWithI18n(
      <MapFormDialog
        open
        mode="edit"
        worldId={WORLD_ID}
        map={makeDetail()}
        pending={false}
        onClose={noop}
        onSubmit={async () => 'saved'}
      />,
    );

    expect(
      screen.queryByLabelText(messages.maps.form.canvasLabel),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(messages.maps.form.widthLabel),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(messages.maps.form.heightLabel),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: messages.maps.form.baseLegend }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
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
    // El formulario no ofrece selector de tipo en ningún modo.
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('edita los metadatos sin enviar la versión del documento', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => 'saved' as const);
    const map = makeDetail({ name: 'Costa norte', description: 'Bajíos' });

    renderWithI18n(
      <MapFormDialog
        open
        mode="edit"
        worldId={WORLD_ID}
        map={map}
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    await user.click(
      screen.getByRole('button', { name: messages.maps.form.editSubmit }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      id: MAP_ID,
      name: 'Costa norte',
      description: 'Bajíos',
    });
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

describe('diálogo de conversión', () => {
  const mapName = 'Costa norte';
  const defaultName = messages.maps.convert.defaultName(mapName);

  function renderConvert(
    overrides: Partial<ComponentProps<typeof MapConvertDialog>> = {},
  ) {
    return renderWithI18n(
      <MapConvertDialog
        open
        mapName={mapName}
        defaultName={defaultName}
        pending={false}
        onClose={noop}
        onSubmit={noop}
        {...overrides}
      />,
    );
  }

  it('muestra el origen, el cuerpo y envía el nombre recortado', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    renderConvert({ onSubmit });

    expect(
      screen.getByRole('dialog', {
        name: messages.maps.convert.title(mapName),
      }),
    ).toBeVisible();
    expect(screen.getByText(messages.maps.convert.body)).toBeInTheDocument();

    const name = screen.getByLabelText(messages.maps.convert.nameLabel, {
      exact: false,
    });

    expect(name).toHaveValue(defaultName);
    expect(name).toHaveFocus();

    await user.clear(name);
    await user.type(name, '  Ilustrada  ');
    await user.click(
      screen.getByRole('button', { name: messages.maps.convert.submit }),
    );

    expect(onSubmit).toHaveBeenCalledWith('Ilustrada');
  });

  it('recorta el nombre precargado al máximo del contrato', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    renderConvert({
      defaultName: 'a'.repeat(MAP_NAME_MAX_LENGTH + 10),
      onSubmit,
    });

    const name = screen.getByLabelText(messages.maps.convert.nameLabel, {
      exact: false,
    });

    expect(name).toHaveValue('a'.repeat(MAP_NAME_MAX_LENGTH));

    await user.click(
      screen.getByRole('button', { name: messages.maps.convert.submit }),
    );

    expect(onSubmit).toHaveBeenCalledWith('a'.repeat(MAP_NAME_MAX_LENGTH));
  });

  it('rechaza el nombre vacío y devuelve el foco al campo', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    renderConvert({ onSubmit });

    const name = screen.getByLabelText(messages.maps.convert.nameLabel, {
      exact: false,
    });

    await user.clear(name);
    await user.click(
      screen.getByRole('button', { name: messages.maps.convert.submit }),
    );

    expect(
      screen.getByText(messages.maps.form.nameRequired),
    ).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('rechaza un nombre demasiado largo', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    renderConvert({ onSubmit });

    const name = screen.getByLabelText(messages.maps.convert.nameLabel, {
      exact: false,
    });

    fireEvent.change(name, {
      target: { value: 'a'.repeat(MAP_NAME_MAX_LENGTH + 1) },
    });
    await user.click(
      screen.getByRole('button', { name: messages.maps.convert.submit }),
    );

    expect(
      screen.getByText(messages.maps.form.nameTooLong('120')),
    ).toBeInTheDocument();
    expect(name).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('pinta el nombre ocupado como error de campo y lo oculta al editar', async () => {
    const user = userEvent.setup();

    renderConvert({ error: messages.maps.form.nameTaken });

    const name = screen.getByLabelText(messages.maps.convert.nameLabel, {
      exact: false,
    });

    expect(screen.getByText(messages.maps.form.nameTaken)).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveFocus();

    await user.type(name, 'x');

    expect(
      screen.queryByText(messages.maps.form.nameTaken),
    ).not.toBeInTheDocument();
  });

  it('bloquea las acciones y marca el diálogo como ocupado mientras pendiente', () => {
    renderConvert({ pending: true });

    expect(
      screen.getByRole('dialog', {
        name: messages.maps.convert.title(mapName),
      }),
    ).toHaveAttribute('aria-busy', 'true');
    expect(
      screen.getByRole('button', { name: messages.maps.convert.cancel }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: messages.maps.convert.submit }),
    ).toBeDisabled();
  });

  it('no se cierra con Escape mientras está pendiente', () => {
    const onClose = vi.fn();

    renderConvert({ pending: true, onClose });

    fireEvent.keyDown(
      screen.getByRole('dialog', {
        name: messages.maps.convert.title(mapName),
      }),
      { key: 'Escape' },
    );

    expect(onClose).not.toHaveBeenCalled();
  });

  it('no tiene violaciones críticas de axe', async () => {
    const { container } = renderConvert();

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
      convert: async () => ({ ok: true, data: { status: 'not-found' } }),
      save: async () => ({ ok: true, data: { status: 'not-found' } }),
      setThumbnail: async () => ({ ok: true, data: { status: 'not-found' } }),
      remove: async () => ({ ok: true, data: { status: 'not-found' } }),
      export: async () => ({ ok: true, data: { status: 'cancelled' } }),
      importGeoJson: async () => ({ ok: true, data: { status: 'cancelled' } }),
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
    expect(onOpenMap).toHaveBeenCalledWith(map);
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

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.maps.list.errorTitle);
    // La cabecera normal ya no tiene Volver, pero el error conserva su salida.
    expect(
      within(alert).getByRole('button', {
        name: messages.maps.list.backToWorld,
      }),
    ).toBeInTheDocument();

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

  it('no muestra Volver en la cabecera normal', async () => {
    renderPage();

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: messages.maps.list.title,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: messages.maps.list.backToWorld }),
    ).toBeNull();
  });

  it('en modo seguro conserva la salida contextual al mundo', async () => {
    window.worldCraft.maps.list = async () => ({
      ok: true,
      data: { items: [], nextCursor: null, available: false },
    });
    const onBack = vi.fn();
    renderPage({ onBack });

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.maps.safeMode.title);

    fireEvent.click(
      within(alert).getByRole('button', {
        name: messages.maps.list.backToWorld,
      }),
    );

    expect(onBack).toHaveBeenCalledTimes(1);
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
        documentVersion: 4,
        canvas: { preset: MAP_DOCUMENT_V4_CANVAS_PRESET.id },
        base: 'land',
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

  function prepareConvert(
    convert: WorldCraftMapsApi['convert'],
    detail: MapDetail = makeDetail(),
  ) {
    const user = userEvent.setup();
    const map = makeSummary();
    const onNotify = vi.fn();

    window.worldCraft.maps.list = async () => ({
      ok: true,
      data: { items: [map], nextCursor: null, available: true },
    });
    window.worldCraft.maps.get = async () => ({ ok: true, data: detail });
    window.worldCraft.maps.convert = convert;

    renderPage({ onNotify });

    return { user, map, onNotify };
  }

  async function chooseConvert(
    user: ReturnType<typeof userEvent.setup>,
    name: string,
  ): Promise<void> {
    await user.click(
      screen.getByRole('button', {
        name: messages.maps.card.actionsNamed(name),
      }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.maps.card.convert }),
    );
  }

  function convertDialog(name: string) {
    return screen.queryByRole('dialog', {
      name: messages.maps.convert.title(name),
    });
  }

  it('convierte un mapa v3, inserta el nuevo al principio y enfoca su tarjeta', async () => {
    const created = makeDetail({
      id: '01900000-0000-7000-8000-000000000013',
      name: 'Costa ilustrada',
    });
    const convert = vi.fn(async () => ({
      ok: true as const,
      data: { status: 'created' as const, map: created },
    }));
    const { user, map, onNotify } = prepareConvert(convert);

    await screen.findByText(map.name);
    await chooseConvert(user, map.name);

    const dialog = await screen.findByRole('dialog', {
      name: messages.maps.convert.title(map.name),
    });
    const name = within(dialog).getByLabelText(
      messages.maps.convert.nameLabel,
      { exact: false },
    );

    expect(name).toHaveValue(messages.maps.convert.defaultName(map.name));

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.maps.convert.submit,
      }),
    );

    await waitFor(() => {
      expect(convert).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: MAP_ID,
        name: messages.maps.convert.defaultName(map.name),
      });
    });
    expect(onNotify).toHaveBeenCalledWith(
      'success',
      messages.maps.convert.converted(created.name),
    );
    await waitFor(() => {
      expect(convertDialog(map.name)).not.toBeInTheDocument();
    });
    expect(
      screen
        .getAllByRole('heading', { level: 3 })
        .map((item) => item.textContent),
    ).toEqual([created.name, map.name]);
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: messages.maps.card.openNamed(created.name),
        }),
      ).toHaveFocus();
    });
  });

  it('avisa si el mapa ya es ilustrado y no abre el diálogo ni convierte', async () => {
    const detail = makeDetail({ document: createEmptyMapDocumentV4() });
    const convert = vi.fn();
    const { user, onNotify } = prepareConvert(convert, detail);

    await screen.findByText(detail.name);
    await chooseConvert(user, detail.name);

    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledWith(
        'info',
        messages.maps.convert.alreadyConverted(detail.name),
      );
    });
    expect(
      screen.queryByRole('dialog', {
        name: messages.maps.convert.title(detail.name),
      }),
    ).not.toBeInTheDocument();
    expect(convert).not.toHaveBeenCalled();
  });

  it('mantiene el diálogo abierto y la lista intacta si el nombre está ocupado', async () => {
    const convert = vi.fn(async () => ({
      ok: true as const,
      data: { status: 'name-taken' as const },
    }));
    const { user, map } = prepareConvert(convert);

    await screen.findByText(map.name);
    await chooseConvert(user, map.name);

    const dialog = await screen.findByRole('dialog', {
      name: messages.maps.convert.title(map.name),
    });

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.maps.convert.submit,
      }),
    );

    expect(
      await screen.findByText(messages.maps.form.nameTaken),
    ).toBeInTheDocument();
    expect(convertDialog(map.name)).toBeVisible();
    expect(
      within(dialog).getByLabelText(messages.maps.convert.nameLabel, {
        exact: false,
      }),
    ).toHaveFocus();
    expect(convert).toHaveBeenCalledTimes(1);
    expect(
      screen
        .getAllByRole('heading', { level: 3 })
        .map((item) => item.textContent),
    ).toEqual([map.name]);
  });

  it('cierra el diálogo y devuelve el foco si falla la conversión por IPC', async () => {
    const convert = vi.fn(async () => ({
      ok: false as const,
      error: { code: 'INTERNAL_ERROR' as const },
    }));
    const { user, map, onNotify } = prepareConvert(convert);

    await screen.findByText(map.name);
    await chooseConvert(user, map.name);

    const dialog = await screen.findByRole('dialog', {
      name: messages.maps.convert.title(map.name),
    });

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.maps.convert.submit,
      }),
    );

    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledWith(
        'error',
        messages.maps.convert.error,
      );
    });
    expect(convertDialog(map.name)).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole('heading', { level: 3 })
        .map((item) => item.textContent),
    ).toEqual([map.name]);
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: messages.maps.card.openNamed(map.name),
        }),
      ).toHaveFocus();
    });
  });

  it('cierra el diálogo y devuelve el foco si el documento origen no se puede convertir', async () => {
    const convert = vi.fn(async () => ({
      ok: true as const,
      data: { status: 'document-invalid' as const },
    }));
    const { user, map, onNotify } = prepareConvert(convert);

    await screen.findByText(map.name);
    await chooseConvert(user, map.name);

    const dialog = await screen.findByRole('dialog', {
      name: messages.maps.convert.title(map.name),
    });

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.maps.convert.submit,
      }),
    );

    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledWith(
        'error',
        messages.maps.convert.error,
      );
    });
    expect(convertDialog(map.name)).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole('heading', { level: 3 })
        .map((item) => item.textContent),
    ).toEqual([map.name]);
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: messages.maps.card.openNamed(map.name),
        }),
      ).toHaveFocus();
    });
  });

  it('cancelar la conversión cierra el diálogo y devuelve el foco a la tarjeta origen', async () => {
    const convert = vi.fn();
    const { user, map } = prepareConvert(convert);

    await screen.findByText(map.name);
    await chooseConvert(user, map.name);

    const dialog = await screen.findByRole('dialog', {
      name: messages.maps.convert.title(map.name),
    });

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.maps.convert.cancel,
      }),
    );

    await waitFor(() => {
      expect(convertDialog(map.name)).not.toBeInTheDocument();
    });
    expect(convert).not.toHaveBeenCalled();
    expect(
      screen
        .getAllByRole('heading', { level: 3 })
        .map((item) => item.textContent),
    ).toEqual([map.name]);
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: messages.maps.card.openNamed(map.name),
        }),
      ).toHaveFocus();
    });
  });

  it('no abre el diálogo si falla la lectura del mapa origen', async () => {
    const user = userEvent.setup();
    const map = makeSummary();
    const onNotify = vi.fn();
    const convert = vi.fn();

    window.worldCraft.maps.list = async () => ({
      ok: true,
      data: { items: [map], nextCursor: null, available: true },
    });
    window.worldCraft.maps.get = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: { code: 'INTERNAL_ERROR' } })
      .mockResolvedValueOnce({
        ok: true,
        data: makeDetail({ document: null }),
      });
    window.worldCraft.maps.convert = convert;

    renderPage({ onNotify });
    await screen.findByText(map.name);

    await chooseConvert(user, map.name);
    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledWith(
        'error',
        messages.maps.convert.error,
      );
    });
    expect(
      screen.queryByRole('dialog', {
        name: messages.maps.convert.title(map.name),
      }),
    ).not.toBeInTheDocument();

    await chooseConvert(user, map.name);
    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.queryByRole('dialog', {
        name: messages.maps.convert.title(map.name),
      }),
    ).not.toBeInTheDocument();
    expect(convert).not.toHaveBeenCalled();
  });
});
