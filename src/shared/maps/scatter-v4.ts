/**
 * Reparto determinista de sellos sobre un área rectangular del documento v4.
 *
 * Módulo puro: no importa React, DOM, Canvas, WebGL, Electron ni Node. Lo
 * comparten el renderer (poblar una región con sellos de bosque o montaña) y
 * cualquier consumidor que necesite reproducir la misma disposición.
 *
 * Garantías:
 * - Determinismo: la misma semilla y las mismas opciones producen los mismos
 *   sellos en la misma build. El PRNG es Mulberry32 (`createMapRandom`) y el
 *   orden de consumo forma parte del contrato: cada intento consume `x` e `y`;
 *   al aceptar el candidato se consumen `scale`, `rotation` y `variant`.
 * - Separación estricta: la distancia mínima centro-centro nunca se relaja;
 *   los sellos que no caben se declaran imposibles y se cuentan en `dropped`.
 * - Sin excepciones: opciones no finitas o fuera de rango devuelven un
 *   resultado vacío en lugar de lanzar.
 */
import {
  MAP_DOCUMENT_V4_COORDINATE_DECIMALS,
  MAP_DOCUMENT_V4_LIMITS,
  normalizeMapV4Rotation,
  type MapV4StampKind,
} from './document-v4';
import { createMapRandom } from './deterministic';

/** Área rectangular donde se reparten los sellos, en píxeles del documento. */
export interface MapV4ScatterArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Opciones de un reparto de sellos. */
export interface MapV4ScatterOptions {
  /** Región de muestreo; debe tener ancho y alto positivos. */
  readonly area: MapV4ScatterArea;
  /** Tipo de sello repartido; lo consumen los renderizadores del sello. */
  readonly stamp: MapV4StampKind;
  /** Sellos pedidos por cada 1 000 px² del área. */
  readonly density: number;
  /** Radio base del sello en píxeles. */
  readonly radius: number;
  /** Escala mínima (inclusive) del sello. */
  readonly minScale: number;
  /** Escala máxima (inclusive) del sello; nunca menor que `minScale`. */
  readonly maxScale: number;
  /** Distancia mínima centro-centro entre sellos, en píxeles. */
  readonly minSeparation: number;
  /** Semilla del PRNG; se trunca a 32 bits con `>>> 0`. */
  readonly seed: number;
}

/** Sello colocado: centro, orientación, escala y variante. */
export interface MapV4ScatteredStamp {
  /** Coordenada X redondeada a 3 decimales. */
  readonly x: number;
  /** Coordenada Y redondeada a 3 decimales. */
  readonly y: number;
  /** Rotación normalizada dentro de `[0, 2π)` con 6 decimales. */
  readonly rotation: number;
  /** Escala dentro de `[minScale, maxScale]` redondeada a 3 decimales. */
  readonly scale: number;
  /** Variante entera entre 0 y `MAP_V4_SCATTER_VARIANT_MAX`. */
  readonly variant: number;
}

/** Resultado de un reparto: sellos colocados y recuento de descartes. */
export interface MapV4ScatterResult {
  readonly stamps: readonly MapV4ScatteredStamp[];
  /** Sellos pedidos tras acotar por densidad y límite v4. */
  readonly requested: number;
  /** Sellos que no pudieron colocarse respetando la separación. */
  readonly dropped: number;
}

/**
 * Máximo de sellos por reparto.
 *
 * Se alinea con el límite de sellos del documento v4
 * (`MAP_DOCUMENT_V4_LIMITS.maxStampOperations`) para que un reparto nunca
 * genere por sí solo un documento inválido.
 */
export const MAP_V4_SCATTER_MAX_STAMPS =
  MAP_DOCUMENT_V4_LIMITS.maxStampOperations;

/** Variante máxima (inclusive) de un sello repartido. */
export const MAP_V4_SCATTER_VARIANT_MAX = 7;

/**
 * Intentos por sello antes de declararlo imposible.
 *
 * Si se agotan, el sello se suma a `dropped` y se pasa al siguiente: la
 * separación mínima no se relaja nunca.
 */
export const MAP_V4_SCATTER_MAX_ATTEMPTS = 32;

/** Tolerancia al comparar la separación mínima, para absorber redondeos. */
const MAP_V4_SCATTER_DISTANCE_EPSILON = 1e-9;

/** Factor de redondeo de coordenadas y escala. */
const MAP_V4_SCATTER_ROUND_FACTOR =
  10 ** MAP_DOCUMENT_V4_COORDINATE_DECIMALS;

/**
 * Indica si las opciones son utilizables.
 *
 * No lanza: solo comprueba finitud y rangos. Un área no positiva, una densidad
 * negativa, un radio o una escala no positivos, un rango de escala invertido o
 * una separación negativa se consideran inválidos.
 */
function isValidScatterOptions(options: MapV4ScatterOptions): boolean {
  const { area, density, radius, minScale, maxScale, minSeparation, seed } =
    options;

  return (
    Number.isFinite(area.x) &&
    Number.isFinite(area.y) &&
    Number.isFinite(area.width) &&
    Number.isFinite(area.height) &&
    area.width > 0 &&
    area.height > 0 &&
    Number.isFinite(density) &&
    density >= 0 &&
    Number.isFinite(radius) &&
    radius > 0 &&
    Number.isFinite(minScale) &&
    minScale > 0 &&
    Number.isFinite(maxScale) &&
    maxScale >= minScale &&
    Number.isFinite(minSeparation) &&
    minSeparation >= 0 &&
    Number.isFinite(seed)
  );
}

