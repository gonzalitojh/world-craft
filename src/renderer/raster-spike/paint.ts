/**
 * Planificación pura del pintado.
 *
 * `brushDabs` decide los dabs deterministas de un trazo libre sin conocer
 * Canvas ni WebGL; ambos motores los consumen. También reúne constantes visuales
 * que comparten el lienzo y la exportación SVG.
 */
import type { RasterBrushOperation, RasterPoint } from './contracts';
import { createRandom } from './random';

/** Número máximo de dabs por operación para acotar tiempo y memoria. */
export const RASTER_BRUSH_MAX_DABS = 512;

/**
 * Colores de la escena de laboratorio.
 *
 * Son contenido, no tokens de tema: Canvas y WebGL no leen CSS, así que la
 * escena se ve igual en Claro y Oscuro. Los valores son los del contrato UI del
 * spike (#161) y la UI puede usarlos para la leyenda y el cursor.
 */
export const RASTER_SCENE_COLORS = {
  background: '#fbfaf7',
  terrain: '#e8dfc8',
  water: '#a9c2cc',
  waterDetail: '#4c6672',
  forest: '#2e5b45',
  mountain: '#626a64',
  road: '#8c6d2f',
  label: '#222723',
  halo: '#fbfaf7',
} as const;

/** Fondo neutro del lienzo del laboratorio (no depende del tema de la app). */
export const RASTER_BACKGROUND_COLOR = RASTER_SCENE_COLORS.background;

/** Familia tipográfica de etiquetas e iconos en Canvas y SVG. */
export const RASTER_LABEL_FONT_FAMILY = 'Georgia, serif';

/** Grosor del halo de una etiqueta en píxeles del documento. */
export function labelHaloWidth(size: number): number {
  return Math.max(1, size * 0.12);
}

/** Un dab circular del pincel. */
export interface RasterBrushDab {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly alpha: number;
}

function distance(a: RasterPoint, b: RasterPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Dabs deterministas de un trazo libre.
 *
 * La separación se adapta a la longitud total para no superar el tope de dabs.
 * La rugosidad desplaza el centro y varía el radio con el PRNG de la operación,
 * de modo que repetir el mismo trazo produce exactamente los mismos píxeles.
 */
export function brushDabs(
  operation: RasterBrushOperation,
): readonly RasterBrushDab[] {
  const points = operation.points;
  const first = points[0];

  if (first === undefined) {
    return [];
  }

  const baseRadius = Math.max(0.5, operation.size / 2);
  const roughness = Math.min(1, Math.max(0, operation.roughness));

  if (points.length === 1) {
    return [{ x: first.x, y: first.y, radius: baseRadius, alpha: 1 }];
  }

  let totalLength = 0;

  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];

    if (previous !== undefined && current !== undefined) {
      totalLength += distance(previous, current);
    }
  }

  const spacing = Math.max(
    1,
    baseRadius * 0.45,
    totalLength / RASTER_BRUSH_MAX_DABS,
  );
  const random = createRandom(operation.seed);
  const dabs: RasterBrushDab[] = [];
  const intermediateLimit = RASTER_BRUSH_MAX_DABS - 1;
  let saturated = false;

  const pushDab = (point: RasterPoint, jitter: boolean): boolean => {
    if (dabs.length >= intermediateLimit) {
      return false;
    }

    let x = point.x;
    let y = point.y;
    let radius = baseRadius;
    let alpha = 1;

    if (jitter && roughness > 0) {
      const jitterRadius = baseRadius * roughness * 0.4;
      x += random.float(-jitterRadius, jitterRadius);
      y += random.float(-jitterRadius, jitterRadius);
      radius *= 1 + random.float(-0.25, 0.25) * roughness;
      alpha = 1 - random.float(0, 0.2) * roughness;
    }

    dabs.push({ x, y, radius: Math.max(0.5, radius), alpha });
    return true;
  };

  if (!pushDab(first, false)) {
    return dabs;
  }

  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];

    if (start === undefined || end === undefined) {
      continue;
    }

    const length = distance(start, end);
    const steps = Math.max(1, Math.ceil(length / spacing));

    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      const point = {
        x: start.x + (end.x - start.x) * t,
        y: start.y + (end.y - start.y) * t,
      };

      if (!pushDab(point, true)) {
        saturated = true;
        break;
      }
    }

    if (saturated) {
      break;
    }
  }

  const last = points[points.length - 1];

  if (last !== undefined) {
    const finalDab: RasterBrushDab = {
      x: last.x,
      y: last.y,
      radius: baseRadius,
      alpha: 1,
    };

    if (dabs.length < RASTER_BRUSH_MAX_DABS) {
      dabs.push(finalDab);
    } else {
      dabs[RASTER_BRUSH_MAX_DABS - 1] = finalDab;
    }
  }

  return dabs;
}

/** Índice de variante válido dentro de un atlas. */
export function clampAtlasVariant(variant: number, variants: number): number {
  if (!Number.isFinite(variant) || variants <= 0) {
    return 0;
  }

  return Math.min(variants - 1, Math.max(0, Math.trunc(variant)));
}

/** Componentes RGB normalizados de un color hexadecimal `#rrggbb`. */
export interface RasterRgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Convierte `#rrggbb` a componentes 0..1; `null` si no es válido. */
export function hexToRgb(color: string): RasterRgb | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
    return null;
  }

  return {
    r: Number.parseInt(color.slice(1, 3), 16) / 255,
    g: Number.parseInt(color.slice(3, 5), 16) / 255,
    b: Number.parseInt(color.slice(5, 7), 16) / 255,
  };
}
