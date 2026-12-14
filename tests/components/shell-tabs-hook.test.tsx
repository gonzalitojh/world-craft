import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { tabKey, type ShellTab } from '@/renderer/shell/tabs';
import { useShellTabs } from '@/renderer/shell/use-shell-tabs';

const WORLD_ID = '01900000-0000-7000-8000-00000000000a';
const ENTITY_ID = '01900000-0000-7000-8000-0000000000a1';

const worldTab: ShellTab = { kind: 'world', worldId: WORLD_ID };
const entityTab: ShellTab = {
  kind: 'entity',
  worldId: WORLD_ID,
  entityId: ENTITY_ID,
};
const WORLD_KEY = tabKey(worldTab);
const ENTITY_KEY = tabKey(entityTab);

describe('hook de pestañas', () => {
  it('arranca con Inicio activo', () => {
    const { result } = renderHook(() => useShellTabs());

    expect(result.current.tabs).toEqual([{ kind: 'home' }]);
    expect(result.current.activeKey).toBe('home');
    expect(result.current.activeTab).toEqual({ kind: 'home' });
  });

  it('abrir dos veces el mismo documento no duplica la pestaña', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.openTab(worldTab);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    act(() => {
      result.current.openTab(entityTab);
    });

    expect(result.current.tabs).toHaveLength(3);
    expect(result.current.activeKey).toBe(ENTITY_KEY);
    expect(result.current.activeTab).toEqual(entityTab);
  });

  it('cerrar la activa respeta el historial', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.openTab(worldTab);
    });
    act(() => {
      result.current.openTab(entityTab);
    });

    let closed = false;
    act(() => {
      closed = result.current.requestCloseTab(ENTITY_KEY);
    });

    expect(closed).toBe(true);
    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.activeKey).toBe(WORLD_KEY);
  });

  it('cerrar una pestaña no activa no cambia la activa', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.openTab(worldTab);
    });
    act(() => {
      result.current.openTab(entityTab);
    });

    act(() => {
      result.current.requestCloseTab(WORLD_KEY);
    });

    expect(result.current.activeKey).toBe(ENTITY_KEY);
    expect(result.current.tabs).toHaveLength(2);
  });

  it('Inicio no se puede cerrar', () => {
    const { result } = renderHook(() => useShellTabs());

    let closed = true;
    act(() => {
      closed = result.current.requestCloseTab('home');
    });

    expect(closed).toBe(false);
    expect(result.current.tabs).toHaveLength(1);
  });

  it('una guardia registrada puede impedir el cierre de su pestaña', () => {
    const { result } = renderHook(() => useShellTabs());
    const guard = vi.fn(() => false);

    act(() => {
      result.current.openTab(entityTab);
    });
    result.current.registerCloseGuard(ENTITY_KEY, guard);

    let closed = true;
    act(() => {
      closed = result.current.requestCloseTab(ENTITY_KEY);
    });

    expect(closed).toBe(false);
    expect(guard).toHaveBeenCalled();
    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.activeKey).toBe(ENTITY_KEY);
  });

  it('la guardia deja de vetar al darla de baja', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.openTab(entityTab);
    });
    const unregister = result.current.registerCloseGuard(
      ENTITY_KEY,
      () => false,
    );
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
      result.current.openTab(worldTab);
    });
    act(() => {
      result.current.openTab(entityTab);
    });
    result.current.registerCloseGuard(ENTITY_KEY, () => false);

    let closed = false;
    act(() => {
      closed = result.current.requestCloseTab(WORLD_KEY);
    });

    expect(closed).toBe(true);
    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.activeKey).toBe(ENTITY_KEY);
  });

  it('basta con que una de varias guardias vete el cierre', () => {
    const { result } = renderHook(() => useShellTabs());

    act(() => {
      result.current.openTab(entityTab);
    });
    const unregisterAllow = result.current.registerCloseGuard(
      ENTITY_KEY,
      () => true,
    );
    const unregisterVeto = result.current.registerCloseGuard(
      ENTITY_KEY,
      () => false,
    );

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
});
