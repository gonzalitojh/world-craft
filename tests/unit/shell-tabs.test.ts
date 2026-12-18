import { describe, expect, it } from 'vitest';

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
  type WorldTab,
} from '@/renderer/shell/tabs';

const WORLD_A = '01900000-0000-7000-8000-00000000000a';
const WORLD_B = '01900000-0000-7000-8000-00000000000b';
const ENTITY_A1 = '01900000-0000-7000-8000-0000000000a1';
const ENTITY_A2 = '01900000-0000-7000-8000-0000000000a2';
const MAP_A1 = '01900000-0000-7000-8000-0000000000c1';
const BOOK_A1 = '01900000-0000-7000-8000-0000000000d1';
const CHAPTER_A1 = '01900000-0000-7000-8000-0000000000e1';

const worldA: WorldTab = {
  kind: 'world',
  worldId: WORLD_A,
  section: 'summary',
};
const entityA1: WorldTab = {
  kind: 'entity',
  worldId: WORLD_A,
  entityId: ENTITY_A1,
};
const entityA2: WorldTab = {
  kind: 'entity',
  worldId: WORLD_A,
  entityId: ENTITY_A2,
};
const mapA1: WorldTab = { kind: 'map', worldId: WORLD_A, mapId: MAP_A1 };
const chapterA1: WorldTab = {
  kind: 'chapter',
  worldId: WORLD_A,
  bookId: BOOK_A1,
  chapterId: CHAPTER_A1,
};

/** Estado con el mundo A seleccionado y las pestañas indicadas abiertas. */
function inWorldA(...tabs: WorldTab[]): ShellTabsState {
  return tabs.reduce(openTab, selectWorld(INITIAL_SHELL_TABS_STATE, WORLD_A));
}

function keysOf(state: ShellTabsState): string[] {
  const bundle = currentWorldTabs(state);

  return bundle === undefined ? [] : bundle.tabs.map(tabKey);
}

function activeKeyOf(state: ShellTabsState): string | undefined {
  return currentWorldTabs(state)?.activeKey;
}

describe('tabKey', () => {
  it('usa solo el mundo en la pestaña base: la sección no cambia la clave', () => {
    expect(tabKey(worldA)).toBe(`world:${WORLD_A}`);
    expect(tabKey({ kind: 'world', worldId: WORLD_A, section: 'maps' })).toBe(
      tabKey(worldA),
    );
  });

  it('compone la clave de los documentos con el mundo y su id', () => {
    expect(tabKey(entityA1)).toBe(`entity:${WORLD_A}:${ENTITY_A1}`);
    expect(tabKey(mapA1)).toBe(`map:${WORLD_A}:${MAP_A1}`);
  });

  it('compone la clave del capítulo con mundo, libro y capítulo', () => {
    expect(tabKey(chapterA1)).toBe(
      `chapter:${WORLD_A}:${BOOK_A1}:${CHAPTER_A1}`,
    );
  });

  it('no mezcla el mismo capítulo de libros distintos', () => {
    expect(
      tabKey({ ...chapterA1, bookId: '01900000-0000-7000-8000-0000000000d2' }),
    ).not.toBe(tabKey(chapterA1));
  });

  it('distingue pestañas del mismo tipo y mundo por su id', () => {
    expect(tabKey(entityA1)).not.toBe(tabKey(entityA2));
    expect(tabKey(entityA1)).not.toBe(tabKey(worldA));
  });

  it('es estable para pestañas equivalentes', () => {
    expect(
      tabKey({ kind: 'entity', worldId: WORLD_A, entityId: ENTITY_A1 }),
    ).toBe(tabKey(entityA1));
  });

  it('no mezcla la misma ficha de mundos distintos', () => {
    expect(
      tabKey({ kind: 'entity', worldId: WORLD_B, entityId: ENTITY_A1 }),
    ).not.toBe(tabKey(entityA1));
  });
});

