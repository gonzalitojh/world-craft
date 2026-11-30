import { describe, expect, it } from 'vitest';

import type { MapDocument, MapFeature } from '@/shared/maps/document';
import {
  addFeature,
  createLayer,
  deleteLayer,
  duplicateFeature,
  duplicateFeatures,
  offsetFeatures,
  removeFeature,
  removeFeatureLabel,
  removeFeatures,
  renameLayer,
  reorderLayer,
  replaceFeatures,
  setFeatureLabel,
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

  it('acepta agujeros en replaceFeatures sin relajar el bloqueo', () => {
    const document = testDocument([testLayer('regions', 'region')], []);
    const holed = testFeature('holed', 'regions', {
      type: 'Polygon',
      coordinates: [
        squareRing(4),
        [
          [1, 1],
          [2, 1],
          [2, 2],
          [1, 2],
          [1, 1],
        ],
      ],
    });

    expect(replaceFeatures(document, [holed])).toMatchObject({
      ok: true,
      value: { added: 1 },
    });
  });

  it('rechaza editar la geometría de un polígono con agujeros', () => {
    const document = testDocument(
      [testLayer('regions', 'region')],
      [
        testFeature('holed', 'regions', {
          type: 'Polygon',
          coordinates: [
            squareRing(4),
            [
              [1, 1],
              [2, 1],
              [2, 2],
              [1, 1],
            ],
          ],
        }),
      ],
    );

    expect(
      updateFeatureGeometry(document, 'holed', {
        type: 'Polygon',
        coordinates: [squareRing(2)],
      }),
    ).toEqual({ ok: false, error: { code: 'feature-read-only' } });

    expect(
      updateFeatureGeometry(document, 'holed', {
        type: 'Polygon',
        coordinates: [
          squareRing(4),
          [
            [1, 1],
            [2, 1],
            [2, 2],
            [1, 1],
          ],
        ],
      }),
    ).toEqual({ ok: false, error: { code: 'feature-read-only' } });
  });
});

