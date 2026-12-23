/**
 * Viewport raster del editor v4 (#190).
 *
 * Conecta la cámara pura con el canvas WebGL2: mide la superficie con
 * `ResizeObserver`, encuadra en el primer tamaño útil, conserva el centro al
 * redimensionar y publica un estado claro cuando WebGL2 falta o se pierde el
 * contexto. Gestiona además el overlay Canvas2D de operaciones (#204).
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { MapDocumentV4 } from '../../shared/maps/document-v4';
import {
  actualSize,
  fitCamera,
  panBy,
  paperRect,
  resizeCamera,
  zoomAt,
  RASTER_ZOOM_STEP,
  type RasterCamera,
  type RasterPoint,
  type RasterViewport,
} from './camera';
import {
  createRasterOperationsRenderer,
  type RasterOperationsPreview,
  type RasterOperationsRenderer,
} from './operations-renderer';
import {
  createRasterWebglRenderer,
  probeWebgl2,
  type RasterWebglRenderer,
} from './webgl2-renderer';

/** Estados publicados por el viewport. */
export type RasterViewportStatus = 'loading' | 'ready' | 'unsupported' | 'lost';

/** Acciones de cámara expuestas a la página. */
export interface RasterViewportActions {
  readonly fit: () => void;
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
  readonly actualSize: () => void;
  readonly zoomAt: (anchor: RasterPoint, factor: number) => void;
  readonly pan: (deltaX: number, deltaY: number) => void;
  readonly recheck: () => void;
}

export interface UseRasterViewportOptions {
  readonly document: MapDocumentV4;
  /**
   * Trazo en curso que el overlay de operaciones previsualiza sin tocar el
   * documento; `null` cuando no hay gesto que previsualizar.
   */
  readonly preview?: RasterOperationsPreview | null;
  /** Sonda inyectable; por defecto comprueba WebGL2 de verdad. */
  readonly probe?: () => boolean;
  /** Fábrica inyectable del renderer para pruebas de componente. */
  readonly createRenderer?: (
    canvas: HTMLCanvasElement,
  ) => RasterWebglRenderer | null;
  /** Fábrica inyectable del overlay Canvas2D de operaciones. */
  readonly createOperationsRenderer?: (
    canvas: HTMLCanvasElement,
  ) => RasterOperationsRenderer | null;
}

export interface RasterViewportState {
  readonly status: RasterViewportStatus;
  readonly camera: RasterCamera;
  readonly viewport: RasterViewport;
  readonly actions: RasterViewportActions;
  readonly setCanvasRef: (node: HTMLCanvasElement | null) => void;
  readonly setOperationsCanvasRef: (node: HTMLCanvasElement | null) => void;
  readonly setContainerRef: (node: HTMLDivElement | null) => void;
}

const INITIAL_VIEWPORT: RasterViewport = { width: 0, height: 0 };

/**
 * Hook del lienzo raster.
 *
 * El canvas real es el que recibe el contexto WebGL2; la sonda usa un canvas
 * desechable para no consumir el contexto del producto.
 */
