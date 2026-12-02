import { describe, expect, it } from 'vitest';

import {
  RASTER_SCENES,
  RASTER_SCENE_IDS,
  generateScene,
  isSceneWithinLimits,
  sceneStatistics,
} from '@/renderer/raster-spike/dataset';
import { RASTER_LAYER_IDS } from '@/renderer/raster-spike/contracts';
import {
  RASTER_BACKGROUND_COLOR,
  RASTER_SCENE_COLORS,
} from '@/renderer/raster-spike/paint';
import {
  operationBounds,
  rectsIntersect,
} from '@/renderer/raster-spike/geometry';

describe('dataset determinista', () => {
  it('genera la misma escena con la misma semilla', () => {
    const first = generateScene('strokes-1k', { seed: 1_234 });
    const second = generateScene('strokes-1k', { seed: 1_234 });

    expect(first).toEqual(second);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('cambia los datos al cambiar la semilla', () => {
    const first = generateScene('strokes-1k', { seed: 1 });
    const second = generateScene('strokes-1k', { seed: 2 });

    expect(first.operations[0]).not.toEqual(second.operations[0]);
  });

  it('respeta el número exacto de operaciones de cada escena de trazos', () => {
    for (const sceneId of ['strokes-1k', 'strokes-2k', 'strokes-5k'] as const) {
      const document = generateScene(sceneId);
      expect(document.operations).toHaveLength(
        RASTER_SCENES[sceneId].operationCount,
      );
    }
  });

  it('genera 10.000 sellos repartidos por las seis capas', () => {
    const document = generateScene('stamps-10k');
    const stats = sceneStatistics(document);

    expect(stats.stamps).toBe(10_000);
    expect(stats.operations).toBe(RASTER_SCENES['stamps-10k'].operationCount);
    expect(stats.brushes).toBe(60);
    expect(stats.paths).toBe(12);
    expect(stats.labels).toBe(8);

    for (const layerId of RASTER_LAYER_IDS) {
      expect(stats.byLayer[layerId]).toBeGreaterThan(0);
    }
  });

  it('incluye la escena mínima de aceptación con sus seis operaciones', () => {
    const document = generateScene('minimal');
    const operations = document.operations;

    expect(operations).toHaveLength(6);
    expect(operations.map((operation) => operation.kind)).toEqual([
      'brush',
      'brush',
      'stamp',
      'stamp',
      'path',
      'label',
    ]);
    expect(
      operations.filter((operation) => operation.kind === 'stamp'),
    ).toEqual([
      expect.objectContaining({ stamp: 'forest', layerId: 'vegetation' }),
      expect.objectContaining({ stamp: 'mountain', layerId: 'relief' }),
    ]);
    expect(sceneStatistics(document).byLayer).toMatchObject({
      terrain: 1,
      water: 1,
      relief: 1,
      vegetation: 1,
      routes: 1,
      annotations: 1,
    });
  });

  it('asigna identificadores únicos y semillas enteras', () => {
    const document = generateScene('strokes-2k');
    const ids = new Set(document.operations.map((operation) => operation.id));

    expect(ids.size).toBe(document.operations.length);

    for (const operation of document.operations) {
      expect(Number.isInteger(operation.seed)).toBe(true);
      expect(operation.seed).toBeGreaterThanOrEqual(0);
      expect(operation.seed).toBeLessThanOrEqual(0xffff_ffff);
    }
  });

  it('mantiene puntos y centros dentro del documento', () => {
    for (const sceneId of RASTER_SCENE_IDS) {
      const document = generateScene(sceneId);

      for (const operation of document.operations) {
        if (operation.kind === 'brush' || operation.kind === 'path') {
          for (const point of operation.points) {
            expect(point.x).toBeGreaterThanOrEqual(0);
            expect(point.x).toBeLessThanOrEqual(document.width);
            expect(point.y).toBeGreaterThanOrEqual(0);
            expect(point.y).toBeLessThanOrEqual(document.height);
          }
        } else {
          expect(operation.x).toBeGreaterThanOrEqual(0);
          expect(operation.x).toBeLessThanOrEqual(document.width);
          expect(operation.y).toBeGreaterThanOrEqual(0);
          expect(operation.y).toBeLessThanOrEqual(document.height);
        }
      }
    }
  });

  it('deriva bboxes que intersectan el documento', () => {
    const document = generateScene('strokes-1k');
    const documentBounds = {
      x: 0,
      y: 0,
      width: document.width,
      height: document.height,
    };

    for (const operation of document.operations) {
      expect(rectsIntersect(operationBounds(operation), documentBounds)).toBe(
        true,
      );
    }
  });

  it('escala las escenas al documento de 4096 px', () => {
    const standard = generateScene('minimal');
    const detailed = generateScene('minimal', { width: 4_096 });

    expect(detailed.width).toBe(4_096);
    expect(detailed.height).toBe(2_304);

    const standardStamp = standard.operations.find(
      (operation) => operation.kind === 'stamp',
    );
    const detailedStamp = detailed.operations.find(
      (operation) => operation.kind === 'stamp',
    );

    expect(detailedStamp?.size).toBeCloseTo((standardStamp?.size ?? 0) * 2, 1);
  });

  it('usa la paleta vinculante del contrato UI en ambos temas', () => {
    const document = generateScene('strokes-1k');
    const colors = (kind: string): readonly string[] => [
      ...new Set(
        document.operations
          .filter((operation) => operation.kind === kind)
          .map((operation) => {
            switch (operation.kind) {
              case 'brush':
                return operation.biomeColor;
              case 'path':
                return operation.color;
              case 'label':
                return operation.color;
              default:
                return '';
            }
          })
          .filter((color) => color !== ''),
      ),
    ];

    expect(colors('brush')).toEqual(
      expect.arrayContaining([
        RASTER_SCENE_COLORS.terrain,
        RASTER_SCENE_COLORS.water,
      ]),
    );
    expect(colors('path')).toEqual([RASTER_SCENE_COLORS.road]);
    expect(colors('label')).toEqual([RASTER_SCENE_COLORS.label]);
    expect(RASTER_BACKGROUND_COLOR).toBe(RASTER_SCENE_COLORS.background);
  });

  it('no supera los límites del esquema', () => {
    for (const sceneId of RASTER_SCENE_IDS) {
      expect(isSceneWithinLimits(generateScene(sceneId))).toBe(true);
    }
  });
});
