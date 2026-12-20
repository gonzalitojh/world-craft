import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';

import type {
  WorldActivityEntry,
  WorldCreateInput,
  WorldDetail,
  WorldSummary,
  WorldUpdateInput,
} from '../shared/contracts/worlds';
import type {
  EntityTypeColor,
  EntityTypeIcon,
  EntityTypeSummary,
} from '../shared/contracts/entity-types';
import type {
  UiPreferences,
  UiPreferencesPatch,
  WorldTabsEntry,
  WorldTabsPreference,
} from '../shared/contracts/preferences';
import type { SearchHit } from '../shared/contracts/search';
import type { WritingChapterSummary } from '../shared/contracts/writing';
import { ToastRegion, Button, type Toast, type ToastTone } from './components';
import { CommandPalette } from './components/command-palette';
import { EntityQuickCreateDialog } from './components/entities/entity-quick-create-dialog';
import { TypeIcon } from './components/entities/type-icon';
import type { MenuItem } from './components/menu';
import { WorldConfirmDialog } from './components/worlds/world-confirm-dialog';
import { WorldDuplicateDialog } from './components/worlds/world-duplicate-dialog';
import { WorldFormDialog } from './components/worlds/world-form-dialog';
import { WorldTransferDialog } from './components/transfer/world-transfer-dialog';
import type { WorldActivityState } from './components/worlds/world-activity-list';
import type { WorldCardActions } from './components/worlds/world-card';
import { useEntityCount } from './hooks/use-entity-count';
import { useMessages } from './i18n/provider';
import { EntitiesPage } from './pages/entities-page';
import { EntityDetailPage } from './pages/entity-detail-page';
import { GraphPage } from './graph/graph-view';
import { MapsPage } from './pages/maps-page';
import { SamplesPage } from './pages/samples-page';
import { SearchPage } from './pages/search-page';
import { SettingsPage } from './pages/settings-page';
import { TrashPage } from './pages/trash-page';
import { WorldPage } from './pages/world-page';
import { WorldsPage, type WorldLibraryState } from './pages/worlds-page';
import {
  AppShell,
  type AppNavView,
  type AppView,
  type ShellPrimaryAction,
  type WorldNav,
} from './shell/app-shell';
import { useUiPreferences } from './preferences/use-ui-preferences';
import { SETTINGS_HASH, isPersistedView, resolveAppView } from './shell/routes';
import type { TabStripItem } from './shell/tab-strip';
import {
  tabKey,
  type TabMeta,
  type WorldSection,
  type WorldTab,
} from './shell/tabs';
import { useShellTabs } from './shell/use-shell-tabs';
import { useWorldTransfer } from './transfer/use-world-transfer';
import { WritingChapterPage } from './writing/writing-chapter-page';
import { WritingPage } from './writing/writing-view';

/**
 * Editor de mapas de producto (#154).
 *
 * Se carga en un chunk aparte para que MapLibre, Terra Draw y su worker no
 * entren en el arranque de la aplicación.
 */
const MapEditorPage = lazy(async () => {
  const module = await import('./pages/map-editor-page');

  return { default: module.MapEditorPage };
});

class MapEditorBoundary extends Component<
  { readonly fallback: ReactNode; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError(): { readonly failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

type DialogState =
  | { readonly kind: 'create' }
  | { readonly kind: 'edit'; readonly world: WorldDetail }
  | { readonly kind: 'duplicate'; readonly world: WorldSummary }
  | { readonly kind: 'archive'; readonly world: WorldSummary }
  | { readonly kind: 'restore'; readonly world: WorldSummary }
  | { readonly kind: 'delete'; readonly world: WorldSummary }
  | null;

/** Vista del shell que muestra la sección de la pestaña base del mundo. */
const SECTION_VIEWS: Readonly<Record<WorldSection, AppView>> = {
  summary: 'world',
  entities: 'entities',
  maps: 'maps',
  graph: 'graph',
  writing: 'writing',
};

/** Vista del shell que representa cada pestaña abierta. */
function viewOfTab(tab: WorldTab): AppView {
  switch (tab.kind) {
    case 'world':
      return SECTION_VIEWS[tab.section];
    case 'entity':
      return 'entity';
    case 'map':
      return 'map';
    case 'chapter':
      return 'writing-chapter';
  }
}

/**
 * Vista global fuera de la tira de pestañas.
 *
 * El selector de mundo, Papelera y Ajustes son destinos globales; Búsqueda y
 * Muestras siguen siendo efímeras y tampoco abren pestaña.
 */
type GlobalView = Extract<
  AppView,
  'worlds' | 'trash' | 'settings' | 'search' | 'samples'
>;

/**
 * Última ubicación anterior a Ajustes.
 *
 * Guarda la vista global, el mundo actual y la pestaña activa para que Atrás
 * devuelva exactamente a donde estaba el usuario. Solo vive una entrada: abrir
 * Ajustes varias veces no apila historial.
 */
interface SettingsOrigin {
  /** Vista global previa; null si el usuario estaba en un mundo. */
  readonly globalView: Exclude<GlobalView, 'settings'> | null;
  readonly worldId: string | null;
  readonly activeKey: string | null;
}

/** Tira vacía estable mientras hay una vista global o ningún mundo. */
const NO_TABS: readonly TabStripItem[] = [];

/**
 * Pestaña de elemento de un mundo: ficha o mapa.
 *
 * Es el subconjunto de `WorldTab` que pinta la tira. La pestaña base
 * (`world`) sigue siendo el ancla interna del modelo y del snapshot
 * persistido, pero no es un ítem visible de la tira (#286).
 */
type ElementTab = Exclude<WorldTab, { readonly kind: 'world' }>;

/**
 * Icono decorativo de las pestañas de mapa: mapa plegado de tres paneles.
 *
 * SVG propio de este módulo para no reutilizar los iconos del shell o de los
 * resultados de búsqueda. Decorativo: el nombre accesible lo pone el título
 * del ítem de la tira.
 */
function MapTabIcon() {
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
      <path d="M3.5 7.5L9 5.5l6 2.5 5.5-2v11l-5.5 2-6-2.5-5.5 2Z" />
      <path d="M9 5.5v11M15 8v11" />
    </svg>
  );
}

/**
 * Icono decorativo de una pestaña de elemento según su tipo.
 *
 * El mapa usa su SVG propio; las fichas, el icono de su tipo. `scroll` es el
 * icono genérico de respaldo de las fichas sin tipo conocido: cuando no hay
 * metadato de icono o este no pertenece al catálogo de tipos.
 */
function tabIconOf(tab: ElementTab, meta: TabMeta | undefined): ReactNode {
  switch (tab.kind) {
    case 'map':
      return <MapTabIcon />;
    case 'chapter':
      return <TypeIcon name="book-open" />;
    case 'entity': {
      const icon = meta?.icon;

      // 'world', 'map' y 'chapter' no son iconos de tipo de ficha: solo se
      // pintan los que pertenecen al catálogo de tipos.
      if (
        icon !== undefined &&
        icon !== 'world' &&
        icon !== 'map' &&
        icon !== 'chapter'
      ) {
        return <TypeIcon name={icon} />;
      }

      return <TypeIcon name="scroll" />;
    }
  }
}

/** Estado del mundo actual cargado para el área de trabajo. */
interface SelectedWorld {
  /** Mundo al que pertenece el estado; null antes de la primera carga. */
  readonly worldId: string | null;
  readonly world: WorldDetail | null;
  readonly state: WorldLibraryState;
  readonly activity: readonly WorldActivityEntry[];
  readonly activityState: WorldActivityState;
}

/** Estado inicial sin mundo seleccionado. */
const EMPTY_SELECTED_WORLD: SelectedWorld = {
  worldId: null,
  world: null,
  state: 'ready',
  activity: [],
  activityState: 'ready',
};

export interface AppProps {
  /** Snapshot leído antes del primer render (Claro si falló el bootstrap). */
  readonly initialPreferences: UiPreferences;
}

/** Espera antes de escribir el snapshot de pestañas: los clics se agrupan. */
const WORLD_TABS_PERSIST_DELAY_MS = 250;

/**
 * Persiste el snapshot de pestañas con un debounce corto.
 *
 * Cada cambio reinicia la espera para no escribir en cada clic de pestaña, y
 * al desmontar se vacía lo pendiente: cambiar de mundo justo antes de cerrar
 * no pierde el último snapshot.
 */
function useWorldTabsPersistence(
  update: (patch: UiPreferencesPatch) => void,
): (snapshot: WorldTabsPreference) => void {
  const updateRef = useRef(update);
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<WorldTabsPreference | null>(null);

  useEffect(() => {
    updateRef.current = update;
  }, [update]);

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const pending = pendingRef.current;
    pendingRef.current = null;

    if (pending !== null) {
      updateRef.current({ worldTabs: pending });
    }
  }, []);

  useEffect(() => flush, [flush]);

  return useCallback(
    (snapshot: WorldTabsPreference) => {
      pendingRef.current = snapshot;

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }

      timerRef.current = window.setTimeout(flush, WORLD_TABS_PERSIST_DELAY_MS);
    },
    [flush],
  );
}

