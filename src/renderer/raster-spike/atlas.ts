/**
 * Atlas procedural de sellos del spike.
 *
 * Genera tres variantes de bosque y tres de montaña a 512² con funciones puras
 * de píxeles y un PRNG con semilla. No usa assets externos, ni Canvas, ni
 * librerías de terceros: el resultado es un `Uint8ClampedArray` RGBA que se
 * puede subir a una textura WebGL o volcar en un canvas 2D.
 *
 * La tira resultante es horizontal: `variants` celdas de `size × size`.
 */
import type { RasterStampKind } from './contracts';
import { RASTER_SCENE_COLORS, hexToRgb } from './paint';
import { createRandom, hashString, type RasterRandom } from './random';

/** Lado de cada sello del atlas. */
export const ATLAS_STAMP_SIZE = 512;

/** Variantes por tipo de sello. */
export const ATLAS_VARIANTS = 3;

/** Semilla base del atlas; cambiarla cambia todos los sellos. */
export const ATLAS_SEED = 0x51a7_c0de;

/** Máscara de píxeles RGBA de una tira de sellos. */
export interface RasterAtlasSheet {
  readonly kind: RasterStampKind;
  readonly size: number;
  readonly variants: number;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}

/** Región normalizada de una variante para muestrear en WebGL. */
export interface RasterAtlasRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

interface Surface {
  readonly size: number;
  readonly data: Uint8ClampedArray;
}

interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

interface Vec2 {
  readonly x: number;
  readonly y: number;
}

function color(hex: string, alpha = 1): Rgba {
  const rgb = hexToRgb(hex);

  if (rgb === null) {
    throw new Error(`Color de atlas no válido: ${hex}`);
  }

  return {
    r: Math.round(rgb.r * 255),
    g: Math.round(rgb.g * 255),
    b: Math.round(rgb.b * 255),
    a: alpha,
  };
}

function createSurface(size: number): Surface {
  return { size, data: new Uint8ClampedArray(size * size * 4) };
}

function blendPixel(surface: Surface, x: number, y: number, rgba: Rgba): void {
  if (x < 0 || y < 0 || x >= surface.size || y >= surface.size) {
    return;
  }

  const index = (y * surface.size + x) * 4;
  const data = surface.data;
  const sourceAlpha = Math.min(1, Math.max(0, rgba.a));
  const destinationAlpha = (data[index + 3] ?? 0) / 255;

  if (sourceAlpha <= 0) {
    return;
  }

  const outAlpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha);

  if (outAlpha <= 0) {
    return;
  }

  const destinationWeight = destinationAlpha * (1 - sourceAlpha);

  data[index] = Math.round(
    (rgba.r * sourceAlpha + (data[index] ?? 0) * destinationWeight) / outAlpha,
  );
  data[index + 1] = Math.round(
    (rgba.g * sourceAlpha + (data[index + 1] ?? 0) * destinationWeight) /
      outAlpha,
  );
  data[index + 2] = Math.round(
    (rgba.b * sourceAlpha + (data[index + 2] ?? 0) * destinationWeight) /
      outAlpha,
  );
  data[index + 3] = Math.round(outAlpha * 255);
}

function fillCircle(
  surface: Surface,
  centerX: number,
  centerY: number,
  radius: number,
  rgba: Rgba,
): void {
  const minX = Math.floor(centerX - radius - 1);
  const maxX = Math.ceil(centerX + radius + 1);
  const minY = Math.floor(centerY - radius - 1);
  const maxY = Math.ceil(centerY + radius + 1);

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const distance = Math.hypot(x + 0.5 - centerX, y + 0.5 - centerY);
      const coverage = Math.min(1, Math.max(0, radius + 0.5 - distance));

      if (coverage > 0) {
        blendPixel(surface, x, y, { ...rgba, a: rgba.a * coverage });
      }
    }
  }
}

function fillRect(
  surface: Surface,
  x: number,
  y: number,
  width: number,
  height: number,
  rgba: Rgba,
): void {
  for (let row = Math.floor(y); row < Math.ceil(y + height); row += 1) {
    for (
      let column = Math.floor(x);
      column < Math.ceil(x + width);
      column += 1
    ) {
      blendPixel(surface, column, row, rgba);
    }
  }
}

function pointInTriangle(point: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const sign = (p1: Vec2, p2: Vec2, p3: Vec2): number =>
    (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  const d1 = sign(point, a, b);
  const d2 = sign(point, b, c);
  const d3 = sign(point, c, a);
  const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;

  return !(hasNegative && hasPositive);
}

function fillTriangle(
  surface: Surface,
  a: Vec2,
  b: Vec2,
  c: Vec2,
  rgba: Rgba,
): void {
  const minX = Math.floor(Math.min(a.x, b.x, c.x));
  const maxX = Math.ceil(Math.max(a.x, b.x, c.x));
  const minY = Math.floor(Math.min(a.y, b.y, c.y));
  const maxY = Math.ceil(Math.max(a.y, b.y, c.y));
  const offsets = [0.25, 0.75];

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      let hits = 0;

      for (const offsetY of offsets) {
        for (const offsetX of offsets) {
          if (pointInTriangle({ x: x + offsetX, y: y + offsetY }, a, b, c)) {
            hits += 1;
          }
        }
      }

      if (hits > 0) {
        blendPixel(surface, x, y, {
          ...rgba,
          a: (rgba.a * hits) / 4,
        });
      }
    }
  }
}

