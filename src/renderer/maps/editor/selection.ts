/**
 * Selección y reglas de edición del editor de mapas (#154).
 *
 * Módulo puro: decide qué feature se puede editar, cuál queda debajo del puntero
 * y qué selección tiene sentido tras borrar. No conoce React ni MapLibre.
 */
import type {
  MapDocument,
  MapFeature,
  MapGeometry,
  MapLayerKind,
  MapPosition,
} from '../../../shared/maps/document';
import {
  hasMapGeometryHoles,
  hitTest,
  isReadOnlyGeometry,
  MAP_HIT_TOLERANCE_PX,
  projectMapGeometry,
  type MapHitTestCandidate,
  type MapScreenPoint,
} from './geometry';

/** Selección normalizada de una feature. */
export interface MapFeatureSelection {
  readonly featureId: string;
  readonly layerId: string;
  readonly layerName: string;
  readonly layerKind: MapLayerKind;
  readonly geometry: MapGeometry;
  readonly geometryKind: MapGeometry['type'];
  /** La capa está oculta: no se pinta ni se puede seleccionar. */
  readonly visible: boolean;
  /** La capa está bloqueada: se consulta, pero no se edita. */
  readonly locked: boolean;
  /**
   * La selección no admite edición de geometría: capa bloqueada o polígono con
   * agujeros. Borrar, duplicar y etiquetar siguen disponibles.
   */
  readonly readOnly: boolean;
  /** La geometría declara agujeros (polígono de solo lectura para vértices). */
  readonly hasHoles: boolean;
}

/** Motivo por el que un borrador deja de ser válido. */
export type MapDraftUnavailableReason = 'missing' | 'hidden' | 'locked';

/** Resultado de comprobar la disponibilidad del borrador. */
export type MapDraftAvailability =
  | { readonly cancel: false; readonly reason: null }
  | {
      readonly cancel: true;
      readonly reason: MapDraftUnavailableReason;
    };

function findFeature(
  document: MapDocument,
  featureId: string,
): MapFeature | undefined {
  return document.features.find((feature) => feature.id === featureId);
}

/**
 * Indica si una feature existe, su capa está visible y desbloqueada y su
 * geometría no es de solo lectura (agujeros).
 */
export function canEditFeature(
  document: MapDocument,
  featureId: string,
): boolean {
  const feature = findFeature(document, featureId);

  if (feature === undefined) {
    return false;
  }

  const layer = document.layers.find((entry) => entry.id === feature.layerId);

  return (
    layer !== undefined &&
    layer.visible &&
    !layer.locked &&
    !isReadOnlyGeometry(feature.geometry)
  );
}

/** Indica si una selección permite editar la geometría. */
export function isSelectionEditable(selection: MapFeatureSelection): boolean {
  return selection.visible && !selection.readOnly;
}

/**
 * Normaliza la selección de una feature con los datos de su capa.
 *
 * Devuelve `null` si la feature o su capa ya no existen.
 */
export function selectionForFeature(
  document: MapDocument,
  featureId: string,
): MapFeatureSelection | null {
  const feature = findFeature(document, featureId);

  if (feature === undefined) {
    return null;
  }

  const layer = document.layers.find((entry) => entry.id === feature.layerId);

  if (layer === undefined) {
    return null;
  }

  const hasHoles = hasMapGeometryHoles(feature.geometry);

  return {
    featureId: feature.id,
    layerId: layer.id,
    layerName: layer.name,
    layerKind: layer.kind,
    geometry: feature.geometry,
    geometryKind: feature.geometry.type,
    visible: layer.visible,
    locked: layer.locked,
    readOnly: layer.locked || hasHoles,
    hasHoles,
  };
}

/**
 * Selecciones normalizadas de varias features, en el orden pedido.
 *
 * Descarta los IDs que ya no existen o cuya capa desapareció; una capa
 * bloqueada o una geometría con agujeros se devuelve igualmente, marcada como
 * `readOnly`.
 */
export function selectionsForFeatures(
  document: MapDocument,
  featureIds: readonly string[],
): readonly MapFeatureSelection[] {
  const selections: MapFeatureSelection[] = [];

  for (const featureId of featureIds) {
    const selection = selectionForFeature(document, featureId);

    if (selection !== null) {
      selections.push(selection);
    }
  }

  return selections;
}

