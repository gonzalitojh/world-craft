import { describe, expect, it } from 'vitest';

import { MAP_PALETTE_FALLBACK } from '@/renderer/maps/palette';
import {
  MAP_EDITOR_DRAW_MODES,
  MAP_EDITOR_SELECT_FLAGS,
  mapEditorDrawStyleInput,
  mapEditorDrawStyles,
  mapEditorSelectFlags,
  mapEditorSelectStyles,
  normalizeEditorDrawGeometry,
} from '@/renderer/maps/editor/terra-draw';
import { squareRing } from './editor-fixtures';

const input = {
  palette: MAP_PALETTE_FALLBACK,
  fill: MAP_PALETTE_FALLBACK.colors.danger,
  stroke: MAP_PALETTE_FALLBACK.colors.prussian,
  width: 3,
  opacity: 0.6,
};

describe('Terra Draw del editor de mapas', () => {
  it('declara los seis modos del contrato', () => {
    expect([...MAP_EDITOR_DRAW_MODES, 'select']).toEqual([
      'point',
      'linestring',
      'polygon',
      'rectangle',
      'circle',
      'select',
    ]);
  });

  it('resuelve los colores de cada modo con la paleta del tema', () => {
    const point = mapEditorDrawStyles('point', input);

    expect(point.pointColor).toBe(MAP_PALETTE_FALLBACK.colors.danger);
    expect(point.pointOutlineColor).toBe(MAP_PALETTE_FALLBACK.colors.prussian);
    expect(point.pointOpacity).toBe(0.6);

    const line = mapEditorDrawStyles('linestring', input);

    expect(line.lineStringColor).toBe(MAP_PALETTE_FALLBACK.colors.prussian);
    expect(line.lineStringWidth).toBe(3);
    expect(line.lineStringOpacity).toBe(0.6);

    for (const tool of ['polygon', 'rectangle', 'circle'] as const) {
      const region = mapEditorDrawStyles(tool, input);

      expect(region.fillColor).toBe(MAP_PALETTE_FALLBACK.colors.danger);
      expect(region.fillOpacity).toBe(0.6);
      expect(region.outlineColor).toBe(MAP_PALETTE_FALLBACK.colors.prussian);
      expect(region.outlineWidth).toBe(3);
    }
  });

  it('usa el foco y la superficie elevada en las asas de selección', () => {
    const styles = mapEditorSelectStyles(MAP_PALETTE_FALLBACK);

    expect(styles.selectedPointColor).toBe(MAP_PALETTE_FALLBACK.selection);
    expect(styles.selectionPointOutlineColor).toBe(MAP_PALETTE_FALLBACK.raised);
    expect(styles.midPointColor).toBe(MAP_PALETTE_FALLBACK.raised);
    expect(styles.midPointOutlineColor).toBe(MAP_PALETTE_FALLBACK.selection);
    expect(mapEditorDrawStyles('select', input)).toEqual(styles);
  });

  it('permite arrastrar y editar vértices y midpoints en select', () => {
    expect(MAP_EDITOR_SELECT_FLAGS.point.feature.draggable).toBe(true);
    expect(
      MAP_EDITOR_SELECT_FLAGS.linestring.feature.coordinates.midpoints,
    ).toBe(true);
    expect(MAP_EDITOR_SELECT_FLAGS.polygon.feature.coordinates.draggable).toBe(
      true,
    );
    expect(MAP_EDITOR_SELECT_FLAGS.rectangle.feature.draggable).toBe(true);
    expect(MAP_EDITOR_SELECT_FLAGS.circle.feature.draggable).toBe(true);
  });

  it('añade el ajuste a las coordenadas sin cambiar las banderas de #154', () => {
    const withoutSnap = mapEditorSelectFlags(undefined);
    const polygon = withoutSnap.polygon as {
      feature: { draggable: boolean; coordinates: Record<string, unknown> };
    };
    const snapping = { toDegree: { degree: 90 }, showSnappingPoint: true };
    const withSnap = mapEditorSelectFlags(snapping);
    const snapped = withSnap.linestring as {
      feature: { coordinates: { snappable?: unknown } };
    };

    expect(polygon.feature.draggable).toBe(true);
    expect(polygon.feature.coordinates.midpoints).toBe(true);
    expect(polygon.feature.coordinates.snappable).toBeUndefined();
    expect(snapped.feature.coordinates.snappable).toBe(snapping);
  });

  it('normaliza rectángulo y círculo a un Polygon cerrado', () => {
    const rectangle = normalizeEditorDrawGeometry('rectangle', {
      type: 'Polygon',
      coordinates: [squareRing(2)],
    });

    expect(rectangle.ok).toBe(true);

    if (rectangle.ok) {
      expect(rectangle.geometry).toEqual({
        type: 'Polygon',
        coordinates: [squareRing(2)],
      });
    }

    const circle = normalizeEditorDrawGeometry('circle', {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      ],
    });

    expect(circle.ok).toBe(true);

    if (circle.ok && circle.geometry.type === 'Polygon') {
      const ring = circle.geometry.coordinates[0] ?? [];

      expect(ring[0]).toEqual(ring.at(-1));
    } else {
      throw new Error('El círculo no se normalizó a polígono.');
    }
  });

  it('rechaza formas degeneradas y geometrías que no son del modo', () => {
    const degenerate = normalizeEditorDrawGeometry('rectangle', {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [0, 0],
        ],
      ],
    });

    expect(degenerate).toEqual({
      ok: false,
      error: { code: 'degenerate' },
    });
    expect(
      normalizeEditorDrawGeometry('circle', {
        type: 'Point',
        coordinates: [0, 0],
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-geometry' } });
    expect(
      normalizeEditorDrawGeometry('point', {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-geometry' } });
  });

  it('convierte el estilo efectivo de la capa en colores concretos', () => {
    const converted = mapEditorDrawStyleInput(MAP_PALETTE_FALLBACK, {
      fill: 'ochre',
      stroke: 'moss',
      width: 2,
      opacity: 0.9,
    });

    expect(converted.fill).toBe(MAP_PALETTE_FALLBACK.colors.ochre);
    expect(converted.stroke).toBe(MAP_PALETTE_FALLBACK.colors.moss);
    expect(converted.width).toBe(2);
    expect(converted.opacity).toBe(0.9);
  });
});
