/**
 * Multiselección y desplazamiento en lote del editor de mapas (#155).
 *
 * Marquesina por bbox proyectado, conversión de un delta de píxeles a grados y
 * desplazamiento inmutable de varias features. La selección es de una sola capa
 * y de sesión; este módulo no la persiste.
 */
import type {
  MapDocument,
  MapFeature,
  MapGeometry,
  MapPosition,
} from '../../../shared/maps/document';
import { offsetGeometry, type MapScreenPoint } from './geometry';
import { unprojectFromViewport, type MapViewport } from './projection';

/** Rectángulo de marquesina en píxeles; las esquinas pueden venir invertidas. */
export interface MapScreenRect {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

interface ScreenBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

function isFinitePoint(point: MapScreenPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function projectedBounds(
  geometry: MapGeometry,
  project: (position: MapPosition) => MapScreenPoint,
): ScreenBounds | null {
  const positions: readonly MapPosition[] =
    geometry.type === 'Point'
      ? [geometry.coordinates]
      : geometry.type === 'LineString'
        ? geometry.coordinates
        : geometry.coordinates.flat();
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const position of positions) {
    const point = project(position);

    if (!isFinitePoint(point)) {
      return null;
    }

    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }

  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

function normalizeRect(rectPx: MapScreenRect): ScreenBounds | null {
  const values = [rectPx.x1, rectPx.y1, rectPx.x2, rectPx.y2];

  if (values.some((value) => !Number.isFinite(value))) {
    return null;
  }

  return {
    minX: Math.min(rectPx.x1, rectPx.x2),
    minY: Math.min(rectPx.y1, rectPx.y2),
    maxX: Math.max(rectPx.x1, rectPx.x2),
    maxY: Math.max(rectPx.y1, rectPx.y2),
  };
}

/**
 * Features de una capa cuyo bbox proyectado interseca la marquesina.
 *
 * Devuelve los IDs en el orden del documento. Una capa oculta o inexistente no
 * devuelve nada.
 */
export function featuresInBox(
  document: MapDocument,
  layerId: string,
  rectPx: MapScreenRect,
  project: (position: MapPosition) => MapScreenPoint,
): readonly string[] {
  const layer = document.layers.find((entry) => entry.id === layerId);

  if (layer === undefined || !layer.visible) {
    return [];
  }

  const rect = normalizeRect(rectPx);

  if (rect === null) {
    return [];
  }

  const ids: string[] = [];

  for (const feature of document.features) {
    if (feature.layerId !== layerId) {
      continue;
    }

    const bounds = projectedBounds(feature.geometry, project);

    if (bounds === null) {
      continue;
    }

    const disjoint =
      bounds.maxX < rect.minX ||
      bounds.minX > rect.maxX ||
      bounds.maxY < rect.minY ||
      bounds.minY > rect.maxY;

    if (!disjoint) {
      ids.push(feature.id);
    }
  }

  return ids;
}

/**
 * Convierte un delta de píxeles en un delta geográfico.
 *
 * Se mide en el centro del viewport, de modo que el desplazamiento es el mismo
 * que vería el usuario en ese punto.
 */
export function pixelDeltaToDegrees(
  viewport: MapViewport,
  dxPx: number,
  dyPx: number,
): readonly [number, number] {
  if (
    !Number.isFinite(dxPx) ||
    !Number.isFinite(dyPx) ||
    !Number.isFinite(viewport.zoom) ||
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return [0, 0];
  }

  const center: MapScreenPoint = {
    x: viewport.width / 2,
    y: viewport.height / 2,
  };
  const origin = unprojectFromViewport(center, viewport);
  const moved = unprojectFromViewport(
    { x: center.x + dxPx, y: center.y + dyPx },
    viewport,
  );

  return [moved[0] - origin[0], moved[1] - origin[1]];
}

/**
 * Desplaza en lote las features indicadas por un delta de píxeles.
 *
 * Las capas bloqueadas no se mueven. Si ninguna feature cambia, devuelve el
 * mismo documento para que el historial no cree pasos vacíos.
 */
export function moveFeaturesByPixelDelta(
  document: MapDocument,
  featureIds: readonly string[],
  deltaPx: MapScreenPoint,
  viewport: MapViewport,
): MapDocument {
  const ids = new Set(featureIds);
  const lockedLayers = new Set(
    document.layers.filter((layer) => layer.locked).map((layer) => layer.id),
  );
  const [deltaLongitude, deltaLatitude] = pixelDeltaToDegrees(
    viewport,
    deltaPx.x,
    deltaPx.y,
  );

  if (deltaLongitude === 0 && deltaLatitude === 0) {
    return document;
  }

  let changed = false;
  const features: MapFeature[] = document.features.map((feature) => {
    if (!ids.has(feature.id) || lockedLayers.has(feature.layerId)) {
      return feature;
    }

    changed = true;

    return {
      ...feature,
      geometry: offsetGeometry(feature.geometry, [
        deltaLongitude,
        deltaLatitude,
      ]),
    };
  });

  return changed ? { ...document, features } : document;
}

/**
 * Añade o quita una feature de la selección múltiple.
 *
 * La última añadida es la primaria.
 */
export function selectionAfterToggle(
  currentIds: readonly string[],
  featureId: string,
): readonly string[] {
  const ids = [...currentIds];
  const index = ids.indexOf(featureId);

  if (index >= 0) {
    ids.splice(index, 1);
  } else {
    ids.push(featureId);
  }

  return ids;
}

/** Feature primaria de la selección (la última añadida) o `null`. */
export function primarySelection(currentIds: readonly string[]): string | null {
  return currentIds[currentIds.length - 1] ?? null;
}

function representativePosition(
  geometry: MapGeometry | null | undefined,
): MapPosition | null {
  if (geometry === null || geometry === undefined) {
    return null;
  }

  if (geometry.type === 'Point') {
    return geometry.coordinates;
  }

  if (geometry.type === 'LineString') {
    return geometry.coordinates[0] ?? null;
  }

  return geometry.coordinates[0]?.[0] ?? null;
}

/**
 * Delta geográfico entre la geometría primaria antes y después de moverla.
 *
 * Usa el primer vértice como referencia: es suficiente para arrastrar el resto
 * de la selección con el mismo desplazamiento. Devuelve `null` si alguna
 * geometría no tiene coordenadas válidas.
 */
export function featureGeometryOffsetDelta(
  before: MapGeometry | null | undefined,
  after: MapGeometry | null | undefined,
): readonly [number, number] | null {
  const start = representativePosition(before);
  const end = representativePosition(after);

  if (start === null || end === null) {
    return null;
  }

  const deltaLongitude = end[0] - start[0];
  const deltaLatitude = end[1] - start[1];

  if (!Number.isFinite(deltaLongitude) || !Number.isFinite(deltaLatitude)) {
    return null;
  }

  return [deltaLongitude, deltaLatitude];
}
