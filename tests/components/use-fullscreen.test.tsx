/**
 * Pruebas del hook de pantalla completa compartido (#190).
 *
 * Cubre la opción `allowWindowFallback` de #337: respaldo de ventana por
 * defecto, exigencia de pantalla completa nativa, timeout de la petición,
 * denegación, confirmación tardía, salida con Esc y doble pulsación.
 */
import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FULLSCREEN_REQUEST_TIMEOUT_MS,
  useFullscreen,
  type FullscreenCopy,
  type UseFullscreenOptions,
} from '@/renderer/hooks/use-fullscreen';

const COPY: FullscreenCopy = {
  activating: 'Activando pantalla completa',
  entered: 'Pantalla completa activada',
  exited: 'Pantalla completa cerrada',
  windowFallback: 'La ventana no puede entrar en pantalla completa',
};

interface SetupOverrides {
  readonly enabled?: boolean;
  readonly allowWindowFallback?: boolean;
}

interface FullscreenStub {
  readonly requestFullscreen: ReturnType<typeof vi.fn<() => Promise<void>>>;
  setElement(element: Element | null): void;
}

function deferred(): {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
} {
  let resolve!: () => void;

  const promise = new Promise<void>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

/**
 * Simula la Fullscreen API del navegador sobre la raíz: la petición nativa y
 * el elemento que el documento considera en pantalla completa.
 */
function installFullscreen(root: HTMLElement): FullscreenStub {
  let element: Element | null = null;
  const requestFullscreen = vi.fn<() => Promise<void>>(() =>
    Promise.resolve(),
  );

  Object.defineProperties(document, {
    fullscreenEnabled: { configurable: true, get: () => true },
    fullscreenElement: { configurable: true, get: () => element },
  });
  Object.defineProperty(root, 'requestFullscreen', {
    configurable: true,
    value: requestFullscreen,
  });

  return {
    requestFullscreen,
    setElement(next) {
      element = next;
    },
  };
}

function setup(overrides: SetupOverrides = {}) {
  const root = document.createElement('div');
  const button = document.createElement('button');
  const announce = vi.fn();
  const focusOnEnter = vi.fn();

  document.body.append(root, button);

  const options: UseFullscreenOptions = {
    rootRef: { current: root },
    buttonRef: { current: button },
    enabled: overrides.enabled ?? true,
    copy: COPY,
    focusOnEnter,
    announce,
    ...(overrides.allowWindowFallback === undefined
      ? {}
      : { allowWindowFallback: overrides.allowWindowFallback }),
  };

  const view = renderHook(
    (props: UseFullscreenOptions) => useFullscreen(props),
    { initialProps: options },
  );

  return { root, button, announce, focusOnEnter, view };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  Reflect.deleteProperty(document, 'fullscreenEnabled');
  Reflect.deleteProperty(document, 'fullscreenElement');
});

describe('pantalla completa: respaldo de ventana', () => {
  it('mantiene el modo ventana por defecto cuando la API no está disponible', () => {
    const { announce, focusOnEnter, view } = setup();

    act(() => {
      view.result.current.enter();
    });

    expect(view.result.current.mode).toBe('window');
    expect(view.result.current.pending).toBe(false);
    expect(announce).toHaveBeenCalledWith(COPY.windowFallback);
    expect(focusOnEnter).toHaveBeenCalledTimes(1);
  });

  it('con allowWindowFallback false no publica el modo ventana y anuncia el texto', () => {
    const { announce, focusOnEnter, view } = setup({
      allowWindowFallback: false,
    });

    act(() => {
      view.result.current.enter();
    });

    expect(view.result.current.mode).toBeNull();
    expect(view.result.current.pending).toBe(false);
    expect(announce).toHaveBeenCalledWith(COPY.windowFallback);
    expect(focusOnEnter).not.toHaveBeenCalled();
  });
});

