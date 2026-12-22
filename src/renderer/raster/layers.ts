/**
 * Operaciones puras de capas y escala del editor raster v4 (#191).
 *
 * No tocan React, WebGL ni IPC: reciben un `MapDocumentV4` y devuelven uno
 * nuevo solo si hay un cambio real. Si el dato de usuario no es válido o no
 * modifica nada, devuelven **el mismo documento** para que el autoguardado no
 * programe escrituras inútiles. Nunca lanzan por datos del usuario.
 *
 * El array `layers` del documento está en orden Z de abajo arriba: la última
 * capa se pinta encima. «Subir» mueve la capa hacia el final (más al frente) y
 * «bajar» hacia el principio.
 *
 * Los helpers semánticos (qué capa acepta cada herramienta, dónde sella cada
 * sello y quién es la capa propietaria de una herramienta) salen del catálogo
 * compartido `shared/maps/layer-catalog`: este módulo solo los adapta a la
 * vista raster y nunca repite sus reglas.
 */
import type {
  MapDocumentV4,
  MapV4Layer,
  MapV4LayerId,
  MapV4StampKind,
} from '../../shared/maps/document-v4';
import {
  mapLayerAcceptsTool,
  resolveMapLayerToolOwnerLayerId,
  resolveMapStampLayerId,
  type MapLayerTool,
} from '../../shared/maps/layer-catalog';

/** Dirección de reordenación de una capa. */
export type RasterLayerDirection = 'up' | 'down';

/** Decimales de la opacidad de capa (contrato v4). */
export const RASTER_LAYER_OPACITY_DECIMALS = 3;

/** Decimales de la escala del lienzo (contrato v4). */
export const RASTER_SCALE_DECIMALS = 6;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;

  return rounded === 0 ? 0 : rounded;
}

function updateLayer(
  document: MapDocumentV4,
  layerId: MapV4LayerId,
  update: (layer: MapV4Layer) => MapV4Layer,
): MapDocumentV4 {
  const index = document.layers.findIndex((layer) => layer.id === layerId);
  const current = document.layers[index];

  if (current === undefined) {
    return document;
  }

  const next = update(current);

  if (next === current) {
    return document;
  }

  const layers = [...document.layers];
  layers[index] = next;

  return { ...document, layers };
}

/**
 * Mueve una capa una posición en el orden Z.
 *
 * «Up» la acerca al frente (índice + 1); «down», al fondo (índice - 1). En los
 * extremos, o con una capa desconocida, devuelve el mismo documento.
 */
export function moveRasterLayer(
  document: MapDocumentV4,
  layerId: MapV4LayerId,
  direction: RasterLayerDirection,
): MapDocumentV4 {
  const index = document.layers.findIndex((layer) => layer.id === layerId);
  const target = direction === 'up' ? index + 1 : index - 1;

  if (index < 0 || target < 0 || target >= document.layers.length) {
    return document;
  }

  const layers = [...document.layers];
  const current = layers[index];
  const other = layers[target];

  if (current === undefined || other === undefined) {
    return document;
  }

  layers[index] = other;
  layers[target] = current;

  return { ...document, layers };
}

/** Cambia la visibilidad de una capa. */
export function setRasterLayerVisible(
  document: MapDocumentV4,
  layerId: MapV4LayerId,
  visible: boolean,
): MapDocumentV4 {
  if (typeof visible !== 'boolean') {
    return document;
  }

  return updateLayer(document, layerId, (layer) =>
    layer.visible === visible ? layer : { ...layer, visible },
  );
}

/** Cambia el bloqueo de una capa. */
export function setRasterLayerLocked(
  document: MapDocumentV4,
  layerId: MapV4LayerId,
  locked: boolean,
): MapDocumentV4 {
  if (typeof locked !== 'boolean') {
    return document;
  }

  return updateLayer(document, layerId, (layer) =>
    layer.locked === locked ? layer : { ...layer, locked },
  );
}

