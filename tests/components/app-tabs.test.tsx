import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { App } from '@/renderer/App';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  createDefaultUiPreferences,
  type UiPreferences,
} from '@/shared/contracts/preferences';
import { createIdleUpdateSnapshot } from '@/shared/contracts/updates';
import type { WorldCraftApi } from '@/shared/contracts/world-craft-api';
import type { WorldDetail } from '@/shared/contracts/worlds';

function makeWorld(overrides: Partial<WorldDetail> = {}): WorldDetail {
  return {
    id: '01900000-0000-7000-8000-000000000001',
    name: 'Crónica de las Mareas',
    summary: '',
    description: '',
    coverAssetId: null,
    status: 'active',
    favorite: false,
    genres: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    entityCount: 0,
    mapCount: 0,
    relationCount: 0,
    ...overrides,
  };
}

function idlePreferences(): UiPreferences {
  return createDefaultUiPreferences();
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

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

function installApi(worlds: readonly WorldDetail[]): {
  readonly remove: ReturnType<typeof vi.fn>;
} {
  const remove = vi.fn(async () => ({ ok: true, data: { deleted: true } }));
  const api = {
    appInfo: { name: 'World Craft', version: '0.1.0' },
    shell: { openExternal: vi.fn() },
    updates: {
      getState: vi.fn(async () => ({
        ok: true,
        data: createIdleUpdateSnapshot('0.1.0'),
      })),
      onStateChanged: vi.fn(() => () => {}),
    },
    preferences: {
      update: vi.fn(async (patch: unknown) => ({ ok: true, data: patch })),
      reset: vi.fn(async () => ({ ok: true, data: idlePreferences() })),
    },
    worlds: {
      list: vi.fn(async () => ({ ok: true, data: worlds })),
      get: vi.fn(async (id: string) => ({
        ok: true,
        data: worlds.find((world) => world.id === id) ?? null,
      })),
      listActivity: vi.fn(async () => ({ ok: true, data: [] })),
      remove,
    },
    entities: {
      get: vi.fn(async () => ({ ok: true, data: null })),
      list: vi.fn(async () => ({ ok: true, data: [] })),
    },
    entityTypes: {
      list: vi.fn(async () => ({ ok: true, data: [] })),
    },
    tags: {
      list: vi.fn(async () => ({ ok: true, data: [] })),
    },
    maps: {
      list: vi.fn(async () => ({
        ok: true,
        data: { items: [], nextCursor: null, available: true },
      })),
    },
    transfer: {
      exportWorld: vi.fn(async () => ({
        ok: true,
        data: { status: 'cancelled' },
      })),
      importWorld: vi.fn(async () => ({
        ok: true,
        data: { status: 'cancelled' },
      })),
      cancel: vi.fn(async () => ({ ok: true, data: { cancelled: false } })),
      onEvent: vi.fn(() => () => {}),
    },
  } as unknown as WorldCraftApi;

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: api,
  });

  return { remove };
}

function renderApp() {
  return render(
    <I18nProvider locale="es">
      <App initialPreferences={idlePreferences()} />
    </I18nProvider>,
  );
}

describe('navegación por pestañas de la aplicación', () => {
  it('restaura Ajustes desde el hash y limpia la URL al volver a Inicio', async () => {
    installApi([]);
    window.location.hash = '#/settings';
    const user = userEvent.setup();

    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.settings,
      }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: messages.shell.views.home }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.home,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('reactiva la pestaña de Ajustes si el hash vuelve a pedirla', async () => {
    installApi([]);
    window.location.hash = '#/settings';

    renderApp();
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.settings,
    });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.shell.views.home }),
    );
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.home,
    });

    window.location.hash = '#/settings';

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.settings,
      }),
    ).toBeInTheDocument();
  });

  it('mantiene Muestras como vista interna solo por hash', async () => {
    installApi([]);
    window.location.hash = '#/internal/samples';

    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.samples,
      }),
    ).toBeInTheDocument();
  });

  it('un hash desconocido cae en Inicio', async () => {
    installApi([]);
    window.location.hash = '#/desconocido';

    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.home,
      }),
    ).toBeInTheDocument();
  });

  it('al borrar el mundo abierto cierra sus pestañas y vuelve a Inicio', async () => {
    const world = makeWorld();
    const { remove } = installApi([world]);
    const user = userEvent.setup();

    renderApp();

    await user.click(
      await screen.findByRole('button', {
        name: messages.worlds.card.openNamed(world.name),
      }),
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: messages.shell.viewMenuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.worlds.card.delete }),
    );
    await user.click(
      screen.getByRole('button', {
        name: messages.worlds.confirm.deleteSubmit,
      }),
    );

    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(world.id);
    });
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.home,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 1, name: world.name }),
    ).not.toBeInTheDocument();
  });
});

