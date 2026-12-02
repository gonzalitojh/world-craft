/**
 * Dataset determinista del spike.
 *
 * Genera escenas reproducibles de 1.000, 2.000 y 5.000 operaciones, una de
 * 10.000 sellos y la escena mínima de aceptación (terreno, agua, bosque,
 * montaña, camino y etiqueta). Todo se deriva de una semilla entera: repetir la
 * generación produce el mismo JSON y los mismos píxeles.
 */
import {
  RASTER_DOCUMENT_SCHEMA,
  RASTER_DOCUMENT_VERSION,
  RASTER_DOCUMENT_LIMITS,
  RASTER_LAYER_IDS,
  createDefaultRasterLayers,
  type RasterBrushOperation,
  type RasterDocument,
  type RasterLabelOperation,
  type RasterLayerId,
  type RasterOperation,
  type RasterPathOperation,
  type RasterPoint,
  type RasterRect,
  type RasterStampKind,
  type RasterStampOperation,
} from './contracts';
import { operationBounds, unionRect } from './geometry';
import { RASTER_SCENE_COLORS } from './paint';
import { createRandom, hashString, type RasterRandom } from './random';

/** Escenas de laboratorio disponibles. */
export const RASTER_SCENE_IDS = [
  'minimal',
  'strokes-1k',
  'strokes-2k',
  'strokes-5k',
  'stamps-10k',
] as const;

/** Identificador de escena. */
export type RasterSceneId = (typeof RASTER_SCENE_IDS)[number];

/** Metadatos de una escena para la UI y las pruebas. */
export interface RasterSceneDescriptor {
  readonly id: RasterSceneId;
  readonly operationCount: number;
  readonly brushCount: number;
  readonly stampCount: number;
  readonly pathCount: number;
  readonly labelCount: number;
}

/** Catálogo de escenas. */
export const RASTER_SCENES: Readonly<
  Record<RasterSceneId, RasterSceneDescriptor>
> = {
  minimal: {
    id: 'minimal',
    operationCount: 6,
    brushCount: 2,
    stampCount: 2,
    pathCount: 1,
    labelCount: 1,
  },
  'strokes-1k': {
    id: 'strokes-1k',
    operationCount: 1_000,
    brushCount: 760,
    stampCount: 160,
    pathCount: 50,
    labelCount: 30,
  },
  'strokes-2k': {
    id: 'strokes-2k',
    operationCount: 2_000,
    brushCount: 1_520,
    stampCount: 320,
    pathCount: 100,
    labelCount: 60,
  },
  'strokes-5k': {
    id: 'strokes-5k',
    operationCount: 5_000,
    brushCount: 3_800,
    stampCount: 800,
    pathCount: 250,
    labelCount: 150,
  },
  'stamps-10k': {
    id: 'stamps-10k',
    operationCount: 10_080,
    brushCount: 60,
    stampCount: 10_000,
    pathCount: 12,
    labelCount: 8,
  },
};

/** Opciones de generación. */
export interface RasterSceneOptions {
  readonly seed?: number;
  readonly width?: number;
  readonly height?: number;
  readonly documentId?: string;
}

const TERRAIN_PALETTE = [RASTER_SCENE_COLORS.terrain] as const;

const WATER_PALETTE = [RASTER_SCENE_COLORS.water] as const;

const ROAD_PALETTE = [RASTER_SCENE_COLORS.road] as const;

const LABEL_TEXTS = [
  'Aurelia',
  'Vado de Ceniza',
  'Bosque Gris',
  'Monte Alba',
  'Río Lento',
  'Torre del Sur',
  'Pantano de Sal',
  'Valle Hondo',
] as const;

const LABEL_ICONS = ['◆', '▲', '✦', '⌂'] as const;

const LABEL_COLORS = [RASTER_SCENE_COLORS.label] as const;

const LABEL_HALO = RASTER_SCENE_COLORS.halo;

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function randomPoint(
  random: RasterRandom,
  width: number,
  height: number,
  margin: number,
): RasterPoint {
  return {
    x: round(random.float(margin, Math.max(margin, width - margin)), 2),
    y: round(random.float(margin, Math.max(margin, height - margin)), 2),
  };
}

function idFor(sceneId: RasterSceneId, index: number): string {
  return `op-${sceneId}-${String(index).padStart(5, '0')}`;
}

function shuffle<T>(items: T[], random: RasterRandom): void {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const other = random.int(0, index);
    const current = items[index];
    const swap = items[other];

    if (current === undefined || swap === undefined) {
      continue;
    }

    items[index] = swap;
    items[other] = current;
  }
}

