import { describe, expect, it } from 'vitest';

import { createEmptyMapDocument } from '@/shared/maps/document';
import { cloneMapDocument, remapMapDocument } from '@/shared/maps/remap';

function createIdGenerator(): () => string {
  let counter = 0;

  return () => `new-${(counter += 1)}`;
}

const document = {
  ...createEmptyMapDocument(),
  layers: [
    {
      id: 'regions',
      name: 'Regiones',
      kind: 'region' as const,
      visible: true,
      locked: true,
      style: {
        fill: 'danger' as const,
        stroke: null,
        width: 3,
        opacity: null,
      },
    },
    ...createEmptyMapDocument().layers.slice(1),
  ],
  features: [
    {
      id: 'feature-1',
      layerId: 'places',
      geometry: { type: 'Point' as const, coordinates: [1, 2] as const },
      properties: { nombre: 'Faro' },
      label: {
        text: 'Faro',
        size: 14,
        color: 'moss' as const,
        halo: true,
      },
    },
    {
      id: 'feature-2',
      layerId: 'paths',
      geometry: {
        type: 'LineString' as const,
        coordinates: [[0, 0] as const, [1, 1] as const],
      },
      properties: {},
    },
  ],
};

describe('remapeo de IDs', () => {
  it('cambia IDs de capas y features y conserva el resto del documento', () => {
    const result = remapMapDocument(document, createIdGenerator());

    expect(result.document.layers.map((layer) => layer.id)).toEqual([
      'new-1',
      'new-2',
      'new-3',
    ]);
    expect(result.document.features.map((feature) => feature.id)).toEqual([
      'new-4',
      'new-5',
    ]);
    expect(result.document.features[0]?.layerId).toBe('new-3');
    expect(result.document.features[1]?.layerId).toBe('new-2');
    expect(result.document.features[0]?.properties).toEqual({ nombre: 'Faro' });
    expect(result.document.features[0]?.label).toEqual({
      text: 'Faro',
      size: 14,
      color: 'moss',
      halo: true,
    });
    expect(result.document.layers[0]).toMatchObject({
      locked: true,
      style: { fill: 'danger', stroke: null, width: 3, opacity: null },
    });
    expect(result.document.features[1]?.geometry).toEqual(
      document.features[1]?.geometry,
    );
    expect(result.layerIds.get('places')).toBe('new-3');
    expect(result.featureIds.get('feature-1')).toBe('new-4');
  });

  it('no muta el documento original y falla si el generador repite IDs', () => {
    remapMapDocument(document, createIdGenerator());

    expect(document.layers[0]?.id).toBe('regions');

    expect(() => remapMapDocument(document, () => 'same')).toThrow();
  });

  it('clona conservando IDs y etiquetas sin compartir referencias', () => {
    const clone = cloneMapDocument(document);

    expect(clone).toEqual(document);
    expect(clone).not.toBe(document);
    expect(clone.features[0]).not.toBe(document.features[0]);
    expect(clone.features[0]?.label).toEqual(document.features[0]?.label);
    expect(clone.features[0]?.label).not.toBe(document.features[0]?.label);
  });
});
