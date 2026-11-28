/**
 * Miniaturas PNG de mapas.
 *
 * El visor captura un PNG de 960×540; el proceso principal no confía en el
 * renderer: comprueba la firma, el tamaño (2 MiB) y las dimensiones (1.024×1.024
 * como máximo), re-codifica con sharp para descartar metadatos y publica el
 * resultado como asset `kind: 'map'` con el pipeline existente. Si algo falla,
 * el mapa no cambia.
 */
import { Buffer } from 'node:buffer';

import sharp from 'sharp';

import {
  MAP_THUMBNAIL_MAX_BYTES,
  MAP_THUMBNAIL_MAX_DIMENSION,
} from '../../shared/contracts/maps';
import { importAsset } from '../assets/import-asset';
import type { AssetLogger } from '../assets/logger';
import type { AssetRepository } from '../assets/store';
import { resolveDataPaths } from '../db/paths';
import { MapInputError } from './errors';

/** Importador inyectable; en pruebas se sustituye por un doble. */
export interface MapThumbnailImporter {
  import(
    worldId: string,
    data: Uint8Array,
  ): Promise<{
    readonly id: string;
    readonly width: number;
    readonly height: number;
  }>;
}

/** Opciones del importador. */
export interface MapThumbnailImporterOptions {
  readonly userDataDir: string;
  readonly repository: Pick<AssetRepository, 'insert'>;
  readonly now?: () => number;
  readonly generateId?: () => string;
  readonly logger?: AssetLogger;
}

/** Firma PNG. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Crea el importador real sobre la carpeta de datos. */
export function createMapThumbnailImporter(
  options: MapThumbnailImporterOptions,
): MapThumbnailImporter {
  const paths = resolveDataPaths(options.userDataDir);

  return {
    async import(worldId, data) {
      const buffer = toValidatedPng(data);
      const normalized = await reencodePng(buffer);

      const result = await importAsset(
        {
          userDataDir: paths.userDataDir,
          assetsDir: paths.assetsDir,
          assetsTempDir: paths.assetsTempDir,
          repository: options.repository,
          ...(options.now === undefined ? {} : { now: options.now }),
          ...(options.generateId === undefined
            ? {}
            : { generateId: options.generateId }),
          ...(options.logger === undefined ? {} : { logger: options.logger }),
        },
        {
          worldId,
          kind: 'map',
          source: { kind: 'buffer', data: normalized },
        },
      );

      return {
        id: result.asset.id,
        width: result.asset.width ?? 0,
        height: result.asset.height ?? 0,
      };
    },
  };
}

/**
 * Comprueba firma, tamaño y dimensiones antes de decodificar.
 *
 * Devuelve una copia del búfer; cualquier contenido no PNG, truncado o
 * desmedido se rechaza con un código estable.
 */
export function toValidatedPng(data: Uint8Array): Buffer {
  if (!(data instanceof Uint8Array) || data.byteLength === 0) {
    throw new MapInputError('MAP_THUMBNAIL_INVALID');
  }

  if (data.byteLength > MAP_THUMBNAIL_MAX_BYTES) {
    throw new MapInputError('MAP_THUMBNAIL_TOO_LARGE');
  }

  const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);

  if (!hasPngSignature(buffer)) {
    throw new MapInputError('MAP_THUMBNAIL_INVALID');
  }

  return buffer;
}

/** Re-codifica el PNG con sharp para validar píxeles y descartar metadatos. */
export async function reencodePng(buffer: Buffer): Promise<Buffer> {
  try {
    const metadata = await sharp(buffer, {
      limitInputPixels: MAP_THUMBNAIL_MAX_DIMENSION ** 2,
      failOn: 'error',
    }).metadata();

    if (metadata.format !== 'png') {
      throw new MapInputError('MAP_THUMBNAIL_INVALID');
    }

    const width = metadata.width;
    const height = metadata.height;

    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width <= 0 ||
      height <= 0
    ) {
      throw new MapInputError('MAP_THUMBNAIL_INVALID');
    }

    if (
      width > MAP_THUMBNAIL_MAX_DIMENSION ||
      height > MAP_THUMBNAIL_MAX_DIMENSION
    ) {
      throw new MapInputError('MAP_THUMBNAIL_DIMENSIONS');
    }

    return await sharp(buffer, {
      limitInputPixels: MAP_THUMBNAIL_MAX_DIMENSION ** 2,
      failOn: 'error',
    })
      .rotate()
      .toColourspace('srgb')
      .png({ compressionLevel: 9 })
      .toBuffer();
  } catch (error) {
    if (error instanceof MapInputError) {
      throw error;
    }

    throw new MapInputError('MAP_THUMBNAIL_INVALID');
  }
}

function hasPngSignature(data: Uint8Array): boolean {
  return (
    data.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((byte, index) => data[index] === byte)
  );
}