describe('selectWorld', () => {
  it('crea el bundle del mundo con la pestaña base en resumen y activa', () => {
    const state = selectWorld(INITIAL_SHELL_TABS_STATE, WORLD_A);

    expect(state.currentWorldId).toBe(WORLD_A);
    expect(currentWorldTabs(state)).toEqual({
      tabs: [worldA],
      activeKey: tabKey(worldA),
      history: [],
      meta: {},
    });
  });

  it('no toca el estado al volver a seleccionar el mismo mundo', () => {
    const state = inWorldA(entityA1);

    expect(selectWorld(state, WORLD_A)).toBe(state);
  });

  it('restaura el bundle de cada mundo sin mezclarlos', () => {
    const withA = inWorldA(entityA1);
    const withB = openTab(selectWorld(withA, WORLD_B), {
      kind: 'map',
      worldId: WORLD_B,
      mapId: MAP_A1,
    });
    const backToA = selectWorld(withB, WORLD_A);

    expect(backToA.bundles[WORLD_A]?.tabs.map(tabKey)).toEqual([
      tabKey(worldA),
      tabKey(entityA1),
    ]);
    expect(backToA.bundles[WORLD_A]?.activeKey).toBe(tabKey(entityA1));
    expect(backToA.bundles[WORLD_B]?.tabs).toHaveLength(2);
    expect(backToA.bundles[WORLD_B]?.activeKey).toBe(
      `map:${WORLD_B}:${MAP_A1}`,
    );
  });

  it('restaurar un bundle conserva su historial', () => {
    const activated = activateTab(
      inWorldA(entityA1, entityA2),
      tabKey(entityA1),
    );
    const restored = selectWorld(selectWorld(activated, WORLD_B), WORLD_A);

    expect(currentWorldTabs(restored)?.history).toEqual(
      currentWorldTabs(activated)?.history,
    );
  });
});

describe('openTab', () => {
  it('no abre nada sin mundo seleccionado', () => {
    expect(openTab(INITIAL_SHELL_TABS_STATE, entityA1)).toBe(
      INITIAL_SHELL_TABS_STATE,
    );
  });

  it('ignora pestañas de otro mundo', () => {
    const state = inWorldA();

    expect(
      openTab(state, { kind: 'entity', worldId: WORLD_B, entityId: ENTITY_A1 }),
    ).toBe(state);
  });

  it('abre una pestaña nueva, la activa y la apunta en el historial', () => {
    const state = openTab(inWorldA(), entityA1);

    expect(keysOf(state)).toEqual([tabKey(worldA), tabKey(entityA1)]);
    expect(activeKeyOf(state)).toBe(tabKey(entityA1));
    expect(currentWorldTabs(state)?.history).toEqual([tabKey(entityA1)]);
  });

  it('no duplica un documento ya abierto: solo lo activa', () => {
    const opened = inWorldA(entityA1, mapA1);
    const again = openTab(opened, entityA1);

    expect(keysOf(again)).toEqual(keysOf(opened));
    expect(activeKeyOf(again)).toBe(tabKey(entityA1));
    expect(
      currentWorldTabs(again)?.history.filter(
        (key) => key === tabKey(entityA1),
      ),
    ).toHaveLength(1);
  });

  it('abrir dos veces el mismo capítulo reutiliza su pestaña', () => {
    const opened = inWorldA(entityA1, chapterA1);
    const again = openTab(opened, chapterA1);

    expect(keysOf(again)).toEqual(keysOf(opened));
    expect(activeKeyOf(again)).toBe(tabKey(chapterA1));
  });

  it('la misma ficha en mundos distintos son pestañas distintas', () => {
    const inA = inWorldA(entityA1);
    const inB = openTab(selectWorld(inA, WORLD_B), {
      kind: 'entity',
      worldId: WORLD_B,
      entityId: ENTITY_A1,
    });

    expect(currentWorldTabs(inB)?.tabs).toHaveLength(2);
  });

  it('abrir la pestaña base no la duplica ni le cambia la sección', () => {
    const again = openTab(inWorldA(), {
      kind: 'world',
      worldId: WORLD_A,
      section: 'maps',
    });

    expect(keysOf(again)).toEqual([tabKey(worldA)]);
    expect(currentWorldTabs(again)?.tabs[0]).toEqual(worldA);
  });
});

