/**
 * Hook de pestañas del shell.
 *
 * Envuelve el modelo puro con `useReducer` y consulta un registro de guardias
 * de cierre: un editor con cambios sin guardar registra una guardia para su
 * pestaña y puede vetar el cierre hasta que el usuario decida.
 *
 * También hace de límite con el snapshot persistido de preferencias: lo adopta
 * una sola vez al arrancar y notifica cada cambio posterior ya convertido al
 * contrato, para que las vistas no conozcan su formato.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';

import {
  WORLD_TABS_MAX_TABS_PER_WORLD,
  WORLD_TABS_MAX_WORLDS,
  type PersistedTabMeta,
  type PersistedWorldTab,
  type WorldTabsEntry,
  type WorldTabsPreference,
} from '../../shared/contracts/preferences';
import {
  INITIAL_SHELL_TABS_STATE,
  activateTab,
  closeAllTabs,
  closeOtherTabs,
  closeTab,
  currentWorldTabs,
  openTab,
  removeWorld,
  selectWorld,
  setSection,
  tabKey,
  updateTabMeta,
  type ShellTabsState,
  type TabMeta,
  type WorldSection,
  type WorldTab,
  type WorldTabs,
} from './tabs';

/**
 * Guardia de cierre de una pestaña.
 *
 * Devuelve `true` si la pestaña puede cerrarse y `false` para vetar el cierre.
 */
export type CloseGuard = () => boolean;

/**
 * Guardias registradas por clave de pestaña.
 *
 * Vive en el módulo, no en el hook, para que un editor montado en cualquier
 * punto del árbol registre la suya sin propagar el controlador del shell por
 * props. La aplicación tiene un único shell, así que no hay colisión entre
 * instancias, y cada editor da de baja la suya al desmontarse.
 */
const closeGuards = new Map<string, Set<CloseGuard>>();

/**
 * Registra una guardia para una clave de pestaña.
 *
 * Devuelve su función de baja; llamarla dos veces no tiene efecto adicional.
 */
export function registerCloseGuard(key: string, guard: CloseGuard): () => void {
  const guards = closeGuards.get(key) ?? new Set<CloseGuard>();

  guards.add(guard);
  closeGuards.set(key, guards);

  return () => {
    const current = closeGuards.get(key);

    if (current === undefined) {
      return;
    }

    current.delete(guard);

    if (current.size === 0) {
      closeGuards.delete(key);
    }
  };
}

/** Ejecuta las guardias de una clave: `true` si ninguna veta el cierre. */
function canCloseTab(key: string): boolean {
  const guards = closeGuards.get(key);

  if (guards === undefined) {
    return true;
  }

  for (const guard of guards) {
    if (!guard()) {
      return false;
    }
  }

  return true;
}

/**
 * Metadatos de sesión convertidos a su forma persistida.
 *
 * Solo viajan los campos definidos y, si no queda ninguno, no se guarda `meta`:
 * el snapshot no engorda con objetos vacíos.
 */
function toPersistedMeta(
  meta: TabMeta | undefined,
): PersistedTabMeta | undefined {
  if (meta === undefined) {
    return undefined;
  }

  const persisted: PersistedTabMeta = {
    ...(meta.title === undefined ? {} : { title: meta.title }),
    ...(meta.icon === undefined ? {} : { icon: meta.icon }),
    ...(meta.color === undefined ? {} : { color: meta.color }),
  };

  return Object.keys(persisted).length === 0 ? undefined : persisted;
}

