import { describe, expect, it } from 'vitest';

import { es as messages } from '@/renderer/messages/es';
import {
  MAP_DOCUMENT_V4_LAYER_IDS,
  MAP_DOCUMENT_V4_OPERATION_KINDS,
  MAP_DOCUMENT_V4_STAMP_KINDS,
  createDefaultMapV4Layers,
  createEmptyMapDocumentV4,
  mapDocumentV4Schema,
  type MapV4LayerId,
  type MapV4OperationKind,
  type MapV4StampKind,
} from '@/shared/maps/document-v4';
import {
  MAP_LAYER_CATALOG,
  MAP_LAYER_GROUP_IDS,
  MAP_LAYER_ICON_IDS,
  MAP_LAYER_TOOL_CATALOG,
  MAP_LAYER_TOOL_IDS,
  getMapLayerCatalogEntry,
  getMapLayerToolCatalogEntry,
  listMapLayerIdsBottomToTop,
  listMapLayersBottomToTop,
  mapLayerAcceptsOperation,
  mapLayerAcceptsTool,
  resolveMapLayerToolLayerIds,
  resolveMapLayerToolOwnerLayerId,
  resolveMapStampLayerId,
  type MapLayerTool,
} from '@/shared/maps/layer-catalog';

/** Operación en bruto: el esquema v4 decide si la capa declarada es válida. */
type RawOperation = Record<string, unknown>;

function brushOperation(layerId: MapV4LayerId): RawOperation {
  return {
    kind: 'brush',
    id: 'brush-1',
    layerId,
    seed: 42,
    points: [{ x: 100, y: 100 }],
    size: 24,
    opacity: 0.8,
    roughness: 0.3,
    density: 0.5,
    color: '#aabbcc',
    variant: 2,
  };
}

function stampOperation(
  layerId: MapV4LayerId,
  stamp: MapV4StampKind,
): RawOperation {
  return {
    kind: 'stamp',
    id: 'stamp-1',
    layerId,
    seed: 7,
    stamp,
    x: 300,
    y: 200,
    size: 120,
    rotation: 0,
    variant: 3,
  };
}

function pathOperation(layerId: MapV4LayerId): RawOperation {
  return {
    kind: 'path',
    id: 'path-1',
    layerId,
    seed: 11,
    points: [{ x: 100, y: 100 }],
    width: 6,
    color: '#8c6d2f',
    rank: 'primary',
  };
}

function labelOperation(layerId: MapV4LayerId): RawOperation {
  return {
    kind: 'label',
    id: 'label-1',
    layerId,
    seed: 13,
    text: 'Puerto Viejo',
    x: 400,
    y: 300,
    size: 20,
    color: '#222723',
    role: 'label',
    halo: '#fbfaf7',
  };
}

/**
 * Operación mínima de un tipo en una capa cualquiera.
 *
 * Para sellos se elige el sello que encaja con la capa cuando existe; el resto
 * de combinaciones las resuelve el propio esquema.
 */
function operationFor(
  layerId: MapV4LayerId,
  kind: MapV4OperationKind,
): RawOperation {
  switch (kind) {
    case 'brush':
      return brushOperation(layerId);
    case 'stamp':
      return stampOperation(
        layerId,
        layerId === 'relief' ? 'mountain' : 'forest',
      );
    case 'path':
      return pathOperation(layerId);
    case 'label':
      return labelOperation(layerId);
  }
}

/** Valida la operación dentro de un documento v4 completo y canónico. */
function documentAccepts(operation: RawOperation): boolean {
  return mapDocumentV4Schema.safeParse({
    ...createEmptyMapDocumentV4(),
    operations: [operation],
  }).success;
}

/** Tipos de operación que cada capa admite según las reglas cerradas del v4. */
const LAYER_ACCEPTS: Readonly<
  Record<MapV4LayerId, readonly MapV4OperationKind[]>
> = {
  terrain: ['brush'],
  water: ['brush'],
  relief: ['stamp'],
  vegetation: ['stamp'],
  routes: ['path'],
  annotations: ['label'],
};

