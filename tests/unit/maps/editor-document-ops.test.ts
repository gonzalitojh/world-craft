import { describe, expect, it } from 'vitest';

import type { MapDocument, MapFeature } from '@/shared/maps/document';
import {
  addFeature,
  createLayer,
  deleteLayer,
  duplicateFeature,
  removeFeature,
  renameLayer,
  reorderLayer,
  replaceFeatures,
  setLayerLocked,
  setLayerStyle,
  setLayerVisible,
  updateFeatureGeometry,
} from '@/renderer/maps/editor/document-ops';
import {
  sampleDocument,
  squareRing,
  testDocument,
  testFeature,
  testLayer,
} from './editor-fixtures';

function withPointLayer(locked = false, visible = true): MapDocument {
  return testDocument(
    [testLayer('places', 'point', { locked, visible })],
    [testFeature('place-1', 'places', { type: 'Point', coordinates: [1, 1] })],
  );
}

describe('operaciones de features', () => {
  it('añade una feature al final, normaliza la geometría y sanea propiedades', () => {
    const document = sampleDocument();
    const result = addFeature(document, {
      id: 'place-2',
      layerId: 'places',
      geometry: { type: 'Point', coordinates: [12.123456789, 45] },
      properties: { name: 'Puerto', anidado: {} as never },
    });

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.value.feature.id).toBe('place-2');
    expect(result.value.feature.properties).toEqual({ name: 'Puerto' });
    expect(result.value.feature.geometry).toEqual({
      type: 'Point',
      coordinates: [12.1234568, 45],
    });
    expect(result.value.document.features).toHaveLength(4);
    expect(result.value.document.features[3]?.id).toBe('place-2');
    expect(document.features).toHaveLength(3);
  });

  it('rechaza IDs duplicados, capas inexistentes o bloqueadas y geometrías incompatibles', () => {
    expect(
      addFeature(withPointLayer(), {
        id: 'place-1',
        layerId: 'places',
        geometry: { type: 'Point', coordinates: [0, 0] },
      }),
    ).toEqual({ ok: false, error: { code: 'duplicate-id' } });

    expect(
      addFeature(withPointLayer(), {
        id: 'place-2',
        layerId: 'missing',
        geometry: { type: 'Point', coordinates: [0, 0] },
      }),
    ).toEqual({ ok: false, error: { code: 'not-found' } });

    expect(
      addFeature(withPointLayer(true), {
        id: 'place-2',
        layerId: 'places',
        geometry: { type: 'Point', coordinates: [0, 0] },
      }),
    ).toEqual({ ok: false, error: { code: 'layer-locked' } });

    expect(
      addFeature(withPointLayer(), {
        id: 'place-2',
        layerId: 'places',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-geometry' } });
  });

  it('rechaza IDs inválidos y el límite de features', () => {
    expect(
      addFeature(withPointLayer(), {
        id: 'id con espacios',
        layerId: 'places',
        geometry: { type: 'Point', coordinates: [0, 0] },
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-id' } });

    const features = Array.from({ length: 2_000 }, (_, index) =>
      testFeature(`f${index}`, 'places', {
        type: 'Point',
        coordinates: [index / 10_000, 0],
      }),
    );
    const document = testDocument([testLayer('places', 'point')], features);

    expect(
      addFeature(document, {
        id: 'overflow',
        layerId: 'places',
        geometry: { type: 'Point', coordinates: [0, 0] },
      }),
    ).toEqual({ ok: false, error: { code: 'limit-features' } });
  });

  it('rechaza más de 10.000 vértices', () => {
    const coordinates = Array.from({ length: 10_001 }, (_, index) => [
      index / 100_000,
      0,
    ]) as (readonly [number, number])[];
    const result = addFeature(testDocument([testLayer('paths', 'path')], []), {
      id: 'long-line',
      layerId: 'paths',
      geometry: { type: 'LineString', coordinates },
    });

    expect(result).toEqual({ ok: false, error: { code: 'limit-vertices' } });
  });

  it('actualiza la geometría conservando capa y propiedades', () => {
    const document = sampleDocument();
    const result = updateFeatureGeometry(document, 'region-1', {
      type: 'Polygon',
      coordinates: [squareRing(3)],
    });

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.value.feature.properties).toEqual({});
    expect(result.value.feature.layerId).toBe('regions');
    expect(result.value.feature.geometry.type).toBe('Polygon');
    expect(
      result.value.document.features.find(
        (feature) => feature.id === 'region-1',
      )?.geometry,
    ).toEqual({ type: 'Polygon', coordinates: [squareRing(3)] });

    expect(
      updateFeatureGeometry(withPointLayer(true), 'place-1', {
        type: 'Point',
        coordinates: [0, 0],
      }),
    ).toEqual({ ok: false, error: { code: 'layer-locked' } });

    expect(
      updateFeatureGeometry(withPointLayer(), 'missing', {
        type: 'Point',
        coordinates: [0, 0],
      }),
    ).toEqual({ ok: false, error: { code: 'not-found' } });
  });

  it('elimina una feature y respeta el bloqueo', () => {
    const removed = removeFeature(sampleDocument(), 'path-1');

    expect(
      removed.ok && removed.value.document.features.map((f) => f.id),
    ).toEqual(['region-1', 'place-1']);
    expect(removeFeature(withPointLayer(true), 'place-1')).toEqual({
      ok: false,
      error: { code: 'layer-locked' },
    });
  });

  it('duplica justo encima, con ID nuevo, propiedades copiadas y un desplazamiento pequeño', () => {
    const document = testDocument(
      [testLayer('places', 'point')],
      [
        testFeature(
          'a',
          'places',
          { type: 'Point', coordinates: [10, 20] },
          {
            name: 'Faro',
          },
        ),
        testFeature('b', 'places', { type: 'Point', coordinates: [30, 40] }),
      ],
    );
    const result = duplicateFeature(document, 'a', 'copia');

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.value.document.features.map((f) => f.id)).toEqual([
      'a',
      'copia',
      'b',
    ]);
    expect(result.value.feature.properties).toEqual({ name: 'Faro' });
    expect(result.value.feature.geometry).toEqual({
      type: 'Point',
      coordinates: [10.00001, 20.00001],
    });
    expect(document.features).toHaveLength(2);
  });

  it('duplica sin desplazamiento si se pide y rechaza IDs repetidos', () => {
    const document = sampleDocument();
    const result = duplicateFeature(document, 'place-1', 'place-copy', {
      offsetDegrees: 0,
    });

    expect(result.ok && result.value.feature.geometry).toEqual({
      type: 'Point',
      coordinates: [1, 1],
    });
    expect(duplicateFeature(document, 'place-1', 'region-1')).toEqual({
      ok: false,
      error: { code: 'duplicate-id' },
    });
    expect(duplicateFeature(withPointLayer(true), 'place-1', 'copy')).toEqual({
      ok: false,
      error: { code: 'layer-locked' },
    });
  });

  it('reemplaza las features de forma atómica para la importación', () => {
    const document = sampleDocument();
    const incoming: MapFeature = testFeature(
      'imported',
      'places',
      { type: 'Point', coordinates: [5, 5] },
      { name: 'Importado' },
    );
    const result = replaceFeatures(document, [...document.features, incoming]);

    expect(result.ok && result.value.added).toBe(1);
    expect(result.ok && result.value.document.features).toHaveLength(4);
    expect(document.features).toHaveLength(3);

    const invalid = replaceFeatures(document, [
      ...document.features,
      testFeature('bad', 'places', {
        type: 'Polygon',
        coordinates: [squareRing()],
      }),
    ]);

    expect(invalid).toEqual({
      ok: false,
      error: { code: 'invalid-geometry' },
    });
  });

  it('replaceFeatures conserva lo existente y protege las capas bloqueadas', () => {
    const locked = testDocument(
      [testLayer('places', 'point', { locked: true })],
      [
        testFeature('place-1', 'places', {
          type: 'Point',
          coordinates: [0, 0],
        }),
      ],
    );

    expect(replaceFeatures(locked, locked.features)).toMatchObject({
      ok: true,
      value: { added: 0 },
    });
    expect(replaceFeatures(locked, [])).toEqual({
      ok: false,
      error: { code: 'layer-locked' },
    });
    expect(
      replaceFeatures(locked, [
        ...locked.features,
        testFeature('place-2', 'places', {
          type: 'Point',
          coordinates: [1, 1],
        }),
      ]),
    ).toEqual({ ok: false, error: { code: 'layer-locked' } });
  });
});

describe('operaciones de capas', () => {
  it('crea una capa al frente con estilo heredado y estado editable', () => {
    const document = sampleDocument();
    const result = createLayer(document, {
      id: 'coast',
      name: '  Costa norte  ',
      kind: 'region',
    });

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.value.layer).toEqual({
      id: 'coast',
      name: 'Costa norte',
      kind: 'region',
      visible: true,
      locked: false,
      style: { fill: null, stroke: null, width: null, opacity: null },
    });
    expect(result.value.document.layers.at(-1)?.id).toBe('coast');
  });

  it('rechaza el límite de 64 capas, IDs repetidos, nombres y tipos inválidos', () => {
    const many = testDocument(
      Array.from({ length: 64 }, (_, index) =>
        testLayer(`layer-${index}`, 'region'),
      ),
      [],
    );

    expect(
      createLayer(many, { id: 'new', name: 'Nueva', kind: 'region' }),
    ).toEqual({ ok: false, error: { code: 'limit-layers' } });
    expect(
      createLayer(sampleDocument(), {
        id: 'regions',
        name: 'Otra',
        kind: 'region',
      }),
    ).toEqual({ ok: false, error: { code: 'duplicate-id' } });
    expect(
      createLayer(sampleDocument(), { id: 'new', name: '   ', kind: 'path' }),
    ).toEqual({ ok: false, error: { code: 'invalid-name' } });
    expect(
      createLayer(sampleDocument(), {
        id: 'new',
        name: 'x'.repeat(121),
        kind: 'path',
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-name' } });
    expect(
      createLayer(sampleDocument(), {
        id: 'new',
        name: 'Control\u0007',
        kind: 'path',
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-name' } });
    expect(
      createLayer(sampleDocument(), {
        id: 'new',
        name: 'Nueva',
        kind: 'place' as never,
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-style' } });
  });

  it('renombra recortando el nombre y valida', () => {
    const result = renameLayer(sampleDocument(), 'paths', '  Senderos  ');

    expect(result.ok && result.value.layer.name).toBe('Senderos');
    expect(renameLayer(sampleDocument(), 'missing', 'X')).toEqual({
      ok: false,
      error: { code: 'not-found' },
    });
    expect(renameLayer(sampleDocument(), 'paths', '')).toEqual({
      ok: false,
      error: { code: 'invalid-name' },
    });
  });

  it('elimina una capa con sus features y no toca las demás', () => {
    const result = deleteLayer(sampleDocument(), 'regions');

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.value.document.layers.map((layer) => layer.id)).toEqual([
      'paths',
      'places',
    ]);
    expect(result.value.document.features.map((feature) => feature.id)).toEqual(
      ['path-1', 'place-1'],
    );
    expect(deleteLayer(sampleDocument(), 'missing')).toEqual({
      ok: false,
      error: { code: 'not-found' },
    });
  });

  it('reordena arriba y abajo sin salirse de los extremos', () => {
    const document = sampleDocument();
    const up = reorderLayer(document, 'paths', 'up');
    const down = reorderLayer(document, 'paths', 'down');

    expect(up.ok && up.value.document.layers.map((layer) => layer.id)).toEqual([
      'regions',
      'places',
      'paths',
    ]);
    expect(
      down.ok && down.value.document.layers.map((layer) => layer.id),
    ).toEqual(['paths', 'regions', 'places']);

    const first = reorderLayer(document, 'regions', 'down');
    const last = reorderLayer(document, 'places', 'up');

    expect(first.ok && first.value.document).toBe(document);
    expect(last.ok && last.value.document).toBe(document);
    expect(reorderLayer(document, 'missing', 'up')).toEqual({
      ok: false,
      error: { code: 'not-found' },
    });
  });

  it('cambia visibilidad y bloqueo, y evita pasos sin efecto', () => {
    const document = sampleDocument();
    const hidden = setLayerVisible(document, 'paths', false);

    expect(hidden.ok && hidden.value.document.layers[1]?.visible).toBe(false);
    expect(setLayerVisible(document, 'paths', true)).toMatchObject({
      ok: true,
      value: { document },
    });

    const locked = setLayerLocked(document, 'places', true);

    expect(locked.ok && locked.value.document.layers[2]?.locked).toBe(true);
    expect(setLayerLocked(document, 'places', false)).toMatchObject({
      ok: true,
      value: { document },
    });
    expect(setLayerVisible(document, 'missing', false)).toEqual({
      ok: false,
      error: { code: 'not-found' },
    });
  });

  it('fusiona el estilo parcialmente y restablece con null', () => {
    const document = sampleDocument();
    const filled = setLayerStyle(document, 'regions', {
      fill: 'ochre',
      opacity: 0.5,
    });

    expect(filled.ok && filled.value.layer.style).toEqual({
      fill: 'ochre',
      stroke: null,
      width: null,
      opacity: 0.5,
    });
    expect(
      filled.ok &&
        filled.value.document.layers.find((layer) => layer.id === 'regions')
          ?.style,
    ).toEqual(filled.ok ? filled.value.layer.style : null);

    const reset = setLayerStyle(document, 'regions', {
      fill: null,
      stroke: null,
      width: null,
      opacity: null,
    });

    expect(reset.ok && reset.value.document).toBe(document);
    expect(setLayerStyle(document, 'regions', { width: 9 })).toEqual({
      ok: false,
      error: { code: 'invalid-style' },
    });
    expect(setLayerStyle(document, 'regions', { opacity: -1 })).toEqual({
      ok: false,
      error: { code: 'invalid-style' },
    });
    expect(setLayerStyle(document, 'missing', { fill: 'moss' })).toEqual({
      ok: false,
      error: { code: 'not-found' },
    });
  });

  it('permite operar sobre capas bloqueadas (solo las features quedan protegidas)', () => {
    const document = testDocument(
      [testLayer('places', 'point', { locked: true })],
      [],
    );

    expect(setLayerStyle(document, 'places', { fill: 'danger' }).ok).toBe(true);
    expect(setLayerVisible(document, 'places', false).ok).toBe(true);
    expect(renameLayer(document, 'places', 'Otros lugares').ok).toBe(true);
    expect(deleteLayer(document, 'places').ok).toBe(true);
  });
});
