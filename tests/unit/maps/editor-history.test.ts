import { describe, expect, it } from 'vitest';

import type { MapDocument } from '@/shared/maps/document';
import { createEditorHistory } from '@/renderer/maps/editor/history';
import { testDocument, testFeature, testLayer } from './editor-fixtures';

function documentWith(index: number): MapDocument {
  return testDocument(
    [testLayer('places', 'point')],
    [
      testFeature(`place-${index}`, 'places', {
        type: 'Point',
        coordinates: [index, 0],
      }),
    ],
  );
}

describe('historial del editor', () => {
  it('empieza sin deshacer ni rehacer y devuelve el documento actual', () => {
    const initial = documentWith(0);
    const history = createEditorHistory(initial);

    expect(history.current()).toBe(initial);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    expect(history.undo()).toBeNull();
    expect(history.redo()).toBeNull();
    expect(history.size()).toBe(1);
  });

  it('deshace y rehace conservando la rama hasta un push nuevo', () => {
    const first = documentWith(1);
    const second = documentWith(2);
    const third = documentWith(3);
    const history = createEditorHistory(first);

    history.push(second);
    history.push(third);

    expect(history.canUndo()).toBe(true);
    expect(history.undo()).toBe(second);
    expect(history.undo()).toBe(first);
    expect(history.undo()).toBeNull();
    expect(history.canRedo()).toBe(true);
    expect(history.redo()).toBe(second);
    expect(history.redo()).toBe(third);
    expect(history.redo()).toBeNull();
  });

  it('descarta la rama de rehacer al empujar tras deshacer', () => {
    const first = documentWith(1);
    const second = documentWith(2);
    const branch = documentWith(9);
    const history = createEditorHistory(first);

    history.push(second);
    history.undo();
    expect(history.canRedo()).toBe(true);

    history.push(branch);

    expect(history.canRedo()).toBe(false);
    expect(history.undo()).toBe(first);
    expect(history.redo()).toBe(branch);
  });

  it('no añade pasos para el mismo documento', () => {
    const initial = documentWith(0);
    const history = createEditorHistory(initial);

    history.push(initial);

    expect(history.size()).toBe(1);
  });

  it('conserva como máximo 50 pasos y descarta los más antiguos', () => {
    const documents = Array.from({ length: 61 }, (_, index) =>
      documentWith(index),
    );
    const history = createEditorHistory(documents[0] as MapDocument);

    for (let index = 1; index <= 60; index += 1) {
      history.push(documents[index] as MapDocument);
    }

    expect(history.size()).toBe(50);
    expect(history.current()).toBe(documents[60]);

    let undos = 0;

    while (history.undo() !== null) {
      undos += 1;
    }

    expect(undos).toBe(49);
    expect(history.current()).toBe(documents[11]);
  });

  it('respeta el presupuesto de bytes y conserva siempre el actual', () => {
    const measured = (document: MapDocument): number =>
      document.features[0]?.id === 'huge' ? 1_000 : 10;
    const first = documentWith(0);
    const second = documentWith(1);
    const third = documentWith(2);
    const fourth = documentWith(3);
    const history = createEditorHistory(first, {
      byteLength: measured,
      maxBytes: 30,
    });

    history.push(second);
    history.push(third);

    expect(history.size()).toBe(3);

    history.push(fourth);

    expect(history.size()).toBe(3);
    expect(history.undo()).toBe(third);
    expect(history.undo()).toBe(second);
    expect(history.undo()).toBeNull();

    const huge = testDocument(
      [testLayer('places', 'point')],
      [testFeature('huge', 'places', { type: 'Point', coordinates: [0, 0] })],
    );
    const single = createEditorHistory(huge, {
      byteLength: measured,
      maxBytes: 10,
    });

    expect(single.current()).toBe(huge);
    expect(single.size()).toBe(1);
  });

  it('reinicia y vacía el historial sin perder el documento actual', () => {
    const first = documentWith(1);
    const second = documentWith(2);
    const reset = documentWith(7);
    const history = createEditorHistory(first);

    history.push(second);

    history.reset(reset);

    expect(history.current()).toBe(reset);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);

    history.push(documentWith(8));
    history.undo();
    history.clear();

    expect(history.current()).toBe(reset);
    expect(history.size()).toBe(1);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });

  it('no muta los documentos guardados', () => {
    const first = documentWith(1);
    const snapshot = JSON.stringify(first);
    const history = createEditorHistory(first);

    history.push(documentWith(2));
    history.undo();

    expect(JSON.stringify(history.current())).toBe(snapshot);
  });
});
