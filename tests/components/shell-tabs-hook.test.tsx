import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { tabKey, type WorldTab } from '@/renderer/shell/tabs';
import {
  registerCloseGuard,
  useShellTabs,
} from '@/renderer/shell/use-shell-tabs';
import {
  WORLD_TABS_MAX_TABS_PER_WORLD,
  type WorldTabsEntry,
  type WorldTabsPreference,
} from '@/shared/contracts/preferences';

const WORLD_A = '01900000-0000-7000-8000-00000000000a';
const WORLD_B = '01900000-0000-7000-8000-00000000000b';
const ENTITY_ID = '01900000-0000-7000-8000-0000000000a1';
const MAP_ID = '01900000-0000-7000-8000-0000000000c1';
const BOOK_ID = '01900000-0000-7000-8000-0000000000d1';
const CHAPTER_ID = '01900000-0000-7000-8000-0000000000e1';

const worldTab: WorldTab = {
  kind: 'world',
  worldId: WORLD_A,
  section: 'summary',
};
const entityTab: WorldTab = {
  kind: 'entity',
  worldId: WORLD_A,
  entityId: ENTITY_ID,
};
const mapTab: WorldTab = { kind: 'map', worldId: WORLD_A, mapId: MAP_ID };
const chapterTab: WorldTab = {
  kind: 'chapter',
  worldId: WORLD_A,
  bookId: BOOK_ID,
  chapterId: CHAPTER_ID,
};
const WORLD_KEY = tabKey(worldTab);
const ENTITY_KEY = tabKey(entityTab);
const MAP_KEY = tabKey(mapTab);
const CHAPTER_KEY = tabKey(chapterTab);

