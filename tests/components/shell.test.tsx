import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import type { MenuItem } from '@/renderer/components/menu';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  AppShell,
  type AppShellProps,
  type AppView,
  type WorldNav,
} from '@/renderer/shell/app-shell';
import type { TabStripItem } from '@/renderer/shell/tab-strip';
import { createIdleUpdateSnapshot } from '@/shared/contracts/updates';
import type { WorldCraftApi } from '@/shared/contracts/world-craft-api';

beforeAll(() => {
  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: {
      appInfo: { version: '0.1.0' },
      updates: {
        getState: async () => ({
          ok: true,
          data: createIdleUpdateSnapshot('0.1.0'),
        }),
        onStateChanged: () => () => {},
      },
    } satisfies Partial<WorldCraftApi>,
  });
});

function renderShell(overrides: Partial<AppShellProps> = {}) {
  const props: AppShellProps = {
    view: 'worlds',
    title: 'Panel de trabajo',
    onNavigate: vi.fn(),
    onOpenPalette: vi.fn(),
    theme: 'light',
    onToggleTheme: vi.fn(),
    ...overrides,
    children: <p>Contenido de la vista.</p>,
  };
  const view: ReactElement = (
    <I18nProvider locale="es">
      <AppShell {...props} />
    </I18nProvider>
  );
  const result = render(view);

  return { props, ...result };
}

function nav(): HTMLElement {
  return screen.getByRole('navigation', {
    name: messages.shell.navigationLabel,
  });
}

const homeTab: TabStripItem = { key: 'home', title: 'Inicio', closable: false };
const worldTab: TabStripItem = {
  key: 'world:1',
  title: 'Mundo Ámbar',
  closable: true,
};
const openTabs: readonly TabStripItem[] = [homeTab, worldTab];

function renderShellWithWorld(
  view: AppView = 'world',
  overrides: Partial<AppShellProps> = {},
) {
  const onSummary = vi.fn();
  const onEntities = vi.fn();
  const onMaps = vi.fn();
  const onWriting = vi.fn();
  const onGraph = vi.fn();
  const worldNav: WorldNav = {
    worldName: 'Mundo Ámbar',
    sections: [
      {
        id: 'summary',
        label: messages.shell.worldNav.summary,
        interactive: true,
        onSelect: onSummary,
      },
      {
        id: 'entities',
        label: messages.shell.worldNav.entities,
        count: '12',
        interactive: true,
        onSelect: onEntities,
      },
      {
        id: 'maps',
        label: messages.shell.worldNav.maps,
        interactive: true,
        onSelect: onMaps,
      },
      {
        id: 'writing',
        label: messages.shell.worldNav.writing,
        interactive: true,
        onSelect: onWriting,
      },
      {
        id: 'graph',
        label: messages.shell.worldNav.graph,
        interactive: true,
        onSelect: onGraph,
      },
    ],
  };

  return {
    onSummary,
    onEntities,
    onMaps,
    onWriting,
    onGraph,
    ...renderShell({ view, worldNav, ...overrides }),
  };
}

function worldNavGroup(): HTMLElement {
  return screen.getByRole('navigation', {
    name: messages.shell.worldNav.label,
  });
}

