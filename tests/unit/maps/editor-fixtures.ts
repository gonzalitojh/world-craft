/**
 * Constructores mínimos para las pruebas puras del editor (#154).
 *
 * No son código de producto: solo evitan repetir documentos válidos en cada
 * archivo de pruebas.
 */
import type {
  MapDocument,
  MapFeature,
  MapFeatureProperties,
  MapGeometry,
  MapLayer,
  MapLayerKind,
} from '@/shared/maps/document';
import {
  createDefaultMapLayerStyle,
  type MapLayerStyleSettings,
} from '@/shared/maps/kinds';

/** Crea una capa v2 válida. */
export function testLayer(
  id: string,
  kind: MapLayerKind,
  overrides: {
    readonly name?: string;
    readonly visible?: boolean;
    readonly locked?: boolean;
    readonly style?: MapLayerStyleSettings;
  } = {},
): MapLayer {
  return {
    id,
    name: overrides.name ?? id,
    kind,
    visible: overrides.visible ?? true,
    locked: overrides.locked ?? false,
    style: overrides.style ?? createDefaultMapLayerStyle(),
  };
}

/** Crea una feature v2 válida. */
export function testFeature(
  id: string,
  layerId: string,
  geometry: MapGeometry,
  properties: MapFeatureProperties = {},
): MapFeature {
  return { id, layerId, geometry, properties };
}

/** Crea un documento v3 válido. */
export function testDocument(
  layers: readonly MapLayer[],
  features: readonly MapFeature[],
): MapDocument {
  return { format: 'world-craft-map', version: 3, layers, features };
}
