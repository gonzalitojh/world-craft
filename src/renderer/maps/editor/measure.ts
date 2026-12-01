/**
 * Medidas geográficas puras del editor de mapas (#155).
 *
 * Distancias y áreas esféricas sin formateo de interfaz: la barra de estado y
 * el manual deciden unidades y decimales. Ninguna función lanza por datos del
 * usuario: una entrada vacía o inválida devuelve 0.
 *
 * Precisión: fórmula esférica (haversine y área esférica con anillos). Un
 * polígono auto-intersectado puede dar un área aproximada; el manual lo
 * declara. Los polígonos que cruzan el antimeridiano no se corrigen.
 */

/** Radio medio terrestre (IUGG), en metros. */
export const EARTH_RADIUS_METERS = 6_371_008.8;

const DEGREE_IN_RADIANS = Math.PI / 180;

function isFinitePosition(position: readonly [number, number]): boolean {
  return Number.isFinite(position[0]) && Number.isFinite(position[1]);
}

/**
 * Distancia esférica entre dos posiciones, en metros.
 *
 * Devuelve 0 si alguna posición no es finita.
 */
export function haversineMeters(
  from: readonly [number, number],
  to: readonly [number, number],
): number {
  if (!isFinitePosition(from) || !isFinitePosition(to)) {
    return 0;
  }

  const latitudeFrom = from[1] * DEGREE_IN_RADIANS;
  const latitudeTo = to[1] * DEGREE_IN_RADIANS;
  const deltaLatitude = latitudeTo - latitudeFrom;
  const deltaLongitude = (to[0] - from[0]) * DEGREE_IN_RADIANS;
  const sinLatitude = Math.sin(deltaLatitude / 2);
  const sinLongitude = Math.sin(deltaLongitude / 2);
  const haversine =
    sinLatitude * sinLatitude +
    Math.cos(latitudeFrom) * Math.cos(latitudeTo) * sinLongitude * sinLongitude;

  return (
    2 *
    EARTH_RADIUS_METERS *
    Math.asin(Math.min(1, Math.sqrt(Math.max(0, haversine))))
  );
}

/**
 * Longitud de una polilínea, en metros.
 *
 * Devuelve 0 si hay menos de dos posiciones o alguna no es finita.
 */
export function lineLengthMeters(
  points: readonly (readonly [number, number])[],
): number {
  if (!Array.isArray(points) || points.length < 2) {
    return 0;
  }

  let total = 0;

  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];

    if (start === undefined || end === undefined) {
      return 0;
    }

    if (!isFinitePosition(start) || !isFinitePosition(end)) {
      return 0;
    }

    total += haversineMeters(start, end);
  }

  return total;
}

/**
 * Área esférica de un anillo cerrado, en metros cuadrados.
 *
 * Usa la fórmula de exceso esférico de Chamberlain y Duquette. Devuelve `null`
 * si el anillo no es válido (menos de tres posiciones o coordenadas no finitas).
 */
function ringSphericalArea(
  ring: readonly (readonly [number, number])[],
): number | null {
  if (!Array.isArray(ring) || ring.length < 3) {
    return null;
  }

  let sum = 0;

  for (let index = 0; index < ring.length; index += 1) {
    const current = ring[index];
    const next = ring[(index + 1) % ring.length];

    if (current === undefined || next === undefined) {
      return null;
    }

    if (!isFinitePosition(current) || !isFinitePosition(next)) {
      return null;
    }

    const longitudeFrom = current[0] * DEGREE_IN_RADIANS;
    const longitudeTo = next[0] * DEGREE_IN_RADIANS;
    const latitudeFrom = current[1] * DEGREE_IN_RADIANS;
    const latitudeTo = next[1] * DEGREE_IN_RADIANS;

    sum +=
      (longitudeTo - longitudeFrom) *
      (2 + Math.sin(latitudeFrom) + Math.sin(latitudeTo));
  }

  return Math.abs((sum * EARTH_RADIUS_METERS * EARTH_RADIUS_METERS) / 2);
}

/**
 * Área de un polígono con anillos, en metros cuadrados.
 *
 * El primer anillo es el exterior y los siguientes son agujeros que se restan.
 * Devuelve 0 si no hay anillos válidos y nunca un valor negativo.
 */
export function polygonAreaM2(
  rings: readonly (readonly (readonly [number, number])[])[],
): number {
  if (!Array.isArray(rings) || rings.length === 0) {
    return 0;
  }

  const exterior = rings[0];

  if (exterior === undefined) {
    return 0;
  }

  const exteriorArea = ringSphericalArea(exterior);

  if (exteriorArea === null) {
    return 0;
  }

  let holes = 0;

  for (let index = 1; index < rings.length; index += 1) {
    const hole = rings[index];

    if (hole === undefined) {
      continue;
    }

    const holeArea = ringSphericalArea(hole);

    if (holeArea === null) {
      return 0;
    }

    holes += holeArea;
  }

  return Math.max(0, exteriorArea - holes);
}