describe('conexión de la tira de pestañas con App', () => {
  function strip(): HTMLElement {
    return screen.getByRole('tablist', { name: messages.shell.tabs.label });
  }

  it('refleja las pestañas abiertas, marca la activa y no deja cerrar Inicio', async () => {
    const world = makeWorld();
    installApi([world]);
    const user = userEvent.setup();

    renderApp();

    expect(
      within(strip()).getByRole('tab', { name: messages.shell.views.home }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      within(strip()).queryByRole('button', {
        name: messages.shell.tabs.close(messages.shell.views.home),
      }),
    ).toBeNull();

    await user.click(
      await screen.findByRole('button', {
        name: messages.worlds.card.openNamed(world.name),
      }),
    );

    expect(
      within(strip()).getByRole('tab', { name: world.name }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      within(strip()).getByRole('tab', { name: messages.shell.views.home }),
    ).toHaveAttribute('aria-selected', 'false');
    expect(
      within(strip()).getByRole('button', {
        name: messages.shell.tabs.close(world.name),
      }),
    ).toBeInTheDocument();
  });

  it('activar una pestaña devuelve a su vista', async () => {
    const world = makeWorld();
    installApi([world]);
    const user = userEvent.setup();

    renderApp();

    await user.click(
      await screen.findByRole('button', {
        name: messages.worlds.card.openNamed(world.name),
      }),
    );
    await screen.findByRole('heading', { level: 1, name: world.name });

    await user.click(
      within(strip()).getByRole('tab', { name: messages.shell.views.home }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.home,
      }),
    ).toBeInTheDocument();

    await user.click(within(strip()).getByRole('tab', { name: world.name }));

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();
  });

  it('cerrar la pestaña activa vuelve a la de respaldo', async () => {
    const world = makeWorld();
    installApi([world]);
    const user = userEvent.setup();

    renderApp();

    await user.click(
      await screen.findByRole('button', {
        name: messages.worlds.card.openNamed(world.name),
      }),
    );
    await screen.findByRole('heading', { level: 1, name: world.name });

    await user.click(
      within(strip()).getByRole('button', {
        name: messages.shell.tabs.close(world.name),
      }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.home,
      }),
    ).toBeInTheDocument();
    expect(within(strip()).queryByRole('tab', { name: world.name })).toBeNull();
  });

  it('no pinta el botón Atrás y cerrar la activa se hace desde la tira', async () => {
    const world = makeWorld();
    installApi([world]);
    const user = userEvent.setup();

    renderApp();

    expect(
      screen.queryByRole('button', { name: messages.shell.tabs.back }),
    ).toBeNull();

    await user.click(
      await screen.findByRole('button', {
        name: messages.worlds.card.openNamed(world.name),
      }),
    );
    await screen.findByRole('heading', { level: 1, name: world.name });

    expect(
      screen.queryByRole('button', { name: messages.shell.tabs.back }),
    ).toBeNull();

    await user.click(
      within(strip()).getByRole('button', {
        name: messages.shell.tabs.close(world.name),
      }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.home,
      }),
    ).toBeInTheDocument();
    expect(within(strip()).queryByRole('tab', { name: world.name })).toBeNull();
  });

  it('cerrar Ajustes desde la tira retira su hash de la URL', async () => {
    installApi([]);
    window.location.hash = '#/settings';
    const user = userEvent.setup();

    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.settings,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/settings');

    await user.click(
      within(strip()).getByRole('button', {
        name: messages.shell.tabs.close(messages.shell.views.settings),
      }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.home,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });
});

describe('grupo contextual del mundo en el rail', () => {
  function worldNavGroup(): HTMLElement {
    return screen.getByRole('navigation', {
      name: messages.shell.worldNav.label,
    });
  }

  it('aparece con el mundo activo y sigue a la pestaña desde el rail', async () => {
    const world = makeWorld();
    installApi([world]);
    const user = userEvent.setup();

    renderApp();

    expect(
      screen.queryByRole('navigation', {
        name: messages.shell.worldNav.label,
      }),
    ).toBeNull();

    await user.click(
      await screen.findByRole('button', {
        name: messages.worlds.card.openNamed(world.name),
      }),
    );
    await screen.findByRole('heading', { level: 1, name: world.name });

    const group = worldNavGroup();

    expect(within(group).getByText(world.name)).toBeInTheDocument();
    expect(
      within(group).getByRole('button', {
        name: messages.shell.worldNav.summary,
      }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(group).getByRole('button', { name: /^Fichas/ }),
    ).toHaveTextContent('0');

    await user.click(within(group).getByRole('button', { name: /^Fichas/ }));

    expect(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    ).toHaveAttribute('aria-current', 'page');

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.maps,
      }),
    );

    expect(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.maps,
      }),
    ).toHaveAttribute('aria-current', 'page');

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.summary,
      }),
    );

    expect(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.summary,
      }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('desaparece al cerrar la última pestaña del mundo', async () => {
    const world = makeWorld();
    installApi([world]);
    const user = userEvent.setup();

    renderApp();

    await user.click(
      await screen.findByRole('button', {
        name: messages.worlds.card.openNamed(world.name),
      }),
    );
    await screen.findByRole('heading', { level: 1, name: world.name });

    expect(worldNavGroup()).toBeInTheDocument();

    const strip = screen.getByRole('tablist', {
      name: messages.shell.tabs.label,
    });

    await user.click(
      within(strip).getByRole('button', {
        name: messages.shell.tabs.close(world.name),
      }),
    );

    expect(
      screen.queryByRole('navigation', {
        name: messages.shell.worldNav.label,
      }),
    ).toBeNull();
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.home,
      }),
    ).toBeInTheDocument();
  });
});
