import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps, ReactElement } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { WorldCard } from '@/renderer/components/worlds/world-card';
import { WorldDuplicateDialog } from '@/renderer/components/worlds/world-duplicate-dialog';
import { WorldFormDialog } from '@/renderer/components/worlds/world-form-dialog';
import { WorldPage } from '@/renderer/pages/world-page';
import { WorldsPage } from '@/renderer/pages/worlds-page';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import type { WorldCraftApi } from '@/shared/contracts/world-craft-api';
import { plainTextToRichTextDocument } from '@/shared/entities/description';
import type {
  WorldActivityEntry,
  WorldDetail,
  WorldSummary,
} from '@/shared/contracts/worlds';

const BASE_TIME = 1_760_000_000_000;

beforeAll(() => {
  // jsdom no implementa el modo modal de <dialog>; se sustituye por una
  // implementación mínima que refleja `open` para que el diálogo se monte.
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

function makeWorld(overrides: Partial<WorldDetail> = {}): WorldDetail {
  return {
    id: '01900000-0000-7000-8000-000000000001',
    name: 'Las Mareas Grises',
    slug: 'las-mareas-grises',
    summary: 'Una historia de mareas y cartógrafos.',
    description: plainTextToRichTextDocument('Descripción del mundo.'),
    genres: ['Fantasía', 'Aventura'],
    language: 'es',
    status: 'active',
    coverAssetId: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME + 86_400_000,
    archivedAt: null,
    ...overrides,
  };
}

function makeActivity(
  world: WorldSummary,
  action: WorldActivityEntry['action'],
  id = '01900000-0000-7000-8000-000000000099',
): WorldActivityEntry {
  return {
    id,
    worldId: world.id,
    worldName: world.name,
    action,
    entityType: 'world',
    entityId: world.id,
    createdAt: BASE_TIME + 1_000,
  };
}

const noop = (): void => {};

const baseActions = {
  onOpen: noop,
  onEdit: noop,
  onDuplicate: noop,
  onArchiveToggle: noop,
  onDelete: noop,
};

describe('tarjeta de mundo', () => {
  it('abre desde el título y guarda el resto en el menú', async () => {
    const user = userEvent.setup();
    const world = makeWorld();
    const actions = {
      onOpen: vi.fn(),
      onEdit: vi.fn(),
      onDuplicate: vi.fn(),
      onArchiveToggle: vi.fn(),
      onDelete: vi.fn(),
    };

    renderWithI18n(
      <WorldCard world={world} actions={actions} now={BASE_TIME} />,
    );

    expect(
      screen.getByRole('heading', { level: 3, name: world.name }),
    ).toBeInTheDocument();
    expect(screen.getByText(world.summary ?? '')).toBeInTheDocument();
    expect(screen.getByText('Fantasía')).toBeInTheDocument();

    // La apertura vive en el botón estirado del título; el menú agrupa el resto.
    const open = screen.getByRole('button', {
      name: messages.worlds.card.openNamed(world.name),
    });
    expect(open).toHaveTextContent(world.name);
    expect(
      within(screen.getByRole('heading', { level: 3 })).getByRole('button', {
        name: messages.worlds.card.openNamed(world.name),
      }),
    ).toBe(open);
    expect(
      screen.getByRole('button', {
        name: messages.worlds.card.actionsNamed(world.name),
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: messages.worlds.card.delete }),
    ).not.toBeInTheDocument();

    fireEvent.click(open);
    expect(actions.onOpen).toHaveBeenCalledWith(world);

    await user.click(
      screen.getByRole('button', {
        name: messages.worlds.card.actionsNamed(world.name),
      }),
    );

    // Abrir el menú no dispara la apertura del mundo.
    expect(actions.onOpen).toHaveBeenCalledTimes(1);

    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent),
    ).toEqual([
      messages.worlds.card.edit,
      messages.worlds.card.duplicate,
      messages.worlds.card.archive,
      messages.worlds.card.delete,
    ]);

    await user.click(
      screen.getByRole('menuitem', { name: messages.worlds.card.duplicate }),
    );
    expect(actions.onDuplicate).toHaveBeenCalledWith(world);
    expect(actions.onOpen).toHaveBeenCalledTimes(1);
  });

  it('recorre el menú con teclado y devuelve el foco al cerrar', async () => {
    const user = userEvent.setup();
    const world = makeWorld();
    const actions = {
      onOpen: noop,
      onEdit: vi.fn(),
      onDuplicate: noop,
      onArchiveToggle: noop,
      onDelete: noop,
    };

    renderWithI18n(<WorldCard world={world} actions={actions} />);

    const trigger = screen.getByRole('button', {
      name: messages.worlds.card.actionsNamed(world.name),
    });

    trigger.focus();
    await user.keyboard('{ArrowDown}');

    expect(
      screen.getByRole('menuitem', { name: messages.worlds.card.edit }),
    ).toHaveFocus();

    await user.keyboard('{End}');
    expect(
      screen.getByRole('menuitem', { name: messages.worlds.card.delete }),
    ).toHaveFocus();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('no muestra insignia de estado en un mundo activo', () => {
    const world = makeWorld();

    renderWithI18n(<WorldCard world={world} actions={baseActions} />);

    expect(
      screen.queryByText(messages.worlds.status.active),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('.wc-world-card__heading .wc-badge'),
    ).toBeNull();
  });

  it('cambia Archivar por Restaurar en un mundo archivado', async () => {
    const user = userEvent.setup();
    const world = makeWorld({
      name: 'Mundo guardado',
      status: 'archived',
      archivedAt: BASE_TIME,
    });
    const actions = {
      onOpen: noop,
      onEdit: noop,
      onDuplicate: noop,
      onArchiveToggle: vi.fn(),
      onDelete: noop,
    };

    renderWithI18n(<WorldCard world={world} actions={actions} />);

    expect(screen.getByText(messages.worlds.status.archived)).toHaveClass(
      'wc-badge--neutral',
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.worlds.card.actionsNamed(world.name),
      }),
    );

    await user.click(
      screen.getByRole('menuitem', { name: messages.worlds.card.restore }),
    );

    expect(actions.onArchiveToggle).toHaveBeenCalledWith(world);
  });

  it('dibuja una marca procedural determinista cuando no hay portada', () => {
    const world = makeWorld({ coverAssetId: null });

    renderWithI18n(<WorldCard world={world} actions={baseActions} />);

    const mark = document.querySelector('.wc-world-mark');
    expect(mark).not.toBeNull();
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveAttribute('data-motif');
    expect(mark).toHaveAttribute('data-tone');

    // Nunca la inicial gigante como sustituto de portada.
    expect(mark?.textContent).toBe('');
  });

  it('usa la miniatura de la portada cuando existe', () => {
    const world = makeWorld({ coverAssetId: 'asset-1' });

    renderWithI18n(<WorldCard world={world} actions={baseActions} />);

    const image = document.querySelector('.wc-world-mark__image');
    expect(image).toHaveAttribute('alt', '');
    expect(image?.getAttribute('src')).toContain('wc-asset://thumb/asset-1');
  });

  it('pinta la fecha relativa en un time con fecha completa accesible', () => {
    const world = makeWorld();
    const now = world.updatedAt + 5 * 60_000;

    renderWithI18n(<WorldCard world={world} actions={baseActions} now={now} />);

    const time = screen.getByText(
      messages.worlds.card.relativeUpdated('hace 5 minutos'),
    );

    expect(time.tagName).toBe('TIME');
    expect(time).toHaveAttribute(
      'dateTime',
      new Date(world.updatedAt).toISOString(),
    );
    expect(time).toHaveAttribute('title');
  });
});

