/**
 * Lienzo interactivo del Grafo.
 *
 * Un lienzo infinito con cámara propia: pan con el puntero, zoom anclado al
 * cursor, encuadre y 100 %, con ratón y teclado. Las aristas se pintan en SVG
 * y los nodos son botones posicionados de forma absoluta dentro de una capa
 * que comparte la transformación de la cámara.
 *
 * Las funciones de cámara son puras y no tocan el DOM para poder probarlas
 * aisladas. La proyección es `pantalla = mundo * escala + (x, y)`, donde `x` e
 * `y` son la esquina superior izquierda del origen del mundo en píxeles CSS
 * del viewport.
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from 'react';

import { TypeIcon } from '../components/entities/type-icon';
import { IconButton } from '../components/icon-button';
import { Button } from '../components/button';
import {
  ExitFullscreenIcon,
  FitIcon,
  FullscreenIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '../components/maps/map-icons';
import type { FullscreenMode } from '../hooks/use-fullscreen';
import { useI18n } from '../i18n/provider';
import { assetUrl } from '../lib/asset-url';
import type {
  GraphEdge,
  GraphNode,
  GraphPoint,
  GraphPosition,
} from './graph-model';

/** Modo de presentación del lienzo; coincide con `GraphMode` de la vista. */
export type GraphCanvasMode = 'simple' | 'full';

/** Cámara del lienzo: origen del mundo en pantalla y escala. */
export interface GraphCamera {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** Tamaño visible del lienzo en píxeles CSS. */
export interface GraphViewport {
  readonly width: number;
  readonly height: number;
}

/** Rectángulo del mundo que ocupa el contenido del grafo. */
export interface GraphBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Escala mínima del lienzo (25 %). */
export const GRAPH_MIN_SCALE = 0.25;

/** Escala máxima del lienzo (400 %). */
export const GRAPH_MAX_SCALE = 4;

/** Paso de los botones y del teclado al acercar (×1,2). */
export const GRAPH_ZOOM_STEP = 1.2;

/** Paso de la rueda por evento (×1,1). */
export const GRAPH_WHEEL_STEP = 1.1;

/** Margen del encuadre, en píxeles CSS. */
export const GRAPH_FIT_PADDING = 48;

/** Desplazamiento de las flechas del teclado, en píxeles CSS. */
export const GRAPH_KEYBOARD_PAN = 48;

/** Movimiento mínimo, en píxeles de pantalla, para que un clic sea arrastre. */
export const GRAPH_DRAG_THRESHOLD = 4;

/** Mitad del ancho máximo de un nodo, para que el encuadre no lo recorte. */
const NODE_MARGIN_X = 120;

/** Mitad del alto máximo de un nodo, portada incluida. */
const NODE_MARGIN_Y = 40;

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function positiveOrZero(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function safeScale(scale: number): number {
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/** Acota una escala entre el mínimo y el máximo del lienzo. */
export function clampGraphScale(scale: number): number {
  // `NaN` no tiene orden: se parte del 100 %. Los infinitos sí se acotan.
  const safe = Number.isNaN(scale) ? 1 : scale;

  return Math.min(GRAPH_MAX_SCALE, Math.max(GRAPH_MIN_SCALE, safe));
}

/** Desplaza la cámara por un delta de puntero sin cambiar la escala. */
export function panGraphCamera(
  camera: GraphCamera,
  deltaX: number,
  deltaY: number,
): GraphCamera {
  return {
    x: finiteOr(camera.x, 0) + finiteOr(deltaX, 0),
    y: finiteOr(camera.y, 0) + finiteOr(deltaY, 0),
    scale: camera.scale,
  };
}

/**
 * Zoom anclado a un punto de la pantalla.
 *
 * Conserva el punto del mundo que queda bajo el ancla: al acercar, ese punto
 * no se mueve del sitio donde está el puntero. La escala se acota.
 */
export function zoomGraphCameraAt(
  camera: GraphCamera,
  anchor: GraphPoint,
  factor: number,
): GraphCamera {
  const scale = safeScale(camera.scale);
  const nextScale = clampGraphScale(scale * finiteOr(factor, 1));
  const anchorX = finiteOr(anchor.x, 0);
  const anchorY = finiteOr(anchor.y, 0);
  const worldX = (anchorX - finiteOr(camera.x, 0)) / scale;
  const worldY = (anchorY - finiteOr(camera.y, 0)) / scale;

  return {
    x: anchorX - worldX * nextScale,
    y: anchorY - worldY * nextScale,
    scale: nextScale,
  };
}

/**
 * Rectángulo que envuelve todas las posiciones, con el margen indicado.
 *
 * Devuelve `null` sin posiciones útiles para que el encuadre no invente un
 * área vacía. Las coordenadas no finitas se descartan.
 */
export function graphBounds(
  positions: ReadonlyMap<string, GraphPosition>,
  marginX = 0,
  marginY = 0,
): GraphBounds | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const position of positions.values()) {
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
      continue;
    }

    minX = Math.min(minX, position.x);
    minY = Math.min(minY, position.y);
    maxX = Math.max(maxX, position.x);
    maxY = Math.max(maxY, position.y);
  }

