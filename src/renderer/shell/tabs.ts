/**
 * Modelo de pestañas del shell.
 *
 * Es un módulo puro, sin React: el hook `use-shell-tabs` envuelve estas
 * funciones con `useReducer` y las pruebas pueden ejercitar todas las
 * transiciones sin DOM. Cada mundo tiene su propio espacio de pestañas y el
 * estado guarda uno por mundo, de modo que cambiar de mundo conserva los
 * demás sin mezclarlos.
 */

import type {
  EntityTypeColor,
  EntityTypeIcon,
} from '../../shared/contracts/entity-types';
import type { WorldSection } from '../../shared/contracts/preferences';
import type { WorldMarkTone } from '../lib/world-mark';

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
 * sin abrir pestañas. Las fichas, los mapas y los capítulos concretos sí abren
 * pestaña propia.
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
  | { readonly kind: 'map'; readonly worldId: string; readonly mapId: string }
  | {
      readonly kind: 'chapter';
      readonly worldId: string;
      readonly bookId: string;
      readonly chapterId: string;
    };

/**
 * Icono de presentación de una pestaña.
 *
 * La pestaña base del mundo, los mapas y los capítulos tienen icono propio; las
 * fichas usan el icono de su tipo.
 */
export type TabIcon = 'world' | 'map' | 'chapter' | EntityTypeIcon;

/**
 * Tono de presentación de una pestaña.
 *
 * Mundos y mapas usan el tono procedural de su marca; las fichas, el color de
 * su tipo.
 */
export type TabColor = WorldMarkTone | EntityTypeColor;

/**
 * Metadatos de presentación de una pestaña.
 *
 * Son opcionales y se persisten con el snapshot de pestañas (título, icono y
 * color) para que al reabrir una ficha o un mapa su nombre e icono aparezcan
 * desde el primer render, sin esperar a que carguen.
 */
export interface TabMeta {
  /** Título propio; si falta, la vista usa su etiqueta de respaldo. */
  readonly title?: string;
  /** Icono de mundo, de mapa o del tipo de la ficha. */
  readonly icon?: TabIcon;
  /** Tono del mundo, del mapa o color del tipo de la ficha. */
  readonly color?: TabColor;
}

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
  /**
   * Metadatos de presentación por clave de pestaña.
   *
   * Cerrar una pestaña descarta los suyos; borrar el mundo descarta el bundle
   * entero, así que no quedan metadatos huérfanos.
   */
  readonly meta: Readonly<Record<string, TabMeta>>;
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
 * en lugar de duplicarlo. Los capítulos añaden además su libro, porque el id de
 * capítulo solo es único dentro de él. Los ids son UUID, así que `:` no genera
 * colisiones.
 */
