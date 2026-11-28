/**
 * Servicio de dominio de los mapas.
 *
 * Orquesta validación, límites, concurrencia optimista, miniatura y borrado
 * lógico sobre el repositorio. No conoce Electron ni IPC. Las escrituras se
 * agrupan en una transacción de SQLite; el documento es la fuente de verdad y
 * `feature_count` se recalcula al guardar.
 *
 * Politica de errores:
 * - Entrada inválida (nombre, documento, estilo, bounds, revisión o miniatura):
 *   `MapInputError`, que el handler traduce a `INVALID_INPUT`.
 * - Resultados de dominio (conflicto, nombre ocupado, no encontrado): uniones
 *   discriminadas, sin lanzar.
 */
import type {
  MapCreateInput,
  MapCreateResult,
  MapDetail,
  MapDuplicateInput,
  MapDuplicateResult,
  MapGetInput,
  MapListInput,
  MapPage,
  MapRemoveResult,
  MapSaveInput,
  MapSaveResult,
  MapSummary,
  MapThumbnailInput,
  MapThumbnailResult,
  MapUpdateInput,
  MapUpdateResult,
} from '../../shared/contracts/maps';
import {
  MAPS_PAGE_LIMIT_DEFAULT,
  type MapDocumentErrorCode,
} from '../../shared/contracts/maps';
import {
  countMapFeatures,
  createEmptyMapDocument,
  parseMapDocumentJson,
  serializeMapDocument,
  validateMapDocument,
  type MapDocument,
  type MapLayer,
} from '../../shared/maps/document';
import {
  createDefaultMapStyle,
  parseMapStyleJson,
  serializeMapStyle,
  validateMapStyle,
  type MapStyle,
} from '../../shared/maps/style';
import {
  parseMapBoundsJson,
  serializeMapBounds,
  validateMapBounds,
  type MapBounds,
} from '../../shared/maps/bounds';
import { remapMapDocument } from '../../shared/maps/remap';
import type { WorldCraftDatabase } from '../db/client';
import type { SqliteDatabase } from '../db/connection';
import { generateUuidv7 } from '../db/ids';
import { MapInputError } from './errors';
import {
  createMapRepository,
  type MapRecord,
  type MapSummaryRecord,
  type NewMapRecord,
} from './repository';
import type { MapThumbnailImporter } from './thumbnail';
import {
  nextMapCursor,
  normalizeBaseRevision,
  normalizeMapDescription,
  normalizeMapLimit,
  normalizeMapName,
  parseMapCursor,
} from './validation';

/** Servicio público de mapas. */
export interface MapsService {
  list(input: MapListInput): MapPage;
  get(input: MapGetInput): MapDetail | null;
  create(input: MapCreateInput): MapCreateResult;
  update(input: MapUpdateInput): MapUpdateResult;
  duplicate(input: MapDuplicateInput): MapDuplicateResult;
  save(input: MapSaveInput): MapSaveResult;
  setThumbnail(input: MapThumbnailInput): Promise<MapThumbnailResult>;
  remove(input: MapGetInput): MapRemoveResult;
}

/** Opciones del servicio; las dependencias externas se inyectan. */
export interface MapsServiceOptions {
  readonly database: WorldCraftDatabase;
  readonly sqlite: SqliteDatabase;
  readonly now?: () => number;
  readonly generateId?: () => string;
  readonly thumbnailImporter: MapThumbnailImporter;
}

