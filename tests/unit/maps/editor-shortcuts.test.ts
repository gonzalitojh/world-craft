import { describe, expect, it } from 'vitest';

import {
  MAP_EDITOR_CANVAS_ARIA_KEYSHORTCUTS,
  resolveMapEditorShortcut,
  type MapKeyboardInput,
  type MapShortcutContext,
} from '@/renderer/maps/editor/shortcuts';

function key(
  value: string,
  modifiers: Partial<MapKeyboardInput> = {},
): MapKeyboardInput {
  return { key: value, ...modifiers };
}

const canvas: MapShortcutContext = { canvasFocused: true };

describe('atajos del editor', () => {
  it('mapea las letras de herramienta sin modificadores', () => {
    expect(resolveMapEditorShortcut(key('v'))).toBe('select');
    expect(resolveMapEditorShortcut(key('V'))).toBe('select');
    expect(resolveMapEditorShortcut(key('p'))).toBe('point');
    expect(resolveMapEditorShortcut(key('l'))).toBe('linestring');
    expect(resolveMapEditorShortcut(key('g'))).toBe('polygon');
    expect(resolveMapEditorShortcut(key('r'))).toBe('rectangle');
    expect(resolveMapEditorShortcut(key('c'))).toBe('circle');
  });

  it('mapea deshacer, rehacer y guardar con Ctrl o Cmd', () => {
    expect(resolveMapEditorShortcut(key('z', { ctrlKey: true }))).toBe('undo');
    expect(resolveMapEditorShortcut(key('z', { metaKey: true }))).toBe('undo');
    expect(
      resolveMapEditorShortcut(key('z', { ctrlKey: true, shiftKey: true })),
    ).toBe('redo');
    expect(resolveMapEditorShortcut(key('y', { ctrlKey: true }))).toBe('redo');
    expect(resolveMapEditorShortcut(key('s', { ctrlKey: true }))).toBe('save');
    expect(resolveMapEditorShortcut(key('S', { metaKey: true }))).toBe('save');
  });

  it('mapea borrar, cancelar, terminar y las teclas de vista del lienzo', () => {
    expect(resolveMapEditorShortcut(key('Delete'))).toBe('delete');
    expect(resolveMapEditorShortcut(key('Escape'))).toBe('escape');
    expect(resolveMapEditorShortcut(key('Enter'), canvas)).toBe('finish');
    expect(resolveMapEditorShortcut(key('+'), canvas)).toBe('zoom-in');
    expect(resolveMapEditorShortcut(key('='), canvas)).toBe('zoom-in');
    expect(resolveMapEditorShortcut(key('-'), canvas)).toBe('zoom-out');
    expect(resolveMapEditorShortcut(key('_'), canvas)).toBe('zoom-out');
    expect(resolveMapEditorShortcut(key('0'), canvas)).toBe('fit');
  });

  it('no secuestra el zoom ni Intro fuera del lienzo', () => {
    expect(resolveMapEditorShortcut(key('+'))).toBeNull();
    expect(resolveMapEditorShortcut(key('-'))).toBeNull();
    expect(resolveMapEditorShortcut(key('0'))).toBeNull();
    expect(resolveMapEditorShortcut(key('Enter'))).toBeNull();
  });

  it('ignora campos de texto, contentEditable y diálogos', () => {
    expect(
      resolveMapEditorShortcut(key('v'), {
        target: { tagName: 'INPUT' },
      }),
    ).toBeNull();
    expect(
      resolveMapEditorShortcut(key('Delete'), {
        target: { tagName: 'TEXTAREA' },
      }),
    ).toBeNull();
    expect(
      resolveMapEditorShortcut(key('Escape'), {
        target: { tagName: 'SELECT' },
      }),
    ).toBeNull();
    expect(
      resolveMapEditorShortcut(key('p'), {
        target: { isContentEditable: true },
      }),
    ).toBeNull();
    expect(
      resolveMapEditorShortcut(key('g'), {
        target: { role: 'textbox' },
      }),
    ).toBeNull();
    expect(
      resolveMapEditorShortcut(key('s', { ctrlKey: true }), {
        target: { inDialog: true },
      }),
    ).toBeNull();
  });

  it('no intercepta atajos del sistema ni combinaciones no mapeadas', () => {
    expect(resolveMapEditorShortcut(key('k', { ctrlKey: true }))).toBeNull();
    expect(resolveMapEditorShortcut(key('v', { altKey: true }))).toBeNull();
    expect(
      resolveMapEditorShortcut(key('ArrowUp', { altKey: true })),
    ).toBeNull();
    expect(resolveMapEditorShortcut(key('ArrowUp'), canvas)).toBeNull();
    // `Retroceso` ya no se anuncia ni se intercepta: Terra Draw 1 no permite
    // quitar el último vértice con una API pública.
    expect(resolveMapEditorShortcut(key('Backspace'), canvas)).toBeNull();
    expect(resolveMapEditorShortcut(key('F5'))).toBeNull();
  });

  it('publica los atajos del lienzo en formato ARIA', () => {
    for (const shortcut of [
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
    ]) {
      expect(MAP_EDITOR_CANVAS_ARIA_KEYSHORTCUTS.split(' ')).toContain(
        shortcut,
      );
    }
  });
});