describe('activateTab', () => {
  it('ignora claves que no están abiertas', () => {
    const state = inWorldA();

    expect(activateTab(state, 'desconocida')).toBe(state);
  });

  it('no altera el historial si la pestaña ya está activa', () => {
    const state = inWorldA(entityA1);

    expect(activateTab(state, tabKey(entityA1))).toBe(state);
  });

  it('mueve la clave al frente del historial sin cambiar las pestañas', () => {
    const state = inWorldA(entityA1);
    const activated = activateTab(state, tabKey(worldA));

    expect(activeKeyOf(activated)).toBe(tabKey(worldA));
    expect(currentWorldTabs(activated)?.history).toEqual([
      tabKey(worldA),
      tabKey(entityA1),
    ]);
    expect(keysOf(activated)).toEqual(keysOf(state));
  });

  it('no activa pestañas de otro mundo', () => {
    const inB = openTab(selectWorld(inWorldA(entityA1), WORLD_B), {
      kind: 'map',
      worldId: WORLD_B,
      mapId: MAP_A1,
    });
    const backToA = selectWorld(inB, WORLD_A);

    expect(activateTab(backToA, `map:${WORLD_B}:${MAP_A1}`)).toBe(backToA);
  });
});

describe('setSection', () => {
  it('no hace nada sin mundo seleccionado', () => {
    expect(setSection(INITIAL_SHELL_TABS_STATE, 'maps')).toBe(
      INITIAL_SHELL_TABS_STATE,
    );
  });

  it('cambia la sección de la pestaña base y la activa sin abrir pestañas', () => {
    const state = setSection(inWorldA(entityA1), 'maps');

    expect(keysOf(state)).toEqual([tabKey(worldA), tabKey(entityA1)]);
    expect(currentWorldTabs(state)?.tabs[0]).toEqual({
      kind: 'world',
      worldId: WORLD_A,
      section: 'maps',
    });
    expect(activeKeyOf(state)).toBe(tabKey(worldA));
  });

  it('no cambia la clave de la pestaña base al cambiar de sección', () => {
    const state = setSection(inWorldA(), 'entities');

    expect(keysOf(state)).toEqual([tabKey(worldA)]);
    expect(currentWorldTabs(state)?.history[0]).toBe(tabKey(worldA));
  });

  it('no altera el estado si la sección ya está activa', () => {
    const state = inWorldA();

    expect(setSection(state, 'summary')).toBe(state);
  });

  it('solo afecta al mundo actual', () => {
    const withA = inWorldA();
    const withB = selectWorld(withA, WORLD_B);
    const sectioned = setSection(withB, 'entities');

    expect(sectioned.bundles[WORLD_A]).toEqual(withA.bundles[WORLD_A]);
  });
});

