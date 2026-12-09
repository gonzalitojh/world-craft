/**
 * Conversión de un documento de mapa v3 (`world-craft-map`) a v4.
 *
 * Módulo puro: no importa Electron, Node, React, DOM ni IPC. Compone la forma
 * v4 a partir de un documento v3 ya validado, proyecta las coordenadas
 * geográficas sobre el canvas fijo de 2048×1152 y no muta ninguna entrada.
 *
 * Reglas:
 * - La entrada se valida con `validateMapDocument`; un documento inválido no
 *   lanza, devuelve `MAP_DOCUMENT_V4_INVALID`.
 * - Las capas v3 se agregan en las seis capas canónicas de v4 conservando el
 *   orden Z de la primera aparición y completando el resto en orden canónico.
 * - Cada feature produce operaciones deterministas: un polígono se convierte en
 *   `brush`, una línea en `path` y un punto en una anotación `icon`; una
 *   etiqueta v3 se conserva además como anotación `label`.
 * - Los IDs son opacos y los aporta el llamador; la semilla se deriva del ID.
 * - El documento final se valida con `validateMapDocumentV4`; si supera un
 *   límite, se devuelve el error sin truncar contenido.
 */
import {
  isClosedMapRing,
  validateMapDocument,
  type MapDocument,
  type MapFeature,
  type MapGeometry,
  type MapLabel,
  type MapLayer,
  type MapLayerKind,
  type MapPosition,
} from './document';
import {
  MAP_DOCUMENT_V4_BACKGROUND_COLOR,
  MAP_DOCUMENT_V4_LAYER_IDS,
  createEmptyMapDocumentV4,
  validateMapDocumentV4,
  type MapDocumentV4,
  type MapDocumentV4Error,
  type MapV4BrushOperation,
  type MapV4Canvas,
  type MapV4LabelOperation,
  type MapV4Layer,
  type MapV4LayerId,
  type MapV4Operation,
  type MapV4PathOperation,
  type MapV4Point,
} from './document-v4';
import { hashMapString } from './deterministic';
import {
  MAP_DEFAULT_LAYER_COLORS,
  MAP_DEFAULT_LAYER_KIND_STYLE,
  type MapColorRole,
  type MapLabelColorRole,
} from './kinds';
import type { MapV4IdGenerator } from './operations-v4';

/** Color hexadecimal de cada rol v3 para las operaciones v4. */
export const MAP_V3_TO_V4_COLOR_HEX: Readonly<Record<MapColorRole, string>> = {
  moss: '#2e5b45',
  ochre: '#8c6d2f',
  prussian: '#4c6672',
  danger: '#a03a32',
};

/** Color hexadecimal de cada rol de etiqueta v3 para las anotaciones v4. */
export const MAP_V3_TO_V4_LABEL_COLOR_HEX: Readonly<
  Record<MapLabelColorRole, string>
> = {
  ink: '#222723',
  moss: '#2e5b45',
  ochre: '#8c6d2f',
  prussian: '#4c6672',
  danger: '#a03a32',
};

/** Glifo del marcador con el que se representan los puntos v3. */
export const MAP_V3_TO_V4_ICON_GLYPH = '•';

/** Tamaño por defecto del icono cuando el punto v3 no tiene etiqueta. */
export const MAP_V3_TO_V4_ICON_SIZE = 16;

/** Píxeles de tamaño de pincel por unidad de grosor del estilo v3. */
export const MAP_V3_TO_V4_BRUSH_PX_PER_WIDTH = 8;

/** Tamaño mínimo del pincel de un polígono convertido. */
export const MAP_V3_TO_V4_BRUSH_MIN_SIZE = 6;

