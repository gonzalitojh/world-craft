/**
 * Geometría pura del documento v4: rectángulos y bboxes derivados.
 *
 * Ninguna operación guarda su `bbox` en el documento: se calcula aquí a partir
 * de los puntos, el tamaño, la rotación y el rol. El índice espacial, el
 * deshacer por rectángulo sucio y la exportación comparten estas funciones en
 * la misma build; el resultado puede variar en el último bit entre motores
 * JavaScript por `Math.hypot`/`Math.sqrt`, por eso los contrastes usan
 * tolerancia 1e-9.
 *
 * Módulo puro: no importa Electron, Node, Canvas ni WebGL.
 */
import type {
  MapV4BrushOperation,
  MapV4LabelOperation,
  MapV4Operation,
  MapV4PathOperation,
  MapV4Point,
  MapV4StampOperation,
} from './document-v4';

/** Rectángulo alineado a los ejes en coordenadas del documento. */
export interface MapV4Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Ancho medio de glifo respecto al tamaño de fuente en las etiquetas. */
export const MAP_V4_LABEL_GLYPH_WIDTH_FACTOR = 0.58;

/** Alto de línea respecto al tamaño de fuente en las etiquetas. */
export const MAP_V4_LABEL_LINE_HEIGHT_FACTOR = 1.32;

/** Proporción de un icono respecto a su tamaño de fuente. */
export const MAP_V4_LABEL_ICON_SIZE_FACTOR = 1.1;

/** Margen del halo respecto al tamaño de fuente de la anotación. */
export const MAP_V4_LABEL_HALO_PADDING_FACTOR = 0.12;

/**
 * Límite de inglete de los caminos.
 *
 * Un vértice agudo puede extenderse hasta `miterLimit * width / 2`; el bbox
 * usa ese margen para que el repintado por región no deje costuras.
 */
export const MAP_V4_PATH_MITER_LIMIT = 4;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.min(1, Math.max(0, value));
}

function safePadding(padding: number): number {
  return Number.isFinite(padding) ? Math.max(0, padding) : 0;
}

/** Bbox de una lista de puntos; `null` si está vacía. */
export function pointsBoundsV4(
  points: readonly MapV4Point[],
): MapV4Rect | null {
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
export function expandBoundsV4(rect: MapV4Rect, padding: number): MapV4Rect {
  const safe = safePadding(padding);

  return {
    x: rect.x - safe,
    y: rect.y - safe,
    width: rect.width + safe * 2,
    height: rect.height + safe * 2,
  };
}

/** Unión de dos rectángulos; acepta `null` como conjunto vacío. */
export function unionBoundsV4(
  a: MapV4Rect | null,
  b: MapV4Rect | null,
): MapV4Rect | null {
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

/** Rota un punto alrededor de un centro. */
export function rotatePointV4(
  point: MapV4Point,
  center: MapV4Point,
  radians: number,
): MapV4Point {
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
export function rotatedSquareBoundsV4(
  centerX: number,
  centerY: number,
  size: number,
  rotation: number,
): MapV4Rect {
  const half = size / 2;
  const center = { x: centerX, y: centerY };
  const corners: readonly MapV4Point[] = [
    { x: centerX - half, y: centerY - half },
    { x: centerX + half, y: centerY - half },
    { x: centerX + half, y: centerY + half },
    { x: centerX - half, y: centerY + half },
  ].map((corner) => rotatePointV4(corner, center, rotation));
  const bounds = pointsBoundsV4(corners);

  return bounds ?? { x: centerX, y: centerY, width: 0, height: 0 };
}

/** Caja estimada de una etiqueta centrada en su ancla. */
function labelBoundsV4(operation: MapV4LabelOperation): MapV4Rect {
  const glyphFactor =
    operation.role === 'icon' ? 1 : MAP_V4_LABEL_GLYPH_WIDTH_FACTOR;
  const width = Math.max(
    operation.size,
    operation.text.length * operation.size * glyphFactor,
  );
  const height =
    operation.size *
    (operation.role === 'icon'
      ? MAP_V4_LABEL_ICON_SIZE_FACTOR
      : MAP_V4_LABEL_LINE_HEIGHT_FACTOR);

  return {
    x: operation.x - width / 2,
    y: operation.y - height / 2,
    width,
    height,
  };
}

function brushBoundsV4(operation: MapV4BrushOperation): MapV4Rect {
  const points = pointsBoundsV4(operation.points);

  if (points === null) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const radius = Math.max(0.5, operation.size / 2);
  const roughness = clampUnit(operation.roughness);

  // Cubre el jitter del centro (0,4·r·rugosidad) y el radio máximo
  // (1,25·r) con margen para el antialias.
  return expandBoundsV4(points, radius * (1 + roughness * 0.75) + 2);
}

function stampBoundsV4(operation: MapV4StampOperation): MapV4Rect {
  return expandBoundsV4(
    rotatedSquareBoundsV4(
      operation.x,
      operation.y,
      operation.size,
      operation.rotation,
    ),
    1,
  );
}

function pathBoundsV4(operation: MapV4PathOperation): MapV4Rect {
  const points = pointsBoundsV4(operation.points);

  if (points === null) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  return expandBoundsV4(
    points,
    (operation.width / 2) * MAP_V4_PATH_MITER_LIMIT + 1,
  );
}

/**
 * Bbox derivado en memoria de una operación; nunca se serializa.
 *
 * - `brush`: puntos más el radio del pincel y el margen de rugosidad.
 * - `stamp`: cuadrado rotado más 1 px de antialias.
 * - `path`: puntos más `width / 2` por el límite de inglete y 1 px.
 * - `label`: caja aproximada por tamaño, longitud y rol, más el halo si lo
 *   lleva y 1 px de antialias.
 */
export function operationBoundsV4(operation: MapV4Operation): MapV4Rect {
  switch (operation.kind) {
    case 'brush':
      return brushBoundsV4(operation);
    case 'stamp':
      return stampBoundsV4(operation);
    case 'path':
      return pathBoundsV4(operation);
    case 'label': {
      const box = labelBoundsV4(operation);
      const haloPadding =
        operation.halo === null
          ? 0
          : Math.max(1, operation.size * MAP_V4_LABEL_HALO_PADDING_FACTOR);

      return expandBoundsV4(box, haloPadding + 1);
    }
    default: {
      const exhaustive: never = operation;
      throw new Error(`Operación desconocida: ${String(exhaustive)}`);
    }
  }
}

/** Bbox de una lista de operaciones; `null` si está vacía. */
export function operationsBoundsV4(
  operations: readonly MapV4Operation[],
): MapV4Rect | null {
  let result: MapV4Rect | null = null;

  for (const operation of operations) {
    result = unionBoundsV4(result, operationBoundsV4(operation));
  }

  return result;
}