/**
 * Raíz del renderer.
 *
 * Mantiene la vista, la biblioteca de mundos y los diálogos. El tema, el rail
 * y la vista de ficha viven en el hook de preferencias persistidas. La API de
 * mundos vive en el preload y devuelve `IpcResult`; aquí se traduce a estado de
 * interfaz, avisos y recargas. Todas las consultas de actividad llegan ya
 * filtradas por mundo desde el proceso principal.
 */
export function App({ initialPreferences }: AppProps) {
  const messages = useMessages();
  const { worlds: api, entities: entitiesApi } = window.worldCraft;
  const {
    preferences,
    update: updatePreferences,
    toggleTheme,
    reset: resetPreferences,
  } = useUiPreferences(initialPreferences);

  const [worlds, setWorlds] = useState<readonly WorldSummary[]>([]);
  const [libraryState, setLibraryState] =
    useState<WorldLibraryState>('loading');

  // El snapshot guardado solo se adopta cuando la biblioteca ya cargó: un
  // mundo borrado se descarta antes de hidratar en lugar de restaurar una
  // pestaña huérfana. Mientras carga no hay decisión (`undefined`); sin
  // snapshot el estado queda vacío y el selector decide.
  const initialWorldTabs = useMemo<WorldTabsPreference | null | undefined>(
    () => {
      if (libraryState !== 'ready') {
        return undefined;
      }

      const stored = preferences.worldTabs;

      if (stored === null) {
        return null;
      }

      const knownWorldIds = new Set(worlds.map((world) => world.id));
      const entries: Record<string, WorldTabsEntry> = {};

      for (const [worldId, entry] of Object.entries(stored.entries)) {
        if (knownWorldIds.has(worldId)) {
          entries[worldId] = entry;
        }
      }

      return {
        currentWorldId:
          stored.currentWorldId !== null &&
          knownWorldIds.has(stored.currentWorldId)
            ? stored.currentWorldId
            : null,
        entries,
      };
    },
    [libraryState, preferences.worldTabs, worlds],
  );

  const persistWorldTabs = useWorldTabsPersistence(updatePreferences);

  const {
    currentWorldId,
    activeTab,
    activeKey,
    tabs: openTabs,
    meta: tabMeta,
    selectWorld,
    openTab,
    updateTabMeta,
    activateTab,
    setSection,
    requestCloseTab,
    requestCloseAllTabs,
    requestCloseOtherTabs,
    removeWorld,
  } = useShellTabs({
    initial: initialWorldTabs,
    onChange: persistWorldTabs,
  });
  // Vista global fuera de la tira: el selector de mundo arranca la aplicación
  // y Búsqueda y Muestras siguen siendo efímeras. null muestra el mundo actual.
  const [globalView, setGlobalView] = useState<GlobalView | null>(() => {
    const routed = resolveAppView(window.location.hash);

    return routed === 'settings' || routed === 'samples' ? routed : 'worlds';
  });
  const view: AppView =
    globalView ?? (activeTab === undefined ? 'worlds' : viewOfTab(activeTab));
  // Los ids de documento salen siempre de la pestaña activa: la pestaña es la
  // única fuente de verdad y la vista se deriva de ella.
  const selectedWorldId = currentWorldId;
  const entityId = activeTab?.kind === 'entity' ? activeTab.entityId : null;
  const selectedMapId = activeTab?.kind === 'map' ? activeTab.mapId : null;
  const chapterTab = activeTab?.kind === 'chapter' ? activeTab : null;
  // Recuento de fichas del mundo activo para el grupo contextual del rail.
  const entityCountRefreshKey = `${activeKey ?? ''}:${view}`;
  const worldEntityCount = useEntityCount(
    selectedWorldId,
    entityCountRefreshKey,
  );
  const [toasts, setToasts] = useState<readonly Toast[]>([]);
  const nextToastId = useRef(0);

  // Espejo síncrono del mundo activo: los flujos que abren una ficha o un mapa
  // justo después de su mundo lo leen en el mismo tick del evento.
  const selectedWorldIdRef = useRef<string | null>(null);
  const [selected, setSelected] = useState<SelectedWorld>(
    EMPTY_SELECTED_WORLD,
  );
  // El estado cargado solo representa a la pestaña activa: mientras llega el
  // mundo nuevo se muestra la carga, nunca el detalle anterior.
  const selectedIsCurrent = selected.worldId === selectedWorldId;
  const activeWorld = selectedIsCurrent ? selected.world : null;
  const worldState: WorldLibraryState = selectedIsCurrent
    ? selected.state
    : selectedWorldId === null
      ? 'ready'
      : 'loading';
  const worldActivity = selectedIsCurrent ? selected.activity : [];
  const worldActivityState: WorldActivityState = selectedIsCurrent
    ? selected.activityState
    : selectedWorldId === null
      ? 'ready'
      : 'loading';

  const [reloadToken, setReloadToken] = useState(0);
  // Token que dispara la restauración de foco tras un cierre masivo: el
  // cierre se resuelve en el mismo evento y aún no se puede leer la pestaña
  // activa resultante.
  const [tabCloseFocusToken, setTabCloseFocusToken] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteKey, setPaletteKey] = useState(0);
  const [searchSeed, setSearchSeed] = useState('');
  const [searchKey, setSearchKey] = useState(0);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickKey, setQuickKey] = useState(0);
  const [quickWorldId, setQuickWorldId] = useState<string | null>(null);
  const [quickTypes, setQuickTypes] = useState<readonly EntityTypeSummary[]>(
    [],
  );
  const [quickTypesLoading, setQuickTypesLoading] = useState(false);
  const [quickPending, setQuickPending] = useState(false);

  const [dialog, setDialog] = useState<DialogState>(null);
  const [pending, setPending] = useState(false);
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const openRequest = useRef(0);

  const firstRender = useRef(true);

  useEffect(() => {
    selectedWorldIdRef.current = selectedWorldId;
  }, [selectedWorldId]);

  // `lastView` solo memoriza vistas de producto. Se omite el montaje para no
  // pisar lo persistido por la sesión anterior sin una navegación real.
  const lastPersistedView = useRef<AppView | null>(view);

  useEffect(() => {
    if (!isPersistedView(view) || lastPersistedView.current === view) {
      return;
    }

    lastPersistedView.current = view;
    updatePreferences({ lastView: view });
  }, [updatePreferences, view]);

  useEffect(() => {
    // No se roba el foco al arrancar: el primer Tab debe mostrar el enlace de
    // salto. Solo se enfoca el contenido cuando el usuario cambia de vista
    // o de pestaña activa (abrir otra ficha o mapa sin cambiar de vista
    // también cuenta como navegación), y tampoco hay salto de scroll.
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }

    const main = document.getElementById('wc-main');

    if (view === 'search') {
      main?.querySelector<HTMLElement>('input[type="search"]')?.focus();
    } else {
      main?.focus();
    }

    // La vista nueva empieza arriba del todo: se reinicia la ventana y el
    // contenedor principal (hoy sin overflow propio, pero destino posible
    // del scroll). El desplazamiento es instantáneo y sin animación, así
    // que no depende de `prefers-reduced-motion`. Va después de decidir el
    // foco para no pelearse con él. `scrollTo` puede no existir en algunos
    // entornos; el ajuste directo de `scrollTop`/`scrollLeft` lo cubre.
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

    if (main !== null) {
      main.scrollTo?.({ top: 0, left: 0, behavior: 'instant' });
      main.scrollTop = 0;
      main.scrollLeft = 0;
    }
  }, [activeKey, view]);

  // Tras un cierre masivo, la pestaña activa resultante puede ser la base
  // (sin ítem visible en la tira): se devuelve el foco a la pestaña activa o
  // al contenido principal. El token evita leer el estado antes de que el
  // cierre se haya aplicado.
  useEffect(() => {
    if (tabCloseFocusToken === 0) {
      return;
    }

    const activeTabElement = document.querySelector<HTMLElement>(
      '.wc-tab-strip [role="tab"][aria-selected="true"]',
    );

    if (activeTabElement !== null) {
      activeTabElement.focus();
      return;
    }

    document.getElementById('wc-main')?.focus();
  }, [tabCloseFocusToken]);

  const notify = useCallback((tone: ToastTone, message: string) => {
    nextToastId.current += 1;
    setToasts((current) => [
      ...current,
      { id: `wc-toast-${nextToastId.current}`, tone, message },
    ]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  /**
   * Sustituye el hash interno de la ventana sin disparar `hashchange`.
   *
   * Refleja en la URL solo la vista que lo necesita (Ajustes) y lo retira al
   * salir, para que recargar la ventana no restaure otra pantalla.
   */
  const replaceInternalHash = useCallback((hash: string): void => {
    if (window.location.hash === hash) {
      return;
    }

    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}${hash}`,
    );
  }, []);

  /**
   * Muestra una vista global o vuelve al mundo actual con `null`.
   *
   * Solo Ajustes conserva hash propio (`#/settings`) para poder recargar o
   * restaurar la ventana; el resto de vistas retira el hash interno al salir.
   * Búsqueda y Muestras son efímeras: no abren pestaña.
   */
  const showGlobalView = useCallback(
    (next: GlobalView | null) => {
      setGlobalView(next);
      replaceInternalHash(next === 'settings' ? SETTINGS_HASH : '');
    },
    [replaceInternalHash],
  );

  // Última pantalla anterior a Ajustes. El efecto no captura mientras Ajustes
  // está abierta: reabrirla conserva el mismo origen en vez de apilar pasos.
  const settingsOrigin = useRef<SettingsOrigin | null>(null);

  useEffect(() => {
    if (globalView === 'settings') {
      return;
    }

    settingsOrigin.current = {
      globalView,
      worldId: currentWorldId,
      activeKey,
    };
  }, [activeKey, currentWorldId, globalView]);

  /**
   * Vuelve desde Ajustes a la ubicación anterior.
   *
   * Restaura la vista global o el mundo con su pestaña activa. Sin origen (por
   * ejemplo, un enlace directo a `#/settings`) o con un mundo que ya no existe,
   * cae al selector de mundo.
   */
  const closeSettings = useCallback((): void => {
    const origin = settingsOrigin.current;

    settingsOrigin.current = null;

    if (origin === null) {
      showGlobalView('worlds');
      return;
    }

    if (origin.globalView !== null) {
      showGlobalView(origin.globalView);
      return;
    }

    if (
      origin.worldId !== null &&
      worlds.some((world) => world.id === origin.worldId)
    ) {
      showGlobalView(null);
      selectWorld(origin.worldId);

      if (origin.activeKey !== null) {
        activateTab(origin.activeKey);
      }

      return;
    }

    showGlobalView('worlds');
  }, [activateTab, selectWorld, showGlobalView, worlds]);

  useEffect(() => {
    const handleHashChange = (): void => {
      const routed = resolveAppView(window.location.hash);

      if (routed === 'samples') {
        setGlobalView('samples');
        return;
      }

      if (routed === 'settings') {
        setGlobalView('settings');
        return;
      }

      // Cualquier hash desconocido vuelve al selector de mundo; nunca a una
      // vista interna.
      showGlobalView('worlds');
    };

    window.addEventListener('hashchange', handleHashChange);

    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [showGlobalView]);

  const openPalette = useCallback(() => {
    // La clave remonta la paleta para que cada apertura empiece con la
    // consulta y la selección limpias, sin estado que se arrastre.
    setPaletteKey((current) => current + 1);
    setPaletteOpen(true);
  }, []);

  useEffect(() => {
    const isEditable = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) {
        return false;
      }

      return (
        target.isContentEditable ||
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT'
      );
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      const isShortcut =
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'k';

      if (!isShortcut || paletteOpen) {
        return;
      }

      // No se secuestra el atajo mientras el usuario escribe ni dentro de un
      // diálogo modal: ahí Ctrl+K puede pertenecer al editor o al formulario.
      if (isEditable(event.target) || document.querySelector('dialog[open]')) {
        return;
      }

      event.preventDefault();
      openPalette();
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [paletteOpen, openPalette]);

  const refreshLibrary = useCallback(async (): Promise<
    readonly WorldSummary[] | null
  > => {
    const worldList = await api.list();

    if (!worldList.ok) {
      setLibraryState('error');
      return null;
    }

    setWorlds(worldList.data);
    setLibraryState('ready');
    return worldList.data;
  }, [api]);

  const transfer = useWorldTransfer({
    onNotify: notify,
    onImported: () => {
      void refreshLibrary();
    },
  });

  useEffect(() => {
    let active = true;

    void api.list().then((worldList) => {
      if (!active) {
        return;
      }

      if (!worldList.ok) {
        setLibraryState('error');
        return;
      }

      setWorlds(worldList.data);
      setLibraryState('ready');
    });

    return () => {
      active = false;
    };
  }, [api]);

  const retryLibrary = useCallback(() => {
    setLibraryState('loading');
    void refreshLibrary();
  }, [refreshLibrary]);

  /**
   * Revalida la biblioteca y el destino recordado tras una purga o restauración.
   *
   * Nunca navega ni rompe la vista activa: si el mundo seleccionado desaparece,
   * se limpia; si la ficha recordada ya no existe, el destino baja al mundo.
   */
  const handleLibraryChanged = useCallback(async () => {
    const list = await refreshLibrary();

    if (list === null) {
      return;
    }

    const location = preferences.recentLocation;

    if (
      location !== null &&
      !list.some((world) => world.id === location.worldId)
    ) {
      updatePreferences({ recentLocation: null });
    } else if (location?.kind === 'entity') {
      const detail = await entitiesApi.get({
        worldId: location.worldId,
        id: location.entityId,
      });

      if (detail.ok && detail.data === null) {
        updatePreferences({
          recentLocation: { kind: 'world', worldId: location.worldId },
        });
      }
    }

    // Un mundo purgado desde la papelera desaparece de la lista: sus pestañas
    // se olvidan para no dejar vistas huérfanas apuntando a un id que ya no
    // existe. Si era el mundo actual, la aplicación vuelve al selector.
    const knownWorldIds = new Set(list.map((world) => world.id));
    const storedWorldIds = Object.keys(preferences.worldTabs?.entries ?? {});

    for (const worldId of storedWorldIds) {
      if (!knownWorldIds.has(worldId)) {
        removeWorld(worldId);
      }
    }

    if (currentWorldId !== null && !knownWorldIds.has(currentWorldId)) {
      removeWorld(currentWorldId);
    }
  }, [
    currentWorldId,
    entitiesApi,
    preferences.recentLocation,
    preferences.worldTabs,
    refreshLibrary,
    removeWorld,
    updatePreferences,
  ]);

  useEffect(() => {
    if (!quickOpen) {
      return;
    }

    const targetWorldId =
      quickWorldId ?? selectedWorldId ?? worlds[0]?.id ?? null;

    if (targetWorldId === null) {
      return;
    }

    let active = true;

    void window.worldCraft.entityTypes.list(targetWorldId).then((result) => {
      if (!active) {
        return;
      }

      setQuickTypes(result.ok ? result.data : []);
      setQuickTypesLoading(false);
    });

    return () => {
      active = false;
    };
  }, [quickOpen, quickWorldId, selectedWorldId, worlds]);

  /**
   * Selecciona un mundo y muestra su área de trabajo.
   *
   * El detalle lo carga el efecto de selección al cambiar el mundo actual;
   * reseleccionar el mismo mundo fuerza otra carga para los reintentos. El
   * espejo síncrono se fija aquí para que la búsqueda o la creación rápida
   * puedan abrir después una ficha o un mapa del mismo mundo sin esperar al
   * render. Cambiar de mundo solo ocurre desde el selector o estos flujos.
   */
  const openWorld = useCallback(
    (id: string) => {
      selectedWorldIdRef.current = id;
      updatePreferences({ recentLocation: { kind: 'world', worldId: id } });
      showGlobalView(null);
      selectWorld(id);

      if (id === currentWorldId) {
        setReloadToken((current) => current + 1);
      }
    },
    [currentWorldId, selectWorld, showGlobalView, updatePreferences],
  );

  // Carga del mundo activo: la pestaña manda y el detalle se pide al cambiar de
  // mundo. `reloadToken` fuerza una recarga para reintentos. El estado de carga
  // se deriva en el render, así que el efecto solo escribe con la respuesta.
  useEffect(() => {
    openRequest.current += 1;
    const request = openRequest.current;

    if (selectedWorldId === null) {
      return;
    }

    let active = true;

    void Promise.all([
      api.get(selectedWorldId),
      api.listActivity({ worldId: selectedWorldId, limit: 12 }),
    ]).then(([detail, activityList]) => {
      // Un cambio de pestaña posterior descarta esta respuesta obsoleta.
      if (!active || request !== openRequest.current) {
        return;
      }

      setSelected({
        worldId: selectedWorldId,
        world: detail.ok && detail.data !== null ? detail.data : null,
        state: detail.ok && detail.data !== null ? 'ready' : 'error',
        activity: activityList.ok ? activityList.data : [],
        activityState: activityList.ok ? 'ready' : 'error',
      });
    });

    return () => {
      active = false;
    };
  }, [api, selectedWorldId, reloadToken]);

  const refreshSelected = useCallback(async () => {
    if (selectedWorldId === null) {
      return;
    }

    const request = openRequest.current;
    const [detail, activityList] = await Promise.all([
      api.get(selectedWorldId),
      api.listActivity({ worldId: selectedWorldId, limit: 12 }),
    ]);

    if (request !== openRequest.current) {
      return;
    }

    setSelected((current) => {
      if (current.worldId !== selectedWorldId) {
        return current;
      }

      return {
        worldId: selectedWorldId,
        world:
          detail.ok && detail.data !== null ? detail.data : current.world,
        state: detail.ok && detail.data !== null ? 'ready' : 'error',
        activity: activityList.ok ? activityList.data : current.activity,
        activityState: activityList.ok ? 'ready' : 'error',
      };
    });
  }, [api, selectedWorldId]);

  const refreshSelectedActivity = useCallback(async () => {
    if (selectedWorldId === null) {
      return;
    }

    setSelected((current) =>
      current.worldId === selectedWorldId
        ? { ...current, activityState: 'loading' }
        : current,
    );
    const request = openRequest.current;
    const result = await api.listActivity({
      worldId: selectedWorldId,
      limit: 12,
    });

    if (request !== openRequest.current) {
      return;
    }

    setSelected((current) => {
      if (current.worldId !== selectedWorldId) {
        return current;
      }

      return result.ok
        ? { ...current, activity: result.data, activityState: 'ready' }
        : { ...current, activityState: 'error' };
    });
  }, [api, selectedWorldId]);

  /**
   * Persiste la portada desde la página del mundo.
   *
   * El proceso principal devuelve el mundo actualizado: la cabecera se repinta
   * sin esperar otra lectura y la biblioteca y la actividad se refrescan. Un
   * fallo no cambia la portada anterior; solo se anuncia el error.
   */
  const setWorldCover = useCallback(
    async (assetId: string | null) => {
      if (selectedWorldId === null) {
        return;
      }

      const request = openRequest.current;
      const result = await api.setCover({ worldId: selectedWorldId, assetId });

      if (request !== openRequest.current) {
        return;
      }

      if (!result.ok || result.data === null) {
        notify(
          'error',
          assetId === null
            ? messages.worlds.cover.removeError
            : messages.worlds.cover.updateError,
        );
        return;
      }

      setSelected((current) =>
        current.worldId === selectedWorldId
          ? { ...current, world: result.data, state: 'ready' }
          : current,
      );
      notify(
        'success',
        assetId === null
          ? messages.worlds.cover.removedNotice
          : messages.worlds.cover.updated,
      );
      await refreshLibrary();
      await refreshSelectedActivity();
    },
    [
      api,
      messages,
      notify,
      refreshLibrary,
      refreshSelectedActivity,
      selectedWorldId,
    ],
  );

  /** Muestra la sección de fichas en la pestaña base del mundo actual. */
  const openEntities = useCallback(() => {
    if (selectedWorldIdRef.current === null) {
      return;
    }

    showGlobalView(null);
    setSection('entities');
  }, [setSection, showGlobalView]);

  /**
   * Muestra la sección de mapas del mundo activo.
   *
   * El destino recordado baja a mundo: el mapa concreto no se persiste en
   * #153, así que nunca se intenta abrir un id caducado.
   */
  const openMaps = useCallback(() => {
    const worldId = selectedWorldIdRef.current;

    if (worldId === null) {
      return;
    }

    updatePreferences({ recentLocation: { kind: 'world', worldId } });
    showGlobalView(null);
    setSection('maps');
  }, [setSection, showGlobalView, updatePreferences]);

  const openMap = useCallback(
    (id: string, descriptor?: { readonly name: string }) => {
      const worldId = selectedWorldIdRef.current;

      if (worldId === null) {
        return;
      }

      updatePreferences({ recentLocation: { kind: 'world', worldId } });
      showGlobalView(null);
      const tab: WorldTab = { kind: 'map', worldId, mapId: id };
      openTab(tab);

      // Si la lista aporta el nombre, la pestaña lo muestra de inmediato;
      // sin descriptor (p. ej. desde búsqueda) conserva el título genérico.
      if (descriptor !== undefined) {
        updateTabMeta(tabKey(tab), { title: descriptor.name, icon: 'map' });
      }
    },
    [openTab, showGlobalView, updatePreferences, updateTabMeta],
  );

  const openChapter = useCallback(
    (chapter: WritingChapterSummary) => {
      const worldId = selectedWorldIdRef.current;

      if (worldId === null) {
        return;
      }

      // El destino recordado baja a mundo: el contrato no guarda capítulos,
      // pero abrir uno no debe dejar «Continuar» apuntando a otra pantalla.
      updatePreferences({ recentLocation: { kind: 'world', worldId } });
      showGlobalView(null);
      const tab: WorldTab = {
        kind: 'chapter',
        worldId,
        bookId: chapter.bookId,
        chapterId: chapter.id,
      };
      openTab(tab);
      updateTabMeta(tabKey(tab), { title: chapter.title, icon: 'chapter' });
    },
    [openTab, showGlobalView, updatePreferences, updateTabMeta],
  );

  const openEntity = useCallback(
    (
      id: string,
      descriptor?: {
        readonly name: string;
        readonly typeIcon: EntityTypeIcon;
        readonly typeColor: EntityTypeColor;
      },
    ) => {
      const worldId = selectedWorldIdRef.current;

      if (worldId === null) {
        return;
      }

      updatePreferences({
        recentLocation: {
          kind: 'entity',
          worldId,
          entityId: id,
          entityName: null,
        },
      });
      showGlobalView(null);
      const tab: WorldTab = { kind: 'entity', worldId, entityId: id };
      openTab(tab);

      // La pestaña nace con nombre, icono y color de la lista sin esperar a
      // que la ficha cargue; sin descriptor la completa `handleEntityLoaded`.
      if (descriptor !== undefined) {
        updateTabMeta(tabKey(tab), {
          title: descriptor.name,
          icon: descriptor.typeIcon,
          color: descriptor.typeColor,
        });
      }
    },
    [openTab, showGlobalView, updatePreferences, updateTabMeta],
  );

  /** Muestra el grafo del mundo activo en la pestaña base. */
  const openGraph = useCallback(() => {
    if (selectedWorldIdRef.current === null) {
      return;
    }

    showGlobalView(null);
    setSection('graph');
  }, [setSection, showGlobalView]);

  /** Muestra Escritura del mundo activo en la pestaña base. */
  const openWriting = useCallback(() => {
    if (selectedWorldIdRef.current === null) {
      return;
    }

    showGlobalView(null);
    setSection('writing');
  }, [setSection, showGlobalView]);

  /** Vuelve al resumen en la pestaña base sin recargar el mundo. */
  const openSummary = useCallback(() => {
    showGlobalView(null);
    setSection('summary');
  }, [setSection, showGlobalView]);

  /**
   * Navega desde un enlace de la descripción del mundo.
   *
   * Se valida en el proceso principal con `entities.get` porque el enlace pudo
   * quedar roto por un borrado. Un fallo de transporte no demuestra que la ficha
   * haya desaparecido y se muestra un error genérico.
   */
  const openWorldDescriptionEntity = useCallback(
    async (entityId: string) => {
      const worldId = selectedWorldIdRef.current;

      if (worldId === null) {
        notify('error', messages.worlds.detail.descriptionLinkMissing);
        return;
      }

      const result = await entitiesApi.get({ worldId, id: entityId });

      if (!result.ok) {
        notify('error', messages.entities.notices.failed);
        return;
      }

      if (result.data === null) {
        notify('error', messages.worlds.detail.descriptionLinkMissing);
        return;
      }

      openEntity(entityId);
    },
    [entitiesApi, messages, notify, openEntity],
  );

  /**
   * Completa el nombre de la ficha recordada y los metadatos de su pestaña
   * (nombre, icono y color del tipo) cuando su página termina de cargarla.
   */
  const handleEntityLoaded = useCallback(
    (entity: {
      readonly id: string;
      readonly name: string;
      readonly typeIcon: EntityTypeIcon;
      readonly typeColor: EntityTypeColor;
    }) => {
      const location = preferences.recentLocation;

      if (
        location?.kind === 'entity' &&
        location.entityId === entity.id &&
        location.entityName !== entity.name
      ) {
        updatePreferences({
          recentLocation: { ...location, entityName: entity.name },
        });
      }

      // Actualiza solo la pestaña de esta ficha (coincide por mundo y entidad);
      // al repetirse el efecto tras un renombrado guardado refresca el título.
      const worldId = selectedWorldIdRef.current;

      if (worldId !== null) {
        updateTabMeta(
          tabKey({ kind: 'entity', worldId, entityId: entity.id }),
          {
            title: entity.name,
            icon: entity.typeIcon,
            color: entity.typeColor,
          },
        );
      }
    },
    [preferences.recentLocation, updatePreferences, updateTabMeta],
  );

  /** Limpia o degrada el destino y cierra la pestaña al borrar una ficha. */
  const handleEntityRemoved = useCallback(
    (removedId: string) => {
      const location = preferences.recentLocation;

      if (location?.kind === 'entity' && location.entityId === removedId) {
        updatePreferences({ recentLocation: null });
      }

      // Cierra la pestaña de la ficha borrada para no dejar un título colgado.
      const worldId = selectedWorldIdRef.current;

      if (worldId !== null) {
        requestCloseTab(
          tabKey({ kind: 'entity', worldId, entityId: removedId }),
        );
      }
    },
    [preferences.recentLocation, updatePreferences, requestCloseTab],
  );

  // Con la biblioteca lista se valida el destino persistido: se refresca el
  // nombre de la ficha y se limpia o degrada si ya no existe. Mientras carga no
  // se toca nada y `lastView` nunca dispara navegación.
  useEffect(() => {
    if (libraryState !== 'ready') {
      return;
    }

    const location = preferences.recentLocation;

    if (location === null) {
      return;
    }

    if (!worlds.some((world) => world.id === location.worldId)) {
      updatePreferences({ recentLocation: null });
      return;
    }

    if (location.kind !== 'entity') {
      return;
    }

    let active = true;

    void entitiesApi
      .get({ worldId: location.worldId, id: location.entityId })
      .then((result) => {
        if (!active) {
          return;
        }

        // Un error de transporte no demuestra que la ficha haya desaparecido:
        // solo se degrada cuando el proceso principal confirma que no existe.
        if (!result.ok) {
          return;
        }

        if (result.data === null) {
          updatePreferences({
            recentLocation: { kind: 'world', worldId: location.worldId },
          });
          return;
        }

        if (result.data.name !== location.entityName) {
          updatePreferences({
            recentLocation: { ...location, entityName: result.data.name },
          });
        }
      });

    return () => {
      active = false;
    };
  }, [
    entitiesApi,
    libraryState,
    preferences.recentLocation,
    updatePreferences,
    worlds,
  ]);

  const openSearchPage = useCallback(
    (query: string) => {
      setSearchSeed(query);
      setSearchKey((current) => current + 1);
      showGlobalView('search');
    },
    [showGlobalView],
  );

  const openSearchHit = useCallback(
    async (hit: SearchHit) => {
      if (hit.kind === 'world') {
        openWorld(hit.sourceId);
        return;
      }

      openWorld(hit.worldId);

      if (hit.kind === 'map') {
        openMap(hit.sourceId);
        return;
      }

      const entityTargetId =
        hit.kind === 'entity' ? hit.sourceId : hit.contextId;

      if (entityTargetId !== null) {
        openEntity(entityTargetId);
      }
    },
    [openEntity, openMap, openWorld],
  );

  const openQuickCreate = useCallback(() => {
    setQuickWorldId(selectedWorldId);
    setQuickTypes([]);
    setQuickTypesLoading(true);
    setQuickKey((current) => current + 1);
    setQuickOpen(true);
  }, [selectedWorldId]);

  const rebuildSearchIndex = useCallback(async () => {
    const result = await window.worldCraft.search.rebuild();

    if (result.ok) {
      notify('success', messages.search.rebuilt(result.data.documents));
    } else {
      notify('error', messages.search.rebuildError);
    }
  }, [messages, notify]);

  const openDialog = useCallback((next: Exclude<DialogState, null>) => {
    const active = document.activeElement;
    dialogTrigger.current = active instanceof HTMLElement ? active : null;
    setDialog(next);
  }, []);

  const openEdit = useCallback(
    async (world: WorldSummary) => {
      const result = await api.get(world.id);

      if (result.ok && result.data !== null) {
        openDialog({ kind: 'edit', world: result.data });
        return;
      }

      notify('error', messages.worlds.notices.notFound);
    },
    [api, messages, notify, openDialog],
  );

  const restoreDialogFocus = useCallback(
    (mode: 'trigger' | 'main' = 'trigger') => {
      const trigger = dialogTrigger.current;
      dialogTrigger.current = null;

      if (
        mode === 'trigger' &&
        trigger !== null &&
        document.contains(trigger)
      ) {
        trigger.focus();
        return;
      }

      document.getElementById('wc-main')?.focus();
    },
    [],
  );

  /**
   * Desmonta el diálogo de forma síncrona y devuelve el foco.
   *
   * El `<dialog>` modal hace inerte el fondo mientras existe; si se enfoca el
   * disparador antes de que React lo desmonte, `focus()` no hace nada. Por eso
   * se fuerza el commit y solo después se mueve el foco.
   */
  const closeDialogNow = useCallback(
    (mode: 'trigger' | 'main' = 'trigger') => {
      flushSync(() => {
        setDialog(null);
      });
      restoreDialogFocus(mode);
    },
    [restoreDialogFocus],
  );

  const handleCloseDialog = useCallback(() => {
    if (!pending) {
      closeDialogNow();
    }
  }, [pending, closeDialogNow]);

  const closeDialogAfterSuccess = useCallback(
    (mode: 'trigger' | 'main' = 'trigger') => {
      closeDialogNow(mode);
    },
    [closeDialogNow],
  );

  const submitCreate = useCallback(
    async (input: WorldCreateInput | WorldUpdateInput): Promise<boolean> => {
      if (pending || 'id' in input) {
        return false;
      }

      setPending(true);
      const result = await api.create(input);
      setPending(false);

      if (!result.ok) {
        notify(
          'error',
          result.error.code === 'INVALID_INPUT'
            ? messages.worlds.notices.invalid
            : messages.worlds.notices.failed,
        );
        return false;
      }

      closeDialogAfterSuccess('main');
      notify('success', messages.worlds.notices.created(result.data.name));
      await refreshLibrary();
      openWorld(result.data.id);
      return true;
    },
    [
      api,
      messages,
      notify,
      openWorld,
      pending,
      refreshLibrary,
      closeDialogAfterSuccess,
    ],
  );

  const submitEdit = useCallback(
    async (input: WorldCreateInput | WorldUpdateInput): Promise<boolean> => {
      if (pending || !('id' in input)) {
        return false;
      }

      setPending(true);
      const result = await api.update(input);
      setPending(false);

      if (!result.ok) {
        notify(
          'error',
          result.error.code === 'INVALID_INPUT'
            ? messages.worlds.notices.invalid
            : messages.worlds.notices.failed,
        );
        return false;
      }

      if (result.data === null) {
        notify('error', messages.worlds.notices.notFound);
        return false;
      }

      closeDialogAfterSuccess();
      notify('success', messages.worlds.notices.updated(result.data.name));
      await refreshLibrary();
      await refreshSelected();
      return true;
    },
    [
      api,
      messages,
      notify,
      pending,
      refreshLibrary,
      refreshSelected,
      closeDialogAfterSuccess,
    ],
  );

  const submitDuplicate = useCallback(
    async (name: string): Promise<boolean> => {
      if (pending || dialog?.kind !== 'duplicate') {
        return false;
      }

      setPending(true);
      const result = await api.duplicate({ id: dialog.world.id, name });
      setPending(false);

      if (!result.ok) {
        notify(
          'error',
          result.error.code === 'INVALID_INPUT'
            ? messages.worlds.notices.invalid
            : messages.worlds.notices.failed,
        );
        return false;
      }

      if (result.data === null) {
        notify('error', messages.worlds.notices.notFound);
        return false;
      }

      closeDialogAfterSuccess();
      notify('success', messages.worlds.notices.duplicated(result.data.name));
      await refreshLibrary();
      return true;
    },
    [
      api,
      dialog,
      messages,
      notify,
      pending,
      refreshLibrary,
      closeDialogAfterSuccess,
    ],
  );

  const confirmArchive = useCallback(
    async (archived: boolean) => {
      if (
        pending ||
        (dialog?.kind !== 'archive' && dialog?.kind !== 'restore')
      ) {
        return;
      }

      const world = dialog.world;
      setPending(true);
      const result = await api.setArchived({ id: world.id, archived });
      setPending(false);

      if (!result.ok) {
        notify(
          'error',
          result.error.code === 'INVALID_INPUT'
            ? messages.worlds.notices.notFound
            : messages.worlds.notices.failed,
        );
        return;
      }

      if (result.data === null) {
        notify('error', messages.worlds.notices.notFound);
        return;
      }

      closeDialogAfterSuccess('main');
      notify(
        'success',
        archived
          ? messages.worlds.notices.archived(world.name)
          : messages.worlds.notices.restored(world.name),
      );
      await refreshLibrary();
      await refreshSelected();
    },
    [
      api,
      dialog,
      messages,
      notify,
      pending,
      refreshLibrary,
      refreshSelected,
      closeDialogAfterSuccess,
    ],
  );

  const confirmDelete = useCallback(async () => {
    if (pending || dialog?.kind !== 'delete') {
      return;
    }

    const world = dialog.world;
    setPending(true);
    const result = await api.remove(world.id);
    setPending(false);

    if (!result.ok || !result.data.deleted) {
      notify('error', messages.worlds.notices.notFound);
      return;
    }

    closeDialogAfterSuccess('main');
    notify('success', messages.worlds.notices.deleted(world.name));

    if (preferences.recentLocation?.worldId === world.id) {
      const clearsLastView =
        preferences.lastView === 'world' ||
        preferences.lastView === 'entities' ||
        preferences.lastView === 'entity' ||
        preferences.lastView === 'maps' ||
        preferences.lastView === 'map';

      // Borrar el mundo recordado limpia el destino y, si la última vista era
      // suya, vuelve al selector como metadato. `lastView` nunca navega.
      updatePreferences(
        clearsLastView
          ? { recentLocation: null, lastView: 'worlds' }
          : { recentLocation: null },
      );
    }

    await refreshLibrary();
    document.getElementById('wc-main')?.focus();

    // El mundo borrado no deja pestañas huérfanas: se olvidan las suyas y se
    // vuelve al selector.
    selectedWorldIdRef.current = null;
    removeWorld(world.id);
    showGlobalView('worlds');
  }, [
    api,
    dialog,
    messages,
    notify,
    pending,
    refreshLibrary,
    closeDialogAfterSuccess,
    preferences.lastView,
    preferences.recentLocation,
    removeWorld,
    showGlobalView,
    updatePreferences,
  ]);

  const submitQuickCreate = useCallback(
    async (input: {
      readonly worldId: string;
      readonly typeId: string;
      readonly name: string;
    }): Promise<boolean> => {
      if (quickPending) {
        return false;
      }

      setQuickPending(true);
      const result = await entitiesApi.create(input);
      setQuickPending(false);

      if (!result.ok) {
        notify('error', messages.entities.quick.error);
        return false;
      }

      setQuickOpen(false);
      notify('success', messages.entities.notices.created(result.data.name));
      await refreshLibrary();
      openWorld(result.data.worldId);
      openEntity(result.data.id);
      return true;
    },
    [
      entitiesApi,
      messages,
      notify,
      openEntity,
      openWorld,
      quickPending,
      refreshLibrary,
    ],
  );

  const cardActions: WorldCardActions = {
    onOpen: (world) => {
      void openWorld(world.id);
    },
    onEdit: (world) => {
      void openEdit(world);
    },
    onDuplicate: (world) => {
      openDialog({ kind: 'duplicate', world });
    },
    onArchiveToggle: (world) => {
      openDialog({
        kind: world.status === 'archived' ? 'restore' : 'archive',
        world,
      });
    },
    onDelete: (world) => {
      openDialog({ kind: 'delete', world });
    },
  };

  const navigate = (next: AppNavView): void => {
    showGlobalView(next);
  };

  const openCreateWorldDialog = useCallback(() => {
    openDialog({ kind: 'create' });
  }, [openDialog]);

  /**
   * Nombre visible de un mundo de la biblioteca.
   *
   * El detalle cargado manda para la pestaña activa; el resto se resuelve con
   * la lista, que se refresca tras cada cambio.
   */
  const worldNameOf = useCallback(
    (worldId: string): string | null =>
      (activeWorld !== null && activeWorld.id === worldId
        ? activeWorld.name
        : worlds.find((world) => world.id === worldId)?.name) ?? null,
    [activeWorld, worlds],
  );

  /**
   * Grupo contextual del rail para el mundo actual.
   *
   * Sin mundo, o con una vista global abierta, no se pasa y el shell no lo
   * pinta. Resumen, Fichas, Mapas, Escritura y Grafo cambian la sección de la
   * pestaña base. El recuento de fichas solo aparece cuando la lectura terminó
   * bien; en carga o error se omite.
   */
  const worldNav = useMemo<WorldNav | undefined>(() => {
    if (globalView !== null || selectedWorldId === null) {
      return undefined;
    }

    const worldId = selectedWorldId;
    const labels = messages.shell.worldNav;
    const count =
      worldEntityCount.state === 'ready' ? worldEntityCount.count : null;
    const countLabel =
      count === null
        ? undefined
        : worldEntityCount.capped
          ? `${String(count)}+`
          : String(count);

    return {
      worldName: worldNameOf(worldId) ?? messages.shell.views.world,
      sections: [
        {
          id: 'summary',
          label: labels.summary,
          interactive: true,
          onSelect: openSummary,
        },
        {
          id: 'entities',
          label: labels.entities,
          count: countLabel,
          interactive: true,
          onSelect: openEntities,
        },
        {
          id: 'maps',
          label: labels.maps,
          interactive: true,
          onSelect: openMaps,
        },
        {
          id: 'writing',
          label: labels.writing,
          interactive: true,
          onSelect: openWriting,
        },
        {
          id: 'graph',
          label: labels.graph,
          interactive: true,
          onSelect: openGraph,
        },
      ],
    };
  }, [
    globalView,
    messages,
    openEntities,
    openGraph,
    openMaps,
    openSummary,
    openWriting,
    selectedWorldId,
    worldEntityCount,
    worldNameOf,
  ]);

  /**
   * Pestañas de elemento resueltas para la tira del shell.
   *
   * La tira solo existe en el área de trabajo de un mundo: con una vista
   * global o sin mundo actual queda vacía. La pestaña base no es un ítem
   * visible (#286): sigue siendo el ancla interna del modelo y del snapshot
   * persistido —nunca se cierra—, pero la tira solo muestra las pestañas de
   * ficha y mapa abiertas, que permanecen aunque la base esté activa. Fichas
   * y mapas usan sus metadatos de sesión (título e icono) y, sin título
   * propio, la ficha cae al nombre recordado del destino reciente y, en último
   * término, a la etiqueta de la vista; el mapa, directamente a su etiqueta.
   */
  const tabItems = useMemo<readonly TabStripItem[]>(() => {
    if (globalView !== null || currentWorldId === null) {
      return NO_TABS;
    }

    const remembered = preferences.recentLocation;

    return openTabs
      .filter((tab): tab is ElementTab => tab.kind !== 'world')
      .map((tab) => {
        const key = tabKey(tab);
        const meta = tabMeta[key];
        const label = messages.shell.views[viewOfTab(tab)];
        const rememberedName =
          tab.kind === 'entity' &&
          remembered?.kind === 'entity' &&
          remembered.worldId === tab.worldId &&
          remembered.entityId === tab.entityId
            ? remembered.entityName
            : null;

        let title: string;
        if (tab.kind === 'entity') {
          title = meta?.title ?? rememberedName ?? label;
        } else {
          title = meta?.title ?? label;
        }

        return {
          key,
          title,
          closable: true,
          icon: tabIconOf(tab, meta),
        };
      });
  }, [
    currentWorldId,
    globalView,
    openTabs,
    tabMeta,
    preferences.recentLocation,
    messages,
  ]);

  /**
   * Clave activa que ve la tira.
   *
   * Si la pestaña activa es la base, ninguna pestaña de elemento queda
   * seleccionada (`undefined`); en caso contrario, la clave interna. La
   * derivación usa `activeTab.kind` —la verdad del modelo—, no el prefijo de
   * la clave. Solo la consume la tira: el resto de la pantalla sigue usando
   * `activeKey`, porque la base permanece en el modelo.
   */
  const visibleActiveTabKey =
    activeTab?.kind === 'world' ? undefined : (activeKey ?? undefined);

  /** Pide cerrar una pestaña desde la tira respetando las guardias. */
  const closeTabByKey = useCallback(
    (key: string): void => {
      requestCloseTab(key);
    },
    [requestCloseTab],
  );

  const activateTabByKey = useCallback(
    (key: string): void => {
      activateTab(key);
    },
    [activateTab],
  );

  /**
   * Cierra pestañas en bloque desde el menú contextual.
   *
   * Una guardia que veta deja todas las pestañas intactas: se avisa y no se
   * mueve el foco. Si el cierre se aplica, el token restaura el foco cuando el
   * DOM ya refleja la pestaña activa resultante.
   */
  const runBulkClose = useCallback(
    (close: () => boolean): void => {
      if (!close()) {
        notify('error', messages.shell.tabs.closeBlocked);
        return;
      }

      setTabCloseFocusToken((current) => current + 1);
    },
    [messages, notify],
  );

  const closeAllTabs = useCallback((): void => {
    runBulkClose(requestCloseAllTabs);
  }, [requestCloseAllTabs, runBulkClose]);

  const closeOtherTabs = useCallback(
    (key: string): void => {
      runBulkClose(() => requestCloseOtherTabs(key));
    },
    [requestCloseOtherTabs, runBulkClose],
  );

  const goBack = useCallback((): void => {
    if (activeKey !== null) {
      closeTabByKey(activeKey);
    }
  }, [activeKey, closeTabByKey]);

  const title =
    (view === 'world' ||
      view === 'entities' ||
      view === 'entity' ||
      view === 'maps' ||
      view === 'map' ||
      view === 'graph' ||
      view === 'writing' ||
      view === 'writing-chapter') &&
    activeWorld !== null
      ? activeWorld.name
      : messages.shell.views[view];

  // Una sola acción primaria por vista. Las secundarias viven en el menú «⋯»
  // de la barra; Fichas y Ficha conservan las suyas en la cabecera de página.
  const canCreateWorld = libraryState === 'ready' && worlds.length > 0;
  let primaryAction: ShellPrimaryAction | undefined;
  let secondaryActions: readonly MenuItem[] = [];

  if (view === 'worlds') {
    if (canCreateWorld) {
      primaryAction = {
        label: messages.worlds.actions.create,
        onSelect: openCreateWorldDialog,
      };
    }

    secondaryActions = [
      ...(worlds.length > 0
        ? [
            {
              id: 'create-entity',
              label: messages.shell.quickCreate,
              onSelect: openQuickCreate,
            },
          ]
        : []),
      {
        id: 'import-world',
        label: messages.transfer.actions.import,
        separatorBefore: worlds.length > 0,
        onSelect: transfer.startImport,
      },
    ];
  } else if (view === 'world' && activeWorld !== null) {
    const archived = activeWorld.status === 'archived';

    primaryAction = {
      label: messages.entities.list.create,
      onSelect: openQuickCreate,
    };
    secondaryActions = [
      {
        id: 'edit-world',
        label: messages.worlds.card.edit,
        onSelect: () => {
          void openEdit(activeWorld);
        },
      },
      {
        id: 'duplicate-world',
        label: messages.worlds.card.duplicate,
        onSelect: () => {
          openDialog({ kind: 'duplicate', world: activeWorld });
        },
      },
      {
        id: 'export-world',
        label: messages.transfer.actions.export,
        separatorBefore: true,
        onSelect: () => {
          transfer.startExport(activeWorld);
        },
      },
      {
        id: archived ? 'restore-world' : 'archive-world',
        label: archived
          ? messages.worlds.card.restore
          : messages.worlds.card.archive,
        onSelect: () => {
          openDialog({
            kind: archived ? 'restore' : 'archive',
            world: activeWorld,
          });
        },
      },
      {
        id: 'delete-world',
        label: messages.worlds.card.delete,
        tone: 'danger',
        onSelect: () => {
          openDialog({ kind: 'delete', world: activeWorld });
        },
      },
    ];
  } else if (view === 'search') {
    secondaryActions = [
      {
        id: 'rebuild-search',
        label: messages.palette.commands.rebuild,
        onSelect: () => {
          void rebuildSearchIndex();
        },
      },
    ];
  }

  const selectorPage = (
    <WorldsPage
      worlds={worlds}
      state={libraryState}
      actions={cardActions}
      onCreate={openCreateWorldDialog}
      onRetry={retryLibrary}
    />
  );

  const confirmKind =
    dialog?.kind === 'archive' ||
    dialog?.kind === 'restore' ||
    dialog?.kind === 'delete'
      ? dialog.kind
      : null;
  const confirmWorld =
    dialog?.kind === 'archive' ||
    dialog?.kind === 'restore' ||
    dialog?.kind === 'delete'
      ? dialog.world
      : null;

  return (
    <>
      <AppShell
        view={view}
        title={title}
        onNavigate={navigate}
        backAction={
          view === 'settings'
            ? { label: messages.shell.tabs.back, onSelect: closeSettings }
            : undefined
        }
        primaryAction={primaryAction}
        secondaryActions={secondaryActions}
        onOpenPalette={openPalette}
        theme={preferences.theme}
        onToggleTheme={toggleTheme}
        collapsed={preferences.railCollapsed}
        onCollapsedChange={(collapsed) => {
          updatePreferences({ railCollapsed: collapsed });
        }}
        tabs={tabItems}
        activeTabKey={visibleActiveTabKey}
        onActivateTab={activateTabByKey}
        onCloseTab={closeTabByKey}
        onCloseAllTabs={closeAllTabs}
        onCloseOtherTabs={closeOtherTabs}
        worldNav={worldNav}
      >
        {view === 'worlds' ? (
          selectorPage
        ) : view === 'search' ? (
          <SearchPage
            key={searchKey}
            worlds={worlds}
            initialQuery={searchSeed}
            onOpenHit={(hit) => {
              void openSearchHit(hit);
            }}
          />
        ) : view === 'trash' ? (
          <TrashPage
            onNotify={notify}
            onLibraryChanged={handleLibraryChanged}
          />
        ) : view === 'world' ? (
          <WorldPage
            world={activeWorld}
            state={worldState}
            activity={worldActivity}
            activityState={worldActivityState}
            onBack={() => {
              showGlobalView('worlds');
            }}
            onRetry={() => {
              if (selectedWorldId !== null) {
                openWorld(selectedWorldId);
              }
            }}
            onRetryActivity={() => {
              void refreshSelectedActivity();
            }}
            onOpenEntity={(entityId) => {
              void openWorldDescriptionEntity(entityId);
            }}
            onEdit={() => {
              if (activeWorld !== null) {
                void openEdit(activeWorld);
              }
            }}
            onChangeCover={(assetId) => {
              void setWorldCover(assetId);
            }}
          />
        ) : view === 'entities' && activeWorld !== null ? (
          <EntitiesPage
            world={activeWorld}
            onBack={openSummary}
            onOpenEntity={(entity) => {
              openEntity(entity.id, {
                name: entity.name,
                typeIcon: entity.typeIcon,
                typeColor: entity.typeColor,
              });
            }}
            onNotify={notify}
          />
        ) : view === 'entity' &&
          activeWorld !== null &&
          entityId !== null ? (
          <EntityDetailPage
            key={entityId}
            world={activeWorld}
            entityId={entityId}
            onBack={openEntities}
            onOpenEntity={openEntity}
            onEntityLoaded={handleEntityLoaded}
            onEntityRemoved={handleEntityRemoved}
            entityView={preferences.entityView}
            onEntityViewChange={(patch) => {
              updatePreferences({ entityView: patch });
            }}
            onNotify={notify}
          />
        ) : view === 'maps' && activeWorld !== null ? (
          <MapsPage
            key={activeWorld.id}
            world={activeWorld}
            onBack={openSummary}
            onOpenMap={(map) => {
              openMap(map.id, { name: map.name });
            }}
            onNotify={notify}
          />
        ) : view === 'writing' && activeWorld !== null ? (
          <WritingPage world={activeWorld} onOpenChapter={openChapter} />
        ) : view === 'writing-chapter' &&
          activeWorld !== null &&
          chapterTab !== null ? (
          <WritingChapterPage
            worldId={activeWorld.id}
            bookId={chapterTab.bookId}
            chapterId={chapterTab.chapterId}
            onOpenEntity={openEntity}
            onOpenChapter={openChapter}
          />
        ) : view === 'graph' && activeWorld !== null ? (
          <GraphPage
            world={activeWorld}
            onOpenEntity={(entityId) => {
              openEntity(entityId);
            }}
          />
        ) : view === 'map' &&
          activeWorld !== null &&
          selectedMapId !== null ? (
          <MapEditorBoundary
            fallback={
              <div className="wc-page">
                <section className="wc-alert" role="alert">
                  <h2 className="wc-alert__title">
                    {messages.maps.editor.canvas.chunkTitle}
                  </h2>
                  <p>{messages.maps.editor.canvas.chunkDescription}</p>
                  <div className="wc-alert__actions">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        window.location.reload();
                      }}
                    >
                      {messages.maps.editor.canvas.chunkRetry}
                    </Button>
                    <Button variant="ghost" onClick={openMaps}>
                      {messages.maps.editor.canvas.backToMaps}
                    </Button>
                  </div>
                </section>
              </div>
            }
          >
            <Suspense
              fallback={
                <p className="wc-page__status" role="status">
                  {messages.maps.editor.loading}
                </p>
              }
            >
              <MapEditorPage
                key={selectedMapId}
                world={activeWorld}
                mapId={selectedMapId}
                onBack={goBack}
                onNotify={notify}
              />
            </Suspense>
          </MapEditorBoundary>
        ) : view === 'settings' ? (
          <SettingsPage
            preferences={preferences}
            onUpdate={updatePreferences}
            onReset={resetPreferences}
            onNotify={notify}
          />
        ) : view === 'samples' ? (
          <SamplesPage onNotify={notify} />
        ) : (
          // Vista incoherente (por ejemplo, una ficha sin mundo): el selector.
          selectorPage
        )}
      </AppShell>

      <EntityQuickCreateDialog
        key={quickKey}
        open={quickOpen}
        worlds={worlds}
        defaultWorldId={quickWorldId ?? selectedWorldId}
        pending={quickPending}
        types={quickTypes}
        typesLoading={quickTypesLoading}
        onWorldChange={(worldId) => {
          setQuickWorldId(worldId);
          setQuickTypes([]);
          setQuickTypesLoading(true);
        }}
        onClose={() => {
          setQuickOpen(false);
        }}
        onSubmit={submitQuickCreate}
      />

      {dialog?.kind === 'create' || dialog?.kind === 'edit' ? (
        <WorldFormDialog
          open
          mode={dialog.kind === 'edit' ? 'edit' : 'create'}
          world={dialog.kind === 'edit' ? dialog.world : null}
          pending={pending}
          onClose={handleCloseDialog}
          onSubmit={dialog.kind === 'edit' ? submitEdit : submitCreate}
        />
      ) : null}

      {dialog?.kind === 'duplicate' ? (
        <WorldDuplicateDialog
          open
          world={dialog.world}
          pending={pending}
          onClose={handleCloseDialog}
          onSubmit={submitDuplicate}
        />
      ) : null}

      {confirmKind !== null ? (
        <WorldConfirmDialog
          open
          title={
            confirmKind === 'archive' && confirmWorld !== null
              ? messages.worlds.confirm.archiveTitle(confirmWorld.name)
              : confirmKind === 'restore' && confirmWorld !== null
                ? messages.worlds.confirm.restoreTitle(confirmWorld.name)
                : confirmKind === 'delete' && confirmWorld !== null
                  ? messages.worlds.confirm.deleteTitle(confirmWorld.name)
                  : ''
          }
          body={
            confirmKind === 'archive'
              ? messages.worlds.confirm.archiveBody
              : confirmKind === 'restore'
                ? messages.worlds.confirm.restoreBody
                : confirmKind === 'delete'
                  ? messages.worlds.confirm.deleteBody
                  : ''
          }
          confirmLabel={
            confirmKind === 'archive'
              ? messages.worlds.confirm.archiveSubmit
              : confirmKind === 'restore'
                ? messages.worlds.confirm.restoreSubmit
                : confirmKind === 'delete'
                  ? messages.worlds.confirm.deleteSubmit
                  : ''
          }
          tone={confirmKind === 'delete' ? 'danger' : 'primary'}
          pending={pending}
          onClose={handleCloseDialog}
          onConfirm={() => {
            if (confirmKind === 'archive') {
              void confirmArchive(true);
            } else if (confirmKind === 'restore') {
              void confirmArchive(false);
            } else if (confirmKind === 'delete') {
              void confirmDelete();
            }
          }}
        />
      ) : null}

      <CommandPalette
        key={paletteKey}
        open={paletteOpen}
        onClose={() => {
          setPaletteOpen(false);
        }}
        onNavigate={(next) => {
          navigate(next);
        }}
        onOpenSearch={(query) => {
          openSearchPage(query);
        }}
        onOpenHit={(hit) => {
          void openSearchHit(hit);
        }}
        onCreateWorld={() => {
          openDialog({ kind: 'create' });
        }}
        onCreateEntity={openQuickCreate}
        onToggleTheme={toggleTheme}
        onRebuild={() => {
          void rebuildSearchIndex();
        }}
      />

      <WorldTransferDialog
        state={transfer.state}
        onClose={transfer.close}
        onCancel={transfer.cancel}
        onRetry={transfer.retry}
        onOpenWorld={(worldId) => {
          transfer.close();
          void openWorld(worldId);
        }}
      />

      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
