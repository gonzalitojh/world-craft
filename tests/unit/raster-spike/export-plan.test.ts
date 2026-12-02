import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MAX_EXPORT_PIXELS,
  MAX_SVG_BYTES,
  availablePngScales,
  checkSvgBudget,
  exportFileName,
  planPngExport,
} from '@/renderer/raster-spike/export-plan';

const STANDARD = { width: 2_048, height: 1_152 };
const DETAILED = { width: 4_096, height: 2_304 };

describe('plan de exportación', () => {
  it('permite 1x, 2x y 4x en 2048 si caben en 40 MPx', () => {
    for (const scale of [1, 2, 4] as const) {
      const plan = planPngExport({ ...STANDARD, scale });

      expect(plan.allowed).toBe(true);
      expect(plan.reason).toBe('ok');
      expect(plan.width).toBe(STANDARD.width * scale);
      expect(plan.height).toBe(STANDARD.height * scale);
    }

    expect(availablePngScales(STANDARD.width, STANDARD.height)).toEqual([
      1, 2, 4,
    ]);
    expect(planPngExport({ ...STANDARD, scale: 4 }).pixels).toBe(37_748_736);
    expect(DEFAULT_MAX_EXPORT_PIXELS).toBe(40_000_000);
  });

  it('rechaza 4x en 4096 por el tope de píxeles', () => {
    const plan = planPngExport({ ...DETAILED, scale: 4 });

    expect(plan.allowed).toBe(false);
    expect(plan.reason).toBe('pixel-budget');
    expect(plan.pixels).toBe(150_994_944);
    expect(availablePngScales(DETAILED.width, DETAILED.height)).toEqual([1, 2]);
  });

  it('respeta un tope de píxeles más bajo', () => {
    expect(
      planPngExport({ ...STANDARD, scale: 1, maxPixels: 2_000_000 }),
    ).toMatchObject({ allowed: false, reason: 'pixel-budget' });
    expect(
      planPngExport({ ...STANDARD, scale: 1, maxPixels: 2_500_000 }),
    ).toMatchObject({ allowed: true, reason: 'ok' });
  });

  it('rechaza escalas no admitidas y tamaños inválidos', () => {
    expect(planPngExport({ ...STANDARD, scale: 3 })).toMatchObject({
      allowed: false,
      reason: 'unsupported-scale',
    });
    expect(planPngExport({ width: 0, height: 100, scale: 1 })).toMatchObject({
      allowed: false,
      reason: 'invalid-size',
    });
    expect(planPngExport({ width: 10.5, height: 100, scale: 1 })).toMatchObject(
      { allowed: false, reason: 'invalid-size' },
    );
  });

  it('aplica el presupuesto de 16 MiB al SVG', () => {
    expect(checkSvgBudget(MAX_SVG_BYTES)).toMatchObject({
      allowed: true,
      reason: 'ok',
    });
    expect(checkSvgBudget(MAX_SVG_BYTES + 1)).toMatchObject({
      allowed: false,
      reason: 'byte-budget',
    });
    expect(checkSvgBudget(1_000, 999)).toMatchObject({
      allowed: false,
      reason: 'byte-budget',
    });
  });

  it('genera nombres seguros y deterministas', () => {
    const name = exportFileName({
      format: 'png',
      engine: 'canvas2d',
      ...STANDARD,
      scale: 2,
      documentName: '../../Aurelia Ñandú',
    });

    expect(name).toBe(
      'world-craft-raster-spike-aurelia-nandu-canvas2d-2048x1152-2x.png',
    );
    expect(name).not.toContain('/');
    expect(name).not.toContain('\\');
    expect(name).not.toContain('..');

    expect(
      exportFileName({
        format: 'svg',
        engine: 'webgl2',
        ...DETAILED,
      }),
    ).toBe('world-craft-raster-spike-map-webgl2-4096x2304.svg');
  });

  it('ignora la escala en SVG y en escalas inválidas', () => {
    const svg = exportFileName({
      format: 'svg',
      engine: 'canvas2d',
      ...STANDARD,
      scale: 4,
    });
    const invalid = exportFileName({
      format: 'png',
      engine: 'canvas2d',
      ...STANDARD,
      scale: 3,
    });

    expect(svg).not.toContain('-4x');
    expect(invalid).not.toContain('-3x');
  });
});
