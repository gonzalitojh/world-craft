import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useEntityCount } from '@/renderer/hooks/use-entity-count';
import { ENTITY_COUNT_INITIAL } from '@/renderer/lib/entity-count';
import {
  ENTITY_LIST_LIMIT_DEFAULT,
  type EntityListInput,
  type EntitySummary,
  type WorldCraftEntitiesApi,
} from '@/shared/contracts/entities';
import { ipcOk } from '@/shared/contracts/result';
import type { WorldCraftApi } from '@/shared/contracts/world-craft-api';

const WORLD_A = '01900000-0000-7000-8000-00000000000a';
const WORLD_B = '01900000-0000-7000-8000-00000000000b';

type ListMock = ReturnType<typeof vi.fn<WorldCraftEntitiesApi['list']>>;

interface HookProps {
  readonly worldId: string | null;
  readonly refreshKey?: string;
}

/** Lista simulada: el recuento solo depende de su longitud. */
function summaries(count: number): readonly EntitySummary[] {
  return Object.freeze(
    Array.from({ length: count }, (_, index) => ({
      id: `entity-${index}`,
    })) as unknown as readonly EntitySummary[],
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

function installList(list: ListMock): ListMock {
  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: {
      entities: { list },
    } satisfies Partial<WorldCraftApi>,
  });

  return list;
}

function renderCount(initialProps: HookProps) {
  return renderHook(
    (props: HookProps) => useEntityCount(props.worldId, props.refreshKey),
    { initialProps },
  );
}