describe('formulario de mundo', () => {
  it('valida el nombre obligatorio y no envía', () => {
    const onSubmit = vi.fn(async () => true);

    renderWithI18n(
      <WorldFormDialog
        open
        mode="create"
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: messages.worlds.form.submitCreate }),
    );

    expect(
      screen.getByText(messages.worlds.form.nameRequired),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('envía los campos normalizados al crear', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => true);

    renderWithI18n(
      <WorldFormDialog
        open
        mode="create"
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    await user.type(
      screen.getByLabelText(messages.worlds.form.nameLabel, { exact: false }),
      'Las Mareas Grises',
    );
    await user.type(
      screen.getByLabelText(messages.worlds.form.summaryLabel),
      'Una historia de mareas',
    );
    await user.type(
      screen.getByLabelText(messages.worlds.form.genresLabel),
      'Fantasía, Aventura',
    );

    fireEvent.click(
      screen.getByRole('button', { name: messages.worlds.form.submitCreate }),
    );

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Las Mareas Grises',
        slug: undefined,
        summary: 'Una historia de mareas',
        description: null,
        genres: ['Fantasía', 'Aventura'],
        language: 'es',
      });
    });
  });

  it('rechaza más de ocho géneros', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => true);

    renderWithI18n(
      <WorldFormDialog
        open
        mode="create"
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    await user.type(
      screen.getByLabelText(messages.worlds.form.nameLabel, { exact: false }),
      'Géneros',
    );
    await user.type(
      screen.getByLabelText(messages.worlds.form.genresLabel),
      'a, b, c, d, e, f, g, h, i',
    );

    fireEvent.click(
      screen.getByRole('button', { name: messages.worlds.form.submitCreate }),
    );

    expect(
      screen.getByText(messages.worlds.form.genresInvalid),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('precarga los datos en modo edición y envía el id', async () => {
    const world = makeWorld();
    const onSubmit = vi.fn(async () => true);

    renderWithI18n(
      <WorldFormDialog
        open
        mode="edit"
        world={world}
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    expect(
      screen.getByLabelText(messages.worlds.form.nameLabel, { exact: false }),
    ).toHaveValue(world.name);
    expect(screen.getByLabelText(messages.worlds.form.slugLabel)).toHaveValue(
      world.slug,
    );

    fireEvent.click(
      screen.getByRole('button', { name: messages.worlds.form.submitEdit }),
    );

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ id: world.id, name: world.name }),
      );
    });
  });

  it('en creación explica la portada sin controles enfocables', () => {
    renderWithI18n(
      <WorldFormDialog
        open
        mode="create"
        pending={false}
        onClose={noop}
        onSubmit={vi.fn(async () => true)}
      />,
    );

    expect(
      screen.getByRole('group', { name: messages.worlds.cover.label }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.worlds.cover.createHint),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: messages.worlds.cover.choose }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: messages.worlds.cover.change }),
    ).toBeNull();
  });

  it('en edición elige la portada, la previsualiza y la guarda con el mundo', async () => {
    const user = userEvent.setup();
    const world = makeWorld();
    const onSubmit = vi.fn(async () => true);
    const onClose = vi.fn();
    const asset = {
      id: 'asset-1',
      worldId: world.id,
      width: 320,
      height: 320,
      alt: null,
      createdAt: BASE_TIME,
    };

    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        assets: { list: vi.fn(async () => ({ ok: true, data: [asset] })) },
        entities: { list: vi.fn(async () => ({ ok: true, data: [] })) },
      } as unknown as WorldCraftApi,
    });

    renderWithI18n(
      <WorldFormDialog
        open
        mode="edit"
        world={world}
        pending={false}
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );

    await user.click(
      screen.getByRole('button', { name: messages.worlds.cover.choose }),
    );

    const picker = screen.getByRole('dialog', {
      name: messages.components.assetPicker.title,
    });
    const option = await screen.findByRole('button', {
      name: messages.components.assetPicker.option(1),
    });

    await user.click(option);
    // Cierre nativo del selector anidado que React replica hacia el padre.
    fireEvent(picker, new Event('close'));

    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByRole('dialog', {
        name: messages.worlds.form.editTitle(world.name),
      }),
    ).toBeVisible();
    expect(
      screen.queryByRole('dialog', {
        name: messages.components.assetPicker.title,
      }),
    ).toBeNull();
    expect(
      document.querySelector('.wc-world-cover-field__preview img'),
    ).toHaveAttribute('src', `wc-asset://thumb/${asset.id}`);
    expect(
      screen.getByRole('button', { name: messages.worlds.cover.change }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: messages.worlds.form.submitEdit }),
    );

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ id: world.id, coverAssetId: asset.id }),
      );
    });
  });

  it('cancelar no envía la portada elegida', async () => {
    const user = userEvent.setup();
    const world = makeWorld();
    const onSubmit = vi.fn(async () => true);
    const onClose = vi.fn();

    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        assets: {
          list: vi.fn(async () => ({
            ok: true,
            data: [
              {
                id: 'asset-1',
                worldId: world.id,
                width: 320,
                height: 320,
                alt: null,
                createdAt: BASE_TIME,
              },
            ],
          })),
        },
        entities: { list: vi.fn(async () => ({ ok: true, data: [] })) },
      } as unknown as WorldCraftApi,
    });

    renderWithI18n(
      <WorldFormDialog
        open
        mode="edit"
        world={world}
        pending={false}
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );

    await user.click(
      screen.getByRole('button', { name: messages.worlds.cover.choose }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: messages.components.assetPicker.option(1),
      }),
    );
    await user.click(
      screen.getByRole('button', { name: messages.worlds.form.cancel }),
    );

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('quitar la portada en edición se previsualiza y se envía como null', async () => {
    const user = userEvent.setup();
    const world = makeWorld({ coverAssetId: 'asset-1' });
    const onSubmit = vi.fn(async () => true);

    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        assets: { list: vi.fn(async () => ({ ok: true, data: [] })) },
        entities: { list: vi.fn(async () => ({ ok: true, data: [] })) },
      } as unknown as WorldCraftApi,
    });

    renderWithI18n(
      <WorldFormDialog
        open
        mode="edit"
        world={world}
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    expect(
      document.querySelector('.wc-world-cover-field__preview img'),
    ).toHaveAttribute('src', 'wc-asset://thumb/asset-1');

    await user.click(
      screen.getByRole('button', { name: messages.worlds.cover.remove }),
    );

    expect(
      document.querySelector('.wc-world-cover-field__preview img'),
    ).toBeNull();
    expect(screen.getByText(messages.worlds.cover.empty)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: messages.worlds.cover.choose }),
    ).toHaveFocus();

    await user.click(
      screen.getByRole('button', { name: messages.worlds.form.submitEdit }),
    );

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ id: world.id, coverAssetId: null }),
      );
    });
  });

  it('Escape en el selector mantiene abierto el formulario y devuelve el foco', async () => {
    const user = userEvent.setup();
    const world = makeWorld({ coverAssetId: 'asset-1' });
    const onClose = vi.fn();

    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        assets: {
          list: vi.fn(async () => ({
            ok: true,
            data: [
              {
                id: 'asset-1',
                worldId: world.id,
                width: 320,
                height: 320,
                alt: null,
                createdAt: BASE_TIME,
              },
            ],
          })),
        },
        entities: { list: vi.fn(async () => ({ ok: true, data: [] })) },
      } as unknown as WorldCraftApi,
    });

    renderWithI18n(
      <WorldFormDialog
        open
        mode="edit"
        world={world}
        pending={false}
        onClose={onClose}
        onSubmit={vi.fn(async () => true)}
      />,
    );

    const change = screen.getByRole('button', {
      name: messages.worlds.cover.change,
    });

    await user.click(change);

    const picker = screen.getByRole('dialog', {
      name: messages.components.assetPicker.title,
    });

    fireEvent.keyDown(picker, { key: 'Escape' });
    fireEvent(picker, new Event('close'));

    expect(
      screen.getByRole('dialog', {
        name: messages.worlds.form.editTitle(world.name),
      }),
    ).toBeVisible();
    expect(
      screen.queryByRole('dialog', {
        name: messages.components.assetPicker.title,
      }),
    ).toBeNull();
    expect(change).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('quitar desde el selector mantiene abierto el formulario y guarda null', async () => {
    const user = userEvent.setup();
    const world = makeWorld({ coverAssetId: 'asset-1' });
    const onSubmit = vi.fn(async () => true);

    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        assets: {
          list: vi.fn(async () => ({
            ok: true,
            data: [
              {
                id: 'asset-1',
                worldId: world.id,
                width: 320,
                height: 320,
                alt: null,
                createdAt: BASE_TIME,
              },
            ],
          })),
        },
        entities: { list: vi.fn(async () => ({ ok: true, data: [] })) },
      } as unknown as WorldCraftApi,
    });

    renderWithI18n(
      <WorldFormDialog
        open
        mode="edit"
        world={world}
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    await user.click(
      screen.getByRole('button', { name: messages.worlds.cover.change }),
    );

    const picker = screen.getByRole('dialog', {
      name: messages.components.assetPicker.title,
    });

    await user.click(
      within(picker).getByRole('button', {
        name: messages.components.assetPicker.clear,
      }),
    );
    fireEvent(picker, new Event('close'));

    expect(
      screen.getByRole('dialog', {
        name: messages.worlds.form.editTitle(world.name),
      }),
    ).toBeVisible();
    expect(
      document.querySelector('.wc-world-cover-field__preview img'),
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: messages.worlds.form.submitEdit }),
    );

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ id: world.id, coverAssetId: null }),
      );
    });
  });
});

