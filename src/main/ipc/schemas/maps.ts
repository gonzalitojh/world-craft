/**
 * Esquemas Zod de los canales de mapas.
 *
 * El router valida la forma y los límites; las reglas de dominio (mundo vivo,
 * pertenencia, nombre duplicado, revisión) viven en el servicio. Los esquemas
 * son estrictos: no se aceptan rutas, nombres de archivo ni propiedades extra.
 */
import { z } from 'zod';

import {
  MAP_DESCRIPTION_MAX_LENGTH,
  MAP_EXPORT_FORMATS,
  MAP_NAME_MAX_LENGTH,
  MAP_THUMBNAIL_MAX_BYTES,
  MAPS_PAGE_LIMIT_MAX,
  MAPS_CURSOR_PATTERN,
} from '../../../shared/contracts/maps';
import { mapBoundsSchema } from '../../../shared/maps/bounds';
import { MAP_ELEMENT_ID_PATTERN } from '../../../shared/maps/document';
import { anyMapDocumentSchema } from '../../../shared/maps/document-dispatch';
import { mapStyleSchema } from '../../../shared/maps/style';
import { UUID_V7_PATTERN } from '../../db/ids';

const idSchema = z.string().regex(UUID_V7_PATTERN);

const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAP_NAME_MAX_LENGTH)
  .refine((name) => !/[\p{Cc}]/u.test(name));

const descriptionSchema = z
  .string()
  .max(MAP_DESCRIPTION_MAX_LENGTH)
  .nullable()
  .optional();

/** Payload de `maps:list`. */
export const mapsListPayloadSchema = z.strictObject({
  worldId: idSchema,
  cursor: z.string().regex(MAPS_CURSOR_PATTERN).optional(),
  limit: z.number().int().min(1).max(MAPS_PAGE_LIMIT_MAX).optional(),
});

/** Payload de `maps:get`. */
export const mapGetPayloadSchema = z.strictObject({
  worldId: idSchema,
  id: idSchema,
});

/** Payload de `maps:create`. */
export const mapCreatePayloadSchema = z.strictObject({
  worldId: idSchema,
  name: nameSchema,
  description: descriptionSchema,
});

/** Payload de `maps:update`. */
export const mapUpdatePayloadSchema = z.strictObject({
  worldId: idSchema,
  id: idSchema,
  name: nameSchema,
  description: descriptionSchema,
});

/** Payload de `maps:duplicate`. */
export const mapDuplicatePayloadSchema = z.strictObject({
  worldId: idSchema,
  id: idSchema,
  name: nameSchema,
});

/** Payload de `maps:save`; el documento puede ser v3 o v4. */
export const mapSavePayloadSchema = z.strictObject({
  worldId: idSchema,
  id: idSchema,
  document: anyMapDocumentSchema,
  style: mapStyleSchema,
  bounds: mapBoundsSchema.nullable(),
  baseRevision: z.number().int().min(1),
});

/** Payload de `maps:setThumbnail`; el máximo se repite en el servicio. */
export const mapSetThumbnailPayloadSchema = z.strictObject({
  worldId: idSchema,
  id: idSchema,
  content: z
    .instanceof(Uint8Array)
    .refine(
      (content) =>
        content.byteLength > 0 && content.byteLength <= MAP_THUMBNAIL_MAX_BYTES,
      { message: 'La miniatura no tiene un tamaño admitido.' },
    ),
});

/** Payload de `maps:remove`. */
export const mapRemovePayloadSchema = z.strictObject({
  worldId: idSchema,
  id: idSchema,
});

/**
 * Payload de `maps:export`.
 *
 * El nombre va sin extensión ni rutas; el main lo sanea. El contenido tiene el
 * tope global (32 MiB, el mayor por formato) y el servicio comprueba el tope
 * concreto de GeoJSON, SVG o PNG antes de abrir el diálogo.
 */
export const mapsExportPayloadSchema = z.strictObject({
  format: z.enum(MAP_EXPORT_FORMATS),
  suggestedName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((name) => !/[\p{Cc}]/u.test(name)),
  content: z
    .instanceof(Uint8Array)
    .refine(
      (content) =>
        content.byteLength > 0 && content.byteLength <= 32 * 1024 * 1024,
      { message: 'El contenido exportado no tiene un tamaño admitido.' },
    ),
});

/** Payload de `maps:importGeoJson`; la capa destino es obligatoria. */
export const mapsImportGeoJsonPayloadSchema = z.strictObject({
  layerId: z.string().regex(MAP_ELEMENT_ID_PATTERN),
});

/** Payload de `maps:importBackground`; solo mundo y mapa. */
export const mapsImportBackgroundPayloadSchema = z.strictObject({
  worldId: idSchema,
  mapId: idSchema,
});

/** Payload de `maps:readBackground`; el asset debe ser el referenciado. */
export const mapsReadBackgroundPayloadSchema = z.strictObject({
  worldId: idSchema,
  mapId: idSchema,
  assetId: idSchema,
});

export type MapsListPayload = z.infer<typeof mapsListPayloadSchema>;
export type MapGetPayload = z.infer<typeof mapGetPayloadSchema>;
export type MapCreatePayload = z.infer<typeof mapCreatePayloadSchema>;
export type MapUpdatePayload = z.infer<typeof mapUpdatePayloadSchema>;
export type MapDuplicatePayload = z.infer<typeof mapDuplicatePayloadSchema>;
export type MapSavePayload = z.infer<typeof mapSavePayloadSchema>;
export type MapSetThumbnailPayload = z.infer<
  typeof mapSetThumbnailPayloadSchema
>;
export type MapRemovePayload = z.infer<typeof mapRemovePayloadSchema>;
export type MapsExportPayload = z.infer<typeof mapsExportPayloadSchema>;
export type MapsImportGeoJsonPayload = z.infer<
  typeof mapsImportGeoJsonPayloadSchema
>;
export type MapsImportBackgroundPayload = z.infer<
  typeof mapsImportBackgroundPayloadSchema
>;
export type MapsReadBackgroundPayload = z.infer<
  typeof mapsReadBackgroundPayloadSchema
>;
