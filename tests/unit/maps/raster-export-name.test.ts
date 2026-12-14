import { describe, expect, it } from 'vitest';

import {
  MAP_EXPORT_FALLBACK_NAME,
  MAP_EXPORT_NAME_MAX_LENGTH,
  sanitizeMapExportName,
  suggestMapExportName,
} from '@/renderer/raster/export-name';

describe('nombre de la exportación', () => {
  it('sanea el nombre del archivo sin rutas ni extensión', () => {
    expect(sanitizeMapExportName('Costa norte')).toBe('Costa norte');
    expect(sanitizeMapExportName('C:\\mapas\\costa norte.geojson')).toBe(
      'C mapas costa norte',
    );
    expect(sanitizeMapExportName('mapa.svg')).toBe('mapa');
    expect(sanitizeMapExportName('mapa.png')).toBe('mapa');
    expect(sanitizeMapExportName('mapa.geojson')).toBe('mapa');
    expect(sanitizeMapExportName('  ...mapa...  ')).toBe('mapa');
    expect(sanitizeMapExportName('')).toBe(MAP_EXPORT_FALLBACK_NAME);
    expect(sanitizeMapExportName('   ')).toBe(MAP_EXPORT_FALLBACK_NAME);
    expect(sanitizeMapExportName('...')).toBe(MAP_EXPORT_FALLBACK_NAME);
    expect(sanitizeMapExportName('Isla de Año Nuevo')).toBe(
      'Isla de Año Nuevo',
    );
    expect(sanitizeMapExportName('a<b>c:d"e|f?g*h')).toBe('a b c d e f g h');
    expect(sanitizeMapExportName('control\u0007aquí')).toBe('control aquí');
    expect(sanitizeMapExportName('x'.repeat(300))).toHaveLength(
      MAP_EXPORT_NAME_MAX_LENGTH,
    );
  });

  it('sugiere el nombre del mapa con el mismo saneado', () => {
    expect(suggestMapExportName('Costa/norte')).toBe('Costa norte');
  });
});