/** Convierte una pestaña del modelo en su forma persistida del contrato. */
function toPersistedTab(
  tab: WorldTab,
  meta: TabMeta | undefined,
): PersistedWorldTab {
  // La pestaña base solo conserva su sección: su presentación se deduce del
  // mundo y no engorda el snapshot.
  if (tab.kind === 'world') {
    return { kind: 'world', worldId: tab.worldId, section: tab.section };
  }

  const persistedMeta = toPersistedMeta(meta);
  const base =
    tab.kind === 'entity'
      ? {
          kind: 'entity' as const,
          worldId: tab.worldId,
          entityId: tab.entityId,
        }
      : tab.kind === 'map'
        ? { kind: 'map' as const, worldId: tab.worldId, mapId: tab.mapId }
        : {
            kind: 'chapter' as const,
            worldId: tab.worldId,
            bookId: tab.bookId,
            chapterId: tab.chapterId,
          };

  return persistedMeta === undefined ? base : { ...base, meta: persistedMeta };
}

/**
 * Metadatos persistidos convertidos a su forma de sesión.
 *
 * Un snapshot antiguo sin `meta` y uno con metadatos vacíos se leen igual: la
 * pestaña queda sin metadatos y la vista usa sus valores de respaldo.
 */
function fromPersistedMeta(
  meta: PersistedTabMeta | undefined,
): TabMeta | undefined {
  if (meta === undefined) {
    return undefined;
  }

  const restored: TabMeta = {
    ...(meta.title === undefined ? {} : { title: meta.title }),
    ...(meta.icon === undefined ? {} : { icon: meta.icon }),
    ...(meta.color === undefined ? {} : { color: meta.color }),
  };

  return Object.keys(restored).length === 0 ? undefined : restored;
}

/** Convierte una pestaña persistida del contrato en pestaña del modelo. */
function fromPersistedTab(tab: PersistedWorldTab): WorldTab {
  switch (tab.kind) {
    case 'world':
      return { kind: 'world', worldId: tab.worldId, section: tab.section };
    case 'entity':
      return { kind: 'entity', worldId: tab.worldId, entityId: tab.entityId };
    case 'map':
      return { kind: 'map', worldId: tab.worldId, mapId: tab.mapId };
    case 'chapter':
      return {
        kind: 'chapter',
        worldId: tab.worldId,
        bookId: tab.bookId,
        chapterId: tab.chapterId,
      };
  }
}

/**
 * Recorta las pestañas a lo que admite el contrato sin perder la activa.
 *
 * El límite es del snapshot persistido, no del modelo: la sesión conserva
 * todas las pestañas abiertas aunque solo quepan las primeras en el contrato.
 */
function limitTabs(
  tabs: readonly WorldTab[],
  activeKey: string,
): readonly WorldTab[] {
  if (tabs.length <= WORLD_TABS_MAX_TABS_PER_WORLD) {
    return tabs;
  }

  const kept = tabs.slice(0, WORLD_TABS_MAX_TABS_PER_WORLD);

  if (kept.some((tab) => tabKey(tab) === activeKey)) {
    return kept;
  }

  const active = tabs.find((tab) => tabKey(tab) === activeKey);

  if (active === undefined) {
    return kept;
  }

  return [...kept.slice(0, WORLD_TABS_MAX_TABS_PER_WORLD - 1), active];
}

/**
 * Snapshot persistible del estado actual, dentro de los límites del contrato.
 *
 * El mundo actual se guarda primero para no perderlo al recortar el número de
 * mundos, y cada entrada conserva su clave activa.
 */
function toWorldTabsPreference(state: ShellTabsState): WorldTabsPreference {
  const worldIds = Object.keys(state.bundles);
  const ordered =
    state.currentWorldId === null
      ? worldIds
      : [
          state.currentWorldId,
          ...worldIds.filter((worldId) => worldId !== state.currentWorldId),
        ];
  const entries: Record<string, WorldTabsEntry> = {};

  for (const worldId of ordered.slice(0, WORLD_TABS_MAX_WORLDS)) {
    const bundle = state.bundles[worldId];

    if (bundle === undefined) {
      continue;
    }

    entries[worldId] = {
      tabs: limitTabs(bundle.tabs, bundle.activeKey).map((tab) =>
        toPersistedTab(tab, bundle.meta[tabKey(tab)]),
      ),
      activeKey: bundle.activeKey,
    };
  }

  return {
    currentWorldId:
      state.currentWorldId !== null &&
      entries[state.currentWorldId] !== undefined
        ? state.currentWorldId
        : null,
    entries,
  };
}

