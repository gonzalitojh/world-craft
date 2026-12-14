/**
 * Hook de pestañas del shell.
 *
 * Envuelve el modelo puro con `useReducer` y mantiene un registro de guardias
 * de cierre: un editor con cambios sin guardar registra una guardia para su
 * pestaña y puede vetar el cierre hasta que el usuario decida.
 */
import { useCallback, useMemo, useReducer, useRef } from 'react';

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
  /** Registra una guardia para una clave; devuelve su función de baja. */
  readonly registerCloseGuard: (key: string, guard: CloseGuard) => () => void;
}

/** Hook que gestiona las pestañas del shell y sus guardias de cierre. */
export function useShellTabs(): ShellTabsController {
  const [state, dispatch] = useReducer(
    shellTabsReducer,
    INITIAL_SHELL_TABS_STATE,
  );
  // Las guardias viven fuera del estado: son funciones imperativas que deben
  // consultarse en el momento del cierre, no serializarse en el reducer.
  const guardsRef = useRef(new Map<string, Set<CloseGuard>>());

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

      const guards = guardsRef.current.get(key);

      if (guards !== undefined) {
        for (const guard of guards) {
          if (!guard()) {
            return false;
          }
        }
      }

      dispatch({ type: 'close', key });
      return true;
    },
    [state.tabs],
  );

  const registerCloseGuard = useCallback(
    (key: string, guard: CloseGuard): (() => void) => {
      const registry = guardsRef.current;
      const guards = registry.get(key) ?? new Set<CloseGuard>();

      guards.add(guard);
      registry.set(key, guards);

      return () => {
        const current = registry.get(key);

        if (current === undefined) {
          return;
        }

        current.delete(guard);

        if (current.size === 0) {
          registry.delete(key);
        }
      };
    },
    [],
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
    registerCloseGuard,
  };
}
