/**
 * Geometría pura del spike: rectángulos, bboxes derivados, rotación y cámara.
 *
 * Ninguna operación guarda su `bbox` en el documento: se calcula aquí a partir
 * de los puntos, el tamaño y la rotación. Las mismas funciones alimentan el
 * índice espacial, el deshacer por rectángulo sucio y la exportación.
 */
import {
  RASTER_PATH_MITER_LIMIT,
  type RasterBrushOperation,
  type RasterCamera,
  type RasterLabelOperation,
  type RasterOperation,
  type RasterPathOperation,
  type RasterPoint,
  type RasterRect,
  type RasterStampOperation,
  type RasterViewport,
} from './contracts';

/** Zoom mínimo y máximo de la cámara del laboratorio. */
export const RASTER_MIN_ZOOM = 0.05;
export const RASTER_MAX_ZOOM = 8;

/** Ancho medio de glifo respecto al tamaño de fuente en las etiquetas. */
export const LABEL_GLYPH_WIDTH_FACTOR = 0.58;

/** Alto de línea respecto al tamaño de fuente. */
export const LABEL_LINE_HEIGHT_FACTOR = 1.32;

/** Margen extra para halos y antialias en los bboxes de anotaciones. */
export const LABEL_HALO_PADDING_FACTOR = 0.12;

/** Rectángulo a partir de dos esquinas cualesquiera. */
export function rectFromPoints(a: RasterPoint, b: RasterPoint): RasterRect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

/** Normaliza un rectángulo con ancho o alto negativos. */
export function normalizeRect(rect: RasterRect): RasterRect {
  const x = rect.width < 0 ? rect.x + rect.width : rect.x;
  const y = rect.height < 0 ? rect.y + rect.height : rect.y;

  return {
    x,
    y,
    width: Math.abs(rect.width),
    height: Math.abs(rect.height),
  };
}

/** Devuelve `true` si el rectángulo no tiene área. */
export function isRectEmpty(rect: RasterRect): boolean {
  return !(rect.width > 0) || !(rect.height > 0);
}

/** Área del rectángulo; 0 si está vacío. */
export function rectArea(rect: RasterRect): number {
  return isRectEmpty(rect) ? 0 : rect.width * rect.height;
}

/** Bbox de una lista de puntos; `null` si está vacía. */
export function pointsBounds(
  points: readonly RasterPoint[],
): RasterRect | null {
  const first = points[0];

  if (first === undefined) {
    return null;
  }

  let minX = first.x;
  let minY = first.y;
  let maxX = first.x;
  let maxY = first.y;

  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];

    if (point === undefined) {
      continue;
    }

    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }

  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Expande un rectángulo por igual en las cuatro direcciones. */
export function expandRect(rect: RasterRect, padding: number): RasterRect {
  const safePadding = Number.isFinite(padding) ? Math.max(0, padding) : 0;

  return {
    x: rect.x - safePadding,
    y: rect.y - safePadding,
    width: rect.width + safePadding * 2,
    height: rect.height + safePadding * 2,
  };
}