describe('hook de recuento de fichas', () => {
  it('con mundo null no llama a entities.list y queda en carga', () => {
    const list = installList(
      vi.fn<WorldCraftEntitiesApi['list']>(async () => ipcOk(summaries(3))),
    );

    const { result } = renderCount({ worldId: null, refreshKey: 'clave' });

    expect(result.current).toEqual(ENTITY_COUNT_INITIAL);
    expect(list).not.toHaveBeenCalled();
  });

  it('carga el recuento inicial del mundo con el límite por defecto', async () => {
    const list = installList(
      vi.fn<WorldCraftEntitiesApi['list']>(async () => ipcOk(summaries(3))),
    );

    const { result } = renderCount({ worldId: WORLD_A, refreshKey: 'clave' });

    await waitFor(() => {
      expect(result.current).toEqual({
        state: 'ready',
        count: 3,
        capped: false,
      });
    });
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({
      worldId: WORLD_A,
      filter: { limit: ENTITY_LIST_LIMIT_DEFAULT },
    } satisfies EntityListInput);
  });

  it('un mundo sin fichas devuelve recuento cero listo', async () => {
    installList(
      vi.fn<WorldCraftEntitiesApi['list']>(async () => ipcOk(summaries(0))),
    );

    const { result } = renderCount({ worldId: WORLD_A });

    await waitFor(() => {
      expect(result.current).toEqual({
        state: 'ready',
        count: 0,
        capped: false,
      });
    });
  });

  it('con la misma clave de refresco no repite la llamada al re-renderizar', async () => {
    const list = installList(
      vi.fn<WorldCraftEntitiesApi['list']>(async () => ipcOk(summaries(2))),
    );
    const { result, rerender } = renderCount({
      worldId: WORLD_A,
      refreshKey: 'misma',
    });

    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });

    rerender({ worldId: WORLD_A, refreshKey: 'misma' });
    rerender({ worldId: WORLD_A, refreshKey: 'misma' });

    expect(list).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual({
      state: 'ready',
      count: 2,
      capped: false,
    });
  });

  it('al cambiar la clave repite la lectura: refleja altas seguidas y una baja', async () => {
    let total = 1;
    const list = installList(
      vi.fn<WorldCraftEntitiesApi['list']>(async () => ipcOk(summaries(total))),
    );
    const { result, rerender } = renderCount({
      worldId: WORLD_A,
      refreshKey: 'k1',
    });

    await waitFor(() => {
      expect(result.current.count).toBe(1);
    });

    // Alta (crear o duplicar una ficha) seguida de otra alta.
    total = 2;
    rerender({ worldId: WORLD_A, refreshKey: 'k2' });

    await waitFor(() => {
      expect(result.current.count).toBe(2);
    });

    total = 3;
    rerender({ worldId: WORLD_A, refreshKey: 'k3' });

    await waitFor(() => {
      expect(result.current.count).toBe(3);
    });

    // Baja al mover a la papelera: el mismo mecanismo refresca el contador.
    total = 2;
    rerender({ worldId: WORLD_A, refreshKey: 'k4' });

    await waitFor(() => {
      expect(result.current.count).toBe(2);
    });
    expect(list).toHaveBeenCalledTimes(4);
  });

  it('al cambiar de mundo no muestra el recuento del anterior mientras carga', async () => {
    const pendingB =
      deferred<ReturnType<typeof ipcOk<readonly EntitySummary[]>>>();
    const list = installList(
      vi.fn<WorldCraftEntitiesApi['list']>((input: EntityListInput) =>
        input.worldId === WORLD_B
          ? pendingB.promise
          : Promise.resolve(ipcOk(summaries(3))),
      ),
    );
    const { result, rerender } = renderCount({
      worldId: WORLD_A,
      refreshKey: 'k1',
    });

    await waitFor(() => {
      expect(result.current.count).toBe(3);
    });

    rerender({ worldId: WORLD_B, refreshKey: 'k1' });

    // La guarda por mundo devuelve el estado inicial, nunca el 3 anterior.
    expect(result.current).toEqual(ENTITY_COUNT_INITIAL);

    await act(async () => {
      pendingB.resolve(ipcOk(summaries(5)));
    });

    await waitFor(() => {
      expect(result.current).toEqual({
        state: 'ready',
        count: 5,
        capped: false,
      });
    });
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ worldId: WORLD_B }),
    );
  });

  it('si mundo y clave cambian a la vez hace una sola llamada para el nuevo mundo', async () => {
    const list = installList(
      vi.fn<WorldCraftEntitiesApi['list']>((input: EntityListInput) =>
        Promise.resolve(ipcOk(summaries(input.worldId === WORLD_B ? 5 : 3))),
      ),
    );
    const { result, rerender } = renderCount({
      worldId: WORLD_A,
      refreshKey: 'k1',
    });

    await waitFor(() => {
      expect(result.current.count).toBe(3);
    });
    expect(list).toHaveBeenCalledTimes(1);

    // Un único rerender cambia ambas dependencias del efecto a la vez.
    rerender({ worldId: WORLD_B, refreshKey: 'k2' });

    // Exactamente una llamada nueva, y es para el mundo B: sin duplicar
    // por tener dos dependencias cambiadas ni repetir la del anterior.
    expect(list).toHaveBeenCalledTimes(2);
    expect(
      list.mock.calls.filter(([input]) => input.worldId === WORLD_B),
    ).toHaveLength(1);
    expect(list).toHaveBeenLastCalledWith({
      worldId: WORLD_B,
      filter: { limit: ENTITY_LIST_LIMIT_DEFAULT },
    });

    await waitFor(() => {
      expect(result.current).toEqual({
        state: 'ready',
        count: 5,
        capped: false,
      });
    });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('descarta una respuesta obsoleta que llega tras cambiar la clave', async () => {
    const deferreds = Array.from({ length: 2 }, () =>
      deferred<ReturnType<typeof ipcOk<readonly EntitySummary[]>>>(),
    );
    let calls = 0;
    installList(
      vi.fn<WorldCraftEntitiesApi['list']>(() => {
        const current = deferreds[calls] ?? deferreds[1];
        calls += 1;

        return current!.promise;
      }),
    );
    const { result, rerender } = renderCount({
      worldId: WORLD_A,
      refreshKey: 'k1',
    });

    rerender({ worldId: WORLD_A, refreshKey: 'k2' });

    await act(async () => {
      deferreds[1]!.resolve(ipcOk(summaries(2)));
    });

    await waitFor(() => {
      expect(result.current.count).toBe(2);
    });

    // La petición anterior llega tarde: no debe pisar el recuento vigente.
    await act(async () => {
      deferreds[0]!.resolve(ipcOk(summaries(9)));
    });

    expect(result.current).toEqual({
      state: 'ready',
      count: 2,
      capped: false,
    });
  });

  it('un fallo de lectura deja el recuento en error sin número', async () => {
    installList(
      vi.fn<WorldCraftEntitiesApi['list']>(async () => {
        throw new Error('puente no disponible');
      }),
    );

    const { result } = renderCount({ worldId: WORLD_A, refreshKey: 'k1' });

    await waitFor(() => {
      expect(result.current).toEqual({
        state: 'error',
        count: null,
        capped: false,
      });
    });
  });
});
