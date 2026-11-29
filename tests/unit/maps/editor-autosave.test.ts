import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MapDocument } from '@/shared/maps/document';
import {
  createMapAutosave,
  resolveSaveAlert,
  type MapAutosaveSaveResult,
  type MapAutosaveSnapshot,
} from '@/renderer/maps/editor/autosave';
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

function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('autoguardado del editor', () => {
  it('agrupa cambios con debounce de 1.200 ms y guarda el documento más reciente', async () => {
    const first = documentWith(1);
    const second = documentWith(2);
    const save = vi.fn(async (): Promise<MapAutosaveSaveResult> => ({
      status: 'saved',
      revision: 2,
    }));
    const states: MapAutosaveSnapshot[] = [];
    const autosave = createMapAutosave({
      save,
      initialRevision: 1,
      onState: (state) => states.push(state),
    });

    autosave.schedule(first);
    await vi.advanceTimersByTimeAsync(500);
    autosave.schedule(second);
    await vi.advanceTimersByTimeAsync(1_199);

    expect(save).not.toHaveBeenCalled();
    expect(autosave.getState()).toMatchObject({ state: 'dirty', dirty: true });

    await vi.advanceTimersByTimeAsync(1);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(second, 1);
    expect(autosave.getState()).toMatchObject({
      state: 'saved',
      revision: 2,
      dirty: false,
      attempts: 0,
    });
    expect(states.some((state) => state.state === 'saving')).toBe(true);
  });

  it('fuerza el guardado a los 5.000 ms aunque el debounce siga reiniciándose', async () => {
    const save = vi.fn(async (): Promise<MapAutosaveSaveResult> => ({
      status: 'saved',
      revision: 2,
    }));
    const autosave = createMapAutosave({ save, initialRevision: 1 });

    autosave.schedule(documentWith(1));

    for (let index = 0; index < 5; index += 1) {
      await vi.advanceTimersByTimeAsync(900);
      autosave.schedule(documentWith(index + 2));
    }

    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);

    expect(save).toHaveBeenCalledTimes(1);
  });

  it('mantiene una sola escritura en vuelo y guarda después los cambios nuevos', async () => {
    const first = documentWith(1);
    const second = documentWith(2);
    const pending = deferred<MapAutosaveSaveResult>();
    const save = vi
      .fn<() => Promise<MapAutosaveSaveResult>>()
      .mockImplementationOnce(() => pending.promise)
      .mockResolvedValue({ status: 'saved', revision: 3 });
    const autosave = createMapAutosave({ save, initialRevision: 1 });

    autosave.schedule(first);
    await vi.advanceTimersByTimeAsync(1_200);

    expect(save).toHaveBeenCalledTimes(1);

    autosave.schedule(second);
    await vi.advanceTimersByTimeAsync(1_200);

    expect(save).toHaveBeenCalledTimes(1);

    pending.resolve({ status: 'saved', revision: 2 });
    await vi.advanceTimersByTimeAsync(0);

    expect(autosave.getState()).toMatchObject({ state: 'dirty', dirty: true });

    await vi.advanceTimersByTimeAsync(1_200);

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(second, 2);
    expect(autosave.getState()).toMatchObject({ state: 'saved', revision: 3 });
  });

  it('reintenta a los 2, 5 y 10 s y termina en error', async () => {
    const save = vi.fn(async (): Promise<MapAutosaveSaveResult> => ({
      status: 'error',
    }));
    const autosave = createMapAutosave({ save, initialRevision: 1 });

    autosave.schedule(documentWith(1));
    await vi.advanceTimersByTimeAsync(1_200);
    expect(save).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(save).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(save).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(4);
    expect(autosave.getState()).toMatchObject({
      state: 'error',
      dirty: true,
      attempts: 3,
    });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(save).toHaveBeenCalledTimes(4);
  });

  it('un error definitivo espera acción: schedule no reintenta y flush sí', async () => {
    const save = vi
      .fn<() => Promise<MapAutosaveSaveResult>>()
      .mockResolvedValueOnce({ status: 'error' })
      .mockResolvedValueOnce({ status: 'error' })
      .mockResolvedValueOnce({ status: 'error' })
      .mockResolvedValueOnce({ status: 'error' })
      .mockResolvedValue({ status: 'saved', revision: 2 });
    const autosave = createMapAutosave({ save, initialRevision: 1 });

    autosave.schedule(documentWith(1));
    await vi.advanceTimersByTimeAsync(1_200 + 2_000 + 5_000 + 10_000);

    expect(autosave.getState().state).toBe('error');
    expect(save).toHaveBeenCalledTimes(4);

    autosave.schedule(documentWith(2));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(save).toHaveBeenCalledTimes(4);

    await autosave.flush();

    expect(save).toHaveBeenCalledTimes(5);
    expect(autosave.getState()).toMatchObject({
      state: 'saved',
      revision: 2,
      dirty: false,
    });
  });

  it('detiene los reintentos y no sobrescribe en conflicto', async () => {
    const save = vi.fn(async (): Promise<MapAutosaveSaveResult> => ({
      status: 'conflict',
      revision: 7,
    }));
    const autosave = createMapAutosave({ save, initialRevision: 1 });

    autosave.schedule(documentWith(1));
    await vi.advanceTimersByTimeAsync(1_200);

    expect(autosave.getState()).toMatchObject({
      state: 'conflict',
      revision: 7,
      dirty: true,
    });

    autosave.schedule(documentWith(2));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(documentWith(1), 1);
  });

  it('descarta la respuesta en vuelo tras dispose y cancela temporizadores', async () => {
    const pending = deferred<MapAutosaveSaveResult>();
    const save = vi.fn(() => pending.promise);
    const autosave = createMapAutosave({ save, initialRevision: 1 });

    autosave.schedule(documentWith(1));
    await vi.advanceTimersByTimeAsync(1_200);
    expect(save).toHaveBeenCalledTimes(1);

    autosave.dispose();
    pending.resolve({ status: 'saved', revision: 2 });
    await vi.advanceTimersByTimeAsync(0);

    expect(autosave.getState()).toMatchObject({ state: 'saving', revision: 1 });
  });

  it('cancela una programación pendiente con dispose', async () => {
    const save = vi.fn(async (): Promise<MapAutosaveSaveResult> => ({
      status: 'saved',
      revision: 2,
    }));
    const autosave = createMapAutosave({ save, initialRevision: 1 });

    autosave.schedule(documentWith(1));
    autosave.dispose();
    await vi.advanceTimersByTimeAsync(20_000);

    expect(save).not.toHaveBeenCalled();
  });

  it('flush guarda al momento (Ctrl+S) y permite reintentar desde error', async () => {
    const document = documentWith(1);
    const save = vi
      .fn<() => Promise<MapAutosaveSaveResult>>()
      .mockResolvedValueOnce({ status: 'error' })
      .mockResolvedValueOnce({ status: 'saved', revision: 2 });
    const autosave = createMapAutosave({ save, initialRevision: 1 });

    autosave.schedule(document);
    await autosave.flush();

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenNthCalledWith(1, document, 1);

    await autosave.flush();

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenNthCalledWith(2, document, 1);
    expect(autosave.getState()).toMatchObject({
      state: 'saved',
      revision: 2,
      dirty: false,
    });
  });

  it('markSaved limpia los cambios y setConflict bloquea el guardado', async () => {
    const save = vi.fn(async (): Promise<MapAutosaveSaveResult> => ({
      status: 'saved',
      revision: 2,
    }));
    const autosave = createMapAutosave({
      save,
      initialRevision: 1,
      now: () => 1234,
    });

    autosave.schedule(documentWith(1));
    autosave.markSaved(5);

    expect(autosave.getState()).toMatchObject({
      state: 'saved',
      revision: 5,
      dirty: false,
      lastSavedAt: 1234,
    });

    await vi.advanceTimersByTimeAsync(20_000);
    expect(save).not.toHaveBeenCalled();

    autosave.schedule(documentWith(2));
    autosave.setConflict(6);
    await autosave.flush();
    await vi.advanceTimersByTimeAsync(20_000);

    expect(autosave.getState()).toMatchObject({
      state: 'conflict',
      revision: 6,
      dirty: true,
    });
    expect(save).not.toHaveBeenCalled();
  });
});