describe('etiquetas de feature', () => {
  it('crea, edita y quita una etiqueta normalizando el texto', () => {
    const document = withPointLayer();
    const created = setFeatureLabel(document, 'place-1', {
      text: '  Puerto\n Viejo  ',
      size: 14,
      color: 'ochre',
      halo: true,
    });

    expect(created.ok && created.value.feature.label).toEqual({
      text: 'Puerto Viejo',
      size: 14,
      color: 'ochre',
      halo: true,
    });
    expect(document.features[0]?.label).toBeUndefined();

    const holedDocument = {
      ...document,
      features: [
        {
          ...document.features[0]!,
          label: {
            text: 'Puerto Viejo',
            size: 14,
            color: 'ochre' as const,
            halo: true,
          },
        },
      ],
    };
    const unchanged = setFeatureLabel(holedDocument, 'place-1', {
      text: 'Puerto   Viejo',
      size: 14,
      color: 'ochre',
      halo: true,
    });

    expect(unchanged.ok && unchanged.value.document).toBe(holedDocument);

    const removed = removeFeatureLabel(holedDocument, 'place-1');

    expect(removed.ok && removed.value.feature.label).toBeUndefined();
    expect(
      removed.ok && removed.value.document.features[0]?.label,
    ).toBeUndefined();
  });

  it('valida tamaño, rol y texto, y protege capas bloqueadas', () => {
    expect(
      setFeatureLabel(withPointLayer(), 'place-1', {
        text: '   ',
        size: 14,
        color: null,
        halo: false,
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-label' } });
    expect(
      setFeatureLabel(withPointLayer(), 'place-1', {
        text: 'Puerto',
        size: 7,
        color: null,
        halo: false,
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-label' } });
    expect(
      setFeatureLabel(withPointLayer(), 'place-1', {
        text: 'Puerto',
        size: 14,
        color: 'hex' as never,
        halo: false,
      }),
    ).toEqual({ ok: false, error: { code: 'invalid-label' } });
    expect(
      setFeatureLabel(withPointLayer(true), 'place-1', {
        text: 'Puerto',
        size: 14,
        color: null,
        halo: false,
      }),
    ).toEqual({ ok: false, error: { code: 'layer-locked' } });
    expect(
      setFeatureLabel(withPointLayer(), 'missing', {
        text: 'Puerto',
        size: 14,
        color: null,
        halo: false,
      }),
    ).toEqual({ ok: false, error: { code: 'not-found' } });
  });

  it('máximo de 500 etiquetas, pero permite editar las existentes', () => {
    const features = Array.from({ length: 500 }, (_, index) =>
      testFeature(`f${index}`, 'places', {
        type: 'Point',
        coordinates: [index / 1_000, 0],
      }),
    ).map((feature) => ({
      ...feature,
      label: {
        text: `Punto ${feature.id}`,
        size: 12,
        color: null,
        halo: false,
      },
    }));
    const document = testDocument(
      [testLayer('places', 'point')],
      [
        ...features,
        testFeature('extra', 'places', {
          type: 'Point',
          coordinates: [1, 1],
        }),
      ],
    );

    expect(
      setFeatureLabel(document, 'extra', {
        text: 'Sin sitio',
        size: 12,
        color: null,
        halo: false,
      }),
    ).toEqual({ ok: false, error: { code: 'limit-labels' } });
    expect(
      setFeatureLabel(document, 'f0', {
        text: 'Renombrado',
        size: 14,
        color: 'moss',
        halo: true,
      }).ok,
    ).toBe(true);
  });
});

describe('operaciones en lote', () => {
  const holedRing: readonly (readonly [number, number])[] = [
    [1, 1],
    [2, 1],
    [2, 2],
    [1, 2],
    [1, 1],
  ];

  function batchDocument(): MapDocument {
    return testDocument(
      [testLayer('regions', 'region'), testLayer('places', 'point')],
      [
        testFeature(
          'a',
          'places',
          { type: 'Point', coordinates: [0, 0] },
          {
            name: 'A',
          },
        ),
        testFeature('b', 'places', { type: 'Point', coordinates: [1, 1] }),
        testFeature('holed', 'regions', {
          type: 'Polygon',
          coordinates: [squareRing(4), holedRing],
        }),
      ],
    );
  }

  it('desplaza en lote con un solo documento y rechaza agujeros', () => {
    const document = batchDocument();
    const moved = offsetFeatures(document, ['a', 'b'], 1.5);

    expect(moved.ok && moved.value.document.features.slice(0, 2)).toMatchObject(
      [
        { geometry: { type: 'Point', coordinates: [1.5, 1.5] } },
        { geometry: { type: 'Point', coordinates: [2.5, 2.5] } },
      ],
    );
    expect(document.features[0]?.geometry).toEqual({
      type: 'Point',
      coordinates: [0, 0],
    });
    expect(offsetFeatures(document, ['holed'], 1)).toEqual({
      ok: false,
      error: { code: 'feature-read-only' },
    });
    expect(offsetFeatures(document, ['missing'], 1)).toEqual({
      ok: false,
      error: { code: 'not-found' },
    });
    const diagonal = offsetFeatures(document, ['a'], [2, -3]);

    expect(
      diagonal.ok && diagonal.value.document.features[0]?.geometry,
    ).toEqual({ type: 'Point', coordinates: [2, -3] });
    const unchanged = offsetFeatures(document, ['a'], 0);

    expect(unchanged.ok && unchanged.value.document).toBe(document);
  });

  it('borra en lote de forma atómica y permite agujeros', () => {
    const document = batchDocument();
    const result = removeFeatures(document, ['a', 'holed']);

    expect(
      result.ok && result.value.document.features.map((f) => f.id),
    ).toEqual(['b']);
    expect(removeFeatures(document, ['a', 'missing'])).toEqual({
      ok: false,
      error: { code: 'not-found' },
    });

    const locked = testDocument(
      [testLayer('places', 'point', { locked: true })],
      [testFeature('a', 'places', { type: 'Point', coordinates: [0, 0] })],
    );

    expect(removeFeatures(locked, ['a'])).toEqual({
      ok: false,
      error: { code: 'layer-locked' },
    });
  });

  it('duplica en lote conservando etiquetas, propiedades y agujeros', () => {
    const document: MapDocument = {
      ...batchDocument(),
      features: batchDocument().features.map((feature) =>
        feature.id === 'a'
          ? {
              ...feature,
              label: {
                text: 'Cabo',
                size: 14,
                color: null,
                halo: true,
              },
            }
          : feature,
      ),
    };
    let counter = 0;
    const result = duplicateFeatures(
      document,
      ['a', 'holed'],
      () => `copy-${(counter += 1)}`,
      0,
    );

    expect(result.ok && result.value.features.map((f) => f.id)).toEqual([
      'copy-1',
      'copy-2',
    ]);
    expect(
      result.ok && result.value.document.features.map((f) => f.id),
    ).toEqual(['a', 'copy-1', 'b', 'holed', 'copy-2']);
    expect(result.ok && result.value.features[0]?.label?.text).toBe('Cabo');
    expect(result.ok && result.value.features[0]?.properties).toEqual({
      name: 'A',
    });
    expect(result.ok && result.value.features[1]?.geometry).toEqual(
      document.features[2]?.geometry,
    );
    expect(document.features).toHaveLength(3);
  });

  it('rechaza duplicados en lote en capas bloqueadas o con IDs repetidos', () => {
    const locked = testDocument(
      [testLayer('places', 'point', { locked: true })],
      [testFeature('a', 'places', { type: 'Point', coordinates: [0, 0] })],
    );

    expect(duplicateFeatures(locked, ['a'], () => 'copy')).toEqual({
      ok: false,
      error: { code: 'layer-locked' },
    });
    expect(duplicateFeatures(batchDocument(), ['a'], () => 'b')).toEqual({
      ok: false,
      error: { code: 'invalid-id' },
    });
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
