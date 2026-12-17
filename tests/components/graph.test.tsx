import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { GraphPage, useGraphSession } from '@/renderer/graph/graph-view';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import type { EntitySummary } from '@/shared/contracts/entities';
import type {
  RelationEdge,
  RelationEntityRef,
} from '@/shared/contracts/relations';
import { ipcErr, ipcOk } from '@/shared/contracts/result';
import type { WorldCraftApi } from '@/shared/contracts/world-craft-api';
import type { WorldDetail } from '@/shared/contracts/worlds';

const BASE_TIME = 1_760_000_000_000;
const WORLD_A = '01900000-0000-7000-8000-00000000000a';
const WORLD_B = '01900000-0000-7000-8000-00000000000b';
const TYPE_CHARACTER = '018f0000-0000-7000-8000-000000000101';
const TYPE_CITY = '018f0000-0000-7000-8000-000000000102';
const REL_LOCATED = '018f0000-0000-7000-8000-000000000201';

type EntityListResult = Awaited<ReturnType<WorldCraftApi['entities']['list']>>;
type RelationListResult = Awaited<
  ReturnType<WorldCraftApi['relations']['list']>
>;

function makeWorld(id: string, name: string): WorldDetail {
  return {
    id,
    name,
    slug: name.toLocaleLowerCase('es').replaceAll(' ', '-'),
    summary: null,
    genres: [],
    language: 'es',
    status: 'active',
    coverAssetId: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    archivedAt: null,
    description: null,
  };
}

const worldA = makeWorld(WORLD_A, 'Las Mareas Grises');
const worldB = makeWorld(WORLD_B, 'El Bosque Ahogado');

