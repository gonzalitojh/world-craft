/**
 * Renderer Canvas2D de operaciones del editor raster v4 (#204).
 *
 * Pinta las operaciones del documento sobre un canvas transparente: el fondo,
 * el borde y la rejilla siguen en la capa DOM. El motor no conoce React ni IPC
 * y queda detrás de una interfaz pequeña para que el hook pueda sustituirlo en
 * pruebas y para que un contexto no disponible no se propague a la vista.
 *
 * Los trazos de pincel se cachean por capa en un canvas fuera del DOM a la
 * resolución del documento: durante el paneo y el zoom cada fotograma solo
 * hace un `drawImage` por capa brush. El resto de operaciones se dibuja directo
 * con recorte al papel y descarte de las que quedan fuera del viewport.
 *
 * Las operaciones brush de cada capa se agrupan por color, opacidad y variante
 * de textura exactos. Cada grupo se pinta primero en un buffer intermedio
 * transparente y se compone sobre el cache de la capa una sola vez: los trazos
 * del mismo grupo no acumulan alfa al cruzarse. Grupos distintos sí se componen
 * en orden. La opacidad forma parte de la identidad del grupo y también de la
 * clave de caché de los patrones de textura, que se tiñen una sola vez por
 * combinación.
 */
import type {
  MapDocumentV4,
  MapV4BrushOperation,
  MapV4LabelOperation,
  MapV4Layer,
  MapV4LayerId,
  MapV4Operation,
  MapV4PathOperation,
  MapV4Point,
  MapV4StampOperation,
} from '../../shared/maps/document-v4';
import {
  createMapRandom,
  mapBrushDabs,
  type MapRandom,
} from '../../shared/maps/deterministic';
import {
  MAP_V4_LABEL_HALO_PADDING_FACTOR,
  MAP_V4_LABEL_ICON_SIZE_FACTOR,
  operationBoundsV4,
  type MapV4Rect,
} from '../../shared/maps/geometry-v4';
import { createBrushTexturePatternCache } from './brush-textures';
import {
  paperRect,
  screenToDocument,
  type RasterCamera,
  type RasterViewport,
} from './camera';
import { createCoastRenderer } from './coast-renderer';
import { RASTER_MAX_DPR } from './webgl2-renderer';

/**
 * Trazo en curso que se previsualiza sobre el documento sin modificarlo.
 *
 * Lleva los mismos parámetros que captura el hook al iniciar el gesto (capa,
 * puntos y configuración del pincel) para que la preview coincida con la
 * operación que se confirmará al soltar.
 */
export interface RasterOperationsPreview {
  readonly layerId: RasterBrushLayerId;
  readonly points: readonly MapV4Point[];
  readonly size: number;
  readonly opacity: number;
  readonly roughness: number;
  readonly density: number;
  readonly color: string;
  readonly variant: number;
}

/** Escena que dibuja el renderer en cada fotograma. */
export interface RasterOperationsScene {
  readonly camera: RasterCamera;
  readonly viewport: RasterViewport;
  readonly document: MapDocumentV4;
  /** Trazo en curso, por encima del documento y fuera de sus caches. */
  readonly preview?: RasterOperationsPreview | null;
}

/** Renderer de operaciones; `null` si no hay contexto 2D. */
export interface RasterOperationsRenderer {
  /** Ajusta el búfer al tamaño CSS y al DPR efectivo (máximo 2). */
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  draw(scene: RasterOperationsScene): void;
  dispose(): void;
}

/** Dependencias inyectables del renderer. */
export interface RasterOperationsRendererDeps {
  /** Fábrica de canvas offscreen inyectable para pruebas. */
  readonly createCanvas?: () => HTMLCanvasElement;
}

/** Capas que admiten operaciones de pincel. */
type RasterBrushLayerId = MapV4BrushOperation['layerId'];

/** Rectángulo visible del documento, en sus propias coordenadas. */
interface VisibleDocumentRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * Buffer reutilizable del tamaño del documento donde se compone un grupo de
 * pintura (color, opacidad y variante) antes de volcarlo sobre el cache de su
 * capa.
 */
interface BrushPaintBuffer {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
}

/**
 * Operaciones de pincel que comparten exactamente color, opacidad y variante.
 */
interface BrushPaintGroup {
  readonly color: string;
  readonly opacity: number;
  readonly variant: number;
  readonly operations: MapV4BrushOperation[];
}

