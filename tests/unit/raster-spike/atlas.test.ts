import { describe, expect, it } from 'vitest';

import {
  ATLAS_STAMP_SIZE,
  ATLAS_VARIANTS,
  atlasChecksum,
  atlasCoverage,
  atlasVariantRegion,
  createAtlasSheet,
} from '@/renderer/raster-spike/atlas';

describe('atlas procedural', () => {
  it('genera una tira de tres variantes de 512 px', () => {
    const forest = createAtlasSheet('forest');

    expect(forest.kind).toBe('forest');
    expect(forest.size).toBe(ATLAS_STAMP_SIZE);
    expect(forest.variants).toBe(ATLAS_VARIANTS);
    expect(forest.width).toBe(ATLAS_STAMP_SIZE * ATLAS_VARIANTS);
    expect(forest.height).toBe(ATLAS_STAMP_SIZE);
    expect(forest.rgba).toHaveLength(forest.width * forest.height * 4);
  });

  it('es determinista y distingue bosque de montaña', () => {
    const firstForest = createAtlasSheet('forest');
    const secondForest = createAtlasSheet('forest');
    const mountain = createAtlasSheet('mountain');

    expect(atlasChecksum(firstForest)).toBe(atlasChecksum(secondForest));
    expect(atlasChecksum(firstForest)).not.toBe(atlasChecksum(mountain));
  });

  it('genera variantes distintas y con cobertura visible', () => {
    const sheet = createAtlasSheet('mountain');
    const checksums = new Set<string>();
    const scratch = {
      ...sheet,
      width: sheet.size,
      height: sheet.size,
    };

    for (let variant = 0; variant < sheet.variants; variant += 1) {
      const data = sheet.rgba.slice(
        variant * sheet.size * sheet.size * 4,
        (variant + 1) * sheet.size * sheet.size * 4,
      );
      checksums.add(
        atlasChecksum({ ...scratch, rgba: data, kind: 'mountain' }),
      );
    }

    expect(checksums.size).toBe(sheet.variants);
    expect(atlasCoverage(sheet)).toBeGreaterThan(0.05);
  });

  it('calcula regiones normalizadas para WebGL', () => {
    const sheet = createAtlasSheet('forest');
    const first = atlasVariantRegion(sheet, 0);
    const last = atlasVariantRegion(sheet, 2);

    expect(first).toMatchObject({
      x: 0,
      y: 0,
      width: 512,
      height: 512,
      u0: 0,
      v0: 0,
    });
    expect(first.u1).toBeCloseTo(1 / 3, 10);
    expect(last.x).toBe(1_024);
    expect(last.u0).toBeCloseTo(2 / 3, 10);
    expect(last.u1).toBeCloseTo(1, 10);
    expect(last.v1).toBe(1);
  });

  it('acota la variante pedida', () => {
    const sheet = createAtlasSheet('forest');

    expect(atlasVariantRegion(sheet, -5).x).toBe(0);
    expect(atlasVariantRegion(sheet, 99).x).toBe(1_024);
  });
});
