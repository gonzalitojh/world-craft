/**
 * Cámara del editor raster v4 (#190, rebanada 172A).
 *
 * Módulo puro: no toca el DOM, WebGL ni React. La cámara se define en
 * coordenadas del documento (píxeles, origen arriba a la izquierda) y una
 * escala donde `1` significa que un píxel del documento ocupa un píxel CSS.
 *
 * Reglas:
 * - La escala nunca baja del encuadre completo (no se puede alejar más allá de
 *   ver todo el papel) ni supera `RASTER_MAX_SCALE` (800 %).
 * - El lienzo nunca descubre huecos fuera del papel cuando está ampliado: el
 *   centro queda acotado a los bordes del documento.
 * - `zoomAt` conserva el punto del documento bajo el puntero, que es lo que
 *   espera la rueda del ratón.
 */

/** Cámara del lienzo raster: centro en píxeles del documento y escala. */
export interface RasterCamera {
  readonly centerX: number;
  readonly centerY: number;
  readonly scale: number;
}

/** Tamaño visible del lienzo en píxeles CSS. */
export interface RasterViewport {
  readonly width: number;
  readonly height: number;
}

/** Tamaño del papel del documento v4. */
export interface RasterDocumentSize {
  readonly width: number;
  readonly height: number;
}

/** Punto en píxeles del documento. */
export interface RasterPoint {
  readonly x: number;
  readonly y: number;
}

/** Rectángulo del papel en píxeles CSS de la superficie. */
export interface RasterPaperRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Margen del encuadre inicial, en píxeles CSS. */
export const RASTER_FIT_PADDING = 24;

/** Escala mínima absoluta del contrato (10 %). */
export const RASTER_MIN_SCALE = 0.1;

/** Escala máxima del contrato (800 %). */
export const RASTER_MAX_SCALE = 8;

/** Paso de los botones de zoom (×1,2). */
export const RASTER_ZOOM_STEP = 1.2;

/** Paso de la rueda por evento (×1,1). */
export const RASTER_WHEEL_STEP = 1.1;

/** Celda menor de la rejilla de referencia, en píxeles del documento. */
export const RASTER_GRID_MINOR = 64;

/** Línea mayor de la rejilla de referencia, en píxeles del documento. */
export const RASTER_GRID_MAJOR = 256;

/** Separación mínima en pantalla para pintar las líneas menores. */
export const RASTER_GRID_MIN_SCREEN_GAP = 6;