/** Canvas offscreen con los dabs ya compuestos de una capa de pincel. */
interface BrushLayerCache {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  /** Referencia de operaciones con la que se construyó el cache. */
  readonly operations: readonly MapV4Operation[];
  readonly width: number;
  readonly height: number;
}

const TWO_PI = Math.PI * 2;

/** Color de tinta del sello de bosque. */
const FOREST_INK = '#4c6b45';

/** Color de tinta del sello de montaña. */
const MOUNTAIN_INK = '#6f6152';

/** Grosor de los trazos del sello en unidades normalizadas (`size = 1`). */
const STAMP_LINE_WIDTH = 0.06;

/** Familia tipográfica de las anotaciones. */
const LABEL_FONT_FAMILY = "system-ui, 'Segoe UI', -apple-system, sans-serif";

/** Acota un valor a `[0, 1]`; cualquier valor no finito cae a 0. */
function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.min(1, Math.max(0, value));
}

/** Indica si una capa admite operaciones de pincel. */
function isBrushLayer(layerId: MapV4LayerId): layerId is RasterBrushLayerId {
  return layerId === 'terrain' || layerId === 'water';
}

/** Comprueba si un bbox se solapa con el rectángulo visible del documento. */
function intersectsVisible(
  bounds: MapV4Rect,
  visible: VisibleDocumentRect,
): boolean {
  return (
    bounds.x <= visible.right &&
    bounds.x + bounds.width >= visible.left &&
    bounds.y <= visible.bottom &&
    bounds.y + bounds.height >= visible.top
  );
}

/** Dibuja varias copas de bosque legibles dentro del sello unitario. */
function drawForestShape(
  context: CanvasRenderingContext2D,
  random: MapRandom,
): void {
  const canopies = random.int(3, 5);

  for (let index = 0; index < canopies; index += 1) {
    const centerX = random.float(-0.26, 0.26);
    const centerY = random.float(-0.18, 0.2);
    const height = random.float(0.3, 0.46);
    const halfWidth = height * random.float(0.34, 0.44);

    context.beginPath();
    context.moveTo(centerX, centerY - height / 2);
    context.lineTo(centerX - halfWidth, centerY + height / 2);
    context.lineTo(centerX + halfWidth, centerY + height / 2);
    context.closePath();
    context.stroke();
  }
}

/** Dibuja un triángulo de montaña con una cresta que rompe la silueta. */
function drawMountainShape(
  context: CanvasRenderingContext2D,
  random: MapRandom,
): void {
  const apexX = random.float(-0.06, 0.06);
  const peakY = random.float(-0.38, -0.26);
  const baseY = 0.32;
  const leftX = random.float(-0.46, -0.36);
  const rightX = random.float(0.36, 0.46);

  context.beginPath();
  context.moveTo(leftX, baseY);
  context.lineTo(apexX, peakY);
  context.lineTo(rightX, baseY);
  context.closePath();
  context.stroke();

  const ridgeX = apexX + random.float(-0.16, 0.16);
  const ridgeY = baseY - (baseY - peakY) * random.float(0.18, 0.32);

  context.beginPath();
  context.moveTo(apexX, peakY);
  context.lineTo(ridgeX, ridgeY);
  context.lineTo(ridgeX + random.float(-0.12, 0.12), baseY);
  context.stroke();
}

/** Rectángulo del viewport en coordenadas del documento; `null` si no es finito. */
function visibleDocumentRect(
  camera: RasterCamera,
  viewport: RasterViewport,
): VisibleDocumentRect | null {
  const topLeft = screenToDocument(camera, viewport, { x: 0, y: 0 });
  const bottomRight = screenToDocument(camera, viewport, {
    x: viewport.width,
    y: viewport.height,
  });

  if (
    !Number.isFinite(topLeft.x) ||
    !Number.isFinite(topLeft.y) ||
    !Number.isFinite(bottomRight.x) ||
    !Number.isFinite(bottomRight.y)
  ) {
    return null;
  }

  return {
    left: Math.min(topLeft.x, bottomRight.x),
    top: Math.min(topLeft.y, bottomRight.y),
    right: Math.max(topLeft.x, bottomRight.x),
    bottom: Math.max(topLeft.y, bottomRight.y),
  };
}

