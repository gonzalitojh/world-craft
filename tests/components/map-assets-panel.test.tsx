import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { MapAssetsPanel } from '@/renderer/components/maps/map-assets-panel';
import type { MapAssetsPanelProps } from '@/renderer/components/maps/map-assets-panel';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import type {
  MapAssetImportInput,
  MapAssetSummary,
  MapAssetUpdateInput,
  WorldCraftMapAssetsApi,
} from '@/shared/contracts/map-assets';
import { ipcErr, ipcOk } from '@/shared/contracts/result';

const COPY = messages.maps.raster.assets;
const WORLD_ID = 'world-1';
const BASE_TIME = 1_760_000_000_000;

beforeAll(() => {
  // jsdom no implementa los métodos modales del `<dialog>` nativo.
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

afterEach(() => {
  Reflect.deleteProperty(window, 'worldCraft');
});

function makeAsset(overrides: Partial<MapAssetSummary> = {}): MapAssetSummary {
  return {
    id: 'asset-1',
    worldId: WORLD_ID,
    name: 'Sello del faro',
    category: 'stamp',
    pivot: { x: 0.5, y: 0.5 },
    thumbnailAssetId: 'thumb-1',
    image: { width: 320, height: 240, mimeType: 'image/png', byteSize: 4_096 },
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

const STAMP = makeAsset({ id: 'asset-stamp', name: 'Sello del faro' });
const TEXTURE = makeAsset({
  id: 'asset-texture',
  name: 'Textura de costa',
  category: 'texture',
  thumbnailAssetId: 'thumb-texture',
});
const SYMBOL = makeAsset({
  id: 'asset-symbol',
  name: 'Símbolo del norte',
  category: 'symbol',
  thumbnailAssetId: 'thumb-symbol',
});
const CATALOG: readonly MapAssetSummary[] = [STAMP, TEXTURE, SYMBOL];

/** Instala la API de assets en `window.worldCraft` con respuestas válidas. */
function installMapAssetsApi(
  overrides: Partial<WorldCraftMapAssetsApi> = {},
): WorldCraftMapAssetsApi {
  const mapAssets: WorldCraftMapAssetsApi = {
    list: vi.fn(async () => ipcOk(CATALOG)),
    import: vi.fn(async (input: MapAssetImportInput) =>
      ipcOk({
        status: 'imported' as const,
        asset: makeAsset({
          id: `asset-imported-${input.category}`,
          name: `Importado de ${input.category}`,
          category: input.category,
        }),
      }),
    ),
    update: vi.fn(async (input: MapAssetUpdateInput) =>
      ipcOk({
        status: 'updated' as const,
        asset: makeAsset({
          id: input.id,
          name: input.name ?? STAMP.name,
          category: input.category ?? STAMP.category,
          pivot: input.pivot ?? STAMP.pivot,
        }),
      }),
    ),
    delete: vi.fn(async () => ipcOk({ status: 'deleted' as const })),
    ...overrides,
  };

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { mapAssets },
  });

  return mapAssets;
}

function panelElement(
  overrides: Partial<MapAssetsPanelProps> = {},
): ReactElement {
  return (
    <I18nProvider locale="es">
      <MapAssetsPanel
        worldId={WORLD_ID}
        selectedAssetId={null}
        onSelectAsset={vi.fn()}
        {...overrides}
      />
    </I18nProvider>
  );
}

function renderPanel(overrides: Partial<MapAssetsPanelProps> = {}) {
  return render(panelElement(overrides));
}

function panel(): HTMLElement {
  return screen.getByRole('complementary', { name: COPY.panelLabel });
}

function assetRow(assetId: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(
    `[data-asset-id="${assetId}"]`,
  );

  if (row === null) {
    throw new Error(`No está la fila del asset ${assetId}.`);
  }

  return row;
}

function assetEditor(assetId: string): HTMLElement {
  const editor = document.querySelector<HTMLElement>(
    `[data-asset-editor="${assetId}"]`,
  );

  if (editor === null) {
    throw new Error(`No está el editor del asset ${assetId}.`);
  }

  return editor;
}

async function awaitCatalog(): Promise<HTMLElement> {
  return screen.findByRole('list', { name: COPY.listLabel });
}

describe('panel de assets del editor raster', () => {
  it('lista los assets y filtra por categoría con contadores', async () => {
    const user = userEvent.setup();

    installMapAssetsApi();
    renderPanel();

    const list = await awaitCatalog();

    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText(COPY.count('3', '3'))).toBeInTheDocument();

    const all = screen.getByRole('button', {
      name: `${COPY.filters.all} (3)`,
    });
    const stamps = screen.getByRole('button', {
      name: `${COPY.categories.stamp} (1)`,
    });

    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(stamps).toHaveAttribute('aria-pressed', 'false');

    await user.click(stamps);

    expect(stamps).toHaveAttribute('aria-pressed', 'true');
    expect(all).toHaveAttribute('aria-pressed', 'false');
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list).getByText(STAMP.name)).toBeInTheDocument();
    expect(screen.getByText(COPY.count('1', '3'))).toBeInTheDocument();

    await user.click(all);

    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(stamps).toHaveAttribute('aria-pressed', 'false');
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
  });

  it('selecciona un asset y el segundo clic lo deselecciona', async () => {
    const user = userEvent.setup();
    const onSelectAsset = vi.fn();

    installMapAssetsApi();

    const { rerender } = renderPanel({ onSelectAsset });

    await awaitCatalog();

    await user.click(
      screen.getByRole('button', { name: COPY.selectNamed(STAMP.name) }),
    );
    expect(onSelectAsset).toHaveBeenCalledWith(STAMP);

    // El padre refleja la selección; el panel vuelve a ofrecer el quitado.
    rerender(panelElement({ onSelectAsset, selectedAssetId: STAMP.id }));

    const deselect = screen.getByRole('button', {
      name: COPY.deselectNamed(STAMP.name),
    });

    expect(deselect).toHaveAttribute('aria-pressed', 'true');
    await user.click(deselect);
    expect(onSelectAsset).toHaveBeenLastCalledWith(null);
  });

  it('importa en la categoría activa, relista y selecciona el importado', async () => {
    const user = userEvent.setup();
    const imported = makeAsset({
      id: 'asset-imported',
      name: 'Sello importado',
      thumbnailAssetId: 'thumb-imported',
    });
    const mapAssets = installMapAssetsApi({
      import: vi.fn(async () =>
        ipcOk({ status: 'imported' as const, asset: imported }),
      ),
    });
    const onSelectAsset = vi.fn();

    renderPanel({ onSelectAsset });
    await awaitCatalog();
    await user.click(
      screen.getByRole('button', { name: `${COPY.categories.stamp} (1)` }),
    );
    await user.click(screen.getByRole('button', { name: COPY.import }));

    await waitFor(() => {
      expect(mapAssets.import).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        category: 'stamp',
      });
    });
    await waitFor(() => {
      expect(mapAssets.list).toHaveBeenCalledTimes(2);
    });
    expect(onSelectAsset).toHaveBeenCalledWith(imported);
    await waitFor(() => {
      expect(
        screen.getByText(COPY.announcedImported(imported.name)),
      ).toBeInTheDocument();
    });
  });

  it('cancelar la importación no relista ni selecciona', async () => {
    const user = userEvent.setup();
    const mapAssets = installMapAssetsApi({
      import: vi.fn(async () => ipcOk({ status: 'cancelled' as const })),
    });
    const onSelectAsset = vi.fn();

    renderPanel({ onSelectAsset });
    await awaitCatalog();
    await user.click(
      screen.getByRole('button', { name: `${COPY.categories.stamp} (1)` }),
    );
    await user.click(screen.getByRole('button', { name: COPY.import }));

    // El botón recupera su nombre cuando la promesa de importación termina.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: COPY.import })).toBeEnabled();
    });
    expect(mapAssets.import).toHaveBeenCalledTimes(1);
    expect(mapAssets.list).toHaveBeenCalledTimes(1);
    expect(onSelectAsset).not.toHaveBeenCalled();
  });

  it('un error de importación muestra una alerta', async () => {
    const user = userEvent.setup();

    installMapAssetsApi({
      import: vi.fn(async () => ipcErr('INTERNAL_ERROR')),
    });
    renderPanel();
    await awaitCatalog();
    await user.click(
      screen.getByRole('button', { name: `${COPY.categories.stamp} (1)` }),
    );
    await user.click(screen.getByRole('button', { name: COPY.import }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      COPY.importError,
    );
  });

  it('con el filtro «Todas» importar está deshabilitado y se explica', async () => {
    installMapAssetsApi();
    renderPanel();
    await awaitCatalog();

    const importButton = screen.getByRole('button', { name: COPY.import });

    expect(importButton).toBeDisabled();
    expect(importButton).toHaveAccessibleDescription(COPY.importHint);
    expect(screen.getByText(COPY.importHint)).toBeInTheDocument();
  });

  it('mover el anclaje actualiza la vista previa y persiste una vez', async () => {
    const updated = makeAsset({
      id: STAMP.id,
      name: 'Sello anclado',
      pivot: { x: 0.25, y: 0.5 },
    });
    const mapAssets = installMapAssetsApi({
      update: vi.fn(async () =>
        ipcOk({ status: 'updated' as const, asset: updated }),
      ),
    });
    const onSelectAsset = vi.fn();

    renderPanel({ selectedAssetId: STAMP.id, onSelectAsset });
    await awaitCatalog();

    const editor = assetEditor(STAMP.id);
    const xRange = within(editor).getByRole('slider', {
      name: COPY.pivotXLabel,
    });

    fireEvent.change(xRange, { target: { value: '0.25' } });

    const marker = editor.querySelector('[data-pivot-marker]');

    expect(marker).toHaveStyle({ left: '25%', top: '50%' });
    expect(editor.querySelector('img')).toHaveStyle({
      objectPosition: '25% 50%',
    });
    expect(mapAssets.update).not.toHaveBeenCalled();

    fireEvent.pointerUp(xRange);
    // React puede entregar el blur del gesto como `focusout`; ambos llegan
    // seguidos y la firma del anclaje debe evitar el segundo envío.
    fireEvent.blur(xRange);
    fireEvent.focusOut(xRange);

    expect(mapAssets.update).toHaveBeenCalledTimes(1);
    expect(mapAssets.update).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      id: STAMP.id,
      pivot: { x: 0.25, y: 0.5 },
    });
    await waitFor(() => {
      expect(onSelectAsset).toHaveBeenLastCalledWith(updated);
    });
    expect(await screen.findByText(updated.name)).toBeInTheDocument();
  });

  it('Enter confirma el nombre recortado', async () => {
    const user = userEvent.setup();
    const renamed = makeAsset({ id: STAMP.id, name: 'Faro norte' });
    const mapAssets = installMapAssetsApi({
      update: vi.fn(async () =>
        ipcOk({ status: 'updated' as const, asset: renamed }),
      ),
    });

    renderPanel({ selectedAssetId: STAMP.id });
    await awaitCatalog();

    const input = screen.getByRole('textbox', { name: COPY.nameLabel });

    await user.clear(input);
    await user.type(input, '  Faro norte  ');
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(mapAssets.update).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: STAMP.id,
        name: 'Faro norte',
      });
    });
  });

  it('un nombre vacío muestra un error y no guarda', async () => {
    const user = userEvent.setup();
    const mapAssets = installMapAssetsApi();

    renderPanel({ selectedAssetId: STAMP.id });
    await awaitCatalog();

    const input = screen.getByRole('textbox', { name: COPY.nameLabel });

    await user.clear(input);
    await user.keyboard('{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      COPY.nameRequired,
    );
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(mapAssets.update).not.toHaveBeenCalled();
  });

  it('cambiar la categoría en el selector la persiste', async () => {
    const user = userEvent.setup();
    const retyped = makeAsset({ id: STAMP.id, category: 'texture' });
    const mapAssets = installMapAssetsApi({
      update: vi.fn(async () =>
        ipcOk({ status: 'updated' as const, asset: retyped }),
      ),
    });

    renderPanel({ selectedAssetId: STAMP.id });
    await awaitCatalog();

    await user.selectOptions(
      screen.getByRole('combobox', { name: COPY.categoryLabel }),
      'texture',
    );

    expect(mapAssets.update).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      id: STAMP.id,
      category: 'texture',
    });
  });

  it('borrar pide confirmación y elimina el asset elegido', async () => {
    const user = userEvent.setup();
    const mapAssets = installMapAssetsApi();
    const onSelectAsset = vi.fn();

    renderPanel({ selectedAssetId: STAMP.id, onSelectAsset });
    await awaitCatalog();

    await user.click(
      screen.getByRole('button', { name: COPY.deleteNamed(STAMP.name) }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: COPY.deleteTitle(STAMP.name),
    });

    await user.click(
      within(dialog).getByRole('button', { name: COPY.deleteCancel }),
    );
    expect(mapAssets.delete).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('dialog', { name: COPY.deleteTitle(STAMP.name) }),
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: COPY.deleteNamed(STAMP.name) }),
    );

    const confirm = await screen.findByRole('dialog', {
      name: COPY.deleteTitle(STAMP.name),
    });

    await user.click(
      within(confirm).getByRole('button', { name: COPY.deleteSubmit }),
    );

    await waitFor(() => {
      expect(mapAssets.delete).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: STAMP.id,
      });
    });
    await waitFor(() => {
      expect(
        document.querySelector(`[data-asset-id="${STAMP.id}"]`),
      ).toBeNull();
    });
    expect(onSelectAsset).toHaveBeenCalledWith(null);
  });

  it('sin miniatura o con la imagen rota usa un marcador estable', async () => {
    const user = userEvent.setup();
    const plain = makeAsset({
      id: 'asset-plain',
      name: 'Sin miniatura',
      thumbnailAssetId: null,
    });
    const broken = makeAsset({
      id: 'asset-broken',
      name: 'Miniatura rota',
      category: 'texture',
      thumbnailAssetId: 'thumb-broken',
    });

    installMapAssetsApi({
      list: vi.fn(async () => ipcOk([plain, broken])),
    });
    renderPanel();
    await awaitCatalog();

    const plainRow = assetRow(plain.id);

    expect(plainRow.querySelector('[data-asset-fallback]')).not.toBeNull();
    expect(plainRow.querySelector('img')).toBeNull();

    const brokenImage = assetRow(broken.id).querySelector('img');

    if (brokenImage === null) {
      throw new Error('Falta la miniatura del asset roto.');
    }

    expect(brokenImage).toHaveAttribute('src', 'wc-asset://thumb/thumb-broken');

    // jsdom no carga imágenes: el fallo se simula con el evento `error`.
    fireEvent.error(brokenImage);

    expect(assetRow(broken.id).querySelector('img')).toBeNull();
    expect(
      assetRow(broken.id).querySelector('[data-asset-fallback]'),
    ).not.toBeNull();

    await user.click(
      screen.getByRole('button', { name: `${COPY.categories.stamp} (1)` }),
    );
    await user.click(
      screen.getByRole('button', { name: `${COPY.filters.all} (2)` }),
    );

    // El ID fallido se recuerda: cambiar de filtro no reintenta la imagen.
    expect(assetRow(broken.id).querySelector('img')).toBeNull();
    expect(
      assetRow(broken.id).querySelector('[data-asset-fallback]'),
    ).not.toBeNull();
  });

  it('sin API de assets muestra el aviso sin alerta', () => {
    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {},
    });

    renderPanel();

    expect(screen.getByText(COPY.unavailable)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(panel()).toHaveAttribute('data-assets-state', 'unavailable');
  });

  it('un listado fallido ofrece reintentar', async () => {
    const user = userEvent.setup();
    let attempt = 0;
    const mapAssets = installMapAssetsApi({
      list: vi.fn(async () => {
        attempt += 1;

        return attempt === 1 ? ipcErr('INTERNAL_ERROR') : ipcOk(CATALOG);
      }),
    });

    renderPanel();

    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.loadError);
    expect(panel()).toHaveAttribute('data-assets-state', 'error');

    await user.click(screen.getByRole('button', { name: COPY.retry }));

    const list = await awaitCatalog();

    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(mapAssets.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('una lista vacía muestra el estado vacío', async () => {
    installMapAssetsApi({
      list: vi.fn(async () => ipcOk<readonly MapAssetSummary[]>([])),
    });

    renderPanel();

    expect(await screen.findByText(COPY.empty)).toBeInTheDocument();
    expect(panel()).toHaveAttribute('data-assets-state', 'ready');
  });

  it('embebido en un cajón, la cabecera lo cierra sin plegar por dentro', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    installMapAssetsApi();
    renderPanel({ onClose });
    await awaitCatalog();

    const close = screen.getByRole('button', { name: COPY.collapse });

    expect(close).toHaveAttribute('data-assets-action', 'close');
    expect(panel()).toHaveAttribute('data-assets-embedded', 'true');
    expect(panel()).toHaveAttribute('data-assets-open', 'true');

    await user.click(close);

    expect(onClose).toHaveBeenCalledTimes(1);
    // El panel no se pliega por dentro: su desmontaje lo decide el cajón.
    expect(
      screen.getByRole('button', { name: COPY.import }),
    ).toBeInTheDocument();
    expect(panel()).toHaveAttribute('data-assets-open', 'true');
  });

  it('plegar la biblioteca oculta el cuerpo y desplegarla lo restaura', async () => {
    const user = userEvent.setup();

    installMapAssetsApi();
    renderPanel();
    await awaitCatalog();

    const toggle = screen.getByRole('button', { name: COPY.collapse });

    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggle);

    expect(screen.getByRole('button', { name: COPY.expand })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('button', { name: COPY.import })).toBeNull();
    expect(panel()).toHaveAttribute('data-assets-open', 'false');

    await user.click(screen.getByRole('button', { name: COPY.expand }));

    expect(
      screen.getByRole('button', { name: COPY.import }),
    ).toBeInTheDocument();
    expect(panel()).toHaveAttribute('data-assets-open', 'true');
  });
});
