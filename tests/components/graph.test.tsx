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
import { afterEach, describe, expect, it, vi } from 'vitest';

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
const REL_NEAR = '018f0000-0000-7000-8000-000000000202';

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
const puertoToBruma = makeRelation('relation-2', puerto, bruma, {
  typeId: REL_NEAR,
  typeKey: 'near',
  typeName: 'Cerca de',
});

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

/** Rectángulo estable del lienzo: sin él la cámara no se mide en jsdom. */
function stubGraphViewport(width = 800, height = 600): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({
      width,
      height,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  );
}

interface GraphFullscreenStub {
  readonly requestFullscreen: ReturnType<typeof vi.fn<() => Promise<void>>>;
  readonly exitFullscreen: ReturnType<typeof vi.fn<() => Promise<void>>>;
  setElement(element: Element | null): void;
}

/**
 * Simula la Fullscreen API del navegador sobre el escenario del grafo: la
 * petición nativa, la salida y el elemento que el documento considera en
 * pantalla completa.
 */
function installGraphFullscreen(stage: HTMLElement): GraphFullscreenStub {
  let element: Element | null = null;
  const requestFullscreen = vi.fn<() => Promise<void>>(async () => {
    element = stage;
  });
  const exitFullscreen = vi.fn<() => Promise<void>>(async () => {
    element = null;
  });

  Object.defineProperties(document, {
    fullscreenEnabled: { configurable: true, get: () => true },
    fullscreenElement: { configurable: true, get: () => element },
  });
  Object.defineProperty(stage, 'requestFullscreen', {
    configurable: true,
    value: requestFullscreen,
  });
  Object.defineProperty(document, 'exitFullscreen', {
    configurable: true,
    value: exitFullscreen,
  });

  return {
    requestFullscreen,
    exitFullscreen,
    setElement(next) {
      element = next;
    },
  };
}

function graphStage(): HTMLElement {
  const stage = document.querySelector<HTMLElement>('.wc-graph-view__stage');

  if (stage === null) {
    throw new Error('Falta el escenario del grafo');
  }

  return stage;
}

function nodesLayer(): HTMLElement {
  const layer = document.querySelector<HTMLElement>('.wc-graph-canvas__nodes');

  if (layer === null) {
    throw new Error('Falta la capa de nodos');
  }

  return layer;
}

/** Lee la cámara aplicada a la capa de nodos (`translate` + `scale`). */
function cameraOf(layer: HTMLElement): {
  x: number;
  y: number;
  scale: number;
} {
  const match = /translate\(([^)]+)px, ([^)]+)px\) scale\(([^)]+)\)/.exec(
    layer.style.transform,
  );

  if (match === null) {
    throw new Error(`Transform inesperado: ${layer.style.transform}`);
  }

  return {
    x: Number(match[1]),
    y: Number(match[2]),
    scale: Number(match[3]),
  };
}

function canvasGroup(): HTMLElement {
  return screen.getByRole('group', { name: messages.graph.canvasLabel });
}

function canvasActions(): HTMLElement {
  return screen.getByRole('group', { name: messages.graph.canvasActions });
}

function controlsGroup(): HTMLElement {
  return screen.getByRole('group', { name: messages.graph.controlsGroup });
}

