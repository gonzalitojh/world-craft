/**
 * Edición por teclado del editor de mapas (#155).
 *
 * Ciclo de elementos de la capa activa, edición de coordenadas de un punto y
 * nudge de la selección. Todo devuelve documentos nuevos o resultados tipados:
 * nunca lanza por datos del usuario y nunca toca una capa bloqueada.
 */
import type { MapDocument, MapPosition } from '../../../shared/maps/document';
import {
  updateFeatureGeometry,
  type MapDocumentOperation,
  type MapFeatureOperation,
} from './document-ops';
import type { MapScreenPoint } from './geometry';
import { moveFeaturesByPixelDelta } from './multiselect';
import type { MapViewport } from './projection';
import type { MapEditorTool } from './shortcuts';

/** Herramienta que añade un punto con `Intro` en el centro del lienzo. */
export const MAP_ENTER_ADDS_POINT_TOOL: MapEditorTool = 'point';

/** Sentido del ciclo `[` / `]`. */
export type MapKeyboardEditDirection = 'next' | 'previous';

/**
 * Siguiente o anterior elemento de la capa activa, de forma cíclica.
 *
 * El orden es el del documento. Sin selección previa empieza por el primero
 * (`next`) o el último (`previous`). Devuelve `null` si la capa no tiene
 * elementos.
 */
export function nextFeatureId(
  document: MapDocument,
  layerId: string,
  currentId: string | null,
  direction: MapKeyboardEditDirection,
): string | null {
  const ids = document.features
    .filter((feature) => feature.layerId === layerId)
    .map((feature) => feature.id);

  if (ids.length === 0) {
    return null;
  }

  const index = currentId === null ? -1 : ids.indexOf(currentId);

  if (index < 0) {
    return direction === 'previous'
      ? (ids[ids.length - 1] ?? null)
      : (ids[0] ?? null);
  }

  const step = direction === 'previous' ? -1 : 1;
  const next = (index + step + ids.length) % ids.length;

  return ids[next] ?? null;
}

/**
 * Sustituye las coordenadas de un punto.
 *
 * Solo admite `Point` en una capa desbloqueada; el resto devuelve un error
 * tipado. Delega en `updateFeatureGeometry`, que normaliza y valida.
 */
export function editPointCoordinatesInDocument(
  document: MapDocument,
  featureId: string,
  position: MapPosition,
): MapFeatureOperation {
  const feature = document.features.find((entry) => entry.id === featureId);

  if (feature === undefined) {
    return { ok: false, error: { code: 'not-found' } };
  }

  if (feature.geometry.type !== 'Point') {
    return { ok: false, error: { code: 'invalid-geometry' } };
  }

  return updateFeatureGeometry(document, featureId, {
    type: 'Point',
    coordinates: position,
  });
}

/**
 * Mueve la selección un delta de píxeles.
 *
 * Reutiliza el desplazamiento en lote (las capas bloqueadas no se mueven). Una
 * selección vacía o con IDs desconocidos devuelve `not-found`.
 */
export function nudgeSelectionInDocument(
  document: MapDocument,
  featureIds: readonly string[],
  deltaPx: MapScreenPoint,
  viewport: MapViewport,
): MapDocumentOperation {
  if (!Array.isArray(featureIds) || featureIds.length === 0) {
    return { ok: false, error: { code: 'not-found' } };
  }

  const existing = new Set(document.features.map((feature) => feature.id));

  if (!featureIds.some((featureId) => existing.has(featureId))) {
    return { ok: false, error: { code: 'not-found' } };
  }

  return {
    ok: true,
    value: {
      document: moveFeaturesByPixelDelta(
        document,
        featureIds,
        deltaPx,
        viewport,
      ),
    },
  };
}

/**
 * Indica si `Intro` puede añadir un punto en el centro del lienzo.
 *
 * Solo con la herramienta Punto activa y el foco en el lienzo (lo decide F4).
 */
export function canAddPointTool(
  tool: MapEditorTool | null | undefined,
): boolean {
  return tool === MAP_ENTER_ADDS_POINT_TOOL;
}