describe('pantalla completa: petición nativa', () => {
  it('entra en modo nativo cuando la API confirma', async () => {
    const { announce, focusOnEnter, root, view } = setup();
    const fullscreen = installFullscreen(root);

    fullscreen.requestFullscreen.mockImplementation(async () => {
      fullscreen.setElement(root);
    });

    await act(async () => {
      view.result.current.enter();
    });

    expect(view.result.current.mode).toBe('native');
    expect(view.result.current.pending).toBe(false);
    expect(announce).toHaveBeenCalledWith(COPY.entered);
    expect(focusOnEnter).toHaveBeenCalledTimes(1);
  });

  it('cae al modo ventana si la petición nativa no confirma a tiempo', () => {
    const { root, view } = setup();
    const fullscreen = installFullscreen(root);

    fullscreen.requestFullscreen.mockImplementation(
      () => new Promise<void>(() => {}),
    );

    act(() => {
      view.result.current.enter();
    });
    expect(view.result.current.pending).toBe(true);

    act(() => {
      vi.advanceTimersByTime(FULLSCREEN_REQUEST_TIMEOUT_MS);
    });

    expect(view.result.current.mode).toBe('window');
    expect(view.result.current.pending).toBe(false);
  });

  it('con allowWindowFallback false un timeout deja el modo en null y anuncia el texto', () => {
    const { announce, root, view } = setup({ allowWindowFallback: false });
    const fullscreen = installFullscreen(root);

    fullscreen.requestFullscreen.mockImplementation(
      () => new Promise<void>(() => {}),
    );

    act(() => {
      view.result.current.enter();
    });
    expect(view.result.current.pending).toBe(true);

    act(() => {
      vi.advanceTimersByTime(FULLSCREEN_REQUEST_TIMEOUT_MS);
    });

    expect(view.result.current.mode).toBeNull();
    expect(view.result.current.pending).toBe(false);
    expect(announce).toHaveBeenCalledWith(COPY.windowFallback);
  });

  it('con allowWindowFallback false una denegación limpia lo pendiente y anuncia el texto', async () => {
    const { announce, root, view } = setup({ allowWindowFallback: false });
    const fullscreen = installFullscreen(root);

    fullscreen.requestFullscreen.mockRejectedValue(new Error('denegado'));

    await act(async () => {
      view.result.current.enter();
    });

    expect(view.result.current.mode).toBeNull();
    expect(view.result.current.pending).toBe(false);
    expect(announce).toHaveBeenCalledWith(COPY.windowFallback);
  });

  it('con allowWindowFallback false una confirmación tardía aún entra en modo nativo', async () => {
    const { root, view } = setup({ allowWindowFallback: false });
    const fullscreen = installFullscreen(root);
    const request = deferred();

    fullscreen.requestFullscreen.mockImplementation(() => request.promise);

    act(() => {
      view.result.current.enter();
    });
    act(() => {
      vi.advanceTimersByTime(FULLSCREEN_REQUEST_TIMEOUT_MS);
    });
    expect(view.result.current.mode).toBeNull();

    fullscreen.setElement(root);
    await act(async () => {
      request.resolve();
    });

    expect(view.result.current.mode).toBe('native');
  });

  it('una doble pulsación rápida no duplica la petición nativa', () => {
    const { root, view } = setup();
    const fullscreen = installFullscreen(root);

    fullscreen.requestFullscreen.mockImplementation(
      () => new Promise<void>(() => {}),
    );

    act(() => {
      view.result.current.toggle();
    });
    act(() => {
      view.result.current.toggle();
    });

    expect(fullscreen.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(view.result.current.pending).toBe(true);
  });
});

describe('pantalla completa: salida', () => {
  it('sale del modo ventana con Esc y devuelve el foco al botón', () => {
    const { announce, button, view } = setup();

    act(() => {
      view.result.current.enter();
    });
    expect(view.result.current.mode).toBe('window');

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });

    expect(view.result.current.mode).toBeNull();
    expect(button).toHaveFocus();
    expect(announce).toHaveBeenCalledWith(COPY.exited);
  });

  it('vuelve a null cuando el navegador abandona la pantalla completa nativa', async () => {
    const { root, view } = setup();
    const fullscreen = installFullscreen(root);

    fullscreen.requestFullscreen.mockImplementation(async () => {
      fullscreen.setElement(root);
    });

    await act(async () => {
      view.result.current.enter();
    });
    expect(view.result.current.mode).toBe('native');

    fullscreen.setElement(null);
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    expect(view.result.current.mode).toBeNull();
  });
});
