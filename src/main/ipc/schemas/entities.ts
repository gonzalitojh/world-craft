/**
 * Esquemas Zod de los canales de fichas y etiquetas.
 *
 * La forma se valida aquí y las reglas de dominio (tipos, referencias,
 * aislamiento, assets) en el servicio. Se rechazan propiedades extra para no
 * arrastrar datos que la base no guarda. La descripción usa el esquema cerrado
 * de ProseMirror: nunca se acepta HTML ni JSON arbitrario.
 */
import { z } from 'zod';

import {
  ENTITY_ALIASES_MAX,
  ENTITY_ALIAS_MAX_LENGTH,
  ENTITY_CUSTOM_FIELDS_MAX,
  ENTITY_CUSTOM_FIELD_LABEL_MAX_LENGTH,
  ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH,
  ENTITY_CUSTOM_SECTIONS_MAX,
  ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH,
  ENTITY_DESCRIPTION_TEXT_MAX_LENGTH,
  ENTITY_GALLERY_MAX,
  ENTITY_LIST_LIMIT_MAX,
  ENTITY_NAME_MAX_LENGTH,
  ENTITY_SEARCH_MAX_LENGTH,
  ENTITY_STATUSES,
  ENTITY_SUMMARY_MAX_LENGTH,
  ENTITY_TAGS_MAX,
  ENTITY_TAG_NAME_MAX_LENGTH,
  normalizeEntityCustomFieldLabel,
  normalizeEntityCustomFieldValue,
  normalizeEntityCustomSectionTitle,
} from '../../../shared/contracts/entities';
import { entityDescriptionDocumentSchema } from '../../../shared/entities/description';
import { UUID_V7_PATTERN } from '../../db/ids';
import { ENTITY_TYPE_COLORS } from '../../../shared/contracts/entity-types';

const entityIdSchema = z.string().regex(UUID_V7_PATTERN);
const worldIdSchema = z.string().regex(UUID_V7_PATTERN);

const entityNameSchema = z.string().trim().min(1).max(ENTITY_NAME_MAX_LENGTH);
const entityAliasesSchema = z
  .array(z.string().max(ENTITY_ALIAS_MAX_LENGTH))
  .max(ENTITY_ALIASES_MAX)
  .optional();
const entitySummarySchema = z
  .string()
  .max(ENTITY_SUMMARY_MAX_LENGTH)
  .nullable()
  .optional();
const entityDescriptionSchema = z
  .union([entityDescriptionDocumentSchema, z.null()])
  .optional();
const entityAttributesSchema = z
  .record(
    z.string().min(1).max(40),
    z.union([
      z.string().max(ENTITY_DESCRIPTION_TEXT_MAX_LENGTH),
      z.number().finite(),
    ]),
  )
  .refine((values) => Object.keys(values).length <= 60, {
    message: 'Demasiados atributos.',
  })
  .optional();
const entityAssetIdSchema = z
  .string()
  .regex(UUID_V7_PATTERN)
  .nullable()
  .optional();
const entityGallerySchema = z
  .array(z.string().regex(UUID_V7_PATTERN))
  .max(ENTITY_GALLERY_MAX)
  .optional();
const entityTagIdsSchema = z
  .array(z.string().regex(UUID_V7_PATTERN))
  .max(ENTITY_TAGS_MAX)
  .optional();
const entityStatusSchema = z.enum(ENTITY_STATUSES).optional();
const entityTagColorSchema = z.enum(ENTITY_TYPE_COLORS);
const entitySearchSchema = z
  .string()
  .trim()
  .max(ENTITY_SEARCH_MAX_LENGTH)
  .optional();

/**
 * Sección propia de una ficha.
 *
 * Reutiliza el esquema cerrado de la descripción para el documento y los
 * normalizadores compartidos para el título, de modo que el servicio reciba
 * exactamente lo que ya persiste.
 */
const entityCustomSectionSchema = z.strictObject({
  id: z.string().trim().min(1),
  title: z
    .string()
    .transform(normalizeEntityCustomSectionTitle)
    .pipe(z.string().min(1).max(ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH)),
  document: entityDescriptionDocumentSchema,
});

/** Campo propio de una ficha; el valor normalizado puede ser multilínea. */
const entityCustomFieldSchema = z.strictObject({
  id: z.string().trim().min(1),
  label: z
    .string()
    .transform(normalizeEntityCustomFieldLabel)
    .pipe(z.string().min(1).max(ENTITY_CUSTOM_FIELD_LABEL_MAX_LENGTH)),
  value: z
    .string()
    .transform(normalizeEntityCustomFieldValue)
    .pipe(z.string().max(ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH)),
});

/**
 * Lista de secciones propias de `entities:update`.
 *
 * Ausente conserva las guardadas y un array vacío las borra. Los IDs se
 * comparan ya normalizados para que dos entradas no colisionen tras el recorte.
 */
const entityCustomSectionsSchema = z
  .array(entityCustomSectionSchema)
  .max(ENTITY_CUSTOM_SECTIONS_MAX)
  .refine(
    (sections) =>
      new Set(sections.map((section) => section.id)).size === sections.length,
    { message: 'Las secciones propias repiten identificador.' },
  )
  .optional();