/** Encuadre geográfico de origen para proyectar a píxeles. */
export interface MapV3ToV4GeoBounds {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

/** Opciones de conversión: encuadre de origen y generador de IDs. */
export interface ConvertMapV3ToV4Options {
  readonly bounds?: MapV3ToV4GeoBounds | null | undefined;
  readonly generateId: MapV4IdGenerator;
}

/** Recuento de avisos de una conversión correcta. */
export interface ConvertMapV3ToV4WarningCounts {
  readonly aggregatedLayers: number;
  readonly clampedCoordinates: number;
  readonly droppedRings: number;
  readonly mismatchedLayerKinds: number;
  readonly convertedLabels: number;
}

/** Resultado tipado de la conversión. */
export type ConvertMapV3ToV4Result =
  | {
      readonly ok: true;
      readonly document: MapDocumentV4;
      readonly warnings: ConvertMapV3ToV4WarningCounts;
    }
  | { readonly ok: false; readonly error: MapDocumentV4Error };

/** Margen relativo aplicado a la extensión calculada desde las features. */
const GEO_EXTENT_MARGIN = 0.05;

/** Tolerancia con la que una extensión se considera degenerada. */
const GEO_EXTENT_EPSILON = 1e-9;

/** Tamaño máximo de pincel admitido por el documento v4. */
const BRUSH_SIZE_MAX = 1_024;

/** Rugosidad fija de un polígono convertido a pincel. */
const BRUSH_ROUGHNESS = 0.3;

/** Densidad fija de un polígono convertido a pincel. */
const BRUSH_DENSITY = 0.5;

/** Grosor mínimo y máximo admitido por un camino v4. */
const PATH_WIDTH_MIN = 0.5;
const PATH_WIDTH_MAX = 512;

/** Proyector de posiciones v3 a píxeles del canvas v4. */
interface MapV3Projector {
  project(position: MapPosition): MapV4Point;
  clampedCount(): number;
}

/** Identidad inyectada de una operación v4. */
interface MapV4OperationIdentity {
  readonly id: string;
  readonly seed: number;
}

/** Capas v4 construidas y número de agregaciones realizadas. */
interface MapV4LayerConversion {
  readonly layers: readonly MapV4Layer[];
  readonly aggregatedLayers: number;
}

/** Operaciones y avisos derivados de las features. */
interface MapV3FeatureConversion {
  readonly operations: readonly MapV4Operation[];
  readonly droppedRings: number;
  readonly mismatchedLayerKinds: number;
  readonly convertedLabels: number;
}

/**
 * Convierte un documento v3 en un documento v4 validado.
 *
 * La entrada se valida primero con el esquema v3; si falla se devuelve
 * `MAP_DOCUMENT_V4_INVALID` con la ruta `document` y nunca se lanza. El
 * resultado se proyecta sobre el canvas por defecto de
 * `createEmptyMapDocumentV4`, se valida con `validateMapDocumentV4` y, si
 * supera algún límite, se devuelve su error sin recortar operaciones ni puntos.
 */
export function convertMapV3ToV4(
  document: MapDocument,
  options: ConvertMapV3ToV4Options,
): ConvertMapV3ToV4Result {
  const validated = validateMapDocument(document);

  if (!validated.ok) {
    return {
      ok: false,
      error: { code: 'MAP_DOCUMENT_V4_INVALID', path: 'document' },
    };
  }

  const source = validated.document;
  const emptyDocument = createEmptyMapDocumentV4();
  const layerConversion = convertMapV3Layers(source.layers);
  const layerById = new Map<string, MapLayer>();

  for (const layer of source.layers) {
    layerById.set(layer.id, layer);
  }

  const projectionBounds = resolveMapV3ProjectionBounds(
    source.features,
    options.bounds,
  );
  const projector = createMapV3Projector(
    projectionBounds,
    emptyDocument.canvas,
  );
  const featureConversion = convertMapV3Features(
    source.features,
    layerById,
    projector,
    options.generateId,
  );

  const candidate: MapDocumentV4 = {
    ...emptyDocument,
    layers: layerConversion.layers,
    operations: featureConversion.operations,
  };
  const result = validateMapDocumentV4(candidate);

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  return {
    ok: true,
    document: result.document,
    warnings: {
      aggregatedLayers: layerConversion.aggregatedLayers,
      clampedCoordinates: projector.clampedCount(),
      droppedRings: featureConversion.droppedRings,
      mismatchedLayerKinds: featureConversion.mismatchedLayerKinds,
      convertedLabels: featureConversion.convertedLabels,
    },
  };
}

/** Indica si un encuadre es finito, no invertido y no degenerado. */
function isValidProjectionBounds(
  bounds: MapV3ToV4GeoBounds | null | undefined,
): bounds is MapV3ToV4GeoBounds {
  return (
    bounds !== null &&
    bounds !== undefined &&
    Number.isFinite(bounds.west) &&
    Number.isFinite(bounds.south) &&
    Number.isFinite(bounds.east) &&
    Number.isFinite(bounds.north) &&
    bounds.west < bounds.east &&
    bounds.south < bounds.north &&
    Number.isFinite(bounds.east - bounds.west) &&
    Number.isFinite(bounds.north - bounds.south)
  );
}

/**
 * Resuelve el encuadre con el que proyectar.
 *
 * Usa el encuadre recibido si es válido. Si falta o no sirve, calcula la
 * extensión de todas las posiciones de las features con un margen del 5 % por
 * eje. Devuelve `null` solo cuando no hay ninguna posición: entonces todas se
 * centran en el canvas. Un eje degenerado se centra en el proyector, sin
 * descartar la variación del otro eje.
 */
function resolveMapV3ProjectionBounds(
  features: readonly MapFeature[],
  bounds: MapV3ToV4GeoBounds | null | undefined,
): MapV3ToV4GeoBounds | null {
  if (isValidProjectionBounds(bounds)) {
    return bounds;
  }

  const extent = collectMapV3FeatureExtent(features);

  if (extent === null) {
    return null;
  }

  const width = extent.east - extent.west;
  const height = extent.north - extent.south;

  // Un eje degenerado no invalida el encuadre: el proyector centra ese eje y
  // conserva la variación del otro, de modo que una línea horizontal no se
  // colapsa en un punto. Un eje sin extensión recibe margen cero para que el
  // proyector lo trate como degenerado.
  const padX = width > GEO_EXTENT_EPSILON ? width * GEO_EXTENT_MARGIN : 0;
  const padY = height > GEO_EXTENT_EPSILON ? height * GEO_EXTENT_MARGIN : 0;

  return {
    west: extent.west - padX,
    south: extent.south - padY,
    east: extent.east + padX,
    north: extent.north + padY,
  };
}

/** Extensión geográfica de todas las posiciones de las features. */
function collectMapV3FeatureExtent(
  features: readonly MapFeature[],
): MapV3ToV4GeoBounds | null {
  let west = Number.POSITIVE_INFINITY;
  let south = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  let found = false;

  const visit = (position: MapPosition): void => {
    west = Math.min(west, position[0]);
    south = Math.min(south, position[1]);
    east = Math.max(east, position[0]);
    north = Math.max(north, position[1]);
    found = true;
  };

  for (const feature of features) {
    forEachMapV3GeometryPosition(feature.geometry, visit);
  }

  return found ? { west, south, east, north } : null;
}

/** Recorre todas las posiciones de una geometría v3. */
function forEachMapV3GeometryPosition(
  geometry: MapGeometry,
  visit: (position: MapPosition) => void,
): void {
  switch (geometry.type) {
    case 'Point':
      visit(geometry.coordinates);
      return;
    case 'LineString':
      for (const position of geometry.coordinates) {
        visit(position);
      }
      return;
    case 'Polygon':
      for (const ring of geometry.coordinates) {
        for (const position of ring) {
          visit(position);
        }
      }
      return;
  }
}

/**
 * Crea el proyector lon/lat → píxeles.
 *
 * Un encuadre `null` (sin features) centra todas las posiciones. En el resto de
 * casos la proyección es lineal por eje; un eje con extensión degenerada se
 * fija en el centro del canvas y el otro sigue proyectándose. Cada posición
 * acotada incrementa el contador de avisos.
 */
function createMapV3Projector(
  bounds: MapV3ToV4GeoBounds | null,
  canvas: MapV4Canvas,
): MapV3Projector {
  const centerX = canvas.width / 2;
  const centerY = canvas.height / 2;

  if (bounds === null) {
    return {
      project: () => ({ x: centerX, y: centerY }),
      clampedCount: () => 0,
    };
  }

  const resolved = bounds;
  const spanX = resolved.east - resolved.west;
  const spanY = resolved.north - resolved.south;
  const projectX = spanX > GEO_EXTENT_EPSILON;
  const projectY = spanY > GEO_EXTENT_EPSILON;
  let clamped = 0;

  return {
    project: (position) => {
      const rawX = projectX
        ? ((position[0] - resolved.west) / spanX) * canvas.width
        : centerX;
      const rawY = projectY
        ? ((resolved.north - position[1]) / spanY) * canvas.height
        : centerY;
      const x = clampNumber(rawX, 0, canvas.width);
      const y = clampNumber(rawY, 0, canvas.height);

      if (x !== rawX || y !== rawY) {
        clamped += 1;
      }

      return { x, y };
    },
    clampedCount: () => clamped,
  };
}

/**
 * Agrega las capas v3 en las seis capas canónicas v4.
 *
 * El orden Z sale de la primera aparición de cada capa canónica; las que no
 * aparecen se añaden al final en el orden canónico. Una capa v4 es visible si
 * todas sus capas fuente lo son, está bloqueada si alguna lo está y usa la
 * opacidad mínima de sus fuentes.
 */
function convertMapV3Layers(layers: readonly MapLayer[]): MapV4LayerConversion {
  const sourcesByLayerId = new Map<MapV4LayerId, MapLayer[]>();
  const orderedLayerIds: MapV4LayerId[] = [];

  for (const layer of layers) {
    const layerId = mapV3LayerKindToV4LayerId(layer.kind);
    const sources = sourcesByLayerId.get(layerId);

    if (sources === undefined) {
      sourcesByLayerId.set(layerId, [layer]);
      orderedLayerIds.push(layerId);
    } else {
      sources.push(layer);
    }
  }

  for (const layerId of MAP_DOCUMENT_V4_LAYER_IDS) {
    if (!sourcesByLayerId.has(layerId)) {
      sourcesByLayerId.set(layerId, []);
      orderedLayerIds.push(layerId);
    }
  }

  let aggregatedLayers = 0;
  const result: MapV4Layer[] = orderedLayerIds.map((layerId) => {
    const sources = sourcesByLayerId.get(layerId) ?? [];

    if (sources.length >= 2) {
      aggregatedLayers += 1;
    }

    return {
      id: layerId,
      visible: sources.every((layer) => layer.visible),
      locked: sources.some((layer) => layer.locked),
      opacity:
        sources.length === 0 ? 1 : Math.min(...sources.map(mapV3LayerOpacity)),
    };
  });

  return { layers: result, aggregatedLayers };
}

/** Traduce el tipo de capa v3 a la capa canónica v4. */
function mapV3LayerKindToV4LayerId(kind: MapLayerKind): MapV4LayerId {
  switch (kind) {
    case 'region':
      return 'terrain';
    case 'path':
      return 'routes';
    case 'point':
      return 'annotations';
  }
}

/** Tipo de geometría que corresponde a cada tipo de capa v3. */
function mapV3LayerKindGeometryType(kind: MapLayerKind): MapGeometry['type'] {
  switch (kind) {
    case 'region':
      return 'Polygon';
    case 'path':
      return 'LineString';
    case 'point':
      return 'Point';
  }
}

/** Opacidad efectiva de una capa v3, incluida la heredada de su familia. */
function mapV3LayerOpacity(layer: MapLayer): number {
  return (
    layer.style.opacity ?? MAP_DEFAULT_LAYER_KIND_STYLE[layer.kind].opacity
  );
}

/** Convierte las features en operaciones v4 y acumula los avisos. */
function convertMapV3Features(
  features: readonly MapFeature[],
  layerById: ReadonlyMap<string, MapLayer>,
  projector: MapV3Projector,
  generateId: MapV4IdGenerator,
): MapV3FeatureConversion {
  const operations: MapV4Operation[] = [];
  let droppedRings = 0;
  let mismatchedLayerKinds = 0;
  let convertedLabels = 0;

  for (const feature of features) {
    const layer = layerById.get(feature.layerId);

    // La validación de entrada garantiza la referencia; se ignora de forma
    // defensiva un documento inconsistente que llegara por otra vía.
    if (layer === undefined) {
      continue;
    }

    const geometry = feature.geometry;

    if (mapV3LayerKindGeometryType(layer.kind) !== geometry.type) {
      mismatchedLayerKinds += 1;
    }

    const fill = layer.style.fill ?? MAP_DEFAULT_LAYER_COLORS[layer.kind];
    const width =
      layer.style.width ?? MAP_DEFAULT_LAYER_KIND_STYLE[layer.kind].width;

    switch (geometry.type) {
      case 'Point': {
        const point = projector.project(geometry.coordinates);
        const label = feature.label;

        const operation: MapV4LabelOperation = {
          kind: 'label',
          layerId: 'annotations',
          ...createMapV4OperationIdentity(generateId),
          text: MAP_V3_TO_V4_ICON_GLYPH,
          x: point.x,
          y: point.y,
          size: label?.size ?? MAP_V3_TO_V4_ICON_SIZE,
          color:
            label === undefined
              ? MAP_V3_TO_V4_COLOR_HEX[fill]
              : MAP_V3_TO_V4_LABEL_COLOR_HEX[label.color ?? 'ink'],
          role: 'icon',
          halo:
            label !== undefined && label.halo
              ? MAP_DOCUMENT_V4_BACKGROUND_COLOR
              : null,
        };

        operations.push(operation);
        convertedLabels += appendMapV3FeatureLabel(
          operations,
          label,
          point,
          generateId,
        );
        break;
      }
      case 'LineString': {
        const points = geometry.coordinates.map((position) =>
          projector.project(position),
        );

        const operation: MapV4PathOperation = {
          kind: 'path',
          layerId: 'routes',
          ...createMapV4OperationIdentity(generateId),
          points,
          width: clampNumber(width, PATH_WIDTH_MIN, PATH_WIDTH_MAX),
          color: MAP_V3_TO_V4_COLOR_HEX[fill],
          rank: 'primary',
        };

        operations.push(operation);

        const anchor = points[Math.floor(points.length / 2)] ?? points[0];

        if (anchor !== undefined) {
          convertedLabels += appendMapV3FeatureLabel(
            operations,
            feature.label,
            anchor,
            generateId,
          );
        }
        break;
      }
      case 'Polygon': {
        const exterior = geometry.coordinates[0];

        if (exterior === undefined) {
          break;
        }

        droppedRings += Math.max(0, geometry.coordinates.length - 1);

        const ring = isClosedMapRing(exterior)
          ? exterior.slice(0, -1)
          : exterior;
        const points = ring.map((position) => projector.project(position));

        const operation: MapV4BrushOperation = {
          kind: 'brush',
          layerId: 'terrain',
          ...createMapV4OperationIdentity(generateId),
          points,
          size: clampNumber(
            width * MAP_V3_TO_V4_BRUSH_PX_PER_WIDTH,
            MAP_V3_TO_V4_BRUSH_MIN_SIZE,
            BRUSH_SIZE_MAX,
          ),
          opacity: 1,
          roughness: BRUSH_ROUGHNESS,
          density: BRUSH_DENSITY,
          color: MAP_V3_TO_V4_COLOR_HEX[fill],
          variant: 0,
        };

        operations.push(operation);

        const anchor = averageMapV4Points(points) ?? points[0];

        if (anchor !== undefined) {
          convertedLabels += appendMapV3FeatureLabel(
            operations,
            feature.label,
            anchor,
            generateId,
          );
        }
        break;
      }
    }
  }

  return {
    operations,
    droppedRings,
    mismatchedLayerKinds,
    convertedLabels,
  };
}

/**
 * Añade la anotación `label` de una feature v3, si la tiene.
 *
 * Devuelve `1` cuando convierte una etiqueta y `0` cuando no hay etiqueta, para
 * que el llamador acumule `convertedLabels` sin duplicar la condición.
 */
function appendMapV3FeatureLabel(
  operations: MapV4Operation[],
  label: MapLabel | undefined,
  anchor: MapV4Point,
  generateId: MapV4IdGenerator,
): number {
  if (label === undefined) {
    return 0;
  }

  const operation: MapV4LabelOperation = {
    kind: 'label',
    layerId: 'annotations',
    ...createMapV4OperationIdentity(generateId),
    text: label.text,
    x: anchor.x,
    y: anchor.y,
    size: label.size,
    color: MAP_V3_TO_V4_LABEL_COLOR_HEX[label.color ?? 'ink'],
    role: 'label',
    halo: label.halo ? MAP_DOCUMENT_V4_BACKGROUND_COLOR : null,
  };

  operations.push(operation);

  return 1;
}

/** Identificador opaco y semilla determinista derivada de él. */
function createMapV4OperationIdentity(
  generateId: MapV4IdGenerator,
): MapV4OperationIdentity {
  const id = generateId();

  return { id, seed: hashMapString(id) };
}

/** Media aritmética de una lista de puntos; `null` si está vacía. */
function averageMapV4Points(points: readonly MapV4Point[]): MapV4Point | null {
  const first = points[0];

  if (first === undefined) {
    return null;
  }

  let sumX = 0;
  let sumY = 0;

  for (const point of points) {
    sumX += point.x;
    sumY += point.y;
  }

  return { x: sumX / points.length, y: sumY / points.length };
}

/** Acota un número al intervalo cerrado `[min, max]`. */
function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