/** Opciones de la selección por pantalla. */
export interface MapTopmostFeatureOptions {
  readonly tolerancePx?: number | undefined;
  /** Feature que se está editando y no debe seleccionarse a sí misma. */
  readonly excludeFeatureId?: string | undefined;
}

/**
 * Selecciona la feature superior bajo un punto de pantalla.
 *
 * Solo entran las capas visibles. Las bloqueadas sí se pueden seleccionar para
 * consultarlas; el bloqueo solo impide editarlas. La proyección se inyecta para
 * mantener el módulo libre de MapLibre.
 */
export function topmostFeatureAt(
  document: MapDocument,
  point: MapScreenPoint,
  project: (position: MapPosition) => MapScreenPoint,
  options: MapTopmostFeatureOptions = {},
): MapFeatureSelection | null {
  const candidates: MapHitTestCandidate[] = [];
  const layerIndexById = new Map(
    document.layers.map((layer, index) => [layer.id, index]),
  );

  for (const [featureIndex, feature] of document.features.entries()) {
    const layerIndex = layerIndexById.get(feature.layerId);

    if (layerIndex === undefined) {
      continue;
    }

    const layer = document.layers[layerIndex];

    if (layer === undefined || !layer.visible) {
      continue;
    }

    if (feature.id === options.excludeFeatureId) {
      continue;
    }

    candidates.push({
      featureId: feature.id,
      layerId: layer.id,
      layerIndex,
      featureIndex,
      geometry: projectMapGeometry(feature.geometry, project),
    });
  }

  const hit = hitTest(candidates, point, {
    tolerancePx: options.tolerancePx ?? MAP_HIT_TOLERANCE_PX,
  });

  return hit === null ? null : selectionForFeature(document, hit.featureId);
}

/**
 * Selección siguiente tras borrar una feature.
 *
 * Prefiere la siguiente feature de la misma capa, después la anterior y, si no
 * queda ninguna, la feature visible más cercana del documento. Devuelve `null`
 * si no queda nada seleccionable.
 */
export function nextSelectionAfterDelete(
  document: MapDocument,
  deletedFeatureId: string,
): string | null {
  const deletedIndex = document.features.findIndex(
    (feature) => feature.id === deletedFeatureId,
  );
  const deleted = document.features[deletedIndex];

  if (deleted === undefined) {
    return null;
  }

  const visibleLayers = new Set(
    document.layers.filter((layer) => layer.visible).map((layer) => layer.id),
  );
  const isSelectable = (feature: MapFeature): boolean =>
    visibleLayers.has(feature.layerId);
  const after = document.features.slice(deletedIndex + 1);
  const before = document.features.slice(0, deletedIndex).reverse();
  const sameLayerAfter = after.find(
    (feature) => feature.layerId === deleted.layerId && isSelectable(feature),
  );

  if (sameLayerAfter !== undefined) {
    return sameLayerAfter.id;
  }

  const sameLayerBefore = before.find(
    (feature) => feature.layerId === deleted.layerId && isSelectable(feature),
  );

  if (sameLayerBefore !== undefined) {
    return sameLayerBefore.id;
  }

  return after.find(isSelectable)?.id ?? before.find(isSelectable)?.id ?? null;
}

/**
 * Decide si un borrador debe cancelarse porque su capa ya no sirve.
 *
 * Se usa antes de ocultar, bloquear, renombrar o eliminar una capa y antes de
 * abrir un diálogo: un borrador nunca queda huérfano.
 */
export function cancelDraftIfLayerUnavailable(
  document: MapDocument,
  draftLayerId: string | null,
): MapDraftAvailability {
  if (draftLayerId === null) {
    return { cancel: false, reason: null };
  }

  const layer = document.layers.find((entry) => entry.id === draftLayerId);

  if (layer === undefined) {
    return { cancel: true, reason: 'missing' };
  }

  if (!layer.visible) {
    return { cancel: true, reason: 'hidden' };
  }

  if (layer.locked) {
    return { cancel: true, reason: 'locked' };
  }

  return { cancel: false, reason: null };
}
