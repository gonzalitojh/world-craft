/**
 * Vista contenedora del Grafo.
 *
 * Es una sección más del mundo, no una pestaña propia: no llama a ninguna API
 * de pestañas. Cuando una ficha deba abrirse, delega en `onOpenEntity`, que
 * reutiliza la pestaña existente. En esta rebanada solo se pinta una vista
 * previa estática del modelo; el lienzo interactivo se añadirá después.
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
import {
  buildGraphModel,
  EMPTY_GRAPH_FILTERS,
  layoutGraph,
  type GraphFilters,
  type GraphPoint,
} from './graph-model';

const CANVAS_WIDTH = 960;
const CANVAS_HEIGHT = 640;
const NODE_RADIUS = 6;

/** Estado de carga del contenido del grafo. */
export type GraphLoadState = 'loading' | 'ready' | 'error';

/** Modo de la vista: simple o completa. */
export type GraphMode = 'simple' | 'full';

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
   * Contrato para el lienzo y los paneles futuros: en esta rebanada no hay
   * nodos interactivos, así que no se desestructura.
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

  const emptyEntities =
    snapshot.state === 'ready' && snapshot.entities.length === 0;
  const emptyRelations =
    snapshot.state === 'ready' &&
    snapshot.entities.length > 0 &&
    snapshot.relations.length === 0;
  const showsPreview =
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

      {showsPreview ? (
        <>
          <p className="wc-page__section-lead">
            <Badge tone="neutral">
              {messages.graph.count(model.nodes.length, model.edges.length)}
            </Badge>
          </p>
          <div
            className="wc-graph-view__canvas"
            role="group"
            aria-label={messages.graph.canvasLabel}
          >
            <svg
              className="wc-graph-view__preview"
              viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`}
              role="img"
              aria-label={messages.graph.previewLabel}
            >
              <g stroke="currentColor" strokeOpacity={0.3} strokeWidth={1.5}>
                {model.edges.map((edge) => {
                  const source = positions.get(edge.sourceId);
                  const target = positions.get(edge.targetId);

                  if (source === undefined || target === undefined) {
                    return null;
                  }

                  return (
                    <line
                      key={edge.id}
                      x1={source.x}
                      y1={source.y}
                      x2={target.x}
                      y2={target.y}
                    />
                  );
                })}
              </g>
              <g fill="currentColor" fillOpacity={0.7}>
                {model.nodes.map((node) => {
                  const position = positions.get(node.id);

                  if (position === undefined) {
                    return null;
                  }

                  return (
                    <circle
                      key={node.id}
                      cx={position.x}
                      cy={position.y}
                      r={NODE_RADIUS}
                    />
                  );
                })}
              </g>
            </svg>
          </div>
        </>
      ) : null}
    </div>
  );
}