export function tabKey(tab: WorldTab): string {
  switch (tab.kind) {
    case 'world':
      return `world:${tab.worldId}`;
    case 'entity':
      return `entity:${tab.worldId}:${tab.entityId}`;
    case 'map':
      return `map:${tab.worldId}:${tab.mapId}`;
    case 'chapter':
      return `chapter:${tab.worldId}:${tab.bookId}:${tab.chapterId}`;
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

  return { tabs: [base], activeKey: tabKey(base), history: [], meta: {} };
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
 * Fusiona un parche sobre los metadatos actuales.
 *
 * Solo aplica los campos definidos: un parche parcial conserva lo que no
 * menciona y `undefined` no borra un campo existente.
 */
function mergeTabMeta(
  current: TabMeta | undefined,
  patch: Partial<TabMeta>,
): TabMeta {
  const title = patch.title ?? current?.title;
  const icon = patch.icon ?? current?.icon;
  const color = patch.color ?? current?.color;

  return {
    ...(title === undefined ? {} : { title }),
    ...(icon === undefined ? {} : { icon }),
    ...(color === undefined ? {} : { color }),
  };
}

/** Indica si los metadatos tienen los mismos campos definidos. */
function sameTabMeta(current: TabMeta | undefined, next: TabMeta): boolean {
  return (
    current?.title === next.title &&
    current?.icon === next.icon &&
    current?.color === next.color
  );
}

/** Metadatos sin la clave indicada; devuelve el mismo mapa si no la tenía. */
function withoutTabMeta(
  meta: Readonly<Record<string, TabMeta>>,
  key: string,
): Readonly<Record<string, TabMeta>> {
  if (meta[key] === undefined) {
    return meta;
  }

  const next = { ...meta };
  delete next[key];

  return next;
}

/**
 * Actualiza los metadatos de presentación de una pestaña abierta del mundo actual.
 *
 * Fusiona los campos del parche sin tocar la identidad de la pestaña: la clave
 * no depende del título, así que renombrar no duplica ni reordena pestañas. Una
 * clave desconocida o un parche sin cambios no altera el estado.
 */
export function updateTabMeta(
  state: ShellTabsState,
  key: string,
  patch: Partial<TabMeta>,
): ShellTabsState {
  const worldId = state.currentWorldId;
  const bundle = currentWorldTabs(state);

  if (
    worldId === null ||
    bundle === undefined ||
    !bundle.tabs.some((tab) => tabKey(tab) === key)
  ) {
    return state;
  }

  const current = bundle.meta[key];
  const merged = mergeTabMeta(current, patch);

  if (sameTabMeta(current, merged)) {
    return state;
  }

  return withBundle(state, worldId, {
    ...bundle,
    meta: { ...bundle.meta, [key]: merged },
  });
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
  // Cerrar una pestaña descarta sus metadatos de presentación.
  const meta = withoutTabMeta(bundle.meta, key);

  if (key !== bundle.activeKey) {
    return withBundle(state, worldId, { ...bundle, tabs, meta });
  }

  // Se descartan las entradas cerradas al recorrer el historial.
  const fromHistory = bundle.history.find(
    (entry) => entry !== key && tabs.some((tab) => tabKey(tab) === entry),
  );

  if (fromHistory !== undefined) {
    return withBundle(
      state,
      worldId,
      withActivation({ ...bundle, tabs, meta }, fromHistory),
    );
  }

  const neighbor = tabs[index - 1] ?? tabs[index];

  if (neighbor === undefined) {
    return withBundle(state, worldId, { ...bundle, tabs, meta });
  }

  return withBundle(
    state,
    worldId,
    withActivation({ ...bundle, tabs, meta }, tabKey(neighbor)),
  );
}

/**
 * Cierra un conjunto de pestañas de un bundle conservando el resto.
 *
 * Descarta los metadatos de las cerradas y las entradas de historial que ya no
 * existen. Si la activa estaba entre ellas, activa `preferredKey` cuando sigue
 * abierta o, si no, la pestaña base (o la primera que quede).
 */
function closeTabsIn(
  bundle: WorldTabs,
  closingKeys: ReadonlySet<string>,
  preferredKey?: string,
): WorldTabs {
  const tabs = bundle.tabs.filter((tab) => !closingKeys.has(tabKey(tab)));

  if (tabs.length === bundle.tabs.length) {
    return bundle;
  }

  const keptKeys = new Set(tabs.map(tabKey));
  const meta: Record<string, TabMeta> = {};

  for (const [key, value] of Object.entries(bundle.meta)) {
    if (keptKeys.has(key)) {
      meta[key] = value;
    }
  }

  const history = bundle.history.filter((entry) => keptKeys.has(entry));
  const base = tabs.find((tab) => tab.kind === 'world') ?? tabs[0];
  const preferred =
    preferredKey !== undefined && keptKeys.has(preferredKey)
      ? preferredKey
      : undefined;
  const fallback =
    preferred ?? (base === undefined ? bundle.activeKey : tabKey(base));
  const activeKey = keptKeys.has(bundle.activeKey)
    ? bundle.activeKey
    : fallback;

  if (activeKey === bundle.activeKey) {
    return { ...bundle, tabs, meta, history };
  }

  return withActivation({ ...bundle, tabs, meta, history }, activeKey);
}

/**
 * Cierra todas las pestañas de elemento del mundo actual.
 *
 * Conserva siempre la pestaña base del mundo y la deja activa; los metadatos de
 * las cerradas se descartan. Sin pestañas de elemento no cambia el estado.
 */
export function closeAllTabs(state: ShellTabsState): ShellTabsState {
  const worldId = state.currentWorldId;
  const bundle = currentWorldTabs(state);

  if (worldId === null || bundle === undefined) {
    return state;
  }

  const closing = new Set(
    bundle.tabs.filter((tab) => tab.kind !== 'world').map(tabKey),
  );

  if (closing.size === 0) {
    return state;
  }

  return withBundle(state, worldId, closeTabsIn(bundle, closing));
}

/**
 * Cierra las demás pestañas de elemento del mundo actual conservando `key`.
 *
 * La pestaña base nunca se cierra; si `key` es la base, se cierran todas las de
 * elemento. Si la activa se cierra, se activa la conservada. Una clave
 * desconocida o la ausencia de pestañas que cerrar no cambian el estado.
 */
export function closeOtherTabs(
  state: ShellTabsState,
  key: string,
): ShellTabsState {
  const worldId = state.currentWorldId;
  const bundle = currentWorldTabs(state);

  if (worldId === null || bundle === undefined) {
    return state;
  }

  if (!bundle.tabs.some((tab) => tabKey(tab) === key)) {
    return state;
  }

  const closing = new Set(
    bundle.tabs
      .filter((tab) => tab.kind !== 'world' && tabKey(tab) !== key)
      .map(tabKey),
  );

  if (closing.size === 0) {
    return state;
  }

  return withBundle(state, worldId, closeTabsIn(bundle, closing, key));
}

/**
 * Olvida las pestañas de un mundo borrado.
 *
 * Limpia su bundle, con pestañas y metadatos, y si era el mundo actual deja la
 * selección vacía para que el selector elija otro. No consulta guardias: el
 * mundo ya no existe.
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