function strokeSegment(
  surface: Surface,
  start: Vec2,
  end: Vec2,
  width: number,
  rgba: Rgba,
): void {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const steps = Math.max(1, Math.ceil(length / 2));

  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    fillCircle(
      surface,
      start.x + (end.x - start.x) * t,
      start.y + (end.y - start.y) * t,
      width / 2,
      rgba,
    );
  }
}

const FOREST_DARK = '#243f32';
const FOREST_MID = RASTER_SCENE_COLORS.forest;
const FOREST_LIGHT = '#356b52';
const FOREST_HIGHLIGHT = '#3f7a5e';
const FOREST_AUTUMN = '#4a5b3a';
const TRUNK = '#5a4632';

function drawBroadleaf(surface: Surface, random: RasterRandom): void {
  const centerX = 256 + random.float(-8, 8);
  const centerY = 230 + random.float(-8, 8);
  const baseRadius = 112;

  fillRect(surface, 244, 330, 26, 130, color(TRUNK, 0.95));
  fillCircle(
    surface,
    centerX,
    centerY,
    baseRadius + 14,
    color(FOREST_DARK, 0.55),
  );

  for (let index = 0; index < 9; index += 1) {
    const angle = (index / 9) * Math.PI * 2 + random.float(-0.2, 0.2);
    const distance = baseRadius * random.float(0.35, 0.72);
    fillCircle(
      surface,
      centerX + Math.cos(angle) * distance,
      centerY + Math.sin(angle) * distance,
      baseRadius * random.float(0.42, 0.58),
      color(index % 3 === 0 ? FOREST_MID : FOREST_LIGHT, 0.9),
    );
  }

  for (let index = 0; index < 5; index += 1) {
    fillCircle(
      surface,
      centerX + random.float(-70, 70),
      centerY - random.float(10, 80),
      random.float(14, 26),
      color(FOREST_HIGHLIGHT, 0.7),
    );
  }
}

function drawConifer(surface: Surface, random: RasterRandom): void {
  fillRect(surface, 246, 360, 20, 104, color(TRUNK, 0.95));

  const layers = [
    { y: 60, half: 100, bottom: 250 },
    { y: 160, half: 142, bottom: 336 },
    { y: 250, half: 178, bottom: 430 },
  ] as const;

  for (const [index, layer] of layers.entries()) {
    const peak = {
      x: 256 + random.float(-8, 8),
      y: layer.y + random.float(-6, 6),
    };
    fillTriangle(
      surface,
      peak,
      { x: 256 - layer.half, y: layer.bottom },
      { x: 256 + layer.half, y: layer.bottom },
      color(
        index === 0 ? FOREST_LIGHT : index === 1 ? FOREST_MID : FOREST_DARK,
        0.95,
      ),
    );
    fillTriangle(
      surface,
      peak,
      { x: 256 - layer.half, y: layer.bottom },
      { x: 256, y: layer.bottom },
      color(FOREST_DARK, 0.25),
    );
  }

  strokeSegment(
    surface,
    { x: 256, y: 90 },
    { x: 256, y: 410 },
    6,
    color(FOREST_HIGHLIGHT, 0.25),
  );
}

function drawMixedForest(surface: Surface, random: RasterRandom): void {
  fillRect(surface, 246, 330, 24, 126, color(TRUNK, 0.95));

  for (let index = 0; index < 7; index += 1) {
    const angle = (index / 7) * Math.PI * 2 + random.float(-0.3, 0.3);
    const distance = random.float(40, 96);
    fillCircle(
      surface,
      256 + Math.cos(angle) * distance,
      240 + Math.sin(angle) * distance,
      random.float(48, 72),
      color(index % 4 === 0 ? FOREST_AUTUMN : FOREST_MID, 0.88),
    );
  }

  const peak = { x: 256 + random.float(-6, 6), y: 92 };
  fillTriangle(
    surface,
    peak,
    { x: 156, y: 300 },
    { x: 356, y: 300 },
    color(FOREST_DARK, 0.85),
  );
  fillCircle(
    surface,
    230 + random.float(-8, 8),
    190,
    58,
    color(FOREST_LIGHT, 0.75),
  );
  fillCircle(surface, 292, 206, 50, color(FOREST_HIGHLIGHT, 0.55));
}

function drawForestVariant(
  surface: Surface,
  variant: number,
  random: RasterRandom,
): void {
  switch (variant % ATLAS_VARIANTS) {
    case 0:
      drawBroadleaf(surface, random);
      break;
    case 1:
      drawConifer(surface, random);
      break;
    default:
      drawMixedForest(surface, random);
      break;
  }
}

