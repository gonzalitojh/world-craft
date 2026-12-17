/**
 * Pantalla completa compartida del editor de mapas (#163, extraída en #190).
 *
 * Sigue el patrón aprobado del editor vectorial para que raster y v3 no
 * diverjan: se intenta la Fullscreen API nativa, se cae a un modo de ventana si
 * la petición no confirma en 300 ms y Esc/F11 comparten las mismas transiciones,
 * anuncios, `inert` y foco.
 *
 * El hook no pinta nada: expone `mode`/`pending` y las acciones. La raíz pasada
 * por `rootRef` recibe las clases y atributos `data-fullscreen*` en la vista.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** Modo efectivo de pantalla completa. */
export type FullscreenMode = 'native' | 'window';

/** Textos anunciados por la pantalla completa. */
export interface FullscreenCopy {
  readonly activating: string;
  readonly entered: string;
  readonly exited: string;
  readonly windowFallback: string;
}

export interface UseFullscreenOptions {
  /** Raíz que pasa a pantalla completa y sobre la que se aplica `inert`. */
  readonly rootRef: RefObject<HTMLElement | null>;
  /** Control de origen al que vuelve el foco al salir. */
  readonly buttonRef: RefObject<HTMLElement | null>;
  /** Permite entrar (motor listo). La salida siempre está permitida. */
  readonly enabled: boolean;
  readonly copy: FullscreenCopy;
  /** Recibe el foco al entrar (el lienzo del editor). */
  readonly focusOnEnter: () => void;
  /** Publica el anuncio de la transición en la región viva. */
  readonly announce: (message: string) => void;
  /**
   * Permite el modo de ventana cuando la Fullscreen API no confirma.
   *
   * `true` por defecto para no cambiar a los consumidores existentes. Con
   * `false` se exige pantalla completa nativa: si la petición no confirma, el
   * modo queda en `null` y se anuncia `copy.windowFallback` como explicación
   * de la indisponibilidad.
   */
  readonly allowWindowFallback?: boolean;
}

export interface UseFullscreenResult {
  readonly mode: FullscreenMode | null;
  readonly pending: boolean;
  readonly toggle: () => void;
  readonly enter: () => void;
  readonly exit: () => void;
}

/**
 * Margen para que la Fullscreen API confirme la entrada.
 *
 * Electron puede dejar la promesa de `requestFullscreen` pendiente para
 * siempre si la ventana no puede pasar a pantalla completa (por ejemplo, en
 * un entorno sin foco). Pasado este tiempo se usa el modo de ventana, que no
 * depende del permiso del sistema.
 */
export const FULLSCREEN_REQUEST_TIMEOUT_MS = 300;