describe('hook de pestañas', () => {
  it('arranca sin mundo ni pestañas', () => {
    const { result } = renderHook(() => useShellTabs());

    expect(result.current.currentWorldId).toBeNull();
    expect(result.current.tabs).toEqual([]);
    expect(result.current.activeKey).toBeNull();
    expect(result.current.activeTab).toBeUndefined();
  });

  it('seleccionar un mundo crea su pestaña base en resumen', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });

    expect(result.current.currentWorldId).toBe(WORLD_A);
    expect(result.current.tabs).toEqual([worldTab]);
    expect(result.current.activeKey).toBe(WORLD_KEY);
    expect(result.current.activeTab).toEqual(worldTab);
  });

  it('cambiar de mundo conserva las pestañas de cada mundo', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.selectWorld(WORLD_B);
    });
    act(() => {
      result.current.openTab({ kind: 'map', worldId: WORLD_B, mapId: MAP_ID });
    });

    expect(result.current.tabs).toHaveLength(2);

    act(() => {
      result.current.selectWorld(WORLD_A);
    });

    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.activeKey).toBe(ENTITY_KEY);
    expect(result.current.activeTab).toEqual(entityTab);
  });

  it('abrir dos veces el mismo documento no duplica la pestaña', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(entityTab);
    });

    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.activeKey).toBe(ENTITY_KEY);
  });

  it('cambiar de sección no abre pestañas: solo cambia y activa la base', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.setSection('maps');
    });

    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.activeKey).toBe(WORLD_KEY);
    expect(result.current.tabs[0]).toEqual({
      kind: 'world',
      worldId: WORLD_A,
      section: 'maps',
    });
  });

  it('cerrar la activa respeta el historial', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(mapTab);
    });
    act(() => {
      result.current.activateTab(ENTITY_KEY);
    });

    let closed = false;
    act(() => {
      closed = result.current.requestCloseTab(ENTITY_KEY);
    });

    expect(closed).toBe(true);
    expect(result.current.activeKey).toBe(MAP_KEY);
    expect(result.current.tabs).toHaveLength(2);
  });

  it('cerrar una pestaña no activa no cambia la activa', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(mapTab);
    });

    act(() => {
      result.current.requestCloseTab(ENTITY_KEY);
    });

    expect(result.current.activeKey).toBe(MAP_KEY);
    expect(result.current.tabs).toHaveLength(2);
  });

  it('la pestaña base del mundo no se puede cerrar', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });

    let closed = true;
    act(() => {
      closed = result.current.requestCloseTab(WORLD_KEY);
    });

    expect(closed).toBe(false);
    expect(result.current.tabs).toHaveLength(1);
    expect(result.current.activeKey).toBe(WORLD_KEY);
  });

  it('no cierra claves desconocidas', () => {
    const { result } = renderHook(() => useShellTabs());

    let closed = true;
    act(() => {
      closed = result.current.requestCloseTab('desconocida');
    });

    expect(closed).toBe(false);
  });

  it('una guardia registrada puede impedir el cierre de su pestaña', () => {
    const { result } = renderHook(() => useShellTabs());
    const guard = vi.fn(() => false);

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    const unregister = registerCloseGuard(ENTITY_KEY, guard);

    let closed = true;
    act(() => {
      closed = result.current.requestCloseTab(ENTITY_KEY);
    });

    expect(closed).toBe(false);
    expect(guard).toHaveBeenCalled();
    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.activeKey).toBe(ENTITY_KEY);

    unregister();
  });

  it('la guardia deja de vetar al darla de baja', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    const unregister = registerCloseGuard(ENTITY_KEY, () => false);
    unregister();

    let closed = false;
    act(() => {
      closed = result.current.requestCloseTab(ENTITY_KEY);
    });

    expect(closed).toBe(true);
    expect(result.current.tabs).toHaveLength(1);
  });

  it('cada guardia solo se aplica a su pestaña', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(mapTab);
    });
    const unregister = registerCloseGuard(ENTITY_KEY, () => false);

    let closed = false;
    act(() => {
      closed = result.current.requestCloseTab(MAP_KEY);
    });

    expect(closed).toBe(true);
    expect(result.current.activeKey).toBe(ENTITY_KEY);

    unregister();
  });

  it('basta con que una de varias guardias vete el cierre', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    const unregisterAllow = registerCloseGuard(ENTITY_KEY, () => true);
    const unregisterVeto = registerCloseGuard(ENTITY_KEY, () => false);

    let closed = true;
    act(() => {
      closed = result.current.requestCloseTab(ENTITY_KEY);
    });

    expect(closed).toBe(false);

    unregisterVeto();

    act(() => {
      closed = result.current.requestCloseTab(ENTITY_KEY);
    });

    expect(closed).toBe(true);

    unregisterAllow();
  });

  it('removeWorld olvida el mundo actual y sus pestañas', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.removeWorld(WORLD_A);
    });

    expect(result.current.currentWorldId).toBeNull();
    expect(result.current.tabs).toEqual([]);
    expect(result.current.activeKey).toBeNull();
    expect(result.current.activeTab).toBeUndefined();
  });

  it('removeWorld no toca otro mundo abierto', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.selectWorld(WORLD_B);
    });
    act(() => {
      result.current.removeWorld(WORLD_A);
    });

    expect(result.current.currentWorldId).toBe(WORLD_B);

    act(() => {
      result.current.selectWorld(WORLD_A);
    });

    expect(result.current.tabs).toHaveLength(1);
  });
});

describe('cierre masivo de pestañas', () => {
  it('cierra todas las de elemento y deja la base activa', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(mapTab);
    });
    act(() => {
      result.current.updateTabMeta(ENTITY_KEY, { title: 'Árbol' });
    });

    let closed = false;
    act(() => {
      closed = result.current.requestCloseAllTabs();
    });

    expect(closed).toBe(true);
    expect(result.current.tabs).toEqual([worldTab]);
    expect(result.current.activeKey).toBe(WORLD_KEY);
    expect(result.current.meta).toEqual({});
  });

  it('una guardia que veta impide todos los cierres', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(mapTab);
    });
    const unregister = registerCloseGuard(MAP_KEY, () => false);

    let closed = true;
    act(() => {
      closed = result.current.requestCloseAllTabs();
    });

    expect(closed).toBe(false);
    expect(result.current.tabs).toHaveLength(3);

    unregister();
  });

  it('cierra las demás conservando la indicada', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(mapTab);
    });

    let closed = false;
    act(() => {
      closed = result.current.requestCloseOtherTabs(ENTITY_KEY);
    });

    expect(closed).toBe(true);
    expect(result.current.tabs).toEqual([worldTab, entityTab]);
    expect(result.current.activeKey).toBe(ENTITY_KEY);
  });

  it('una guardia en una candidata veta el cierre de las demás', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(mapTab);
    });
    const unregister = registerCloseGuard(ENTITY_KEY, () => false);

    let closed = true;
    act(() => {
      closed = result.current.requestCloseOtherTabs(MAP_KEY);
    });

    expect(closed).toBe(false);
    expect(result.current.tabs).toHaveLength(3);

    unregister();
  });

  it('no consulta la guardia de la pestaña conservada', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(mapTab);
    });
    const guard = vi.fn(() => false);
    const unregister = registerCloseGuard(MAP_KEY, guard);

    let closed = false;
    act(() => {
      closed = result.current.requestCloseOtherTabs(MAP_KEY);
    });

    expect(closed).toBe(true);
    expect(guard).not.toHaveBeenCalled();
    expect(result.current.tabs).toEqual([worldTab, mapTab]);

    unregister();
  });

  it('no cierra otras con una clave desconocida', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });

    let closed = true;
    act(() => {
      closed = result.current.requestCloseOtherTabs('desconocida');
    });

    expect(closed).toBe(false);
    expect(result.current.tabs).toHaveLength(2);
  });
});