function makeEntity(
  id: string,
  name: string,
  overrides: Partial<EntitySummary> = {},
): EntitySummary {
  return {
    id,
    worldId: WORLD_A,
    typeId: TYPE_CHARACTER,
    typeKey: 'character',
    typeName: 'Personaje',
    typeIcon: 'user-round',
    typeColor: 'moss',
    name,
    slug: name.toLocaleLowerCase('es').replaceAll(' ', '-'),
    aliases: [],
    summary: null,
    imageAssetId: null,
    isFavorite: false,
    status: 'active',
    tags: [],
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

function entityRef(entity: EntitySummary): RelationEntityRef {
  return {
    id: entity.id,
    name: entity.name,
    typeKey: entity.typeKey,
    typeName: entity.typeName,
    typeIcon: entity.typeIcon,
    typeColor: entity.typeColor,
  };
}

function makeRelation(
  id: string,
  source: EntitySummary,
  target: EntitySummary,
  overrides: Partial<RelationEdge> = {},
): RelationEdge {
  return {
    id,
    worldId: WORLD_A,
    typeId: REL_LOCATED,
    typeKey: 'located-in',
    typeName: 'Ubicado en',
    typeInverseName: 'Contiene',
    typeColor: 'prussian',
    isSystemType: true,
    label: null,
    inverseLabel: null,
    notes: null,
    strength: 3,
    metadata: {},
    source: entityRef(source),
    target: entityRef(target),
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

const mara = makeEntity('entity-mara', 'Mara Viento');
const puerto = makeEntity('entity-puerto', 'Puerto Sal', {
  typeId: TYPE_CITY,
  typeKey: 'city',
  typeName: 'Ciudad',
  typeIcon: 'building-2',
  typeColor: 'ochre',
});
const bruma = makeEntity('entity-bruma', 'Bruma');

const maraToPuerto = makeRelation('relation-1', mara, puerto);

function renderWithI18n(ui: ReactElement) {
  return render(<I18nProvider locale="es">{ui}</I18nProvider>);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

interface GraphApiMocks {
  readonly entities?: WorldCraftApi['entities']['list'];
  readonly relations?: WorldCraftApi['relations']['list'];
}

function installGraphApi(mocks: GraphApiMocks = {}): void {
  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: {
      entities: {
        list:
          mocks.entities ?? (async () => ipcOk<readonly EntitySummary[]>([])),
      },
      relations: {
        list:
          mocks.relations ?? (async () => ipcOk<readonly RelationEdge[]>([])),
      },
    } satisfies Partial<WorldCraftApi>,
  });
}

describe('página de grafo', () => {
  it('muestra la carga y después el resumen con nodos y aristas', async () => {
    const entities = deferred<EntityListResult>();
    const relations = deferred<RelationListResult>();
    installGraphApi({
      entities: () => entities.promise,
      relations: () => relations.promise,
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    expect(screen.getByRole('status')).toHaveTextContent(
      messages.graph.loading,
    );

    await act(async () => {
      entities.resolve(ipcOk([mara, puerto]));
      relations.resolve(ipcOk([maraToPuerto]));
    });

    expect(
      await screen.findByText(messages.graph.count(2, 1)),
    ).toBeInTheDocument();
    // La región viva del lienzo permanece vacía; el estado de carga ya no está.
    expect(screen.queryByText(messages.graph.loading)).toBeNull();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(
      within(
        screen.getByRole('group', { name: messages.graph.canvasLabel }),
      ).getByRole('button', { name: /Mara Viento/ }),
    ).toBeInTheDocument();
  });

  it('un fallo muestra la alerta con reintento y el reintento recupera la vista', async () => {
    const user = userEvent.setup();
    let failing = true;
    installGraphApi({
      entities: async () =>
        failing ? ipcErr('INTERNAL_ERROR') : ipcOk([mara, puerto]),
      relations: async () =>
        failing ? ipcErr('INTERNAL_ERROR') : ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    const alert = await screen.findByRole('alert');

    expect(
      within(alert).getByText(messages.graph.errorTitle),
    ).toBeInTheDocument();

    failing = false;
    await user.click(
      within(alert).getByRole('button', { name: messages.graph.retry }),
    );

    expect(
      await screen.findByText(messages.graph.count(2, 1)),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('un fallo en una sola de las llamadas muestra la alerta de error', async () => {
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcErr('INTERNAL_ERROR'),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    const alert = await screen.findByRole('alert');

    expect(
      within(alert).getByText(messages.graph.errorTitle),
    ).toBeInTheDocument();
    expect(screen.queryByText(messages.graph.emptyRelationsTitle)).toBeNull();
  });

  it('un mundo sin fichas muestra el estado vacío de fichas', async () => {
    installGraphApi({
      entities: async () => ipcOk<readonly EntitySummary[]>([]),
      relations: async () => ipcOk<readonly RelationEdge[]>([]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    expect(
      await screen.findByText(messages.graph.emptyEntitiesTitle),
    ).toBeInTheDocument();
    expect(screen.queryByText(messages.graph.emptyRelationsTitle)).toBeNull();
  });

  it('sin fichas gana el vacío de fichas aunque haya relaciones', async () => {
    installGraphApi({
      entities: async () => ipcOk<readonly EntitySummary[]>([]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    expect(
      await screen.findByText(messages.graph.emptyEntitiesTitle),
    ).toBeInTheDocument();
    expect(screen.queryByText(messages.graph.emptyRelationsTitle)).toBeNull();
  });

  it('un mundo con fichas pero sin relaciones muestra el estado vacío de relaciones', async () => {
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk<readonly RelationEdge[]>([]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    expect(
      await screen.findByText(messages.graph.emptyRelationsTitle),
    ).toBeInTheDocument();
    expect(screen.queryByText(messages.graph.emptyEntitiesTitle)).toBeNull();
  });

  it('ignora las relaciones con extremos fuera de la lista de fichas', async () => {
    installGraphApi({
      entities: async () => ipcOk([mara]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    expect(
      await screen.findByText(messages.graph.count(1, 0)),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('group', { name: messages.graph.canvasLabel }),
    ).toBeInTheDocument();
  });

  it('cambio de mundo descarta la respuesta obsoleta', async () => {
    const pendingEntities = deferred<EntityListResult>();
    const pendingRelations = deferred<RelationListResult>();
    const maraInB = makeEntity('entity-mara', 'Mara Viento', {
      worldId: WORLD_B,
    });
    installGraphApi({
      entities: (input) =>
        input.worldId === WORLD_A
          ? pendingEntities.promise
          : Promise.resolve(ipcOk([maraInB])),
      relations: (input) =>
        input.worldId === WORLD_A
          ? pendingRelations.promise
          : Promise.resolve(ipcOk<readonly RelationEdge[]>([])),
    });

    const { rerender } = renderWithI18n(
      <GraphPage world={worldA} onOpenEntity={() => {}} />,
    );

    rerender(
      <I18nProvider locale="es">
        <GraphPage world={worldB} onOpenEntity={() => {}} />
      </I18nProvider>,
    );

    expect(
      await screen.findByText(messages.graph.emptyRelationsTitle),
    ).toBeInTheDocument();

    // La petición del mundo anterior llega tarde y con más datos.
    await act(async () => {
      pendingEntities.resolve(ipcOk([mara, puerto, bruma]));
      pendingRelations.resolve(
        ipcOk([maraToPuerto, makeRelation('relation-2', mara, bruma)]),
      );
    });

    expect(
      screen.getByText(messages.graph.emptyRelationsTitle),
    ).toBeInTheDocument();
    expect(screen.queryByText(messages.graph.count(3, 2))).toBeNull();
  });

  it('desmontaje durante la carga no lanza ni deja la vista montada', async () => {
    const pendingEntities = deferred<EntityListResult>();
    const pendingRelations = deferred<RelationListResult>();
    installGraphApi({
      entities: () => pendingEntities.promise,
      relations: () => pendingRelations.promise,
    });

    const { unmount } = renderWithI18n(
      <GraphPage world={worldA} onOpenEntity={() => {}} />,
    );

    expect(screen.getByRole('status')).toBeInTheDocument();

    unmount();
    expect(screen.queryByRole('status')).toBeNull();

    await act(async () => {
      pendingEntities.resolve(ipcOk([mara, puerto]));
      pendingRelations.resolve(ipcOk([maraToPuerto]));
    });

    expect(screen.queryByText(messages.graph.count(2, 1))).toBeNull();
  });

  it('no abre ninguna ficha al entrar', async () => {
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });
    const onOpenEntity = vi.fn();

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={onOpenEntity} />);

    await screen.findByRole('group', { name: messages.graph.canvasLabel });

    expect(onOpenEntity).not.toHaveBeenCalled();
  });

  it('arrastrar un nodo lo fija y Supr lo devuelve al layout', async () => {
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({
        width: 800,
        height: 600,
        top: 0,
        left: 0,
        right: 800,
        bottom: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    );

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    const node = await screen.findByRole('button', { name: /Mara Viento/ });
    const before = { left: node.style.left, top: node.style.top };

    fireEvent.pointerDown(node, {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 60, clientY: 40 });
    fireEvent.pointerUp(node, { pointerId: 1 });

    // La posición soltada llega a la sesión y el layout la respeta.
    expect(node).toHaveAttribute('data-pinned', 'true');
    expect(node.style.left).not.toBe(before.left);
    expect(node.style.top).not.toBe(before.top);

    fireEvent.keyDown(node, { key: 'Delete' });

    // Al liberar la fijación, el layout determinista lo recoloca donde estaba.
    expect(node).not.toHaveAttribute('data-pinned');
    expect(node.style.left).toBe(before.left);
    expect(node.style.top).toBe(before.top);
  });

  it('el conmutador alterna simple y completa sin perder cámara ni fijados', async () => {
    const puertoConPortada = makeEntity('entity-puerto', 'Puerto Sal', {
      typeId: TYPE_CITY,
      typeKey: 'city',
      typeName: 'Ciudad',
      typeIcon: 'building-2',
      typeColor: 'ochre',
      imageAssetId: 'asset-cover',
    });
    installGraphApi({
      entities: async () => ipcOk([mara, puertoConPortada]),
      relations: async () =>
        ipcOk([makeRelation('relation-1', mara, puertoConPortada)]),
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({
        width: 800,
        height: 600,
        top: 0,
        left: 0,
        right: 800,
        bottom: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    );

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    const node = await screen.findByRole('button', { name: /Mara Viento/ });
    const layer = document.querySelector<HTMLElement>(
      '.wc-graph-canvas__nodes',
    );
    const camera = layer?.style.transform;

    fireEvent.pointerDown(node, {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 60, clientY: 40 });
    fireEvent.pointerUp(node, { pointerId: 1 });

    const pinned = { left: node.style.left, top: node.style.top };
    const simple = screen.getByRole('button', {
      name: messages.graph.modeSimple,
    });
    const full = screen.getByRole('button', {
      name: messages.graph.modeFull,
    });

    expect(simple).toHaveAttribute('aria-pressed', 'true');
    expect(full).toHaveAttribute('aria-pressed', 'false');
    expect(document.querySelector('.wc-graph-node__cover')).toBeNull();

    fireEvent.click(full);

    expect(full).toHaveAttribute('aria-pressed', 'true');
    expect(simple).toHaveAttribute('aria-pressed', 'false');
    expect(document.querySelector('.wc-graph-node__cover')).not.toBeNull();
    expect(node).toHaveAttribute('data-pinned', 'true');
    expect(node.style.left).toBe(pinned.left);
    expect(node.style.top).toBe(pinned.top);
    expect(layer?.style.transform).toBe(camera);

    fireEvent.click(simple);

    expect(document.querySelector('.wc-graph-node__cover')).toBeNull();
    expect(node.style.left).toBe(pinned.left);
    expect(node.style.top).toBe(pinned.top);
  });
});

describe('sesión del grafo', () => {
  interface SessionProps {
    readonly worldId: string;
  }

  function renderSession(worldId: string) {
    return renderHook((props: SessionProps) => useGraphSession(props.worldId), {
      initialProps: { worldId },
    });
  }

  it('empieza con los valores por defecto', () => {
    const { result } = renderSession(WORLD_A);

    expect(result.current.filters).toEqual({});
    expect(result.current.pinned.size).toBe(0);
    expect(result.current.selectedIds).toEqual([]);
    expect(result.current.focusNodeId).toBeNull();
    expect(result.current.mode).toBe('simple');
  });

  it('conserva el estado de la sesión al re-renderizar con el mismo mundo', () => {
    const { result, rerender } = renderSession(WORLD_A);

    act(() => {
      result.current.setFilters({ search: 'mara' });
      result.current.pin('entity-mara', { x: 10, y: 20 });
      result.current.pin('entity-puerto', { x: 30, y: 40 });
      result.current.unpin('entity-puerto');
      result.current.toggleSelected('entity-mara');
      result.current.toggleSelected('entity-puerto');
      result.current.toggleSelected('entity-puerto');
      result.current.setFocusNodeId('entity-mara');
      result.current.setMode('full');
    });

    rerender({ worldId: WORLD_A });

    expect(result.current.filters).toEqual({ search: 'mara' });
    expect(result.current.pinned.get('entity-mara')).toEqual({
      x: 10,
      y: 20,
    });
    expect(result.current.pinned.has('entity-puerto')).toBe(false);
    expect(result.current.selectedIds).toEqual(['entity-mara']);
    expect(result.current.focusNodeId).toBe('entity-mara');
    expect(result.current.mode).toBe('full');

    act(() => {
      result.current.clearPinned();
      result.current.clearSelected();
    });

    expect(result.current.pinned.size).toBe(0);
    expect(result.current.selectedIds).toEqual([]);
  });

  it('cambiar de mundo reinicia la sesión a los valores por defecto', () => {
    const { result, rerender } = renderSession(WORLD_A);

    act(() => {
      result.current.setFilters({ hideIsolated: true });
      result.current.pin('entity-mara', { x: 1, y: 2 });
      result.current.toggleSelected('entity-mara');
      result.current.setFocusNodeId('entity-mara');
      result.current.setMode('full');
    });

    rerender({ worldId: WORLD_B });

    expect(result.current.filters).toEqual({});
    expect(result.current.pinned.size).toBe(0);
    expect(result.current.selectedIds).toEqual([]);
    expect(result.current.focusNodeId).toBeNull();
    expect(result.current.mode).toBe('simple');
  });
});