describe('AppShell', () => {
  it('muestra Mundos y Papelera, sin Inicio, Muestras, lema ni versión', () => {
    renderShell();

    const items = within(nav()).getAllByRole('button');

    expect(items.map((item) => item.textContent)).toEqual([
      messages.shell.views.worlds,
      messages.shell.views.trash,
    ]);
    expect(screen.queryByRole('button', { name: 'Inicio' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: messages.shell.views.samples }),
    ).toBeNull();
    expect(screen.queryByText('Taller de cartógrafo')).toBeNull();
    expect(document.querySelector('.wc-shell__version')).toBeNull();
  });

  it('marca Mundos como actual también en mundo, fichas, ficha, mapas y grafo', () => {
    for (const view of [
      'worlds',
      'world',
      'entities',
      'entity',
      'maps',
      'map',
      'graph',
    ] as const) {
      const { unmount } = renderShell({ view: view as AppView });

      expect(
        within(nav()).getByRole('button', {
          name: messages.shell.views.worlds,
        }),
        view,
      ).toHaveAttribute('aria-current', 'page');
      unmount();
    }
  });

  it('pliega el rail con nombres accesibles y tooltip al foco', async () => {
    const user = userEvent.setup();
    const onCollapsedChange = vi.fn();

    renderShell({ onCollapsedChange });

    const toggle = screen.getByRole('button', {
      name: messages.shell.collapse,
    });

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', 'wc-navigation');

    await user.click(toggle);

    expect(onCollapsedChange).toHaveBeenCalledWith(true);
    expect(onCollapsedChange).toHaveBeenCalledOnce();

    const expanded = screen.getByRole('button', {
      name: messages.shell.expand,
    });

    expect(expanded).toHaveAttribute('aria-expanded', 'false');

    const worlds = within(nav()).getByRole('button', {
      name: messages.shell.views.worlds,
    });

    expect(worlds).toHaveAttribute('aria-label', messages.shell.views.worlds);
    expect(screen.queryByText(messages.shell.views.worlds)).toBeNull();

    worlds.focus();

    expect(
      await screen.findByRole('tooltip', { name: messages.shell.views.worlds }),
    ).toBeInTheDocument();
  });

  it('respeta el estado plegado controlado y siempre notifica', async () => {
    const user = userEvent.setup();
    const onCollapsedChange = vi.fn();

    renderShell({ collapsed: true, onCollapsedChange });

    const toggle = screen.getByRole('button', { name: messages.shell.expand });

    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);

    expect(onCollapsedChange).toHaveBeenCalledWith(false);
    expect(
      screen.getByRole('button', { name: messages.shell.expand }),
    ).toHaveAttribute('aria-expanded', 'false');
  });

  it('renderiza la acción primaria y como máximo una', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { container } = renderShell({
      primaryAction: { label: 'Crear mundo', onSelect },
    });
    const primaries = container.querySelectorAll(
      '.wc-topbar__actions > .wc-button--primary',
    );

    expect(primaries).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Crear mundo' }));

    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('no dibuja primaria si la vista no la define', () => {
    const { container } = renderShell();

    expect(
      container.querySelectorAll('.wc-topbar__actions > .wc-button--primary'),
    ).toHaveLength(0);
  });

  it('abre el menú de secundarias y ejecuta la acción devolviendo el foco', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const items: readonly MenuItem[] = [
      { id: 'edit', label: 'Editar mundo', onSelect: onEdit },
    ];

    renderShell({ secondaryActions: items });

    const trigger = screen.getByRole('button', {
      name: messages.shell.viewMenuLabel,
    });

    await user.click(trigger);

    expect(screen.getByRole('menu')).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Editar mundo' }));

    expect(onEdit).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('abre la paleta desde el disparador con su atajo y tooltip', async () => {
    const user = userEvent.setup();
    const onOpenPalette = vi.fn();

    renderShell({ onOpenPalette });

    const trigger = screen.getByRole('button', {
      name: messages.shell.searchTrigger,
    });

    expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Control+K');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveClass('wc-topbar__search');

    // El atajo visual es decorativo: el accesible es aria-keyshortcuts.
    expect(trigger.querySelector('.wc-topbar__search-kbd')).toHaveAttribute(
      'aria-hidden',
      'true',
    );

    trigger.focus();

    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      messages.shell.searchTrigger,
    );

    await user.click(trigger);

    expect(onOpenPalette).toHaveBeenCalledOnce();
  });

  it('trunca el título a una línea y conserva el texto completo', () => {
    const title = 'Crónica de las Mareas Grises y los pactos de sal';
    const { container } = renderShell({ title });

    const heading = screen.getByRole('heading', { level: 1, name: title });

    expect(heading).toHaveAttribute('title', title);
    expect(heading).toHaveClass('wc-topbar__title');
    expect(container.querySelector('h1')).toBe(heading);
  });

  it('sin acción de vuelta la barra superior no pinta Atrás', () => {
    const { container } = renderShell();
    const topbar = container.querySelector('.wc-topbar') as HTMLElement;

    expect(
      screen.queryByRole('button', { name: messages.shell.tabs.back }),
    ).toBeNull();
    // El título sigue siendo el primer elemento de la barra.
    expect(topbar.firstElementChild).toBe(
      screen.getByRole('heading', { level: 1 }),
    );
  });

  it('con acción de vuelta pinta Atrás antes del título y ejecuta el callback', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { container } = renderShell({
      backAction: { label: messages.shell.tabs.back, onSelect },
    });

    const back = screen.getByRole('button', {
      name: messages.shell.tabs.back,
    });
    const heading = screen.getByRole('heading', { level: 1 });
    const actions = container.querySelector(
      '.wc-topbar__actions',
    ) as HTMLElement;

    expect(back).toHaveClass('wc-icon-button--ghost');
    expect(
      back.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      heading.compareDocumentPosition(actions) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    back.focus();

    expect(back).toHaveFocus();

    await user.click(back);

    expect(onSelect).toHaveBeenCalledOnce();

    // Las acciones de búsqueda y tema siguen presentes junto a Atrás.
    expect(
      screen.getByRole('button', { name: messages.shell.searchTrigger }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: messages.shell.theme.switchLabel(
          messages.shell.theme.currentLight,
        ),
      }),
    ).toBeInTheDocument();
  });

  it('muestra Ajustes en el pie encima de plegar y lo marca actual', () => {
    const { container } = renderShell({ view: 'settings' });
    const footer = container.querySelector('.wc-shell__rail-footer');
    const settings = screen.getByRole('button', {
      name: messages.shell.views.settings,
    });
    const collapse = screen.getByRole('button', {
      name: messages.shell.collapse,
    });

    expect(footer).not.toBeNull();
    expect(
      within(footer as HTMLElement).getByRole('button', {
        name: messages.shell.views.settings,
      }),
    ).toBe(settings);
    expect(settings).toHaveAttribute('aria-current', 'page');
    expect(settings.textContent).toBe(messages.shell.views.settings);
    expect(
      settings.compareDocumentPosition(collapse) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('plegado, Ajustes conserva nombre accesible y tooltip', async () => {
    renderShell({ view: 'settings', collapsed: true });

    const settings = screen.getByRole('button', {
      name: messages.shell.views.settings,
    });

    expect(settings).toHaveAttribute(
      'aria-label',
      messages.shell.views.settings,
    );
    expect(settings.textContent).toBe('');
    expect(settings).toHaveAttribute('aria-current', 'page');

    settings.focus();

    expect(
      await screen.findByRole('tooltip', {
        name: messages.shell.views.settings,
      }),
    ).toBeInTheDocument();
  });

  it('conmuta el tema con un icono sin aria-pressed', async () => {
    const user = userEvent.setup();
    const onToggleTheme = vi.fn();

    renderShell({ theme: 'light', onToggleTheme });

    const toggle = screen.getByRole('button', {
      name: messages.shell.theme.switchLabel(messages.shell.theme.currentLight),
    });

    expect(toggle).not.toHaveAttribute('aria-pressed');

    await user.click(toggle);

    expect(onToggleTheme).toHaveBeenCalledOnce();
  });

  it('pinta la fila de pestañas entre la barra superior y el contenido', () => {
    for (const view of ['worlds', 'world', 'settings'] as const) {
      const { container, unmount } = renderShell({
        view,
        tabs: openTabs,
        activeTabKey: homeTab.key,
      });
      const topbar = container.querySelector('.wc-topbar');
      const row = container.querySelector('.wc-shell__tabs');
      const main = screen.getByRole('main');

      expect(topbar, view).not.toBeNull();
      expect(row, view).not.toBeNull();
      expect(
        (topbar as HTMLElement).compareDocumentPosition(row as HTMLElement) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        view,
      ).toBeTruthy();
      expect(
        (row as HTMLElement).compareDocumentPosition(main) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        view,
      ).toBeTruthy();
      unmount();
    }
  });

  it('no pinta la fila de pestañas si no hay pestañas', () => {
    const { container } = renderShell();

    expect(container.querySelector('.wc-shell__tabs')).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('sin clave activa ninguna pestaña está seleccionada', () => {
    renderShell({ tabs: openTabs });

    const home = screen.getByRole('tab', { name: homeTab.title });
    const world = screen.getByRole('tab', { name: worldTab.title });

    expect(home).toHaveAttribute('aria-selected', 'false');
    expect(home).toHaveAttribute('tabindex', '0');
    expect(world).toHaveAttribute('aria-selected', 'false');
    expect(world).toHaveAttribute('tabindex', '-1');
  });

  it('la fila no pinta el botón Atrás y la tira sigue activando y cerrando', async () => {
    const user = userEvent.setup();
    const onActivateTab = vi.fn();
    const onCloseTab = vi.fn();

    const { container } = renderShell({
      tabs: openTabs,
      activeTabKey: homeTab.key,
      onActivateTab,
      onCloseTab,
    });
    const row = container.querySelector('.wc-shell__tabs');

    expect(row).not.toBeNull();
    expect(
      screen.queryByRole('button', { name: messages.shell.tabs.back }),
    ).toBeNull();
    expect((row as HTMLElement).children.length).toBe(1);

    const strip = screen.getByRole('tablist', {
      name: messages.shell.tabs.label,
    });

    await user.click(within(strip).getByRole('tab', { name: worldTab.title }));

    expect(onActivateTab).toHaveBeenCalledWith(worldTab.key);

    await user.click(
      screen.getByRole('button', {
        name: messages.shell.tabs.close(worldTab.title),
      }),
    );

    expect(onCloseTab).toHaveBeenCalledWith(worldTab.key);
  });

  it('activa y cierra pestañas desde la tira con nombres accesibles', async () => {
    const user = userEvent.setup();
    const onActivateTab = vi.fn();
    const onCloseTab = vi.fn();

    renderShell({
      tabs: openTabs,
      activeTabKey: homeTab.key,
      onActivateTab,
      onCloseTab,
    });

    const strip = screen.getByRole('tablist', {
      name: messages.shell.tabs.label,
    });

    await user.click(within(strip).getByRole('tab', { name: worldTab.title }));

    expect(onActivateTab).toHaveBeenCalledWith(worldTab.key);

    await user.click(
      screen.getByRole('button', {
        name: messages.shell.tabs.close(worldTab.title),
      }),
    );

    expect(onCloseTab).toHaveBeenCalledWith(worldTab.key);
  });

  it('conecta el cierre masivo de la tira desde el menú contextual', async () => {
    const user = userEvent.setup();
    const onCloseAllTabs = vi.fn();
    const onCloseOtherTabs = vi.fn();
    const entityTab: TabStripItem = {
      key: 'entity:1:2',
      title: 'Ficha del héroe',
      closable: true,
    };

    renderShell({
      tabs: [worldTab, entityTab],
      activeTabKey: worldTab.key,
      onCloseAllTabs,
      onCloseOtherTabs,
    });

    fireEvent.contextMenu(screen.getByRole('tab', { name: worldTab.title }), {
      clientX: 12,
      clientY: 12,
    });
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.shell.tabs.closeAll,
      }),
    );

    expect(onCloseAllTabs).toHaveBeenCalledOnce();

    fireEvent.contextMenu(screen.getByRole('tab', { name: worldTab.title }), {
      clientX: 12,
      clientY: 12,
    });
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.shell.tabs.closeOthers,
      }),
    );

    expect(onCloseOtherTabs).toHaveBeenCalledWith(worldTab.key);
  });

  it('sin acciones de cierre masivo no abre el menú contextual', () => {
    renderShell({ tabs: openTabs });

    fireEvent.contextMenu(screen.getByRole('tab', { name: worldTab.title }), {
      clientX: 12,
      clientY: 12,
    });

    expect(screen.queryByRole('menu')).toBeNull();
  });

  describe('grupo contextual del mundo', () => {
    it('no se pinta sin mundo activo', () => {
      renderShell();

      expect(
        screen.queryByRole('navigation', {
          name: messages.shell.worldNav.label,
        }),
      ).toBeNull();
    });

    it('muestra el nombre y las secciones entre la navegación global y el pie', () => {
      renderShellWithWorld();
      const group = worldNavGroup();
      const footer = document.querySelector('.wc-shell__rail-footer');

      expect(within(group).getByText('Mundo Ámbar')).toBeInTheDocument();
      expect(
        within(group).getByRole('button', {
          name: messages.shell.worldNav.summary,
        }),
      ).toHaveAttribute('aria-current', 'page');
      expect(
        within(group).getByRole('button', {
          name: `${messages.shell.worldNav.entities} 12`,
        }),
      ).toBeInTheDocument();
      expect(
        within(group).getByRole('button', {
          name: messages.shell.worldNav.maps,
        }),
      ).toBeInTheDocument();
      expect(
        nav().compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        group.compareDocumentPosition(footer as HTMLElement) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('marca la sección activa según la pestaña', () => {
      const cases: readonly (readonly [AppView, string])[] = [
        ['world', messages.shell.worldNav.summary],
        ['entities', messages.shell.worldNav.entities],
        ['entity', messages.shell.worldNav.entities],
        ['maps', messages.shell.worldNav.maps],
        ['map', messages.shell.worldNav.maps],
        ['writing', messages.shell.worldNav.writing],
        ['graph', messages.shell.worldNav.graph],
      ];

      for (const [view, label] of cases) {
        const { unmount } = renderShellWithWorld(view);
        const active = within(worldNavGroup()).getByRole('button', {
          name: new RegExp(`^${label}`),
        });

        expect(active, view).toHaveAttribute('aria-current', 'page');
        unmount();
      }
    });

    it('las secciones previstas son texto con insignia y sin botón', () => {
      // El rail real ya no tiene previstas: el fixture sintético conserva la
      // cobertura de la API `planned` del shell.
      renderShellWithWorld('world', {
        worldNav: {
          worldName: 'Mundo Ámbar',
          sections: [
            {
              id: 'graph',
              label: messages.shell.worldNav.graph,
              planned: true,
              interactive: false,
            },
          ],
        },
      });
      const group = worldNavGroup();

      expect(
        within(group).queryByRole('button', {
          name: messages.shell.worldNav.graph,
        }),
      ).toBeNull();
      expect(
        within(group).getByText(messages.shell.worldNav.graph),
      ).toBeInTheDocument();
      expect(
        within(group).getByText(messages.shell.worldNav.planned),
      ).toBeInTheDocument();
    });

    it('activa las secciones interactivas desde el rail', async () => {
      const user = userEvent.setup();
      const { onSummary, onEntities, onMaps, onWriting, onGraph } =
        renderShellWithWorld('entities');

      await user.click(
        within(worldNavGroup()).getByRole('button', {
          name: /^Fichas/,
        }),
      );
      await user.click(
        within(worldNavGroup()).getByRole('button', {
          name: messages.shell.worldNav.maps,
        }),
      );
      await user.click(
        within(worldNavGroup()).getByRole('button', {
          name: messages.shell.worldNav.writing,
        }),
      );
      await user.click(
        within(worldNavGroup()).getByRole('button', {
          name: messages.shell.worldNav.graph,
        }),
      );
      await user.click(
        within(worldNavGroup()).getByRole('button', {
          name: messages.shell.worldNav.summary,
        }),
      );

      expect(onEntities).toHaveBeenCalledOnce();
      expect(onMaps).toHaveBeenCalledOnce();
      expect(onWriting).toHaveBeenCalledOnce();
      expect(onGraph).toHaveBeenCalledOnce();
      expect(onSummary).toHaveBeenCalledOnce();
    });

    it('plegado deja solo iconos activables con tooltip', async () => {
      renderShellWithWorld('world', { collapsed: true });
      const group = worldNavGroup();

      expect(within(group).getByText('Mundo Ámbar')).toHaveClass(
        'wc-visually-hidden',
      );
      expect(within(group).queryByText('12')).toBeNull();

      // Escritura es interactiva: plegada queda como botón con aria-label y
      // sin texto visible; ninguna sección prevista pinta insignia.
      const writing = within(group).getByRole('button', {
        name: messages.shell.worldNav.writing,
      });

      expect(writing).toHaveAttribute(
        'aria-label',
        messages.shell.worldNav.writing,
      );
      expect(
        within(group).queryByText(messages.shell.worldNav.writing),
      ).toBeNull();
      expect(
        within(group).queryByText(messages.shell.worldNav.planned),
      ).toBeNull();

      const entities = within(group).getByRole('button', {
        name: messages.shell.worldNav.entities,
      });

      expect(entities).toHaveAttribute(
        'aria-label',
        messages.shell.worldNav.entities,
      );
      entities.focus();

      expect(
        await screen.findByRole('tooltip', {
          name: messages.shell.worldNav.entities,
        }),
      ).toBeInTheDocument();
    });
  });
});
