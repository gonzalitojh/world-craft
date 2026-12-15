/**
 * Modelo de pestañas del shell.
 *
 * Es un módulo puro, sin React: el hook `use-shell-tabs` envuelve estas
 * funciones con `useReducer` y las pruebas pueden ejercitar todas las
 * transiciones sin DOM. Cada mundo tiene su propio espacio de pestañas y el
 * estado guarda uno por mundo, de modo que cambiar de mundo conserva los
 * demás sin mezclarlos.
 */

import type { WorldSection } from '../../shared/contracts/preferences';

/**
 * Sección del mundo que muestra la pestaña base.
 *
 * Se reexporta el tipo del contrato compartido para que el modelo y las
 * preferencias usen exactamente los mismos literales.
 */
export type { WorldSection };

/**
 * Pestaña abierta dentro de un mundo.
 *
 * La pestaña base (`world`) siempre existe y no se cierra: su sección cambia
 * sin abrir pestañas. Las fichas y los mapas concretos sí abren pestaña propia.
 */
export type WorldTab =
  | {
      readonly kind: 'world';
      readonly worldId: string;
      readonly section: WorldSection;
    }
  | {
      readonly kind: 'entity';
      readonly worldId: string;
      readonly entityId: string;
    }
  | { readonly kind: 'map'; readonly worldId: string; readonly mapId: string };

/** Pestañas abiertas de un mundo. */
export interface WorldTabs {
  readonly tabs: readonly WorldTab[];
  /** Clave de la pestaña activa; siempre corresponde a una pestaña abierta. */
  readonly activeKey: string;
  /**
   * Claves activadas de más reciente a más antigua.
   *
   * Puede contener claves ya cerradas: se descartan al recorrerlo.
   */
  readonly history: readonly string[];
}

/** Estado de las pestañas del shell. */
export interface ShellTabsState {
  /** Mundo cuyas pestañas se muestran; null hasta que el selector elija uno. */
  readonly currentWorldId: string | null;
  /** Pestañas de cada mundo abierto, indexadas por id de mundo. */
  readonly bundles: Readonly<Record<string, WorldTabs>>;
}

/** Estado inicial: sin mundo seleccionado y sin pestañas abiertas. */
export const INITIAL_SHELL_TABS_STATE: ShellTabsState = {
  currentWorldId: null,
  bundles: {},
};

/**
 * Clave estable de una pestaña.
 *
 * La pestaña base del mundo usa solo su id: cambiar de sección no cambia la
 * clave ni abre otra pestaña. Los documentos añaden el id propio
 * (`kind:worldId:id`), de modo que abrir el mismo elemento dos veces lo activa
 * en lugar de duplicarlo. Los ids son UUID, así que `:` no genera colisiones.
 */
export function tabKey(tab: WorldTab): string {
  switch (tab.kind) {
    case 'world':
      return `world:${tab.worldId}`;
    case 'entity':
      return `entity:${tab.worldId}:${tab.entityId}`;
    case 'map':
      return `map:${tab.worldId}:${tab.mapId}`;
  }
}

/** Bundle de pestañas del mundo actual; `undefined` sin mundo seleccionado. */
export function currentWorldTabs(
  state: ShellTabsState,
): WorldTabs | undefined {
  return state.currentWorldId === null
    ? undefined
    : state.bundles[state.currentWorldId];
}

/** Bundle inicial de un mundo: solo su pestaña base, en resumen y activa. */
function createWorldTabs(worldId: string): WorldTabs {
  const base: WorldTab = { kind: 'world', worldId, section: 'summary' };

  return { tabs: [base], activeKey: tabKey(base), history: [] };
}

/** Sustituye el bundle de un mundo sin mutar el estado. */
function withBundle(
  state: ShellTabsState,
  worldId: string,
  bundle: WorldTabs,
): ShellTabsState {
  return {
    ...state,
    bundles: { ...state.bundles, [worldId]: bundle },
  };
}

/** Activa una clave que ya está abierta y la deja al frente del historial. */
function withActivation(bundle: WorldTabs, key: string): WorldTabs {
  return {
    ...bundle,
    activeKey: key,
    history: [key, ...bundle.history.filter((entry) => entry !== key)],
  };
}

/**
 * Selecciona el mundo actual.
 *
 * La primera vez crea su bundle con la pestaña base y en las siguientes
 * restaura el que ya tenía (pestañas, activa e historial) sin tocar los de los
 * demás mundos.
 */
export function selectWorld(
  state: ShellTabsState,
  worldId: string,
): ShellTabsState {
  if (state.currentWorldId === worldId) {
    return state;
  }

  if (state.bundles[worldId] !== undefined) {
    return { ...state, currentWorldId: worldId };
  }

  return {
    currentWorldId: worldId,
    bundles: { ...state.bundles, [worldId]: createWorldTabs(worldId) },
  };
}