interface SceneQuotas {
  readonly terrain: number;
  readonly water: number;
  readonly relief: number;
  readonly vegetation: number;
  readonly routes: number;
  readonly annotations: number;
}

function quotasFor(total: number): SceneQuotas {
  const terrain = Math.round(total * 0.52);
  const water = Math.round(total * 0.24);
  const relief = Math.round(total * 0.08);
  const vegetation = Math.round(total * 0.08);
  const routes = Math.round(total * 0.05);

  return {
    terrain,
    water,
    relief,
    vegetation,
    routes,
    annotations: total - terrain - water - relief - vegetation - routes,
  };
}

function createBrushOperation(
  layerId: 'terrain' | 'water',
  seed: number,
  width: number,
  height: number,
  scale: number,
  random: RasterRandom,
): RasterBrushOperation {
  const size = round(random.float(30, 150) * scale, 2);
  const center = randomPoint(random, width, height, size * 0.6);
  const pointCount = random.int(3, 10);
  const points: RasterPoint[] = [];
  let angle = random.float(0, Math.PI * 2);

  for (let index = 0; index < pointCount; index += 1) {
    angle += random.float(-0.7, 0.7);
    const radius = random.float(size * 0.4, size * 1.8);
    points.push({
      x: round(clamp(center.x + Math.cos(angle) * radius, 0, width), 2),
      y: round(clamp(center.y + Math.sin(angle) * radius, 0, height), 2),
    });
  }

  return {
    kind: 'brush',
    id: '',
    layerId,
    seed,
    points,
    size,
    opacity: round(random.float(0.35, 0.85), 2),
    roughness: round(random.float(0.1, 0.8), 2),
    biomeColor:
      layerId === 'water' && random.chance(0.12)
        ? RASTER_SCENE_COLORS.waterDetail
        : random.pick(layerId === 'terrain' ? TERRAIN_PALETTE : WATER_PALETTE),
  };
}

function createStampOperation(
  stamp: RasterStampKind,
  seed: number,
  width: number,
  height: number,
  scale: number,
  random: RasterRandom,
): RasterStampOperation {
  const size = round(random.float(90, 260) * scale, 2);
  const margin = size * 0.7;

  return {
    kind: 'stamp',
    id: '',
    layerId: stamp === 'forest' ? 'vegetation' : 'relief',
    seed,
    stamp,
    x: round(random.float(margin, Math.max(margin, width - margin)), 2),
    y: round(random.float(margin, Math.max(margin, height - margin)), 2),
    size,
    rotation: round(random.float(0, Math.PI * 2), 4),
    variant: random.int(0, 2),
  };
}

function createPathOperation(
  seed: number,
  width: number,
  height: number,
  scale: number,
  random: RasterRandom,
): RasterPathOperation {
  const start = randomPoint(random, width, height, 60 * scale);
  const points: RasterPoint[] = [start];
  let angle = random.float(0, Math.PI * 2);
  let x = start.x;
  let y = start.y;

  for (let index = 0; index < random.int(2, 6); index += 1) {
    angle += random.float(-0.9, 0.9);
    x = clamp(x + Math.cos(angle) * random.float(40, 190) * scale, 0, width);
    y = clamp(y + Math.sin(angle) * random.float(40, 190) * scale, 0, height);
    points.push({ x: round(x, 2), y: round(y, 2) });
  }

  return {
    kind: 'path',
    id: '',
    layerId: 'routes',
    seed,
    points,
    width: round(random.float(6, 22) * scale, 2),
    color: random.pick(ROAD_PALETTE),
    rank: random.chance(0.25) ? 'primary' : 'secondary',
  };
}

function createLabelOperation(
  seed: number,
  width: number,
  height: number,
  scale: number,
  random: RasterRandom,
): RasterLabelOperation {
  const role = random.chance(0.15) ? 'icon' : 'label';
  const point = randomPoint(random, width, height, 80 * scale);

  return {
    kind: 'label',
    id: '',
    layerId: 'annotations',
    seed,
    text: random.pick(role === 'icon' ? LABEL_ICONS : LABEL_TEXTS),
    x: point.x,
    y: point.y,
    size: round(random.float(28, 64) * scale, 2),
    color: random.pick(LABEL_COLORS),
    role,
    halo: LABEL_HALO,
  };
}

function nextSeed(random: RasterRandom): number {
  return random.int(0, 0xffff_ffff);
}

function assignIds(
  operations: RasterOperation[],
  sceneId: RasterSceneId,
): readonly RasterOperation[] {
  return operations.map((operation, index) => ({
    ...operation,
    id: idFor(sceneId, index),
  }));
}