/** Dibuja un sello de bosque o montaña con la semilla de la operación. */
function drawStampOperation(
  context: CanvasRenderingContext2D,
  operation: MapV4StampOperation,
  visible: VisibleDocumentRect,
): void {
  if (!intersectsVisible(operationBoundsV4(operation), visible)) {
    return;
  }

  if (!Number.isFinite(operation.size) || operation.size <= 0) {
    return;
  }

  const random = createMapRandom(operation.seed);

  context.save();

  try {
    context.translate(operation.x, operation.y);
    context.rotate(operation.rotation);
    context.scale(operation.size, operation.size);
    context.strokeStyle =
      operation.stamp === 'forest' ? FOREST_INK : MOUNTAIN_INK;
    context.lineWidth = STAMP_LINE_WIDTH;
    context.lineJoin = 'round';
    context.lineCap = 'round';

    if (operation.stamp === 'forest') {
      drawForestShape(context, random);
    } else {
      drawMountainShape(context, random);
    }
  } finally {
    context.restore();
  }
}

/** Dibuja un camino; con un único punto pinta un disco del ancho del trazo. */
function drawPathOperation(
  context: CanvasRenderingContext2D,
  operation: MapV4PathOperation,
  visible: VisibleDocumentRect,
): void {
  if (!intersectsVisible(operationBoundsV4(operation), visible)) {
    return;
  }

  const first = operation.points[0];

  if (
    first === undefined ||
    !Number.isFinite(operation.width) ||
    operation.width <= 0
  ) {
    return;
  }

  context.strokeStyle = operation.color;
  context.fillStyle = operation.color;
  context.lineWidth = operation.width;
  context.lineJoin = 'round';
  context.lineCap = 'round';

  if (operation.points.length === 1) {
    context.beginPath();
    context.arc(first.x, first.y, operation.width / 2, 0, TWO_PI);
    context.fill();
    return;
  }

  context.beginPath();
  context.moveTo(first.x, first.y);

  for (let index = 1; index < operation.points.length; index += 1) {
    const point = operation.points[index];

    if (point !== undefined) {
      context.lineTo(point.x, point.y);
    }
  }

  context.stroke();
}

/**
 * Dibuja una anotación centrada en su ancla.
 *
 * El halo, si existe, se pinta como trazo antes del relleno. El margen usa el
 * tamaño original de la operación, igual que el bbox de `geometry-v4`.
 */