/**
 * Bundle del modelo a partir de una entrada persistida, saneado.
 *
 * Descarta pestañas de otro mundo, recorta al límite del contrato y cae a la
 * pestaña base (o a la primera) si la clave activa ya no existe. Los metadatos
 * de presentación se reconstruyen por clave para que el primer render ya
 * muestre el nombre y el icono reales.
 */
function fromWorldTabsEntry(
  worldId: string,
  entry: WorldTabsEntry,
): WorldTabs | null {
  const restored = entry.tabs
    .filter((tab) => tab.worldId === worldId)
    .slice(0, WORLD_TABS_MAX_TABS_PER_WORLD)
    .map((tab) => ({
      tab: fromPersistedTab(tab),
      meta: fromPersistedMeta(tab.kind === 'world' ? undefined : tab.meta),
    }));
  const tabs = restored.map((item) => item.tab);
  const base = tabs.find((tab) => tab.kind === 'world') ?? tabs[0];

  if (base === undefined) {
    return null;
  }

  const activeKey = tabs.some((tab) => tabKey(tab) === entry.activeKey)
    ? entry.activeKey
    : tabKey(base);
  const meta: Record<string, TabMeta> = {};

  for (const item of restored) {
    if (item.meta !== undefined) {
      meta[tabKey(item.tab)] = item.meta;
    }
  }

  return { tabs, activeKey, history: [activeKey], meta };
}

/**
 * Estado del hook a partir de un snapshot persistido.
 *
 * Solo adopta el mundo actual si tiene entrada: seleccionarlo sin bundle
 * dejaría el área de trabajo sin pestañas. Las entradas sin pestañas válidas
 * se descartan.
 */
function fromWorldTabsPreference(
  snapshot: WorldTabsPreference,
): ShellTabsState {
  const bundles: Record<string, WorldTabs> = {};

  for (const [worldId, entry] of Object.entries(snapshot.entries)) {
    if (Object.keys(bundles).length >= WORLD_TABS_MAX_WORLDS) {
      break;
    }

    const bundle = fromWorldTabsEntry(worldId, entry);

    if (bundle !== null) {
      bundles[worldId] = bundle;
    }
  }

  return {
    currentWorldId:
      snapshot.currentWorldId !== null &&
      bundles[snapshot.currentWorldId] !== undefined
        ? snapshot.currentWorldId
        : null,
    bundles,
  };
}

type ShellTabsAction =
  | { readonly type: 'selectWorld'; readonly worldId: string }
  | { readonly type: 'open'; readonly tab: WorldTab }
  | { readonly type: 'activate'; readonly key: string }
  | { readonly type: 'setSection'; readonly section: WorldSection }
  | { readonly type: 'close'; readonly key: string }
  | { readonly type: 'closeAll' }
  | { readonly type: 'closeOthers'; readonly key: string }
  | {
      readonly type: 'updateMeta';
      readonly key: string;
      readonly patch: Partial<TabMeta>;
    }
  | { readonly type: 'removeWorld'; readonly worldId: string }
  | { readonly type: 'hydrate'; readonly snapshot: WorldTabsPreference };

/** Reduce las acciones del hook al modelo puro de pestañas. */
function shellTabsReducer(
  state: ShellTabsState,
  action: ShellTabsAction,
): ShellTabsState {
  switch (action.type) {
    case 'selectWorld':
      return selectWorld(state, action.worldId);
    case 'open':
      return openTab(state, action.tab);
    case 'activate':
      return activateTab(state, action.key);
    case 'setSection':
      return setSection(state, action.section);
    case 'close':
      return closeTab(state, action.key);
    case 'closeAll':
      return closeAllTabs(state);
    case 'closeOthers':
      return closeOtherTabs(state, action.key);
    case 'updateMeta':
      return updateTabMeta(state, action.key, action.patch);
    case 'removeWorld':
      return removeWorld(state, action.worldId);
    case 'hydrate':
      return fromWorldTabsPreference(action.snapshot);
    default:
      return state;
  }
}

