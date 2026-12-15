/**
 * Hook de pestañas del shell.
 *
 * Envuelve el modelo puro con `useReducer` y consulta un registro de guardias
 * de cierre: un editor con cambios sin guardar registra una guardia para su
 * pestaña y puede vetar el cierre hasta que el usuario decida.
 */
import { useCallback, useMemo, useReducer } from 'react';

import {
  INITIAL_SHELL_TABS_STATE,
  activateTab,
  closeTab,
  currentWorldTabs,
  openTab,
  removeWorld,
  selectWorld,
  setSection,
  tabKey,
  type ShellTabsState,
  type WorldSection,
  type WorldTab,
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

type ShellTabsAction =
  | { readonly type: 'selectWorld'; readonly worldId: string }
  | { readonly type: 'open'; readonly tab: WorldTab }
  | { readonly type: 'activate'; readonly key: string }
  | { readonly type: 'setSection'; readonly section: WorldSection }
  | { readonly type: 'close'; readonly key: string }
  | { readonly type: 'removeWorld'; readonly worldId: string };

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
    case 'removeWorld':
      return removeWorld(state, action.worldId);
    default:
      return state;
  }
}

/** Pestañas vacías estables mientras no hay mundo seleccionado. */
const NO_TABS: readonly WorldTab[] = [];

/** API que expone el hook a las vistas del shell. */
export interface ShellTabsController {
  readonly currentWorldId: string | null;
  /** Pestañas del mundo actual; vacío sin mundo seleccionado. */
  readonly tabs: readonly WorldTab[];
  /** Clave activa del mundo actual; null sin mundo seleccionado. */
  readonly activeKey: string | null;
  /** Pestaña activa resuelta; `undefined` solo con un estado incoherente. */
  readonly activeTab: WorldTab | undefined;
  readonly selectWorld: (worldId: string) => void;
  readonly openTab: (tab: WorldTab) => void;
  readonly activateTab: (key: string) => void;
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
  /** Olvida las pestañas de un mundo borrado. */
  readonly removeWorld: (worldId: string) => void;
}

/** Hook que gestiona las pestañas del shell y sus guardias de cierre. */
export function useShellTabs(): ShellTabsController {
  const [state, dispatch] = useReducer(
    shellTabsReducer,
    INITIAL_SHELL_TABS_STATE,
  );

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
    selectWorld: select,
    openTab: open,
    activateTab: activate,
    setSection: changeSection,
    requestCloseTab,
    removeWorld: forgetWorld,
  };
}
