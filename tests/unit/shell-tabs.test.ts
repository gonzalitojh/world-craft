import { describe, expect, it } from 'vitest';

import {
  HOME_TAB_KEY,
  INITIAL_SHELL_TABS_STATE,
  activateTab,
  closeTab,
  openTab,
  tabKey,
  type ShellTab,
  type ShellTabsState,
} from '@/renderer/shell/tabs';

const WORLD_A = '01900000-0000-7000-8000-00000000000a';
const WORLD_B = '01900000-0000-7000-8000-00000000000b';
const ENTITY_A1 = '01900000-0000-7000-8000-0000000000a1';
const ENTITY_A2 = '01900000-0000-7000-8000-0000000000a2';
const MAP_A1 = '01900000-0000-7000-8000-0000000000c1';

const worldA: ShellTab = { kind: 'world', worldId: WORLD_A };
const entitiesA: ShellTab = { kind: 'entities', worldId: WORLD_A };
const entityA1: ShellTab = {
  kind: 'entity',
  worldId: WORLD_A,
  entityId: ENTITY_A1,
};
const entityA2: ShellTab = {
  kind: 'entity',
  worldId: WORLD_A,
  entityId: ENTITY_A2,
};
const mapsA: ShellTab = { kind: 'maps', worldId: WORLD_A };
const mapA1: ShellTab = { kind: 'map', worldId: WORLD_A, mapId: MAP_A1 };

function openAll(...tabs: ShellTab[]): ShellTabsState {
  return tabs.reduce(openTab, INITIAL_SHELL_TABS_STATE);
}

function keysOf(state: ShellTabsState): string[] {
  return state.tabs.map(tabKey);
}

describe('tabKey', () => {
  it('usa el kind en las vistas globales', () => {
    expect(tabKey({ kind: 'home' })).toBe('home');
    expect(tabKey({ kind: 'worlds' })).toBe('worlds');
    expect(tabKey({ kind: 'trash' })).toBe('trash');
    expect(tabKey({ kind: 'settings' })).toBe('settings');
  });

  it('compone la clave de los documentos con el mundo y su id', () => {
    expect(tabKey(worldA)).toBe(`world:${WORLD_A}`);
    expect(tabKey(entitiesA)).toBe(`entities:${WORLD_A}`);
    expect(tabKey(entityA1)).toBe(`entity:${WORLD_A}:${ENTITY_A1}`);
    expect(tabKey(mapsA)).toBe(`maps:${WORLD_A}`);
    expect(tabKey(mapA1)).toBe(`map:${WORLD_A}:${MAP_A1}`);
  });

  it('distingue pestañas del mismo tipo y mundo por su id', () => {
    expect(tabKey(entityA1)).not.toBe(tabKey(entityA2));
    expect(tabKey(worldA)).not.toBe(tabKey(entitiesA));
  });

  it('es estable para pestañas equivalentes', () => {
    expect(
      tabKey({ kind: 'entity', worldId: WORLD_A, entityId: ENTITY_A1 }),
    ).toBe(tabKey(entityA1));
  });
});

describe('openTab', () => {
  it('abre una pestaña nueva, la activa y la apunta en el historial', () => {
    const state = openTab(INITIAL_SHELL_TABS_STATE, worldA);

    expect(keysOf(state)).toEqual([HOME_TAB_KEY, tabKey(worldA)]);
    expect(state.activeKey).toBe(tabKey(worldA));
    expect(state.history).toEqual([tabKey(worldA)]);
  });

  it('no duplica un documento ya abierto: solo lo activa', () => {
    const opened = openAll(worldA, entityA1, entitiesA);
    const again = openTab(opened, entityA1);

    expect(keysOf(again)).toEqual(keysOf(opened));
    expect(again.activeKey).toBe(tabKey(entityA1));
    expect(again.history[0]).toBe(tabKey(entityA1));
    expect(
      again.history.filter((key) => key === tabKey(entityA1)),
    ).toHaveLength(1);
  });

  it('considera pestañas distintas la misma ficha en mundos distintos', () => {
    const state = openAll(
      { kind: 'entity', worldId: WORLD_A, entityId: ENTITY_A1 },
      { kind: 'entity', worldId: WORLD_B, entityId: ENTITY_A1 },
    );

    expect(state.tabs).toHaveLength(3);
  });
});

