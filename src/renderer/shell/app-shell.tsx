import { Fragment, useState, type ReactNode } from 'react';

import logoUrl from '../assets/world-craft-logo.svg';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import { IconButton } from '../components/icon-button';
import { Menu, type MenuItem } from '../components/menu';
import { Tooltip } from '../components/tooltip';
import { useMessages } from '../i18n/provider';
import { UpdatesProvider } from '../updates/use-updates';
import { cx } from '../lib/class-names';
import type { ThemeMode } from '../theme';
import { TabStrip, type TabStripItem } from './tab-strip';
import type { AppNavView, AppView, ShellPrimaryAction } from './views';

export type { AppNavView, AppView, ShellPrimaryAction } from './views';

/** Secciones contextuales del mundo que el rail puede mostrar. */
export type WorldNavSectionId =
  'summary' | 'entities' | 'maps' | 'writing' | 'graph';

/**
 * Sección del grupo contextual del mundo.
 *
 * Las secciones previstas se pintan como texto con insignia: no son botones y
 * quedan fuera del orden de tabulación. `count` llega ya formateado para no
 * acoplar el shell al formato de cada recuento.
 */
export interface WorldNavSection {
  readonly id: WorldNavSectionId;
  readonly label: string;
  readonly count?: string | undefined;
  readonly planned?: boolean | undefined;
  /** Si la sección se puede activar; las previstas no lo son. */
  readonly interactive: boolean;
  /** Acción al activar la sección; obligatoria si es interactiva. */
  readonly onSelect?: (() => void) | undefined;
}

/** Grupo contextual del mundo activo en el rail. */
export interface WorldNav {
  readonly worldName: string;
  readonly sections: readonly WorldNavSection[];
}

/** Acción de vuelta contextual de la barra superior. */
export interface ShellBackAction {
  /** Nombre accesible del botón; el icono por sí solo no describe la acción. */
  readonly label: string;
  readonly onSelect: () => void;
}

export interface AppShellProps {
  readonly view: AppView;
  /** Título de la barra superior; puede ser el nombre de un mundo. */
  readonly title: string;
  readonly onNavigate: (view: AppNavView) => void;
  /**
   * Acción de vuelta de la vista; se pinta al inicio de la barra superior,
   * antes del título. Sin ella la barra se comporta como siempre.
   */
  readonly backAction?: ShellBackAction | undefined;
  /** Acción primaria de la vista; como máximo una por pantalla. */
  readonly primaryAction?: ShellPrimaryAction | undefined;
  /** Acciones secundarias de la vista; se muestran en el menú «⋯». */
  readonly secondaryActions?: readonly MenuItem[] | undefined;
  /** Abre la paleta de comandos Ctrl+K. */
  readonly onOpenPalette: () => void;
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
  /** Estado plegado controlado; si falta, el shell lo gestiona. */
  readonly collapsed?: boolean | undefined;
  readonly defaultCollapsed?: boolean | undefined;
  readonly onCollapsedChange?: ((collapsed: boolean) => void) | undefined;
  /**
   * Pestañas abiertas ya resueltas para la tira (clave, título y si se
   * cierran). Sin pestañas no se pinta la fila.
   */
  readonly tabs?: readonly TabStripItem[] | undefined;
  /** Clave de la pestaña activa; si falta, ninguna pestaña queda seleccionada. */
  readonly activeTabKey?: string | undefined;
  readonly onActivateTab?: ((key: string) => void) | undefined;
  readonly onCloseTab?: ((key: string) => void) | undefined;
  /**
   * Acciones de cierre masivo del menú contextual de la tira. Sin ninguna, la
   * tira no ofrece menú contextual.
   */
  readonly onCloseAllTabs?: (() => void) | undefined;
  readonly onCloseOtherTabs?: ((key: string) => void) | undefined;
  /**
   * Secciones del mundo activo para el rail. `App` no la pasa cuando no hay
   * mundo activo y entonces el grupo contextual no se pinta.
   */
  readonly worldNav?: WorldNav | undefined;
  readonly children: ReactNode;
}

/** Tira vacía estable: evita recrear el valor por defecto en cada render. */
const NO_TABS: readonly TabStripItem[] = [];

/** Acción de reserva mientras App no conecte las pestañas (issue #246). */
const noop = (): void => {};

/** Icono decorativo de Atrás: cheurón a la izquierda. */
function BackIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 5l-5 5 5 5" />
    </svg>
  );
}

function SearchIcon({
  className = 'wc-nav-item__icon',
}: {
  readonly className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="11" cy="11" r="6" />
      <path d="m15.5 15.5 4.5 4.5" />
    </svg>
  );
}