/** Pestañas vacías estables mientras no hay mundo seleccionado. */
const NO_TABS: readonly WorldTab[] = [];

/** Metadatos vacíos estables mientras no hay mundo seleccionado. */
const NO_META: Readonly<Record<string, TabMeta>> = {};

/** API que expone el hook a las vistas del shell. */
export interface ShellTabsController {
  readonly currentWorldId: string | null;
  /** Pestañas del mundo actual; vacío sin mundo seleccionado. */
  readonly tabs: readonly WorldTab[];
  /** Clave activa del mundo actual; null sin mundo seleccionado. */
  readonly activeKey: string | null;
  /** Pestaña activa resuelta; `undefined` solo con un estado incoherente. */
  readonly activeTab: WorldTab | undefined;
  /** Metadatos de presentación de las pestañas, por clave. */
  readonly meta: Readonly<Record<string, TabMeta>>;
  readonly selectWorld: (worldId: string) => void;
  readonly openTab: (tab: WorldTab) => void;
  readonly activateTab: (key: string) => void;
  /** Fusiona metadatos de presentación en una pestaña abierta. */
  readonly updateTabMeta: (key: string, meta: Partial<TabMeta>) => void;
  /** Cambia la sección de la pestaña base del mundo actual y la activa. */
  readonly setSection: (section: WorldSection) => void;
  /**
   * Pide cerrar una pestaña del mundo actual.
   *
   * Consulta las guardias registradas para su clave y no la cierra si alguna
   * veta el cierre. Devuelve si la pestaña llegó a cerrarse; la pestaña base
   * del mundo nunca se cierra.
   */
  readonly requestCloseTab: (key: string) => boolean;
  /**
   * Pide cerrar todas las pestañas de elemento del mundo actual.
   *
   * Consulta las guardias de todas las candidatas antes de cerrar: si alguna
   * veta, no se cierra ninguna. Devuelve si no hubo veto; la pestaña base se
   * conserva siempre.
   */
  readonly requestCloseAllTabs: () => boolean;
  /**
   * Pide cerrar las demás pestañas de elemento conservando `key`.
   *
   * Igual que `requestCloseAllTabs`, es atómica: una guardia que veta impide
   * todos los cierres. Devuelve false si la clave no está abierta o si alguna
   * guardia veta.
   */
  readonly requestCloseOtherTabs: (key: string) => boolean;
  /** Olvida las pestañas de un mundo borrado. */
  readonly removeWorld: (worldId: string) => void;
}

/** Opciones de hidratación y persistencia del hook. */
export interface UseShellTabsOptions {
  /**
   * Snapshot persistido que se adopta al arrancar.
   *
   * `undefined` significa que la decisión aún no llegó (la biblioteca de
   * mundos sigue cargando): no se adopta ni se notifica nada. `null` decide que
   * no hay snapshot y el selector parte del estado vacío. Un snapshot se
   * adopta una sola vez: los cambios que el propio hook persiste después no se
   * re-adoptan.
   */
  readonly initial?: WorldTabsPreference | null | undefined;
  /** Notifica cada cambio con el snapshot persistible completo. */
  readonly onChange?: (snapshot: WorldTabsPreference) => void;
}

