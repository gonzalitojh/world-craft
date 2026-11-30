/**
 * Remapeo de IDs de un documento de mapa.
 *
 * Se usa al duplicar un mapa y al importar un mundo: ni las capas ni las
 * features conservan sus IDs originales, de modo que dos copias nunca
 * colisionan. El orden, los nombres, los tipos, la visibilidad, las geometrías
 * y las propiedades se conservan intactos.
 */
import {
  mapDocumentSchema,
  type MapDocument,
  type MapFeature,
  type MapLayer,
} from './document';

/** Resultado de un remapeo. */
export interface RemapMapDocumentResult {
  readonly document: MapDocument;
  readonly layerIds: ReadonlyMap<string, string>;
  readonly featureIds: ReadonlyMap<string, string>;
}

/**
 * Remapea todos los IDs del documento con el generador inyectado.
 *
 * El generador debe producir IDs únicos y válidos; si no, la validación final
 * falla y el llamador no debe persistir el resultado. El documento de entrada
 * no se muta.
 */
export function remapMapDocument(
  document: MapDocument,
  generateId: () => string,
): RemapMapDocumentResult {
  const layerIds = new Map<string, string>();
  const featureIds = new Map<string, string>();

  const layers: MapLayer[] = document.layers.map((layer) => {
    const id = generateId();
    layerIds.set(layer.id, id);

    return { ...layer, id };
  });

  const features: MapFeature[] = document.features.map((feature) => {
    const id = generateId();
    const layerId = layerIds.get(feature.layerId);

    if (layerId === undefined) {
      throw new Error('El documento referencia una capa inexistente.');
    }

    featureIds.set(feature.id, id);

    return {
      ...feature,
      id,
      layerId,
      ...(feature.label === undefined ? {} : { label: { ...feature.label } }),
    };
  });

  const remapped = mapDocumentSchema.parse({
    ...document,
    layers,
    features,
  });

  return { document: remapped, layerIds, featureIds };
}

/**
 * Copia un documento conservando los IDs.
 *
 * Solo para lecturas que necesitan una copia estructural; no se usa para
 * duplicar ni para importar.
 */
export function cloneMapDocument(document: MapDocument): MapDocument {
  return mapDocumentSchema.parse({
    ...document,
    layers: document.layers.map((layer) => ({ ...layer })),
    features: document.features.map((feature) => ({
      ...feature,
      geometry: cloneGeometry(feature.geometry),
      properties: { ...feature.properties },
      ...(feature.label === undefined ? {} : { label: { ...feature.label } }),
    })),
  });
}

function cloneGeometry(
  geometry: MapFeature['geometry'],
): MapFeature['geometry'] {
  switch (geometry.type) {
    case 'Point':
      return { type: 'Point', coordinates: [...geometry.coordinates] as const };
    case 'LineString':
      return {
        type: 'LineString',
        coordinates: geometry.coordinates.map(
          (position) => [...position] as const,
        ),
      };
    case 'Polygon':
      return {
        type: 'Polygon',
        coordinates: geometry.coordinates.map((ring) =>
          ring.map((position) => [...position] as const),
        ),
      };
  }
}
