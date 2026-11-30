import { describe, expect, it } from 'vitest';

import type { MapDocument } from '@/shared/maps/document';
import { createDefaultMapStyle } from '@/shared/maps/style';
import {
  captureBounds,
  captureDocument,
  createMapCapturePlan,
  MAP_CAPTURE_CANVAS_CONTEXT,
  MAP_THUMBNAIL_HEIGHT,
  MAP_THUMBNAIL_WIDTH,
  MAP_VIEWER_CANVAS_CONTEXT,
} from '@/renderer/maps/capture-plan';
import { MAP_PALETTE_FALLBACK } from '@/renderer/maps/palette';

const document: MapDocument = {
  format: 'world-craft-map',
  version: 3,
  layers: [
    {
      id: 'regions',
      name: 'Regiones',
      kind: 'region',
      visible: true,
      locked: false,
      style: { fill: null, stroke: null, width: null, opacity: null },
    },
    {
      id: 'paths',
      name: 'Caminos',
      kind: 'path',
      visible: false,
      locked: false,
      style: { fill: null, stroke: null, width: null, opacity: null },
    },
  ],
  features: [
    {
      id: 'region',
      layerId: 'regions',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
      properties: {},
    },
    {
      id: 'path',
      layerId: 'paths',
      geometry: {
        type: 'LineString',
        coordinates: [
          [2, 2],
          [3, 3],
        ],
      },
      properties: {},
    },
  ],
};

describe('plan de captura de la miniatura', () => {
  it('usa 960×540, píxel ratio 1 y sin UI', () => {
    const plan = createMapCapturePlan({
      document,
      style: createDefaultMapStyle(),
      palette: MAP_PALETTE_FALLBACK,
      camera: { center: [4, 5], zoom: 6, bearing: 0, pitch: 0 },
      visibleLayerIds: ['regions'],
    });

    expect(plan.width).toBe(MAP_THUMBNAIL_WIDTH);
    expect(plan.height).toBe(MAP_THUMBNAIL_HEIGHT);
    expect(plan.pixelRatio).toBe(1);
    expect(plan.interactive).toBe(false);
    expect(plan.attributionControl).toBe(false);
    expect(plan.renderWorldCopies).toBe(false);
    expect(plan.fadeDuration).toBe(0);
    expect(plan.bearing).toBe(0);
    expect(plan.pitch).toBe(0);
    expect(plan.preserveDrawingBuffer).toBe(true);
    expect(MAP_VIEWER_CANVAS_CONTEXT.preserveDrawingBuffer).toBe(false);
    expect(MAP_CAPTURE_CANVAS_CONTEXT.preserveDrawingBuffer).toBe(true);
  });

  it('recorta el documento a las capas visibles', () => {
    const cropped = captureDocument(document, ['regions']);

    expect(cropped.layers.map((layer) => layer.id)).toEqual(['regions']);
    expect(cropped.features.map((feature) => feature.id)).toEqual(['region']);
  });

  it('normaliza la cámara y no acepta capas repetidas o inexistentes', () => {
    const plan = createMapCapturePlan({
      document,
      style: createDefaultMapStyle(),
      palette: MAP_PALETTE_FALLBACK,
      camera: {
        center: [Number.NaN, 5],
        zoom: Number.POSITIVE_INFINITY,
        bearing: 0,
        pitch: 0,
      },
      visibleLayerIds: ['regions', 'regions', 'desconocida'],
    });

    expect(plan.visibleLayerIds).toEqual(['regions']);
    expect(plan.camera.bearing).toBe(0);
    expect(plan.camera.pitch).toBe(0);
    expect(plan.camera.center[0]).toBe(0);
    expect(plan.camera.zoom).toBe(1.2);
  });

  it('calcula el encuadre de las capas capturadas', () => {
    expect(captureBounds(document, ['paths'])).toMatchObject({
      west: 2,
      south: 2,
      east: 3,
      north: 3,
    });
  });

  it('incluye un fondo local normalizado y descarta los inválidos', () => {
    const bounds = { west: -1, south: -1, east: 1, north: 1 };
    const plan = createMapCapturePlan({
      document,
      style: createDefaultMapStyle(),
      palette: MAP_PALETTE_FALLBACK,
      camera: { center: [0, 0], zoom: 4, bearing: 0, pitch: 0 },
      visibleLayerIds: ['regions'],
      background: {
        dataUrl: 'data:image/webp;base64,AAAA',
        bounds,
        opacity: 0.6,
      },
    });

    expect(plan.background).toEqual({
      dataUrl: 'data:image/webp;base64,AAAA',
      bounds,
      opacity: 0.6,
    });

    const remote = createMapCapturePlan({
      document,
      style: createDefaultMapStyle(),
      palette: MAP_PALETTE_FALLBACK,
      camera: { center: [0, 0], zoom: 4, bearing: 0, pitch: 0 },
      visibleLayerIds: ['regions'],
      background: {
        dataUrl: 'https://example.test/fondo.webp',
        bounds,
        opacity: 0.6,
      },
    });

    expect(remote.background).toBeNull();

    const hidden = createMapCapturePlan({
      document,
      style: createDefaultMapStyle(),
      palette: MAP_PALETTE_FALLBACK,
      camera: { center: [0, 0], zoom: 4, bearing: 0, pitch: 0 },
      visibleLayerIds: ['regions'],
      background: {
        dataUrl: 'data:image/webp;base64,AAAA',
        bounds,
        opacity: 0,
      },
    });

    expect(hidden.background).toBeNull();
  });
});