describe('alerta assertive del guardado (L4 de QA)', () => {
  const MESSAGE = 'No se pudo guardar.';

  it('anuncia al entrar en error y no repite mientras siga en error', () => {
    expect(resolveSaveAlert('error', 'saving', MESSAGE)).toBe(MESSAGE);
    expect(resolveSaveAlert('error', 'error', MESSAGE)).toBeNull();
  });

  it('limpia al pasar a saved o conflict', () => {
    expect(resolveSaveAlert('saved', 'error', MESSAGE)).toBe('');
    expect(resolveSaveAlert('conflict', 'error', MESSAGE)).toBe('');
  });

  it('limpia en el reintento para que un error idéntico vuelva a anunciarse', () => {
    // Reintentar emite `saving` antes de volver a `error`.
    expect(resolveSaveAlert('saving', 'error', MESSAGE)).toBe('');
    expect(resolveSaveAlert('error', 'saving', MESSAGE)).toBe(MESSAGE);
  });

  it('no toca la alerta en transiciones sin error', () => {
    expect(resolveSaveAlert('dirty', 'saved', MESSAGE)).toBeNull();
    expect(resolveSaveAlert('saved', 'saving', MESSAGE)).toBeNull();
    expect(resolveSaveAlert('saving', 'dirty', MESSAGE)).toBeNull();
  });
});