/** Cambia la opacidad (0–1) redondeada a tres decimales. */
export function setRasterLayerOpacity(
  document: MapDocumentV4,
  layerId: MapV4LayerId,
  opacity: number,
): MapDocumentV4 {
  if (!Number.isFinite(opacity)) {
    return document;
  }

  const value = roundTo(
    Math.min(1, Math.max(0, opacity)),
    RASTER_LAYER_OPACITY_DECIMALS,
  );

  return updateLayer(document, layerId, (layer) =>
    layer.opacity === value ? layer : { ...layer, opacity: value },
  );
}

/**
 * Normaliza y valida la escala del lienzo.
 *
 * Devuelve el valor redondeado a seis decimales solo si es finito, positivo y
 * sigue siendo positivo después del redondeo; en cualquier otro caso devuelve
 * `null`. Es la misma regla que aplica el esquema v4 y evita guardar escalas
 * que el documento rechazaría (por ejemplo `1e-9`, que redondea a cero).
 */
export function normalizeRasterScale(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }

  const rounded = roundTo(value, RASTER_SCALE_DECIMALS);

  if (!Number.isFinite(rounded) || rounded <= 0) {
    return null;
  }

  return rounded;
}

/**
 * Cambia la escala del lienzo (`metersPerPixel`).
 *
 * Exige un número que `normalizeRasterScale` acepte; cualquier otro valor deja
 * el documento intacto.
 */
export function setRasterMetersPerPixel(
  document: MapDocumentV4,
  metersPerPixel: number,
): MapDocumentV4 {
  const value = normalizeRasterScale(metersPerPixel);

  if (value === null || document.canvas.metersPerPixel === value) {
    return document;
  }

  return {
    ...document,
    canvas: { ...document.canvas, metersPerPixel: value },
  };
}

/**
 * Lista las capas del documento en su orden de pintado real (abajo→arriba).
 *
 * El array `layers` del documento ya está en orden Z, así que se devuelve tal
 * cual, sin copiarlo ni mutarlo.
 */
export function listRasterLayersBottomToTop(
  document: MapDocumentV4,
): readonly MapV4Layer[] {
  return document.layers;
}

/**
 * Lista las capas del documento de arriba abajo (frente→fondo).
 *
 * Es una copia invertida pensada para paneles y listas de la interfaz; el
 * documento no se toca.
 */
export function listRasterLayersFrontToBack(
  document: MapDocumentV4,
): readonly MapV4Layer[] {
  return [...document.layers].reverse();
}

/**
 * Posición Z real de una capa en el documento (0 = fondo).
 *
 * Devuelve `null` si la capa no forma parte de la pila del documento.
 */
export function getRasterLayerZIndex(
  document: MapDocumentV4,
  layerId: MapV4LayerId,
): number | null {
  const index = document.layers.findIndex((layer) => layer.id === layerId);

  return index < 0 ? null : index;
}

/**
 * Indica si una herramienta puede crear operaciones en una capa.
 *
 * Delega en el catálogo compartido; la vista raster no repite sus reglas.
 */
export function rasterLayerAcceptsTool(
  layerId: MapV4LayerId,
  tool: MapLayerTool,
): boolean {
  return mapLayerAcceptsTool(layerId, tool);
}

/**
 * Capa propietaria de un sello procedural.
 *
 * Delega en el catálogo: bosque → vegetación y montaña → relieve.
 */
export function resolveRasterStampLayerId(
  kind: MapV4StampKind,
): MapV4LayerId {
  return resolveMapStampLayerId(kind);
}

/**
 * Capa propietaria única de una herramienta de pintado.
 *
 * Delega en el catálogo: `null` cuando pinta en varias capas, como el pincel,
 * que pinta en terreno y agua.
 */
export function resolveRasterToolOwnerLayerId(
  tool: MapLayerTool,
): MapV4LayerId | null {
  return resolveMapLayerToolOwnerLayerId(tool);
}
