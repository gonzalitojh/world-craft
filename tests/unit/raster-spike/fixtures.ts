import type {
  RasterBrushOperation,
  RasterDocument,
  RasterLabelOperation,
  RasterPathOperation,
  RasterOperation,
  RasterStampOperation,
} from '@/renderer/raster-spike/contracts';
import {
  RASTER_DOCUMENT_SCHEMA,
  RASTER_DOCUMENT_VERSION,
  createDefaultRasterLayers,
} from '@/renderer/raster-spike/contracts';

export function brushOperation(
  overrides: Partial<RasterBrushOperation> = {},
): RasterBrushOperation {
  return {
    kind: 'brush',
    id: 'brush-1',
    layerId: 'terrain',
    seed: 7,
    points: [
      { x: 10, y: 10 },
      { x: 40, y: 20 },
    ],
    size: 20,
    opacity: 0.8,
    roughness: 0.5,
    biomeColor: '#7d8f69',
    ...overrides,
  };
}

export function stampOperation(
  overrides: Partial<RasterStampOperation> = {},
): RasterStampOperation {
  return {
    kind: 'stamp',
    id: 'stamp-1',
    layerId: 'vegetation',
    seed: 11,
    stamp: 'forest',
    x: 100,
    y: 80,
    size: 40,
    rotation: 0,
    variant: 0,
    ...overrides,
  };
}

export function pathOperation(
  overrides: Partial<RasterPathOperation> = {},
): RasterPathOperation {
  return {
    kind: 'path',
    id: 'path-1',
    layerId: 'routes',
    seed: 13,
    points: [
      { x: 10, y: 10 },
      { x: 110, y: 20 },
      { x: 140, y: 90 },
    ],
    width: 8,
    color: '#8a6b4a',
    rank: 'primary',
    ...overrides,
  };
}

export function labelOperation(
  overrides: Partial<RasterLabelOperation> = {},
): RasterLabelOperation {
  return {
    kind: 'label',
    id: 'label-1',
    layerId: 'annotations',
    seed: 17,
    text: 'Aurelia',
    x: 200,
    y: 100,
    size: 32,
    color: '#2f2a24',
    role: 'label',
    halo: '#f7f1e3',
    ...overrides,
  };
}

export function minimalDocument(
  operations: readonly RasterOperation[] = [
    brushOperation(),
    stampOperation(),
    pathOperation(),
    labelOperation(),
  ],
): RasterDocument {
  return {
    schema: RASTER_DOCUMENT_SCHEMA,
    version: RASTER_DOCUMENT_VERSION,
    id: 'fixture-document',
    name: 'Fixture',
    width: 2_048,
    height: 1_152,
    layers: createDefaultRasterLayers(),
    operations,
  };
}
