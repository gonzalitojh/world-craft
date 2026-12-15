import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { tabKey, type WorldTab } from '@/renderer/shell/tabs';
import {
  registerCloseGuard,
  useShellTabs,
} from '@/renderer/shell/use-shell-tabs';

const WORLD_A = '01900000-0000-7000-8000-00000000000a';
const WORLD_B = '01900000-0000-7000-8000-00000000000b';
const ENTITY_ID = '01900000-0000-7000-8000-0000000000a1';
const MAP_ID = '01900000-0000-7000-8000-0000000000c1';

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
const WORLD_KEY = tabKey(worldTab);
const ENTITY_KEY = tabKey(entityTab);
const MAP_KEY = tabKey(mapTab);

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
