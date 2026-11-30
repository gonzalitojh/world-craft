import { describe, expect, it } from 'vitest';

import type { MapPosition } from '@/shared/maps/document';
import {
  buildSnapCandidates,
  findSnap,
  MAP_SNAP_TOLERANCE_PX,
} from '@/renderer/maps/editor/snap';
import { testDocument, testFeature, testLayer } from './editor-fixtures';

const project = (position: MapPosition) => ({
  x: position[0] * 10,
  y: position[1] * 10,
});

const pathDocument = testDocument(
  [testLayer('paths', 'path')],
  [
    testFeature('line-1', 'paths', {
      type: 'LineString',
      coordinates: [
        [0, 0],
        [10, 0],
      ],
    }),
  ],
);

const regionDocument = testDocument(
  [testLayer('regions', 'region')],
  [
    testFeature('triangle', 'regions', {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [10, 0],
          [5, 8],
          [0, 0],
        ],
      ],
    }),
  ],
);

const pointDocument = testDocument(
  [testLayer('places', 'point')],
  [testFeature('place-1', 'places', { type: 'Point', coordinates: [1, 1] })],
);

describe('buildSnapCandidates', () => {
  it('proyecta vértices, segmentos y bbox de la capa visible', () => {
    const candidates = buildSnapCandidates(
      pathDocument,
      ['paths'],
      null,
      project,
    );

    expect(candidates.vertices.map((vertex) => vertex.position)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    expect(candidates.segments).toEqual([
      {
        kind: 'segment',
        featureId: 'line-1',
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      },
    ]);
    expect(candidates.features).toEqual([
      {
        kind: 'feature',
        featureId: 'line-1',
        bounds: { minX: 0, minY: 0, maxX: 100, maxY: 0 },
      },
    ]);
  });

  it('excluye la feature activa y las capas ocultas', () => {
    const hidden = testDocument(
      [testLayer('paths', 'path', { visible: false })],
      pathDocument.features,
    );

    expect(
      buildSnapCandidates(pathDocument, ['paths'], 'line-1', project),
    ).toEqual({ vertices: [], segments: [], features: [] });
    expect(buildSnapCandidates(hidden, ['paths'], null, project)).toEqual({
      vertices: [],
      segments: [],
      features: [],
    });
  });
});

describe('findSnap', () => {
  it('pega a un vértice dentro de la tolerancia', () => {
    const candidates = buildSnapCandidates(
      pathDocument,
      ['paths'],
      null,
      project,
    );
    const snap = findSnap({ x: 100, y: 2 }, candidates);

    expect(snap).toEqual({
      position: { x: 100, y: 0 },
      screen: { x: 100, y: 2 },
      kind: 'vertex',
      featureId: 'line-1',
    });
  });

  it('prioriza el vértice sobre el segmento', () => {
    const candidates = buildSnapCandidates(
      pathDocument,
      ['paths'],
      null,
      project,
    );
    const snap = findSnap({ x: 1, y: 1 }, candidates);

    expect(snap?.kind).toBe('vertex');
    expect(snap?.position).toEqual({ x: 0, y: 0 });
  });

  it('pega al punto más cercano de un segmento', () => {
    const candidates = buildSnapCandidates(
      pathDocument,
      ['paths'],
      null,
      project,
    );
    const snap = findSnap({ x: 50, y: 3 }, candidates);

    expect(snap?.kind).toBe('segment');
    expect(snap?.position).toEqual({ x: 50, y: 0 });
  });

  it('pega al borde del bbox cuando no hay vértice ni segmento cerca', () => {
    const candidates = buildSnapCandidates(
      regionDocument,
      ['regions'],
      null,
      project,
    );
    const snap = findSnap({ x: 100, y: 40 }, candidates);

    expect(snap?.kind).toBe('feature');
    expect(snap?.featureId).toBe('triangle');
    expect(snap?.position).toEqual({ x: 100, y: 40 });
  });

  it('respeta la tolerancia de 8 px por defecto', () => {
    const candidates = buildSnapCandidates(
      pointDocument,
      ['places'],
      null,
      project,
    );

    expect(MAP_SNAP_TOLERANCE_PX).toBe(8);
    expect(findSnap({ x: 10, y: 17 }, candidates)?.kind).toBe('vertex');
    expect(findSnap({ x: 10, y: 19 }, candidates)).toBeNull();
  });

  it('devuelve null sin candidatos o con un punto inválido', () => {
    expect(
      findSnap({ x: 0, y: 0 }, { vertices: [], segments: [], features: [] }),
    ).toBeNull();
    expect(
      findSnap(
        { x: Number.NaN, y: 0 },
        { vertices: [], segments: [], features: [] },
      ),
    ).toBeNull();
  });
});
