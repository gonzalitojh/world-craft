/**
 * Servicio de assets expuesto al renderer.
 *
 * Lista imágenes de un mundo, importa archivos elegidos con el diálogo nativo
 * y sirve los bytes del fondo raster de un mapa (#155) solo cuando el asset es
 * del mundo y `kind: 'map'`. La ruta del archivo original nunca sale del
 * proceso principal y el renderer recibe únicamente identificadores, metadatos
 * o bytes acotados.
 *
 * La importación reutiliza el servicio de #66: valida por contenido, convierte
 * a WebP, crea la miniatura, escribe de forma atómica y compensa si falla la
 * base. En modo seguro no existe instancia y las llamadas devuelven error.
 */
import { readFile } from 'node:fs/promises';

import type { AssetSummary } from '../../shared/contracts/assets';
import { resolveDataPaths } from '../db/paths';
import { generateUuidv7, isUuidV7 } from '../db/ids';
import { ASSET_MAX_FILE_BYTES, ASSET_MIME_WEBP } from './constants';
import { AssetError } from './errors';
import { importAsset } from './import-asset';
import { createAssetLogger, type AssetLogger } from './logger';
import { resolveAssetFile } from './paths';
import { createAssetRepository, type AssetRecord } from './store';

/** Servicio de assets para el IPC. */
export interface AssetsService {
  /** Comprueba que el servicio y el mundo están disponibles antes de abrir el diálogo. */
  assertAvailable(worldId: string): void;
  list(worldId: string): readonly AssetSummary[];
  importFiles(
    worldId: string,
    paths: readonly string[],
    alt?: string,
  ): Promise<readonly AssetSummary[]>;
  /**
   * Importa una imagen como fondo de mapa (`kind: 'map'`).
   *
   * Reutiliza el pipeline de importación y devuelve solo el resumen; la ruta
   * elegida nunca sale del proceso principal.
   */
  importMapBackground(worldId: string, path: string): Promise<AssetSummary>;
  /**
   * Lee los bytes WebP de un fondo raster del mismo mundo.
   *
   * Devuelve `null` sin lanzar cuando el asset no existe, pertenece a otro
   * mundo, no es `kind: 'map'`, supera el tope o su archivo no se puede
   * resolver. Nunca devuelve la ruta.
   */
  readMapBackground(
    worldId: string,
    assetId: string,
  ): Promise<{
    readonly content: Uint8Array;
    readonly mime: 'image/webp';
  } | null>;
}

/** Opciones del servicio; la carpeta de datos y el reloj se inyectan. */
export interface AssetsServiceOptions {
  readonly userDataDir: string;
  readonly repository: ReturnType<typeof createAssetRepository>;
  readonly now?: () => number;
  readonly generateId?: () => string;
  readonly logger?: AssetLogger;
}

/** Crea el servicio de assets sobre la base compartida. */
export function createAssetsService(
  options: AssetsServiceOptions,
): AssetsService {
  const paths = resolveDataPaths(options.userDataDir);
  const now = options.now ?? Date.now;
  const generateId = options.generateId ?? generateUuidv7;

  const requireWorld = (worldId: string): void => {
    if (!options.repository.worldExists(worldId)) {
      throw new AssetError('ASSET_INPUT_INVALID');
    }
  };

  const importDependencies = () => ({
    userDataDir: paths.userDataDir,
    assetsDir: paths.assetsDir,
    assetsTempDir: paths.assetsTempDir,
    repository: options.repository,
    now,
    generateId,
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  });

  return {
    assertAvailable(worldId) {
      requireWorld(worldId);
    },

    list(worldId) {
      requireWorld(worldId);

      return options.repository
        .listByWorld(worldId)
        .map((record) => toSummary(record));
    },

    async importFiles(worldId, files, alt) {
      requireWorld(worldId);
      const imported: AssetSummary[] = [];

      for (const path of files) {
        const result = await importAsset(importDependencies(), {
          worldId,
          kind: 'image',
          ...(alt === undefined ? {} : { alt }),
          source: { kind: 'path', path },
        });

        imported.push(toSummary(result.asset));
      }

      return imported;
    },

    async importMapBackground(worldId, path) {
      requireWorld(worldId);

      const result = await importAsset(importDependencies(), {
        worldId,
        kind: 'map',
        source: { kind: 'path', path },
      });

      return toSummary(result.asset);
    },

    async readMapBackground(worldId, assetId) {
      // Los IDs llegan validados por el esquema IPC, pero el servicio no
      // confía en ellos: un identificador malformado no es un fallo interno.
      if (!isUuidV7(worldId) || !isUuidV7(assetId)) {
        return null;
      }

      const record = options.repository.findById(assetId);

      if (
        record === null ||
        record.worldId !== worldId ||
        record.kind !== 'map' ||
        record.mime !== ASSET_MIME_WEBP ||
        record.size > ASSET_MAX_FILE_BYTES
      ) {
        return null;
      }

      try {
        const resolved = resolveAssetFile({
          assetsDir: paths.assetsDir,
          relativePath: record.relativePath,
          worldId,
          assetId,
          variant: 'asset',
        });

        if (resolved.size > ASSET_MAX_FILE_BYTES) {
          return null;
        }

        const data = await readFile(resolved.absolutePath);

        if (data.byteLength > ASSET_MAX_FILE_BYTES) {
          return null;
        }

        return { content: new Uint8Array(data), mime: ASSET_MIME_WEBP };
      } catch {
        // Un archivo ausente, un enlace o una ruta que escapa de `assets/` se
        // tratan como fondo no disponible; el resto del mapa sigue intacto.
        return null;
      }
    },
  };
}

/**
 * Servicio de sustitución en modo seguro.
 *
 * Cualquier llamada lanza y el router devuelve `INTERNAL_ERROR`; la interfaz
 * muestra un aviso en lugar de imágenes inventadas.
 */
export function createUnavailableAssetsService(): AssetsService {
  const unavailable = (): never => {
    throw new Error('Los assets no están disponibles en modo seguro.');
  };

  return {
    assertAvailable: unavailable,
    list: unavailable,
    importFiles: unavailable,
    importMapBackground: unavailable,
    readMapBackground: unavailable,
  };
}

/** Crea el logger del servicio con la ruta de datos ya validada. */
export function createAssetsLogger(userDataDir: string): AssetLogger {
  return createAssetLogger(resolveDataPaths(userDataDir).assetsLogFile);
}

function toSummary(record: AssetRecord): AssetSummary {
  return {
    id: record.id,
    worldId: record.worldId,
    width: record.width,
    height: record.height,
    alt: record.alt,
    createdAt: record.createdAt,
  };
}
