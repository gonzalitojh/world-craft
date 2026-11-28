import { describe, expect, it } from 'vitest';

import { createFormatters } from '@/renderer/i18n/formats';
import {
  formatZoomLabel,
  MAP_CANVAS_HELP_ID,
  MAP_CANVAS_KEY_SHORTCUTS,
  mapCanvasAttributes,
} from '@/renderer/maps/accessibility';

describe('accesibilidad del lienzo del visor', () => {
  it('declara un único tab stop con rol de aplicación y atajos', () => {
    const attributes = mapCanvasAttributes('Mapa «Costa norte»');

    expect(attributes).toEqual({
      role: 'application',
      'aria-label': 'Mapa «Costa norte»',
      'aria-describedby': MAP_CANVAS_HELP_ID,
      tabIndex: 0,
      'aria-keyshortcuts': MAP_CANVAS_KEY_SHORTCUTS,
    });
    expect(MAP_CANVAS_HELP_ID).toBe('wc-map-help');
  });

  it('formatea el zoom con un decimal y el Intl del renderer', () => {
    const formats = createFormatters('es');

    expect(formatZoomLabel(3.44, formats.formatNumber)).toBe('3,4');
    expect(formatZoomLabel(3, formats.formatNumber)).toBe('3,0');
    expect(formatZoomLabel(Number.NaN, formats.formatNumber)).toBe('0,0');
  });
});
