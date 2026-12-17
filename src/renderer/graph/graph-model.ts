/**
 * Modelo puro de la vista de Grafo.
 *
 * Transforma las fichas y relaciones de un mundo en nodos y aristas
 * navegables, aplica los filtros de la vista y calcula posiciones estables.
 * No conoce React, el DOM, Electron ni IPC: la vista solo pinta lo que este
 * módulo resuelve. El resultado es determinista: el mismo documento y los
 * mismos filtros producen siempre el mismo modelo y el mismo layout.
 */
import type { EntitySummary } from '../../shared/contracts/entities';
import type {
  EntityTypeColor,
  EntityTypeIcon,
} from '../../shared/contracts/entity-types';
import type {
  RelationColor,
  RelationEdge,
} from '../../shared/contracts/relations';

/** Nodo navegable del grafo, derivado de una ficha. */
export interface GraphNode {
  readonly id: string;
  readonly name: string;
  readonly typeId: string;
  readonly typeKey: string;
  readonly typeName: string;
  readonly typeIcon: EntityTypeIcon;
  readonly typeColor: EntityTypeColor;
  /** Portada de la ficha: id de su imagen principal, si tiene. */
  readonly imageAssetId: string | null;
  readonly isFavorite: boolean;
}

/** Arista única entre dos fichas para un mismo tipo de relación. */
export interface GraphEdge {
  /** Id de la relación representante (la de menor id del grupo). */
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly typeId: string;
  readonly typeKey: string;
  readonly typeName: string;
  readonly typeColor: RelationColor;
  /** Relaciones fundidas en esta arista, ordenadas por id. */
  readonly relationIds: readonly string[];
}

/**
 * Filtros combinables de la vista de Grafo.
 *
 * Una lista de tipos ausente no filtra: se muestran todos. Una lista vacía no
 * contiene ningún tipo, así que no se muestra ninguno. La búsqueda ignora
 * acentos y mayúsculas y mira nombre y alias. Ocultar aislados se aplica al
 * final, cuando las aristas ya están filtradas.
 */
export interface GraphFilters {
  readonly entityTypeIds?: readonly string[] | undefined;
  readonly relationTypeIds?: readonly string[] | undefined;
  readonly search?: string | undefined;
  readonly hideIsolated?: boolean | undefined;
}

/** Filtros por defecto: el grafo completo. */
export const EMPTY_GRAPH_FILTERS: GraphFilters = Object.freeze({});

/** Nodos y aristas ya filtrados y deduplicados. */
export interface GraphModel {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
}

/** Punto del área de dibujo. */
export interface GraphPoint {
  readonly x: number;
  readonly y: number;
}

/** Posición calculada de un nodo; `pinned` indica que se respetó una fijada. */
export interface GraphPosition extends GraphPoint {
  readonly pinned: boolean;
}

/** Opciones del layout; todas tienen un valor por defecto estable. */
export interface GraphLayoutOptions {
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly iterations?: number | undefined;
  readonly padding?: number | undefined;
}

const DIACRITICS = /\p{Diacritic}/gu;
const LAYOUT_DEFAULTS = {
  width: 960,
  height: 640,
  iterations: 80,
  padding: 32,
} as const;
const MIN_DISTANCE = 1e-3;
const MIN_DISTANCE_SQUARED = MIN_DISTANCE * MIN_DISTANCE;
const REPULSION_FACTOR = 0.4;
const ATTRACTION_FACTOR = 0.08;
const MAX_STEP_FACTOR = 0.5;

/**
 * Normaliza un texto para comparar sin distinguir mayúsculas ni acentos.
 */