/**
 * Lista de campos propios de `entities:update`; misma semántica que las
 * secciones.
 */
const entityCustomFieldsSchema = z
  .array(entityCustomFieldSchema)
  .max(ENTITY_CUSTOM_FIELDS_MAX)
  .refine(
    (fields) =>
      new Set(fields.map((field) => field.id)).size === fields.length,
    { message: 'Los campos propios repiten identificador.' },
  )
  .optional();

/** Payload de `entities:list`. */
export const entitiesListPayloadSchema = z.strictObject({
  worldId: worldIdSchema,
  filter: z
    .strictObject({
      typeId: entityIdSchema.optional(),
      tagId: entityIdSchema.optional(),
      favorite: z.boolean().optional(),
      status: z.enum(ENTITY_STATUSES).optional(),
      search: entitySearchSchema,
      limit: z.number().int().min(1).max(ENTITY_LIST_LIMIT_MAX).optional(),
    })
    .optional(),
});

/** Payload de `entities:get`. */
export const entityGetPayloadSchema = z.strictObject({
  worldId: worldIdSchema,
  id: entityIdSchema,
});

const entityEditableShape = {
  name: entityNameSchema,
  aliases: entityAliasesSchema,
  summary: entitySummarySchema,
  description: entityDescriptionSchema,
  attributes: entityAttributesSchema,
  imageAssetId: entityAssetIdSchema,
  galleryAssetIds: entityGallerySchema,
  tagIds: entityTagIdsSchema,
  status: entityStatusSchema,
} as const;

/** Payload de `entities:create`. */
export const entityCreatePayloadSchema = z.strictObject({
  worldId: worldIdSchema,
  typeId: entityIdSchema,
  ...entityEditableShape,
  isFavorite: z.boolean().optional(),
});

/**
 * Payload de `entities:update`.
 *
 * Es un reemplazo completo: todos los campos editables son obligatorios para
 * que un cliente incompleto no borre imagen, galería, etiquetas o descripción.
 */
export const entityUpdatePayloadSchema = z.strictObject({
  worldId: worldIdSchema,
  id: entityIdSchema,
  name: entityNameSchema,
  aliases: z
    .array(z.string().max(ENTITY_ALIAS_MAX_LENGTH))
    .max(ENTITY_ALIASES_MAX),
  summary: z.string().max(ENTITY_SUMMARY_MAX_LENGTH).nullable(),
  description: z.union([entityDescriptionDocumentSchema, z.null()]),
  attributes: z.record(
    z.string().min(1).max(40),
    z.union([
      z.string().max(ENTITY_DESCRIPTION_TEXT_MAX_LENGTH),
      z.number().finite(),
    ]),
  ),
  imageAssetId: z.string().regex(UUID_V7_PATTERN).nullable(),
  galleryAssetIds: z
    .array(z.string().regex(UUID_V7_PATTERN))
    .max(ENTITY_GALLERY_MAX),
  tagIds: z.array(z.string().regex(UUID_V7_PATTERN)).max(ENTITY_TAGS_MAX),
  status: z.enum(ENTITY_STATUSES),
  customSections: entityCustomSectionsSchema,
  customFields: entityCustomFieldsSchema,
});

/** Payload de `entities:duplicate`; sin nombre se usa «Copia de …». */
export const entityDuplicatePayloadSchema = z.strictObject({
  worldId: worldIdSchema,
  id: entityIdSchema,
  name: entityNameSchema.optional(),
});

/** Payload de `entities:setFavorite`. */
export const entitySetFavoritePayloadSchema = z.strictObject({
  worldId: worldIdSchema,
  id: entityIdSchema,
  favorite: z.boolean(),
});

/** Payload de `entities:remove`. */
export const entityRemovePayloadSchema = z.strictObject({
  worldId: worldIdSchema,
  id: entityIdSchema,
});

/** Payload de `tags:list`. */
export const tagsListPayloadSchema = z.strictObject({
  worldId: worldIdSchema,
});

/** Payload de `tags:create`. */
export const tagCreatePayloadSchema = z.strictObject({
  worldId: worldIdSchema,
  name: z.string().trim().min(1).max(ENTITY_TAG_NAME_MAX_LENGTH),
  color: entityTagColorSchema,
});

export type EntitiesListPayload = z.infer<typeof entitiesListPayloadSchema>;
export type EntityGetPayload = z.infer<typeof entityGetPayloadSchema>;
export type EntityCreatePayload = z.infer<typeof entityCreatePayloadSchema>;
export type EntityUpdatePayload = z.infer<typeof entityUpdatePayloadSchema>;
export type EntityDuplicatePayload = z.infer<
  typeof entityDuplicatePayloadSchema
>;
export type EntitySetFavoritePayload = z.infer<
  typeof entitySetFavoritePayloadSchema
>;
export type EntityRemovePayload = z.infer<typeof entityRemovePayloadSchema>;
export type TagsListPayload = z.infer<typeof tagsListPayloadSchema>;
export type TagCreatePayload = z.infer<typeof tagCreatePayloadSchema>;