/** Unión de dos rectángulos; acepta `null` como conjunto vacío. */
export function unionRect(
  a: RasterRect | null,
  b: RasterRect | null,
): RasterRect | null {
  if (a === null) {
    return b;
  }

  if (b === null) {
    return a;
  }

  const left = Math.min(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const right = Math.max(a.x + a.width, b.x + b.width);
  const bottom = Math.max(a.y + a.height, b.y + b.height);

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

/** Intersección de dos rectángulos; `null` si no se solapan. */
export function intersectRect(a: RasterRect, b: RasterRect): RasterRect | null {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);

  if (right <= left || bottom <= top) {
    return null;
  }

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Comprueba si dos rectángulos comparten al menos un píxel de área. */
export function rectsIntersect(a: RasterRect, b: RasterRect): boolean {
  return intersectRect(a, b) !== null;
}

/** Acota un rectángulo al documento; `null` si queda completamente fuera. */
export function clampRect(
  rect: RasterRect,
  width: number,
  height: number,
): RasterRect | null {
  const left = Math.max(0, rect.x);
  const top = Math.max(0, rect.y);
  const right = Math.min(width, rect.x + rect.width);
  const bottom = Math.min(height, rect.y + rect.height);

  if (right <= left || bottom <= top) {
    return null;
  }

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Convierte un rectángulo continuo en píxeles enteros y lo acota al documento.
 *
 * Se usa para `clearRect`, `putImageData`, `readPixels` y los snapshots: un
 * rectángulo fraccionario no puede reservarse ni restaurarse con exactitud.
 */
export function rectToPixels(
  rect: RasterRect,
  width: number,
  height: number,
): RasterRect | null {
  const left = Math.max(0, Math.floor(rect.x));
  const top = Math.max(0, Math.floor(rect.y));
  const right = Math.min(width, Math.ceil(rect.x + rect.width));
  const bottom = Math.min(height, Math.ceil(rect.y + rect.height));

  if (right <= left || bottom <= top) {
    return null;
  }

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Rota un punto alrededor de un centro. */
export function rotatePoint(
  point: RasterPoint,
  center: RasterPoint,
  radians: number,
): RasterPoint {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = point.x - center.x;
  const dy = point.y - center.y;

  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

/** Bbox de un cuadrado de lado `size` rotado alrededor de su centro. */
export function rotatedSquareBounds(
  centerX: number,
  centerY: number,
  size: number,
  rotation: number,
): RasterRect {
  const half = size / 2;
  const corners: readonly RasterPoint[] = [
    { x: centerX - half, y: centerY - half },
    { x: centerX + half, y: centerY - half },
    { x: centerX + half, y: centerY + half },
    { x: centerX - half, y: centerY + half },
  ].map((corner) => rotatePoint(corner, { x: centerX, y: centerY }, rotation));

  const bounds = pointsBounds(corners);

  return bounds ?? { x: centerX, y: centerY, width: 0, height: 0 };
}

/** Caja estimada de una etiqueta centrada en `(x, y)`. */
export function labelBox(operation: RasterLabelOperation): RasterRect {
  const glyphFactor = operation.role === 'icon' ? 1 : LABEL_GLYPH_WIDTH_FACTOR;
  const width = Math.max(
    operation.size,
    operation.text.length * operation.size * glyphFactor,
  );
  const height =
    operation.size *
    (operation.role === 'icon' ? 1.1 : LABEL_LINE_HEIGHT_FACTOR);

  return {
    x: operation.x - width / 2,
    y: operation.y - height / 2,
    width,
    height,
  };
}

function brushBounds(operation: RasterBrushOperation): RasterRect {
  const points = pointsBounds(operation.points);

  if (points === null) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const radius = operation.size / 2;
  const padding = radius * (1 + operation.roughness * 0.75) + 2;

  return expandRect(points, padding);
}

function stampBounds(operation: RasterStampOperation): RasterRect {
  return expandRect(
    rotatedSquareBounds(
      operation.x,
      operation.y,
      operation.size,
      operation.rotation,
    ),
    1,
  );
}

function pathBounds(operation: RasterPathOperation): RasterRect {
  const points = pointsBounds(operation.points);

  if (points === null) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  return expandRect(
    points,
    (operation.width / 2) * RASTER_PATH_MITER_LIMIT + 1,
  );
}

/** Bbox derivado en memoria de una operación; nunca se serializa. */
export function operationBounds(operation: RasterOperation): RasterRect {
  switch (operation.kind) {
    case 'brush':
      return brushBounds(operation);
    case 'stamp':
      return stampBounds(operation);
    case 'path':
      return pathBounds(operation);
    case 'label': {
      const box = labelBox(operation);
      return expandRect(
        box,
        Math.max(1, operation.size * LABEL_HALO_PADDING_FACTOR),
      );
    }
    default: {
      const exhaustive: never = operation;
      throw new Error(`Operación desconocida: ${String(exhaustive)}`);
    }
  }
}

/**
 * Rectángulo sucio de una operación.
 *
 * Se amplía 2 px para incluir el antialias y evitar costuras al repintar solo
 * la región afectada por el deshacer.
 */
export function dirtyRectForOperation(
  operation: RasterOperation,
  padding = 2,
): RasterRect {
  return expandRect(operationBounds(operation), padding);
}

/** Bbox de una lista de operaciones. */
export function operationsBounds(
  operations: readonly RasterOperation[],
): RasterRect | null {
  let result: RasterRect | null = null;

  for (const operation of operations) {
    result = unionRect(result, operationBounds(operation));
  }

  return result;
}

/** Rectángulo del documento completo. */
export function documentRect(width: number, height: number): RasterRect {
  return { x: 0, y: 0, width, height };
}

/** Acota el zoom a los límites del laboratorio. */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) {
    return 1;
  }

  return Math.min(RASTER_MAX_ZOOM, Math.max(RASTER_MIN_ZOOM, zoom));
}

/** Cámara que encuadra el documento completo con un margen en pantalla. */
export function fitCamera(
  documentWidth: number,
  documentHeight: number,
  viewport: RasterViewport,
  padding = 24,
): RasterCamera {
  const safeWidth = Math.max(1, documentWidth);
  const safeHeight = Math.max(1, documentHeight);
  const availableWidth = Math.max(1, viewport.width - padding * 2);
  const availableHeight = Math.max(1, viewport.height - padding * 2);
  const zoom = clampZoom(
    Math.min(availableWidth / safeWidth, availableHeight / safeHeight),
  );

  return {
    x: safeWidth / 2 - viewport.width / (2 * zoom),
    y: safeHeight / 2 - viewport.height / (2 * zoom),
    zoom,
  };
}

/** Desplaza la cámara en píxeles de pantalla. */
export function panCamera(
  camera: RasterCamera,
  deltaScreenX: number,
  deltaScreenY: number,
): RasterCamera {
  return {
    x: camera.x - deltaScreenX / camera.zoom,
    y: camera.y - deltaScreenY / camera.zoom,
    zoom: camera.zoom,
  };
}

/** Convierte un punto de pantalla a coordenadas del documento. */
export function screenToDocument(
  camera: RasterCamera,
  point: RasterPoint,
): RasterPoint {
  return {
    x: camera.x + point.x / camera.zoom,
    y: camera.y + point.y / camera.zoom,
  };
}

/** Convierte un punto del documento a coordenadas de pantalla. */
export function documentToScreen(
  camera: RasterCamera,
  point: RasterPoint,
): RasterPoint {
  return {
    x: (point.x - camera.x) * camera.zoom,
    y: (point.y - camera.y) * camera.zoom,
  };
}

/** Zoom manteniendo fijo un ancla de pantalla (rueda o teclado). */
export function zoomCameraAt(
  camera: RasterCamera,
  factor: number,
  anchor: RasterPoint,
): RasterCamera {
  const nextZoom = clampZoom(camera.zoom * factor);
  const documentAnchor = screenToDocument(camera, anchor);

  return {
    x: documentAnchor.x - anchor.x / nextZoom,
    y: documentAnchor.y - anchor.y / nextZoom,
    zoom: nextZoom,
  };
}

/** Rectángulo del documento visible con la cámara actual. */
export function visibleDocumentRect(
  camera: RasterCamera,
  viewport: RasterViewport,
): RasterRect {
  return {
    x: camera.x,
    y: camera.y,
    width: viewport.width / camera.zoom,
    height: viewport.height / camera.zoom,
  };
}

/** Convierte un rectángulo de pantalla a coordenadas del documento. */
export function screenRectToDocument(
  camera: RasterCamera,
  rect: RasterRect,
): RasterRect {
  return {
    x: camera.x + rect.x / camera.zoom,
    y: camera.y + rect.y / camera.zoom,
    width: rect.width / camera.zoom,
    height: rect.height / camera.zoom,
  };
}
