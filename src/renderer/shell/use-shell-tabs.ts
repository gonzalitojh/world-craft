/**
 * Hook de pestañas del shell.
 *
 * Envuelve el modelo puro con `useReducer` y consulta un registro de guardias
 * de cierre: un editor con cambios sin guardar registra una guardia para su
 * pestaña y puede vetar el cierre hasta que el usuario decida.
 */
import { useCallback, useMemo, useReducer } from 'react';

import {
  HOME_TAB_KEY,
  INITIAL_SHELL_TABS_STATE,
  activateTab,
  closeTab,
  openTab,
  tabKey,
  type ShellTab,
  type ShellTabsState,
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
  | { readonly type: 'open'; readonly tab: ShellTab }
  | { readonly type: 'activate'; readonly key: string }
  | { readonly type: 'close'; readonly key: string };

/** Reduce las acciones del hook al modelo puro de pestañas. */
function shellTabsReducer(
  state: ShellTabsState,
  action: ShellTabsAction,
): ShellTabsState {
  switch (action.type) {
    case 'open':
      return openTab(state, action.tab);
    case 'activate':
      return activateTab(state, action.key);
    case 'close':
      return closeTab(state, action.key);
    default:
      return state;
  }
}

/** API que expone el hook a las vistas del shell. */
export interface ShellTabsController {
  readonly tabs: readonly ShellTab[];
  readonly activeKey: string;
  /** Pestaña activa resuelta; `undefined` solo con un estado incoherente. */
  readonly activeTab: ShellTab | undefined;
  readonly openTab: (tab: ShellTab) => void;
  readonly activateTab: (key: string) => void;
  /**
   * Pide cerrar una pestaña.
   *
   * Consulta las guardias registradas para su clave y no la cierra si alguna
   * veta el cierre. Devuelve si la pestaña llegó a cerrarse; Inicio nunca se
   * cierra.
   */
  readonly requestCloseTab: (key: string) => boolean;
}

/** Hook que gestiona las pestañas del shell y sus guardias de cierre. */
export function useShellTabs(): ShellTabsController {
  const [state, dispatch] = useReducer(
    shellTabsReducer,
    INITIAL_SHELL_TABS_STATE,
  );

  const open = useCallback((tab: ShellTab): void => {
    dispatch({ type: 'open', tab });
  }, []);

  const activate = useCallback((key: string): void => {
    dispatch({ type: 'activate', key });
  }, []);

  const requestCloseTab = useCallback(
    (key: string): boolean => {
      if (
        key === HOME_TAB_KEY ||
        !state.tabs.some((tab) => tabKey(tab) === key)
      ) {
        return false;
      }

      if (!canCloseTab(key)) {
        return false;
      }

      dispatch({ type: 'close', key });
      return true;
    },
    [state.tabs],
  );

  const activeTab = useMemo(
    () => state.tabs.find((tab) => tabKey(tab) === state.activeKey),
    [state],
  );

  return {
    tabs: state.tabs,
    activeKey: state.activeKey,
    activeTab,
    openTab: open,
    activateTab: activate,
    requestCloseTab,
  };
}