function generateStrokeScene(
  sceneId: RasterSceneId,
  total: number,
  width: number,
  height: number,
  scale: number,
  random: RasterRandom,
): readonly RasterOperation[] {
  const quotas = quotasFor(total);
  const operations: RasterOperation[] = [];

  for (let index = 0; index < quotas.terrain; index += 1) {
    operations.push(
      createBrushOperation(
        'terrain',
        nextSeed(random),
        width,
        height,
        scale,
        random,
      ),
    );
  }

  for (let index = 0; index < quotas.water; index += 1) {
    operations.push(
      createBrushOperation(
        'water',
        nextSeed(random),
        width,
        height,
        scale,
        random,
      ),
    );
  }

  for (let index = 0; index < quotas.relief; index += 1) {
    operations.push(
      createStampOperation(
        'mountain',
        nextSeed(random),
        width,
        height,
        scale,
        random,
      ),
    );
  }

  for (let index = 0; index < quotas.vegetation; index += 1) {
    operations.push(
      createStampOperation(
        'forest',
        nextSeed(random),
        width,
        height,
        scale,
        random,
      ),
    );
  }

  for (let index = 0; index < quotas.routes; index += 1) {
    operations.push(
      createPathOperation(nextSeed(random), width, height, scale, random),
    );
  }

  for (let index = 0; index < quotas.annotations; index += 1) {
    operations.push(
      createLabelOperation(nextSeed(random), width, height, scale, random),
    );
  }

  shuffle(operations, random);
  return assignIds(operations, sceneId);
}

function generateStampScene(
  sceneId: RasterSceneId,
  width: number,
  height: number,
  scale: number,
  random: RasterRandom,
): readonly RasterOperation[] {
  const operations: RasterOperation[] = [];

  for (let index = 0; index < 5_000; index += 1) {
    operations.push(
      createStampOperation(
        'forest',
        nextSeed(random),
        width,
        height,
        scale,
        random,
      ),
    );
    operations.push(
      createStampOperation(
        'mountain',
        nextSeed(random),
        width,
        height,
        scale,
        random,
      ),
    );
  }

  for (let index = 0; index < 40; index += 1) {
    operations.push(
      createBrushOperation(
        'terrain',
        nextSeed(random),
        width,
        height,
        scale,
        random,
      ),
    );
  }

  for (let index = 0; index < 20; index += 1) {
    operations.push(
      createBrushOperation(
        'water',
        nextSeed(random),
        width,
        height,
        scale,
        random,
      ),
    );
  }

  for (let index = 0; index < 12; index += 1) {
    operations.push(
      createPathOperation(nextSeed(random), width, height, scale, random),
    );
  }

  for (let index = 0; index < 8; index += 1) {
    operations.push(
      createLabelOperation(nextSeed(random), width, height, scale, random),
    );
  }

  shuffle(operations, random);
  return assignIds(operations, sceneId);
}

function generateMinimalScene(
  width: number,
  height: number,
  scale: number,
): readonly RasterOperation[] {
  const center: RasterPoint = { x: width / 2, y: height / 2 };
  const operations: readonly RasterOperation[] = [
    {
      kind: 'brush',
      id: 'minimal-terrain',
      layerId: 'terrain',
      seed: 1_001,
      points: [
        { x: round(width * 0.2, 2), y: round(height * 0.62, 2) },
        { x: round(width * 0.34, 2), y: round(height * 0.55, 2) },
        { x: round(width * 0.48, 2), y: round(height * 0.66, 2) },
        { x: round(width * 0.62, 2), y: round(height * 0.58, 2) },
      ],
      size: round(170 * scale, 2),
      opacity: 0.72,
      roughness: 0.45,
      biomeColor: RASTER_SCENE_COLORS.terrain,
    },
    {
      kind: 'brush',
      id: 'minimal-water',
      layerId: 'water',
      seed: 1_002,
      points: [
        { x: round(width * 0.52, 2), y: round(height * 0.72, 2) },
        { x: round(width * 0.6, 2), y: round(height * 0.7, 2) },
        { x: round(width * 0.68, 2), y: round(height * 0.75, 2) },
        { x: round(width * 0.76, 2), y: round(height * 0.71, 2) },
      ],
      size: round(120 * scale, 2),
      opacity: 0.8,
      roughness: 0.25,
      biomeColor: RASTER_SCENE_COLORS.water,
    },
    {
      kind: 'stamp',
      id: 'minimal-forest',
      layerId: 'vegetation',
      seed: 1_003,
      stamp: 'forest',
      x: round(width * 0.64, 2),
      y: round(height * 0.36, 2),
      size: round(230 * scale, 2),
      rotation: 0.2,
      variant: 0,
    },
    {
      kind: 'stamp',
      id: 'minimal-mountain',
      layerId: 'relief',
      seed: 1_004,
      stamp: 'mountain',
      x: round(width * 0.34, 2),
      y: round(height * 0.32, 2),
      size: round(260 * scale, 2),
      rotation: -0.15,
      variant: 1,
    },
    {
      kind: 'path',
      id: 'minimal-road',
      layerId: 'routes',
      seed: 1_005,
      points: [
        { x: round(width * 0.18, 2), y: round(height * 0.82, 2) },
        { x: round(width * 0.36, 2), y: round(height * 0.74, 2) },
        { x: center.x, y: round(height * 0.68, 2) },
        { x: round(width * 0.72, 2), y: round(height * 0.62, 2) },
        { x: round(width * 0.86, 2), y: round(height * 0.56, 2) },
      ],
      width: round(14 * scale, 2),
      color: RASTER_SCENE_COLORS.road,
      rank: 'primary',
    },
    {
      kind: 'label',
      id: 'minimal-label',
      layerId: 'annotations',
      seed: 1_006,
      text: 'Aurelia',
      x: center.x,
      y: round(height * 0.18, 2),
      size: round(72 * scale, 2),
      color: RASTER_SCENE_COLORS.label,
      role: 'label',
      halo: LABEL_HALO,
    },
  ];

  return operations;
}