/** Abre un desplegable de tipos de la barra de controles. */
async function openTypeFilter(
  user: ReturnType<typeof userEvent.setup>,
  label: string = messages.graph.entityTypeFilter,
): Promise<void> {
  await user.click(
    screen.getByRole('button', {
      name: new RegExp(`^${label}:`),
    }),
  );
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
    expect(within(canvasGroup()).getByRole('status')).toBeEmptyDOMElement();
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

  it('el filtro por tipo de ficha reduce el grafo de inmediato', async () => {
    const user = userEvent.setup();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto, bruma]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(3, 1));

    // Sin filtro están todos los tipos marcados: desmarcar Personaje deja
    // visible solo Ciudad.
    await openTypeFilter(user);
    await user.click(screen.getByRole('checkbox', { name: 'Personaje' }));

    expect(screen.getByText(messages.graph.count(1, 0))).toBeInTheDocument();
    expect(
      within(canvasGroup()).queryByRole('button', { name: /Mara Viento/ }),
    ).toBeNull();
  });

  it('el filtro por tipo de relación reduce las aristas', async () => {
    const user = userEvent.setup();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto, bruma]),
      relations: async () => ipcOk([maraToPuerto, puertoToBruma]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(3, 2));

    // Sin filtro todas las casillas están marcadas: desmarcar «Ubicado en»
    // deja solo las aristas de «Cerca de».
    await openTypeFilter(user, messages.graph.relationTypeFilter);
    await user.click(screen.getByRole('checkbox', { name: 'Ubicado en' }));

    expect(screen.getByText(messages.graph.count(3, 1))).toBeInTheDocument();
  });

  it('ocultar fichas sin relaciones se activa y desactiva', async () => {
    const user = userEvent.setup();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto, bruma]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(3, 1));
    expect(
      within(canvasGroup()).getByRole('button', { name: /Bruma/ }),
    ).toBeInTheDocument();

    await user.click(screen.getByLabelText(messages.graph.hideIsolated));

    expect(screen.getByText(messages.graph.count(2, 1))).toBeInTheDocument();
    expect(
      within(canvasGroup()).queryByRole('button', { name: /Bruma/ }),
    ).toBeNull();

    await user.click(screen.getByLabelText(messages.graph.hideIsolated));

    expect(screen.getByText(messages.graph.count(3, 1))).toBeInTheDocument();
    expect(
      within(canvasGroup()).getByRole('button', { name: /Bruma/ }),
    ).toBeInTheDocument();
  });

  it('la búsqueda filtra el modelo y lista las coincidencias mientras se escribe', async () => {
    const user = userEvent.setup();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto, bruma]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(3, 1));

    await user.type(
      screen.getByLabelText(messages.graph.searchLabel),
      'puerto',
    );

    expect(screen.getByText(messages.graph.count(1, 0))).toBeInTheDocument();
    expect(
      within(canvasGroup()).getByRole('button', { name: /Puerto Sal/ }),
    ).toBeInTheDocument();
    expect(
      within(canvasGroup()).queryByRole('button', { name: /Mara Viento/ }),
    ).toBeNull();
    expect(
      within(
        screen.getByRole('list', { name: messages.graph.searchMatches }),
      ).getByRole('button', { name: /Puerto Sal/ }),
    ).toBeInTheDocument();
  });

  it('elegir una coincidencia centra el nodo en el lienzo', async () => {
    const user = userEvent.setup();
    stubGraphViewport();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto, bruma]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(3, 1));
    await user.type(screen.getByLabelText(messages.graph.searchLabel), 'mara');

    await user.click(
      within(
        screen.getByRole('list', { name: messages.graph.searchMatches }),
      ).getByRole('button', { name: /Mara Viento/ }),
    );

    const camera = cameraOf(nodesLayer());
    const node = within(canvasGroup()).getByRole('button', {
      name: /Mara Viento/,
    });
    const left = Number.parseFloat(node.style.left);
    const top = Number.parseFloat(node.style.top);

    // El nodo elegido queda en el centro del viewport (800 × 600). El estilo
    // CSS redondea posiciones, así que se toleran centésimas de píxel.
    expect(camera.x + left * camera.scale).toBeCloseTo(400, 2);
    expect(camera.y + top * camera.scale).toBeCloseTo(300, 2);
  });

  it('la lista de coincidencias se corta en el máximo', async () => {
    const user = userEvent.setup();
    const first = makeEntity('entity-1', 'Nodo 1');
    const second = makeEntity('entity-2', 'Nodo 2');
    const many = [
      first,
      second,
      makeEntity('entity-3', 'Nodo 3'),
      makeEntity('entity-4', 'Nodo 4'),
      makeEntity('entity-5', 'Nodo 5'),
      makeEntity('entity-6', 'Nodo 6'),
    ];
    installGraphApi({
      entities: async () => ipcOk(many),
      relations: async () => ipcOk([makeRelation('relation-1', first, second)]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(6, 1));
    await user.type(screen.getByLabelText(messages.graph.searchLabel), 'Nodo');

    expect(
      within(
        screen.getByRole('list', { name: messages.graph.searchMatches }),
      ).getAllByRole('button'),
    ).toHaveLength(5);
  });

  it('sin coincidencias la búsqueda muestra su estado', async () => {
    const user = userEvent.setup();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(2, 1));
    await user.type(screen.getByLabelText(messages.graph.searchLabel), 'zzz');

    expect(within(controlsGroup()).getByRole('status')).toHaveTextContent(
      messages.graph.searchNoMatches,
    );
    expect(
      screen.queryByRole('list', { name: messages.graph.searchMatches }),
    ).toBeNull();
  });

  it('la búsqueda ignora acentos y mayúsculas', async () => {
    const user = userEvent.setup();
    const nandu = makeEntity('entity-nandu', 'Ñandú');
    installGraphApi({
      entities: async () => ipcOk([mara, puerto, bruma, nandu]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(4, 1));
    const search = screen.getByLabelText(messages.graph.searchLabel);

    await user.type(search, 'BRUMA');

    expect(
      within(canvasGroup()).getByRole('button', { name: /Bruma/ }),
    ).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'nandu');

    expect(
      within(canvasGroup()).getByRole('button', { name: /Ñandú/ }),
    ).toBeInTheDocument();
  });

  it('repetir la búsqueda del mismo nodo vuelve a centrarlo', async () => {
    const user = userEvent.setup();
    stubGraphViewport();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto, bruma]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(3, 1));
    await user.type(screen.getByLabelText(messages.graph.searchLabel), 'mara');

    const match = within(
      screen.getByRole('list', { name: messages.graph.searchMatches }),
    ).getByRole('button', { name: /Mara Viento/ });
    const layer = nodesLayer();

    await user.click(match);
    expect(match).toHaveAttribute('aria-pressed', 'true');

    const centered = layer.style.transform;

    fireEvent.keyDown(canvasGroup(), { key: 'ArrowLeft' });

    const panned = layer.style.transform;

    expect(panned).not.toBe(centered);

    // Segundo clic: suelta el foco sin mover la cámara.
    await user.click(match);
    expect(match).toHaveAttribute('aria-pressed', 'false');
    expect(layer.style.transform).toBe(panned);

    // Tercer clic: vuelve a pedir el mismo nodo y lo centra otra vez.
    await user.click(match);
    expect(match).toHaveAttribute('aria-pressed', 'true');
    expect(layer.style.transform).toBe(centered);
  });

  it('un foco fuera del modelo filtrado se suelta y se puede volver a centrar', async () => {
    const user = userEvent.setup();
    stubGraphViewport();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(2, 1));

    const search = screen.getByLabelText(messages.graph.searchLabel);
    const maraMatch = (): HTMLElement =>
      within(
        screen.getByRole('list', { name: messages.graph.searchMatches }),
      ).getByRole('button', { name: /Mara Viento/ });

    await user.type(search, 'mara');
    await user.click(maraMatch());

    const layer = nodesLayer();
    const centered = layer.style.transform;

    // Otro término la saca del modelo: el foco se suelta solo y la cámara se
    // puede alejar sin perderlo.
    await user.clear(search);
    await user.type(search, 'puerto');
    fireEvent.keyDown(canvasGroup(), { key: 'ArrowLeft' });

    const panned = layer.style.transform;

    expect(panned).not.toBe(centered);

    await user.clear(search);
    await user.type(search, 'mara');

    // Un solo clic basta: el foco anterior ya no bloquea el centrado.
    expect(maraMatch()).toHaveAttribute('aria-pressed', 'false');

    await user.click(maraMatch());

    expect(maraMatch()).toHaveAttribute('aria-pressed', 'true');
    expect(layer.style.transform).toBe(centered);
  });

  it('un filtro que vacía el grafo mantiene los controles y se deshace', async () => {
    const user = userEvent.setup();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(2, 1));

    // Desmarcar Personaje deja solo Ciudad para poder vaciar el grafo con la
    // búsqueda.
    await openTypeFilter(user);
    await user.click(screen.getByRole('checkbox', { name: 'Personaje' }));
    await user.type(screen.getByLabelText(messages.graph.searchLabel), 'mara');

    expect(screen.getByText(messages.graph.count(0, 0))).toBeInTheDocument();
    expect(controlsGroup()).toBeInTheDocument();

    await user.clear(screen.getByLabelText(messages.graph.searchLabel));
    expect(screen.getByText(messages.graph.count(1, 0))).toBeInTheDocument();

    await openTypeFilter(user);
    await user.click(
      screen.getByRole('button', { name: messages.graph.allTypes }),
    );
    expect(screen.getByText(messages.graph.count(2, 1))).toBeInTheDocument();
  });

  it('sin ningún tipo marcado el grafo queda vacío y «Todos» lo restaura', async () => {
    const user = userEvent.setup();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto, bruma]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(3, 1));

    await openTypeFilter(user);
    await user.click(screen.getByRole('checkbox', { name: 'Personaje' }));
    await user.click(screen.getByRole('checkbox', { name: 'Ciudad' }));

    expect(screen.getByText(messages.graph.count(0, 0))).toBeInTheDocument();
    expect(controlsGroup()).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: messages.graph.allTypes }),
    );

    expect(screen.getByText(messages.graph.count(3, 1))).toBeInTheDocument();
  });

  it('seleccionar dos nodos abre un panel a cada lado', async () => {
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(2, 1));

    fireEvent.click(
      within(canvasGroup()).getByRole('button', { name: /Mara Viento/ }),
    );
    fireEvent.click(
      within(canvasGroup()).getByRole('button', { name: /Puerto Sal/ }),
    );

    expect(screen.getByRole('region', { name: 'Mara Viento' })).toHaveClass(
      'wc-graph-inspector--left',
    );
    expect(screen.getByRole('region', { name: 'Puerto Sal' })).toHaveClass(
      'wc-graph-inspector--right',
    );
  });

  it('un tercer nodo sustituye el panel más antiguo sin mover el otro', async () => {
    installGraphApi({
      entities: async () => ipcOk([mara, puerto, bruma]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(3, 1));

    for (const name of [/Mara Viento/, /Puerto Sal/, /Bruma/]) {
      fireEvent.click(within(canvasGroup()).getByRole('button', { name }));
    }

    expect(screen.queryByRole('region', { name: 'Mara Viento' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Puerto Sal' })).toHaveClass(
      'wc-graph-inspector--right',
    );
    expect(screen.getByRole('region', { name: 'Bruma' })).toHaveClass(
      'wc-graph-inspector--left',
    );
  });

  it('volver a pulsar el mismo nodo cierra su panel', async () => {
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(2, 1));

    const node = within(canvasGroup()).getByRole('button', {
      name: /Mara Viento/,
    });

    fireEvent.click(node);

    expect(
      screen.getByRole('region', { name: 'Mara Viento' }),
    ).toBeInTheDocument();

    fireEvent.click(node);

    expect(screen.queryByRole('region', { name: 'Mara Viento' })).toBeNull();
  });

  it('cerrar un panel libera su lado y devuelve el foco al nodo', async () => {
    const user = userEvent.setup();

    installGraphApi({
      entities: async () => ipcOk([mara, puerto, bruma]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(3, 1));

    fireEvent.click(
      within(canvasGroup()).getByRole('button', { name: /Mara Viento/ }),
    );
    fireEvent.click(
      within(canvasGroup()).getByRole('button', { name: /Puerto Sal/ }),
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.graph.inspectorClose('Puerto Sal'),
      }),
    );

    expect(screen.queryByRole('region', { name: 'Puerto Sal' })).toBeNull();
    expect(
      within(canvasGroup()).getByRole('button', { name: /Puerto Sal/ }),
    ).toHaveFocus();

    // El lado derecho quedó libre: el siguiente panel lo ocupa.
    fireEvent.click(
      within(canvasGroup()).getByRole('button', { name: /Bruma/ }),
    );

    expect(screen.getByRole('region', { name: 'Bruma' })).toHaveClass(
      'wc-graph-inspector--right',
    );
  });

  it('abrir ficha desde el panel usa la pestaña existente y conserva el grafo', async () => {
    const user = userEvent.setup();
    const onOpenEntity = vi.fn();

    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={onOpenEntity} />);

    await screen.findByText(messages.graph.count(2, 1));

    fireEvent.click(
      within(canvasGroup()).getByRole('button', { name: /Mara Viento/ }),
    );
    await user.click(
      screen.getByRole('button', { name: messages.graph.inspectorOpen }),
    );

    expect(onOpenEntity).toHaveBeenCalledWith('entity-mara');
    expect(
      screen.getByRole('region', { name: 'Mara Viento' }),
    ).toBeInTheDocument();
    expect(canvasGroup()).toBeInTheDocument();
  });

  it('restablecer posiciones libera los fijados sin mover la cámara', async () => {
    stubGraphViewport();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(2, 1));

    const reset = screen.getByRole('button', {
      name: messages.graph.resetPinned,
    });

    expect(reset).toBeDisabled();

    const maraNode = within(canvasGroup()).getByRole('button', {
      name: /Mara Viento/,
    });
    const puertoNode = within(canvasGroup()).getByRole('button', {
      name: /Puerto Sal/,
    });

    fireEvent.click(puertoNode);
    expect(puertoNode).toHaveAttribute('aria-pressed', 'true');

    fireEvent.pointerDown(maraNode, {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(maraNode, { pointerId: 1, clientX: 60, clientY: 40 });
    fireEvent.pointerUp(maraNode, { pointerId: 1 });

    expect(maraNode).toHaveAttribute('data-pinned', 'true');
    expect(reset).toBeEnabled();

    const layer = nodesLayer();
    const camera = layer.style.transform;

    fireEvent.click(reset);

    expect(maraNode).not.toHaveAttribute('data-pinned');
    expect(layer.style.transform).toBe(camera);
    expect(puertoNode).toHaveAttribute('aria-pressed', 'true');
    expect(reset).toBeDisabled();
  });

  it('centrar conserva el zoom y encuadrar lo recalcula', async () => {
    stubGraphViewport();
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(2, 1));

    const layer = nodesLayer();
    const fitted = cameraOf(layer).scale;

    fireEvent.keyDown(canvasGroup(), { key: '+' });

    const zoomed = cameraOf(layer).scale;

    expect(zoomed).toBeGreaterThan(fitted);

    fireEvent.click(
      within(canvasActions()).getByRole('button', {
        name: messages.graph.center,
      }),
    );

    // Centrar no toca la escala; el encuadre sí la devuelve al valor inicial.
    expect(cameraOf(layer).scale).toBe(zoomed);

    fireEvent.click(
      within(canvasActions()).getByRole('button', {
        name: messages.graph.fit,
      }),
    );

    expect(cameraOf(layer).scale).toBeCloseTo(fitted);
  });
});