  if (minX > maxX || minY > maxY) {
    return null;
  }

  const safeMarginX = Math.max(0, finiteOr(marginX, 0));
  const safeMarginY = Math.max(0, finiteOr(marginY, 0));

  return {
    minX: minX - safeMarginX,
    minY: minY - safeMarginY,
    maxX: maxX + safeMarginX,
    maxY: maxY + safeMarginY,
  };
}

/**
 * Encuadre: escala el contenido para que quepa entero con margen y lo centra.
 *
 * Sin viewport o sin área útil devuelve la cámara identidad. Nunca amplía por
 * encima del 100 %: un contenido diminuto se ve a tamaño real. Si el área es
 * de ancho o alto cero (todos los nodos alineados), se usa el otro eje.
 */
export function fitGraphCamera(
  bounds: GraphBounds | null,
  viewport: GraphViewport,
  padding: number = GRAPH_FIT_PADDING,
): GraphCamera {
  const width = positiveOrZero(viewport.width);
  const height = positiveOrZero(viewport.height);

  if (bounds === null || width === 0 || height === 0) {
    return { x: 0, y: 0, scale: 1 };
  }

  const firstX = finiteOr(bounds.minX, 0);
  const secondX = finiteOr(bounds.maxX, 0);
  const firstY = finiteOr(bounds.minY, 0);
  const secondY = finiteOr(bounds.maxY, 0);
  const left = Math.min(firstX, secondX);
  const right = Math.max(firstX, secondX);
  const top = Math.min(firstY, secondY);
  const bottom = Math.max(firstY, secondY);
  const contentWidth = right - left;
  const contentHeight = bottom - top;
  const safePadding = Math.max(0, finiteOr(padding, GRAPH_FIT_PADDING));
  const availableWidth = Math.max(1, width - safePadding * 2);
  const availableHeight = Math.max(1, height - safePadding * 2);
  const scaleX =
    contentWidth > 0 ? availableWidth / contentWidth : Number.POSITIVE_INFINITY;
  const scaleY =
    contentHeight > 0
      ? availableHeight / contentHeight
      : Number.POSITIVE_INFINITY;
  const rawScale = Math.min(scaleX, scaleY);
  // Igual que el encuadre del editor raster: nunca amplía por encima del
  // tamaño real; un grafo diminuto se ve al 100 %, no gigante.
  const scale = Number.isFinite(rawScale)
    ? Math.min(1, clampGraphScale(rawScale))
    : 1;
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;

  return {
    x: width / 2 - centerX * scale,
    y: height / 2 - centerY * scale,
    scale,
  };
}

/**
 * Vista al 100 %: escala 1 conservando el punto del mundo que queda en el
 * centro del viewport.
 */
export function actualSizeGraphCamera(
  camera: GraphCamera,
  viewport: GraphViewport,
): GraphCamera {
  const width = positiveOrZero(viewport.width);
  const height = positiveOrZero(viewport.height);
  const center = screenToGraphWorld(camera, { x: width / 2, y: height / 2 });

  return {
    x: width / 2 - center.x,
    y: height / 2 - center.y,
    scale: 1,
  };
}

/** Centra un punto del mundo en el viewport conservando la escala. */
export function centerGraphCamera(
  camera: GraphCamera,
  viewport: GraphViewport,
  point: GraphPoint,
): GraphCamera {
  const scale = safeScale(camera.scale);

  return {
    x: positiveOrZero(viewport.width) / 2 - finiteOr(point.x, 0) * scale,
    y: positiveOrZero(viewport.height) / 2 - finiteOr(point.y, 0) * scale,
    scale,
  };
}

/** Convierte un punto de la pantalla a coordenadas del mundo. */
export function screenToGraphWorld(
  camera: GraphCamera,
  point: GraphPoint,
): GraphPoint {
  const scale = safeScale(camera.scale);

  return {
    x: (finiteOr(point.x, 0) - finiteOr(camera.x, 0)) / scale,
    y: (finiteOr(point.y, 0) - finiteOr(camera.y, 0)) / scale,
  };
}

