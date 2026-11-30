/**
 * Atajos de teclado del editor de mapas (#154, #155).
 *
 * Mapa puro de tecla a comando. No registra listeners ni conoce React: F4
 * decide cuándo hay foco en el lienzo y ejecuta el comando devuelto. Se ignoran
 * los campos de texto, los diálogos y los atajos del sistema.
 *
 * #155 añade «Medir» (M), el ajuste (A), el ciclo de elementos (`[`/`]`), el
 * nudge con flechas (solo con selección y foco en el lienzo) y la adaptación de
 * `Intro` al punto y a la medida.
 */

/** Herramientas de dibujo y herramientas efímeras del editor. */
export const MAP_EDITOR_TOOLS = [
  'select',
  'point',
  'linestring',
  'polygon',
  'rectangle',
  'circle',
  'measure',
] as const;

export type MapEditorTool = (typeof MAP_EDITOR_TOOLS)[number];

/** Comandos que puede resolver el teclado. */
export const MAP_EDITOR_COMMANDS = [
  ...MAP_EDITOR_TOOLS,
  'undo',
  'redo',
  'save',
  'delete',
  'escape',
  'finish',
  'zoom-in',
  'zoom-out',
  'fit',
  'toggle-snap',
  'previous-feature',
  'next-feature',
  'nudge-up',
  'nudge-down',
  'nudge-left',
  'nudge-right',
  'add-point',
  'finish-measure',
] as const;

export type MapEditorCommand = (typeof MAP_EDITOR_COMMANDS)[number];

/**
 * `aria-keyshortcuts` del lienzo, en formato ARIA.
 *
 * Es el contrato del diseño (§4.4 de #154 y §9.2 de #155): un único tab stop
 * anuncia las herramientas, la medida, el ajuste, el ciclo de elementos, el
 * nudge, el historial, el guardado, borrar y cancelar.
 */
export const MAP_EDITOR_CANVAS_ARIA_KEYSHORTCUTS = [
  'V',
  'P',
  'L',
  'G',
  'R',
  'C',
  'M',
  'A',
  '[',
  ']',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Control+Z',
  'Control+Shift+Z',
  'Control+Y',
  'Control+S',
  'Delete',
  'Escape',
  'Enter',
].join(' ');

/** Evento de teclado mínimo que consume el resolvedor. */
export interface MapKeyboardInput {
  readonly key: string;
  readonly ctrlKey?: boolean | undefined;
  readonly metaKey?: boolean | undefined;
  readonly shiftKey?: boolean | undefined;
  readonly altKey?: boolean | undefined;
}

/** Elemento con foco; permite descartar campos y diálogos. */
export interface MapShortcutTarget {
  readonly tagName?: string | undefined;
  readonly isContentEditable?: boolean | undefined;
  readonly role?: string | null | undefined;
  readonly inDialog?: boolean | undefined;
}

/** Contexto del atajo. */
export interface MapShortcutContext {
  readonly target?: MapShortcutTarget | null | undefined;
  /** Solo el lienzo consume zoom, encuadrar y las teclas de dibujo. */
  readonly canvasFocused?: boolean | undefined;
  /** Con selección las flechas son nudge; sin ella, panean. */
  readonly hasSelection?: boolean | undefined;
  /** Herramienta activa; adapta `Intro` al punto y a la medida. */
  readonly tool?: MapEditorTool | undefined;
  /** La medida está activa aunque la herramienta aún no se haya aplicado. */
  readonly measureActive?: boolean | undefined;
}

const TOOL_BY_KEY: Readonly<Record<string, MapEditorTool>> = Object.freeze({
  v: 'select',
  p: 'point',
  l: 'linestring',
  g: 'polygon',
  r: 'rectangle',
  c: 'circle',
  m: 'measure',
});

const NUDGE_BY_KEY: Readonly<Record<string, MapEditorCommand>> = Object.freeze({
  ArrowUp: 'nudge-up',
  ArrowDown: 'nudge-down',
  ArrowLeft: 'nudge-left',
  ArrowRight: 'nudge-right',
});

function isEditableTarget(
  target: MapShortcutTarget | null | undefined,
): boolean {
  if (target === null || target === undefined) {
    return false;
  }

  if (target.inDialog === true || target.isContentEditable === true) {
    return true;
  }

  const tag = (target.tagName ?? '').toLowerCase();

  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }

  return (target.role ?? '') === 'textbox';
}

function isCtrl(input: MapKeyboardInput): boolean {
  return input.ctrlKey === true || input.metaKey === true;
}

/**
 * Traduce una pulsación a un comando del editor.
 *
 * Devuelve `null` si la tecla no es un atajo del editor, si el foco está en un
 * campo o diálogo, si el atajo pertenece al sistema o si el comando necesita el
 * foco del lienzo y no lo tiene.
 */
export function resolveMapEditorShortcut(
  input: MapKeyboardInput,
  context: MapShortcutContext = {},
): MapEditorCommand | null {
  if (typeof input.key !== 'string' || input.key.length === 0) {
    return null;
  }

  if (isEditableTarget(context.target)) {
    return null;
  }

  // Los atajos con Alt pertenecen al sistema o a los menús nativos.
  if (input.altKey === true) {
    return null;
  }

  const key = input.key.toLowerCase();
  const withCtrl = isCtrl(input);

  if (withCtrl) {
    if (key === 'z') {
      return input.shiftKey === true ? 'redo' : 'undo';
    }

    if (key === 'y') {
      return 'redo';
    }

    if (key === 's') {
      return 'save';
    }

    // Ctrl+letra no mapeada: copiar, pegar, seleccionar todo, paleta…
    return null;
  }

  const tool = TOOL_BY_KEY[key];

  if (tool !== undefined) {
    return tool;
  }

  if (key === 'a') {
    return 'toggle-snap';
  }

  if (input.key === 'Delete') {
    return 'delete';
  }

  if (input.key === 'Escape') {
    return 'escape';
  }

  if (context.canvasFocused !== true) {
    return null;
  }

  // `[`/`]` ciclan la capa activa solo desde el lienzo: en la lista mandan las
  // flechas y en un campo manda el texto.
  if (input.key === '[') {
    return 'previous-feature';
  }

  if (input.key === ']') {
    return 'next-feature';
  }

  const nudge = NUDGE_BY_KEY[input.key];

  if (nudge !== undefined) {
    // Sin selección las flechas pertenecen a MapLibre: panean el mapa.
    return context.hasSelection === true ? nudge : null;
  }

  // `Intro` solo tiene sentido con el lienzo enfocado: en un botón debe
  // activarlo y en un campo no se intercepta (arriba). Con la herramienta Punto
  // añade un punto en el centro; con Medir termina la medida; en el resto,
  // termina el borrador.
  if (input.key === 'Enter') {
    if (context.measureActive === true || context.tool === 'measure') {
      return 'finish-measure';
    }

    if (context.tool === 'point') {
      return 'add-point';
    }

    return 'finish';
  }

  if (input.key === '+' || input.key === '=') {
    return 'zoom-in';
  }

  if (input.key === '-' || input.key === '_') {
    return 'zoom-out';
  }

  if (input.key === '0') {
    return 'fit';
  }

  return null;
}
