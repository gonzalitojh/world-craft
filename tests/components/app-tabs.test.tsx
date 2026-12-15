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

function rail() {
  return screen.getByRole('navigation', {
    name: messages.shell.navigationLabel,
  });
}

function worldNavGroup(): HTMLElement {
  return screen.getByRole('navigation', {
    name: messages.shell.worldNav.label,
  });
}

function strip(): HTMLElement {
  return screen.getByRole('tablist', { name: messages.shell.tabs.label });
}

async function openWorldCard(name: string): Promise<void> {
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole('button', {
      name: messages.worlds.card.openNamed(name),
    }),
  );
}

describe('vistas globales y selector de mundo', () => {
  it('arranca en el selector de mundo, sin pestaña Inicio ni grupo de mundo', async () => {
    installApi([makeWorld()]);

    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('tablist', { name: messages.shell.tabs.label }),
    ).toBeNull();
    expect(
      screen.queryByRole('navigation', {
        name: messages.shell.worldNav.label,
      }),
    ).toBeNull();
    expect(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('restaura Ajustes desde el hash y limpia la URL al volver al selector', async () => {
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
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('reactiva Ajustes si el hash vuelve a pedirla', async () => {
    installApi([]);
    window.location.hash = '#/settings';

    renderApp();
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.settings,
    });

    const user = userEvent.setup();

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.worlds,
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

  it('un hash desconocido cae en el selector de mundo', async () => {
    installApi([]);
    window.location.hash = '#/desconocido';

    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });
});

describe('conexión de la tira de pestañas con App', () => {
  it('solo muestra las pestañas del mundo actual y la base no se cierra', async () => {
    const first = makeWorld();
    const second = makeWorld({
      id: '01900000-0000-7000-8000-000000000002',
      name: 'Crónica del Faro',
    });

    installApi([first, second]);

    renderApp();
    await openWorldCard(first.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: first.name }),
    ).toBeInTheDocument();
    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    expect(
      within(strip()).getByRole('tab', { name: first.name }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      within(strip()).queryByRole('button', {
        name: messages.shell.tabs.close(first.name),
      }),
    ).toBeNull();

    const user = userEvent.setup();

    // El selector es una vista global: la tira desaparece y el mundo sigue
    // siendo el actual hasta que se elija otro.
    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );
    expect(
      screen.queryByRole('tablist', { name: messages.shell.tabs.label }),
    ).toBeNull();

    await openWorldCard(second.name);

    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    expect(
      within(strip()).getByRole('tab', { name: second.name }),
    ).toHaveAttribute('aria-selected', 'true');

    // Volver al primer mundo restaura sus pestañas guardadas.
    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );
    await openWorldCard(first.name);

    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    expect(
      within(strip()).getByRole('tab', { name: first.name }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('cambiar de sección en el rail no crea pestañas', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

    for (const label of [
      messages.shell.worldNav.entities,
      messages.shell.worldNav.maps,
      messages.shell.worldNav.summary,
    ]) {
      await user.click(
        within(worldNavGroup()).getByRole('button', { name: new RegExp(`^${label}`) }),
      );

      expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    }
  });

  it('Ajustes se muestra fuera de la tira y el rail retira su hash al salir', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });
    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: messages.shell.views.settings,
        exact: true,
      }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.settings,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/settings');
    expect(
      screen.queryByRole('tablist', { name: messages.shell.tabs.label }),
    ).toBeNull();

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('al borrar el mundo abierto olvida sus pestañas y vuelve al selector', async () => {
    const world = makeWorld();
    const { remove } = installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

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
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 1, name: world.name }),
    ).not.toBeInTheDocument();
  });
});

describe('grupo contextual del mundo en el rail', () => {
  it('aparece con el mundo abierto y sigue a la sección desde el rail', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp();

    expect(
      screen.queryByRole('navigation', {
        name: messages.shell.worldNav.label,
      }),
    ).toBeNull();

    await openWorldCard(world.name);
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

    const user = userEvent.setup();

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

  it('se oculta al volver al selector sin olvidar el mundo actual', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });
    expect(worldNavGroup()).toBeInTheDocument();

    const user = userEvent.setup();

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );

    expect(
      screen.queryByRole('navigation', {
        name: messages.shell.worldNav.label,
      }),
    ).toBeNull();

    await openWorldCard(world.name);

    expect(worldNavGroup()).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();
  });
});
