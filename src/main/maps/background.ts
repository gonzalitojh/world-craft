/**
 * Fondo raster local de un mapa (#155).
 *
 * El servicio comprueba que el mapa existe y que el asset pedido es el que el
 * estilo del mapa referencia; el resto de assets del mundo no se sirven por
 * este canal. La importación abre un diálogo nativo de una sola imagen, delega
 * en el pipeline de assets (`kind: 'map'`) y devuelve solo el resumen. Nunca
 * cruzan el IPC rutas, bytes de origen ni errores internos.
 *
 * Al importar **no se borra el asset anterior**: la referencia vive en el
 * estilo y la limpieza de huérfanos se resolverá en F2b con la planificación
 * de referencias, sin borrados en caliente que rompan el historial.
 *
 * Las dependencias se inyectan para probar los estados sin Electron ni SQLite.
 */
import type { AssetsService } from '../assets/service';
import { AssetError } from '../assets/errors';
import type {
  MapImportBackgroundInput,
  MapImportBackgroundResult,
  MapReadBackgroundInput,
  MapReadBackgroundResult,
} from '../../shared/contracts/maps';
import type { MapsService } from './service';

/** Servicio de fondo raster para el IPC. */
export interface MapBackgroundService {
  importBackground(
    input: MapImportBackgroundInput,
  ): Promise<MapImportBackgroundResult>;
  readBackground(
    input: MapReadBackgroundInput,
  ): Promise<MapReadBackgroundResult>;
}

/** Opciones del servicio; mapa, assets y selector se inyectan. */
export interface MapBackgroundServiceOptions {
  readonly maps: Pick<MapsService, 'get'>;
  readonly assets: Pick<
    AssetsService,
    'assertAvailable' | 'importMapBackground' | 'readMapBackground'
  >;
  /** Abre el diálogo nativo y devuelve la ruta elegida o `null` al cancelar. */
  readonly pickBackgroundFile: () => Promise<string | null>;
}

/**
 * Crea el servicio real sobre el mapa y el servicio de assets.
 *
 * Un mapa inexistente o borrado devuelve `not-found` antes de abrir el
 * diálogo; un servicio de assets no disponible o un archivo rechazado devuelve
 * `invalid` sin filtrar el motivo. La lectura solo sirve el asset referenciado
 * por `style.background`.
 */
export function createMapBackgroundService(
  options: MapBackgroundServiceOptions,
): MapBackgroundService {
  return {
    async importBackground(input) {
      const map = options.maps.get({
        worldId: input.worldId,
        id: input.mapId,
      });

      if (map === null) {
        return { status: 'not-found' };
      }

      try {
        options.assets.assertAvailable(input.worldId);
      } catch (error) {
        if (error instanceof AssetError) {
          return { status: 'invalid' };
        }

        throw error;
      }

      const filePath = await options.pickBackgroundFile();

      if (filePath === null) {
        return { status: 'cancelled' };
      }

      try {
        const asset = await options.assets.importMapBackground(
          input.worldId,
          filePath,
        );

        return { status: 'imported', asset };
      } catch (error) {
        // Un archivo corrupto, demasiado grande o ilegible es un rechazo del
        // usuario; un fallo de base o de disco inesperado sigue propagándose.
        if (error instanceof AssetError) {
          return { status: 'invalid' };
        }

        throw error;
      }
    },

    async readBackground(input) {
      const map = options.maps.get({
        worldId: input.worldId,
        id: input.mapId,
      });

      if (map === null) {
        return { status: 'not-found' };
      }

      const background = map.style.background;

      if (background === null || background.assetId !== input.assetId) {
        return { status: 'not-found' };
      }

      try {
        const file = await options.assets.readMapBackground(
          input.worldId,
          input.assetId,
        );

        if (file === null) {
          return { status: 'not-found' };
        }

        return { status: 'ok', content: file.content, mime: file.mime };
      } catch (error) {
        if (error instanceof AssetError) {
          return { status: 'not-found' };
        }

        throw error;
      }
    },
  };
}

/**
 * Servicio inerte para modo seguro o composición incompleta.
 *
 * No abre el diálogo ni sirve bytes: la importación se declara inválida y la
 * lectura no encuentra el fondo. No se lanza desde la ruta normal.
 */
export function createUnavailableMapBackgroundService(): MapBackgroundService {
  return {
    async importBackground() {
      return { status: 'invalid' };
    },
    async readBackground() {
      return { status: 'not-found' };
    },
  };
}
