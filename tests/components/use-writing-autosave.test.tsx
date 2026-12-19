import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useWritingAutosave } from '@/renderer/writing/use-writing-autosave';
import type { EntityRichTextDocument } from '@/shared/contracts/entities';
import { ipcErr, ipcOk, type IpcResult } from '@/shared/contracts/result';
import type {
  WritingChapterDetail,
  WritingChapterSaveInput,
} from '@/shared/contracts/writing';
import {
  extractEntityDescriptionText,
  plainTextToRichTextDocument,
} from '@/shared/entities/description';

const WORLD = '01900000-0000-7000-8000-00000000000a';
const BOOK_A = 'book-a';
const BOOK_B = 'book-b';
const CHAPTER_A = 'cap-a';
const CHAPTER_B = 'cap-b';
const BASE_TIME = 1_760_000_000_000;
// Hora persistida por el backend, distinta del reloj del cliente: los tests
// mockean `Date.now` a `BASE_TIME` para probar que se usa `updatedAt`.
const PERSISTED_AT = BASE_TIME + 5_000;

function richDocument(text: string): EntityRichTextDocument {
  const document = plainTextToRichTextDocument(text);

  if (document === null) {
    throw new Error('El texto de la prueba debería producir un documento.');
  }

  return document;
}

function wordCountOf(document: EntityRichTextDocument | null): number {
  if (document === null) {
    return 0;
  }

  return extractEntityDescriptionText(document)
    .split(/\s+/u)
    .filter((word) => word.length > 0).length;
}

function detail(
  chapterId: string,
  document: EntityRichTextDocument | null,
  updatedAt: number = PERSISTED_AT,
): WritingChapterDetail {
  return {
    id: chapterId,
    worldId: WORLD,
    bookId: BOOK_A,
    title: chapterId,
    orderIndex: 0,
    wordCount: wordCountOf(document),
    textPreview: '',
    createdAt: BASE_TIME,
    updatedAt,
    document,
    text: '',
  };
}

type Save = (
  input: WritingChapterSaveInput,
) => Promise<IpcResult<WritingChapterDetail | null>>;

