/**
 * Catálogo semántico de la pila de capas del mapa v4.
 *
 * Es la fuente compartida de la semántica de la pila: orden Z canónico (de
 * abajo arriba), grupo, icono, nombre visible y capacidades de cada capa, más
 * las herramientas de pintado y la capa (o capas) donde pueden crear
 * operaciones.
 *
 * Este módulo NO cambia el esquema del documento ni los IDs guardados: los seis
 * identificadores canónicos y el esquema siguen viviendo en `document-v4`, que
 * es la puerta de escritura. Aquí se describe la semántica de la pila para la
 * interfaz y para cualquier consumidor que necesite agrupar, ordenar o decidir
 * qué herramienta acepta una capa, y se replican de forma legible sus reglas de
 * compatibilidad: los tests del catálogo las contrastan contra el esquema real
 * para evitar deriva.
 *
 * Es un módulo puro: no importa Electron, Node, React ni el renderer. Cada
 * archivo se importa por ruta concreta (no hay `index.ts`).
 */
import {
  MAP_DOCUMENT_V4_LAYER_IDS,
  MAP_DOCUMENT_V4_OPERATION_KINDS,
  MAP_DOCUMENT_V4_STAMP_KINDS,
  type MapV4LayerId,
  type MapV4OperationKind,
  type MapV4StampKind,
} from './document-v4';

/**
 * Grupos semánticos de la pila.
 *
 * Mapeo 1:1 con las capas canónicas: `terrain` → `base`, `water` → `coast`,
 * `relief` → `relief`, `vegetation` → `vegetation`, `routes` → `routes` y
 * `annotations` → `annotations` (agrupa símbolos y etiquetas). El orden es solo
 * de presentación.
 */
export const MAP_LAYER_GROUP_IDS = [
  'base',
  'coast',
  'relief',
  'vegetation',
  'routes',
  'annotations',
] as const;

/** Grupo semántico de una capa. */
export type MapLayerGroup = (typeof MAP_LAYER_GROUP_IDS)[number];

/**
 * Iconos semánticos de la pila.
 *
 * Mapeo 1:1 con las capas canónicas: `terrain` → `ground`, `water` → `water`,
 * `relief` → `mountain`, `vegetation` → `forest`, `routes` → `route` y
 * `annotations` → `label`. Son nombres estables, no componentes ni rutas: cada
 * consumidor los resuelve con su propio set de iconos.
 */
export const MAP_LAYER_ICON_IDS = [
  'ground',
  'water',
  'mountain',
  'forest',
  'route',
  'label',
] as const;

/** Icono semántico de una capa. */
export type MapLayerIcon = (typeof MAP_LAYER_ICON_IDS)[number];

/** Herramientas de pintado del editor, en el orden de la barra. */
export const MAP_LAYER_TOOL_IDS = [
  'brush',
  'forest',
  'mountain',
  'path',
  'label',
] as const;

/** Herramienta de pintado. */
export type MapLayerTool = (typeof MAP_LAYER_TOOL_IDS)[number];

/**
 * Entrada del catálogo de capas.
 *
 * `zIndex` es la posición canónica de abajo arriba (0..5) y `accepts` refleja
 * exactamente las reglas cerradas del esquema v4, no una preferencia de la
 * interfaz.
 */
export interface MapLayerCatalogEntry {
  readonly id: MapV4LayerId;
  readonly group: MapLayerGroup;
  readonly icon: MapLayerIcon;
  /**
   * Nombre visible en español.
   *
   * Duplica intencionalmente los mensajes i18n del renderer para que el
   * catálogo sea autocontenido; los tests comprueban que no haya deriva.
   */
  readonly name: string;
  /** Posición canónica de abajo arriba. */
  readonly zIndex: number;
  /** Tipos de operación que el esquema admite en esta capa. */
  readonly accepts: Readonly<Record<MapV4OperationKind, boolean>>;
}

/**
 * Entrada del catálogo de herramientas.
 *
 * `ownerLayerId` es la capa propietaria única o `null` si la herramienta pinta
 * en varias; `layerIds` lista todas las capas donde puede crear operaciones, de
 * abajo arriba.
 */
export interface MapLayerToolCatalogEntry {
  readonly tool: MapLayerTool;
  readonly operationKind: MapV4OperationKind;
  /** Capa propietaria única; `null` cuando la herramienta pinta en varias. */
  readonly ownerLayerId: MapV4LayerId | null;
  /** Capas donde puede crear operaciones, de abajo arriba. */
  readonly layerIds: readonly MapV4LayerId[];
}

