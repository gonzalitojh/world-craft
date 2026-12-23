/**
 * Esquemas Zod de los canales de assets cartográficos.
 *
 * El router valida la forma y los límites del contrato; el servicio de map
 * assets decide si el mundo está vivo, la pertenencia del asset y la
 * normalización del nombre y del pivot. Los esquemas son estrictos: no se
 * aceptan propiedades extra ni valores fuera de rango.
 */
import { z } from 'zod';

import {
  MAP_ASSET_CATEGORIES,
  MAP_ASSET_NAME_MAX_LENGTH,
  MAP_ASSET_PIVOT_MAX,
  MAP_ASSET_PIVOT_MIN,
} from '../../../shared/contracts/map-assets';
import { UUID_V7_PATTERN } from '../../db/ids';

const idSchema = z.string().regex(UUID_V7_PATTERN);

/** Categoría cerrada del catálogo: sellos, texturas y símbolos. */
const categorySchema = z.enum(MAP_ASSET_CATEGORIES);

/**
 * Nombre visible recortado.
 *
 * Solo se valida la forma del contrato (no vacío y dentro del límite); el
 * servicio vuelve a normalizarlo y rechaza caracteres de control.
 */
const nameSchema = z.string().trim().min(1).max(MAP_ASSET_NAME_MAX_LENGTH);

/** Punto de anclaje normalizado 0..1 sobre la imagen. */
const pivotSchema = z.strictObject({
  x: z.number().min(MAP_ASSET_PIVOT_MIN).max(MAP_ASSET_PIVOT_MAX),
  y: z.number().min(MAP_ASSET_PIVOT_MIN).max(MAP_ASSET_PIVOT_MAX),
});

/** Payload de `mapAssets:list`. */
export const mapAssetsListPayloadSchema = z.strictObject({
  worldId: idSchema,
});

/** Payload de `mapAssets:import`. */
export const mapAssetsImportPayloadSchema = z.strictObject({
  worldId: idSchema,
  category: categorySchema,
});

/** Payload de `mapAssets:update`; los campos ausentes no se modifican. */
export const mapAssetsUpdatePayloadSchema = z.strictObject({
  worldId: idSchema,
  id: idSchema,
  name: nameSchema.optional(),
  category: categorySchema.optional(),
  pivot: pivotSchema.optional(),
});

/** Payload de `mapAssets:remove`. */
export const mapAssetsRemovePayloadSchema = z.strictObject({
  worldId: idSchema,
  id: idSchema,
});

export type MapAssetsListPayload = z.infer<typeof mapAssetsListPayloadSchema>;
export type MapAssetsImportPayload = z.infer<
  typeof mapAssetsImportPayloadSchema
>;
export type MapAssetsUpdatePayload = z.infer<
  typeof mapAssetsUpdatePayloadSchema
>;
export type MapAssetsRemovePayload = z.infer<
  typeof mapAssetsRemovePayloadSchema
>;