interface Harness {
  readonly worldId: string | null;
  readonly bookId: string | null;
  readonly chapterId: string | null;
  readonly save: Save;
  readonly debounceMs: number;
  readonly onSaved: ((chapter: WritingChapterDetail) => void) | undefined;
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

function renderAutosave(overrides: Partial<Harness> = {}) {
  const save: Save =
    overrides.save ??
    vi.fn(async ({ chapterId, document }: WritingChapterSaveInput) =>
      ipcOk(detail(chapterId, document)),
    );
  const props: Harness = {
    worldId: overrides.worldId === undefined ? WORLD : overrides.worldId,
    bookId: overrides.bookId === undefined ? BOOK_A : overrides.bookId,
    chapterId:
      overrides.chapterId === undefined ? CHAPTER_A : overrides.chapterId,
    save,
    debounceMs: overrides.debounceMs ?? 10,
    onSaved: overrides.onSaved,
  };

  const view = renderHook(
    (current: Harness) =>
      useWritingAutosave({
        worldId: current.worldId,
        bookId: current.bookId,
        chapterId: current.chapterId,
        save: current.save,
        debounceMs: current.debounceMs,
        ...(current.onSaved === undefined ? {} : { onSaved: current.onSaved }),
      }),
    { initialProps: props },
  );

  return { ...view, props, save };
}

describe('autoguardado del capítulo', () => {
  it('agrupa los cambios y guarda el borrador más reciente tras el debounce', async () => {
    const { result, save } = renderAutosave();
    const first = richDocument('primero');
    const second = richDocument('segundo');

    act(() => {
      result.current.schedule(first);
    });
    act(() => {
      result.current.schedule(second);
    });

    expect(result.current.state).toBe('dirty');
    expect(save).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    expect(save).toHaveBeenCalledWith({
      worldId: WORLD,
      bookId: BOOK_A,
      chapterId: CHAPTER_A,
      document: second,
    });
    await waitFor(() => {
      expect(result.current.state).toBe('saved');
    });
  });

  it('cambiar de capítulo fuerza el guardado pendiente del anterior', async () => {
    const { result, rerender, props, save } = renderAutosave();
    const document = richDocument('capítulo A');

    act(() => {
      result.current.schedule(document);
    });
    rerender({ ...props, chapterId: CHAPTER_B });

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    expect(save).toHaveBeenCalledWith({
      worldId: WORLD,
      bookId: BOOK_A,
      chapterId: CHAPTER_A,
      document,
    });
  });

  it('cambiar de libro fuerza el guardado pendiente del anterior', async () => {
    const { result, rerender, props, save } = renderAutosave();
    const document = richDocument('libro A');

    act(() => {
      result.current.schedule(document);
    });
    rerender({ ...props, bookId: BOOK_B });

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    // El borrador se guarda con el libro al que pertenecía, no con el nuevo.
    expect(save).toHaveBeenCalledWith({
      worldId: WORLD,
      bookId: BOOK_A,
      chapterId: CHAPTER_A,
      document,
    });
  });

  it('al desmontar guarda lo pendiente', async () => {
    const { result, unmount, save } = renderAutosave();
    const document = richDocument('último cambio');

    act(() => {
      result.current.schedule(document);
    });
    unmount();

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ chapterId: CHAPTER_A, document }),
    );
  });

  it('un error conserva el borrador y permite reintentar', async () => {
    const document = richDocument('capítulo');
    const save = vi
      .fn<Save>()
      .mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'))
      .mockResolvedValueOnce(ipcOk(detail(CHAPTER_A, document)));
    const { result } = renderAutosave({ save });

    act(() => {
      result.current.schedule(document);
    });
    await waitFor(() => {
      expect(result.current.state).toBe('error');
    });

    await act(async () => {
      await result.current.retry();
    });

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({
      worldId: WORLD,
      bookId: BOOK_A,
      chapterId: CHAPTER_A,
      document,
    });
    await waitFor(() => {
      expect(result.current.state).toBe('saved');
    });
  });

  it('una respuesta lenta no pisa un cambio posterior', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(BASE_TIME);
    const first = richDocument('primero');
    const second = richDocument('segundo cambio');
    const slowFirst = deferred<IpcResult<WritingChapterDetail | null>>();
    const slowSecond = deferred<IpcResult<WritingChapterDetail | null>>();
    const onSaved = vi.fn();
    const save = vi
      .fn<Save>()
      .mockImplementationOnce(() => slowFirst.promise)
      .mockImplementationOnce(() => slowSecond.promise);
    const { result } = renderAutosave({ save, onSaved });

    act(() => {
      result.current.schedule(first);
    });
    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });

    act(() => {
      result.current.schedule(second);
    });
    await act(async () => {
      slowFirst.resolve(ipcOk(detail(CHAPTER_A, first)));
    });

    // La respuesta antigua no se reutiliza: ni metadatos ni estado `saved`.
    expect(onSaved).not.toHaveBeenCalled();
    expect(result.current.lastSavedAt).toBeNull();
    expect(result.current.wordCount).toBeNull();

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(2);
    });
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ document: second }),
    );

    await act(async () => {
      slowSecond.resolve(ipcOk(detail(CHAPTER_A, second)));
    });

    await waitFor(() => {
      expect(result.current.state).toBe('saved');
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ document: second }),
    );
    // Solo la respuesta aceptada publica metadatos, y la hora es la persistida
    // en el detalle (`updatedAt`), no el reloj del cliente (`Date.now`).
    expect(result.current.lastSavedAt).toBe(PERSISTED_AT);
    expect(result.current.wordCount).toBe(2);
  });

  it('tras un guardado confirmado expone la hora y el recuento de palabras', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(BASE_TIME);
    const { result } = renderAutosave();

    expect(result.current.lastSavedAt).toBeNull();
    expect(result.current.wordCount).toBeNull();

    act(() => {
      result.current.schedule(richDocument('dos palabras'));
    });

    await waitFor(() => {
      expect(result.current.state).toBe('saved');
    });

    expect(result.current.lastSavedAt).toBe(PERSISTED_AT);
    expect(result.current.wordCount).toBe(2);
  });

  it('un error conserva los metadatos del último guardado válido', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(BASE_TIME);
    const document = richDocument('capítulo guardado');
    const save = vi
      .fn<Save>()
      .mockResolvedValueOnce(ipcOk(detail(CHAPTER_A, document)))
      .mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'));
    const { result } = renderAutosave({ save });

    act(() => {
      result.current.schedule(document);
    });
    await waitFor(() => {
      expect(result.current.state).toBe('saved');
    });
    expect(result.current.wordCount).toBe(2);

    act(() => {
      result.current.schedule(richDocument('edición que falla'));
    });
    await waitFor(() => {
      expect(result.current.state).toBe('error');
    });

    expect(result.current.lastSavedAt).toBe(PERSISTED_AT);
    expect(result.current.wordCount).toBe(2);
  });

  it('al cambiar de capítulo no hereda los metadatos del anterior', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(BASE_TIME);
    const savedB = BASE_TIME + 60_000;
    const save = vi.fn(
      async ({ chapterId, document }: WritingChapterSaveInput) =>
        ipcOk(
          detail(
            chapterId,
            document,
            chapterId === CHAPTER_B ? savedB : PERSISTED_AT,
          ),
        ),
    );
    const { result, rerender, props } = renderAutosave({ save });

    act(() => {
      result.current.schedule(richDocument('uno dos tres'));
    });
    await waitFor(() => {
      expect(result.current.state).toBe('saved');
    });
    expect(result.current.lastSavedAt).toBe(PERSISTED_AT);
    expect(result.current.wordCount).toBe(3);

    rerender({ ...props, chapterId: CHAPTER_B });

    expect(result.current.lastSavedAt).toBeNull();
    expect(result.current.wordCount).toBeNull();

    act(() => {
      result.current.schedule(richDocument('cuatro cinco'));
    });
    await waitFor(() => {
      expect(result.current.state).toBe('saved');
    });

    expect(result.current.lastSavedAt).toBe(savedB);
    expect(result.current.wordCount).toBe(2);
  });

  it('guardados seguidos actualizan los metadatos al último aceptado', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(BASE_TIME);
    const first = richDocument('uno');
    const second = richDocument('uno dos');
    const firstSavedAt = PERSISTED_AT;
    const secondSavedAt = PERSISTED_AT + 5_000;
    const save = vi
      .fn<Save>()
      .mockResolvedValueOnce(ipcOk(detail(CHAPTER_A, first, firstSavedAt)))
      .mockResolvedValueOnce(ipcOk(detail(CHAPTER_A, second, secondSavedAt)));
    const { result } = renderAutosave({ save });

    act(() => {
      result.current.schedule(first);
    });
    await waitFor(() => {
      expect(result.current.state).toBe('saved');
    });
    expect(result.current.lastSavedAt).toBe(firstSavedAt);
    expect(result.current.wordCount).toBe(1);

    act(() => {
      result.current.schedule(second);
    });
    await waitFor(() => {
      expect(result.current.state).toBe('saved');
    });

    // El segundo guardado aceptado sustituye a los metadatos del primero.
    expect(result.current.lastSavedAt).toBe(secondSavedAt);
    expect(result.current.wordCount).toBe(2);
  });

  it('serializa las escrituras: un capítulo espera a la anterior', async () => {
    const slow = deferred<IpcResult<WritingChapterDetail | null>>();
    const save = vi
      .fn<Save>()
      .mockImplementationOnce(() => slow.promise)
      .mockResolvedValue(ipcOk(detail(CHAPTER_B, null)));
    const { result, rerender, props } = renderAutosave({ save });

    act(() => {
      result.current.schedule(richDocument('capítulo A'));
    });
    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });

    rerender({ ...props, chapterId: CHAPTER_B });
    act(() => {
      result.current.schedule(richDocument('capítulo B'));
    });

    // El debounce vence, pero la escritura de B espera a la de A.
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(save).toHaveBeenCalledTimes(1);

    await act(async () => {
      slow.resolve(ipcOk(detail(CHAPTER_A, null)));
    });

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(2);
    });
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ chapterId: CHAPTER_B }),
    );
  });

  it('sin capítulo activo no programa guardados', async () => {
    const { result, save } = renderAutosave({ chapterId: null });

    act(() => {
      result.current.schedule(richDocument('sin destino'));
    });

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(save).not.toHaveBeenCalled();
    expect(result.current.state).toBe('idle');
  });
});