describe('catálogo de capas: pila canónica', () => {
  it('publica exactamente las seis capas canónicas, sin duplicados', () => {
    expect(MAP_LAYER_CATALOG).toHaveLength(6);
    expect(MAP_LAYER_CATALOG.map((entry) => entry.id)).toEqual([
      ...MAP_DOCUMENT_V4_LAYER_IDS,
    ]);
    expect(new Set(MAP_LAYER_CATALOG.map((entry) => entry.id)).size).toBe(6);
    expect(listMapLayerIdsBottomToTop()).toBe(MAP_DOCUMENT_V4_LAYER_IDS);
    expect(listMapLayersBottomToTop()).toBe(MAP_LAYER_CATALOG);
  });

  it('asigna zIndex 0..5 estrictamente creciente de abajo arriba', () => {
    for (const [index, entry] of MAP_LAYER_CATALOG.entries()) {
      expect(entry.zIndex).toBe(index);

      const previous = MAP_LAYER_CATALOG[index - 1];

      if (previous !== undefined) {
        expect(entry.zIndex).toBeGreaterThan(previous.zIndex);
      }
    }
  });

  it('devuelve la misma entrada del catálogo al consultar por id', () => {
    for (const entry of MAP_LAYER_CATALOG) {
      expect(getMapLayerCatalogEntry(entry.id)).toBe(entry);
    }
  });

  it('mapea grupos e iconos uno a uno con las capas', () => {
    const groups = MAP_LAYER_CATALOG.map((entry) => entry.group);
    const icons = MAP_LAYER_CATALOG.map((entry) => entry.icon);

    expect([...groups].sort()).toEqual([...MAP_LAYER_GROUP_IDS].sort());
    expect([...icons].sort()).toEqual([...MAP_LAYER_ICON_IDS].sort());
    expect(new Set(groups).size).toBe(MAP_LAYER_CATALOG.length);
    expect(new Set(icons).size).toBe(MAP_LAYER_CATALOG.length);
  });

  it('declara una capacidad por cada tipo de operación', () => {
    for (const entry of MAP_LAYER_CATALOG) {
      expect(Object.keys(entry.accepts).sort()).toEqual(
        [...MAP_DOCUMENT_V4_OPERATION_KINDS].sort(),
      );
    }
  });
});