/** Modo explícito de la herramienta Medir. Solo de sesión. */
export type MapEditorMeasureMode = 'distance' | 'area';

/** Distancia total de una medida de distancia, en metros. */
export function measureDistanceMeters(
  points: readonly (readonly [number, number])[],
): number {
  return lineLengthMeters(points);
}

/**
 * Perímetro de una medida de área, en metros.
 *
 * Cierra el anillo del último punto al primero. Devuelve 0 si hay menos de tres
 * posiciones o alguna coordenada no es finita.
 */
export function measurePerimeterMeters(
  points: readonly (readonly [number, number])[],
): number {
  if (!Array.isArray(points) || points.length < 3) {
    return 0;
  }

  let total = 0;

  for (let index = 0; index < points.length; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];

    if (start === undefined || end === undefined) {
      return 0;
    }

    if (!isFinitePosition(start) || !isFinitePosition(end)) {
      return 0;
    }

    total += haversineMeters(start, end);
  }

  return total;
}

/** Superficie de una medida de área, en metros cuadrados. */
export function measureAreaM2(
  rings: readonly (readonly (readonly [number, number])[])[],
): number {
  return polygonAreaM2(rings);
}

/**
 * Formateador de números inyectable (`formats.formatNumber` del renderer).
 *
 * Se inyecta para que este módulo siga siendo puro y comprobable sin React.
 */
export type MapMeasureNumberFormat = (
  value: number,
  options?: Intl.NumberFormatOptions,
) => string;

/** Unidades localizadas de la lectura de medida y la escala. */
export interface MapMeasureUnits {
  readonly m: string;
  readonly km: string;
  readonly m2: string;
  readonly ha: string;
  readonly km2: string;
}

function withUnit(value: string, unit: string): string {
  return `${value} ${unit}`;
}

/**
 * Formatea una distancia de medida con la unidad y los decimales del contrato
 * de #155 §6.1. Los ceros sobrantes desaparecen gracias a
 * `minimumFractionDigits: 0`.
 */
export function formatMeasureDistanceValue(
  meters: number,
  format: MapMeasureNumberFormat,
  units: MapMeasureUnits,
): string {
  const value = Number.isFinite(meters) ? Math.max(0, meters) : 0;

  if (value < 100) {
    return withUnit(
      format(value, {
        minimumFractionDigits: 0,
        maximumFractionDigits: 1,
        useGrouping: true,
      }),
      units.m,
    );
  }

  if (value < 1000) {
    return withUnit(
      format(value, { maximumFractionDigits: 0, useGrouping: true }),
      units.m,
    );
  }

  const kilometers = value / 1000;

  return withUnit(
    format(kilometers, {
      minimumFractionDigits: 0,
      maximumFractionDigits: kilometers >= 100 ? 1 : 2,
      useGrouping: true,
    }),
    units.km,
  );
}

/** Formatea una superficie de medida con la unidad y los decimales del contrato. */
export function formatMeasureAreaValue(
  squareMeters: number,
  format: MapMeasureNumberFormat,
  units: MapMeasureUnits,
): string {
  const value = Number.isFinite(squareMeters) ? Math.max(0, squareMeters) : 0;

  if (value < 10_000) {
    return withUnit(
      format(value, { maximumFractionDigits: 0, useGrouping: true }),
      units.m2,
    );
  }

  if (value < 1_000_000) {
    return withUnit(
      format(value / 10_000, {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
        useGrouping: true,
      }),
      units.ha,
    );
  }

  return withUnit(
    format(value / 1_000_000, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
      useGrouping: true,
    }),
    units.km2,
  );
}

/** Formatea la distancia redonda de la escala gráfica (m o km). */
export function formatScaleBarValue(
  meters: number,
  format: MapMeasureNumberFormat,
  units: MapMeasureUnits,
): string {
  const value = Number.isFinite(meters) ? Math.max(0, meters) : 0;

  if (value >= 1000) {
    return withUnit(
      format(value / 1000, {
        minimumFractionDigits: 0,
        maximumFractionDigits: 1,
        useGrouping: true,
      }),
      units.km,
    );
  }

  return withUnit(
    format(value, {
      minimumFractionDigits: 0,
      maximumFractionDigits: value < 10 ? 1 : 0,
      useGrouping: true,
    }),
    units.m,
  );
}