/**
 * Capa propietaria de cada sello procedural.
 *
 * Es el único mapeo sello → capa: de aquí salen la capa de las herramientas de
 * sello, la capacidad `stamp` de cada capa y `resolveMapStampLayerId`.
 */
const MAP_STAMP_LAYER_IDS = {
  forest: 'vegetation',
  mountain: 'relief',
} as const satisfies Readonly<Record<MapV4StampKind, MapV4LayerId>>;

/**
 * Indica si una capa admite operaciones de un tipo según el esquema v4.
 *
 * Reproduce las reglas cerradas del documento: `brush` en `terrain` y `water`,
 * `stamp` en la capa de su sello, `path` en `routes` y `label` en
 * `annotations`.
 */
function layerAcceptsOperation(
  layerId: MapV4LayerId,
  kind: MapV4OperationKind,
): boolean {
  switch (kind) {
    case 'brush':
      return layerId === 'terrain' || layerId === 'water';
    case 'stamp':
      return MAP_DOCUMENT_V4_STAMP_KINDS.some(
        (stamp) => MAP_STAMP_LAYER_IDS[stamp] === layerId,
      );
    case 'path':
      return layerId === 'routes';
    case 'label':
      return layerId === 'annotations';
  }
}

/** Construye el registro de capacidades de una capa para los cuatro tipos. */
function createMapLayerAccepts(
  layerId: MapV4LayerId,
): Readonly<Record<MapV4OperationKind, boolean>> {
  const accepts: Record<MapV4OperationKind, boolean> = {
    brush: false,
    stamp: false,
    path: false,
    label: false,
  };

  for (const kind of MAP_DOCUMENT_V4_OPERATION_KINDS) {
    accepts[kind] = layerAcceptsOperation(layerId, kind);
  }

  return accepts;
}

/**
 * Entrada de capa por identificador.
 *
 * Es la fuente de verdad del catálogo: `MAP_LAYER_CATALOG` publica exactamente
 * estos objetos, en orden canónico, para conservar la identidad en las
 * consultas. El `zIndex` de cada entrada coincide con su posición en
 * `MAP_DOCUMENT_V4_LAYER_IDS`.
 */
const MAP_LAYER_CATALOG_BY_ID = {
  terrain: {
    id: 'terrain',
    group: 'base',
    icon: 'ground',
    name: 'Terreno',
    zIndex: 0,
    accepts: createMapLayerAccepts('terrain'),
  },
  water: {
    id: 'water',
    group: 'coast',
    icon: 'water',
    name: 'Agua',
    zIndex: 1,
    accepts: createMapLayerAccepts('water'),
  },
  relief: {
    id: 'relief',
    group: 'relief',
    icon: 'mountain',
    name: 'Relieve',
    zIndex: 2,
    accepts: createMapLayerAccepts('relief'),
  },
  vegetation: {
    id: 'vegetation',
    group: 'vegetation',
    icon: 'forest',
    name: 'Vegetación',
    zIndex: 3,
    accepts: createMapLayerAccepts('vegetation'),
  },
  routes: {
    id: 'routes',
    group: 'routes',
    icon: 'route',
    name: 'Caminos',
    zIndex: 4,
    accepts: createMapLayerAccepts('routes'),
  },
  annotations: {
    id: 'annotations',
    group: 'annotations',
    icon: 'label',
    name: 'Anotaciones',
    zIndex: 5,
    accepts: createMapLayerAccepts('annotations'),
  },
} as const satisfies Readonly<Record<MapV4LayerId, MapLayerCatalogEntry>>;

/**
 * Catálogo de capas, de abajo arriba.
 *
 * Se deriva del registro por identificador siguiendo
 * `MAP_DOCUMENT_V4_LAYER_IDS`, el orden canónico del documento: los elementos
 * son los mismos objetos y `zIndex` va de 0 a 5. La pila real de un documento
 * guardado puede ser una permutación de las seis IDs y se resuelve con los
 * `layers` del propio documento.
 */
export const MAP_LAYER_CATALOG: readonly MapLayerCatalogEntry[] =
  MAP_DOCUMENT_V4_LAYER_IDS.map((id) => MAP_LAYER_CATALOG_BY_ID[id]);

/**
 * Entrada de herramienta por identificador.
 *
 * Es la fuente de verdad del catálogo de herramientas:
 * `MAP_LAYER_TOOL_CATALOG` publica exactamente estos objetos en el orden de
 * `MAP_LAYER_TOOL_IDS`.
 *
 * Regla multi-capa del pincel: `brush` es la única herramienta que pinta en
 * varias capas (el esquema v4 lo admite tanto en `terrain` como en `water`),
 * así que no tiene capa propietaria única (`ownerLayerId: null`) y lista ambas
 * de abajo arriba. El resto de herramientas tiene exactamente una capa
 * propietaria.
 */