const worldBTab: WorldTab = {
  kind: 'world',
  worldId: WORLD_B,
  section: 'summary',
};
const WORLD_B_KEY = tabKey(worldBTab);

/** Snapshot persistido con las entradas indicadas. */
function snapshot(
  currentWorldId: string | null,
  entries: WorldTabsPreference['entries'],
): WorldTabsPreference {
  return { currentWorldId, entries };
}

/** Entrada persistida de un mundo. */
function entry(
  tabs: WorldTabsEntry['tabs'],
  activeKey: string,
): WorldTabsEntry {
  return { tabs, activeKey };
}

/** Pestaña de ficha numerada para probar los límites del contrato. */
function entityTabOf(index: number): WorldTab {
  return {
    kind: 'entity',
    worldId: WORLD_A,
    entityId: `01900000-0000-7000-8000-${String(index).padStart(12, '0')}`,
  };
}

describe('hidratación y persistencia de pestañas', () => {
  it('adopta el snapshot inicial', () => {
    const { result } = renderHook(() =>
      useShellTabs({
        initial: snapshot(WORLD_A, {
          [WORLD_A]: entry([worldTab, entityTab], ENTITY_KEY),
        }),
      }),
    );

    expect(result.current.currentWorldId).toBe(WORLD_A);
    expect(result.current.tabs).toEqual([worldTab, entityTab]);
    expect(result.current.activeKey).toBe(ENTITY_KEY);
    expect(result.current.activeTab).toEqual(entityTab);
  });

  it('sin snapshot arranca vacío y no notifica', () => {
    const onChange = vi.fn();

    const { result } = renderHook(() =>
      useShellTabs({ initial: null, onChange }),
    );

    expect(result.current.currentWorldId).toBeNull();
    expect(result.current.tabs).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('solo adopta el snapshot una vez y no renotifica la adopción', () => {
    const onChange = vi.fn();
    const { result, rerender } = renderHook(
      (props: { readonly initial: WorldTabsPreference | null | undefined }) =>
        useShellTabs({ initial: props.initial, onChange }),
      { initialProps: { initial: undefined } },
    );

    rerender({
      initial: snapshot(WORLD_A, {
        [WORLD_A]: entry([worldTab], WORLD_KEY),
      }),
    });

    expect(result.current.currentWorldId).toBe(WORLD_A);
    expect(onChange).not.toHaveBeenCalled();

    // Un snapshot posterior (el eco de lo persistido) no pisa la sesión.
    rerender({
      initial: snapshot(WORLD_B, {
        [WORLD_B]: entry([worldBTab], WORLD_B_KEY),
      }),
    });

    expect(result.current.currentWorldId).toBe(WORLD_A);

    act(() => {
      result.current.openTab(entityTab);
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(
      snapshot(WORLD_A, {
        [WORLD_A]: entry([worldTab, entityTab], ENTITY_KEY),
      }),
    );
  });

  it('descarta un mundo actual sin entrada y activa la base si la clave no existe', () => {
    const { result } = renderHook(() =>
      useShellTabs({
        initial: snapshot(WORLD_B, {
          [WORLD_A]: entry([worldTab], ENTITY_KEY),
        }),
      }),
    );

    expect(result.current.currentWorldId).toBeNull();

    // La entrada del mundo A sí se conserva; al seleccionarlo se normaliza la
    // clave activa, que apuntaba a una pestaña inexistente.
    act(() => {
      result.current.selectWorld(WORLD_A);
    });

    expect(result.current.tabs).toEqual([worldTab]);
    expect(result.current.activeKey).toBe(WORLD_KEY);
  });

  it('mientras no llega la decisión no notifica cambios', () => {
    const onChange = vi.fn();
    const { result, rerender } = renderHook(
      (props: { readonly initial: WorldTabsPreference | null | undefined }) =>
        useShellTabs({ initial: props.initial, onChange }),
      { initialProps: { initial: undefined } },
    );

    act(() => {
      result.current.selectWorld(WORLD_A);
    });

    expect(onChange).not.toHaveBeenCalled();

    rerender({ initial: null });

    act(() => {
      result.current.openTab(entityTab);
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(
      snapshot(WORLD_A, {
        [WORLD_A]: entry([worldTab, entityTab], ENTITY_KEY),
      }),
    );
  });

  it('descarta entradas cuyas pestañas son de otro mundo', () => {
    const { result } = renderHook(() =>
      useShellTabs({
        initial: snapshot(WORLD_A, {
          [WORLD_A]: entry(
            [{ kind: 'entity', worldId: WORLD_B, entityId: ENTITY_ID }],
            ENTITY_KEY,
          ),
        }),
      }),
    );

    expect(result.current.currentWorldId).toBeNull();
    expect(result.current.tabs).toEqual([]);
  });

  it('removeWorld también sale del snapshot notificado', () => {
    const onChange = vi.fn();

    const { result } = renderHook(() =>
      useShellTabs({
        initial: snapshot(WORLD_A, {
          [WORLD_A]: entry([worldTab], WORLD_KEY),
          [WORLD_B]: entry([worldBTab], WORLD_B_KEY),
        }),
        onChange,
      }),
    );

    act(() => {
      result.current.removeWorld(WORLD_A);
    });

    expect(onChange).toHaveBeenLastCalledWith(
      snapshot(null, { [WORLD_B]: entry([worldBTab], WORLD_B_KEY) }),
    );
  });

  it('respeta el límite de pestañas por mundo sin perder la activa', () => {
    const onChange = vi.fn();

    const { result } = renderHook(() =>
      useShellTabs({
        initial: snapshot(WORLD_A, { [WORLD_A]: entry([worldTab], WORLD_KEY) }),
        onChange,
      }),
    );
    const overflow = Array.from(
      { length: WORLD_TABS_MAX_TABS_PER_WORLD },
      (_, index) => entityTabOf(index),
    );

    act(() => {
      for (const tab of overflow) {
        result.current.openTab(tab);
      }
    });

    const notified = onChange.mock.lastCall?.[0] as
      WorldTabsPreference | undefined;
    const persisted = notified?.entries[WORLD_A];

    expect(persisted?.tabs).toHaveLength(WORLD_TABS_MAX_TABS_PER_WORLD);
    expect(persisted?.tabs.map((tab) => tabKey(tab))).toContain(
      tabKey(overflow.at(-1) as WorldTab),
    );
  });

  it('hidrata el capítulo persistido con su título e icono y lo deja activo', () => {
    const { result } = renderHook(() =>
      useShellTabs({
        initial: snapshot(WORLD_A, {
          [WORLD_A]: entry(
            [
              worldTab,
              {
                kind: 'chapter',
                worldId: WORLD_A,
                bookId: BOOK_ID,
                chapterId: CHAPTER_ID,
                meta: { title: 'El umbral', icon: 'chapter' },
              },
            ],
            CHAPTER_KEY,
          ),
        }),
      }),
    );

    expect(result.current.tabs).toEqual([worldTab, chapterTab]);
    expect(result.current.activeKey).toBe(CHAPTER_KEY);
    expect(result.current.activeTab).toEqual(chapterTab);
    expect(result.current.meta[CHAPTER_KEY]).toEqual({
      title: 'El umbral',
      icon: 'chapter',
    });
  });

  it('reconcilia la clave activa si el capítulo persistido ya no existe', () => {
    const { result } = renderHook(() =>
      useShellTabs({
        initial: snapshot(WORLD_A, {
          [WORLD_A]: entry([worldTab], CHAPTER_KEY),
        }),
      }),
    );

    expect(result.current.currentWorldId).toBe(WORLD_A);
    expect(result.current.tabs).toEqual([worldTab]);
    expect(result.current.activeKey).toBe(WORLD_KEY);
    expect(result.current.activeTab).toEqual(worldTab);
  });

  it('cuenta los capítulos para el límite sin perder la pestaña activa', () => {
    const onChange = vi.fn();
    const { result } = renderHook(() =>
      useShellTabs({
        initial: snapshot(WORLD_A, { [WORLD_A]: entry([worldTab], WORLD_KEY) }),
        onChange,
      }),
    );

    act(() => {
      for (let index = 0; index < WORLD_TABS_MAX_TABS_PER_WORLD; index += 1) {
        result.current.openTab(entityTabOf(index));
      }
    });
    act(() => {
      result.current.openTab(chapterTab);
    });

    const persisted = onChange.mock.lastCall?.[0] as
      WorldTabsPreference | undefined;
    const tabs = persisted?.entries[WORLD_A]?.tabs ?? [];

    expect(tabs).toHaveLength(WORLD_TABS_MAX_TABS_PER_WORLD);
    expect(tabs.at(-1)).toEqual({
      kind: 'chapter',
      worldId: WORLD_A,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
    });
    expect(persisted?.entries[WORLD_A]?.activeKey).toBe(CHAPTER_KEY);
  });
});

describe('metadatos de pestañas', () => {
  it('expone y fusiona metadatos por clave sin duplicar pestañas', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.updateTabMeta(ENTITY_KEY, { title: 'Árbol' });
    });
    act(() => {
      result.current.updateTabMeta(ENTITY_KEY, {
        icon: 'leaf',
        color: 'moss',
      });
    });

    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.meta[ENTITY_KEY]).toEqual({
      title: 'Árbol',
      icon: 'leaf',
      color: 'moss',
    });
  });

  it('no mezcla metadatos entre mundos', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.updateTabMeta(ENTITY_KEY, { title: 'A' });
    });
    act(() => {
      result.current.selectWorld(WORLD_B);
    });
    act(() => {
      result.current.updateTabMeta(WORLD_B_KEY, { title: 'B' });
    });

    expect(result.current.meta[WORLD_B_KEY]).toEqual({ title: 'B' });

    act(() => {
      result.current.selectWorld(WORLD_A);
    });

    expect(result.current.meta[ENTITY_KEY]).toEqual({ title: 'A' });
    expect(result.current.meta[WORLD_B_KEY]).toBeUndefined();
  });

  it('cerrar la pestaña descarta sus metadatos', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.updateTabMeta(ENTITY_KEY, { title: 'Árbol' });
    });
    act(() => {
      result.current.requestCloseTab(ENTITY_KEY);
    });

    expect(result.current.meta[ENTITY_KEY]).toBeUndefined();
  });

  it('persiste los metadatos por clave y los restaura al hidratar', () => {
    const onChange = vi.fn();
    const { result } = renderHook(() =>
      useShellTabs({ initial: null, onChange }),
    );

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(mapTab);
    });
    act(() => {
      result.current.updateTabMeta(ENTITY_KEY, {
        title: 'Mara Viento',
        icon: 'user-round',
        color: 'moss',
      });
    });
    act(() => {
      result.current.updateTabMeta(MAP_KEY, {
        title: 'Costa Norte',
        icon: 'map',
      });
    });

    const persisted = onChange.mock.lastCall?.[0] as
      WorldTabsPreference | undefined;

    expect(persisted?.entries[WORLD_A]?.tabs).toEqual([
      { kind: 'world', worldId: WORLD_A, section: 'summary' },
      {
        kind: 'entity',
        worldId: WORLD_A,
        entityId: ENTITY_ID,
        meta: { title: 'Mara Viento', icon: 'user-round', color: 'moss' },
      },
      {
        kind: 'map',
        worldId: WORLD_A,
        mapId: MAP_ID,
        meta: { title: 'Costa Norte', icon: 'map' },
      },
    ]);

    const { result: restored } = renderHook(() =>
      useShellTabs({ initial: persisted ?? null }),
    );

    // El primer render ya conoce nombre e icono: no hay parpadeo genérico.
    expect(restored.current.meta[ENTITY_KEY]).toEqual({
      title: 'Mara Viento',
      icon: 'user-round',
      color: 'moss',
    });
    expect(restored.current.meta[MAP_KEY]).toEqual({
      title: 'Costa Norte',
      icon: 'map',
    });
    expect(restored.current.meta[WORLD_KEY]).toBeUndefined();
  });

  it('persiste la identidad y los metadatos de una pestaña de capítulo', () => {
    const onChange = vi.fn();
    const { result } = renderHook(() =>
      useShellTabs({ initial: null, onChange }),
    );

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.openTab(chapterTab);
    });
    act(() => {
      result.current.updateTabMeta(CHAPTER_KEY, {
        title: 'El umbral',
        icon: 'chapter',
      });
    });

    const persisted = onChange.mock.lastCall?.[0] as
      WorldTabsPreference | undefined;

    expect(persisted?.entries[WORLD_A]?.tabs).toEqual([
      worldTab,
      {
        kind: 'chapter',
        worldId: WORLD_A,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        meta: { title: 'El umbral', icon: 'chapter' },
      },
    ]);
    expect(persisted?.entries[WORLD_A]?.activeKey).toBe(CHAPTER_KEY);

    const { result: restored } = renderHook(() =>
      useShellTabs({ initial: persisted ?? null }),
    );

    // Reaparece activa, con nombre e icono desde el primer render, sin esperar
    // a que la página cargue el capítulo.
    expect(restored.current.tabs).toEqual([worldTab, chapterTab]);
    expect(restored.current.activeKey).toBe(CHAPTER_KEY);
    expect(restored.current.activeTab).toEqual(chapterTab);
    expect(restored.current.meta[CHAPTER_KEY]).toEqual({
      title: 'El umbral',
      icon: 'chapter',
    });
  });

  it('hidrata un snapshot antiguo sin metadatos con meta vacía', () => {
    const { result } = renderHook(() =>
      useShellTabs({
        initial: snapshot(WORLD_A, {
          [WORLD_A]: entry([worldTab, entityTab], ENTITY_KEY),
        }),
      }),
    );

    expect(result.current.tabs).toEqual([worldTab, entityTab]);
    expect(result.current.meta).toEqual({});
  });

  it('cambiar el título se refleja en el snapshot sin duplicar metadatos', () => {
    const onChange = vi.fn();
    const { result } = renderHook(() =>
      useShellTabs({
        initial: snapshot(WORLD_A, {
          [WORLD_A]: entry(
            [
              worldTab,
              {
                kind: 'entity',
                worldId: WORLD_A,
                entityId: ENTITY_ID,
                meta: { title: 'Viejo', icon: 'user-round' },
              },
            ],
            ENTITY_KEY,
          ),
        }),
        onChange,
      }),
    );

    act(() => {
      result.current.updateTabMeta(ENTITY_KEY, { title: 'Nuevo' });
    });

    const persisted = onChange.mock.lastCall?.[0] as
      WorldTabsPreference | undefined;
    const tabs = persisted?.entries[WORLD_A]?.tabs ?? [];

    expect(tabs).toHaveLength(2);
    expect(tabs.filter((tab) => tab.kind === 'entity')).toEqual([
      {
        kind: 'entity',
        worldId: WORLD_A,
        entityId: ENTITY_ID,
        meta: { title: 'Nuevo', icon: 'user-round' },
      },
    ]);
  });

  it('no persiste metadatos de la pestaña base', () => {
    const onChange = vi.fn();
    const { result } = renderHook(() =>
      useShellTabs({ initial: null, onChange }),
    );

    act(() => {
      result.current.selectWorld(WORLD_A);
    });
    act(() => {
      result.current.updateTabMeta(WORLD_KEY, { title: 'Mundo A' });
    });

    expect(result.current.meta[WORLD_KEY]).toEqual({ title: 'Mundo A' });

    const persisted = onChange.mock.lastCall?.[0] as
      WorldTabsPreference | undefined;

    // La base solo conserva su sección: su presentación se deduce del mundo.
    expect(persisted?.entries[WORLD_A]?.tabs).toEqual([worldTab]);
  });
});
