import { describe, expect, it } from 'vitest';

import type { MapDocument } from '@/shared/maps/document';
import {
  canEditFeature,
  cancelDraftIfLayerUnavailable,
  isSelectionEditable,
  nextSelectionAfterDelete,
  selectionForFeature,
  selectionsForFeatures,
  topmostFeatureAt,
} from '@/renderer/maps/editor/selection';
import {
  sampleDocument,
  testDocument,
  testFeature,
  testLayer,
} from './editor-fixtures';

const project = (position: readonly [number, number]) => ({
  x: position[0] * 100,
  y: position[1] * 100,
});

function placesDocument(visible = true, locked = false): MapDocument {
  return testDocument(
    [testLayer('places', 'point', { visible, locked })],
    [
      testFeature('a', 'places', { type: 'Point', coordinates: [0, 0] }),
      testFeature('b', 'places', { type: 'Point', coordinates: [1, 1] }),
      testFeature('c', 'places', { type: 'Point', coordinates: [2, 2] }),
    ],
  );
}

describe('reglas de edición y selección', () => {
  it('permite editar solo features de capas visibles y desbloqueadas', () => {
    expect(canEditFeature(sampleDocument(), 'place-1')).toBe(true);
    expect(canEditFeature(placesDocument(false), 'a')).toBe(false);
    expect(canEditFeature(placesDocument(true, true), 'a')).toBe(false);
    expect(canEditFeature(sampleDocument(), 'missing')).toBe(false);
  });

  it('normaliza la selección con los datos de la capa', () => {
    expect(selectionForFeature(sampleDocument(), 'place-1')).toMatchObject({
      featureId: 'place-1',
      layerId: 'places',
      layerName: 'places',
      layerKind: 'point',
      geometryKind: 'Point',
      visible: true,
      locked: false,
      readOnly: false,
      hasHoles: false,
    });
    expect(selectionForFeature(sampleDocument(), 'missing')).toBeNull();

    const orphan: MapDocument = {
      ...sampleDocument(),
      layers: sampleDocument().layers.filter((layer) => layer.id !== 'places'),
    };

    expect(selectionForFeature(orphan, 'place-1')).toBeNull();
  });

  it('selecciona la feature superior y salta las capas ocultas', () => {
    expect(
      topmostFeatureAt(sampleDocument(), { x: 100, y: 100 }, project)
        ?.featureId,
    ).toBe('place-1');

    const hiddenPlaces = testDocument(
      sampleDocument().layers.map((layer) =>
        layer.id === 'places' ? { ...layer, visible: false } : layer,
      ),
      sampleDocument().features,
    );

    expect(
      topmostFeatureAt(hiddenPlaces, { x: 100, y: 100 }, project)?.featureId,
    ).toBe('path-1');
  });

  it('puede seleccionar una capa bloqueada y excluir la feature activa', () => {
    const lockedPlaces = testDocument(
      sampleDocument().layers.map((layer) =>
        layer.id === 'places' ? { ...layer, locked: true } : layer,
      ),
      sampleDocument().features,
    );

    expect(
      topmostFeatureAt(lockedPlaces, { x: 100, y: 100 }, project),
    ).toMatchObject({ featureId: 'place-1', locked: true });
    expect(
      topmostFeatureAt(sampleDocument(), { x: 100, y: 100 }, project, {
        excludeFeatureId: 'place-1',
      })?.featureId,
    ).toBe('path-1');
  });

  it('devuelve null si no hay nada bajo el punto', () => {
    expect(
      topmostFeatureAt(sampleDocument(), { x: 900, y: 900 }, project),
    ).toBeNull();
  });

  it('marca como solo lectura las capas bloqueadas', () => {
    const locked = selectionForFeature(
      testDocument(
        [testLayer('places', 'point', { locked: true })],
        [testFeature('a', 'places', { type: 'Point', coordinates: [0, 0] })],
      ),
      'a',
    );

    expect(locked).toMatchObject({
      locked: true,
      readOnly: true,
      hasHoles: false,
    });
    expect(locked !== null && isSelectionEditable(locked)).toBe(false);
  });

  it('marca los polígonos con agujeros como solo lectura y no editables', () => {
    const document = testDocument(
      [testLayer('regions', 'region')],
      [
        testFeature('holed', 'regions', {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [4, 0],
              [4, 4],
              [0, 4],
              [0, 0],
            ],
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
    const selection = selectionForFeature(document, 'holed');

    expect(selection).toMatchObject({
      readOnly: true,
      hasHoles: true,
      locked: false,
    });
    expect(canEditFeature(document, 'holed')).toBe(false);
    expect(selection !== null && isSelectionEditable(selection)).toBe(false);
  });

  it('normaliza varias selecciones en el orden pedido y descarta huérfanas', () => {
    const selections = selectionsForFeatures(sampleDocument(), [
      'place-1',
      'missing',
      'region-1',
    ]);

    expect(selections.map((selection) => selection.featureId)).toEqual([
      'place-1',
      'region-1',
    ]);
    expect(
      selections.every((selection) => isSelectionEditable(selection)),
    ).toBe(true);
    expect(selectionsForFeatures(sampleDocument(), [])).toEqual([]);
  });

  it('elige la siguiente feature de la misma capa al borrar', () => {
    expect(nextSelectionAfterDelete(placesDocument(), 'b')).toBe('c');
    expect(nextSelectionAfterDelete(placesDocument(), 'c')).toBe('b');
    expect(nextSelectionAfterDelete(placesDocument(), 'a')).toBe('b');
  });

  it('cae a otra capa visible o a null si no queda nada', () => {
    const document = testDocument(
      [
        testLayer('regions', 'region'),
        testLayer('places', 'point', { visible: false }),
      ],
      [
        testFeature('region-1', 'regions', {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [2, 0],
              [2, 2],
              [0, 0],
            ],
          ],
        }),
        testFeature('a', 'places', { type: 'Point', coordinates: [0, 0] }),
        testFeature('b', 'places', { type: 'Point', coordinates: [1, 1] }),
      ],
    );

    expect(nextSelectionAfterDelete(document, 'b')).toBe('region-1');
    expect(nextSelectionAfterDelete(document, 'missing')).toBeNull();
  });

  it('cancela un borrador si su capa desaparece, se oculta o se bloquea', () => {
    expect(cancelDraftIfLayerUnavailable(sampleDocument(), null)).toEqual({
      cancel: false,
      reason: null,
    });
    expect(cancelDraftIfLayerUnavailable(sampleDocument(), 'places')).toEqual({
      cancel: false,
      reason: null,
    });
    expect(cancelDraftIfLayerUnavailable(sampleDocument(), 'missing')).toEqual({
      cancel: true,
      reason: 'missing',
    });
    expect(
      cancelDraftIfLayerUnavailable(placesDocument(false), 'places'),
    ).toEqual({ cancel: true, reason: 'hidden' });
    expect(
      cancelDraftIfLayerUnavailable(placesDocument(true, true), 'places'),
    ).toEqual({ cancel: true, reason: 'locked' });
  });
});