/**
 * Abre una pestaña en el mundo actual o activa la que ya existe.
 *
 * Abrir dos veces la misma ficha o mapa no duplica la pestaña: solo la activa.
 * Una pestaña de otro mundo se ignora; el mundo se cambia con `selectWorld`.
 */
export function openTab(state: ShellTabsState, tab: WorldTab): ShellTabsState {
  const worldId = state.currentWorldId;
  const bundle = currentWorldTabs(state);

  if (worldId === null || bundle === undefined || tab.worldId !== worldId) {
    return state;
  }

  const key = tabKey(tab);

  if (bundle.tabs.some((open) => tabKey(open) === key)) {
    return activateTab(state, key);
  }

  return withBundle(
    state,
    worldId,
    withActivation({ ...bundle, tabs: [...bundle.tabs, tab] }, key),
  );
}

/**
 * Activa una pestaña abierta del mundo actual.
 *
 * Una clave desconocida o ya activa no cambia el estado.
 */
export function activateTab(
  state: ShellTabsState,
  key: string,
): ShellTabsState {
  const worldId = state.currentWorldId;
  const bundle = currentWorldTabs(state);

  if (worldId === null || bundle === undefined || bundle.activeKey === key) {
    return state;
  }

  if (!bundle.tabs.some((tab) => tabKey(tab) === key)) {
    return state;
  }

  return withBundle(state, worldId, withActivation(bundle, key));
}

/**
 * Cambia la sección de la pestaña base del mundo actual y la activa.
 *
 * Cambiar de sección no abre pestañas: solo lo hace pulsar una ficha o un mapa
 * concreto.
 */
export function setSection(
  state: ShellTabsState,
  section: WorldSection,
): ShellTabsState {
  const worldId = state.currentWorldId;
  const bundle = currentWorldTabs(state);

  if (worldId === null || bundle === undefined) {
    return state;
  }

  const index = bundle.tabs.findIndex((tab) => tab.kind === 'world');
  const base = bundle.tabs[index];

  if (base === undefined || base.kind !== 'world') {
    return state;
  }

  const key = tabKey(base);

  if (base.section === section && bundle.activeKey === key) {
    return state;
  }

  const tabs = bundle.tabs.map((tab, position) =>
    position === index ? { ...base, section } : tab,
  );

  return withBundle(state, worldId, withActivation({ ...bundle, tabs }, key));
}

/**
 * Cierra una pestaña del mundo actual.
 *
 * La pestaña base nunca se cierra, así que siempre queda una pestaña activa.
 * Si se cierra la activa, se vuelve a la entrada más reciente del historial que
 * siga abierta; si no hay, a la pestaña vecina (la anterior, o la siguiente si
 * era la primera). Cerrar una pestaña no activa no cambia la activa.
 */
export function closeTab(state: ShellTabsState, key: string): ShellTabsState {
  const worldId = state.currentWorldId;
  const bundle = currentWorldTabs(state);

  if (worldId === null || bundle === undefined) {
    return state;
  }

  const index = bundle.tabs.findIndex((tab) => tabKey(tab) === key);
  const closing = bundle.tabs[index];

  if (closing === undefined || closing.kind === 'world') {
    return state;
  }

  const tabs = bundle.tabs.filter((_, position) => position !== index);

  if (key !== bundle.activeKey) {
    return withBundle(state, worldId, { ...bundle, tabs });
  }

  // Se descartan las entradas cerradas al recorrer el historial.
  const fromHistory = bundle.history.find(
    (entry) => entry !== key && tabs.some((tab) => tabKey(tab) === entry),
  );

  if (fromHistory !== undefined) {
    return withBundle(
      state,
      worldId,
      withActivation({ ...bundle, tabs }, fromHistory),
    );
  }

  const neighbor = tabs[index - 1] ?? tabs[index];

  if (neighbor === undefined) {
    return withBundle(state, worldId, { ...bundle, tabs });
  }

  return withBundle(
    state,
    worldId,
    withActivation({ ...bundle, tabs }, tabKey(neighbor)),
  );
}

/**
 * Olvida las pestañas de un mundo borrado.
 *
 * Limpia su bundle y, si era el mundo actual, deja la selección vacía para que
 * el selector elija otro. No consulta guardias: el mundo ya no existe.
 */
export function removeWorld(
  state: ShellTabsState,
  worldId: string,
): ShellTabsState {
  if (state.bundles[worldId] === undefined) {
    return state;
  }

  const bundles: Record<string, WorldTabs> = { ...state.bundles };
  delete bundles[worldId];

  return {
    currentWorldId:
      state.currentWorldId === worldId ? null : state.currentWorldId,
    bundles,
  };
}
