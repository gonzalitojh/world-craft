/**
 * Handlers IPC de mapas.
 *
 * El router valida la forma con Zod y aquí se traducen los errores de dominio a
 * `INVALID_INPUT`; los resultados de conflicto, nombre ocupado o no encontrado
 * viajan como uniones tipadas. La exportación y la importación GeoJSON abren el
 * diálogo nativo en el proceso principal: el renderer nunca recibe rutas.
 * Nunca se devuelven rutas, SQL ni stacks.
 */
import { IPC_CHANNELS } from '../../../shared/contracts/channels';
import { AssetError } from '../../assets/errors';
import type { MapsService } from '../../maps/service';
import { MapInputError } from '../../maps/errors';
import {
  createUnavailableMapBackgroundService,
  type MapBackgroundService,
} from '../../maps/background';
import {
  createUnavailableMapExportService,
  isMapExportInputError,
  type MapExportService,
} from '../../maps/export';
import {
  createUnavailableMapImportService,
  isMapImportInputError,
  type MapImportService,
} from '../../maps/import-geojson';
import { IpcInputError } from '../errors';
import { defineIpcHandler, type IpcHandlers } from '../registry';
import {
  mapConvertPayloadSchema,
  mapCreatePayloadSchema,
  mapDuplicatePayloadSchema,
  mapGetPayloadSchema,
  mapRemovePayloadSchema,
  mapSavePayloadSchema,
  mapSetThumbnailPayloadSchema,
  mapUpdatePayloadSchema,
  mapsExportPayloadSchema,
  mapsImportBackgroundPayloadSchema,
  mapsImportGeoJsonPayloadSchema,
  mapsListPayloadSchema,
  mapsReadBackgroundPayloadSchema,
  type MapConvertPayload,
  type MapCreatePayload,
  type MapDuplicatePayload,
  type MapGetPayload,
  type MapRemovePayload,
  type MapSavePayload,
  type MapSetThumbnailPayload,
  type MapUpdatePayload,
  type MapsExportPayload,
  type MapsImportBackgroundPayload,
  type MapsImportGeoJsonPayload,
  type MapsListPayload,
  type MapsReadBackgroundPayload,
} from '../schemas/maps';

/** Canales que atiende este módulo. */
export type MapsIpcHandlers = Pick<
  IpcHandlers,
  | typeof IPC_CHANNELS.mapsList
  | typeof IPC_CHANNELS.mapsGet
  | typeof IPC_CHANNELS.mapsCreate
  | typeof IPC_CHANNELS.mapsUpdate
  | typeof IPC_CHANNELS.mapsDuplicate
  | typeof IPC_CHANNELS.mapsConvert
  | typeof IPC_CHANNELS.mapsSave
  | typeof IPC_CHANNELS.mapsSetThumbnail
  | typeof IPC_CHANNELS.mapsRemove
  | typeof IPC_CHANNELS.mapsExport
  | typeof IPC_CHANNELS.mapsImportGeoJson
  | typeof IPC_CHANNELS.mapsImportBackground
  | typeof IPC_CHANNELS.mapsReadBackground
>;

/** Dependencias de archivos; si faltan, se usan servicios inertes. */
export interface MapsFileIpcDependencies {
  readonly exportService: MapExportService;
  readonly importService: MapImportService;
  readonly backgroundService: MapBackgroundService;
}

function runMapOperation<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof MapInputError) {
      throw new IpcInputError();
    }

    throw error;
  }
}

async function runMapOperationAsync<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof MapInputError) {
      throw new IpcInputError();
    }

    throw error;
  }
}

async function runMapExport<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isMapExportInputError(error)) {
      throw new IpcInputError();
    }

    throw error;
  }
}

async function runMapImport<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isMapImportInputError(error)) {
      throw new IpcInputError();
    }

    throw error;
  }
}

async function runMapBackground<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    // El fondo combina errores de mapa y de assets; ambos son entrada
    // inválida. Cualquier otro fallo llega al router como INTERNAL_ERROR.
    if (error instanceof MapInputError || error instanceof AssetError) {
      throw new IpcInputError();
    }

    throw error;
  }
}

/** Construye los handlers de los canales de mapas. */
export function createMapsIpcHandlers(
  service: MapsService,
  files: Partial<MapsFileIpcDependencies> = {},
): MapsIpcHandlers {
  const exportService =
    files.exportService ?? createUnavailableMapExportService();
  const importService =
    files.importService ?? createUnavailableMapImportService();
  const backgroundService =
    files.backgroundService ?? createUnavailableMapBackgroundService();

  return {
    [IPC_CHANNELS.mapsList]: defineIpcHandler<MapsListPayload>({
      schema: mapsListPayloadSchema,
      handle: (payload) => service.list(payload),
    }),

    [IPC_CHANNELS.mapsGet]: defineIpcHandler<MapGetPayload>({
      schema: mapGetPayloadSchema,
      handle: (payload) => service.get(payload),
    }),

    [IPC_CHANNELS.mapsCreate]: defineIpcHandler<MapCreatePayload>({
      schema: mapCreatePayloadSchema,
      handle: (payload) => runMapOperation(() => service.create(payload)),
    }),

    [IPC_CHANNELS.mapsUpdate]: defineIpcHandler<MapUpdatePayload>({
      schema: mapUpdatePayloadSchema,
      handle: (payload) => runMapOperation(() => service.update(payload)),
    }),

    [IPC_CHANNELS.mapsDuplicate]: defineIpcHandler<MapDuplicatePayload>({
      schema: mapDuplicatePayloadSchema,
      handle: (payload) => runMapOperation(() => service.duplicate(payload)),
    }),

    [IPC_CHANNELS.mapsConvert]: defineIpcHandler<MapConvertPayload>({
      schema: mapConvertPayloadSchema,
      handle: (payload) => runMapOperation(() => service.convert(payload)),
    }),

    [IPC_CHANNELS.mapsSave]: defineIpcHandler<MapSavePayload>({
      schema: mapSavePayloadSchema,
      handle: (payload) => runMapOperation(() => service.save(payload)),
    }),

    [IPC_CHANNELS.mapsSetThumbnail]: defineIpcHandler<MapSetThumbnailPayload>({
      schema: mapSetThumbnailPayloadSchema,
      handle: (payload) =>
        runMapOperationAsync(() => service.setThumbnail(payload)),
    }),

    [IPC_CHANNELS.mapsRemove]: defineIpcHandler<MapRemovePayload>({
      schema: mapRemovePayloadSchema,
      handle: (payload) => service.remove(payload),
    }),

    [IPC_CHANNELS.mapsExport]: defineIpcHandler<MapsExportPayload>({
      schema: mapsExportPayloadSchema,
      handle: (payload) => runMapExport(() => exportService.export(payload)),
    }),

    [IPC_CHANNELS.mapsImportGeoJson]:
      defineIpcHandler<MapsImportGeoJsonPayload>({
        schema: mapsImportGeoJsonPayloadSchema,
        handle: (payload) =>
          runMapImport(() => importService.importGeoJson(payload)),
      }),

    [IPC_CHANNELS.mapsImportBackground]:
      defineIpcHandler<MapsImportBackgroundPayload>({
        schema: mapsImportBackgroundPayloadSchema,
        handle: (payload) =>
          runMapBackground(() => backgroundService.importBackground(payload)),
      }),

    [IPC_CHANNELS.mapsReadBackground]:
      defineIpcHandler<MapsReadBackgroundPayload>({
        schema: mapsReadBackgroundPayloadSchema,
        handle: (payload) =>
          runMapBackground(() => backgroundService.readBackground(payload)),
      }),
  };
}