export function useFullscreen({
  rootRef,
  buttonRef,
  enabled,
  copy,
  focusOnEnter,
  announce,
  allowWindowFallback = true,
}: UseFullscreenOptions): UseFullscreenResult {
  const [mode, setMode] = useState<FullscreenMode | null>(null);
  const [pending, setPending] = useState(false);
  const modeRef = useRef<FullscreenMode | null>(null);
  const pendingRef = useRef(false);
  const requestRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  // Elemento que llegó a pantalla completa: al desmontar `rootRef.current`
  // puede ser ya null y aun así hay que salir del modo nativo.
  const activeRootRef = useRef<HTMLElement | null>(null);

  const setPendingValue = useCallback((value: boolean): void => {
    if (pendingRef.current === value) {
      return;
    }

    pendingRef.current = value;
    setPending(value);
  }, []);

  /**
   * Aplica una transición una sola vez.
   *
   * Los anuncios y el foco se resuelven aquí, en la transición real (handler o
   * `fullscreenchange`), no en un efecto: así no se provocan renders en
   * cascada y el foco vuelve al botón tanto si se sale con Esc como con F11.
   */
  const applyMode = useCallback(
    (next: FullscreenMode | null): void => {
      setPendingValue(false);

      if (modeRef.current === next) {
        return;
      }

      modeRef.current = next;
      setMode(next);

      if (next !== null) {
        focusOnEnter();
        announce(next === 'window' ? copy.windowFallback : copy.entered);
        return;
      }

      buttonRef.current?.focus();
      announce(copy.exited);
    },
    [announce, buttonRef, copy, focusOnEnter, setPendingValue],
  );

  /**
   * Resuelve una entrada nativa que no confirma.
   *
   * Con respaldo habilitado se activa el modo de ventana; si el consumidor
   * exige pantalla completa nativa, el modo queda en `null`, se limpia lo
   * pendiente y se anuncia `windowFallback` como motivo de la indisponibilidad.
   */
  const fallback = useCallback((): void => {
    if (allowWindowFallback) {
      applyMode('window');
      return;
    }

    setPendingValue(false);
    announce(copy.windowFallback);
  }, [
    allowWindowFallback,
    announce,
    applyMode,
    copy.windowFallback,
    setPendingValue,
  ]);

  const enter = useCallback((): void => {
    // La entrada se bloquea hasta que el motor publica el lienzo; la salida de
    // un modo ya activo sigue permitida desde `toggle`.
    if (!enabled || pendingRef.current) {
      return;
    }

    const root = rootRef.current;

    if (root === null) {
      return;
    }

    if (
      document.fullscreenEnabled === false ||
      typeof root.requestFullscreen !== 'function'
    ) {
      fallback();
      return;
    }

    setPendingValue(true);
    announce(copy.activating);

    // Se recuerda la raíz antes de pedir el modo nativo: la promesa puede
    // resolverse después de que el consumidor se desmonte.
    activeRootRef.current = root;

    let request: Promise<void>;

    try {
      request = Promise.resolve(root.requestFullscreen());
    } catch {
      fallback();
      return;
    }

    // Cada petición invalida la anterior: una promesa nativa que resuelve
    // tarde no puede reactivar el modo de ventana después de que el usuario
    // haya salido ni actualizar estado tras desmontar.
    const requestId = requestRef.current + 1;

    requestRef.current = requestId;

    // El timeout ya publicó el error de esta petición: una confirmación tardía
    // no debe repetir el aviso.
    let timedOut = false;

    const timer = window.setTimeout(() => {
      if (timerRef.current === timer) {
        timerRef.current = null;
      }

      if (
        requestRef.current === requestId &&
        document.fullscreenElement !== root
      ) {
        // La petición sigue viva: la API puede confirmar más tarde y
        // `fullscreenchange` es la fuente de verdad. Solo se publica un error
        // recuperable para que el usuario pueda reintentar.
        timedOut = true;
        fallback();
      }
    }, FULLSCREEN_REQUEST_TIMEOUT_MS);

    timerRef.current = timer;

    const settle = (): boolean => {
      window.clearTimeout(timer);

      if (timerRef.current === timer) {
        timerRef.current = null;
      }

      return requestRef.current === requestId;
    };

    void request
      .then(() => {
        if (!settle()) {
          return;
        }

        const current = document.fullscreenElement ?? null;

        if (current === root) {
          applyMode('native');
        } else if (!timedOut) {
          // La API resolvió sin entrar de verdad (o entró otro elemento): se
          // resuelve según el respaldo configurado para que el editor siga
          // usable y el usuario reciba el aviso.
          fallback();
        }
      })
      .catch(() => {
        if (!settle()) {
          return;
        }

        if (document.fullscreenElement === root) {
          applyMode('native');
          return;
        }

        if (timedOut) {
          // El motivo ya se anunció con el timeout: solo se asegura que no
          // quede nada pendiente.
          setPendingValue(false);
          return;
        }

        fallback();
      });
  }, [
    announce,
    applyMode,
    copy,
    enabled,
    fallback,
    rootRef,
    setPendingValue,
  ]);

  const exit = useCallback((): void => {
    const root = rootRef.current;
    const native = root !== null && document.fullscreenElement === root;

    setPendingValue(false);
    requestRef.current += 1;

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (native && typeof document.exitFullscreen === 'function') {
      void Promise.resolve(document.exitFullscreen())
        .then(() => {
          if (document.fullscreenElement !== root) {
            applyMode(null);
          }
        })
        .catch(() => {
          applyMode(null);
        });
      return;
    }

    applyMode(null);
  }, [applyMode, rootRef, setPendingValue]);

  const toggle = useCallback((): void => {
    if (pendingRef.current) {
      return;
    }

    const native =
      rootRef.current !== null &&
      document.fullscreenElement === rootRef.current;

    if (modeRef.current !== null || native) {
      exit();
      return;
    }

    enter();
  }, [enter, exit, rootRef]);

  /** Sincroniza el estado con la salida del navegador (Esc, gesto o sistema). */
  useEffect(() => {
    const handleFullscreenChange = (): void => {
      const root = rootRef.current;

      if (root === null) {
        return;
      }

      if (document.fullscreenElement === root) {
        activeRootRef.current = root;
        applyMode('native');
        return;
      }

      if (document.fullscreenElement === null && modeRef.current === 'native') {
        applyMode(null);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);

    // La limpieza del listener no sale de pantalla completa: se separa del
    // desmontaje para que un re-render o un cambio de props (identidades
    // nuevas de `applyMode` o `rootRef`) no expulse al usuario justo después
    // de entrar.
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [applyMode, rootRef]);

  /**
   * Limpieza de desmontaje.
   *
   * Solo usa refs, así que nunca se vuelve a ejecutar por un re-render: al
   * desmontar de verdad invalida la petición en curso, cancela el timeout y,
   * si la ventana seguía en pantalla completa, la abandona para no quedar
   * atrapada en ella.
   */
  useEffect(() => {
    return () => {
      pendingRef.current = false;
      requestRef.current += 1;

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      const activeRoot = activeRootRef.current;

      if (
        activeRoot !== null &&
        document.fullscreenElement === activeRoot &&
        typeof document.exitFullscreen === 'function'
      ) {
        void Promise.resolve(document.exitFullscreen()).catch(() => undefined);
      }
    };
  }, []);

  /**
   * Aísla el editor del resto del shell mientras dura la pantalla completa.
   *
   * `inert` retira del orden de tabulación y del árbol de accesibilidad el
   * enlace de salto, el rail y la barra superior. No se aplica a
   * `.wc-shell__main` porque contiene el propio editor. Al salir se restaura
   * el valor previo de cada atributo, también si el editor se desmonta.
   */
  useEffect(() => {
    if (mode === null) {
      return;
    }

    const elements = [
      document.querySelector<HTMLElement>('.wc-skip-link'),
      document.querySelector<HTMLElement>('.wc-shell__rail'),
      document.querySelector<HTMLElement>('.wc-topbar'),
    ].filter((element): element is HTMLElement => element !== null);

    const previous = elements.map((element) => ({
      element,
      inert: element.getAttribute('inert'),
    }));

    for (const element of elements) {
      element.setAttribute('inert', '');
    }

    return () => {
      for (const entry of previous) {
        if (entry.inert === null) {
          entry.element.removeAttribute('inert');
        } else {
          entry.element.setAttribute('inert', entry.inert);
        }
      }
    };
  }, [mode]);

  /**
   * F11 alterna la pantalla completa y Esc sale del modo de ventana. En la
   * pantalla nativa Esc lo gestiona el navegador: aquí solo se detiene la
   * propagación para no cancelar además el borrador o la selección.
   *
   * El listener vive en `window` en captura para adelantarse a los atajos del
   * editor y del lienzo. F11 se procesa antes de descartar campos porque no
   * es una tecla de texto; Escape respeta campos, diálogos y menús abiertos.
   */
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) {
        return;
      }

      const target = event.target;
      const inDialog =
        target instanceof Element &&
        target.closest('dialog, [role="dialog"]') !== null;

      if (inDialog) {
        return;
      }

      if (event.key === 'F11') {
        if (event.altKey || event.ctrlKey || event.metaKey) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        toggle();
        return;
      }

      if (event.key !== 'Escape') {
        return;
      }

      const editable =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (editable) {
        return;
      }

      // Un menú abierto consume el primer Escape para cerrarse.
      const menuOpen =
        (target instanceof Element &&
          target.closest('[role="menu"]') !== null) ||
        document.querySelector('[role="menu"]') !== null;

      if (menuOpen) {
        return;
      }

      if (modeRef.current === 'window') {
        event.preventDefault();
        event.stopImmediatePropagation();
        exit();
        return;
      }

      if (
        rootRef.current !== null &&
        document.fullscreenElement === rootRef.current
      ) {
        event.stopImmediatePropagation();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [exit, rootRef, toggle]);

  return { mode, pending, toggle, enter, exit };
}