const MAP_LAYER_TOOL_CATALOG_BY_TOOL = {
  brush: {
    tool: 'brush',
    operationKind: 'brush',
    ownerLayerId: null,
    layerIds: ['terrain', 'water'],
  },
  forest: {
    tool: 'forest',
    operationKind: 'stamp',
    ownerLayerId: MAP_STAMP_LAYER_IDS.forest,
    layerIds: [MAP_STAMP_LAYER_IDS.forest],
  },
  mountain: {
    tool: 'mountain',
    operationKind: 'stamp',
    ownerLayerId: MAP_STAMP_LAYER_IDS.mountain,
    layerIds: [MAP_STAMP_LAYER_IDS.mountain],
  },
  path: {
    tool: 'path',
    operationKind: 'path',
    ownerLayerId: 'routes',
    layerIds: ['routes'],
  },
  label: {
    tool: 'label',
    operationKind: 'label',
    ownerLayerId: 'annotations',
    layerIds: ['annotations'],
  },
} as const satisfies Readonly<Record<MapLayerTool, MapLayerToolCatalogEntry>>;

/**
 * Catálogo de herramientas, en el orden de la barra.
 *
 * Se deriva del registro por identificador siguiendo `MAP_LAYER_TOOL_IDS`. Cada
 * herramienta declara su tipo de operación y las capas donde puede crear
 * operaciones; el pincel es la única con varias.
 */
export const MAP_LAYER_TOOL_CATALOG: readonly MapLayerToolCatalogEntry[] =
  MAP_LAYER_TOOL_IDS.map((tool) => MAP_LAYER_TOOL_CATALOG_BY_TOOL[tool]);

/**
 * Devuelve la entrada de catálogo de una capa canónica.
 *
 * El parámetro ya está tipado como `MapV4LayerId`: cualquier id de usuario
 * llega validado, así que el catálogo siempre tiene entrada y no se lanza por
 * datos del usuario.
 */
export function getMapLayerCatalogEntry(
  layerId: MapV4LayerId,
): MapLayerCatalogEntry {
  return MAP_LAYER_CATALOG_BY_ID[layerId];
}

/**
 * Devuelve la entrada de catálogo de una herramienta de pintado.
 *
 * El parámetro ya está tipado como `MapLayerTool`, así que siempre hay entrada.
 */
export function getMapLayerToolCatalogEntry(
  tool: MapLayerTool,
): MapLayerToolCatalogEntry {
  return MAP_LAYER_TOOL_CATALOG_BY_TOOL[tool];
}

/** Lista las IDs canónicas de abajo arriba. */
export function listMapLayerIdsBottomToTop(): readonly MapV4LayerId[] {
  return MAP_DOCUMENT_V4_LAYER_IDS;
}

/** Lista las entradas del catálogo de abajo arriba. */
export function listMapLayersBottomToTop(): readonly MapLayerCatalogEntry[] {
  return MAP_LAYER_CATALOG;
}

/** Indica si una capa admite operaciones de un tipo. */
export function mapLayerAcceptsOperation(
  layerId: MapV4LayerId,
  kind: MapV4OperationKind,
): boolean {
  return getMapLayerCatalogEntry(layerId).accepts[kind];
}

/** Indica si una herramienta puede crear operaciones en una capa. */
export function mapLayerAcceptsTool(
  layerId: MapV4LayerId,
  tool: MapLayerTool,
): boolean {
  return resolveMapLayerToolLayerIds(tool).includes(layerId);
}

/** Capas donde una herramienta puede crear operaciones, de abajo arriba. */
export function resolveMapLayerToolLayerIds(
  tool: MapLayerTool,
): readonly MapV4LayerId[] {
  return getMapLayerToolCatalogEntry(tool).layerIds;
}

/** Capa propietaria única de una herramienta; `null` si pinta en varias. */
export function resolveMapLayerToolOwnerLayerId(
  tool: MapLayerTool,
): MapV4LayerId | null {
  return getMapLayerToolCatalogEntry(tool).ownerLayerId;
}

/**
 * Capa propietaria de un sello procedural: `forest` → `vegetation` y
 * `mountain` → `relief`.
 *
 * Es el mismo mapeo con el que se construye el catálogo de herramientas.
 */
export function resolveMapStampLayerId(kind: MapV4StampKind): MapV4LayerId {
  return MAP_STAMP_LAYER_IDS[kind];
}
