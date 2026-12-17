import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  actualSizeGraphCamera,
  centerGraphCamera,
  clampGraphScale,
  fitGraphCamera,
  GRAPH_DRAG_THRESHOLD,
  GRAPH_MAX_SCALE,
  GRAPH_MIN_SCALE,
  graphBounds,
  GraphCanvas,
  graphWorldToScreen,
  panGraphCamera,
  screenToGraphWorld,
  zoomGraphCameraAt,
  type GraphCamera,
} from '@/renderer/graph/graph-canvas';
import type {
  GraphEdge,
  GraphNode,
  GraphPosition,
} from '@/renderer/graph/graph-model';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';

const mara: GraphNode = {
  id: 'entity-mara',
  name: 'Mara Viento',
  typeId: 'type-character',
  typeKey: 'character',
  typeName: 'Personaje',
  typeIcon: 'user-round',
  typeColor: 'moss',
  imageAssetId: null,
  isFavorite: false,
};

const puerto: GraphNode = {
  id: 'entity-puerto',
  name: 'Puerto Sal',
  typeId: 'type-city',
  typeKey: 'city',
  typeName: 'Ciudad',
  typeIcon: 'building-2',
  typeColor: 'ochre',
  imageAssetId: 'asset-cover',
  isFavorite: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const locatedIn: GraphEdge = {
  id: 'relation-1',
  sourceId: 'entity-mara',
  targetId: 'entity-puerto',
  typeId: 'rel-located',
  typeKey: 'located-in',
  typeName: 'Ubicado en',
  typeColor: 'prussian',
  relationIds: ['relation-1'],
};

const bruma: GraphNode = {
  id: 'entity-bruma',
  name: 'Bruma',
  typeId: 'type-creature',
  typeKey: 'creature',
  typeName: 'Criatura',
  typeIcon: 'user-round',
  typeColor: 'danger',
  imageAssetId: null,
  isFavorite: false,
};

const puertoToBruma: GraphEdge = {
  id: 'relation-2',
  sourceId: 'entity-puerto',
  targetId: 'entity-bruma',
  typeId: 'rel-near',
  typeKey: 'near',
  typeName: 'Cerca de',
  typeColor: 'moss',
  relationIds: ['relation-2'],
};

function makePositions(
  entries: readonly (readonly [
    string,
    { x: number; y: number; pinned?: boolean },
  ])[],
): ReadonlyMap<string, GraphPosition> {
  return new Map(
    entries.map(([id, point]) => [
      id,
      { x: point.x, y: point.y, pinned: point.pinned ?? false },
    ]),
  );
}

function renderWithI18n(ui: ReactElement) {
  return render(<I18nProvider locale="es">{ui}</I18nProvider>);
}

interface ViewportSize {
  width: number;
  height: number;
}

/**
 * Rectángulo del viewport para medir y anclar la rueda en jsdom.
 *
 * Devuelve el objeto de tamaño para poder cambiarlo y simular un
 * redimensionado real.
 */
function stubViewportRect(width = 800, height = 600): ViewportSize {
  const size: ViewportSize = { width, height };

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({
      width: size.width,
      height: size.height,
      top: 0,
      left: 0,
      right: size.width,
      bottom: size.height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  );

  return size;
}

function viewport(): HTMLElement {
  return screen.getByRole('group', { name: messages.graph.canvasLabel });
}

function nodesLayer(container: HTMLElement): HTMLElement {
  const layer = container.querySelector<HTMLElement>('.wc-graph-canvas__nodes');

  if (layer === null) {
    throw new Error('Falta la capa de nodos');
  }

  return layer;
}

function translationOf(element: HTMLElement): { x: number; y: number } {
  const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(
    element.style.transform,
  );
  const x = Number(match?.[1] ?? Number.NaN);
  const y = Number(match?.[2] ?? Number.NaN);

  return { x, y };
}

/** Cámara completa aplicada a una capa (`translate` + `scale`). */
function cameraOf(element: HTMLElement): GraphCamera {
  const match =
    /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(
      element.style.transform,
    );

  if (match === null) {
    throw new Error(`Transform inesperado: ${element.style.transform}`);
  }

  return {
    x: Number(match[1]),
    y: Number(match[2]),
    scale: Number(match[3]),
  };
}

function zoomPercent(): number {
  const text = screen.getByText(/Zoom \d+ %/).textContent ?? '';
  const match = /(\d+)/.exec(text);

  return Number(match?.[1] ?? Number.NaN);
}

describe('cámara del grafo', () => {
  it('acota la escala entre el mínimo y el máximo', () => {
    expect(clampGraphScale(0)).toBe(GRAPH_MIN_SCALE);
    expect(clampGraphScale(100)).toBe(GRAPH_MAX_SCALE);
    expect(clampGraphScale(Number.NaN)).toBe(1);
    expect(clampGraphScale(0.5)).toBe(0.5);
  });

  it('desplaza la cámara sin cambiar la escala', () => {
    expect(panGraphCamera({ x: 10, y: 20, scale: 2 }, 30, -5)).toEqual({
      x: 40,
      y: 15,
      scale: 2,
    });
  });

  it('el zoom conserva el punto del mundo bajo el ancla', () => {
    const camera: GraphCamera = { x: 30, y: 40, scale: 1.5 };
    const anchor = { x: 200, y: 150 };
    const before = screenToGraphWorld(camera, anchor);
    const after = zoomGraphCameraAt(camera, anchor, 1.2);
    const worldAfter = screenToGraphWorld(after, anchor);

    expect(after.scale).toBeCloseTo(1.8);
    expect(worldAfter.x).toBeCloseTo(before.x);
    expect(worldAfter.y).toBeCloseTo(before.y);
    // Ida y vuelta: el punto del mundo vuelve al ancla en pantalla.
    expect(graphWorldToScreen(after, worldAfter).x).toBeCloseTo(anchor.x);
    expect(graphWorldToScreen(after, worldAfter).y).toBeCloseTo(anchor.y);
  });

  it('el zoom no sale de los límites', () => {
    const camera: GraphCamera = { x: 0, y: 0, scale: 1 };

    expect(zoomGraphCameraAt(camera, { x: 0, y: 0 }, 100).scale).toBe(
      GRAPH_MAX_SCALE,
    );
    expect(zoomGraphCameraAt(camera, { x: 0, y: 0 }, 0.0001).scale).toBe(
      GRAPH_MIN_SCALE,
    );
  });

  it('calcula el rectángulo del contenido con margen', () => {
    expect(graphBounds(new Map())).toBeNull();

    expect(
      graphBounds(
        makePositions([
          ['a', { x: 10, y: 20 }],
          ['b', { x: 50, y: 60 }],
        ]),
        5,
        10,
      ),
    ).toEqual({ minX: 5, minY: 10, maxX: 55, maxY: 70 });
  });

  it('el encuadre cabe el contenido y lo centra sin ampliar de más', () => {
    const viewportSize = { width: 800, height: 600 };
    const bounds = { minX: 0, minY: 0, maxX: 2_000, maxY: 1_000 };
    const camera = fitGraphCamera(bounds, viewportSize, 50);

    // Escala = min((800-100)/2000, (600-100)/1000) = 0,35.
    expect(camera.scale).toBeCloseTo(0.35);
    expect(camera.x + 1_000 * camera.scale).toBeCloseTo(400);
    expect(camera.y + 500 * camera.scale).toBeCloseTo(300);

    const tiny = fitGraphCamera(
      { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      viewportSize,
    );

    expect(tiny.scale).toBe(1);
  });

  it('el 100 % conserva el punto del mundo en el centro', () => {
    const viewportSize = { width: 800, height: 600 };
    const camera: GraphCamera = { x: 20, y: 10, scale: 0.5 };
    const center = screenToGraphWorld(camera, { x: 400, y: 300 });
    const next = actualSizeGraphCamera(camera, viewportSize);

    expect(next.scale).toBe(1);
    expect(screenToGraphWorld(next, { x: 400, y: 300 })).toEqual(center);
  });

  it('centrar un nodo conserva la escala', () => {
    const camera: GraphCamera = { x: 0, y: 0, scale: 0.5 };

    expect(
      centerGraphCamera(camera, { width: 800, height: 600 }, { x: 100, y: 50 }),
    ).toEqual({ x: 350, y: 275, scale: 0.5 });
  });
});

describe('lienzo del grafo', () => {
  const positions = makePositions([
    ['entity-mara', { x: 100, y: 100 }],
    ['entity-puerto', { x: 300, y: 200 }],
  ]);

  it('pinta los nodos como botones y las aristas con su tipo', () => {
    stubViewportRect();
    renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );

    expect(
      screen.getByRole('button', { name: /Mara Viento/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Puerto Sal/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('Ubicado en')).toBeInTheDocument();
  });

  it('anuncia la selección con aria-pressed y avisa del clic', () => {
    stubViewportRect();
    const onSelectNode = vi.fn();

    renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        selectedIds={['entity-mara']}
        onSelectNode={onSelectNode}
        label={messages.graph.canvasLabel}
      />,
    );

    expect(screen.getByRole('button', { name: /Mara Viento/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: /Puerto Sal/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    fireEvent.click(screen.getByRole('button', { name: /Puerto Sal/ }));

    expect(onSelectNode).toHaveBeenCalledWith('entity-puerto');
  });

  it('el modo completo añade la portada de la ficha', () => {
    stubViewportRect();
    const { container, rerender } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );

    expect(container.querySelector('.wc-graph-node__cover')).toBeNull();

    rerender(
      <I18nProvider locale="es">
        <GraphCanvas
          nodes={[mara, puerto]}
          edges={[]}
          positions={positions}
          mode="full"
          label={messages.graph.canvasLabel}
        />
      </I18nProvider>,
    );

    expect(container.querySelector('.wc-graph-node__cover')).toHaveAttribute(
      'src',
      'wc-asset://thumb/asset-cover',
    );
  });

  it('el teclado panea, acerca y restablece el encuadre y el 100 %', () => {
    stubViewportRect();
    const { container } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={makePositions([
          ['entity-mara', { x: 0, y: 0 }],
          ['entity-puerto', { x: 2_000, y: 1_000 }],
        ])}
        label={messages.graph.canvasLabel}
      />,
    );

    const surface = viewport();
    const fitted = zoomPercent();
    const before = translationOf(nodesLayer(container));

    surface.focus();
    fireEvent.keyDown(surface, { key: 'ArrowRight' });
    fireEvent.keyDown(surface, { key: 'ArrowUp', shiftKey: true });

    const panned = translationOf(nodesLayer(container));

    expect(panned.x - before.x).toBeCloseTo(-48);
    expect(panned.y - before.y).toBeCloseTo(144);

    fireEvent.keyDown(surface, { key: '+' });
    expect(zoomPercent()).toBeGreaterThan(fitted);

    fireEvent.keyDown(surface, { key: '1' });
    expect(zoomPercent()).toBe(100);

    fireEvent.keyDown(surface, { key: '0' });
    expect(zoomPercent()).toBe(fitted);
  });

  it('la rueda acerca anclada al puntero', () => {
    stubViewportRect();
    renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );

    const before = zoomPercent();

    fireEvent.wheel(viewport(), {
      deltaY: -100,
      clientX: 400,
      clientY: 300,
    });

    expect(zoomPercent()).toBeGreaterThan(before);
  });

  it('arrastrar con el puntero desplaza la cámara', () => {
    stubViewportRect();
    const { container } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );

    const surface = viewport();
    const before = translationOf(nodesLayer(container));

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 1,
      clientX: 60,
      clientY: 40,
    });
    fireEvent.pointerUp(surface, { pointerId: 1 });

    const after = translationOf(nodesLayer(container));

    expect(after.x - before.x).toBeCloseTo(50);
    expect(after.y - before.y).toBeCloseTo(30);
  });

  it('centra el nodo enfocado sin cambiar el zoom', () => {
    stubViewportRect();
    const widePositions = makePositions([
      ['entity-mara', { x: 0, y: 0 }],
      ['entity-puerto', { x: 2_000, y: 1_000 }],
    ]);
    const { container, rerender } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[]}
        positions={widePositions}
        label={messages.graph.canvasLabel}
      />,
    );
    const zoomBefore = zoomPercent();
    const before = translationOf(nodesLayer(container));

    rerender(
      <I18nProvider locale="es">
        <GraphCanvas
          nodes={[mara, puerto]}
          edges={[]}
          positions={widePositions}
          focusNodeId="entity-puerto"
          label={messages.graph.canvasLabel}
        />
      </I18nProvider>,
    );

    const after = translationOf(nodesLayer(container));

    expect(after).not.toEqual(before);
    expect(zoomPercent()).toBe(zoomBefore);
  });

  it('un grafo vacío no rompe y deshabilita el encuadre', () => {
    stubViewportRect();
    renderWithI18n(
      <GraphCanvas
        nodes={[]}
        edges={[]}
        positions={new Map()}
        label={messages.graph.canvasLabel}
      />,
    );

    expect(viewport()).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: messages.graph.fit }),
    ).toBeDisabled();
  });

  it('no pinta un nodo sin posición', () => {
    stubViewportRect();
    renderWithI18n(
      <GraphCanvas
        nodes={[
          mara,
          {
            ...puerto,
            id: 'entity-sin-posicion',
            name: 'Sin Posición',
          },
        ]}
        edges={[]}
        positions={makePositions([['entity-mara', { x: 10, y: 10 }]])}
        label={messages.graph.canvasLabel}
      />,
    );

    expect(
      screen.getByRole('button', { name: /Mara Viento/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sin Posición/ })).toBeNull();
  });

  it('un solo nodo se pinta al 100 %', () => {
    stubViewportRect();
    renderWithI18n(
      <GraphCanvas
        nodes={[mara]}
        edges={[]}
        positions={makePositions([['entity-mara', { x: 120, y: 80 }]])}
        label={messages.graph.canvasLabel}
      />,
    );

    expect(
      screen.getByRole('button', { name: /Mara Viento/ }),
    ).toBeInTheDocument();
    expect(zoomPercent()).toBe(100);
  });

  it('pulsar un nodo selecciona pero no inicia el paneo', () => {
    stubViewportRect();
    const { container } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );
    const before = translationOf(nodesLayer(container));
    const node = screen.getByRole('button', { name: /Mara Viento/ });

    fireEvent.pointerDown(node, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(viewport(), {
      pointerId: 1,
      clientX: 80,
      clientY: 70,
    });
    fireEvent.pointerUp(viewport(), { pointerId: 1 });

    expect(translationOf(nodesLayer(container))).toEqual(before);
  });

  it('arrastrar un nodo lo mueve y al soltar lo fija', () => {
    stubViewportRect();
    const onPinNode = vi.fn();
    const { container } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        onPinNode={onPinNode}
        label={messages.graph.canvasLabel}
      />,
    );
    const node = screen.getByRole('button', { name: /Mara Viento/ });

    fireEvent.pointerDown(node, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 50, clientY: 30 });

    // Con la cámara al 100 %, el nodo sigue al puntero y su arista también.
    expect(node.style.left).toBe('140px');
    expect(node.style.top).toBe('120px');
    expect(
      container.querySelector('.wc-graph-canvas__edge-line'),
    ).toHaveAttribute('x1', '140');

    fireEvent.pointerUp(node, { pointerId: 1 });

    expect(onPinNode).toHaveBeenCalledWith('entity-mara', { x: 140, y: 120 });
    expect(screen.getByRole('status')).toHaveTextContent(
      messages.graph.nodePinned('Mara Viento'),
    );
  });

  it('un clic sin superar el umbral selecciona y no fija', () => {
    stubViewportRect();
    const onSelectNode = vi.fn();
    const onPinNode = vi.fn();

    renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        onSelectNode={onSelectNode}
        onPinNode={onPinNode}
        label={messages.graph.canvasLabel}
      />,
    );
    const node = screen.getByRole('button', { name: /Mara Viento/ });

    fireEvent.pointerDown(node, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    // Movimiento por debajo del umbral: el gesto sigue siendo un clic.
    fireEvent.pointerMove(node, {
      pointerId: 1,
      clientX: 10 + GRAPH_DRAG_THRESHOLD / 2,
      clientY: 10,
    });
    fireEvent.pointerUp(node, { pointerId: 1 });
    fireEvent.click(node);

    expect(onSelectNode).toHaveBeenCalledWith('entity-mara');
    expect(onPinNode).not.toHaveBeenCalled();
  });

  it('soltar un arrastre no dispara la selección', () => {
    stubViewportRect();
    const onSelectNode = vi.fn();
    const onPinNode = vi.fn();

    renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        onSelectNode={onSelectNode}
        onPinNode={onPinNode}
        label={messages.graph.canvasLabel}
      />,
    );
    const node = screen.getByRole('button', { name: /Mara Viento/ });

    fireEvent.pointerDown(node, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 90, clientY: 70 });
    fireEvent.pointerUp(node, { pointerId: 1 });
    fireEvent.click(node);

    expect(onPinNode).toHaveBeenCalledTimes(1);
    expect(onSelectNode).not.toHaveBeenCalled();
  });

  it('cancelar el puntero descarta el arrastre sin fijar', () => {
    stubViewportRect();
    const onPinNode = vi.fn();

    renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        onPinNode={onPinNode}
        label={messages.graph.canvasLabel}
      />,
    );
    const node = screen.getByRole('button', { name: /Mara Viento/ });

    fireEvent.pointerDown(node, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 90, clientY: 70 });
    expect(node.style.left).not.toBe('100px');

    fireEvent.pointerCancel(node, { pointerId: 1 });

    expect(onPinNode).not.toHaveBeenCalled();
    expect(node.style.left).toBe('100px');
    expect(node.style.top).toBe('100px');
  });

  it('Supr y doble clic liberan la fijación de un nodo', () => {
    stubViewportRect();
    const onUnpinNode = vi.fn();

    renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={makePositions([
          ['entity-mara', { x: 100, y: 100, pinned: true }],
          ['entity-puerto', { x: 300, y: 200 }],
        ])}
        onUnpinNode={onUnpinNode}
        label={messages.graph.canvasLabel}
      />,
    );
    const node = screen.getByRole('button', { name: /Mara Viento/ });

    expect(node).toHaveAttribute('data-pinned', 'true');
    expect(node).toHaveAttribute('aria-keyshortcuts', 'Delete');

    fireEvent.keyDown(node, { key: 'Delete' });

    expect(onUnpinNode).toHaveBeenCalledWith('entity-mara');
    expect(screen.getByRole('status')).toHaveTextContent(
      messages.graph.nodeUnpinned('Mara Viento'),
    );

    fireEvent.doubleClick(node);

    expect(onUnpinNode).toHaveBeenCalledTimes(2);
  });

  it('un nodo sin fijar no responde a Supr ni al doble clic', () => {
    stubViewportRect();
    const onUnpinNode = vi.fn();

    renderWithI18n(
      <GraphCanvas
        nodes={[mara]}
        edges={[]}
        positions={positions}
        onUnpinNode={onUnpinNode}
        label={messages.graph.canvasLabel}
      />,
    );
    const node = screen.getByRole('button', { name: /Mara Viento/ });

    expect(node).not.toHaveAttribute('data-pinned');
    expect(node).not.toHaveAttribute('aria-keyshortcuts');

    fireEvent.keyDown(node, { key: 'Delete' });
    fireEvent.doubleClick(node);

    expect(onUnpinNode).not.toHaveBeenCalled();
  });

  it('los botones de encuadre y 100 % mueven la cámara', () => {
    stubViewportRect();
    const widePositions = makePositions([
      ['entity-mara', { x: 0, y: 0 }],
      ['entity-puerto', { x: 2_000, y: 1_000 }],
    ]);

    renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[]}
        positions={widePositions}
        label={messages.graph.canvasLabel}
      />,
    );

    const fitted = zoomPercent();

    fireEvent.keyDown(viewport(), { key: '+' });
    expect(zoomPercent()).toBeGreaterThan(fitted);

    fireEvent.click(screen.getByRole('button', { name: messages.graph.fit }));
    expect(zoomPercent()).toBe(fitted);

    fireEvent.click(
      screen.getByRole('button', { name: messages.graph.actualSize }),
    );
    expect(zoomPercent()).toBe(100);
  });

  it('centrar conserva el zoom y devuelve el contenido al centro', () => {
    stubViewportRect();
    const widePositions = makePositions([
      ['entity-mara', { x: 0, y: 0 }],
      ['entity-puerto', { x: 2_000, y: 1_000 }],
    ]);
    const { container } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[]}
        positions={widePositions}
        label={messages.graph.canvasLabel}
      />,
    );
    const surface = viewport();

    fireEvent.keyDown(surface, { key: '+' });

    const zoomed = zoomPercent();

    // Un paneo saca el contenido del centro; centrar debe devolverlo sin
    // tocar la escala, que es lo que sí recalcula el encuadre.
    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 1,
      clientX: 120,
      clientY: 80,
    });
    fireEvent.pointerUp(surface, { pointerId: 1 });

    fireEvent.click(screen.getByRole('button', { name: messages.graph.center }));

    expect(zoomPercent()).toBe(zoomed);

    const camera = cameraOf(nodesLayer(container));
    const centered = screenToGraphWorld(camera, { x: 400, y: 300 });

    // Centro del contenido (posiciones 0,0 y 2 000,1 000) en el centro del
    // viewport de 800 × 600.
    expect(centered.x).toBeCloseTo(1_000);
    expect(centered.y).toBeCloseTo(500);
  });

  it('la barra del lienzo aloja el botón de pantalla completa con su estado', () => {
    stubViewportRect();
    const toggle = vi.fn();
    const canvas = (
      pending: boolean,
      mode: 'native' | null,
    ): ReactElement => (
      <I18nProvider locale="es">
        <GraphCanvas
          nodes={[mara]}
          edges={[]}
          positions={positions}
          fullscreenMode={mode}
          fullscreenPending={pending}
          onToggleFullscreen={toggle}
          fullscreenButtonRef={{ current: null }}
          label={messages.graph.canvasLabel}
        />
      </I18nProvider>
    );
    const { rerender } = render(canvas(false, null));
    const actions = screen.getByRole('group', {
      name: messages.graph.canvasActions,
    });

    fireEvent.click(
      within(actions).getByRole('button', {
        name: messages.graph.fullscreen.enter,
      }),
    );

    expect(toggle).toHaveBeenCalledTimes(1);

    rerender(canvas(true, null));

    const pending = within(actions).getByRole('button', {
      name: messages.graph.fullscreen.enter,
    });

    expect(pending).toBeDisabled();
    expect(pending).toHaveAttribute('aria-busy', 'true');

    rerender(canvas(false, 'native'));

    const exit = within(actions).getByRole('button', {
      name: messages.graph.fullscreen.exit,
    });

    expect(exit).toHaveAttribute('aria-pressed', 'true');
    expect(exit).not.toBeDisabled();
  });

  it('volver a enfocar el mismo nodo tras limpiar el foco lo recentra', () => {
    stubViewportRect();
    const widePositions = makePositions([
      ['entity-mara', { x: 0, y: 0 }],
      ['entity-puerto', { x: 2_000, y: 1_000 }],
    ]);
    const canvas = (focusNodeId: string | null): ReactElement => (
      <I18nProvider locale="es">
        <GraphCanvas
          nodes={[mara, puerto]}
          edges={[]}
          positions={widePositions}
          focusNodeId={focusNodeId}
          label={messages.graph.canvasLabel}
        />
      </I18nProvider>
    );
    const { container, rerender } = render(canvas('entity-puerto'));
    const focused = translationOf(nodesLayer(container));
    const surface = viewport();

    // Un paneo manual aleja la cámara del nodo enfocado.
    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 1,
      clientX: 90,
      clientY: 60,
    });
    fireEvent.pointerUp(surface, { pointerId: 1 });
    expect(translationOf(nodesLayer(container))).not.toEqual(focused);

    rerender(canvas(null));
    rerender(canvas('entity-puerto'));

    expect(translationOf(nodesLayer(container))).toEqual(focused);
  });

  it('redimensionar conserva el centro de la vista y la escala', () => {
    const size = stubViewportRect();
    const { container } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );
    const before = translationOf(nodesLayer(container));
    const zoomBefore = zoomPercent();

    size.width = 1_000;
    size.height = 700;
    fireEvent(window, new Event('resize'));

    const after = translationOf(nodesLayer(container));

    expect(after.x - before.x).toBeCloseTo(100);
    expect(after.y - before.y).toBeCloseTo(50);
    expect(zoomPercent()).toBe(zoomBefore);
  });

  it('redimensionar con ResizeObserver conserva el centro', () => {
    const callbacks: ResizeObserverCallback[] = [];

    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly callback: ResizeObserverCallback;

        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
          callbacks.push(callback);
        }

        observe(): void {}
        disconnect(): void {}
      },
    );
    stubViewportRect();
    const { container } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );
    const before = translationOf(nodesLayer(container));
    const zoomBefore = zoomPercent();
    const callback = callbacks[0];

    if (callback === undefined) {
      throw new Error('ResizeObserver no se registró');
    }

    act(() => {
      callback(
        [
          {
            contentRect: { width: 1_000, height: 700 },
          } as ResizeObserverEntry,
        ],
        {} as ResizeObserver,
      );
    });

    const after = translationOf(nodesLayer(container));

    expect(after.x - before.x).toBeCloseTo(100);
    expect(after.y - before.y).toBeCloseTo(50);
    expect(zoomPercent()).toBe(zoomBefore);
  });

  it('ofrece las conexiones a tecnologías de asistencia', () => {
    stubViewportRect();
    const { container } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );
    const list = screen.getByRole('list', {
      name: messages.graph.edgesLabel,
    });

    expect(
      within(list).getByText('Mara Viento → Puerto Sal: Ubicado en'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('svg.wc-graph-canvas__edges'),
    ).toHaveAttribute('aria-hidden', 'true');
  });

  it('los atajos funcionan con el foco en la barra de acciones', () => {
    stubViewportRect();
    renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );

    const before = zoomPercent();
    const fitButton = screen.getByRole('button', {
      name: messages.graph.fit,
    });

    fitButton.focus();
    fireEvent.keyDown(fitButton, { key: '+' });

    expect(zoomPercent()).toBeGreaterThan(before);
  });

  it('resalta las aristas y vecinos del nodo bajo el puntero y atenúa el resto', () => {
    stubViewportRect();
    const { container } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto, bruma]}
        edges={[locatedIn, puertoToBruma]}
        positions={makePositions([
          ['entity-mara', { x: 100, y: 100 }],
          ['entity-puerto', { x: 300, y: 200 }],
          ['entity-bruma', { x: 500, y: 300 }],
        ])}
        label={messages.graph.canvasLabel}
      />,
    );
    const edgeStates = (): (string | null)[] =>
      [...container.querySelectorAll('.wc-graph-canvas__edge')].map((edge) =>
        edge.getAttribute('data-state'),
      );

    expect(edgeStates()).toEqual([null, null]);

    const maraButton = screen.getByRole('button', { name: /Mara Viento/ });
    fireEvent.pointerOver(maraButton);

    expect(maraButton).toHaveAttribute('data-state', 'active');
    expect(screen.getByRole('button', { name: /Puerto Sal/ })).toHaveAttribute(
      'data-state',
      'neighbor',
    );
    expect(screen.getByRole('button', { name: /Bruma/ })).toHaveAttribute(
      'data-state',
      'dimmed',
    );
    // Solo la arista incidente al nodo activo conserva el contraste.
    expect(edgeStates()).toEqual(['highlighted', 'dimmed']);

    fireEvent.pointerOut(maraButton);

    expect(maraButton).not.toHaveAttribute('data-state');
    expect(edgeStates()).toEqual([null, null]);
  });

  it('el foco resalta el nodo y describe sus conexiones de forma accesible', () => {
    stubViewportRect();
    renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[locatedIn]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );
    const maraButton = screen.getByRole('button', { name: /Mara Viento/ });

    expect(maraButton).not.toHaveAttribute('aria-describedby');

    fireEvent.focus(maraButton);

    expect(maraButton).toHaveAttribute('data-state', 'active');

    const describedBy = maraButton.getAttribute('aria-describedby');

    expect(describedBy).not.toBeNull();
    expect(document.getElementById(describedBy ?? '')).toHaveTextContent(
      'Conexiones de Mara Viento: Puerto Sal (Ubicado en).',
    );
    expect(
      within(
        screen.getByRole('list', { name: messages.graph.edgesLabel }),
      ).getByText('Mara Viento → Puerto Sal: Ubicado en'),
    ).toHaveAttribute('aria-current', 'true');

    fireEvent.blur(maraButton);

    expect(maraButton).not.toHaveAttribute('data-state');
    expect(maraButton).not.toHaveAttribute('aria-describedby');
  });

  it('la selección más reciente mantiene el resaltado al cambiar de nodo', () => {
    stubViewportRect();
    const canvas = (selectedIds: readonly string[]): ReactElement => (
      <I18nProvider locale="es">
        <GraphCanvas
          nodes={[mara, puerto]}
          edges={[locatedIn]}
          positions={positions}
          selectedIds={selectedIds}
          label={messages.graph.canvasLabel}
        />
      </I18nProvider>
    );
    const { rerender } = render(canvas(['entity-mara']));

    expect(screen.getByRole('button', { name: /Mara Viento/ })).toHaveAttribute(
      'data-state',
      'active',
    );
    expect(screen.getByRole('button', { name: /Puerto Sal/ })).toHaveAttribute(
      'data-state',
      'neighbor',
    );

    rerender(canvas(['entity-mara', 'entity-puerto']));

    expect(screen.getByRole('button', { name: /Puerto Sal/ })).toHaveAttribute(
      'data-state',
      'active',
    );
    expect(screen.getByRole('button', { name: /Mara Viento/ })).toHaveAttribute(
      'data-state',
      'neighbor',
    );
  });

  it('un nodo aislado se resalta sin aristas y atenúa al resto', () => {
    stubViewportRect();
    const { container } = renderWithI18n(
      <GraphCanvas
        nodes={[mara, puerto]}
        edges={[]}
        positions={positions}
        label={messages.graph.canvasLabel}
      />,
    );
    const maraButton = screen.getByRole('button', { name: /Mara Viento/ });

    fireEvent.pointerOver(maraButton);

    expect(maraButton).toHaveAttribute('data-state', 'active');
    expect(screen.getByRole('button', { name: /Puerto Sal/ })).toHaveAttribute(
      'data-state',
      'dimmed',
    );
    expect(container.querySelector('.wc-graph-canvas__edge')).toBeNull();
    expect(
      screen.getByText('Mara Viento no tiene conexiones.'),
    ).toBeInTheDocument();
  });

  it('cambiar de modo conserva la cámara y el resaltado', () => {
    stubViewportRect();
    const canvas = (mode: 'simple' | 'full'): ReactElement => (
      <I18nProvider locale="es">
        <GraphCanvas
          nodes={[mara, puerto]}
          edges={[locatedIn]}
          positions={positions}
          mode={mode}
          label={messages.graph.canvasLabel}
        />
      </I18nProvider>
    );
    const { container, rerender } = render(canvas('simple'));
    const surface = viewport();

    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 1,
      clientX: 40,
      clientY: 30,
    });
    fireEvent.pointerUp(surface, { pointerId: 1 });

    const camera = translationOf(nodesLayer(container));

    fireEvent.pointerOver(screen.getByRole('button', { name: /Puerto Sal/ }));
    expect(container.querySelector('.wc-graph-node__cover')).toBeNull();

    rerender(canvas('full'));

    expect(translationOf(nodesLayer(container))).toEqual(camera);
    expect(screen.getByRole('button', { name: /Puerto Sal/ })).toHaveAttribute(
      'data-state',
      'active',
    );
    expect(container.querySelector('.wc-graph-node__cover')).not.toBeNull();
  });
});
