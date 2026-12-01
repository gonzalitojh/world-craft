import { describe, expect, it } from 'vitest';

import {
  EARTH_RADIUS_METERS,
  formatMeasureAreaValue,
  formatMeasureDistanceValue,
  formatScaleBarValue,
  haversineMeters,
  lineLengthMeters,
  measureAreaM2,
  measureDistanceMeters,
  measurePerimeterMeters,
  polygonAreaM2,
  type MapMeasureNumberFormat,
  type MapMeasureUnits,
} from '@/renderer/maps/editor/measure';

const DEGREE_IN_RADIANS = Math.PI / 180;

const formatNumber: MapMeasureNumberFormat = (value, options) =>
  new Intl.NumberFormat('es-ES', options).format(value);

const UNITS: MapMeasureUnits = {
  m: 'm',
  km: 'km',
  m2: 'm²',
  ha: 'ha',
  km2: 'km²',
};

function normalizeSpaces(value: string): string {
  return value.replace(/\u00a0/g, ' ');
}

describe('haversineMeters', () => {
  it('mide un grado de longitud en el ecuador', () => {
    const meters = haversineMeters([0, 0], [1, 0]);

    expect(meters).toBeCloseTo(EARTH_RADIUS_METERS * DEGREE_IN_RADIANS, 1);
    expect(meters).toBeCloseTo(111_194.93, 0);
  });

  it('mide un grado de latitud en el meridiano', () => {
    expect(haversineMeters([0, 0], [0, 1])).toBeCloseTo(
      EARTH_RADIUS_METERS * DEGREE_IN_RADIANS,
      1,
    );
  });

  it('devuelve 0 con posiciones inválidas', () => {
    expect(haversineMeters([Number.NaN, 0], [0, 0])).toBe(0);
    expect(haversineMeters([0, 0], [Number.POSITIVE_INFINITY, 0])).toBe(0);
  });
});

describe('lineLengthMeters', () => {
  it('suma los segmentos de una polilínea', () => {
    const meters = lineLengthMeters([
      [0, 0],
      [0, 1],
      [0, 2],
    ]);

    expect(meters).toBeCloseTo(2 * EARTH_RADIUS_METERS * DEGREE_IN_RADIANS, 1);
  });

  it('devuelve 0 para entradas vacías o de un solo punto', () => {
    expect(lineLengthMeters([])).toBe(0);
    expect(lineLengthMeters([[0, 0]])).toBe(0);
    expect(measureDistanceMeters([])).toBe(0);
  });
});

describe('measurePerimeterMeters', () => {
  it('suma el anillo cerrado de un triángulo', () => {
    const meters = measurePerimeterMeters([
      [0, 0],
      [0, 1],
      [1, 0],
    ]);

    // Dos catetos de un grado y la hipotenusa esférica entre (0,1) y (1,0).
    const degree = EARTH_RADIUS_METERS * DEGREE_IN_RADIANS;

    expect(meters).toBeCloseTo(2 * degree + haversineMeters([0, 1], [1, 0]), 1);
    expect(meters).toBeGreaterThan(3 * degree * 0.99);
  });

  it('devuelve 0 con menos de tres puntos', () => {
    expect(measurePerimeterMeters([])).toBe(0);
    expect(measurePerimeterMeters([[0, 0]])).toBe(0);
    expect(
      measurePerimeterMeters([
        [0, 0],
        [1, 1],
      ]),
    ).toBe(0);
  });

  it('devuelve 0 con coordenadas no finitas', () => {
    expect(
      measurePerimeterMeters([
        [0, 0],
        [Number.NaN, 1],
        [1, 1],
      ]),
    ).toBe(0);
    expect(
      measurePerimeterMeters([
        [0, 0],
        [1, 1],
        [Number.POSITIVE_INFINITY, 1],
      ]),
    ).toBe(0);
  });
});

describe('polygonAreaM2', () => {
  it('mide el área esférica de un cuadrado de un grado', () => {
    const expected =
      EARTH_RADIUS_METERS ** 2 *
      DEGREE_IN_RADIANS *
      Math.sin(DEGREE_IN_RADIANS);

    const area = polygonAreaM2([
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0],
      ],
    ]);

    expect(area / expected).toBeCloseTo(1, 6);
  });

  it('resta el área de los agujeros', () => {
    const exterior =
      EARTH_RADIUS_METERS ** 2 *
      (2 * DEGREE_IN_RADIANS) *
      Math.sin(2 * DEGREE_IN_RADIANS);
    const hole =
      EARTH_RADIUS_METERS ** 2 *
      DEGREE_IN_RADIANS *
      Math.sin(DEGREE_IN_RADIANS);

    const area = polygonAreaM2([
      [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2],
        [0, 0],
      ],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0],
      ],
    ]);

    expect(area / (exterior - hole)).toBeCloseTo(1, 6);
    expect(measureAreaM2([])).toBe(0);
  });

  it('devuelve 0 para anillos inválidos', () => {
    expect(polygonAreaM2([])).toBe(0);
    expect(
      polygonAreaM2([
        [
          [0, 0],
          [Number.NaN, 0],
          [1, 1],
          [0, 0],
        ],
      ]),
    ).toBe(0);
    expect(
      polygonAreaM2([
        [
          [0, 0],
          [1, 1],
          [0, 0],
        ],
      ]),
    ).toBe(0);
  });
});

describe('formato de medidas', () => {
  it.each([
    [42.7, '42,7 m'],
    [640, '640 m'],
    [12_400, '12,4 km'],
    [1_240_500, '1.240,5 km'],
  ])('formatea la distancia %s como %s', (meters, expected) => {
    expect(
      normalizeSpaces(formatMeasureDistanceValue(meters, formatNumber, UNITS)),
    ).toBe(expected);
  });

  it('elimina los ceros sobrantes de las distancias', () => {
    expect(
      normalizeSpaces(formatMeasureDistanceValue(12_000, formatNumber, UNITS)),
    ).toBe('12 km');
  });

  it.each([
    [8_400, '8.400 m²'],
    [32_500, '3,25 ha'],
    [1_200_000, '1,2 km²'],
  ])('formatea la superficie %s como %s', (squareMeters, expected) => {
    expect(
      normalizeSpaces(
        formatMeasureAreaValue(squareMeters, formatNumber, UNITS),
      ),
    ).toBe(expected);
  });

  it('formatea la escala gráfica en metros o kilómetros', () => {
    expect(
      normalizeSpaces(formatScaleBarValue(20_000, formatNumber, UNITS)),
    ).toBe('20 km');
    expect(normalizeSpaces(formatScaleBarValue(500, formatNumber, UNITS))).toBe(
      '500 m',
    );
  });

  it('normaliza valores no finitos a 0', () => {
    expect(
      normalizeSpaces(
        formatMeasureDistanceValue(Number.NaN, formatNumber, UNITS),
      ),
    ).toBe('0 m');
    expect(
      normalizeSpaces(formatMeasureAreaValue(-10, formatNumber, UNITS)),
    ).toBe('0 m²');
  });
});
