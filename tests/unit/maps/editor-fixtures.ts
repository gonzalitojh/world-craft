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

/** Crea un documento v2 válido. */
export function testDocument(
  layers: readonly MapLayer[],
  features: readonly MapFeature[],
): MapDocument {
  return { format: 'world-craft-map', version: 2, layers, features };
}

/** Documento de trabajo con una capa por familia y una feature cada una. */
export function sampleDocument(): MapDocument {
  return testDocument(
    [
      testLayer('regions', 'region'),
      testLayer('paths', 'path'),
      testLayer('places', 'point'),
    ],
    [
      testFeature('region-1', 'regions', {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 0],
          ],
        ],
      }),
      testFeature('path-1', 'paths', {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [2, 2],
        ],
      }),
      testFeature('place-1', 'places', {
        type: 'Point',
        coordinates: [1, 1],
      }),
    ],
  );
}

/** Anillo cuadrado cerrado de lado `size` con esquina en `origin`. */
export function squareRing(
  size = 2,
  origin: readonly [number, number] = [0, 0],
): readonly (readonly [number, number])[] {
  const [x, y] = origin;

  return [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
    [x, y],
  ];
}