/** Redondea a 3 decimales y normaliza `-0` a `0`. */
function roundScatterValue(value: number): number {
  const rounded =
    Math.round(value * MAP_V4_SCATTER_ROUND_FACTOR) /
    MAP_V4_SCATTER_ROUND_FACTOR;

  return rounded === 0 ? 0 : rounded;
}

/**
 * Reparte sellos deterministas dentro de un área con separación mínima.
 *
 * - Cantidad: `requested` es
 *   `floor(density * ancho * alto / 1 000)` acotado por
 *   `MAP_V4_SCATTER_MAX_STAMPS`; una densidad `0` no pide sellos.
 * - Inset: el centro se muestrea en `[x + inset, x + ancho - inset]` (igual en
 *   Y) con `inset = min(radius * maxScale, ancho / 2, alto / 2)`, para que el
 *   sello quepa dentro del área sin salir del centro cuando el área es menor
 *   que el sello.
 * - Separación: se rechaza todo candidato a menos de `minSeparation` px del
 *   centro de otro sello ya colocado (con 1e-9 de tolerancia). Una rejilla
 *   espacial uniforme de celdas `max(minSeparation, 1)` acota cada comprobación
 *   a las 9 celdas vecinas.
 * - Imposibilidad declarada: cada sello dispone de
 *   `MAP_V4_SCATTER_MAX_ATTEMPTS` intentos; si se agotan se incrementa
 *   `dropped` y se continúa. Siempre `stamps.length + dropped === requested`.
 * - Redondeo: `x` e `y` se redondean a 3 decimales antes de comprobar la
 *   separación y de guardarse, así que la comprobación usa los valores
 *   devueltos; `scale` también se redondea a 3 decimales y se acota a
 *   `[minScale, maxScale]`.
 * - PRNG: con semilla `seed >>> 0`, cada intento consume primero `x` y luego
 *   `y`; al aceptar se consumen `scale`, `rotation` y `variant`, en ese orden.
 *   Los intentos rechazados solo consumen `x` e `y`.
 *
 * Nunca lanza: si algún parámetro no es finito o está fuera de rango devuelve
 * `{ stamps: [], requested: 0, dropped: 0 }`.
 */
export function scatterMapV4Stamps(
  options: MapV4ScatterOptions,
): MapV4ScatterResult {
  if (!isValidScatterOptions(options)) {
    return { stamps: [], requested: 0, dropped: 0 };
  }

  const { area, density, radius, minScale, maxScale, minSeparation, seed } =
    options;
  const requested = Math.min(
    MAP_V4_SCATTER_MAX_STAMPS,
    Math.floor((density * area.width * area.height) / 1_000),
  );

  if (requested <= 0) {
    return { stamps: [], requested: 0, dropped: 0 };
  }

  const random = createMapRandom(seed >>> 0);
  const inset = Math.min(radius * maxScale, area.width / 2, area.height / 2);
  const minX = area.x + inset;
  const maxX = area.x + area.width - inset;
  const minY = area.y + inset;
  const maxY = area.y + area.height - inset;
  const cellSize = Math.max(minSeparation, 1);
  const separationSquared =
    Math.max(0, minSeparation - MAP_V4_SCATTER_DISTANCE_EPSILON) ** 2;
  const grid = new Map<string, number[]>();
  const stamps: MapV4ScatteredStamp[] = [];
  let dropped = 0;

  const cellKey = (x: number, y: number): string =>
    `${Math.floor(x / cellSize)}:${Math.floor(y / cellSize)}`;

  const isTooClose = (x: number, y: number): boolean => {
    if (separationSquared <= 0) {
      return false;
    }

    const column = Math.floor(x / cellSize);
    const row = Math.floor(y / cellSize);

    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        const cell = grid.get(`${column + offsetX}:${row + offsetY}`);

        if (cell === undefined) {
          continue;
        }

        for (const storedIndex of cell) {
          const stored = stamps[storedIndex];

          if (stored === undefined) {
            continue;
          }

          const deltaX = stored.x - x;
          const deltaY = stored.y - y;

          if (deltaX * deltaX + deltaY * deltaY < separationSquared) {
            return true;
          }
        }
      }
    }

    return false;
  };

  for (let index = 0; index < requested; index += 1) {
    let placed = false;

    for (let attempt = 0; attempt < MAP_V4_SCATTER_MAX_ATTEMPTS; attempt += 1) {
      const x = roundScatterValue(random.float(minX, maxX));
      const y = roundScatterValue(random.float(minY, maxY));

      if (isTooClose(x, y)) {
        continue;
      }

      // El redondeo puede salir del rango con escalas muy estrechas; el
      // contrato de `MapV4ScatteredStamp.scale` manda sobre el redondeo.
      const scale = Math.min(
        maxScale,
        Math.max(minScale, roundScatterValue(random.float(minScale, maxScale))),
      );
      const rotation = normalizeMapV4Rotation(random.float(0, Math.PI * 2));
      const variant = random.int(0, MAP_V4_SCATTER_VARIANT_MAX);
      const stampIndex = stamps.length;
      const key = cellKey(x, y);
      const cell = grid.get(key);

      stamps.push({ x, y, rotation, scale, variant });

      if (cell === undefined) {
        grid.set(key, [stampIndex]);
      } else {
        cell.push(stampIndex);
      }

      placed = true;
      break;
    }

    if (!placed) {
      dropped += 1;
    }
  }

  return { stamps, requested, dropped };
}
