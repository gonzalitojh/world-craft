/**
 * Vista contenedora del Grafo.
 *
 * Es una sección más del mundo, no una pestaña propia: no llama a ninguna API
 * de pestañas. Cuando una ficha deba abrirse, delega en `onOpenEntity`, que
 * reutiliza la pestaña existente. El modelo se pinta con `GraphCanvas`, que
 * aporta la cámara del lienzo (pan, zoom, encuadre y 100 %).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  ENTITY_LIST_LIMIT_MAX,
  type EntitySummary,
} from '../../shared/contracts/entities';
import {
  RELATION_LIST_LIMIT_MAX,
  type RelationEdge,
} from '../../shared/contracts/relations';
import type { WorldDetail } from '../../shared/contracts/worlds';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import { EmptyState } from '../components/empty-state';
import { useI18n } from '../i18n/provider';
import { GraphCanvas, type GraphCanvasMode } from './graph-canvas';
import { GRAPH_SEARCH_MATCH_LIMIT, GraphControls } from './graph-controls';
import {
  buildGraphModel,
  EMPTY_GRAPH_FILTERS,
  graphTypeOptions,
  layoutGraph,
  rankGraphSearchMatches,
  type GraphFilters,
  type GraphPoint,
} from './graph-model';

const CANVAS_WIDTH = 960;
const CANVAS_HEIGHT = 640;

/** Estado de carga del contenido del grafo. */
export type GraphLoadState = 'loading' | 'ready' | 'error';

/** Modo de la vista: simple o completa. */
export type GraphMode = GraphCanvasMode;

/** Estado de sesión de la vista: filtros, fijados, selección y foco. */
export interface GraphSessionState {
  filters: GraphFilters;
  pinned: ReadonlyMap<string, GraphPoint>;
  selectedIds: readonly string[];
  focusNodeId: string | null;
  mode: GraphMode;
}

/** Estado de sesión junto a las acciones que lo cambian. */
export interface GraphSession extends GraphSessionState {
  setFilters: (filters: GraphFilters) => void;
  pin: (nodeId: string, point: GraphPoint) => void;
  unpin: (nodeId: string) => void;
  clearPinned: () => void;
  toggleSelected: (nodeId: string) => void;
  clearSelected: () => void;
  setFocusNodeId: (nodeId: string | null) => void;
  setMode: (mode: GraphMode) => void;
}

function createGraphSessionState(): GraphSessionState {
  return {
    filters: EMPTY_GRAPH_FILTERS,
    pinned: new Map<string, GraphPoint>(),
    selectedIds: [],
    focusNodeId: null,
    mode: 'simple',
  };
}

/**
 * Sesión de la vista de Grafo, acotada a un mundo.
 *
 * Al cambiar de mundo se reinicia: si no, la selección o los nodos fijados de
 * un mundo se pintarían un fotograma sobre el siguiente. El reinicio se hace
 * durante el render (patrón recomendado por React para derivar estado de un
 * valor anterior) en lugar de un efecto con `setState`.
 */
export function useGraphSession(worldId: string): GraphSession {
  const [sessionWorldId, setSessionWorldId] = useState(worldId);
  const [session, setSession] = useState<GraphSessionState>(
    createGraphSessionState,
  );

  if (sessionWorldId !== worldId) {
    setSessionWorldId(worldId);
    setSession(createGraphSessionState());
  }

  const setFilters = useCallback((filters: GraphFilters) => {
    setSession((current) => ({ ...current, filters }));
  }, []);

  const pin = useCallback((nodeId: string, point: GraphPoint) => {
    setSession((current) => {
      const pinned = new Map(current.pinned);
      pinned.set(nodeId, point);

      return { ...current, pinned };
    });
  }, []);

  const unpin = useCallback((nodeId: string) => {
    setSession((current) => {
      if (!current.pinned.has(nodeId)) {
        return current;
      }

      const pinned = new Map(current.pinned);
      pinned.delete(nodeId);

      return { ...current, pinned };
    });
  }, []);

  const clearPinned = useCallback(() => {
    setSession((current) =>
      current.pinned.size === 0
        ? current
        : { ...current, pinned: new Map<string, GraphPoint>() },
    );
  }, []);

  const toggleSelected = useCallback((nodeId: string) => {
    setSession((current) =>
      current.selectedIds.includes(nodeId)
        ? {
            ...current,
            selectedIds: current.selectedIds.filter((id) => id !== nodeId),
          }
        : { ...current, selectedIds: [...current.selectedIds, nodeId] },
    );
  }, []);

  const clearSelected = useCallback(() => {
    setSession((current) =>
      current.selectedIds.length === 0
        ? current
        : { ...current, selectedIds: [] },
    );
  }, []);

  const setFocusNodeId = useCallback((nodeId: string | null) => {
    setSession((current) => ({ ...current, focusNodeId: nodeId }));
  }, []);

  const setMode = useCallback((mode: GraphMode) => {
    setSession((current) => ({ ...current, mode }));
  }, []);

  return {
    ...session,
    setFilters,
    pin,
    unpin,
    clearPinned,
    toggleSelected,
    clearSelected,
    setFocusNodeId,
    setMode,
  };
}