export function normalizeGraphText(value: string): string {
  return value.normalize('NFD').replace(DIACRITICS, '').toLocaleLowerCase('es');
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Conjunto de ids del filtro: `null` cuando la lista está ausente (no filtra);
 * una lista vacía produce un conjunto vacío, que no deja pasar nada.
 */
function toIdSet(
  ids: readonly string[] | undefined,
): ReadonlySet<string> | null {
  if (ids === undefined) {
    return null;
  }

  return new Set(ids);
}

function matchesSearch(entity: EntitySummary, term: string): boolean {
  if (normalizeGraphText(entity.name).includes(term)) {
    return true;
  }

  return entity.aliases.some((alias) =>
    normalizeGraphText(alias).includes(term),
  );
}

/** Par no ordenado de extremos: la misma clave para A→B y B→A. */
function unorderedPair(left: string, right: string): readonly [string, string] {
  return left <= right ? [left, right] : [right, left];
}

function edgeGroupKey(relation: RelationEdge): string {
  const [first, second] = unorderedPair(relation.source.id, relation.target.id);

  return JSON.stringify([first, second, relation.typeId]);
}

function uniqueNodes(entities: readonly EntitySummary[]): readonly GraphNode[] {
  const byId = new Map<string, GraphNode>();

  for (const entity of entities) {
    if (byId.has(entity.id)) {
      continue;
    }

    byId.set(entity.id, {
      id: entity.id,
      name: entity.name,
      typeId: entity.typeId,
      typeKey: entity.typeKey,
      typeName: entity.typeName,
      typeIcon: entity.typeIcon,
      typeColor: entity.typeColor,
      imageAssetId: entity.imageAssetId,
      isFavorite: entity.isFavorite,
    });
  }

  return [...byId.values()].sort((left, right) =>
    compareText(left.id, right.id),
  );
}

/**
 * Construye el modelo visible del grafo.
 *
 * - Filtra nodos por tipo de ficha y búsqueda, y aristas por tipo de relación.
 * - Descarta aristas cuyo extremo ya no es visible.
 * - Deduplica aristas por par no ordenado más tipo: una relación
 *   bidireccional o repetida entre A y B se pinta una sola vez, mientras que
 *   dos tipos distintos entre el mismo par se conservan.
 * - Si `hideIsolated`, descarta los nodos que se quedaron sin aristas.
 * - No muta las listas recibidas y fija un orden estable (nodos por id,
 *   aristas por par y tipo).
 */
export function buildGraphModel(
  entities: readonly EntitySummary[],
  relations: readonly RelationEdge[],
  filters: GraphFilters = EMPTY_GRAPH_FILTERS,
): GraphModel {
  const entityTypes = toIdSet(filters.entityTypeIds);
  const relationTypes = toIdSet(filters.relationTypeIds);
  const search = normalizeGraphText((filters.search ?? '').trim());
  const visibleNodes = uniqueNodes(
    entities.filter(
      (entity) =>
        (entityTypes === null || entityTypes.has(entity.typeId)) &&
        (search.length === 0 || matchesSearch(entity, search)),
    ),
  );
  const visibleIds = new Set(visibleNodes.map((node) => node.id));
  const groups = new Map<string, RelationEdge[]>();

  for (const relation of relations) {
    if (relationTypes !== null && !relationTypes.has(relation.typeId)) {
      continue;
    }

    if (
      !visibleIds.has(relation.source.id) ||
      !visibleIds.has(relation.target.id)
    ) {
      continue;
    }

    const key = edgeGroupKey(relation);
    const group = groups.get(key);

    if (group === undefined) {
      groups.set(key, [relation]);
    } else {
      group.push(relation);
    }
  }

  const connected = new Set<string>();
  const edges = [...groups.entries()]
    .map(([key, group]): { key: string; edge: GraphEdge } => {
      const sorted = [...group].sort((left, right) =>
        compareText(left.id, right.id),
      );
      const representative = sorted[0];

      if (representative === undefined) {
        // Imposible: cada grupo nace con al menos una relación.
        throw new Error('Grupo de aristas vacío');
      }

      connected.add(representative.source.id);
      connected.add(representative.target.id);

      return {
        key,
        edge: {
          id: representative.id,
          sourceId: representative.source.id,
          targetId: representative.target.id,
          typeId: representative.typeId,
          typeKey: representative.typeKey,
          typeName: representative.typeName,
          typeColor: representative.typeColor,
          relationIds: sorted.map((relation) => relation.id),
        },
      };
    })
    .sort((left, right) => compareText(left.key, right.key))
    .map((entry) => entry.edge);

  return {
    nodes:
      filters.hideIsolated === true
        ? visibleNodes.filter((node) => connected.has(node.id))
        : visibleNodes,
    edges,
  };
}

interface LayoutPoint {
  readonly id: string;
  x: number;
  y: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

/**
 * Calcula posiciones estables para los nodos del modelo.
 *
 * Parte de un círculo determinista ordenado por id y aplica iteraciones
 * acotadas de relajación (repulsión entre nodos y atracción por arista). Los
 * nodos con posición fijada nunca se mueven: conservan exactamente el punto
 * recibido, aunque quede fuera del área inicial. Devuelve cada posición junto
 * a su estado `pinned` para que la vista pueda reordenar o soltar.
 */
export function layoutGraph(
  model: GraphModel,
  pinned: ReadonlyMap<string, GraphPoint> = new Map(),
  options: GraphLayoutOptions = {},
): ReadonlyMap<string, GraphPosition> {
  const ids = model.nodes.map((node) => node.id).sort(compareText);
  const result = new Map<string, GraphPosition>();

  if (ids.length === 0) {
    return result;
  }

  const width = Math.max(1, options.width ?? LAYOUT_DEFAULTS.width);
  const height = Math.max(1, options.height ?? LAYOUT_DEFAULTS.height);
  const padding = Math.max(
    0,
    Math.min(
      options.padding ?? LAYOUT_DEFAULTS.padding,
      Math.min(width, height) / 2,
    ),
  );
  const iterations = Math.max(
    0,
    Math.floor(options.iterations ?? LAYOUT_DEFAULTS.iterations),
  );
  const centerX = width / 2;
  const centerY = height / 2;
  const radius = Math.max(0, Math.min(width, height) / 2 - padding);
  const points: LayoutPoint[] = ids.map((id, index) => {
    const fixed = pinned.get(id);

    if (fixed !== undefined) {
      return { id, x: fixed.x, y: fixed.y };
    }

    if (ids.length === 1) {
      return { id, x: centerX, y: centerY };
    }

    const angle = (2 * Math.PI * index) / ids.length - Math.PI / 2;

    return {
      id,
      x: centerX + Math.cos(angle) * radius,
      y: centerY + Math.sin(angle) * radius,
    };
  });

  const idealLength = Math.max(
    32,
    Math.min(width, height) / Math.max(2, Math.sqrt(points.length)),
  );
  const repulsion = idealLength * idealLength * REPULSION_FACTOR;
  const indexById = new Map(points.map((point, index) => [point.id, index]));
  const edges = [...model.edges].sort(
    (left, right) =>
      compareText(left.sourceId, right.sourceId) ||
      compareText(left.targetId, right.targetId) ||
      compareText(left.typeId, right.typeId),
  );
  const minimumX = padding;
  const maximumX = Math.max(padding, width - padding);
  const minimumY = padding;
  const maximumY = Math.max(padding, height - padding);

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const deltaX = new Array<number>(points.length).fill(0);
    const deltaY = new Array<number>(points.length).fill(0);

    for (let left = 0; left < points.length; left += 1) {
      const first = points[left];

      if (first === undefined) {
        continue;
      }

      for (let right = left + 1; right < points.length; right += 1) {
        const second = points[right];

        if (second === undefined) {
          continue;
        }

        let dx = first.x - second.x;
        let dy = first.y - second.y;
        let distanceSquared = dx * dx + dy * dy;

        if (distanceSquared < MIN_DISTANCE_SQUARED) {
          // Desempate determinista: nunca dos nodos en el mismo punto.
          dx = left - right;
          dy = (left + right + 1) / 1000;
          distanceSquared = dx * dx + dy * dy;
        }

        const distance = Math.sqrt(distanceSquared);
        const force =
          repulsion / Math.max(distanceSquared, MIN_DISTANCE_SQUARED);
        const unitX = dx / distance;
        const unitY = dy / distance;

        deltaX[left] = (deltaX[left] ?? 0) + unitX * force;
        deltaY[left] = (deltaY[left] ?? 0) + unitY * force;
        deltaX[right] = (deltaX[right] ?? 0) - unitX * force;
        deltaY[right] = (deltaY[right] ?? 0) - unitY * force;
      }
    }

    for (const edge of edges) {
      if (edge.sourceId === edge.targetId) {
        continue;
      }

      const sourceIndex = indexById.get(edge.sourceId);
      const targetIndex = indexById.get(edge.targetId);

      if (sourceIndex === undefined || targetIndex === undefined) {
        continue;
      }

      const source = points[sourceIndex];
      const target = points[targetIndex];

      if (source === undefined || target === undefined) {
        continue;
      }

      const dx = target.x - source.x;
      const dy = target.y - source.y;
      const distance = Math.max(MIN_DISTANCE, Math.sqrt(dx * dx + dy * dy));
      const force = (distance - idealLength) * ATTRACTION_FACTOR;
      const unitX = dx / distance;
      const unitY = dy / distance;

      deltaX[sourceIndex] = (deltaX[sourceIndex] ?? 0) + unitX * force;
      deltaY[sourceIndex] = (deltaY[sourceIndex] ?? 0) + unitY * force;
      deltaX[targetIndex] = (deltaX[targetIndex] ?? 0) - unitX * force;
      deltaY[targetIndex] = (deltaY[targetIndex] ?? 0) - unitY * force;
    }

    const cooling = 1 - iteration / iterations;
    const maximumStep = idealLength * MAX_STEP_FACTOR * cooling;

    points.forEach((point, index) => {
      if (pinned.has(point.id)) {
        return;
      }

      let stepX = deltaX[index] ?? 0;
      let stepY = deltaY[index] ?? 0;
      const stepLength = Math.hypot(stepX, stepY);

      if (stepLength > maximumStep && stepLength > 0) {
        stepX = (stepX / stepLength) * maximumStep;
        stepY = (stepY / stepLength) * maximumStep;
      }

      point.x = clamp(point.x + stepX, minimumX, maximumX);
      point.y = clamp(point.y + stepY, minimumY, maximumY);
    });
  }

  for (const point of points) {
    const fixed = pinned.get(point.id);

    result.set(
      point.id,
      fixed !== undefined
        ? { x: fixed.x, y: fixed.y, pinned: true }
        : { x: point.x, y: point.y, pinned: false },
    );
  }

  return result;
}

/** Opción de filtro por tipo, derivada de las fichas o relaciones cargadas. */
export interface GraphFilterOption {
  readonly id: string;
  readonly label: string;
}

/**
 * Tipos únicos de una lista de fichas o relaciones, ordenados por nombre.
 *
 * Se derivan de lo ya cargado en lugar de pedir otra lista por IPC: solo tiene
 * sentido filtrar por tipos que existen en el mundo abierto, y el orden es
 * estable para que la lista de opciones no baile entre renders.
 */
export function graphTypeOptions(
  entries: readonly { readonly typeId: string; readonly typeName: string }[],
): readonly GraphFilterOption[] {
  const byId = new Map<string, string>();

  for (const entry of entries) {
    if (!byId.has(entry.typeId)) {
      byId.set(entry.typeId, entry.typeName);
    }
  }

  return [...byId.entries()]
    .map(([id, label]) => ({ id, label }))
    .sort((left, right) => left.label.localeCompare(right.label, 'es'));
}

/**
 * Coincidencias de la búsqueda ordenadas por relevancia y recortadas.
 *
 * `nodes` ya viene filtrado por el término (nombre o alias); aquí se prioriza
 * el prefijo del nombre, después el nombre contenido y al final el alias, con
 * desempate estable por nombre e id. Así el recorte a la lista corta no oculta
 * siempre a los mismos nodos.
 */
export function rankGraphSearchMatches(
  nodes: readonly GraphNode[],
  search: string,
  limit: number,
): readonly GraphNode[] {
  const term = normalizeGraphText(search.trim());

  if (term.length === 0 || limit <= 0) {
    return [];
  }

  const score = (node: GraphNode): number => {
    const name = normalizeGraphText(node.name);

    if (name.startsWith(term)) {
      return 0;
    }

    return name.includes(term) ? 1 : 2;
  };

  return [...nodes]
    .map((node) => ({ node, score: score(node) }))
    .sort(
      (left, right) =>
        left.score - right.score ||
        left.node.name.localeCompare(right.node.name, 'es') ||
        left.node.id.localeCompare(right.node.id, 'es'),
    )
    .slice(0, limit)
    .map((entry) => entry.node);
}