/** Crea el servicio sobre la base compartida del proceso principal. */
export function createMapsService(options: MapsServiceOptions): MapsService {
  const repository = createMapRepository(options.database);
  const now = options.now ?? Date.now;
  const generateId = options.generateId ?? generateUuidv7;
  const write = <T>(operation: () => T): T =>
    options.sqlite.transaction(operation)();

  const worldAlive = (worldId: string): boolean => {
    const state = repository.worldState(worldId);

    return state !== null && state.deletedAt === null;
  };

  const requireNameAvailable = (
    worldId: string,
    name: string,
    excludeId?: string,
  ): boolean =>
    repository.findByName(worldId, name, excludeId) === null;

  const toSummary = (record: MapSummaryRecord): MapSummary => ({
    id: record.id,
    worldId: record.worldId,
    name: record.name,
    description: record.description,
    layerCount: record.layerCount,
    featureCount: record.featureCount,
    thumbnailAssetId: record.thumbnailAssetId,
    revision: record.revision,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  });

  const readDocument = (record: MapRecord): {
    readonly document: MapDocument | null;
    readonly documentError: MapDocumentErrorCode | null;
  } => {
    const result = parseMapDocumentJson(record.document);

    return result.ok
      ? { document: result.document, documentError: null }
      : { document: null, documentError: result.error.code };
  };

  const readStyle = (record: MapRecord): MapStyle => {
    const result = parseMapStyleJson(record.style);

    return result.ok ? result.style : createDefaultMapStyle();
  };

  const readBounds = (record: MapRecord): MapBounds | null => {
    if (record.bounds === null) {
      return null;
    }

    const result = parseMapBoundsJson(record.bounds);

    return result.ok ? result.bounds : null;
  };

  const toDetail = (record: MapRecord): MapDetail => {
    const parsed = readDocument(record);
    const layerCount =
      parsed.document === null
        ? 0
        : parsed.document.layers.length;

    return {
      id: record.id,
      worldId: record.worldId,
      name: record.name,
      description: record.description,
      layerCount,
      featureCount: record.featureCount,
      thumbnailAssetId: record.thumbnailAssetId,
      revision: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      document: parsed.document,
      documentError: parsed.documentError,
      style: readStyle(record),
      bounds: readBounds(record),
    };
  };

  const buildNewRecord = (input: {
    readonly worldId: string;
    readonly name: string;
    readonly description: string | null;
    readonly document: MapDocument;
    readonly style: MapStyle;
    readonly bounds: MapBounds | null;
    readonly at: number;
  }): NewMapRecord => ({
    id: generateId(),
    worldId: input.worldId,
    name: input.name,
    description: input.description,
    document: serializeMapDocument(input.document),
    style: serializeMapStyle(input.style),
    bounds: input.bounds === null ? null : serializeMapBounds(input.bounds),
    revision: 1,
    featureCount: countMapFeatures(input.document),
    createdAt: input.at,
    updatedAt: input.at,
  });

  return {
    list(input) {
      const limit = normalizeMapLimit(input.limit);

      if (!worldAlive(input.worldId)) {
        return { items: [], nextCursor: null, available: true };
      }

      const cursor = parseMapCursor(input.cursor);
      const rows = repository.listByWorld(input.worldId, cursor, limit);

      return {
        items: rows.map(toSummary),
        nextCursor: nextMapCursor(rows, limit),
        available: true,
      };
    },

    get(input) {
      if (!worldAlive(input.worldId)) {
        return null;
      }

      const record = repository.findById(input.worldId, input.id);

      return record === null ? null : toDetail(record);
    },

    create(input) {
      const name = normalizeMapName(input.name);
      const description = normalizeMapDescription(input.description);

      if (!worldAlive(input.worldId)) {
        return { status: 'not-found' };
      }

      if (!requireNameAvailable(input.worldId, name)) {
        return { status: 'name-taken' };
      }

      const at = now();
      const record = buildNewRecord({
        worldId: input.worldId,
        name,
        description,
        document: createEmptyMapDocument(),
        style: createDefaultMapStyle(),
        bounds: null,
        at,
      });

      const inserted = write(() => {
        repository.insert(record);

        return repository.findById(input.worldId, record.id);
      });

      if (inserted === null) {
        throw new Error('El mapa creado no se pudo releer.');
      }

      return { status: 'created', map: toDetail(inserted) };
    },

    update(input) {
      const name = normalizeMapName(input.name);
      const description = normalizeMapDescription(input.description);
      const existing = repository.findById(input.worldId, input.id);

      if (existing === null || !worldAlive(input.worldId)) {
        return { status: 'not-found' };
      }

      if (!requireNameAvailable(input.worldId, name, existing.id)) {
        return { status: 'name-taken' };
      }

      const at = now();
      const updated = write(() => {
        if (
          !repository.updateMetadata(
            input.worldId,
            existing.id,
            name,
            description,
            at,
          )
        ) {
          return null;
        }

        return repository.findById(input.worldId, existing.id);
      });

      return updated === null
        ? { status: 'not-found' }
        : { status: 'updated', map: toDetail(updated) };
    },

    duplicate(input) {
      const source = repository.findById(input.worldId, input.id);

      if (source === null || !worldAlive(input.worldId)) {
        return { status: 'not-found' };
      }

      const name = normalizeMapName(input.name);

      if (!requireNameAvailable(input.worldId, name)) {
        return { status: 'name-taken' };
      }

      const parsed = parseMapDocumentJson(source.document);

      if (!parsed.ok) {
        throw new MapInputError('MAP_DOCUMENT_INVALID');
      }

      const remapped = remapMapDocument(parsed.document, generateId);
      const style = readStyle(source);
      const bounds = readBounds(source);
      const at = now();
      const record = buildNewRecord({
        worldId: input.worldId,
        name,
        description: source.description,
        document: remapped.document,
        style,
        bounds,
        at,
      });

      const inserted = write(() => {
        repository.insert(record);

        return repository.findById(input.worldId, record.id);
      });

      if (inserted === null) {
        throw new Error('El mapa duplicado no se pudo releer.');
      }

      return { status: 'duplicated', map: toDetail(inserted) };
    },

    save(input) {
      const baseRevision = normalizeBaseRevision(input.baseRevision);
      const existing = repository.findById(input.worldId, input.id);

      if (existing === null) {
        return { status: 'not-found' };
      }

      if (!worldAlive(input.worldId)) {
        return { status: 'not-found' };
      }

      if (existing.revision !== baseRevision) {
        return { status: 'conflict', revision: existing.revision };
      }

      const document = validateMapDocument(input.document);

      if (!document.ok) {
        throw new MapInputError('MAP_DOCUMENT_INVALID');
      }

      const style = validateMapStyle(input.style);

      if (!style.ok) {
        throw new MapInputError('MAP_STYLE_INVALID');
      }

      let bounds: MapBounds | null = null;

      if (input.bounds !== null) {
        const validated = validateMapBounds(input.bounds);

        if (!validated.ok) {
          throw new MapInputError('MAP_BOUNDS_INVALID');
        }

        bounds = validated.bounds;
      }

      const at = now();
      const saved = write(() => {
        const applied = repository.saveDocument(input.worldId, input.id, {
          document: serializeMapDocument(document.document),
          style: serializeMapStyle(style.style),
          bounds: bounds === null ? null : serializeMapBounds(bounds),
          baseRevision,
          featureCount: countMapFeatures(document.document),
          updatedAt: at,
        });

        if (!applied) {
          return { conflict: true as const };
        }

        return {
          conflict: false as const,
          record: repository.findById(input.worldId, input.id),
        };
      });

      if (saved.conflict) {
        const current = repository.findById(input.worldId, input.id);

        return current === null
          ? { status: 'not-found' }
          : { status: 'conflict', revision: current.revision };
      }

      if (saved.record === null) {
        return { status: 'not-found' };
      }

      return { status: 'saved', map: toDetail(saved.record) };
    },

    async setThumbnail(input) {
      const existing = repository.findById(input.worldId, input.id);

      if (existing === null || !worldAlive(input.worldId)) {
        return { status: 'not-found' };
      }

      const imported = await options.thumbnailImporter.import(
        input.worldId,
        input.content,
      );
      const at = now();
      const updated = write(() => {
        if (
          !repository.setThumbnail(
            input.worldId,
            input.id,
            imported.id,
            at,
          )
        ) {
          return null;
        }

        return repository.findById(input.worldId, input.id);
      });

      return updated === null
        ? { status: 'not-found' }
        : { status: 'saved', map: toDetail(updated) };
    },

    remove(input) {
      if (!worldAlive(input.worldId)) {
        return { status: 'not-found' };
      }

      const existing = repository.findById(input.worldId, input.id);

      if (existing === null) {
        return { status: 'not-found' };
      }

      const at = now();
      const deleted = write(() =>
        repository.softDelete(input.worldId, input.id, at),
      );

      return deleted ? { status: 'deleted' } : { status: 'not-found' };
    },
  };
}

/**
 * Servicio de sustitución en modo seguro.
 *
 * El listado es inerte y declara `available: false`; cualquier mutación lanza y
 * el router devuelve `INTERNAL_ERROR` sin detalles.
 */
export function createUnavailableMapsService(): MapsService {
  const unavailable = (): never => {
    throw new Error('Los mapas no están disponibles en modo seguro.');
  };

  return {
    list: () => ({
      items: [],
      nextCursor: null,
      available: false,
    }),
    get: unavailable,
    create: unavailable,
    update: unavailable,
    duplicate: unavailable,
    save: unavailable,
    setThumbnail: unavailable,
    remove: unavailable,
  };
}

/** Capas legibles del documento para tareas futuras de presentación. */
export function visibleMapLayers(document: MapDocument): readonly MapLayer[] {
  return document.layers.filter((layer) => layer.visible);
}

/** Reexporta el límite por defecto para las pruebas y la composición. */
export const MAPS_SERVICE_PAGE_LIMIT_DEFAULT = MAPS_PAGE_LIMIT_DEFAULT;