describe('activateTab', () => {
  it('ignora claves que no están abiertas', () => {
    const state = openAll(worldA);

    expect(activateTab(state, 'desconocida')).toBe(state);
  });

  it('mueve la clave al frente del historial', () => {
    const state = openAll(worldA, entityA1);
    const activated = activateTab(state, tabKey(worldA));

    expect(activated.activeKey).toBe(tabKey(worldA));
    expect(activated.history).toEqual([tabKey(worldA), tabKey(entityA1)]);
    expect(keysOf(activated)).toEqual(keysOf(state));
  });

  it('no altera el historial si la pestaña ya está activa', () => {
    const state = openAll(worldA, entityA1);

    expect(activateTab(state, tabKey(entityA1))).toBe(state);
  });
});

describe('closeTab', () => {
  it('nunca cierra Inicio', () => {
    expect(closeTab(INITIAL_SHELL_TABS_STATE, HOME_TAB_KEY)).toBe(
      INITIAL_SHELL_TABS_STATE,
    );
  });

  it('ignora claves desconocidas', () => {
    const state = openAll(worldA);

    expect(closeTab(state, 'desconocida')).toBe(state);
  });

  it('cerrar una pestaña no activa no cambia la activa', () => {
    const state = openAll(worldA, entityA1);
    const closed = closeTab(state, tabKey(worldA));

    expect(keysOf(closed)).toEqual([HOME_TAB_KEY, tabKey(entityA1)]);
    expect(closed.activeKey).toBe(tabKey(entityA1));
  });

  it('al cerrar la activa vuelve a la entrada más reciente del historial', () => {
    const state = openAll(worldA, entityA1, {
      kind: 'world',
      worldId: WORLD_B,
    });
    const closed = closeTab(state, tabKey({ kind: 'world', worldId: WORLD_B }));

    expect(closed.activeKey).toBe(tabKey(entityA1));
    expect(keysOf(closed)).toEqual([
      HOME_TAB_KEY,
      tabKey(worldA),
      tabKey(entityA1),
    ]);
  });

  it('descarta del historial las claves ya cerradas', () => {
    const state: ShellTabsState = {
      tabs: [{ kind: 'home' }, entityA1],
      activeKey: tabKey(entityA1),
      history: [
        tabKey({ kind: 'world', worldId: WORLD_B }),
        tabKey(entityA1),
        HOME_TAB_KEY,
      ],
    };
    const closed = closeTab(state, tabKey(entityA1));

    expect(closed.activeKey).toBe(HOME_TAB_KEY);
  });

  it('usa la pestaña vecina si el historial no tiene ninguna abierta', () => {
    const state: ShellTabsState = {
      tabs: [{ kind: 'home' }, worldA, entityA1],
      activeKey: tabKey(worldA),
      history: [],
    };
    const closed = closeTab(state, tabKey(worldA));

    expect(closed.activeKey).toBe(HOME_TAB_KEY);
  });

  it('cerrar un mundo conserva sus fichas y mapas abiertos', () => {
    const opened = openAll(worldA, entityA1, mapA1);
    const active = activateTab(opened, tabKey(worldA));
    const closed = closeTab(active, tabKey(worldA));

    expect(keysOf(closed)).toEqual([
      HOME_TAB_KEY,
      tabKey(entityA1),
      tabKey(mapA1),
    ]);
    expect(closed.tabs.some((tab) => tabKey(tab) === tabKey(entityA1))).toBe(
      true,
    );
    expect(closed.tabs.some((tab) => tabKey(tab) === tabKey(mapA1))).toBe(true);
  });

  it('nunca deja el estado sin pestaña activa', () => {
    let state = openAll(worldA, entityA1, mapsA, mapA1);
    const closable = keysOf(state).filter((key) => key !== HOME_TAB_KEY);

    for (const key of closable) {
      state = closeTab(state, key);
      expect(state.tabs.some((tab) => tabKey(tab) === state.activeKey)).toBe(
        true,
      );
    }

    expect(keysOf(state)).toEqual([HOME_TAB_KEY]);
    expect(state.activeKey).toBe(HOME_TAB_KEY);
  });
});