describe('diálogo de duplicado', () => {
  it('propone un nombre nuevo y lo envía', async () => {
    const world = makeWorld();
    const onSubmit = vi.fn(async () => true);

    renderWithI18n(
      <WorldDuplicateDialog
        open
        world={world}
        pending={false}
        onClose={noop}
        onSubmit={onSubmit}
      />,
    );

    expect(
      screen.getByText(messages.worlds.duplicate.body(world.name)),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(messages.worlds.duplicate.nameLabel, {
        exact: false,
      }),
    ).toHaveValue(messages.worlds.duplicate.defaultName(world.name));

    fireEvent.click(
      screen.getByRole('button', { name: messages.worlds.duplicate.submit }),
    );

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        messages.worlds.duplicate.defaultName(world.name),
      );
    });
  });
});

describe('página de mundo', () => {
  function pageElement(
    overrides: Partial<ComponentProps<typeof WorldPage>> = {},
  ) {
    const world = makeWorld();

    return (
      <WorldPage
        world={world}
        state="ready"
        activity={[makeActivity(world, 'world.created')]}
        activityState="ready"
        onBack={noop}
        onRetry={noop}
        onRetryActivity={noop}
        onOpenEntity={noop}
        onEdit={noop}
        onChangeCover={noop}
        {...overrides}
      />
    );
  }

  function renderPage(
    overrides: Partial<ComponentProps<typeof WorldPage>> = {},
  ) {
    return renderWithI18n(pageElement(overrides));
  }

  it('no muestra insignia de estado ni hueco extra en un mundo activo', () => {
    renderPage();

    expect(
      screen.queryByText(messages.worlds.status.active),
    ).not.toBeInTheDocument();
    // Sin insignia no se pinta el contenedor que añadiría un hueco vertical.
    expect(document.querySelector('.wc-world-header__meta')).toBeNull();
  });

  it('muestra una sola insignia neutra en un mundo archivado', () => {
    renderPage({
      world: makeWorld({ status: 'archived', archivedAt: BASE_TIME }),
    });

    const badges = screen.getAllByText(messages.worlds.status.archived);

    expect(badges).toHaveLength(1);
    expect(badges[0]).toHaveClass('wc-badge--neutral');
  });

  it('no muestra la navegación modular interna del mundo', () => {
    renderPage();

    // Fichas y Mapas se abren desde la barra lateral, no desde la página.
    expect(
      screen.queryByRole('navigation', {
        name: messages.shell.worldNav.label,
      }),
    ).toBeNull();
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: messages.worlds.detail.summaryTitle,
      }),
    ).toBeVisible();
  });

  it('no repite el nombre ni las acciones secundarias de la barra superior', () => {
    const world = makeWorld();

    renderPage({ world });

    // El único título con el nombre es el h1 de la barra, fuera de la página.
    expect(
      screen.queryByRole('heading', { level: 2, name: world.name }),
    ).toBeNull();

    // Duplicar, archivar y eliminar viven solo en el menú «⋯» de la barra
    // superior. Editar es la excepción deliberada (#287): se ofrece también en
    // el Resumen, en contexto, y lo cubre el test siguiente.
    for (const action of [
      messages.worlds.card.duplicate,
      messages.worlds.card.archive,
      messages.worlds.card.delete,
    ]) {
      expect(screen.queryByRole('button', { name: action })).toBeNull();
    }

    // Marca decorativa procedural en lugar de la inicial gigante.
    const mark = document.querySelector('.wc-world-header .wc-world-mark');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveAttribute('data-motif');
    expect(mark).toHaveAttribute('data-tone');
    expect(mark?.textContent).toBe('');
    expect(document.querySelector('.wc-world-hero__initial')).toBeNull();
  });

  it('ofrece Editar en el Resumen, enfocable y activable por teclado', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();

    renderPage({ onEdit });

    const edit = screen.getByRole('button', {
      name: messages.worlds.card.edit,
    });

    // El botón vive en la cabecera de la sección Resumen, junto a su título.
    expect(edit.closest('.wc-section-heading')).not.toBeNull();
    expect(
      within(edit.closest('.wc-section-heading') as HTMLElement).getByRole(
        'heading',
        { level: 2, name: messages.worlds.detail.summaryTitle },
      ),
    ).toBeInTheDocument();

    edit.focus();
    expect(edit).toHaveFocus();

    await user.keyboard('{Enter}');

    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('invoca la edición al pulsar el botón Editar del Resumen', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();

    renderPage({ onEdit });

    await user.click(
      screen.getByRole('button', { name: messages.worlds.card.edit }),
    );

    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('ofrece Editar también en un mundo archivado', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();

    renderPage({
      world: makeWorld({ status: 'archived', archivedAt: BASE_TIME }),
      onEdit,
    });

    await user.click(
      screen.getByRole('button', { name: messages.worlds.card.edit }),
    );

    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('encuadra la portada en un hero con la acción sobre la imagen', () => {
    renderPage();

    const hero = document.querySelector('.wc-world-hero');

    expect(hero).not.toBeNull();
    expect(hero?.querySelector('.wc-world-mark')).not.toBeNull();
    expect(hero?.querySelector('.wc-world-hero__action')).toHaveTextContent(
      messages.worlds.cover.choose,
    );
  });

  it('no muestra Volver en la cabecera normal', () => {
    renderPage();

    expect(
      screen.queryByRole('button', { name: messages.worlds.detail.back }),
    ).toBeNull();
  });

  it('jerarquiza Resumen y Actividad con los datos del mundo', () => {
    const world = makeWorld();

    renderPage({ world });

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: messages.worlds.detail.summaryTitle,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: messages.worlds.detail.activityTitle,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', {
        level: 3,
        name: messages.worlds.detail.metadataTitle,
      }),
    ).toBeVisible();

    // Descripción y datos del mundo: solo la última modificación.
    expect(screen.getByText('Descripción del mundo.')).toBeInTheDocument();
    expect(screen.queryByText(world.slug)).toBeNull();
    expect(screen.getAllByRole('term')).toHaveLength(1);
    expect(screen.getAllByRole('definition')).toHaveLength(1);

    // El mundo de prueba está completo: la preparación no se renderiza.
    expect(
      screen.queryByRole('heading', {
        level: 2,
        name: messages.worlds.detail.progressTitle,
      }),
    ).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();

    // Modificación como dato principal y creación como nota discreta.
    expect(document.querySelector('.wc-world-meta time')).toHaveAttribute(
      'dateTime',
      new Date(world.updatedAt).toISOString(),
    );
    const createdNote = document.querySelector('.wc-world-created-note');
    expect(createdNote).toHaveTextContent(messages.worlds.detail.meta.created);
    expect(createdNote?.querySelector('time')).toHaveAttribute(
      'dateTime',
      new Date(world.createdAt).toISOString(),
    );

    // La actividad queda plegada: el encabezado es visible y el dato montado.
    expect(
      screen.getByText(messages.worlds.activity.actions.created),
    ).not.toBeVisible();
  });

  it('pliega la actividad al abrir el mundo sin desmontarla', () => {
    renderPage();

    const toggle = screen.getByRole('button', {
      name: messages.worlds.detail.activityTitle,
    });

    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    const body = document.getElementById(
      toggle.getAttribute('aria-controls') ?? '',
    );

    expect(body).not.toBeNull();
    expect(body).toHaveAttribute('hidden');
    // El cuerpo sigue montado: expandir no repite la carga de actividad.
    expect(
      within(body as HTMLElement).getByText(
        messages.worlds.activity.actions.created,
      ),
    ).toBeInTheDocument();
  });

  it('expande y contrae la actividad con ratón y teclado', async () => {
    const user = userEvent.setup();

    renderPage();

    const toggle = screen.getByRole('button', {
      name: messages.worlds.detail.activityTitle,
    });
    const entry = (): HTMLElement =>
      screen.getByText(messages.worlds.activity.actions.created);

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(entry()).toBeVisible();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(entry()).not.toBeVisible();

    toggle.focus();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await user.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('mantiene el error y el reintento dentro de la actividad', async () => {
    const user = userEvent.setup();
    const onRetryActivity = vi.fn();

    renderPage({ activity: [], activityState: 'error', onRetryActivity });

    // Plegada, el error no está expuesto en el árbol accesible.
    expect(screen.queryByRole('alert')).toBeNull();

    await user.click(
      screen.getByRole('button', {
        name: messages.worlds.detail.activityTitle,
      }),
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      messages.worlds.detail.activityError,
    );
    await user.click(
      screen.getByRole('button', { name: messages.worlds.activity.retry }),
    );
    expect(onRetryActivity).toHaveBeenCalledTimes(1);
  });

  it('muestra el mensaje vacío solo al expandir la actividad', async () => {
    const user = userEvent.setup();

    renderPage({ activity: [] });

    expect(
      screen.getByText(messages.worlds.detail.activityEmpty),
    ).not.toBeVisible();

    await user.click(
      screen.getByRole('button', {
        name: messages.worlds.detail.activityTitle,
      }),
    );

    expect(
      screen.getByText(messages.worlds.detail.activityEmpty),
    ).toBeVisible();
  });

  it('no hereda la actividad abierta al cambiar de mundo', async () => {
    const user = userEvent.setup();
    const first = makeWorld();
    const second = makeWorld({
      id: '01900000-0000-7000-8000-000000000002',
      name: 'Crónica del faro',
      slug: 'cronica-del-faro',
    });

    const { rerender } = renderPage({ world: first });
    const activityToggle = (): HTMLElement =>
      screen.getByRole('button', {
        name: messages.worlds.detail.activityTitle,
      });

    await user.click(activityToggle());
    expect(activityToggle()).toHaveAttribute('aria-expanded', 'true');

    rerender(
      <I18nProvider locale="es">
        {pageElement({
          world: second,
          activity: [makeActivity(second, 'world.updated')],
        })}
      </I18nProvider>,
    );

    expect(activityToggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('conserva la preparación mientras el mundo está incompleto', () => {
    const world = makeWorld({ summary: null });

    renderPage({ world });

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: messages.worlds.detail.progressTitle,
      }),
    ).toBeVisible();

    const progress = screen.getByRole('progressbar');
    expect(progress).toHaveAttribute('aria-valuenow', '67');
    expect(
      screen.getByText(messages.worlds.detail.progressValue(2, 3)),
    ).toBeInTheDocument();
  });

  it('muestra el estado de carga sin cabecera ni navegación', () => {
    renderPage({ world: null, state: 'loading' });

    expect(screen.getByRole('status')).toHaveTextContent(
      messages.worlds.detail.loading,
    );
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    // Editar solo existe en el estado ready.
    expect(
      screen.queryByRole('button', { name: messages.worlds.card.edit }),
    ).toBeNull();
  });

  it('muestra el estado de error con reintento y vuelta', () => {
    renderPage({ world: null, state: 'error' });

    const alert = screen.getByRole('alert');

    expect(alert).toHaveTextContent(messages.worlds.detail.errorTitle);
    expect(
      screen.getByRole('button', { name: messages.worlds.dashboard.retry }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: messages.worlds.detail.errorBack }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
    // Editar solo existe en el estado ready.
    expect(
      screen.queryByRole('button', { name: messages.worlds.card.edit }),
    ).toBeNull();
  });

  it('formatea el recuento de palabras con Intl y anuncia su etiqueta', () => {
    const words = Array.from({ length: 1_000 }, () => 'palabra').join(' ');
    const world = makeWorld({
      description: plainTextToRichTextDocument(words),
    });

    renderPage({ world });

    expect(screen.getByText('1.000 palabras')).toBeInTheDocument();
    expect(
      screen.getByText(messages.worlds.detail.descriptionWordsLabel),
    ).toHaveClass('wc-visually-hidden');
  });

  it('pinta contenido largo sin truncar la descripción ni los géneros', () => {
    const description = 'Crónica de mareas y cartógrafos. '
      .repeat(122)
      .slice(0, 4000);
    const genres = Array.from(
      { length: 8 },
      (_, index) => `Género ${index + 1} de nombre largo`,
    );
    const world = makeWorld({
      description: plainTextToRichTextDocument(description),
      genres,
    });

    expect(description).toHaveLength(4000);

    renderPage({ world });

    expect(screen.getByText(description)).toBeInTheDocument();

    const genreList = screen.getByRole('list', {
      name: messages.worlds.form.genresLabel,
    });
    expect(within(genreList).getAllByRole('listitem')).toHaveLength(8);
  });

  it('señala el resumen y la descripción ausentes sin ocultar los nodos', () => {
    const world = makeWorld({ summary: null, description: null });

    renderPage({ world });

    expect(screen.getByText(messages.worlds.detail.noSummary)).toHaveClass(
      'wc-world-header__summary--empty',
    );
    expect(screen.getByText(messages.worlds.detail.noDescription)).toHaveClass(
      'wc-world-description--empty',
    );
  });

  it('abre el selector, elige una portada y la persiste al instante', async () => {
    const user = userEvent.setup();
    const world = makeWorld();
    const onChangeCover = vi.fn();
    const asset = {
      id: 'asset-1',
      worldId: world.id,
      width: 320,
      height: 320,
      alt: null,
      createdAt: BASE_TIME,
    };

    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        assets: {
          list: vi.fn(async () => ({ ok: true, data: [asset] })),
          import: vi.fn(async () => ({ ok: true, data: { imported: [] } })),
        },
      } as unknown as WorldCraftApi,
    });

    renderPage({ world, onChangeCover });

    const button = screen.getByRole('button', {
      name: messages.worlds.cover.choose,
    });

    expect(
      document.querySelector('.wc-world-header__cover .wc-world-mark'),
    ).toHaveAttribute('aria-hidden', 'true');

    await user.click(button);
    await user.click(
      await screen.findByRole('button', {
        name: messages.components.assetPicker.option(1),
      }),
    );

    expect(onChangeCover).toHaveBeenCalledWith(asset.id);
    expect(button).toHaveTextContent(messages.worlds.cover.choose);
  });

  it('muestra la portada actual y permite cambiarla o quitarla', async () => {
    const user = userEvent.setup();
    const world = makeWorld({ coverAssetId: 'asset-1' });
    const onChangeCover = vi.fn();
    const other = {
      id: 'asset-2',
      worldId: world.id,
      width: 320,
      height: 320,
      alt: null,
      createdAt: BASE_TIME,
    };

    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        assets: {
          list: vi.fn(async () => ({ ok: true, data: [other] })),
          import: vi.fn(async () => ({ ok: true, data: { imported: [] } })),
        },
      } as unknown as WorldCraftApi,
    });

    renderPage({ world, onChangeCover });

    expect(
      screen.getByRole('button', { name: messages.worlds.cover.change }),
    ).toBeInTheDocument();
    expect(
      document.querySelector('.wc-world-header__cover img'),
    ).toHaveAttribute('src', 'wc-asset://thumb/asset-1');

    await user.click(
      screen.getByRole('button', { name: messages.worlds.cover.change }),
    );

    const dialog = screen.getAllByRole('dialog').at(-1);

    if (dialog === undefined) {
      throw new Error('Se esperaba el diálogo del selector.');
    }

    expect(
      within(dialog).getByRole('button', {
        name: messages.components.assetPicker.clear,
      }),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.components.assetPicker.clear,
      }),
    );

    expect(onChangeCover).toHaveBeenCalledWith(null);
  });

  it('mantiene la portada anterior si el cambio falla en el poseedor', async () => {
    const user = userEvent.setup();
    const world = makeWorld({ coverAssetId: 'asset-1' });
    const onChangeCover = vi.fn();

    Object.defineProperty(window, 'worldCraft', {
      configurable: true,
      value: {
        assets: {
          list: vi.fn(async () => ({
            ok: true,
            data: [
              {
                id: 'asset-2',
                worldId: world.id,
                width: 320,
                height: 320,
                alt: null,
                createdAt: BASE_TIME,
              },
            ],
          })),
          import: vi.fn(async () => ({ ok: true, data: { imported: [] } })),
        },
      } as unknown as WorldCraftApi,
    });

    renderPage({ world, onChangeCover });

    await user.click(
      screen.getByRole('button', { name: messages.worlds.cover.change }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: messages.components.assetPicker.option(1),
      }),
    );

    expect(onChangeCover).toHaveBeenCalledWith('asset-2');

    // El poseedor no aplica la respuesta (fallo): el mundo sigue con su portada.
    expect(
      document.querySelector('.wc-world-header__cover img'),
    ).toHaveAttribute('src', 'wc-asset://thumb/asset-1');
  });
});

describe('lista de mundos', () => {
  it('muestra la rejilla sin búsqueda, filtros ni recuento', () => {
    const active = makeWorld();
    const archived = makeWorld({
      id: '01900000-0000-7000-8000-000000000002',
      name: 'Crónica del faro',
      slug: 'cronica-del-faro',
      summary: 'Otra historia',
      status: 'archived',
      archivedAt: BASE_TIME,
    });
    const actions = {
      onOpen: noop,
      onEdit: noop,
      onDuplicate: noop,
      onArchiveToggle: noop,
      onDelete: noop,
    };

    renderWithI18n(
      <WorldsPage
        worlds={[active, archived]}
        state="ready"
        actions={actions}
        onCreate={noop}
        onRetry={noop}
      />,
    );

    expect(
      screen.getByRole('heading', { level: 3, name: active.name }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: archived.name }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText('2 mundos')).not.toBeInTheDocument();
  });
});