describe('updateTabMeta', () => {
  it('no hace nada sin mundo seleccionado', () => {
    expect(updateTabMeta(INITIAL_SHELL_TABS_STATE, 'x', { title: 'X' })).toBe(
      INITIAL_SHELL_TABS_STATE,
    );
  });

  it('ignora claves que no están abiertas', () => {
    const state = inWorldA(entityA1);

    expect(updateTabMeta(state, 'desconocida', { title: 'X' })).toBe(state);
  });

  it('fusiona campos sin duplicar ni cambiar la clave de la pestaña', () => {
    const state = inWorldA(entityA1);
    const titled = updateTabMeta(state, tabKey(entityA1), { title: 'Árbol' });
    const completed = updateTabMeta(titled, tabKey(entityA1), {
      icon: 'leaf',
      color: 'moss',
    });

    expect(keysOf(completed)).toEqual(keysOf(state));
    expect(activeKeyOf(completed)).toBe(activeKeyOf(state));
    expect(completed.bundles[WORLD_A]?.meta[tabKey(entityA1)]).toEqual({
      title: 'Árbol',
      icon: 'leaf',
      color: 'moss',
    });
  });

  it('un parche parcial conserva los campos ya cargados', () => {
    const titled = updateTabMeta(inWorldA(entityA1), tabKey(entityA1), {
      title: 'Árbol',
      color: 'moss',
    });
    const reiconed = updateTabMeta(titled, tabKey(entityA1), { icon: 'leaf' });

    expect(reiconed.bundles[WORLD_A]?.meta[tabKey(entityA1)]).toEqual({
      title: 'Árbol',
      icon: 'leaf',
      color: 'moss',
    });
  });

  it('no cambia el estado si el parche no aporta nada nuevo', () => {
    const titled = updateTabMeta(inWorldA(entityA1), tabKey(entityA1), {
      title: 'Árbol',
    });

    expect(updateTabMeta(titled, tabKey(entityA1), { title: 'Árbol' })).toBe(
      titled,
    );
    expect(updateTabMeta(titled, tabKey(entityA1), {})).toBe(titled);
  });

  it('no filtra metadatos entre mundos', () => {
    const inA = updateTabMeta(inWorldA(entityA1), tabKey(entityA1), {
      title: 'A',
    });
    const worldBKey = `world:${WORLD_B}`;
    const inB = updateTabMeta(selectWorld(inA, WORLD_B), worldBKey, {
      title: 'B',
    });
    const backToA = selectWorld(inB, WORLD_A);

    expect(backToA.bundles[WORLD_A]?.meta[tabKey(entityA1)]).toEqual({
      title: 'A',
    });
    expect(backToA.bundles[WORLD_B]?.meta[worldBKey]).toEqual({ title: 'B' });
  });

  it('abrir de nuevo la misma ficha conserva sus metadatos', () => {
    const titled = updateTabMeta(inWorldA(entityA1), tabKey(entityA1), {
      title: 'Árbol',
    });
    const reopened = openTab(titled, entityA1);

    expect(reopened.bundles[WORLD_A]?.meta[tabKey(entityA1)]).toEqual({
      title: 'Árbol',
    });
  });

  it('cerrar una pestaña descarta sus metadatos', () => {
    const state = updateTabMeta(
      inWorldA(entityA1, entityA2),
      tabKey(entityA1),
      { title: 'Árbol' },
    );
    const closed = closeTab(state, tabKey(entityA1));

    expect(closed.bundles[WORLD_A]?.meta).toEqual({});
  });

  it('cerrar la pestaña activa también descarta sus metadatos', () => {
    const state = updateTabMeta(
      inWorldA(entityA1, entityA2),
      tabKey(entityA2),
      { title: 'Río' },
    );
    const closed = closeTab(state, tabKey(entityA2));

    expect(closed.bundles[WORLD_A]?.activeKey).toBe(tabKey(entityA1));
    expect(closed.bundles[WORLD_A]?.meta).toEqual({});
  });

  it('borrar el mundo descarta sus metadatos', () => {
    const state = updateTabMeta(inWorldA(entityA1), tabKey(entityA1), {
      title: 'Árbol',
    });
    const removed = removeWorld(state, WORLD_A);

    expect(removed.bundles[WORLD_A]).toBeUndefined();
  });
});

