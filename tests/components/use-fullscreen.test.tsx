/**
 * Pruebas del hook de pantalla completa compartido (#190).
 *
 * Cubre la opción `allowWindowFallback` de #337: respaldo de ventana por
 * defecto, exigencia de pantalla completa nativa, timeout de la petición,
 * denegación, confirmación tardía, salida con Esc y doble pulsación. El ciclo
 * nativo de #346 (re-render sin salir, desmontaje y reintento tras timeout)
 * tiene su propio bloque al final.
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

/** Espía de `document.exitFullscreen`, que jsdom no implementa. */
type ExitFullscreenMock = ReturnType<typeof vi.fn<() => Promise<void>>>;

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
  Reflect.deleteProperty(document, 'exitFullscreen');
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

describe('pantalla completa: ciclo nativo (#346)', () => {
  type HookView = ReturnType<typeof setup>['view'];

  /** jsdom no implementa la salida: se instala un espía de la API. */
  function installExitFullscreen(): ExitFullscreenMock {
    const exitFullscreen = vi.fn<() => Promise<void>>(async () => {});

    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreen,
    });

    return exitFullscreen;
  }

  async function enterNative(
    view: HookView,
    fullscreen: FullscreenStub,
    root: HTMLElement,
  ): Promise<void> {
    fullscreen.requestFullscreen.mockImplementation(async () => {
      fullscreen.setElement(root);
    });

    await act(async () => {
      view.result.current.enter();
    });
  }

  it('un re-render con identidades nuevas estando en modo nativo no sale de pantalla completa', async () => {
    const { button, root, view } = setup();
    const fullscreen = installFullscreen(root);
    const exitFullscreen = installExitFullscreen();

    await enterNative(view, fullscreen, root);

    expect(view.result.current.mode).toBe('native');

    // Copia, foco y anuncio nuevos: cambian las identidades de las que
    // dependen los callbacks del hook, como en un consumidor que recrea
    // callbacks en cada render.
    view.rerender({
      rootRef: { current: root },
      buttonRef: { current: button },
      enabled: true,
      copy: { ...COPY },
      focusOnEnter: vi.fn(),
      announce: vi.fn(),
    });

    expect(exitFullscreen).not.toHaveBeenCalled();
    expect(view.result.current.mode).toBe('native');
  });

  it('un re-render con la petición en vuelo no la invalida y la confirmación entra en modo nativo', async () => {
    const { button, root, view } = setup({ allowWindowFallback: false });
    const fullscreen = installFullscreen(root);
    const request = deferred();

    fullscreen.requestFullscreen.mockImplementation(() => request.promise);

    act(() => {
      view.result.current.enter();
    });

    expect(view.result.current.pending).toBe(true);

    // Identidades nuevas mientras la API aún no ha confirmado: la petición
    // debe seguir viva y no quedarse pendiente para siempre.
    view.rerender({
      rootRef: { current: root },
      buttonRef: { current: button },
      enabled: true,
      copy: { ...COPY },
      focusOnEnter: vi.fn(),
      announce: vi.fn(),
      allowWindowFallback: false,
    });

    fullscreen.setElement(root);
    await act(async () => {
      request.resolve();
    });

    expect(view.result.current.mode).toBe('native');
    expect(view.result.current.pending).toBe(false);
  });

  it('al desmontar estando en modo nativo sale exactamente una vez de pantalla completa', async () => {
    const { root, view } = setup();
    const fullscreen = installFullscreen(root);
    const exitFullscreen = installExitFullscreen();

    await enterNative(view, fullscreen, root);

    view.unmount();

    expect(exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('al desmontar sin pantalla completa nativa activa no intenta salir', async () => {
    const { root, view } = setup();
    const fullscreen = installFullscreen(root);
    const exitFullscreen = installExitFullscreen();

    await enterNative(view, fullscreen, root);

    // El navegador ya salió (o nunca confirmó): no hay nada que abandonar.
    fullscreen.setElement(null);

    view.unmount();

    expect(exitFullscreen).not.toHaveBeenCalled();
  });

  it('tras el timeout una confirmación tardía entra en modo nativo sin repetir el error', async () => {
    const { announce, root, view } = setup({ allowWindowFallback: false });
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
    expect(
      announce.mock.calls.filter(([text]) => text === COPY.windowFallback),
    ).toHaveLength(1);

    // La API confirma más tarde: `fullscreenchange` es la fuente de verdad.
    fullscreen.setElement(root);
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    expect(view.result.current.mode).toBe('native');
    expect(view.result.current.pending).toBe(false);

    await act(async () => {
      request.resolve();
    });

    // La promesa tardía no repite el aviso de error ya publicado.
    expect(
      announce.mock.calls.filter(([text]) => text === COPY.windowFallback),
    ).toHaveLength(1);
    expect(view.result.current.mode).toBe('native');
  });

  it('tras el timeout se puede reintentar la petición nativa', () => {
    const { root, view } = setup({ allowWindowFallback: false });
    const fullscreen = installFullscreen(root);

    fullscreen.requestFullscreen.mockImplementation(
      () => new Promise<void>(() => {}),
    );

    act(() => {
      view.result.current.enter();
    });
    act(() => {
      vi.advanceTimersByTime(FULLSCREEN_REQUEST_TIMEOUT_MS);
    });

    // El timeout limpia lo pendiente: el botón vuelve a estar disponible.
    expect(view.result.current.pending).toBe(false);

    act(() => {
      view.result.current.enter();
    });

    expect(fullscreen.requestFullscreen).toHaveBeenCalledTimes(2);
    expect(view.result.current.pending).toBe(true);

    // Higiene: desmonta antes de que la promesa diferida se resuelva y
    // descarta el timer falso pendiente de la segunda petición.
    view.unmount();
    vi.clearAllTimers();
  });
});