function WorldsIcon() {
  return (
    <svg
      className="wc-nav-item__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="8" />
      <path d="M4 12h16M12 4a13 13 0 0 1 0 16a13 13 0 0 1 0-16Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      className="wc-nav-item__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v4M14 11v4" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg
      className="wc-nav-item__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
    </svg>
  );
}

function CollapseIcon({ collapsed }: { readonly collapsed: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={collapsed ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6'} />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </svg>
  );
}

function SummaryIcon() {
  return (
    <svg
      className="wc-nav-item__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6 3h9l3 3v15H6z" />
      <path d="M9 9h6M9 13h6M9 17h4" />
    </svg>
  );
}

function EntitiesIcon() {
  return (
    <svg
      className="wc-nav-item__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="8.5" cy="11" r="2" />
      <path d="M5.5 16a3 3 0 0 1 6 0M14 10h4M14 14h4" />
    </svg>
  );
}

function MapsIcon() {
  return (
    <svg
      className="wc-nav-item__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z" />
      <path d="M9 3v15M15 6v15" />
    </svg>
  );
}

function WritingIcon() {
  return (
    <svg
      className="wc-nav-item__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H20v16H7.5A2.5 2.5 0 0 0 5 21.5z" />
      <path d="M5 5.5v16M9 7h7M9 11h7" />
    </svg>
  );
}

function GraphIcon() {
  return (
    <svg
      className="wc-nav-item__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="8" r="2.5" />
      <circle cx="9" cy="18" r="2.5" />
      <path d="m8.2 7.3 7.4 1.1M7.3 8.2l1.2 7.4M16.5 10l-5.5 6" />
    </svg>
  );
}

const WORLD_SECTION_ICONS: Readonly<Record<WorldNavSectionId, ReactNode>> = {
  summary: <SummaryIcon />,
  entities: <EntitiesIcon />,
  maps: <MapsIcon />,
  writing: <WritingIcon />,
  graph: <GraphIcon />,
};

const NAV_ITEMS = [
  { id: 'worlds', icon: <WorldsIcon /> },
  { id: 'trash', icon: <TrashIcon /> },
] as const;

const WORLDS_VIEWS: readonly AppView[] = [
  'worlds',
  'world',
  'entities',
  'entity',
  'maps',
  'map',
  'graph',
  'writing',
  'writing-chapter',
];

/**
 * Shell de escritorio sin router.
 *
 * La vista, el tema, las acciones y las pestañas las controla `App`; el rail
 * recuerda su estado plegado mientras dura la sesión salvo que se controle
 * desde fuera. La fila de pestañas se pinta entre la barra superior y `main`
 * solo cuando hay pestañas: la tira gestiona la activación y el cierre.
 * Semántica: `aside` para el rail, `nav` para la navegación, `header` para la
 * barra superior y `main` como destino del enlace de salto, con `tabIndex={-1}`
 * para poder enfocarlo.
 */
export function AppShell({
  view,
  title,
  onNavigate,
  backAction,
  primaryAction,
  secondaryActions,
  onOpenPalette,
  theme,
  onToggleTheme,
  collapsed,
  defaultCollapsed = false,
  onCollapsedChange,
  tabs = NO_TABS,
  activeTabKey,
  onActivateTab,
  onCloseTab,
  onCloseAllTabs,
  onCloseOtherTabs,
  worldNav,
  children,
}: AppShellProps) {
  const messages = useMessages();
  const [uncontrolledCollapsed, setUncontrolledCollapsed] =
    useState(defaultCollapsed);
  const isCollapsed = collapsed ?? uncontrolledCollapsed;
  const themeLabel =
    theme === 'dark'
      ? messages.shell.theme.currentDark
      : messages.shell.theme.currentLight;
  const collapseLabel = isCollapsed
    ? messages.shell.expand
    : messages.shell.collapse;
  const toggleCollapsed = (): void => {
    const next = !isCollapsed;

    if (collapsed === undefined) {
      setUncontrolledCollapsed(next);
    }

    onCollapsedChange?.(next);
  };

  const isCurrent = (id: AppNavView): boolean =>
    id === 'trash'
      ? view === 'trash'
      : id === 'settings'
        ? view === 'settings'
        : WORLDS_VIEWS.includes(view);

  const renderNavButton = (
    id: AppNavView,
    label: string,
    icon: ReactNode,
  ): ReactNode => (
    <button
      key={id}
      type="button"
      className="wc-nav-item"
      aria-label={isCollapsed ? label : undefined}
      aria-current={isCurrent(id) ? 'page' : undefined}
      onClick={() => {
        onNavigate(id);
      }}
    >
      {icon}
      {isCollapsed ? null : <span className="wc-nav-item__label">{label}</span>}
    </button>
  );

  // La sección activa se deriva de la pestaña activa, que App refleja en
  // `view`: el mundo es Resumen, fichas o ficha son Fichas, mapas o mapa son
  // Mapas y Escritura y Grafo son sus propias secciones.
  const activeWorldSection: WorldNavSectionId | null =
    view === 'world'
      ? 'summary'
      : view === 'entities' || view === 'entity'
        ? 'entities'
        : view === 'maps' || view === 'map'
          ? 'maps'
          : view === 'writing' || view === 'writing-chapter'
            ? 'writing'
            : view === 'graph'
              ? 'graph'
              : null;

  // El menú contextual solo existe si el shell puede ofrecer alguna acción:
  // la tira delega en estos callbacks y no decide guardias por su cuenta.
  const tabContextMenu =
    onCloseAllTabs === undefined && onCloseOtherTabs === undefined
      ? undefined
      : {
          label: messages.shell.tabs.menuLabel,
          closeAllLabel: messages.shell.tabs.closeAll,
          closeOthersLabel: messages.shell.tabs.closeOthers,
          onCloseAll: onCloseAllTabs,
          onCloseOthers: onCloseOtherTabs,
        };

  const renderWorldSection = (section: WorldNavSection): ReactNode => {
    const icon = WORLD_SECTION_ICONS[section.id];
    const current = activeWorldSection === section.id ? 'page' : undefined;
    const onSelect = section.interactive ? section.onSelect : undefined;

    // Plegado: solo iconos de secciones activables. Las previstas se omiten
    // para no ofrecer iconos muertos.
    if (isCollapsed) {
      if (onSelect === undefined || section.planned === true) {
        return null;
      }

      return (
        <Tooltip key={section.id} label={section.label} align="end">
          <button
            type="button"
            className="wc-nav-item"
            aria-label={section.label}
            aria-current={current}
            onClick={onSelect}
          >
            {icon}
          </button>
        </Tooltip>
      );
    }

    if (onSelect !== undefined) {
      return (
        <button
          key={section.id}
          type="button"
          className="wc-nav-item"
          aria-current={current}
          onClick={onSelect}
        >
          {icon}
          <span className="wc-nav-item__label">{section.label}</span>
          {section.count === undefined ? null : (
            <>
              {' '}
              <span className="wc-nav-item__count">{section.count}</span>
            </>
          )}
        </button>
      );
    }

    return (
      <span key={section.id} className="wc-shell__world-planned">
        {icon}
        <span className="wc-nav-item__label">{section.label}</span>
        {section.planned === true ? (
          <Badge tone="neutral" className="wc-shell__world-badge">
            {messages.shell.worldNav.planned}
          </Badge>
        ) : null}
      </span>
    );
  };

  const renderWorldNav = (nav: WorldNav): ReactNode => (
    <nav className="wc-shell__world" aria-label={messages.shell.worldNav.label}>
      <p
        className={cx(
          'wc-shell__world-name',
          isCollapsed && 'wc-visually-hidden',
        )}
        title={isCollapsed ? undefined : nav.worldName}
      >
        {nav.worldName}
      </p>
      <div className="wc-shell__world-list">
        {nav.sections.map(renderWorldSection)}
      </div>
    </nav>
  );

  return (
    <UpdatesProvider>
      <>
        <a
          className="wc-skip-link"
          href="#wc-main"
          onClick={(event) => {
            // El enlace conserva `href` por semántica, pero no cambia el hash:
            // `#wc-main` lo interpretaría el listener de hashchange de `App`
            // como una vista desconocida y devolvería al selector. Se enfoca
            // el destino a mano, que también cubre la activación con Enter.
            event.preventDefault();
            document.getElementById('wc-main')?.focus();
          }}
        >
          {messages.shell.skipToContent}
        </a>
        <div className={cx('wc-shell', isCollapsed && 'wc-shell--collapsed')}>
          <aside
            className="wc-shell__rail"
            aria-label={messages.shell.railLabel}
          >
            <div className="wc-shell__brand">
              {/*
              Logotipo de la aplicación. El SVG vive en
              `src/renderer/assets/world-craft-logo.svg` y se muestra con sus
              propios colores. Es decorativo: el nombre accesible lo aporta el
              texto contiguo de la marca.
            */}
              <img
                className="wc-shell__brand-mark"
                src={logoUrl}
                alt=""
                aria-hidden="true"
              />
              <span
                className={cx(
                  'wc-shell__brand-name',
                  isCollapsed && 'wc-visually-hidden',
                )}
              >
                {messages.shell.brandName}
              </span>
            </div>

            <nav
              className="wc-shell__nav"
              id="wc-navigation"
              aria-label={messages.shell.navigationLabel}
            >
              {NAV_ITEMS.map((item) => {
                const label = messages.shell.views[item.id];
                const button = renderNavButton(item.id, label, item.icon);

                return isCollapsed ? (
                  <Tooltip key={item.id} label={label} align="end">
                    {button}
                  </Tooltip>
                ) : (
                  <Fragment key={item.id}>{button}</Fragment>
                );
              })}
            </nav>

            {worldNav === undefined ? null : renderWorldNav(worldNav)}

            <div className="wc-shell__rail-footer">
              {isCollapsed ? (
                <Tooltip label={messages.shell.views.settings} align="end">
                  {renderNavButton(
                    'settings',
                    messages.shell.views.settings,
                    <SettingsIcon />,
                  )}
                </Tooltip>
              ) : (
                renderNavButton(
                  'settings',
                  messages.shell.views.settings,
                  <SettingsIcon />,
                )
              )}
              <IconButton
                className="wc-shell__collapse"
                label={collapseLabel}
                tooltip={collapseLabel}
                icon={<CollapseIcon collapsed={isCollapsed} />}
                aria-expanded={!isCollapsed}
                aria-controls="wc-navigation"
                onClick={toggleCollapsed}
              />
            </div>
          </aside>

          <div className="wc-shell__workspace">
            <header className="wc-topbar">
              {backAction === undefined ? null : (
                <IconButton
                  label={backAction.label}
                  icon={<BackIcon />}
                  onClick={backAction.onSelect}
                />
              )}
              <h1 className="wc-topbar__title" title={title}>
                {title}
              </h1>
              <div className="wc-topbar__actions">
                <Tooltip label={messages.shell.searchTrigger}>
                  <button
                    type="button"
                    className="wc-topbar__search"
                    aria-label={messages.shell.searchTrigger}
                    aria-keyshortcuts="Control+K"
                    aria-haspopup="dialog"
                    onClick={onOpenPalette}
                  >
                    <SearchIcon className="wc-topbar__search-icon" />
                    <span className="wc-topbar__search-label">
                      {messages.shell.searchTrigger}
                    </span>
                    {/*
                    El atajo se pinta con `content: attr(data-keys)` para que
                    el texto visible del botón sea solo «Buscar» y su nombre
                    accesible coincida con la etiqueta (regla label-in-name de
                    axe); el atajo se anuncia con `aria-keyshortcuts`.
                  */}
                    <kbd
                      className="wc-topbar__search-kbd"
                      data-keys={messages.shell.searchShortcut}
                      aria-hidden="true"
                    />
                  </button>
                </Tooltip>

                {primaryAction === undefined ? null : (
                  <Button
                    variant="primary"
                    size="md"
                    disabled={primaryAction.disabled}
                    onClick={primaryAction.onSelect}
                  >
                    {primaryAction.label}
                  </Button>
                )}

                {secondaryActions === undefined ||
                secondaryActions.length === 0 ? null : (
                  <Menu
                    label={messages.shell.viewMenuLabel}
                    items={secondaryActions}
                    align="end"
                    triggerTooltip={messages.shell.viewMenuLabel}
                  />
                )}

                <div className="wc-topbar__utilities">
                  <IconButton
                    label={messages.shell.theme.switchLabel(themeLabel)}
                    tooltip={messages.shell.theme.switchLabel(themeLabel)}
                    icon={theme === 'dark' ? <SunIcon /> : <MoonIcon />}
                    onClick={onToggleTheme}
                  />
                </div>
              </div>
            </header>

            {tabs.length === 0 ? null : (
              <div className="wc-shell__tabs">
                <TabStrip
                  items={tabs}
                  activeKey={activeTabKey}
                  label={messages.shell.tabs.label}
                  closeLabel={messages.shell.tabs.close}
                  onActivate={onActivateTab ?? noop}
                  onClose={onCloseTab ?? noop}
                  contextMenu={tabContextMenu}
                />
              </div>
            )}

            <main className="wc-shell__main" id="wc-main" tabIndex={-1}>
              {children}
            </main>
          </div>
        </div>
      </>
    </UpdatesProvider>
  );
}