describe('closeTab', () => {
  it('no hace nada sin mundo seleccionado', () => {
    expect(closeTab(INITIAL_SHELL_TABS_STATE, 'x')).toBe(
      INITIAL_SHELL_TABS_STATE,
    );
  });

  it('nunca cierra la pestaña base del mundo', () => {
    const state = inWorldA();

    expect(closeTab(state, tabKey(worldA))).toBe(state);
  });

  it('ignora claves desconocidas', () => {
    const state = inWorldA(entityA1);

    expect(closeTab(state, 'desconocida')).toBe(state);
  });

  it('cerrar una pestaña no activa no cambia la activa', () => {
    const state = inWorldA(entityA1, entityA2);
    const closed = closeTab(state, tabKey(entityA1));

    expect(keysOf(closed)).toEqual([tabKey(worldA), tabKey(entityA2)]);
    expect(activeKeyOf(closed)).toBe(tabKey(entityA2));
  });

  it('al cerrar la activa vuelve a la entrada más reciente del historial', () => {
    const state = activateTab(inWorldA(entityA1, entityA2), tabKey(entityA1));
    const closed = closeTab(state, tabKey(entityA1));

    expect(activeKeyOf(closed)).toBe(tabKey(entityA2));
  });

  it('descarta del historial las claves ya cerradas', () => {
    const state: ShellTabsState = {
      currentWorldId: WORLD_A,
      bundles: {
        [WORLD_A]: {
          tabs: [worldA, entityA1],
          activeKey: tabKey(entityA1),
          history: [tabKey(entityA1), tabKey(entityA2), tabKey(worldA)],
          meta: {},
        },
      },
    };
    const closed = closeTab(state, tabKey(entityA1));

    expect(activeKeyOf(closed)).toBe(tabKey(worldA));
  });

  it('usa la pestaña vecina si el historial no tiene ninguna abierta', () => {
    const state: ShellTabsState = {
      currentWorldId: WORLD_A,
      bundles: {
        [WORLD_A]: {
          tabs: [worldA, entityA1, entityA2],
          activeKey: tabKey(entityA1),
          history: [],
          meta: {},
        },
      },
    };
    const closed = closeTab(state, tabKey(entityA1));

    expect(activeKeyOf(closed)).toBe(tabKey(worldA));
  });

  it('nunca deja el estado sin pestaña activa', () => {
    let state = inWorldA(entityA1, mapA1, entityA2);
    const closable = keysOf(state).filter((key) => key !== tabKey(worldA));

    for (const key of closable) {
      state = closeTab(state, key);
      expect(keysOf(state)).toContain(activeKeyOf(state));
    }

    expect(keysOf(state)).toEqual([tabKey(worldA)]);
    expect(activeKeyOf(state)).toBe(tabKey(worldA));
  });

  it('solo cierra pestañas del mundo actual', () => {
    const withA = inWorldA(entityA1);
    const withB = openTab(selectWorld(withA, WORLD_B), {
      kind: 'map',
      worldId: WORLD_B,
      mapId: MAP_A1,
    });
    const closed = closeTab(withB, tabKey(entityA1));

    expect(closed).toBe(withB);
    expect(closed.bundles[WORLD_A]).toEqual(withA.bundles[WORLD_A]);
  });
});

describe('closeAllTabs', () => {
  it('no hace nada sin mundo seleccionado', () => {
    expect(closeAllTabs(INITIAL_SHELL_TABS_STATE)).toBe(
      INITIAL_SHELL_TABS_STATE,
    );
  });

  it('no cambia el estado si solo está la pestaña base', () => {
    const state = inWorldA();

    expect(closeAllTabs(state)).toBe(state);
  });

  it('cierra todas las pestañas de elemento y deja la base activa', () => {
    const closed = closeAllTabs(inWorldA(entityA1, mapA1, entityA2));

    expect(keysOf(closed)).toEqual([tabKey(worldA)]);
    expect(activeKeyOf(closed)).toBe(tabKey(worldA));
  });

  it('mantiene la base activa si ya lo estaba', () => {
    const state = activateTab(inWorldA(entityA1), tabKey(worldA));
    const closed = closeAllTabs(state);

    expect(keysOf(closed)).toEqual([tabKey(worldA)]);
    expect(activeKeyOf(closed)).toBe(tabKey(worldA));
  });

  it('descarta los metadatos de las pestañas cerradas', () => {
    const state = updateTabMeta(
      updateTabMeta(inWorldA(entityA1, entityA2), tabKey(entityA1), {
        title: 'Árbol',
      }),
      tabKey(entityA2),
      { title: 'Río' },
    );
    const closed = closeAllTabs(state);

    expect(closed.bundles[WORLD_A]?.meta).toEqual({});
  });

  it('solo afecta al mundo actual', () => {
    const withA = inWorldA(entityA1);
    const withB = openTab(selectWorld(withA, WORLD_B), {
      kind: 'map',
      worldId: WORLD_B,
      mapId: MAP_A1,
    });
    const closed = closeAllTabs(withB);

    expect(closed.bundles[WORLD_A]).toEqual(withA.bundles[WORLD_A]);
    expect(closed.bundles[WORLD_B]?.tabs).toHaveLength(1);
  });
});

