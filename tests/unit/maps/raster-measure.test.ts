import { describe, expect, it } from 'vitest';

import { es as messages } from '@/renderer/messages/es';
import {
  formatRasterArea,
  formatRasterDistance,
  formatRasterPerimeter,
  measureRasterArea,
  measureRasterDistance,
  rasterPolylinePixels,
  rasterRingAreaPixels,
  rasterRingPerimeterPixels,
} from '@/renderer/raster/measure';

const UNITS = messages.maps.editor.measure.unit;
const format = (value: number, options?: Intl.NumberFormatOptions): string =>
  new Intl.NumberFormat('es', options).format(value);

describe('medida raster: distancia', () => {
  it('acumula la longitud de una polilínea en píxeles (3-4-5)', () => {
    expect(
      rasterPolylinePixels([
        { x: 0, y: 0 },
        { x: 3, y: 4 },
        { x: 6, y: 8 },
      ]),
    ).toBe(10);
  });

  it('convierte los píxeles a metros con la escala del mapa', () => {
    const measurement = measureRasterDistance(
      [
        { x: 0, y: 0 },
        { x: 3, y: 4 },
      ],
      2,
    );

    expect(measurement).toEqual({ pixels: 5, meters: 10 });
    expect(formatRasterDistance(measurement, format, UNITS)).toBe('10 m');
  });

  it('devuelve 0 con menos de dos puntos o datos inválidos', () => {
    expect(rasterPolylinePixels([])).toBe(0);
    expect(rasterPolylinePixels([{ x: 0, y: 0 }])).toBe(0);
    expect(
      rasterPolylinePixels([
        { x: 0, y: 0 },
        { x: Number.NaN, y: 1 },
      ]),
    ).toBe(0);
    expect(
      measureRasterDistance(
        [
          { x: 0, y: 0 },
          { x: 3, y: 4 },
        ],
        Number.NaN,
      ),
    ).toEqual({ pixels: 5, meters: 0 });
  });

  it('formatea distancias largas en kilómetros con la medida v3', () => {
    const measurement = measureRasterDistance(
      [
        { x: 0, y: 0 },
        { x: 1_000, y: 0 },
      ],
      2,
    );

    expect(measurement.meters).toBe(2_000);
    expect(formatRasterDistance(measurement, format, UNITS)).toBe('2 km');
  });
});

describe('medida raster: área', () => {
  it('calcula área por shoelace y perímetro en píxeles', () => {
    const rectangle = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 3 },
      { x: 0, y: 3 },
    ];

    expect(rasterRingAreaPixels(rectangle)).toBe(12);
    expect(rasterRingPerimeterPixels(rectangle)).toBe(14);
  });

  it('convierte el área a metros cuadrados con la escala al cuadrado', () => {
    const measurement = measureRasterArea(
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 3 },
        { x: 0, y: 3 },
      ],
      2,
    );

    expect(measurement.squarePixels).toBe(12);
    expect(measurement.squareMeters).toBe(48);
    expect(measurement.perimeterPixels).toBe(14);
    expect(measurement.perimeterMeters).toBe(28);
    expect(formatRasterArea(measurement, format, UNITS)).toBe('48 m²');
    expect(formatRasterPerimeter(measurement, format, UNITS)).toBe('28 m');
  });

  it('usa hectáreas para superficies grandes con la medida v3', () => {
    const measurement = measureRasterArea(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
      1,
    );

    expect(measurement.squareMeters).toBe(10_000);
    expect(formatRasterArea(measurement, format, UNITS)).toBe('1 ha');
  });

  it('devuelve 0 con menos de tres puntos o coordenadas no finitas', () => {
    expect(rasterRingAreaPixels([])).toBe(0);
    expect(
      rasterRingAreaPixels([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ]),
    ).toBe(0);
    expect(
      rasterRingAreaPixels([
        { x: 0, y: 0 },
        { x: Number.POSITIVE_INFINITY, y: 1 },
        { x: 1, y: 1 },
      ]),
    ).toBe(0);
    expect(
      measureRasterArea(
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
        ],
        0,
      ).squareMeters,
    ).toBe(0);
  });
});
