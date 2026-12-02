import { describe, expect, it } from 'vitest';

import {
  RASTER_FIT_PADDING,
  RASTER_MAX_SCALE,
  RASTER_MIN_SCALE,
  actualSize,
  clampCamera,
  documentToScreen,
  fitCamera,
  fitScale,
  panBy,
  paperRect,
  resizeCamera,
  screenToDocument,
  zoomAt,
  zoomPercent,
  type RasterCamera,
  type RasterDocumentSize,
  type RasterViewport,
} from '@/renderer/raster/camera';

const DOCUMENT: RasterDocumentSize = { width: 2_048, height: 1_152 };
const VIEWPORT: RasterViewport = { width: 1_000, height: 600 };

function almostEqual(actual: number, expected: number, epsilon = 1e-9): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(epsilon);
}

describe('cámara raster: encuadre', () => {
  it('encuadra con margen, centra el papel y no supera el 100 %', () => {
    const camera = fitCamera(DOCUMENT, VIEWPORT);

    almostEqual(camera.centerX, 1_024);
    almostEqual(camera.centerY, 576);
    almostEqual(
      camera.scale,
      Math.min(
        (1_000 - RASTER_FIT_PADDING * 2) / 2_048,
        (600 - RASTER_FIT_PADDING * 2) / 1_152,
      ),
    );
    expect(camera.scale).toBeLessThanOrEqual(1);

    const paper = paperRect(camera, VIEWPORT, DOCUMENT);

    expect(paper.left).toBeGreaterThanOrEqual(RASTER_FIT_PADDING - 1e-6);
    expect(paper.top).toBeGreaterThanOrEqual(RASTER_FIT_PADDING - 1e-6);
    expect(paper.left + paper.width).toBeLessThanOrEqual(
      VIEWPORT.width - RASTER_FIT_PADDING + 1e-6,
    );
  });

  it('nunca amplía por encima del 100 % al encuadrar', () => {
    const huge: RasterViewport = { width: 8_000, height: 5_000 };

    expect(fitScale(DOCUMENT, huge)).toBe(1);
    expect(fitCamera(DOCUMENT, huge).scale).toBe(1);
  });

  it('mantiene el mínimo del contrato en viewports diminutos', () => {
    expect(fitScale(DOCUMENT, { width: 10, height: 10 })).toBe(
      RASTER_MIN_SCALE,
    );
  });
});

describe('cámara raster: límites', () => {
  it('no permite alejarse por debajo del encuadre', () => {
    const camera = clampCamera(
      { centerX: 1_024, centerY: 576, scale: 0.01 },
      DOCUMENT,
      VIEWPORT,
    );

    almostEqual(camera.scale, fitScale(DOCUMENT, VIEWPORT));
  });

  it('no permite superar el 800 %', () => {
    const camera = clampCamera(
      { centerX: 1_024, centerY: 576, scale: 40 },
      DOCUMENT,
      VIEWPORT,
    );

    expect(camera.scale).toBe(RASTER_MAX_SCALE);
  });

  it('acota el centro a los bordes del papel ampliado', () => {
    const camera = clampCamera(
      { centerX: -500, centerY: 9_999, scale: 1 },
      DOCUMENT,
      VIEWPORT,
    );

    almostEqual(camera.centerX, VIEWPORT.width / 2);
    almostEqual(camera.centerY, DOCUMENT.height - VIEWPORT.height / 2);
  });

  it('centra el papel cuando cabe entero en el viewport', () => {
    const camera = clampCamera(
      { centerX: 0, centerY: 0, scale: fitScale(DOCUMENT, VIEWPORT) },
      DOCUMENT,
      VIEWPORT,
    );

    almostEqual(camera.centerX, DOCUMENT.width / 2);
    almostEqual(camera.centerY, DOCUMENT.height / 2);
  });
});

describe('cámara raster: zoom al puntero', () => {
  it('conserva el punto del documento bajo el ancla', () => {
    const camera: RasterCamera = { centerX: 1_024, centerY: 576, scale: 1.2 };
    const anchor = { x: 320, y: 180 };
    const before = screenToDocument(camera, VIEWPORT, anchor);
    const zoomed = zoomAt(camera, DOCUMENT, VIEWPORT, anchor, 1.2);
    const after = screenToDocument(zoomed, VIEWPORT, anchor);

    almostEqual(after.x, before.x, 1e-6);
    almostEqual(after.y, before.y, 1e-6);
    expect(zoomed.scale).toBeGreaterThan(camera.scale);
  });

  it('acota el zoom al máximo del contrato', () => {
    const camera: RasterCamera = { centerX: 1_024, centerY: 576, scale: 7 };
    const zoomed = zoomAt(camera, DOCUMENT, VIEWPORT, { x: 500, y: 300 }, 4);

    expect(zoomed.scale).toBe(RASTER_MAX_SCALE);
  });
});

describe('cámara raster: paneo y tamaño real', () => {
  it('mueve el papel en el sentido del arrastre', () => {
    const camera: RasterCamera = { centerX: 1_024, centerY: 576, scale: 1 };
    const panned = panBy(camera, DOCUMENT, VIEWPORT, 100, 50);

    almostEqual(panned.centerX, 924);
    almostEqual(panned.centerY, 526);
  });

  it('el 100 % usa escala 1 y centra el documento', () => {
    const camera = actualSize(DOCUMENT, VIEWPORT);

    expect(camera.scale).toBe(1);
    almostEqual(camera.centerX, DOCUMENT.width / 2);
    almostEqual(camera.centerY, DOCUMENT.height / 2);
    expect(zoomPercent(camera)).toBe(100);
  });
});

describe('cámara raster: redimensionado y conversiones', () => {
  it('conserva el centro y la escala al cambiar el tamaño del lienzo', () => {
    const camera: RasterCamera = { centerX: 900, centerY: 500, scale: 3 };
    const resized = resizeCamera(camera, DOCUMENT, {
      width: 1_200,
      height: 700,
    });

    almostEqual(resized.centerX, 900);
    almostEqual(resized.centerY, 500);
    expect(resized.scale).toBe(3);
  });

  it('redimensionar no deja huecos fuera del papel', () => {
    const camera: RasterCamera = { centerX: 1_024, centerY: 576, scale: 1 };
    const resized = resizeCamera(camera, DOCUMENT, {
      width: 1_600,
      height: 900,
    });

    expect(resized.centerX).toBeGreaterThanOrEqual(800);
    expect(resized.centerX).toBeLessThanOrEqual(2_048 - 800);
  });

  it('documento y pantalla son inversos', () => {
    const camera: RasterCamera = { centerX: 1_100, centerY: 540, scale: 2.5 };
    const point = { x: 700, y: 300 };
    const screen = documentToScreen(camera, VIEWPORT, point);
    const back = screenToDocument(camera, VIEWPORT, screen);

    almostEqual(back.x, point.x);
    almostEqual(back.y, point.y);
  });
});