/** Convierte un punto del mundo a píxeles CSS de la pantalla. */
export function graphWorldToScreen(
  camera: GraphCamera,
  point: GraphPoint,
): GraphPoint {
  const scale = safeScale(camera.scale);

  return {
    x: finiteOr(point.x, 0) * scale + finiteOr(camera.x, 0),
    y: finiteOr(point.y, 0) * scale + finiteOr(camera.y, 0),
  };
}

export interface GraphCanvasProps {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly positions: ReadonlyMap<string, GraphPosition>;
  /** Presentación de los nodos; por defecto, la simple. */
  readonly mode?: GraphCanvasMode;
  readonly selectedIds?: readonly string[];
  readonly focusNodeId?: string | null;
  /**
   * Modo efectivo de pantalla completa; `null` cuando está apagada.
   *
   * El control lo aporta la vista, que es dueña del hook: el lienzo solo pinta
   * el botón junto a la cámara.
   */
  readonly fullscreenMode?: FullscreenMode | null;
  /** Petición nativa en curso: el botón se bloquea y lo anuncia. */
  readonly fullscreenPending?: boolean;
  /** Alterna entrar y salir de pantalla completa. */
  readonly onToggleFullscreen?: () => void;
  /** Botón de origen al que vuelve el foco al salir. */
  readonly fullscreenButtonRef?: Ref<HTMLButtonElement>;
  readonly onSelectNode?: (nodeId: string) => void;
  /**
   * Emite la posición final de un nodo arrastrado para fijarla en la vista.
   *
   * Sin este callback el arrastre sigue funcionando en el lienzo, pero la
   * posición no se conserva al recalcular el layout.
   */
  readonly onPinNode?: (nodeId: string, point: GraphPoint) => void;
  /** Suelta la posición fijada de un nodo para que el layout lo recolque. */
  readonly onUnpinNode?: (nodeId: string) => void;
  /** Nombre accesible del lienzo. */
  readonly label: string;
}

/**
 * Conexiones resaltadas alrededor de un nodo activo.
 *
 * El propio nodo siempre forma parte de `neighbors`, aunque esté aislado: así
 * el resto se atenúa también cuando no tiene ninguna arista.
 */
interface GraphHighlight {
  readonly nodeId: string;
  readonly neighbors: ReadonlySet<string>;
  readonly edgeIds: ReadonlySet<string>;
}

/** Arrastre de un nodo en curso, en coordenadas de pantalla y del mundo. */
interface NodeDrag {
  readonly nodeId: string;
  readonly pointerId: number;
  /** Punto de la pantalla donde bajó el puntero. */
  readonly origin: GraphPoint;
  /** Posición del mundo del nodo al empezar el gesto. */
  readonly base: GraphPoint;
  /** Última posición del mundo calculada mientras se arrastra. */
  readonly position: GraphPoint;
  /** El puntero superó el umbral: el gesto ya es arrastre y no clic. */
  readonly moved: boolean;
}

const INITIAL_CAMERA: GraphCamera = { x: 0, y: 0, scale: 1 };
const INITIAL_VIEWPORT: GraphViewport = { width: 0, height: 0 };

/**
 * Icono de mira para centrar el contenido.
 *
 * Es propio del lienzo: el encuadre ya tiene su icono de esquinas y este no
 * debe confundirse con él, porque no recalcula la escala.
 */
function CenterIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="10" cy="10" r="4.6" />
      <path d="M10 2.5v3.2M10 14.3v3.2M2.5 10h3.2M14.3 10h3.2" />
      <circle cx="10" cy="10" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Lienzo del Grafo con cámara propia.
 *
 * El viewport es enfocable y recibe el teclado y los gestos de puntero; la
 * barra de acciones y la pista viven fuera de él para que un clic en un botón
 * no inicie un paneo. Los nodos son botones reales: la selección se anuncia
 * con `aria-pressed` y el texto visible (nombre y tipo) es su nombre accesible.
 */