describe('closeOtherTabs', () => {
  it('no hace nada sin mundo seleccionado', () => {
    expect(closeOtherTabs(INITIAL_SHELL_TABS_STATE, 'x')).toBe(
      INITIAL_SHELL_TABS_STATE,
    );
  });

  it('ignora claves desconocidas', () => {
    const state = inWorldA(entityA1);

    expect(closeOtherTabs(state, 'desconocida')).toBe(state);
  });

  it('conserva la pestaña indicada y la base, y cierra el resto', () => {
    const closed = closeOtherTabs(
      inWorldA(entityA1, mapA1, entityA2),
      tabKey(entityA1),
    );

    expect(keysOf(closed)).toEqual([tabKey(worldA), tabKey(entityA1)]);
    expect(activeKeyOf(closed)).toBe(tabKey(entityA1));
  });

  it('mantiene la activa si es la conservada', () => {
    const closed = closeOtherTabs(inWorldA(entityA1, mapA1), tabKey(mapA1));

    expect(keysOf(closed)).toEqual([tabKey(worldA), tabKey(mapA1)]);
    expect(activeKeyOf(closed)).toBe(tabKey(mapA1));
  });

  it('con la base como clave cierra todas las pestañas de elemento', () => {
    const closed = closeOtherTabs(inWorldA(entityA1, mapA1), tabKey(worldA));

    expect(keysOf(closed)).toEqual([tabKey(worldA)]);
    expect(activeKeyOf(closed)).toBe(tabKey(worldA));
  });

  it('descarta los metadatos de las cerradas y conserva los de la indicada', () => {
    const state = updateTabMeta(
      updateTabMeta(inWorldA(entityA1, entityA2), tabKey(entityA1), {
        title: 'Árbol',
      }),
      tabKey(entityA2),
      { title: 'Río' },
    );
    const closed = closeOtherTabs(state, tabKey(entityA1));

    expect(closed.bundles[WORLD_A]?.meta).toEqual({
      [tabKey(entityA1)]: { title: 'Árbol' },
    });
  });

  it('no cambia el estado si no hay otras pestañas que cerrar', () => {
    const state = inWorldA(entityA1);

    expect(closeOtherTabs(state, tabKey(entityA1))).toBe(state);
  });
});

describe('removeWorld', () => {
  it('limpia el bundle y la selección si era el mundo actual', () => {
    const removed = removeWorld(inWorldA(entityA1), WORLD_A);

    expect(removed.currentWorldId).toBeNull();
    expect(currentWorldTabs(removed)).toBeUndefined();
    expect(removed.bundles[WORLD_A]).toBeUndefined();
  });

  it('no toca la selección si el mundo borrado no era el actual', () => {
    const withB = selectWorld(inWorldA(entityA1), WORLD_B);
    const removed = removeWorld(withB, WORLD_A);

    expect(removed.currentWorldId).toBe(WORLD_B);
    expect(removed.bundles[WORLD_A]).toBeUndefined();
    expect(removed.bundles[WORLD_B]).toEqual(withB.bundles[WORLD_B]);
  });

  it('ignora mundos desconocidos', () => {
    const state = inWorldA();

    expect(removeWorld(state, WORLD_B)).toBe(state);
  });
});