describe('catálogo de herramientas: propietarios y capas', () => {
  it('publica las cinco herramientas en el orden de la barra', () => {
    expect(MAP_LAYER_TOOL_CATALOG).toHaveLength(MAP_LAYER_TOOL_IDS.length);
    expect(MAP_LAYER_TOOL_CATALOG.map((entry) => entry.tool)).toEqual([
      ...MAP_LAYER_TOOL_IDS,
    ]);

    for (const entry of MAP_LAYER_TOOL_CATALOG) {
      expect(getMapLayerToolCatalogEntry(entry.tool)).toBe(entry);
    }
  });

  it('declara la capa propietaria única o la regla multi-capa del pincel', () => {
    const expected: Readonly<
      Record<
        MapLayerTool,
        {
          readonly owner: MapV4LayerId | null;
          readonly layers: readonly MapV4LayerId[];
          readonly kind: MapV4OperationKind;
        }
      >
    > = {
      brush: {
        owner: null,
        layers: ['terrain', 'water'],
        kind: 'brush',
      },
      forest: {
        owner: 'vegetation',
        layers: ['vegetation'],
        kind: 'stamp',
      },
      mountain: {
        owner: 'relief',
        layers: ['relief'],
        kind: 'stamp',
      },
      path: {
        owner: 'routes',
        layers: ['routes'],
        kind: 'path',
      },
      label: {
        owner: 'annotations',
        layers: ['annotations'],
        kind: 'label',
      },
    };

    for (const tool of MAP_LAYER_TOOL_IDS) {
      const entry = getMapLayerToolCatalogEntry(tool);

      expect({
        owner: entry.ownerLayerId,
        layers: entry.layerIds,
        kind: entry.operationKind,
      }).toEqual(expected[tool]);
      expect(resolveMapLayerToolOwnerLayerId(tool)).toBe(entry.ownerLayerId);
      expect(resolveMapLayerToolLayerIds(tool)).toBe(entry.layerIds);
    }
  });

  it('solo el pincel tiene propietario nulo y más de una capa', () => {
    expect(
      MAP_LAYER_TOOL_CATALOG.filter((entry) => entry.ownerLayerId === null).map(
        (entry) => entry.tool,
      ),
    ).toEqual(['brush']);
    expect(
      MAP_LAYER_TOOL_CATALOG.filter((entry) => entry.layerIds.length > 1).map(
        (entry) => entry.tool,
      ),
    ).toEqual(['brush']);

    for (const entry of MAP_LAYER_TOOL_CATALOG) {
      if (entry.tool === 'brush') {
        continue;
      }

      expect(entry.ownerLayerId).not.toBeNull();
      expect(entry.layerIds).toEqual([entry.ownerLayerId]);
    }
  });

  it('lista las capas de cada herramienta de abajo arriba', () => {
    for (const entry of MAP_LAYER_TOOL_CATALOG) {
      const zIndexes = entry.layerIds.map(
        (layerId) => getMapLayerCatalogEntry(layerId).zIndex,
      );

      expect(zIndexes).toEqual([...zIndexes].sort((a, b) => a - b));

      for (const layerId of entry.layerIds) {
        expect(mapLayerAcceptsTool(layerId, entry.tool)).toBe(true);
        expect(mapLayerAcceptsOperation(layerId, entry.operationKind)).toBe(
          true,
        );
      }
    }
  });

  it('resuelve la capa de cada sello a su herramienta propietaria', () => {
    for (const stamp of MAP_DOCUMENT_V4_STAMP_KINDS) {
      const tool = getMapLayerToolCatalogEntry(stamp);

      expect(tool.operationKind).toBe('stamp');
      expect(tool.ownerLayerId).toBe(resolveMapStampLayerId(stamp));
    }
  });

  it('acepta una herramienta solo en las capas que declara', () => {
    expect(mapLayerAcceptsTool('terrain', 'brush')).toBe(true);
    expect(mapLayerAcceptsTool('water', 'brush')).toBe(true);
    expect(mapLayerAcceptsTool('relief', 'brush')).toBe(false);
    expect(mapLayerAcceptsTool('vegetation', 'forest')).toBe(true);
    expect(mapLayerAcceptsTool('relief', 'forest')).toBe(false);
    expect(mapLayerAcceptsTool('relief', 'mountain')).toBe(true);
    expect(mapLayerAcceptsTool('vegetation', 'mountain')).toBe(false);
    expect(mapLayerAcceptsTool('routes', 'path')).toBe(true);
    expect(mapLayerAcceptsTool('annotations', 'path')).toBe(false);
    expect(mapLayerAcceptsTool('annotations', 'label')).toBe(true);
    expect(mapLayerAcceptsTool('routes', 'label')).toBe(false);
  });
});

describe('catálogo de capas: compatibilidad con el esquema v4', () => {
  it('cada capa solo acepta el tipo de operación que le corresponde', () => {
    for (const layerId of MAP_DOCUMENT_V4_LAYER_IDS) {
      const accepted = MAP_DOCUMENT_V4_OPERATION_KINDS.filter((kind) =>
        mapLayerAcceptsOperation(layerId, kind),
      );

      expect(accepted).toEqual(LAYER_ACCEPTS[layerId]);
    }
  });

  it('mapLayerAcceptsOperation coincide con el esquema para cada combinación', () => {
    for (const layerId of MAP_DOCUMENT_V4_LAYER_IDS) {
      for (const kind of MAP_DOCUMENT_V4_OPERATION_KINDS) {
        expect(
          documentAccepts(operationFor(layerId, kind)),
          `${kind} en ${layerId}`,
        ).toBe(mapLayerAcceptsOperation(layerId, kind));
      }
    }
  });

  it('acepta cada sello solo en su capa propietaria', () => {
    for (const stamp of MAP_DOCUMENT_V4_STAMP_KINDS) {
      const owner = resolveMapStampLayerId(stamp);

      for (const layerId of MAP_DOCUMENT_V4_LAYER_IDS) {
        expect(
          documentAccepts(stampOperation(layerId, stamp)),
          `${stamp} en ${layerId}`,
        ).toBe(layerId === owner);
      }
    }
  });

  it('acepta las operaciones mínimas en una capa compatible', () => {
    expect(documentAccepts(brushOperation('terrain'))).toBe(true);
    expect(documentAccepts(brushOperation('water'))).toBe(true);
    expect(documentAccepts(stampOperation('vegetation', 'forest'))).toBe(true);
    expect(documentAccepts(stampOperation('relief', 'mountain'))).toBe(true);
    expect(documentAccepts(pathOperation('routes'))).toBe(true);
    expect(documentAccepts(labelOperation('annotations'))).toBe(true);
  });

  it('rechaza las operaciones en una capa incompatible', () => {
    expect(documentAccepts(brushOperation('relief'))).toBe(false);
    expect(documentAccepts(stampOperation('relief', 'forest'))).toBe(false);
    expect(documentAccepts(stampOperation('vegetation', 'mountain'))).toBe(
      false,
    );
    expect(documentAccepts(pathOperation('annotations'))).toBe(false);
    expect(documentAccepts(labelOperation('routes'))).toBe(false);
  });
});