export function GraphCanvas({
  nodes,
  edges,
  positions,
  mode = 'simple',
  selectedIds,
  focusNodeId,
  fullscreenMode = null,
  fullscreenPending = false,
  onToggleFullscreen,
  fullscreenButtonRef = null,
  onSelectNode,
  onPinNode,
  onUnpinNode,
  label,
}: GraphCanvasProps) {
  const { messages } = useI18n();
  const hintId = useId();
  const [camera, setCamera] = useState<GraphCamera>(INITIAL_CAMERA);
  const [viewport, setViewport] = useState<GraphViewport>(INITIAL_VIEWPORT);
  const [canvasElement, setCanvasElement] = useState<HTMLDivElement | null>(
    null,
  );
  const [panning, setPanning] = useState(false);
  const panOriginRef = useRef<GraphPoint | null>(null);
  const [nodeDrag, setNodeDrag] = useState<NodeDrag | null>(null);
  // El clic que sigue a un arrastre no debe seleccionar: se marca al soltar y
  // se consume en el siguiente `click` (o se descarta al volver a pulsar).
  const suppressNodeClickRef = useRef(false);
  const [announcement, setAnnouncement] = useState('');
  // Último tamaño medido: al redimensionar se compensa la cámara con la mitad
  // del delta para conservar el punto del mundo que estaba en el centro.
  const viewportRef = useRef<GraphViewport>(INITIAL_VIEWPORT);
  // Marca del encuadre automático ya hecho y del último nodo centrado. Son
  // estado y no refs porque se ajustan durante el render, no en un efecto.
  const [fittedViewport, setFittedViewport] = useState<GraphViewport | null>(
    null,
  );
  // Último nodo centrado por `focusNodeId`, para no repetir el centrado.
  const [centeredNodeId, setCenteredNodeId] = useState<string | null>(null);
  // Nodo bajo el puntero y nodo con el foco del teclado: alimentan el
  // resaltado de conexiones junto con la selección.
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const selected = selectedIds ?? [];
  const bounds = useMemo(
    () => graphBounds(positions, NODE_MARGIN_X, NODE_MARGIN_Y),
    [positions],
  );
  const nodesById = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );
  // Nodo activo del resaltado: gana el puntero, después el foco del teclado y,
  // por último, la selección más reciente. Al salir del nodo se limpia.
  const lastSelectedId =
    selected.length === 0 ? null : (selected[selected.length - 1] ?? null);
  const activeNodeId = hoveredNodeId ?? focusedNodeId ?? lastSelectedId;
  const highlight = useMemo<GraphHighlight | null>(() => {
    if (activeNodeId === null) {
      return null;
    }

    const neighbors = new Set<string>([activeNodeId]);
    const edgeIds = new Set<string>();

    for (const edge of edges) {
      if (edge.sourceId !== activeNodeId && edge.targetId !== activeNodeId) {
        continue;
      }

      edgeIds.add(edge.id);
      neighbors.add(edge.sourceId);
      neighbors.add(edge.targetId);
    }

    return { nodeId: activeNodeId, neighbors, edgeIds };
  }, [activeNodeId, edges]);
  // Resumen accesible de las conexiones del nodo activo: el SVG es decorativo,
  // así que el resaltado también se ofrece como texto a tecnologías de
  // asistencia mediante `aria-describedby`.
  const connectionSummaryId = useId();
  const activeConnections = useMemo(() => {
    if (highlight === null) {
      return '';
    }

    return edges
      .filter((edge) => highlight.edgeIds.has(edge.id))
      .map((edge) => {
        const otherId =
          edge.sourceId === highlight.nodeId ? edge.targetId : edge.sourceId;
        const otherName = nodesById.get(otherId)?.name ?? otherId;

        return `${otherName} (${edge.typeName})`;
      })
      .join('; ');
  }, [edges, highlight, nodesById]);
  // Posición visual del nodo que se arrastra: se superpone al layout sin
  // tocar el mapa recibido, y las aristas siguen al nodo mientras se mueve.
  const renderedPositions = useMemo(() => {
    if (nodeDrag === null || !nodeDrag.moved) {
      return positions;
    }

    const next = new Map(positions);
    const current = positions.get(nodeDrag.nodeId);

    next.set(nodeDrag.nodeId, {
      x: nodeDrag.position.x,
      y: nodeDrag.position.y,
      pinned: current?.pinned ?? false,
    });

    return next;
  }, [nodeDrag, positions]);

  // Medición del viewport: `ResizeObserver` cuando existe y, si no (jsdom o
  // navegadores antiguos), rectángulo inicial más listener de `resize`.
  useEffect(() => {
    const element = canvasElement;

    if (element === null) {
      return;
    }

    const measure = (width: number, height: number): void => {
      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
      ) {
        return;
      }

      const previous = viewportRef.current;

      if (
        previous.width > 0 &&
        previous.height > 0 &&
        (previous.width !== width || previous.height !== height)
      ) {
        // El centro del viewport se mueve con el borde: se desplaza la cámara
        // la mitad del delta para que el punto del mundo bajo el centro no
        // cambie, igual que hace el viewport raster.
        setCamera((current) =>
          panGraphCamera(
            current,
            (width - previous.width) / 2,
            (height - previous.height) / 2,
          ),
        );
      }

      viewportRef.current = { width, height };
      setViewport((current) =>
        current.width === width && current.height === height
          ? current
          : { width, height },
      );
    };

    if (typeof ResizeObserver === 'undefined') {
      const rect = element.getBoundingClientRect();

      measure(rect.width, rect.height);

      const handleResize = (): void => {
        const next = element.getBoundingClientRect();

        measure(next.width, next.height);
      };

      window.addEventListener('resize', handleResize);

      return () => {
        window.removeEventListener('resize', handleResize);
      };
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];

      if (entry === undefined) {
        return;
      }

      measure(entry.contentRect.width, entry.contentRect.height);
    });

    observer.observe(element);
    const rect = element.getBoundingClientRect();

    measure(rect.width, rect.height);

    return () => {
      observer.disconnect();
    };
  }, [canvasElement]);

  // Encuadre automático una sola vez: el primer tamaño útil con posiciones
  // disponibles. Cambiar de filtros o de layout no debe reiniciar la vista.
  // Se ajusta durante el render (patrón de React para derivar estado de props)
  // en lugar de un efecto con `setState`, que encadenaría renders.
  if (
    fittedViewport === null &&
    bounds !== null &&
    viewport.width > 0 &&
    viewport.height > 0
  ) {
    setFittedViewport(viewport);
    setCamera(fitGraphCamera(bounds, viewport));
  }

  // Al vaciar el foco se olvida el último centrado: volver a pedir el mismo
  // nodo (tras un paneo) debe centrarlo otra vez.
  if (
    (focusNodeId === null || focusNodeId === undefined) &&
    centeredNodeId !== null
  ) {
    setCenteredNodeId(null);
  }

  // Foco externo: centra el nodo pedido sin tocar la escala. Solo reacciona a
  // un id distinto del último centrado; si aún no hay posición o tamaño, no
  // marca el id y lo reintenta cuando lleguen.
  if (
    focusNodeId !== null &&
    focusNodeId !== undefined &&
    focusNodeId !== centeredNodeId &&
    viewport.width > 0 &&
    viewport.height > 0
  ) {
    const focusedPosition = positions.get(focusNodeId);

    if (focusedPosition !== undefined) {
      setCenteredNodeId(focusNodeId);
      setCamera((current) =>
        centerGraphCamera(current, viewport, focusedPosition),
      );
    }
  }

  // La rueda debe poder cancelar el scroll de la página: React registra
  // `wheel` como pasivo, así que se escucha de forma nativa y no pasiva.
  useEffect(() => {
    const element = canvasElement;

    if (element === null) {
      return;
    }

    const handleWheel = (event: WheelEvent): void => {
      // Sin desplazamiento vertical no hay zoom que aplicar: se deja que la
      // página (o el contenedor) gestione el gesto.
      if (event.deltaY === 0) {
        return;
      }

      event.preventDefault();

      const rect = element.getBoundingClientRect();
      const anchor = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      const factor = event.deltaY < 0 ? GRAPH_WHEEL_STEP : 1 / GRAPH_WHEEL_STEP;

      setCamera((current) => zoomGraphCameraAt(current, anchor, factor));
    };

    element.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      element.removeEventListener('wheel', handleWheel);
    };
  }, [canvasElement]);

  const zoomAtCenter = useCallback(
    (factor: number): void => {
      if (viewport.width <= 0 || viewport.height <= 0) {
        return;
      }

      setCamera((current) =>
        zoomGraphCameraAt(
          current,
          { x: viewport.width / 2, y: viewport.height / 2 },
          factor,
        ),
      );
    },
    [viewport.height, viewport.width],
  );

  const fit = useCallback((): void => {
    // Sin área medida no hay encuadre posible: mover la cámara a la identidad
    // perdería el paneo del usuario sin ganar nada.
    if (bounds === null || viewport.width <= 0 || viewport.height <= 0) {
      return;
    }

    // Un encuadre manual también cuenta como hecho: un tamaño posterior no
    // debe volver a mover la cámara que el usuario acaba de fijar.
    setFittedViewport(viewport);
    setCamera(fitGraphCamera(bounds, viewport));
  }, [bounds, viewport]);

  const showActualSize = useCallback((): void => {
    if (viewport.width <= 0 || viewport.height <= 0) {
      return;
    }

    setCamera((current) => actualSizeGraphCamera(current, viewport));
  }, [viewport]);

  // Centrar el contenido sin tocar la escala: a diferencia del encuadre, no
  // recalcula el zoom; solo lleva el centro del área del contenido al centro
  // del viewport.
  const center = useCallback((): void => {
    if (bounds === null || viewport.width <= 0 || viewport.height <= 0) {
      return;
    }

    const point = {
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
    };

    setCamera((current) => centerGraphCamera(current, viewport, point));
  }, [bounds, viewport]);

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): void => {
    if (event.button !== 0 && event.button !== 1) {
      return;
    }

    const target = event.target;

    // Un nodo es un botón: pulsarlo selecciona, no arrastra el lienzo.
    if (
      target instanceof Element &&
      target.closest('.wc-graph-node') !== null
    ) {
      return;
    }

    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    panOriginRef.current = { x: event.clientX, y: event.clientY };
    setPanning(true);
  };

  const handlePointerMove = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): void => {
    const origin = panOriginRef.current;

    if (origin === null) {
      return;
    }

    const deltaX = event.clientX - origin.x;
    const deltaY = event.clientY - origin.y;

    panOriginRef.current = { x: event.clientX, y: event.clientY };
    setCamera((current) => panGraphCamera(current, deltaX, deltaY));
  };

  const endPan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const wasPanning = panOriginRef.current !== null;

    panOriginRef.current = null;
    setPanning(false);

    if (
      wasPanning &&
      event.currentTarget.hasPointerCapture?.(event.pointerId) === true
    ) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
  };

  const handleLostPointerCapture = (): void => {
    panOriginRef.current = null;
    setPanning(false);
  };

  const handleNodePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    nodeId: string,
  ): void => {
    if (event.button !== 0) {
      return;
    }

    const position = positions.get(nodeId);

    if (position === undefined) {
      return;
    }

    suppressNodeClickRef.current = false;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setNodeDrag({
      nodeId,
      pointerId: event.pointerId,
      origin: { x: event.clientX, y: event.clientY },
      base: { x: position.x, y: position.y },
      position: { x: position.x, y: position.y },
      moved: false,
    });
  };

  const handleNodePointerMove = (
    event: ReactPointerEvent<HTMLButtonElement>,
  ): void => {
    const drag = nodeDrag;

    if (drag === null || drag.pointerId !== event.pointerId) {
      return;
    }

    const deltaX = event.clientX - drag.origin.x;
    const deltaY = event.clientY - drag.origin.y;

    // Bajo el umbral el gesto sigue siendo un clic: el nodo no se mueve.
    if (!drag.moved && Math.hypot(deltaX, deltaY) < GRAPH_DRAG_THRESHOLD) {
      return;
    }

    const scale = safeScale(camera.scale);

    setNodeDrag({
      ...drag,
      moved: true,
      position: {
        x: drag.base.x + deltaX / scale,
        y: drag.base.y + deltaY / scale,
      },
    });
  };

  const finishNodeDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
    commit: boolean,
  ): void => {
    const drag = nodeDrag;

    if (drag === null || drag.pointerId !== event.pointerId) {
      return;
    }

    if (event.currentTarget.hasPointerCapture?.(event.pointerId) === true) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }

    if (commit && drag.moved) {
      suppressNodeClickRef.current = true;

      // Sin destino en la vista el nodo volvería al layout al recalcularse:
      // se avisa solo cuando la posición fijada se conserva de verdad.
      if (onPinNode !== undefined) {
        onPinNode(drag.nodeId, drag.position);
        setAnnouncement(
          messages.graph.nodePinned(
            nodesById.get(drag.nodeId)?.name ?? drag.nodeId,
          ),
        );
      }
    }

    setNodeDrag(null);
  };

  const unpinNode = (nodeId: string): void => {
    if (onUnpinNode === undefined) {
      return;
    }

    onUnpinNode(nodeId);
    setAnnouncement(
      messages.graph.nodeUnpinned(nodesById.get(nodeId)?.name ?? nodeId),
    );
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    // Los atajos del lienzo no deben robar teclas a un campo editable futuro
    // dentro de la barra de acciones ni repetir una tecla ya gestionada.
    const target = event.target;

    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      (target instanceof HTMLElement &&
        (target.isContentEditable ||
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement))
    ) {
      return;
    }

    const step = event.shiftKey ? GRAPH_KEYBOARD_PAN * 3 : GRAPH_KEYBOARD_PAN;

    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        setCamera((current) => panGraphCamera(current, step, 0));
        return;
      case 'ArrowRight':
        event.preventDefault();
        setCamera((current) => panGraphCamera(current, -step, 0));
        return;
      case 'ArrowUp':
        event.preventDefault();
        setCamera((current) => panGraphCamera(current, 0, step));
        return;
      case 'ArrowDown':
        event.preventDefault();
        setCamera((current) => panGraphCamera(current, 0, -step));
        return;
      case '+':
      case '=':
        event.preventDefault();
        zoomAtCenter(GRAPH_ZOOM_STEP);
        return;
      case '-':
      case '_':
        event.preventDefault();
        zoomAtCenter(1 / GRAPH_ZOOM_STEP);
        return;
      case '0':
        event.preventDefault();
        fit();
        return;
      case '1':
        event.preventDefault();
        showActualSize();
        return;
      default:
        return;
    }
  };

  const zoomPercent = Math.round(camera.scale * 100);
  const measured = viewport.width > 0 && viewport.height > 0;
  const atMinimum = !measured || camera.scale <= GRAPH_MIN_SCALE + 1e-6;
  const atMaximum = !measured || camera.scale >= GRAPH_MAX_SCALE - 1e-6;

  return (
    <div className="wc-graph-canvas" onKeyDown={handleKeyDown}>
      <div
        ref={setCanvasElement}
        className="wc-graph-canvas__viewport"
        role="group"
        aria-label={label}
        aria-describedby={hintId}
        tabIndex={0}
        data-panning={panning ? 'true' : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onPointerLeave={() => {
          // Salir del lienzo limpia el resaltado transitorio del puntero.
          setHoveredNodeId(null);
        }}
        onLostPointerCapture={handleLostPointerCapture}
      >
        <svg
          className="wc-graph-canvas__edges"
          aria-hidden="true"
          focusable="false"
        >
          <g
            transform={`translate(${camera.x} ${camera.y}) scale(${camera.scale})`}
          >
            {edges.map((edge) => {
              // Las aristas siguen al nodo arrastrado, no solo a los botones.
              const source = renderedPositions.get(edge.sourceId);
              const target = renderedPositions.get(edge.targetId);

              if (source === undefined || target === undefined) {
                return null;
              }

              const middleX = (source.x + target.x) / 2;
              const middleY = (source.y + target.y) / 2;

              return (
                <g
                  key={edge.id}
                  className="wc-graph-canvas__edge"
                  data-state={
                    highlight === null
                      ? undefined
                      : highlight.edgeIds.has(edge.id)
                        ? 'highlighted'
                        : 'dimmed'
                  }
                >
                  <line
                    className="wc-graph-canvas__edge-line"
                    x1={source.x}
                    y1={source.y}
                    x2={target.x}
                    y2={target.y}
                    stroke="currentColor"
                    strokeWidth={1.5}
                    vectorEffect="non-scaling-stroke"
                    data-color={edge.typeColor}
                  />
                  <text
                    className="wc-graph-canvas__edge-label"
                    x={middleX}
                    y={middleY}
                    textAnchor="middle"
                    dominantBaseline="middle"
                  >
                    {edge.typeName}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        <div
          className="wc-graph-canvas__nodes"
          style={{
            transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`,
          }}
        >
          {nodes.map((node) => {
            const position = renderedPositions.get(node.id);

            // Sin posición no hay dónde pintarlo: el nodo existe en el modelo
            // pero el layout todavía no lo ha colocado.
            if (position === undefined) {
              return null;
            }

            return (
              <button
                key={node.id}
                type="button"
                className="wc-graph-node"
                style={{ left: position.x, top: position.y }}
                data-node-id={node.id}
                data-type-color={node.typeColor}
                data-pinned={position.pinned ? 'true' : undefined}
                data-dragging={
                  nodeDrag?.moved === true && nodeDrag.nodeId === node.id
                    ? 'true'
                    : undefined
                }
                data-state={
                  highlight === null
                    ? undefined
                    : node.id === highlight.nodeId
                      ? 'active'
                      : highlight.neighbors.has(node.id)
                        ? 'neighbor'
                        : 'dimmed'
                }
                aria-pressed={selected.includes(node.id)}
                aria-keyshortcuts={position.pinned ? 'Delete' : undefined}
                aria-describedby={
                  highlight?.nodeId === node.id
                    ? connectionSummaryId
                    : undefined
                }
                onPointerEnter={() => {
                  setHoveredNodeId(node.id);
                }}
                onPointerLeave={() => {
                  setHoveredNodeId((current) =>
                    current === node.id ? null : current,
                  );
                }}
                onFocus={() => {
                  setFocusedNodeId(node.id);
                }}
                onBlur={() => {
                  setFocusedNodeId((current) =>
                    current === node.id ? null : current,
                  );
                }}
                onPointerDown={(event) => {
                  handleNodePointerDown(event, node.id);
                }}
                onPointerMove={handleNodePointerMove}
                onPointerUp={(event) => {
                  finishNodeDrag(event, true);
                }}
                onPointerCancel={(event) => {
                  finishNodeDrag(event, false);
                }}
                onLostPointerCapture={() => {
                  setNodeDrag(null);
                }}
                onClick={() => {
                  // El clic que cierra un arrastre no selecciona.
                  if (suppressNodeClickRef.current) {
                    suppressNodeClickRef.current = false;
                    return;
                  }

                  onSelectNode?.(node.id);
                }}
                onDoubleClick={() => {
                  if (position.pinned) {
                    unpinNode(node.id);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Delete' || !position.pinned) {
                    return;
                  }

                  event.preventDefault();
                  event.stopPropagation();
                  unpinNode(node.id);
                }}
              >
                <span className="wc-graph-node__icon" aria-hidden="true">
                  <TypeIcon name={node.typeIcon} />
                </span>
                <span className="wc-graph-node__text">
                  <span className="wc-graph-node__name">{node.name}</span>
                  <span className="wc-graph-node__type">{node.typeName}</span>
                </span>
                {mode === 'full' && node.imageAssetId !== null ? (
                  <img
                    className="wc-graph-node__cover"
                    src={assetUrl(node.imageAssetId, 'thumb')}
                    alt=""
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        {/*
          El SVG es decorativo; las conexiones se ofrecen a tecnologías de
          asistencia como lista, con los nombres de las fichas y del tipo de
          relación, para que el color no sea la única información. La lista
          marca con `aria-current` las aristas resaltadas y el nodo activo se
          describe con el resumen de más abajo.
        */}
        {edges.length > 0 ? (
          <ul
            className="wc-visually-hidden"
            aria-label={messages.graph.edgesLabel}
          >
            {edges.map((edge) => {
              const source = nodesById.get(edge.sourceId);
              const target = nodesById.get(edge.targetId);

              return (
                <li
                  key={edge.id}
                  aria-current={
                    highlight?.edgeIds.has(edge.id) ? 'true' : undefined
                  }
                >
                  {`${source?.name ?? edge.sourceId} → ${
                    target?.name ?? edge.targetId
                  }: ${edge.typeName}`}
                </li>
              );
            })}
          </ul>
        ) : null}

        {/* Equivalente accesible del resaltado: qué conexiones tiene el nodo
            activo, sin depender de la opacidad de las aristas. */}
        <p id={connectionSummaryId} className="wc-visually-hidden">
          {activeNodeId === null
            ? ''
            : messages.graph.nodeConnections(
                nodesById.get(activeNodeId)?.name ?? activeNodeId,
                activeConnections,
              )}
        </p>

        {/* Los cambios de posición fijada se anuncian sin mover el foco. */}
        <p
          className="wc-visually-hidden"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {announcement}
        </p>
      </div>

      <div
        className="wc-graph-canvas__actions"
        role="group"
        aria-label={messages.graph.canvasActions}
      >
        <IconButton
          label={messages.graph.zoomOut}
          icon={<ZoomOutIcon />}
          size="sm"
          disabled={atMinimum}
          aria-keyshortcuts="-"
          data-graph-action="zoom-out"
          onClick={() => {
            zoomAtCenter(1 / GRAPH_ZOOM_STEP);
          }}
        />
        <span className="wc-graph-canvas__zoom" aria-live="polite">
          {messages.graph.zoomLevel(zoomPercent)}
        </span>
        <IconButton
          label={messages.graph.zoomIn}
          icon={<ZoomInIcon />}
          size="sm"
          disabled={atMaximum}
          aria-keyshortcuts="+"
          data-graph-action="zoom-in"
          onClick={() => {
            zoomAtCenter(GRAPH_ZOOM_STEP);
          }}
        />
        <IconButton
          label={messages.graph.center}
          icon={<CenterIcon />}
          size="sm"
          disabled={bounds === null || !measured}
          data-graph-action="center"
          onClick={center}
        />
        <IconButton
          label={messages.graph.fit}
          icon={<FitIcon />}
          size="sm"
          disabled={bounds === null || !measured}
          aria-keyshortcuts="0"
          data-graph-action="fit"
          onClick={fit}
        />
        <Button
          variant="ghost"
          size="sm"
          className="wc-graph-canvas__actual-size"
          aria-label={messages.graph.actualSize}
          aria-keyshortcuts="1"
          disabled={!measured}
          data-graph-action="actual-size"
          onClick={showActualSize}
        >
          100 %
        </Button>
        {onToggleFullscreen === undefined ? null : (
          <IconButton
            ref={fullscreenButtonRef}
            data-graph-action="fullscreen"
            label={
              fullscreenMode === null
                ? messages.graph.fullscreen.enter
                : messages.graph.fullscreen.exit
            }
            icon={
              fullscreenMode === null ? (
                <FullscreenIcon />
              ) : (
                <ExitFullscreenIcon />
              )
            }
            size="sm"
            pressed={fullscreenMode !== null}
            loading={fullscreenPending}
            aria-keyshortcuts="F11"
            onClick={onToggleFullscreen}
          />
        )}
      </div>

      <p className="wc-graph-canvas__hint" id={hintId}>
        {messages.graph.canvasHint}
      </p>
    </div>
  );
}
