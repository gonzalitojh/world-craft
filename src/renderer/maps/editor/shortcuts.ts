/**
 * Atajos de teclado del editor de mapas (#154).
 *
 * Mapa puro de tecla a comando. No registra listeners ni conoce React: F4
 * decide cuándo hay foco en el lienzo y ejecuta el comando devuelto. Se ignoran
 * los campos de texto, los diálogos y los atajos del sistema.
 */

/** Herramientas de dibujo del editor. */
export const MAP_EDITOR_TOOLS = [
  'select',
  'point',
  'linestring',
  'polygon',
  'rectangle',
  'circle',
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
] as const;

export type MapEditorCommand = (typeof MAP_EDITOR_COMMANDS)[number];

/**
 * `aria-keyshortcuts` del lienzo, en formato ARIA.
 *
 * Es el contrato del diseño (§4.4): un único tab stop anuncia las herramientas,
 * el historial, el guardado, borrar y cancelar.
 */
export const MAP_EDITOR_CANVAS_ARIA_KEYSHORTCUTS = [
  'V',
  'P',
  'L',
  'G',
  'R',
  'C',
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
}

const TOOL_BY_KEY: Readonly<Record<string, MapEditorTool>> = Object.freeze({
  v: 'select',
  p: 'point',
  l: 'linestring',
  g: 'polygon',
  r: 'rectangle',
  c: 'circle',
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

  if (input.key === 'Delete') {
    return 'delete';
  }

  if (input.key === 'Escape') {
    return 'escape';
  }

  if (context.canvasFocused !== true) {
    return null;
  }

  // `Intro` solo tiene sentido con el lienzo enfocado: en un botón debe
  // activarlo y en un campo no se intercepta (arriba).
  if (input.key === 'Enter') {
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