describe('página de grafo: pantalla completa', () => {
  afterEach(() => {
    Reflect.deleteProperty(document, 'fullscreenEnabled');
    Reflect.deleteProperty(document, 'fullscreenElement');
    Reflect.deleteProperty(document, 'exitFullscreen');
  });

  async function renderGraph(): Promise<void> {
    installGraphApi({
      entities: async () => ipcOk([mara, puerto]),
      relations: async () => ipcOk([maraToPuerto]),
    });

    renderWithI18n(<GraphPage world={worldA} onOpenEntity={() => {}} />);

    await screen.findByText(messages.graph.count(2, 1));
  }

  function toggle(name: string): HTMLElement {
    return screen.getByRole('button', { name });
  }

  it('el conmutador de pantalla completa vive en la barra del lienzo', async () => {
    await renderGraph();

    const toolbar =
      document.querySelector<HTMLElement>('.wc-graph-view__toolbar');

    expect(toolbar).not.toBeNull();
    expect(
      within(toolbar as HTMLElement).queryByRole('button', {
        name: messages.graph.fullscreen.enter,
      }),
    ).toBeNull();
    expect(
      within(canvasActions()).getByRole('button', {
        name: messages.graph.fullscreen.enter,
      }),
    ).toBeInTheDocument();
  });

  it('el botón entra en pantalla completa nativa del escenario y sale con el botón', async () => {
    const user = userEvent.setup();

    await renderGraph();

    const stage = graphStage();
    const fullscreen = installGraphFullscreen(stage);
    const enter = toggle(messages.graph.fullscreen.enter);

    await user.click(enter);

    expect(fullscreen.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(stage).toHaveAttribute('data-fullscreen', 'true');
    expect(stage).toHaveAttribute('data-fullscreen-mode', 'native');
    // El foco entra en el lienzo para poder mover la cámara con el teclado.
    expect(canvasGroup()).toHaveFocus();

    const exit = toggle(messages.graph.fullscreen.exit);

    expect(exit).toHaveAttribute('aria-pressed', 'true');

    await user.click(exit);

    expect(fullscreen.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(stage).toHaveAttribute('data-fullscreen', 'false');
    expect(stage).not.toHaveAttribute('data-fullscreen-mode');
    expect(enter).toHaveFocus();
    expect(
      screen.getByText(messages.graph.fullscreen.exited),
    ).toBeInTheDocument();
  });

  it('el botón se bloquea mientras la petición está pendiente', async () => {
    const user = userEvent.setup();

    await renderGraph();

    const stage = graphStage();
    const fullscreen = installGraphFullscreen(stage);
    const request = deferred<void>();

    fullscreen.requestFullscreen.mockImplementation(() => request.promise);

    await user.click(toggle(messages.graph.fullscreen.enter));

    const pending = toggle(messages.graph.fullscreen.enter);

    expect(pending).toBeDisabled();
    expect(pending).toHaveAttribute('aria-busy', 'true');
    expect(stage).toHaveAttribute('data-fullscreen-pending', 'true');

    await act(async () => {
      fullscreen.setElement(stage);
      request.resolve();
    });

    expect(stage).toHaveAttribute('data-fullscreen-mode', 'native');
    expect(stage).not.toHaveAttribute('data-fullscreen-pending');
  });

  it('si el navegador no la concede no activa el modo ventana y lo explica', async () => {
    const user = userEvent.setup();

    await renderGraph();

    const stage = graphStage();

    await user.click(toggle(messages.graph.fullscreen.enter));

    expect(stage).toHaveAttribute('data-fullscreen', 'false');
    expect(stage).not.toHaveAttribute('data-fullscreen-mode');
    expect(
      screen.getByText(messages.graph.fullscreen.windowFallback),
    ).toBeInTheDocument();
    expect(canvasGroup()).not.toHaveFocus();
  });

  it('F11 sale del modo nativo y devuelve el foco al botón', async () => {
    const user = userEvent.setup();

    await renderGraph();

    const stage = graphStage();
    const fullscreen = installGraphFullscreen(stage);

    await user.click(toggle(messages.graph.fullscreen.enter));

    await act(async () => {
      fireEvent.keyDown(window, { key: 'F11' });
    });

    expect(fullscreen.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(stage).toHaveAttribute('data-fullscreen', 'false');
    expect(toggle(messages.graph.fullscreen.enter)).toHaveFocus();
  });

  it('la salida del navegador con Esc sincroniza el estado y devuelve el foco', async () => {
    const user = userEvent.setup();

    await renderGraph();

    const stage = graphStage();
    const fullscreen = installGraphFullscreen(stage);

    await user.click(toggle(messages.graph.fullscreen.enter));

    fullscreen.setElement(null);
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    expect(stage).toHaveAttribute('data-fullscreen', 'false');
    expect(toggle(messages.graph.fullscreen.enter)).toHaveFocus();
    expect(
      screen.getByText(messages.graph.fullscreen.exited),
    ).toBeInTheDocument();
  });

  it('sin pantalla completa los controles quedan fuera del escenario y una sola vez', async () => {
    await renderGraph();

    const stage = graphStage();
    const group = controlsGroup();

    expect(
      screen.getAllByRole('group', { name: messages.graph.controlsGroup }),
    ).toHaveLength(1);
    expect(stage.contains(group)).toBe(false);
    expect(group).not.toHaveClass('wc-graph-controls--floating');
  });

  it('en pantalla completa los controles flotan dentro del escenario y las acciones del lienzo siguen presentes', async () => {
    const user = userEvent.setup();

    await renderGraph();

    const stage = graphStage();

    installGraphFullscreen(stage);

    await user.click(toggle(messages.graph.fullscreen.enter));

    const group = within(stage).getByRole('group', {
      name: messages.graph.controlsGroup,
    });

    expect(
      screen.getAllByRole('group', { name: messages.graph.controlsGroup }),
    ).toHaveLength(1);
    expect(group).toHaveClass('wc-graph-controls--floating');
    expect(
      within(group).getByLabelText(messages.graph.searchLabel),
    ).toBeInTheDocument();

    // La barra de zoom del lienzo sigue dentro del escenario y visible.
    const actions = within(stage).getByRole('group', {
      name: messages.graph.canvasActions,
    });

    expect(actions).toHaveClass('wc-graph-canvas__actions');
    expect(actions).toBeVisible();
    // El conmutador de pantalla completa se ha movido aquí desde la barra
    // superior: dentro del escenario y junto a la cámara.
    expect(
      within(actions).getByRole('button', {
        name: messages.graph.fullscreen.exit,
      }),
    ).toBeInTheDocument();

    // Grupos distintos y no anidados: jsdom no calcula geometría, así que se
    // comprueba la estructura, no que uno tape visualmente al otro.
    expect(group.contains(actions)).toBe(false);
    expect(actions.contains(group)).toBe(false);
  });

  it('al salir los controles vuelven al flujo, fuera del escenario y sin flotar', async () => {
    const user = userEvent.setup();

    await renderGraph();

    const stage = graphStage();

    installGraphFullscreen(stage);

    await user.click(toggle(messages.graph.fullscreen.enter));
    await user.click(toggle(messages.graph.fullscreen.exit));

    const group = controlsGroup();

    expect(
      screen.getAllByRole('group', { name: messages.graph.controlsGroup }),
    ).toHaveLength(1);
    expect(stage.contains(group)).toBe(false);
    expect(group).not.toHaveClass('wc-graph-controls--floating');
  });

  it('si la petición nativa se rechaza muestra el aviso visible y el reintento entra en modo nativo', async () => {
    const user = userEvent.setup();

    await renderGraph();

    const stage = graphStage();
    const fullscreen = installGraphFullscreen(stage);

    fullscreen.requestFullscreen.mockRejectedValueOnce(new Error('denegado'));

    await user.click(toggle(messages.graph.fullscreen.enter));

    const alert = await screen.findByRole('alert');

    expect(
      within(alert).getByText(messages.graph.fullscreen.windowFallback),
    ).toBeInTheDocument();
    // La región viva no duplica el aviso visible.
    expect(
      within(stage).queryByText(messages.graph.fullscreen.windowFallback),
    ).toBeNull();

    // El reintento vuelve a pedir la API y esta vez confirma.
    fullscreen.requestFullscreen.mockImplementation(async () => {
      fullscreen.setElement(stage);
    });

    await user.click(
      within(alert).getByRole('button', { name: messages.graph.retry }),
    );

    expect(screen.queryByRole('alert')).toBeNull();
    expect(stage).toHaveAttribute('data-fullscreen-mode', 'native');
  });

  it('un re-render con la pantalla completa nativa activa no llama a exitFullscreen', async () => {
    const user = userEvent.setup();

    await renderGraph();

    const stage = graphStage();
    const fullscreen = installGraphFullscreen(stage);

    await user.click(toggle(messages.graph.fullscreen.enter));

    expect(stage).toHaveAttribute('data-fullscreen-mode', 'native');

    // Abrir el panel de inspección re-renderiza la página con el hook montado
    // y nuevas identidades de estado, sin salir del modo nativo.
    fireEvent.click(
      within(canvasGroup()).getByRole('button', { name: /Mara Viento/ }),
    );

    expect(
      screen.getByRole('region', { name: 'Mara Viento' }),
    ).toBeInTheDocument();
    expect(fullscreen.exitFullscreen).not.toHaveBeenCalled();
    expect(stage).toHaveAttribute('data-fullscreen-mode', 'native');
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
    expect(result.current.inspectors).toEqual([]);
    expect(result.current.selectedIds).toEqual([]);
    expect(result.current.focusNodeId).toBeNull();
    expect(result.current.mode).toBe('simple');
  });

  it('reparte los paneles entre los dos lados y sustituye el más antiguo', () => {
    const { result } = renderSession(WORLD_A);

    act(() => {
      result.current.toggleSelected('a');
    });

    expect(result.current.inspectors).toEqual([{ nodeId: 'a', side: 'left' }]);

    act(() => {
      result.current.toggleSelected('b');
    });

    expect(result.current.inspectors).toEqual([
      { nodeId: 'a', side: 'left' },
      { nodeId: 'b', side: 'right' },
    ]);

    act(() => {
      result.current.toggleSelected('c');
    });

    expect(result.current.inspectors).toEqual([
      { nodeId: 'b', side: 'right' },
      { nodeId: 'c', side: 'left' },
    ]);
    expect(result.current.selectedIds).toEqual(['b', 'c']);
  });

  it('cerrar un panel libera su lado para el siguiente', () => {
    const { result } = renderSession(WORLD_A);

    act(() => {
      result.current.toggleSelected('a');
      result.current.toggleSelected('b');
    });

    act(() => {
      result.current.closeInspector('a');
    });

    expect(result.current.inspectors).toEqual([{ nodeId: 'b', side: 'right' }]);

    act(() => {
      result.current.toggleSelected('c');
    });

    expect(result.current.inspectors).toEqual([
      { nodeId: 'b', side: 'right' },
      { nodeId: 'c', side: 'left' },
    ]);
  });

  it('seleccionar dos veces el mismo nodo lo deselecciona', () => {
    const { result } = renderSession(WORLD_A);

    act(() => {
      result.current.toggleSelected('a');
    });

    act(() => {
      result.current.toggleSelected('a');
    });

    expect(result.current.inspectors).toEqual([]);
    expect(result.current.selectedIds).toEqual([]);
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