/** Hook que gestiona las pestañas del shell y sus guardias de cierre. */
export function useShellTabs(
  options: UseShellTabsOptions = {},
): ShellTabsController {
  const { initial, onChange } = options;

  const [state, dispatch] = useReducer(
    shellTabsReducer,
    initial,
    (snapshot) =>
      snapshot === null || snapshot === undefined
        ? INITIAL_SHELL_TABS_STATE
        : fromWorldTabsPreference(snapshot),
  );
  // La hidratación ocurre una sola vez: más tarde `initial` solo refleja lo
  // que el propio hook acaba de persistir y no debe pisar la sesión. Mientras
  // llega la decisión (`undefined`) tampoco se notifica, para no guardar un
  // estado vacío encima del snapshot que aún se está leyendo.
  const decided = useRef(initial !== undefined);
  // El cambio que adopta el snapshot no se renotifica: sería escribir de
  // vuelta lo recién leído.
  const adopting = useRef(false);
  const lastState = useRef(state);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (decided.current || initial === undefined) {
      return;
    }

    decided.current = true;

    if (initial === null) {
      return;
    }

    adopting.current = true;
    dispatch({ type: 'hydrate', snapshot: initial });
  }, [initial]);

  useEffect(() => {
    if (lastState.current === state) {
      return;
    }

    lastState.current = state;

    if (!decided.current) {
      return;
    }

    if (adopting.current) {
      adopting.current = false;
      return;
    }

    onChangeRef.current?.(toWorldTabsPreference(state));
  }, [state]);

  const select = useCallback((worldId: string): void => {
    dispatch({ type: 'selectWorld', worldId });
  }, []);

  const open = useCallback((tab: WorldTab): void => {
    dispatch({ type: 'open', tab });
  }, []);

  const activate = useCallback((key: string): void => {
    dispatch({ type: 'activate', key });
  }, []);

  const changeSection = useCallback((section: WorldSection): void => {
    dispatch({ type: 'setSection', section });
  }, []);

  const updateMeta = useCallback(
    (key: string, meta: Partial<TabMeta>): void => {
      dispatch({ type: 'updateMeta', key, patch: meta });
    },
    [],
  );

  const forgetWorld = useCallback((worldId: string): void => {
    dispatch({ type: 'removeWorld', worldId });
  }, []);

  const bundle = currentWorldTabs(state);

  const requestCloseTab = useCallback(
    (key: string): boolean => {
      const tab = bundle?.tabs.find((open) => tabKey(open) === key);

      if (tab === undefined || tab.kind === 'world' || !canCloseTab(key)) {
        return false;
      }

      dispatch({ type: 'close', key });
      return true;
    },
    [bundle],
  );

  // Un cierre masivo es atómico: se consultan las guardias de todas las
  // candidatas antes de despachar y, si alguna veta, no se cierra ninguna.
  const requestCloseAllTabs = useCallback((): boolean => {
    if (bundle === undefined) {
      return false;
    }

    const closable = bundle.tabs
      .filter((tab) => tab.kind !== 'world')
      .map(tabKey);

    if (!closable.every((key) => canCloseTab(key))) {
      return false;
    }

    if (closable.length > 0) {
      dispatch({ type: 'closeAll' });
    }

    return true;
  }, [bundle]);

  const requestCloseOtherTabs = useCallback(
    (key: string): boolean => {
      if (bundle === undefined) {
        return false;
      }

      if (!bundle.tabs.some((tab) => tabKey(tab) === key)) {
        return false;
      }

      const closable = bundle.tabs
        .filter((tab) => tab.kind !== 'world' && tabKey(tab) !== key)
        .map(tabKey);

      if (!closable.every((candidate) => canCloseTab(candidate))) {
        return false;
      }

      if (closable.length > 0) {
        dispatch({ type: 'closeOthers', key });
      }

      return true;
    },
    [bundle],
  );

  const activeTab = useMemo(() => {
    if (bundle === undefined) {
      return undefined;
    }

    return bundle.tabs.find((tab) => tabKey(tab) === bundle.activeKey);
  }, [bundle]);

  return {
    currentWorldId: state.currentWorldId,
    tabs: bundle?.tabs ?? NO_TABS,
    activeKey: bundle?.activeKey ?? null,
    activeTab,
    meta: bundle?.meta ?? NO_META,
    selectWorld: select,
    openTab: open,
    activateTab: activate,
    updateTabMeta: updateMeta,
    setSection: changeSection,
    requestCloseTab,
    requestCloseAllTabs,
    requestCloseOtherTabs,
    removeWorld: forgetWorld,
  };
}