const MOUNTAIN_DARK = '#4c524d';
const MOUNTAIN_MID = RASTER_SCENE_COLORS.mountain;
const MOUNTAIN_LIGHT = '#7c847e';
const MOUNTAIN_SNOW = RASTER_SCENE_COLORS.halo;

function drawMountainPeak(
  surface: Surface,
  peak: Vec2,
  left: Vec2,
  right: Vec2,
  random: RasterRandom,
): void {
  const outline = random.float(-4, 4);
  const shiftedPeak = { x: peak.x + outline, y: peak.y };

  fillTriangle(surface, shiftedPeak, left, right, color(MOUNTAIN_MID, 0.96));
  fillTriangle(
    surface,
    shiftedPeak,
    left,
    { x: (left.x + right.x) / 2, y: right.y },
    color(MOUNTAIN_DARK, 0.55),
  );
  fillTriangle(
    surface,
    shiftedPeak,
    { x: (left.x + right.x) / 2, y: right.y },
    right,
    color(MOUNTAIN_LIGHT, 0.35),
  );

  const snowWidth = (right.x - left.x) * 0.22;
  const snowBottom = peak.y + (right.y - peak.y) * 0.3;
  fillTriangle(
    surface,
    shiftedPeak,
    { x: peak.x - snowWidth, y: snowBottom },
    { x: peak.x + snowWidth, y: snowBottom },
    color(MOUNTAIN_SNOW, 0.96),
  );
}

function drawSingleMountain(surface: Surface, random: RasterRandom): void {
  drawMountainPeak(
    surface,
    { x: 256, y: 64 },
    { x: 56, y: 456 },
    { x: 456, y: 456 },
    random,
  );
}

function drawTwinMountain(surface: Surface, random: RasterRandom): void {
  drawMountainPeak(
    surface,
    { x: 176, y: 100 },
    { x: 28, y: 452 },
    { x: 336, y: 452 },
    random,
  );
  drawMountainPeak(
    surface,
    { x: 360, y: 150 },
    { x: 220, y: 452 },
    { x: 492, y: 452 },
    random,
  );
}

function drawRidge(surface: Surface, random: RasterRandom): void {
  drawMountainPeak(
    surface,
    { x: 130, y: 190 },
    { x: 18, y: 456 },
    { x: 250, y: 456 },
    random,
  );
  drawMountainPeak(
    surface,
    { x: 268, y: 96 },
    { x: 140, y: 456 },
    { x: 396, y: 456 },
    random,
  );
  drawMountainPeak(
    surface,
    { x: 390, y: 210 },
    { x: 280, y: 456 },
    { x: 500, y: 456 },
    random,
  );
}

function drawMountainVariant(
  surface: Surface,
  variant: number,
  random: RasterRandom,
): void {
  switch (variant % ATLAS_VARIANTS) {
    case 0:
      drawSingleMountain(surface, random);
      break;
    case 1:
      drawTwinMountain(surface, random);
      break;
    default:
      drawRidge(surface, random);
      break;
  }
}

/** Genera la tira de sellos de un tipo. */
export function createAtlasSheet(kind: RasterStampKind): RasterAtlasSheet {
  const size = ATLAS_STAMP_SIZE;
  const width = size * ATLAS_VARIANTS;
  const rgba = new Uint8ClampedArray(width * size * 4);

  for (let variant = 0; variant < ATLAS_VARIANTS; variant += 1) {
    const surface = createSurface(size);
    const random = createRandom(
      (ATLAS_SEED ^ hashString(`${kind}-${variant}`)) >>> 0,
    );

    if (kind === 'forest') {
      drawForestVariant(surface, variant, random);
    } else {
      drawMountainVariant(surface, variant, random);
    }

    rgba.set(surface.data, variant * size * size * 4);
  }

  return { kind, size, variants: ATLAS_VARIANTS, width, height: size, rgba };
}

/** Región normalizada de una variante dentro de la tira. */
export function atlasVariantRegion(
  sheet: RasterAtlasSheet,
  variant: number,
): RasterAtlasRegion {
  const safeVariant = Math.min(
    sheet.variants - 1,
    Math.max(0, Math.trunc(variant)),
  );
  const x = safeVariant * sheet.size;

  return {
    x,
    y: 0,
    width: sheet.size,
    height: sheet.height,
    u0: x / sheet.width,
    v0: 0,
    u1: (x + sheet.size) / sheet.width,
    v1: 1,
  };
}

/** FNV-1a hexadecimal del atlas; sirve para comprobar determinismo. */
export function atlasChecksum(sheet: RasterAtlasSheet): string {
  let hash = 0x811c9dc5;

  for (const byte of sheet.rgba) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Porcentaje de píxeles con algo de opacidad; evita atlas vacíos. */
export function atlasCoverage(sheet: RasterAtlasSheet): number {
  let visible = 0;
  const pixels = sheet.width * sheet.height;

  for (let index = 3; index < sheet.rgba.length; index += 4) {
    if ((sheet.rgba[index] ?? 0) > 8) {
      visible += 1;
    }
  }

  return pixels === 0 ? 0 : visible / pixels;
}
