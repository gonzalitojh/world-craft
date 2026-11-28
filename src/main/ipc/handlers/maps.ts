/**
 * Handlers IPC de mapas.
 *
 * El router valida la forma con Zod y aquí se traducen los errores de dominio a
 * `INVALID_INPUT`; los resultados de conflicto, nombre ocupado o no encontrado
 * viajan como uniones tipadas. Nunca se devuelven rutas, SQL ni stacks.
 */
import { IPC_CHANNELS } from '../../../shared/contracts/channels';
import type { MapsService } from '../../maps/service';
import { MapInputError } from '../../maps/errors';
import { IpcInputError } from '../errors';
import { defineIpcHandler, type IpcHandlers } from '../registry';
import {
  mapCreatePayloadSchema,
  mapDuplicatePayloadSchema,
  mapGetPayloadSchema,
  mapRemovePayloadSchema,
  mapSavePayloadSchema,
  mapSetThumbnailPayloadSchema,
  mapUpdatePayloadSchema,
  mapsListPayloadSchema,
  type MapCreatePayload,
  type MapDuplicatePayload,
  type MapGetPayload,
  type MapRemovePayload,
  type MapSavePayload,
  type MapSetThumbnailPayload,
  type MapUpdatePayload,
  type MapsListPayload,
} from '../schemas/maps';

/** Canales que atiende este módulo. */
export type MapsIpcHandlers = Pick<
  IpcHandlers,
  | typeof IPC_CHANNELS.mapsList
  | typeof IPC_CHANNELS.mapsGet
  | typeof IPC_CHANNELS.mapsCreate
  | typeof IPC_CHANNELS.mapsUpdate
  | typeof IPC_CHANNELS.mapsDuplicate
  | typeof IPC_CHANNELS.mapsSave
  | typeof IPC_CHANNELS.mapsSetThumbnail
  | typeof IPC_CHANNELS.mapsRemove
>;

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

/** Construye los handlers de los canales de mapas. */
export function createMapsIpcHandlers(service: MapsService): MapsIpcHandlers {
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
  };
}
