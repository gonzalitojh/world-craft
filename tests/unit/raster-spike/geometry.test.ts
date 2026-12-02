import { describe, expect, it } from 'vitest';

import {
  brushOperation,
  labelOperation,
  pathOperation,
  stampOperation,
} from './fixtures';
import {
  clampRect,
  clampZoom,
  dirtyRectForOperation,
  documentRect,
  documentToScreen,
  expandRect,
  fitCamera,
  intersectRect,
  isRectEmpty,
  labelBox,
  operationBounds,
  operationsBounds,
  panCamera,
  pointsBounds,
  rectArea,
  rectFromPoints,
  rectToPixels,
  rectsIntersect,
  rotatePoint,
  rotatedSquareBounds,
  screenRectToDocument,
  screenToDocument,
  unionRect,
  visibleDocumentRect,
  zoomCameraAt,
} from '@/renderer/raster-spike/geometry';

describe('geometría del spike raster', () => {
  it('normaliza rectángulos construidos desde dos esquinas', () => {
    expect(rectFromPoints({ x: 40, y: 20 }, { x: 10, y: 5 })).toEqual({
      x: 10,
      y: 5,
      width: 30,
      height: 15,
    });
    expect(rectArea({ x: 0, y: 0, width: 0, height: 10 })).toBe(0);
    expect(isRectEmpty({ x: 0, y: 0, width: 0, height: 10 })).toBe(true);
  });

  it('calcula el bbox de puntos y devuelve null sin puntos', () => {
    expect(pointsBounds([])).toBeNull();
    expect(
      pointsBounds([
        { x: 5, y: 9 },
        { x: -3, y: 2 },
        { x: 12, y: -4 },
      ]),
    ).toEqual({ x: -3, y: -4, width: 15, height: 13 });
  });

  it('une, expande e intersecta rectángulos', () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    const b = { x: 8, y: -5, width: 10, height: 10 };

    expect(unionRect(a, b)).toEqual({ x: 0, y: -5, width: 18, height: 15 });
    expect(expandRect(a, 2)).toEqual({ x: -2, y: -2, width: 14, height: 14 });
    expect(intersectRect(a, b)).toEqual({ x: 8, y: 0, width: 2, height: 5 });
    expect(intersectRect(a, { x: 20, y: 20, width: 2, height: 2 })).toBeNull();
    expect(rectsIntersect(a, { x: 10, y: 0, width: 2, height: 2 })).toBe(false);
  });

  it('acota rectángulos y los convierte a píxeles enteros', () => {
    expect(
      clampRect({ x: -10, y: -10, width: 50, height: 50 }, 20, 20),
    ).toEqual({ x: 0, y: 0, width: 20, height: 20 });
    expect(
      clampRect({ x: 50, y: 50, width: 10, height: 10 }, 20, 20),
    ).toBeNull();

    expect(
      rectToPixels({ x: 1.2, y: 2.8, width: 10.1, height: 4.2 }, 100, 100),
    ).toEqual({ x: 1, y: 2, width: 11, height: 5 });
    expect(
      rectToPixels({ x: 99.9, y: 99.9, width: 10, height: 10 }, 100, 100),
    ).toEqual({ x: 99, y: 99, width: 1, height: 1 });
  });

  it('rota puntos y calcula el bbox de un cuadrado rotado', () => {
    const rotated = rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, Math.PI / 2);

    expect(rotated.x).toBeCloseTo(0, 10);
    expect(rotated.y).toBeCloseTo(10, 10);

    const square = rotatedSquareBounds(100, 100, 40, 0);
    expect(square.x).toBeCloseTo(80, 10);
    expect(square.width).toBeCloseTo(40, 10);

    const diamond = rotatedSquareBounds(100, 100, 40, Math.PI / 4);
    expect(diamond.width).toBeCloseTo(40 * Math.SQRT2, 10);
    expect(diamond.x).toBeCloseTo(100 - 20 * Math.SQRT2, 10);
  });

  it('deriva el bbox de cada tipo de operación', () => {
    const brush = brushOperation();
    const brushBounds = operationBounds(brush);
    expect(brushBounds.x).toBeLessThan(10 - 10);
    expect(brushBounds.width).toBeGreaterThan(30);

    const stamp = operationBounds(stampOperation());
    expect(stamp.x).toBeCloseTo(79, 6);
    expect(stamp.width).toBeCloseTo(42, 6);

    const path = operationBounds(pathOperation());
    expect(path.x).toBeCloseTo(-7, 6);
    expect(path.y).toBeCloseTo(-7, 6);
    expect(path.width).toBeCloseTo(164, 6);

    const label = operationBounds(labelOperation({ text: 'abcd', size: 20 }));
    expect(label.width).toBeGreaterThan(20);
    expect(label.height).toBeGreaterThan(20);
    expect(labelBox(labelOperation({ text: 'abcd', size: 20 })).width).toBe(
      Math.max(20, 4 * 20 * 0.58),
    );
  });

  it('amplía el rectángulo sucio para evitar costuras', () => {
    const operation = stampOperation();
    const bounds = operationBounds(operation);
    const dirty = dirtyRectForOperation(operation, 2);

    expect(dirty.x).toBe(bounds.x - 2);
    expect(dirty.width).toBe(bounds.width + 4);
  });

  it('une los bboxes de varias operaciones', () => {
    const bounds = operationsBounds([
      stampOperation({ x: 100, y: 100 }),
      stampOperation({ x: 200, y: 300 }),
    ]);

    expect(bounds).not.toBeNull();
    expect(bounds?.x).toBeCloseTo(79, 6);
    expect(bounds?.y).toBeCloseTo(79, 6);
    expect((bounds?.width ?? 0) + (bounds?.x ?? 0)).toBeCloseTo(221, 6);
  });

  it('encuadra el documento y mantiene el ancla al hacer zoom', () => {
    const viewport = { width: 1_024, height: 700 };
    const camera = fitCamera(2_048, 1_152, viewport, 24);

    expect(camera.zoom).toBeCloseTo(976 / 2_048, 8);
    expect(documentToScreen(camera, { x: 1_024, y: 576 }).x).toBeCloseTo(
      512,
      6,
    );

    const anchor = { x: 300, y: 200 };
    const documentAnchor = screenToDocument(camera, anchor);
    const zoomed = zoomCameraAt(camera, 2, anchor);
    const after = screenToDocument(zoomed, anchor);

    expect(after.x).toBeCloseTo(documentAnchor.x, 8);
    expect(after.y).toBeCloseTo(documentAnchor.y, 8);
    expect(zoomed.zoom).toBeCloseTo(camera.zoom * 2, 8);
  });

  it('desplaza la cámara en píxeles de pantalla', () => {
    const camera = { x: 10, y: 20, zoom: 2 };
    expect(panCamera(camera, 20, -10)).toEqual({ x: 0, y: 25, zoom: 2 });
  });

  it('calcula la región visible y la convierte a coordenadas del documento', () => {
    const camera = { x: 100, y: 50, zoom: 2 };
    const viewport = { width: 800, height: 600 };
    const visible = visibleDocumentRect(camera, viewport);

    expect(visible).toEqual({ x: 100, y: 50, width: 400, height: 300 });
    expect(
      screenRectToDocument(camera, { x: 0, y: 0, width: 20, height: 10 }),
    ).toEqual({ x: 100, y: 50, width: 10, height: 5 });
    expect(documentRect(10, 20)).toEqual({
      x: 0,
      y: 0,
      width: 10,
      height: 20,
    });
  });

  it('acota el zoom a los límites del laboratorio', () => {
    expect(clampZoom(0)).toBe(0.05);
    expect(clampZoom(100)).toBe(8);
    expect(clampZoom(Number.NaN)).toBe(1);
  });
});