export function useRasterViewport({
  document,
  // Normalizado a `null`: con exactOptionalPropertyTypes no se pasa `undefined`
  // explícito a una propiedad opcional de la escena.
  preview = null,
  probe = probeWebgl2,
  createRenderer = createRasterWebglRenderer,
  createOperationsRenderer: createOperations = createRasterOperationsRenderer,
}: UseRasterViewportOptions): RasterViewportState {
  const [canvasElement, setCanvasElement] = useState<HTMLCanvasElement | null>(
    null,
  );
  const [operationsCanvasElement, setOperationsCanvasElement] =
    useState<HTMLCanvasElement | null>(null);
  const [containerElement, setContainerElement] =
    useState<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<RasterViewportStatus>('loading');
  const [viewport, setViewport] = useState<RasterViewport>(INITIAL_VIEWPORT);
  const [camera, setCamera] = useState<RasterCamera>(() =>
    fitCamera(document.canvas, INITIAL_VIEWPORT),
  );
  const rendererRef = useRef<RasterWebglRenderer | null>(null);
  const operationsRendererRef = useRef<RasterOperationsRenderer | null>(null);
  const cameraRef = useRef(camera);
  const viewportRef = useRef(viewport);
  const initializedRef = useRef(false);

  useEffect(() => {
    cameraRef.current = camera;
  }, [camera]);

  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);

  const updateCamera = useCallback(
    (next: (current: RasterCamera) => RasterCamera): void => {
      setCamera((current) => {
        const value = next(current);

        cameraRef.current = value;

        return value;
      });
    },
    [],
  );

  const attachRenderer = useCallback(
    (canvas: HTMLCanvasElement): RasterWebglRenderer | null => {
      rendererRef.current?.dispose();
      const renderer = createRenderer(canvas);

      rendererRef.current = renderer;

      if (renderer === null) {
        setStatus('unsupported');
        return null;
      }

      const currentViewport = viewportRef.current;
      renderer.resize(
        currentViewport.width,
        currentViewport.height,
        window.devicePixelRatio,
      );
      setStatus('ready');

      return renderer;
    },
    [createRenderer],
  );

  const recheck = useCallback((): void => {
    const canvas = canvasElement;

    setStatus('loading');

    let supported: boolean;

    try {
      supported = probe();
    } catch {
      supported = false;
    }

    if (!supported) {
      rendererRef.current?.dispose();
      rendererRef.current = null;
      setStatus('unsupported');
      return;
    }

    if (canvas === null) {
      // Sin canvas montado (por ejemplo, tras el aviso de no soportado) se
      // deja el estado de carga: al montarse el lienzo, el efecto lo reintenta.
      return;
    }

    attachRenderer(canvas);
  }, [attachRenderer, canvasElement, probe]);

  // Sonda inicial y creación del renderer cuando el canvas está montado.
  useEffect(() => {
    if (canvasElement === null) {
      return;
    }

    // La sonda actualiza estado; se aplaza un turno para no encadenar renders
    // dentro del propio efecto de montaje.
    const timer = window.setTimeout(() => {
      recheck();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
    // El canvas es la única dependencia real: cambiar la sonda no debe recrear
    // el contexto en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasElement]);

  // Pérdida de contexto. `lost` es un estado fatal: la vista desmonta el canvas
  // y ofrece «Volver a comprobar», que vuelve a montar el lienzo y a sondear
  // WebGL2. No se escucha `webglcontextrestored`: con el canvas desmontado no
  // puede llegar y no se promete una recuperación automática que no ocurre.
  useEffect(() => {
    const canvas = canvasElement;

    if (canvas === null) {
      return;
    }

    const handleLost = (): void => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
      setStatus('lost');
    };

    canvas.addEventListener('webglcontextlost', handleLost);

    return () => {
      canvas.removeEventListener('webglcontextlost', handleLost);
    };
  }, [canvasElement]);

  // Medición de la superficie. El primer tamaño útil encuadra; los siguientes
  // conservan centro y escala y vuelven a aplicar los límites.
  useEffect(() => {
    const container = containerElement;

    if (container === null || typeof ResizeObserver === 'undefined') {
      return;
    }

    const measure = (width: number, height: number): void => {
      if (width <= 0 || height <= 0) {
        return;
      }

      const nextViewport = { width, height };
      const nextCamera = initializedRef.current
        ? resizeCamera(cameraRef.current, document.canvas, nextViewport)
        : fitCamera(document.canvas, nextViewport);

      initializedRef.current = true;
      viewportRef.current = nextViewport;
      setViewport(nextViewport);
      setCamera(nextCamera);
      cameraRef.current = nextCamera;
      rendererRef.current?.resize(width, height, window.devicePixelRatio);
      operationsRendererRef.current?.resize(
        width,
        height,
        window.devicePixelRatio,
      );
    };

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];

      if (entry === undefined) {
        return;
      }

      const box = entry.contentRect;

      measure(box.width, box.height);
    });

    observer.observe(container);
    const initial = container.getBoundingClientRect();

    measure(initial.width, initial.height);

    return () => {
      observer.disconnect();
    };
  }, [containerElement, document.canvas]);

  // Overlay Canvas2D de operaciones, montado sobre el canvas WebGL2. Es
  // opcional: si la fábrica devuelve null, el editor sigue sin overlay y no es
  // un error. Se declara antes del efecto de pintado para que el ref esté
  // poblado en el primer repintado.
  useEffect(() => {
    if (operationsCanvasElement === null) {
      return;
    }

    const renderer = createOperations(operationsCanvasElement);

    operationsRendererRef.current = renderer;

    if (renderer === null) {
      return;
    }

    const currentViewport = viewportRef.current;

    renderer.resize(
      currentViewport.width,
      currentViewport.height,
      window.devicePixelRatio,
    );

    return () => {
      renderer.dispose();
      operationsRendererRef.current = null;
    };
  }, [operationsCanvasElement, createOperations]);

  // Pintado del papel tras cada cambio de cámara, tamaño o estado, y también
  // cuando el documento vivo cambia (operaciones, capas, escala…). Repintar no
  // recrea el contexto WebGL2 ni reinicializa la cámara. `operationsCanvasElement`
  // entra en las dependencias para que el primer pintado acompase al overlay.
  useEffect(() => {
    if (status !== 'ready' || viewport.width <= 0 || viewport.height <= 0) {
      return;
    }

    rendererRef.current?.draw({
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      paper: paperRect(camera, viewport, document.canvas),
      background: document.canvas.background,
    });
    operationsRendererRef.current?.draw({
      camera,
      viewport,
      document,
      preview,
    });
  }, [camera, document, operationsCanvasElement, preview, status, viewport]);

  // Reacciona a cambios de DPR (mover la ventana entre monitores). El documento
  // entero es una dependencia: el overlay de operaciones debe repintarse con la
  // versión viva y no con la del primer montaje. La preview entra igual para
  // que el repintado por DPR conserve el trazo en curso.
  useEffect(() => {
    const handleResize = (): void => {
      const current = viewportRef.current;

      if (current.width <= 0 || current.height <= 0) {
        return;
      }

      rendererRef.current?.resize(
        current.width,
        current.height,
        window.devicePixelRatio,
      );
      operationsRendererRef.current?.resize(
        current.width,
        current.height,
        window.devicePixelRatio,
      );
      rendererRef.current?.draw({
        viewportWidth: current.width,
        viewportHeight: current.height,
        paper: paperRect(cameraRef.current, current, document.canvas),
        background: document.canvas.background,
      });
      operationsRendererRef.current?.draw({
        camera: cameraRef.current,
        viewport: current,
        document,
        preview,
      });
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [document, preview]);

  const fit = useCallback((): void => {
    updateCamera(() => fitCamera(document.canvas, viewportRef.current));
  }, [document.canvas, updateCamera]);

  const zoomIn = useCallback((): void => {
    updateCamera((cameraState) =>
      zoomAt(
        cameraState,
        document.canvas,
        viewportRef.current,
        {
          x: viewportRef.current.width / 2,
          y: viewportRef.current.height / 2,
        },
        RASTER_ZOOM_STEP,
      ),
    );
  }, [document.canvas, updateCamera]);

  const zoomOut = useCallback((): void => {
    updateCamera((cameraState) =>
      zoomAt(
        cameraState,
        document.canvas,
        viewportRef.current,
        {
          x: viewportRef.current.width / 2,
          y: viewportRef.current.height / 2,
        },
        1 / RASTER_ZOOM_STEP,
      ),
    );
  }, [document.canvas, updateCamera]);

  const setActualSize = useCallback((): void => {
    updateCamera(() => actualSize(document.canvas, viewportRef.current));
  }, [document.canvas, updateCamera]);

  const zoomAtPoint = useCallback(
    (anchor: RasterPoint, factor: number): void => {
      updateCamera((cameraState) =>
        zoomAt(
          cameraState,
          document.canvas,
          viewportRef.current,
          anchor,
          factor,
        ),
      );
    },
    [document.canvas, updateCamera],
  );

  const pan = useCallback(
    (deltaX: number, deltaY: number): void => {
      updateCamera((cameraState) =>
        panBy(
          cameraState,
          document.canvas,
          viewportRef.current,
          deltaX,
          deltaY,
        ),
      );
    },
    [document.canvas, updateCamera],
  );

  const setCanvasRef = useCallback((node: HTMLCanvasElement | null): void => {
    setCanvasElement(node);
  }, []);

  const setOperationsCanvasRef = useCallback(
    (node: HTMLCanvasElement | null): void => {
      setOperationsCanvasElement(node);
    },
    [],
  );

  const setContainerRef = useCallback((node: HTMLDivElement | null): void => {
    setContainerElement(node);
  }, []);

  // La cámara nunca debe quedar fuera de los límites si cambia el documento:
  // la medición y cada acción ya aplican `clampCamera`.

  return {
    status,
    camera,
    viewport,
    actions: {
      fit,
      zoomIn,
      zoomOut,
      actualSize: setActualSize,
      zoomAt: zoomAtPoint,
      pan,
      recheck,
    },
    setCanvasRef,
    setOperationsCanvasRef,
    setContainerRef,
  };
}