describe('catálogo de capas: documentos v4 existentes', () => {
  it('createDefaultMapV4Layers sigue el orden canónico del catálogo', () => {
    const layers = createDefaultMapV4Layers();

    expect(layers.map((layer) => layer.id)).toEqual([
      ...listMapLayerIdsBottomToTop(),
    ]);
    expect(layers.map((layer) => layer.id)).toEqual(
      MAP_LAYER_CATALOG.map((entry) => entry.id),
    );
    expect(
      mapDocumentV4Schema.safeParse(createEmptyMapDocumentV4({ layers }))
        .success,
    ).toBe(true);
  });

  it('acepta un documento con el orden invertido sin renombrar ids', () => {
    const reversed = [...createDefaultMapV4Layers()].reverse();
    const result = mapDocumentV4Schema.safeParse(
      createEmptyMapDocumentV4({ layers: reversed }),
    );

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Se esperaba un documento válido con capas invertidas.');
    }

    expect(result.data.layers.map((layer) => layer.id)).toEqual(
      reversed.map((layer) => layer.id),
    );
    expect([...result.data.layers.map((layer) => layer.id)].sort()).toEqual(
      [...MAP_DOCUMENT_V4_LAYER_IDS].sort(),
    );
  });

  it('resuelve el catálogo por id, independiente del orden guardado', () => {
    const reversed = createEmptyMapDocumentV4({
      layers: [...createDefaultMapV4Layers()].reverse(),
    });

    expect(mapDocumentV4Schema.safeParse(reversed).success).toBe(true);

    // El documento guarda «terrain» al frente, pero el catálogo sigue
    // resolviéndola como la capa 0 de la pila canónica.
    expect(reversed.layers.findIndex((layer) => layer.id === 'terrain')).toBe(
      5,
    );
    expect(getMapLayerCatalogEntry('terrain').zIndex).toBe(0);

    for (const entry of MAP_LAYER_CATALOG) {
      expect(getMapLayerCatalogEntry(entry.id)).toBe(entry);
      expect(entry.zIndex).toBe(MAP_DOCUMENT_V4_LAYER_IDS.indexOf(entry.id));
    }

    expect(listMapLayersBottomToTop().map((entry) => entry.id)).toEqual([
      ...MAP_DOCUMENT_V4_LAYER_IDS,
    ]);
    expect(mapLayerAcceptsOperation('terrain', 'brush')).toBe(true);
    expect(mapLayerAcceptsTool('water', 'brush')).toBe(true);
    expect(resolveMapStampLayerId('forest')).toBe('vegetation');
  });
});

describe('catálogo de capas: nombres', () => {
  it('coincide con los mensajes del renderer, sin duplicados ni vacíos', () => {
    const names = MAP_LAYER_CATALOG.map((entry) => {
      expect(entry.name).toBe(messages.maps.raster.layers.names[entry.id]);

      return entry.name;
    });

    expect(new Set(names).size).toBe(MAP_LAYER_CATALOG.length);

    for (const name of names) {
      expect(name.trim()).not.toBe('');
    }
  });
});