function drawLabelOperation(
  context: CanvasRenderingContext2D,
  operation: MapV4LabelOperation,
  visible: VisibleDocumentRect,
): void {
  if (!intersectsVisible(operationBoundsV4(operation), visible)) {
    return;
  }

  const fontSize =
    operation.role === 'icon'
      ? operation.size * MAP_V4_LABEL_ICON_SIZE_FACTOR
      : operation.size;

  if (!Number.isFinite(fontSize) || fontSize <= 0) {
    return;
  }

  context.save();

  try {
    context.font = `${fontSize}px ${LABEL_FONT_FAMILY}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';

    if (operation.halo !== null) {
      context.strokeStyle = operation.halo;
      context.lineWidth = Math.max(
        1,
        operation.size * MAP_V4_LABEL_HALO_PADDING_FACTOR,
      );
      context.lineJoin = 'round';
      context.strokeText(operation.text, operation.x, operation.y);
    }

    context.fillStyle = operation.color;
    context.fillText(operation.text, operation.x, operation.y);
  } finally {
    context.restore();
  }
}

/** Dibuja una operación directa; el pincel vive en su cache por capa. */
function drawOperation(
  context: CanvasRenderingContext2D,
  operation: MapV4Operation,
  visible: VisibleDocumentRect,
): void {
  switch (operation.kind) {
    case 'brush':
      return;
    case 'stamp':
      drawStampOperation(context, operation, visible);
      return;
    case 'path':
      drawPathOperation(context, operation, visible);
      return;
    case 'label':
      drawLabelOperation(context, operation, visible);
      return;
    default: {
      const exhaustive: never = operation;

      throw new Error(`Operación desconocida: ${String(exhaustive)}`);
    }
  }
}

/** Semilla fija de la preview: su forma no cambia entre fotogramas. */
const PREVIEW_BRUSH_SEED = 0x5eed1eaf;

/** Cota defensiva del tamaño de la preview; fuera de rango se descarta. */
const PREVIEW_MAX_SIZE = 4_096;

/**
 * Pinta los dabs de una operación de pincel con su alfa por dab.
 *
 * Compartido por el cache de capa y la preview del trazo en curso para que
 * ambos pinten exactamente los mismos discos. Multiplica el alfa de cada dab
 * por `alphaScale` (la opacidad del conjunto) y deja el contexto con su
 * transformación y alfa originales al terminar.
 */
function paintBrushDabs(
  target: CanvasRenderingContext2D,
  operation: MapV4BrushOperation,
  alphaScale = 1,
): void {
  // Transformación base del contexto: la cámara en el overlay e identidad en
  // el buffer del cache. Los dabs con variación la componen en lugar de
  // pisarla, y el camino rápido la restaura al dejar de necesitarla.
  const base =
    typeof target.getTransform === 'function' ? target.getTransform() : null;

  /** Devuelve el contexto a la transformación base. */
  const resetTransform = (): void => {
    if (base === null) {
      target.setTransform(1, 0, 0, 1, 0, 0);
    } else {
      target.setTransform(base.a, base.b, base.c, base.d, base.e, base.f);
    }
  };

  // Si un dab deja una matriz compuesta hay que devolverla a la base.
  let dabTransformActive = false;
  // La opacidad del conjunto se acota una sola vez: el bucle por dab solo
  // multiplica.
  const alpha = clampUnit(alphaScale);

  for (const dab of mapBrushDabs(operation)) {
    target.globalAlpha = clampUnit(dab.alpha) * alpha;

    // Variación opcional del patrón por dab: rotación en radianes y escala con
    // 1 como neutro. Un valor no finito (o una escala no positiva) cae al
    // neutro en lugar de romper el dibujo.
    const rotation = Number.isFinite(dab.rotation) ? dab.rotation! : 0;
    const scale = Number.isFinite(dab.scale) && dab.scale! > 0 ? dab.scale! : 1;

    if (rotation === 0 && scale === 1) {
      // Camino rápido: sin variación no se toca la matriz.
      if (dabTransformActive) {
        resetTransform();
        dabTransformActive = false;
      }

      target.beginPath();
      target.arc(dab.x, dab.y, dab.radius, 0, TWO_PI);
    } else {
      const cos = Math.cos(rotation) * scale;
      const sin = Math.sin(rotation) * scale;

      if (base === null) {
        target.setTransform(cos, sin, -sin, cos, dab.x, dab.y);
      } else {
        // Compone base·T(x, y)·R(rotación)·S(escala): el disco se dibuja en
        // el origen y la textura gira y escala con él alrededor de su centro
        // sin perder la transformación del contexto.
        target.setTransform(
          base.a * cos + base.c * sin,
          base.b * cos + base.d * sin,
          base.c * cos - base.a * sin,
          base.d * cos - base.b * sin,
          base.a * dab.x + base.c * dab.y + base.e,
          base.b * dab.x + base.d * dab.y + base.f,
        );
      }

      dabTransformActive = true;

      target.beginPath();
      target.arc(0, 0, dab.radius, 0, TWO_PI);
    }

    target.fill();
  }

  if (dabTransformActive) {
    resetTransform();
  }

  target.globalAlpha = 1;
}

/**
 * Ordena los sellos de una capa por profundidad Y, de atrás hacia delante.
 *
 * Un sello con mayor Y se pinta después, es decir, delante. La ordenación es
 * estable y desempata por id. Solo afecta al render: no muta la lista del
 * documento y las operaciones que no son sellos conservan su posición relativa.
 */
function orderStampsByDepth(
  operations: readonly MapV4Operation[],
): readonly MapV4Operation[] {
  const stamps = operations.filter(
    (operation): operation is MapV4StampOperation => operation.kind === 'stamp',
  );

  if (stamps.length < 2) {
    return operations;
  }

  const sorted = [...stamps].sort(
    (first, second) =>
      first.y - second.y ||
      (first.id < second.id ? -1 : first.id > second.id ? 1 : 0),
  );
  let stampIndex = 0;

  return operations.map((operation) =>
    operation.kind === 'stamp' ? sorted[stampIndex++]! : operation,
  );
}

/**
 * Crea el renderer sobre un canvas existente.
 *
 * Devuelve `null` si el canvas no ofrece un contexto 2D. Nunca lanza por datos
 * del usuario: la escena se valida a través del documento v4.
 */
export function createRasterOperationsRenderer(
  canvas: HTMLCanvasElement,
  deps?: RasterOperationsRendererDeps,
): RasterOperationsRenderer | null {
  let createdContext: CanvasRenderingContext2D | null;

  try {
    createdContext = canvas.getContext('2d');
  } catch {
    return null;
  }

  if (createdContext === null) {
    return null;
  }

  const context = createdContext;
  const createOffscreenCanvas =
    deps?.createCanvas ??
    ((): HTMLCanvasElement => {
      const ownerDocument = canvas.ownerDocument;

      if (ownerDocument !== null) {
        return ownerDocument.createElement('canvas');
      }

      return document.createElement('canvas');
    });

  const coasts = createCoastRenderer({ createCanvas: createOffscreenCanvas });
  const brushCaches = new Map<RasterBrushLayerId, BrushLayerCache>();
  const brushTextures = createBrushTexturePatternCache({
    createCanvas: createOffscreenCanvas,
  });
  const surface = { ratio: 1 };
  let paintBuffer: BrushPaintBuffer | null = null;
  let disposed = false;

  /** Libera el canvas offscreen de una capa, si existe. */
  const discardBrushCache = (layerId: RasterBrushLayerId): void => {
    const cache = brushCaches.get(layerId);

    if (cache === undefined) {
      return;
    }

    cache.canvas.width = 0;
    cache.canvas.height = 0;
    brushCaches.delete(layerId);
  };

  /**
   * Devuelve el buffer de grupo de pintura reutilizable, creándolo en el primer
   * uso y redimensionándolo si cambia el tamaño del documento.
   *
   * Devuelve `null` si no se puede crear el canvas o su contexto 2D, igual que
   * el cache de capa.
   */
  const ensurePaintBuffer = (
    width: number,
    height: number,
  ): BrushPaintBuffer | null => {
    if (paintBuffer === null) {
      let createdCanvas: HTMLCanvasElement;

      try {
        createdCanvas = createOffscreenCanvas();
      } catch {
        return null;
      }

      let createdContext: CanvasRenderingContext2D | null;

      try {
        createdContext = createdCanvas.getContext('2d');
      } catch {
        createdContext = null;
      }

      if (createdContext === null) {
        return null;
      }

      paintBuffer = {
        canvas: createdCanvas,
        context: createdContext,
      };
    }

    const buffer = paintBuffer;

    if (buffer.canvas.width !== width) {
      buffer.canvas.width = width;
    }
    if (buffer.canvas.height !== height) {
      buffer.canvas.height = height;
    }

    return buffer;
  };

  /**
   * Devuelve el cache de una capa brush, reconstruyéndolo solo si cambia la
   * referencia de `document.operations` o el tamaño del documento.
   *
   * Las operaciones se agrupan por color, opacidad y variante de textura
   * exactos. Cada grupo se pinta en el buffer común y se compone una sola vez,
   * evitando que trazos del mismo grupo acumulen alfa al cruzarse. Los grupos
   * distintos se componen por orden de primera aparición. La opacidad de capa
   * sigue sin cocerse: se aplica al blit para que mover su control no obligue a
   * repintar miles de dabs. La opacidad del grupo también forma parte de la
   * clave de caché de los patrones de textura.
   */
  const ensureBrushCache = (
    layerId: RasterBrushLayerId,
    document: MapDocumentV4,
  ): HTMLCanvasElement | null => {
    const width = document.canvas.width;
    const height = document.canvas.height;
    const existing = brushCaches.get(layerId);

    if (
      existing !== undefined &&
      existing.operations === document.operations &&
      existing.width === width &&
      existing.height === height
    ) {
      return existing.canvas;
    }

    const brushOperations = document.operations.filter(
      (operation): operation is MapV4BrushOperation =>
        operation.kind === 'brush' && operation.layerId === layerId,
    );

    if (brushOperations.length === 0) {
      discardBrushCache(layerId);
      return null;
    }

    let offscreen: HTMLCanvasElement;
    let offscreenContext: CanvasRenderingContext2D | null;

    if (existing === undefined) {
      try {
        offscreen = createOffscreenCanvas();
      } catch {
        return null;
      }

      try {
        offscreenContext = offscreen.getContext('2d');
      } catch {
        offscreenContext = null;
      }
    } else {
      offscreen = existing.canvas;
      offscreenContext = existing.context;
    }

    if (offscreenContext === null) {
      return null;
    }

    if (offscreen.width !== width) {
      offscreen.width = width;
    }
    if (offscreen.height !== height) {
      offscreen.height = height;
    }

    offscreenContext.setTransform(1, 0, 0, 1, 0, 0);
    offscreenContext.clearRect(0, 0, width, height);
    offscreenContext.globalAlpha = 1;

    const groups = new Map<string, BrushPaintGroup>();

    for (const operation of brushOperations) {
      const opacity = clampUnit(operation.opacity);
      const key = `${operation.color}\u0000${opacity}\u0000${operation.variant}`;
      const group = groups.get(key);

      if (group === undefined) {
        groups.set(key, {
          color: operation.color,
          opacity,
          variant: operation.variant,
          operations: [operation],
        });
      } else {
        group.operations.push(operation);
      }
    }

    for (const group of groups.values()) {
      const buffer = ensurePaintBuffer(width, height);

      if (buffer === null) {
        return null;
      }

      buffer.context.setTransform(1, 0, 0, 1, 0, 0);
      buffer.context.clearRect(0, 0, width, height);
      buffer.context.globalAlpha = 1;

      const pattern = brushTextures.get({
        context: buffer.context,
        variant: group.variant,
        color: group.color,
        opacity: group.opacity,
      });

      buffer.context.fillStyle = pattern ?? group.color;

      for (const operation of group.operations) {
        paintBrushDabs(buffer.context, operation);
      }

      offscreenContext.globalAlpha = group.opacity;
      offscreenContext.drawImage(buffer.canvas, 0, 0);
    }

    offscreenContext.globalAlpha = 1;

    brushCaches.set(layerId, {
      canvas: offscreen,
      context: offscreenContext,
      operations: document.operations,
      width,
      height,
    });

    return offscreen;
  };

  /**
   * Pinta una capa de operaciones directas (sellos, caminos y etiquetas).
   *
   * Los sellos de la capa se ordenan por profundidad antes de dibujar; el
   * resto de operaciones conserva su orden relativo.
   */
  const drawDirectLayer = (
    layer: MapV4Layer,
    document: MapDocumentV4,
    visible: VisibleDocumentRect,
  ): void => {
    const layerOperations = document.operations.filter(
      (operation) => operation.layerId === layer.id,
    );

    for (const operation of orderStampsByDepth(layerOperations)) {
      drawOperation(context, operation, visible);
    }
  };

  /**
   * Dibuja el trazo en curso sobre el lienzo principal, sin tocar documento ni
   * caches.
   *
   * Construye una operación brush efímera con los parámetros que el hook
   * capturó al iniciar el gesto y pinta sus dabs acumulados en el buffer de
   * pintura, igual que el trazo confirmado: la opacidad del conjunto se aplica
   * una sola vez al componer el buffer sobre el lienzo, no se reparte por dab.
   * La semilla es fija y la operación nunca se añade al documento: dibujar dos
   * veces la misma escena produce el mismo resultado. Los parámetros se
   * validan aquí porque llegan del estado de la sesión y un valor corrupto no
   * debe romper el resto del fotograma.
   */
  const drawStrokePreview = (
    preview: RasterOperationsPreview,
    documentWidth: number,
    documentHeight: number,
  ): void => {
    const { color, density, opacity, points, roughness, size, variant } =
      preview;

    if (
      points.length === 0 ||
      !points.every(
        (point) => Number.isFinite(point.x) && Number.isFinite(point.y),
      ) ||
      !Number.isFinite(size) ||
      size <= 0 ||
      size > PREVIEW_MAX_SIZE ||
      !Number.isFinite(opacity) ||
      opacity <= 0 ||
      opacity > 1 ||
      !Number.isFinite(roughness) ||
      roughness < 0 ||
      roughness > 1 ||
      !Number.isFinite(density) ||
      density <= 0 ||
      density > 1
    ) {
      return;
    }

    const buffer = ensurePaintBuffer(documentWidth, documentHeight);

    if (buffer === null) {
      return;
    }

    const operation: MapV4BrushOperation = {
      kind: 'brush',
      id: 'preview',
      layerId: preview.layerId,
      seed: PREVIEW_BRUSH_SEED,
      points,
      size,
      opacity,
      roughness,
      density,
      color,
      variant,
    };

    buffer.context.setTransform(1, 0, 0, 1, 0, 0);
    buffer.context.clearRect(0, 0, documentWidth, documentHeight);
    buffer.context.globalAlpha = 1;

    // El patrón se crea con el contexto del buffer: los `CanvasPattern` están
    // atados al contexto que los crea.
    const pattern = brushTextures.get({
      context: buffer.context,
      variant,
      color,
      opacity,
    });

    buffer.context.fillStyle = pattern ?? color;

    try {
      // Solo el alfa por dab: la opacidad del conjunto se aplica una única vez
      // al blitear, así que los dabs solapados no acumulan opacidad.
      paintBrushDabs(buffer.context, operation);
    } finally {
      buffer.context.setTransform(1, 0, 0, 1, 0, 0);
      buffer.context.clearRect(0, 0, documentWidth, documentHeight);
      buffer.context.globalAlpha = 1;
    }

    // La capa de pincel hace exactamente este blit dentro de la misma
    // transformación de cámara que sigue activa en el contexto principal.
    context.globalAlpha = clampUnit(opacity);
    context.drawImage(buffer.canvas, 0, 0);
    context.globalAlpha = 1;
  };

  return {
    resize(cssWidth, cssHeight, dpr) {
      if (disposed) {
        return;
      }

      if (
        !Number.isFinite(cssWidth) ||
        !Number.isFinite(cssHeight) ||
        cssWidth <= 0 ||
        cssHeight <= 0
      ) {
        return;
      }

      const ratio = Math.min(
        RASTER_MAX_DPR,
        Math.max(1, Number.isFinite(dpr) && dpr > 0 ? dpr : 1),
      );
      const width = Math.round(cssWidth * ratio);
      const height = Math.round(cssHeight * ratio);

      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
      ) {
        return;
      }

      if (canvas.width !== width) {
        canvas.width = width;
      }
      if (canvas.height !== height) {
        canvas.height = height;
      }

      surface.ratio = ratio;
    },
    draw(scene) {
      if (disposed) {
        return;
      }

      const { camera, viewport, document, preview } = scene;
      const ratio = surface.ratio;

      // El lienzo es transparente: cada fotograma parte de cero con la
      // identidad, sin el recorte del fotograma anterior (que se restaura al
      // final).
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = 1;
      context.clearRect(0, 0, canvas.width, canvas.height);

      const paper = paperRect(camera, viewport, document.canvas);

      if (
        !Number.isFinite(paper.left) ||
        !Number.isFinite(paper.top) ||
        !Number.isFinite(paper.width) ||
        !Number.isFinite(paper.height) ||
        paper.width <= 0 ||
        paper.height <= 0 ||
        !Number.isFinite(camera.scale) ||
        camera.scale <= 0
      ) {
        return;
      }

      context.save();

      try {
        // El recorte se define en píxeles del búfer (identidad) y se conserva
        // al cambiar a la transformación del documento.
        context.beginPath();
        context.rect(
          paper.left * ratio,
          paper.top * ratio,
          paper.width * ratio,
          paper.height * ratio,
        );
        context.clip();
        context.setTransform(
          ratio * camera.scale,
          0,
          0,
          ratio * camera.scale,
          ratio * (viewport.width / 2 - camera.centerX * camera.scale),
          ratio * (viewport.height / 2 - camera.centerY * camera.scale),
        );

        const visible = visibleDocumentRect(camera, viewport);

        if (visible === null) {
          return;
        }

        coasts.update(document);

        for (const layer of document.layers) {
          if (layer.visible === false) {
            continue;
          }

          context.globalAlpha = clampUnit(layer.opacity);

          if (isBrushLayer(layer.id)) {
            const brushCanvas = ensureBrushCache(layer.id, document);

            if (brushCanvas !== null) {
              context.drawImage(brushCanvas, 0, 0);
            }

            coasts.drawLayer(context, layer.id);

            continue;
          }

          drawDirectLayer(layer, document, visible);
        }

        // El trazo en curso se pinta al final, por encima del documento y de
        // sus caches: nunca forma parte de `document.operations`.
        if (preview !== undefined && preview !== null) {
          drawStrokePreview(
            preview,
            document.canvas.width,
            document.canvas.height,
          );
        }
      } finally {
        context.globalAlpha = 1;
        context.restore();
      }
    },
    dispose() {
      if (disposed) {
        return;
      }

      disposed = true;

      brushTextures.clear();

      for (const cache of brushCaches.values()) {
        cache.canvas.width = 0;
        cache.canvas.height = 0;
      }

      brushCaches.clear();
      coasts.dispose();

      if (paintBuffer !== null) {
        paintBuffer.canvas.width = 0;
        paintBuffer.canvas.height = 0;
        paintBuffer = null;
      }
    },
  };
}
