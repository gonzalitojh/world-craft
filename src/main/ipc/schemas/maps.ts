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
import {
  MAP_DOCUMENT_V4_BASE_KINDS,
  MAP_DOCUMENT_V4_CANVAS_LIMITS,
  MAP_DOCUMENT_V4_CANVAS_PRESETS,
  MAP_DOCUMENT_V4_LIMITS,
  MAP_DOCUMENT_V4_VERSION,
  type MapV4CanvasPresetId,
} from '../../../shared/maps/document-v4';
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Cota de puntos totales del preflight v4.
 *
 * Cada punto adicional aporta al menos 14 bytes al JSON compacto
 * (`{"x":0,"y":0}` más la coma separadora), así que 8 MiB admiten como máximo
 * `floor(8 MiB / 14)`. La cota queda por encima de cualquier documento
 * legítimo y muy por debajo del techo de 64 MiB del texto de entrada.
 */
const MAP_V4_PREFLIGHT_MAX_POINTS = Math.floor(
  MAP_DOCUMENT_V4_LIMITS.maxBytes / 14,
);

/**
 * Preflight barato de un documento v4 antes del esquema completo.
 *
 * Zod recorrería y normalizaría cada punto antes de medir el tamaño. Esta
 * comprobación solo cuenta operaciones, trazos, sellos y puntos para rechazar
 * un documento desmedido en O(operaciones) sin materializar el árbol. No
 * duplica la validación completa: `anyMapDocumentSchema` sigue siendo la puerta
 * de forma y de límites finos.
 */
function preflightMapDocumentV4(
  value: unknown,
  context: z.RefinementCtx,
): void {
  if (!isRecord(value) || value.version !== MAP_DOCUMENT_V4_VERSION) {
    return;
  }

  const operations = value.operations;

  if (!Array.isArray(operations)) {
    return;
  }

  if (operations.length > MAP_DOCUMENT_V4_LIMITS.maxOperations) {
    context.addIssue({
      code: 'custom',
      message: 'El documento supera el máximo de operaciones.',
      path: ['operations'],
    });
    return;
  }

  let brushCount = 0;
  let stampCount = 0;
  let totalPoints = 0;

  for (const operation of operations) {
    if (!isRecord(operation)) {
      continue;
    }

    if (operation.kind === 'brush') {
      brushCount += 1;
    } else if (operation.kind === 'stamp') {
      stampCount += 1;
    }

    if (brushCount > MAP_DOCUMENT_V4_LIMITS.maxBrushOperations) {
      context.addIssue({
        code: 'custom',
        message: 'El documento supera el máximo de trazos.',
        path: ['operations'],
      });
      return;
    }

    if (stampCount > MAP_DOCUMENT_V4_LIMITS.maxStampOperations) {
      context.addIssue({
        code: 'custom',
        message: 'El documento supera el máximo de sellos.',
        path: ['operations'],
      });
      return;
    }

    const points = operation.points;

    if (!Array.isArray(points)) {
      continue;
    }

    if (points.length > MAP_DOCUMENT_V4_LIMITS.maxPointsPerOperation) {
      context.addIssue({
        code: 'custom',
        message: 'Una operación supera el máximo de puntos.',
        path: ['operations'],
      });
      return;
    }

    totalPoints += points.length;

    if (totalPoints > MAP_V4_PREFLIGHT_MAX_POINTS) {
      context.addIssue({
        code: 'custom',
        message: 'El documento supera el máximo de puntos.',
        path: ['operations'],
      });
      return;
    }
  }
}

/** Documento de guardado: preflight v4 barato y después el esquema completo. */
const mapDocumentPayloadSchema = z
  .unknown()
  .superRefine(preflightMapDocumentV4)
  .pipe(anyMapDocumentSchema);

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

/**
 * IDs de preset como tupla no vacía.
 *
 * `z.enum` exige una tupla de literales; se deriva del catálogo compartido
 * para no duplicar los IDs publicados.
 */
const MAP_V4_CANVAS_PRESET_IDS = MAP_DOCUMENT_V4_CANVAS_PRESETS.map(
  (preset) => preset.id,
) as [MapV4CanvasPresetId, ...MapV4CanvasPresetId[]];

/** Payload de `maps:create`. */
export const mapCreatePayloadSchema = z.strictObject({
  worldId: idSchema,
  name: nameSchema,
  description: descriptionSchema,
  documentVersion: z.union([z.literal(3), z.literal(4)]).optional(),
  canvas: z
    .union([
      z.strictObject({ preset: z.enum(MAP_V4_CANVAS_PRESET_IDS) }),
      z.strictObject({
        width: z
          .number()
          .int()
          .min(MAP_DOCUMENT_V4_CANVAS_LIMITS.minWidth)
          .max(MAP_DOCUMENT_V4_CANVAS_LIMITS.maxWidth),
        height: z
          .number()
          .int()
          .min(MAP_DOCUMENT_V4_CANVAS_LIMITS.minHeight)
          .max(MAP_DOCUMENT_V4_CANVAS_LIMITS.maxHeight),
      }),
    ])
    .optional(),
  base: z.enum(MAP_DOCUMENT_V4_BASE_KINDS).optional(),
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

/** Payload de `maps:convert`. */
export const mapConvertPayloadSchema = z.strictObject({
  worldId: idSchema,
  id: idSchema,
  name: nameSchema,
});

/** Payload de `maps:save`; el documento puede ser v3 o v4. */
export const mapSavePayloadSchema = z.strictObject({
  worldId: idSchema,
  id: idSchema,
  document: mapDocumentPayloadSchema,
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
export type MapConvertPayload = z.infer<typeof mapConvertPayloadSchema>;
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
