/**
 * Modelo de pestañas del shell.
 *
 * Es un módulo puro, sin React: el hook `use-shell-tabs` envuelve estas
 * funciones con `useReducer` y las pruebas pueden ejercitar todas las
 * transiciones sin DOM.
 */

/** Pestaña abierta en el shell. */
export type ShellTab =
  | { readonly kind: 'home' }
  | { readonly kind: 'worlds' }
  | { readonly kind: 'trash' }
  | { readonly kind: 'settings' }
  | { readonly kind: 'world'; readonly worldId: string }
  | { readonly kind: 'entities'; readonly worldId: string }
  | {
      readonly kind: 'entity';
      readonly worldId: string;
      readonly entityId: string;
    }
  | { readonly kind: 'maps'; readonly worldId: string }
  | { readonly kind: 'map'; readonly worldId: string; readonly mapId: string };

/** Estado de las pestañas del shell. */
export interface ShellTabsState {
  readonly tabs: readonly ShellTab[];
  /** Clave de la pestaña activa; siempre corresponde a una pestaña abierta. */
  readonly activeKey: string;
  /**
   * Claves activadas de más reciente a más antigua.
   *
   * Puede contener claves ya cerradas: se descartan al recorrerlo.
   */
  readonly history: readonly string[];
}

/** Clave de la pestaña fija de Inicio. */
export const HOME_TAB_KEY = 'home';

/** Pestaña fija de Inicio: no se puede cerrar. */
export const HOME_TAB: ShellTab = { kind: 'home' };

/** Estado inicial: solo Inicio, activa. */
export const INITIAL_SHELL_TABS_STATE: ShellTabsState = {
  tabs: [HOME_TAB],
  activeKey: HOME_TAB_KEY,
  history: [],
};

/**
 * Clave estable de una pestaña.
 *
 * Las vistas globales usan su `kind` y los documentos lo componen con el mundo
 * y el id propio (`kind:worldId[:id]`), de modo que abrir el mismo elemento dos
 * veces lo activa en lugar de duplicarlo. Los ids son UUID, así que `:` no
 * genera colisiones.
 */
export function tabKey(tab: ShellTab): string {
  switch (tab.kind) {
    case 'home':
    case 'worlds':
    case 'trash':
    case 'settings':
      return tab.kind;
    case 'world':
      return `world:${tab.worldId}`;
    case 'entities':
      return `entities:${tab.worldId}`;
    case 'entity':
      return `entity:${tab.worldId}:${tab.entityId}`;
    case 'maps':
      return `maps:${tab.worldId}`;
    case 'map':
      return `map:${tab.worldId}:${tab.mapId}`;
  }
}

/** Activa una clave que ya está abierta y la deja al frente del historial. */
function withActivation(state: ShellTabsState, key: string): ShellTabsState {
  return {
    ...state,
    activeKey: key,
    history: [key, ...state.history.filter((entry) => entry !== key)],
  };
}

/**
 * Abre una pestaña o activa la que ya existe.
 *
 * Abrir dos veces el mismo documento no duplica la pestaña: solo la activa.
 */
export function openTab(state: ShellTabsState, tab: ShellTab): ShellTabsState {
  const key = tabKey(tab);

  if (state.tabs.some((open) => tabKey(open) === key)) {
    return activateTab(state, key);
  }

  return withActivation({ ...state, tabs: [...state.tabs, tab] }, key);
}

/** Activa una pestaña abierta; una clave desconocida no cambia el estado. */
export function activateTab(
  state: ShellTabsState,
  key: string,
): ShellTabsState {
  if (state.activeKey === key) {
    return state;
  }

  if (!state.tabs.some((tab) => tabKey(tab) === key)) {
    return state;
  }

  return withActivation(state, key);
}

/**
 * Cierra una pestaña.
 *
 * Inicio nunca se cierra, así que siempre queda una pestaña activa. Si se
 * cierra la activa, se vuelve a la entrada más reciente del historial que siga
 * abierta; si no hay, a la pestaña vecina (la anterior, o la siguiente si era
 * la primera). Cerrar una pestaña no activa no cambia la activa. Las pestañas
 * hijas de un mundo (fichas, mapas) no se cierran con él: cada una se resuelve
 * por separado.
 */
export function closeTab(state: ShellTabsState, key: string): ShellTabsState {
  if (key === HOME_TAB_KEY) {
    return state;
  }

  const index = state.tabs.findIndex((tab) => tabKey(tab) === key);

  if (index === -1) {
    return state;
  }

  const tabs = state.tabs.filter((_, position) => position !== index);

  if (key !== state.activeKey) {
    return { ...state, tabs };
  }

  // Se descartan las entradas cerradas al recorrer el historial.
  const fromHistory = state.history.find(
    (entry) => entry !== key && tabs.some((tab) => tabKey(tab) === entry),
  );

  if (fromHistory !== undefined) {
    return withActivation({ ...state, tabs }, fromHistory);
  }

  const neighbor = tabs[index - 1] ?? tabs[index];

  if (neighbor === undefined) {
    return { ...state, tabs };
  }

  return withActivation({ ...state, tabs }, tabKey(neighbor));
}
