import { describe, expect, it } from 'vitest';

import { es as messages } from '@/renderer/messages/es';
import { importErrorMessage } from '@/renderer/maps/editor/import-feedback';

/**
 * Mensajes de importación de GeoJSON (#155, §10.4).
 *
 * El parser aplana los `Multi*` y rechaza `GeometryCollection`; el renderer
 * debe traducir cada código a su mensaje propio sin caer en el genérico.
 */
describe('import-feedback', () => {
  const errors = messages.maps.editor.import.errors;

  it('traduce GeometryCollection a un mensaje específico', () => {
    const message = importErrorMessage(
      'MAP_GEOJSON_GEOMETRY_COLLECTION',
      errors,
    );

    expect(message).toBe(errors.geometryCollection);
    expect(message).toMatch(/colección de geometrías/i);
    expect(message).not.toBe(errors.multiGeometry);
    expect(message).not.toBe(errors.unknown);
  });

  it('conserva los códigos de #154', () => {
    expect(importErrorMessage('MAP_GEOJSON_TOO_LARGE', errors)).toBe(
      errors.tooLarge,
    );
    expect(importErrorMessage('MAP_GEOJSON_MULTI_GEOMETRY', errors)).toBe(
      errors.multiGeometry,
    );
    expect(importErrorMessage('MAP_GEOJSON_POLYGON_HOLES', errors)).toBe(
      errors.holes,
    );
    expect(importErrorMessage('MAP_GEOJSON_INVALID_JSON', errors)).toBe(
      errors.invalidJson,
    );
  });

  it('el aviso de aplanado nombra el recuento y la acción', () => {
    expect(
      messages.maps.editor.import.flattened('2 geometrías múltiples'),
    ).toBe('Se han aplanado 2 geometrías múltiples en elementos individuales.');
    expect(messages.maps.editor.import.flattenedItems.other).toBe(
      '{count} geometrías múltiples',
    );
  });
});