function positiveOrZero(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Escala del encuadre completo con el margen indicado.
 *
 * Nunca supera el 100 % (un encuadre no debe ampliar por encima del tamaño
 * real) y respeta el mínimo del contrato para viewports diminutos.
 */
export function fitScale(
  document: RasterDocumentSize,
  viewport: RasterViewport,
  padding: number = RASTER_FIT_PADDING,
): number {
  const width = positiveOrZero(document.width);
  const height = positiveOrZero(document.height);
  const viewWidth = positiveOrZero(viewport.width);
  const viewHeight = positiveOrZero(viewport.height);

  if (width === 0 || height === 0 || viewWidth === 0 || viewHeight === 0) {
    return RASTER_MIN_SCALE;
  }

  const safePadding = Math.max(0, padding);
  const availableWidth = Math.max(1, viewWidth - safePadding * 2);
  const availableHeight = Math.max(1, viewHeight - safePadding * 2);
  const raw = Math.min(availableWidth / width, availableHeight / height);

  return Math.max(RASTER_MIN_SCALE, Math.min(1, raw));
}

/**
 * Escala mínima efectiva: el encuadre completo, pero sin impedir el 100 %
 * cuando el viewport es tan grande que el encuadre superaría ese valor.
 */
export function minimumScale(
  document: RasterDocumentSize,
  viewport: RasterViewport,
  padding: number = RASTER_FIT_PADDING,
): number {
  return Math.min(1, fitScale(document, viewport, padding));
}

/** Acota una escala entre el encuadre y el máximo del contrato. */
export function clampScale(
  scale: number,
  document: RasterDocumentSize,
  viewport: RasterViewport,
  padding: number = RASTER_FIT_PADDING,
): number {
  const safeScale = Number.isFinite(scale) ? scale : 1;

  return Math.min(
    RASTER_MAX_SCALE,
    Math.max(minimumScale(document, viewport, padding), safeScale),
  );
}

/**
 * Acota el centro para que el viewport no salga del papel.
 *
 * Si el papel cabe entero en el viewport, el centro queda fijo en el centro del
 * documento. Si está ampliado, el centro solo puede recorrer el margen que deja
 * el viewport dentro del papel.
 */
export function clampCenter(
  center: RasterPoint,
  scale: number,
  document: RasterDocumentSize,
  viewport: RasterViewport,
): RasterPoint {
  const halfViewWidth = viewport.width / 2;
  const halfViewHeight = viewport.height / 2;
  const paperWidth = document.width * scale;
  const paperHeight = document.height * scale;

  const centerX =
    paperWidth <= viewport.width
      ? document.width / 2
      : Math.min(
          document.width - halfViewWidth / scale,
          Math.max(halfViewWidth / scale, center.x),
        );
  const centerY =
    paperHeight <= viewport.height
      ? document.height / 2
      : Math.min(
          document.height - halfViewHeight / scale,
          Math.max(halfViewHeight / scale, center.y),
        );

  return { x: centerX, y: centerY };
}

/** Aplica escala y límites de centro a una cámara. */
export function clampCamera(
  camera: RasterCamera,
  document: RasterDocumentSize,
  viewport: RasterViewport,
  padding: number = RASTER_FIT_PADDING,
): RasterCamera {
  const scale = clampScale(camera.scale, document, viewport, padding);
  const center = clampCenter(
    { x: camera.centerX, y: camera.centerY },
    scale,
    document,
    viewport,
  );

  return { centerX: center.x, centerY: center.y, scale };
}

/** Encuadre inicial: papel centrado con margen y sin superar el 100 %. */
export function fitCamera(
  document: RasterDocumentSize,
  viewport: RasterViewport,
  padding: number = RASTER_FIT_PADDING,
): RasterCamera {
  return clampCamera(
    {
      centerX: document.width / 2,
      centerY: document.height / 2,
      scale: fitScale(document, viewport, padding),
    },
    document,
    viewport,
    padding,
  );
}

/**
 * Zoom hacia un punto de anclaje de la superficie.
 *
 * `anchor` está en píxeles CSS respecto a la esquina superior izquierda del
 * viewport. El punto del documento bajo el ancla no se mueve.
 */
export function zoomAt(
  camera: RasterCamera,
  document: RasterDocumentSize,
  viewport: RasterViewport,
  anchor: RasterPoint,
  factor: number,
  padding: number = RASTER_FIT_PADDING,
): RasterCamera {
  const nextScale = clampScale(
    camera.scale * factor,
    document,
    viewport,
    padding,
  );
  const anchorOffsetX = anchor.x - viewport.width / 2;
  const anchorOffsetY = anchor.y - viewport.height / 2;
  const documentX = camera.centerX + anchorOffsetX / camera.scale;
  const documentY = camera.centerY + anchorOffsetY / camera.scale;

  return clampCamera(
    {
      centerX: documentX - anchorOffsetX / nextScale,
      centerY: documentY - anchorOffsetY / nextScale,
      scale: nextScale,
    },
    document,
    viewport,
    padding,
  );
}

/**
 * Desplaza la vista por un delta de puntero.
 *
 * Un arrastre hacia la derecha del puntero mueve el papel hacia la derecha, es
 * decir, el centro de la cámara se desplaza en sentido contrario.
 */
export function panBy(
  camera: RasterCamera,
  document: RasterDocumentSize,
  viewport: RasterViewport,
  deltaX: number,
  deltaY: number,
  padding: number = RASTER_FIT_PADDING,
): RasterCamera {
  return clampCamera(
    {
      centerX: camera.centerX - deltaX / camera.scale,
      centerY: camera.centerY - deltaY / camera.scale,
      scale: camera.scale,
    },
    document,
    viewport,
    padding,
  );
}

/** Vista al 100 %: un píxel del documento ocupa un píxel CSS. */
export function actualSize(
  document: RasterDocumentSize,
  viewport: RasterViewport,
  padding: number = RASTER_FIT_PADDING,
): RasterCamera {
  return clampCamera(
    {
      centerX: document.width / 2,
      centerY: document.height / 2,
      scale: 1,
    },
    document,
    viewport,
    padding,
  );
}

/**
 * Reacciona a un cambio de tamaño del lienzo conservando el centro y la escala
 * y reaplicando los límites del nuevo viewport.
 */
export function resizeCamera(
  camera: RasterCamera,
  document: RasterDocumentSize,
  viewport: RasterViewport,
  padding: number = RASTER_FIT_PADDING,
): RasterCamera {
  return clampCamera(camera, document, viewport, padding);
}

/** Posición del papel en píxeles CSS de la superficie. */
export function paperRect(
  camera: RasterCamera,
  viewport: RasterViewport,
  document: RasterDocumentSize,
): RasterPaperRect {
  return {
    left: viewport.width / 2 - camera.centerX * camera.scale,
    top: viewport.height / 2 - camera.centerY * camera.scale,
    width: document.width * camera.scale,
    height: document.height * camera.scale,
  };
}

/** Convierte un punto del documento a píxeles CSS de la superficie. */
export function documentToScreen(
  camera: RasterCamera,
  viewport: RasterViewport,
  point: RasterPoint,
): RasterPoint {
  return {
    x: viewport.width / 2 + (point.x - camera.centerX) * camera.scale,
    y: viewport.height / 2 + (point.y - camera.centerY) * camera.scale,
  };
}

/** Convierte un punto CSS de la superficie a coordenadas del documento. */
export function screenToDocument(
  camera: RasterCamera,
  viewport: RasterViewport,
  point: RasterPoint,
): RasterPoint {
  return {
    x: camera.centerX + (point.x - viewport.width / 2) / camera.scale,
    y: camera.centerY + (point.y - viewport.height / 2) / camera.scale,
  };
}

/** Zoom del encuadre expresado en porcentaje redondeado. */
export function zoomPercent(camera: RasterCamera): number {
  return Math.round(camera.scale * 100);
}