/**
 * Genera una escena completa.
 *
 * El tamaño por defecto es 2048×1152; al indicar solo el ancho se mantiene la
 * proporción 16:9. Las coordenadas y tamaños se escalan con el documento.
 */
export function generateScene(
  sceneId: RasterSceneId,
  options: RasterSceneOptions = {},
): RasterDocument {
  const scene = RASTER_SCENES[sceneId];
  const width = options.width ?? 2_048;
  const height = options.height ?? Math.round((width * 9) / 16);

  if (!(width > 0) || !(height > 0)) {
    throw new Error('El tamaño de la escena debe ser positivo.');
  }

  const seed = options.seed ?? (hashString(sceneId) ^ 0x9e37_79b9) >>> 0;
  const random = createRandom(seed);
  const scale = width / 2_048;
  const operations =
    sceneId === 'minimal'
      ? generateMinimalScene(width, height, scale)
      : sceneId === 'stamps-10k'
        ? generateStampScene(sceneId, width, height, scale, random)
        : generateStrokeScene(
            sceneId,
            scene.operationCount,
            width,
            height,
            scale,
            random,
          );

  return {
    schema: RASTER_DOCUMENT_SCHEMA,
    version: RASTER_DOCUMENT_VERSION,
    id: options.documentId ?? `raster-spike-${sceneId}`,
    name: `Synthetic ${sceneId}`,
    width,
    height,
    layers: createDefaultRasterLayers(),
    operations,
  };
}

/** Estadísticas de una escena; la UI las muestra y las pruebas las comprueban. */
export interface RasterSceneStatistics {
  readonly operations: number;
  readonly brushes: number;
  readonly stamps: number;
  readonly paths: number;
  readonly labels: number;
  readonly byLayer: Readonly<Record<RasterLayerId, number>>;
  readonly bounds: RasterRect | null;
}

/** Cuenta operaciones por tipo y capa y calcula el bbox total. */
export function sceneStatistics(
  document: RasterDocument,
): RasterSceneStatistics {
  const byLayer: Record<RasterLayerId, number> = {
    terrain: 0,
    water: 0,
    relief: 0,
    vegetation: 0,
    routes: 0,
    annotations: 0,
  };
  let brushes = 0;
  let stamps = 0;
  let paths = 0;
  let labels = 0;
  let bounds: RasterRect | null = null;

  for (const operation of document.operations) {
    byLayer[operation.layerId] += 1;
    bounds = unionRect(bounds, operationBounds(operation));

    switch (operation.kind) {
      case 'brush':
        brushes += 1;
        break;
      case 'stamp':
        stamps += 1;
        break;
      case 'path':
        paths += 1;
        break;
      case 'label':
        labels += 1;
        break;
    }
  }

  return {
    operations: document.operations.length,
    brushes,
    stamps,
    paths,
    labels,
    byLayer,
    bounds,
  };
}

/** Comprueba que una escena no supera el límite de operaciones del esquema. */
export function isSceneWithinLimits(document: RasterDocument): boolean {
  return (
    document.operations.length <= RASTER_DOCUMENT_LIMITS.maxOperations &&
    RASTER_LAYER_IDS.every((id) => byLayerHas(document, id))
  );
}

function byLayerHas(document: RasterDocument, layerId: RasterLayerId): boolean {
  return document.layers.some((layer) => layer.id === layerId);
}
