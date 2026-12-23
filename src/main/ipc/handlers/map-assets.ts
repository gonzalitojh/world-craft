/**
 * Handlers IPC de assets cartográficos.
 *
 * El router valida la forma con Zod y aquí se traduce `MapAssetInputError` a
 * `INVALID_INPUT`; los resultados de dominio (no encontrado, cancelado) viajan
 * como uniones tipadas. El diálogo nativo vive en el proceso principal: el
 * renderer nunca recibe rutas. Nunca se devuelven rutas, SQL ni stacks.
 */
import { IPC_CHANNELS } from '../../../shared/contracts/channels';
import type {
  MapAssetImportResult,
  MapAssetSummary,
} from '../../../shared/contracts/map-assets';
import {
  MapAssetInputError,
  type MapAssetImportOutcome,
  type MapAssetsService,
} from '../../map-assets/service';
import { IpcInputError } from '../errors';
import { defineIpcHandler, type IpcHandlers } from '../registry';
import {
  mapAssetsImportPayloadSchema,
  mapAssetsListPayloadSchema,
  mapAssetsRemovePayloadSchema,
  mapAssetsUpdatePayloadSchema,
  type MapAssetsImportPayload,
  type MapAssetsListPayload,
  type MapAssetsRemovePayload,
  type MapAssetsUpdatePayload,
} from '../schemas/map-assets';

/** Canales que atiende este módulo. */
export type MapAssetsIpcHandlers = Pick<
  IpcHandlers,
  | typeof IPC_CHANNELS.mapAssetsList
  | typeof IPC_CHANNELS.mapAssetsImport
  | typeof IPC_CHANNELS.mapAssetsUpdate
  | typeof IPC_CHANNELS.mapAssetsRemove
>;

/** Dependencias del módulo; el selector se inyecta para probarlo sin Electron. */
export interface MapAssetsIpcDependencies {
  readonly service: MapAssetsService;
  /** Abre el diálogo nativo y devuelve las rutas elegidas; vacío al cancelar. */
  readonly pickFiles: () => Promise<readonly string[]>;
}

/** Traduce los errores de entrada del servicio y deja pasar el resto. */
async function runMapAssetOperation<T>(
  operation: () => T | Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof MapAssetInputError) {
      throw new IpcInputError();
    }

    throw error;
  }
}

/**
 * Reduce las salidas de una importación múltiple al resultado del contrato.
 *
 * El contrato solo transporta un asset (o la cancelación) y el panel vuelve a
 * listar el catálogo después de importar, así que se devuelve el primer archivo
 * importado o, si no hubo ninguno nuevo, el primero que ya existía. Si ningún
 * archivo se pudo importar, la selección completa es entrada inválida.
 */
function toImportResult(
  outcomes: readonly MapAssetImportOutcome[],
): MapAssetImportResult {
  let duplicate: MapAssetSummary | null = null;

  for (const outcome of outcomes) {
    if (outcome.status === 'imported') {
      return { status: 'imported', asset: outcome.asset };
    }

    if (outcome.status === 'duplicate' && duplicate === null) {
      duplicate = outcome.asset;
    }
  }

  if (duplicate === null) {
    throw new IpcInputError();
  }

  return { status: 'imported', asset: duplicate };
}

/** Construye los handlers de los canales de assets cartográficos. */
export function createMapAssetsIpcHandlers(
  dependencies: MapAssetsIpcDependencies,
): MapAssetsIpcHandlers {
  return {
    [IPC_CHANNELS.mapAssetsList]: defineIpcHandler<MapAssetsListPayload>({
      schema: mapAssetsListPayloadSchema,
      handle: (payload) => dependencies.service.list(payload.worldId),
    }),

    [IPC_CHANNELS.mapAssetsImport]: defineIpcHandler<MapAssetsImportPayload>({
      schema: mapAssetsImportPayloadSchema,
      handle: async (payload) => {
        const files = await dependencies.pickFiles();

        if (files.length === 0) {
          return { status: 'cancelled' } satisfies MapAssetImportResult;
        }

        return runMapAssetOperation(async () =>
          toImportResult(
            await dependencies.service.importFiles({
              worldId: payload.worldId,
              category: payload.category,
              paths: files,
            }),
          ),
        );
      },
    }),

    [IPC_CHANNELS.mapAssetsUpdate]: defineIpcHandler<MapAssetsUpdatePayload>({
      schema: mapAssetsUpdatePayloadSchema,
      handle: (payload) =>
        runMapAssetOperation(() => dependencies.service.update(payload)),
    }),

    [IPC_CHANNELS.mapAssetsRemove]: defineIpcHandler<MapAssetsRemovePayload>({
      schema: mapAssetsRemovePayloadSchema,
      handle: (payload) => dependencies.service.remove(payload),
    }),
  };
}
