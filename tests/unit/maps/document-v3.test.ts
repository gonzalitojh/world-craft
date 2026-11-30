import { describe, expect, it } from 'vitest';

import {
  MAP_DOCUMENT_LIMITS,
  MAP_DOCUMENT_VERSION,
  MAP_LABEL_COLOR_ROLES,
  MAP_LABEL_COLOR_TOKENS,
  MAP_LABEL_SIZE_MAX,
  MAP_LABEL_SIZE_MIN,
  MAP_LABEL_TEXT_MAX_LENGTH,
  createDefaultMapLayers,
  createEmptyMapDocument,
  normalizeMapLabelText,
  parseMapDocument,
  parseMapDocumentJson,
  serializeMapDocument,
  validateMapDocument,
  type MapDocument,
  type MapDocumentV2,
  type MapFeature,
  type MapLabel,
} from '@/shared/maps/document';

const point = {
  type: 'Point' as const,
  coordinates: [10, 20] as const,
};

function makeLabel(overrides: Partial<MapLabel> = {}): MapLabel {
  return {
    text: 'Puerto Viejo',
    size: 14,
    color: null,
    halo: true,
    ...overrides,
  };
}

function withFeatures(features: readonly MapFeature[]): MapDocument {
  return { ...createEmptyMapDocument(), features };
}

function featureWithLabel(id: string, label: MapLabel): MapFeature {
  return {
    id,
    layerId: 'places',
    geometry: point,
    properties: {},
    label,
  };
}

describe('documento v3: etiquetas y migración de lectura', () => {
  it('usa la versión 3, el límite de 500 etiquetas y los roles de color de etiqueta', () => {
    expect(MAP_DOCUMENT_VERSION).toBe(3);
    expect(createEmptyMapDocument().version).toBe(3);
    expect(MAP_DOCUMENT_LIMITS.maxLabels).toBe(500);
    expect(MAP_LABEL_COLOR_ROLES).toEqual([
      'ink',
      'moss',
      'ochre',
      'prussian',
      'danger',
    ]);
    expect(MAP_LABEL_COLOR_TOKENS).toEqual({
      ink: '--fg',
      moss: '--accent',
      ochre: '--entity-ochre',
      prussian: '--entity-prussian',
      danger: '--danger',
    });
    expect(MAP_LABEL_SIZE_MIN).toBe(8);
    expect(MAP_LABEL_SIZE_MAX).toBe(48);
    expect(MAP_LABEL_TEXT_MAX_LENGTH).toBe(200);
  });

  it('acepta una feature con etiqueta válida y la conserva al serializar', () => {
    const document = withFeatures([
      featureWithLabel('f1', makeLabel({ color: 'moss', halo: false })),
    ]);
    const result = validateMapDocument(document);

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.document.features[0]?.label).toEqual({
      text: 'Puerto Viejo',
      size: 14,
      color: 'moss',
      halo: false,
    });

    const text = serializeMapDocument(result.document);

    expect(parseMapDocumentJson(text)).toEqual({
      ok: true,
      document: result.document,
    });
  });

  it('normaliza el texto sin controles ni saltos y colapsa espacios', () => {
    expect(normalizeMapLabelText('  Puerto\tViejo\n del   norte  ')).toBe(
      'Puerto Viejo del norte',
    );
    expect(normalizeMapLabelText('\u0000\u0007')).toBe('');
    expect(normalizeMapLabelText('a\u0001b')).toBe('a b');
    expect(normalizeMapLabelText('Faro\r\nViejo')).toBe('Faro Viejo');

    const document = withFeatures([
      featureWithLabel('f1', makeLabel({ text: '  Puerto\tViejo\n' })),
    ]);
    const result = validateMapDocument(document);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.document.features[0]?.label?.text).toBe('Puerto Viejo');
    }
  });

  it('rechaza etiquetas vacías, demasiado largas, con tamaño fuera de rango o rol desconocido', () => {
    const invalidLabels: unknown[] = [
      makeLabel({ text: '   ' }),
      makeLabel({ text: 'x'.repeat(MAP_LABEL_TEXT_MAX_LENGTH + 1) }),
      makeLabel({ size: MAP_LABEL_SIZE_MIN - 1 }),
      makeLabel({ size: MAP_LABEL_SIZE_MAX + 1 }),
      makeLabel({ size: 12.5 }),
      { ...makeLabel(), halo: 'yes' },
      { ...makeLabel(), color: 'red' },
      { ...makeLabel(), extra: true },
      null,
    ];

    for (const label of invalidLabels) {
      const document = withFeatures([
        {
          id: 'f1',
          layerId: 'places',
          geometry: point,
          properties: {},
          // Se fuerza un `unknown` para comprobar que el esquema lo rechaza.
          label: label as MapLabel,
        },
      ]);

      expect(validateMapDocument(document).ok).toBe(false);
    }
  });

  it('acepta exactamente 500 etiquetas y rechaza 501 sin recortar', () => {
    const build = (count: number): MapDocument =>
      withFeatures(
        Array.from({ length: count }, (_, index) =>
          featureWithLabel(`f-${index}`, makeLabel({ text: `Lugar ${index}` })),
        ),
      );

    expect(validateMapDocument(build(500)).ok).toBe(true);

    const tooMany = {
      ...build(501),
    };

    expect(validateMapDocument(tooMany)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_TOO_MANY_LABELS' },
    });
    expect(parseMapDocument(tooMany)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_TOO_MANY_LABELS' },
    });
  });

  it('lee v2 y devuelve v3 sin reescribir el original ni añadir etiquetas', () => {
    const v2: MapDocumentV2 = {
      format: 'world-craft-map',
      version: 2,
      layers: createDefaultMapLayers(),
      features: [
        {
          id: 'faro',
          layerId: 'places',
          geometry: { type: 'Point', coordinates: [190, 95] },
          properties: { nombre: 'Faro' },
        },
      ],
    };
    const before = JSON.parse(JSON.stringify(v2)) as MapDocumentV2;
    const result = parseMapDocument(v2);

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    expect(result.document.version).toBe(3);
    expect(result.document.layers).toEqual(createDefaultMapLayers());
    expect(result.document.features[0]?.geometry).toEqual({
      type: 'Point',
      coordinates: [-170, 90],
    });
    expect(result.document.features[0]?.label).toBeUndefined();
    expect(v2).toEqual(before);
  });

  it('rechaza v2 en la puerta de escritura y v4 en lectura', () => {
    const v2: MapDocumentV2 = {
      format: 'world-craft-map',
      version: 2,
      layers: [],
      features: [],
    };

    expect(validateMapDocument(v2)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_INVALID' },
    });

    const future = { ...createEmptyMapDocument(), version: 4 };

    expect(validateMapDocument(future)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_UNSUPPORTED_VERSION' },
    });
    expect(parseMapDocument(future)).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_UNSUPPORTED_VERSION' },
    });
    expect(parseMapDocumentJson(JSON.stringify(future))).toEqual({
      ok: false,
      error: { code: 'MAP_DOCUMENT_UNSUPPORTED_VERSION' },
    });
  });
});