/** Contenido cargado del mundo, atado a su identificador. */
interface GraphSnapshot {
  readonly worldId: string;
  readonly state: GraphLoadState;
  readonly entities: readonly EntitySummary[];
  readonly relations: readonly RelationEdge[];
}

function loadingSnapshot(worldId: string): GraphSnapshot {
  return { worldId, state: 'loading', entities: [], relations: [] };
}

export interface GraphPageProps {
  readonly world: WorldDetail;
  /**
   * Abre la pestaña de una ficha existente.
   *
   * Contrato para el lienzo y los paneles: el lienzo ya selecciona nodos y
   * abrir su ficha se conectará aquí más adelante.
   */
  readonly onOpenEntity: (entityId: string) => void;
}

/**
 * Sección de Grafo de un mundo.
 *
 * Las fichas y relaciones se leen del proceso principal con el `worldId` de la
 * vista y se descartan las respuestas obsoletas con un contador, para que una
 * petición lenta de un mundo anterior no pise el actual.
 */
export function GraphPage({ world }: GraphPageProps) {
  const { messages } = useI18n();
  const session = useGraphSession(world.id);
  const requestRef = useRef(0);
  const [snapshot, setSnapshot] = useState<GraphSnapshot>(() =>
    loadingSnapshot(world.id),
  );

  // Si el mundo cambió, el snapshot anterior ya no vale: se vuelve a carga
  // durante el render (patrón de React) para no pintar ni un fotograma con los
  // datos del mundo anterior. Al ser condicional, el render termina enseguida.
  if (snapshot.worldId !== world.id) {
    setSnapshot(loadingSnapshot(world.id));
  }

  const load = useCallback(async () => {
    requestRef.current += 1;
    const request = requestRef.current;

    const [entityResult, relationResult] = await Promise.all([
      window.worldCraft.entities.list({
        worldId: world.id,
        filter: { limit: ENTITY_LIST_LIMIT_MAX },
      }),
      window.worldCraft.relations.list({
        worldId: world.id,
        filter: { limit: RELATION_LIST_LIMIT_MAX },
      }),
    ]);

    // Una respuesta obsoleta (otro mundo u otra recarga) no toca el estado.
    if (request !== requestRef.current) {
      return;
    }

    setSnapshot(
      entityResult.ok && relationResult.ok
        ? {
            worldId: world.id,
            state: 'ready',
            entities: entityResult.data,
            relations: relationResult.data,
          }
        : {
            worldId: world.id,
            state: 'error',
            entities: [],
            relations: [],
          },
    );
  }, [world.id]);

  useEffect(() => {
    void load();

    return () => {
      // Invalida la petición en curso al desmontar o cambiar de mundo.
      requestRef.current += 1;
    };
  }, [load]);

  const retry = useCallback(() => {
    setSnapshot(loadingSnapshot(world.id));
    void load();
  }, [load, world.id]);

  const model = useMemo(
    () =>
      buildGraphModel(snapshot.entities, snapshot.relations, session.filters),
    [snapshot.entities, snapshot.relations, session.filters],
  );
  const positions = useMemo(
    () =>
      layoutGraph(model, session.pinned, {
        width: CANVAS_WIDTH,
        height: CANVAS_HEIGHT,
      }),
    [model, session.pinned],
  );

  // Los tipos del filtro salen de lo ya cargado: solo se puede acotar por tipos
  // presentes en el mundo y no hace falta otra petición ni otro estado de carga.
  const entityTypeOptions = useMemo(
    () => graphTypeOptions(snapshot.entities),
    [snapshot.entities],
  );
  const relationTypeOptions = useMemo(
    () => graphTypeOptions(snapshot.relations),
    [snapshot.relations],
  );
  // Coincidencias de la búsqueda rápida: el modelo ya viene filtrado por el
  // término; el modelo puro las ordena por relevancia y las recorta.
  const searchMatches = useMemo(
    () =>
      rankGraphSearchMatches(
        model.nodes,
        session.filters.search ?? '',
        GRAPH_SEARCH_MATCH_LIMIT,
      ),
    [model.nodes, session.filters.search],
  );

  // Un foco que ya no está en el modelo filtrado se suelta: si el nodo vuelve
  // a aparecer, el lienzo debe poder centrarlo otra vez (si no, recuerda el
  // último centrado y lo ignora). Los callbacks de la sesión son estables.
  const { focusNodeId, setFocusNodeId } = session;

  useEffect(() => {
    if (
      focusNodeId !== null &&
      !model.nodes.some((node) => node.id === focusNodeId)
    ) {
      setFocusNodeId(null);
    }
  }, [model.nodes, focusNodeId, setFocusNodeId]);

  const emptyEntities =
    snapshot.state === 'ready' && snapshot.entities.length === 0;
  const emptyRelations =
    snapshot.state === 'ready' &&
    snapshot.entities.length > 0 &&
    snapshot.relations.length === 0;
  const showsGraph =
    snapshot.state === 'ready' &&
    snapshot.entities.length > 0 &&
    snapshot.relations.length > 0;

  return (
    <div className="wc-page wc-page--graph">
      <header className="wc-page__intro">
        <h2 className="wc-page__title">{messages.graph.title}</h2>
        <p className="wc-page__section-lead">{messages.graph.lead}</p>
      </header>

      {snapshot.state === 'loading' ? (
        <p className="wc-page__status" role="status">
          {messages.graph.loading}
        </p>
      ) : null}

      {snapshot.state === 'error' ? (
        <section className="wc-alert" role="alert">
          <h3 className="wc-alert__title">{messages.graph.errorTitle}</h3>
          <p>{messages.graph.errorDescription}</p>
          <div className="wc-alert__actions">
            <Button variant="secondary" onClick={retry}>
              {messages.graph.retry}
            </Button>
          </div>
        </section>
      ) : null}

      {emptyEntities ? (
        <EmptyState
          title={messages.graph.emptyEntitiesTitle}
          description={messages.graph.emptyEntitiesDescription}
        />
      ) : null}

      {emptyRelations ? (
        <EmptyState
          title={messages.graph.emptyRelationsTitle}
          description={messages.graph.emptyRelationsDescription}
        />
      ) : null}

      {showsGraph ? (
        <>
          <div className="wc-graph-view__toolbar">
            <Badge tone="neutral">
              {messages.graph.count(model.nodes.length, model.edges.length)}
            </Badge>
            {/*
              Conmutador de presentación: solo cambia el modo del lienzo. La
              cámara y las posiciones fijadas viven en `GraphCanvas` y en la
              sesión, así que alternar entre simple y completa no las reinicia.
            */}
            <div
              className="wc-graph-view__modes"
              role="group"
              aria-label={messages.graph.modeGroup}
            >
              <Button
                variant={session.mode === 'simple' ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={session.mode === 'simple'}
                data-graph-mode="simple"
                onClick={() => {
                  session.setMode('simple');
                }}
              >
                {messages.graph.modeSimple}
              </Button>
              <Button
                variant={session.mode === 'full' ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={session.mode === 'full'}
                data-graph-mode="full"
                onClick={() => {
                  session.setMode('full');
                }}
              >
                {messages.graph.modeFull}
              </Button>
            </div>
          </div>
          {/*
            Los controles editan la sesión, no una copia local: filtros, foco y
            fijados siguen viviendo en un único sitio y el lienzo solo recibe el
            resultado. Se mantienen visibles aunque un filtro vacíe el modelo,
            para poder deshacerlo.
          */}
          <GraphControls
            filters={session.filters}
            entityTypeOptions={entityTypeOptions}
            relationTypeOptions={relationTypeOptions}
            searchMatches={searchMatches}
            focusNodeId={session.focusNodeId}
            pinnedCount={session.pinned.size}
            onFiltersChange={session.setFilters}
            onFocusNode={session.setFocusNodeId}
            onResetPinned={session.clearPinned}
          />
          <GraphCanvas
            key={world.id}
            nodes={model.nodes}
            edges={model.edges}
            positions={positions}
            mode={session.mode}
            selectedIds={session.selectedIds}
            focusNodeId={session.focusNodeId}
            onSelectNode={session.toggleSelected}
            onPinNode={session.pin}
            onUnpinNode={session.unpin}
            label={messages.graph.canvasLabel}
          />
        </>
      ) : null}
    </div>
  );
}
