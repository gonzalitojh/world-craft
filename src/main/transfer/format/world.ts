/**
 * Contenido del mundo (`world.json`) del formato v3 y v4.
 *
 * La lectura acepta v1 (descripción en texto plano) y v2 (ProseMirror sin
 * mapas) y las normaliza a v3. Un mundo v3 solo admite documentos de mapa v3;
 * un mundo v4 admite documentos v3 y v4, y conserva el v4 sin migrarlo. Solo
 * viaja contenido vivo e implementado: mundo, tipos personalizados, etiquetas,
 * fichas vivas con sus versiones y galería, relaciones entre fichas vivas,
 * mapas vivos con su miniatura y assets referenciados. La papelera,
 * `activity_log`, la búsqueda FTS y las preferencias no se exportan.
 *
 * Zod valida la forma y los límites globales. Las referencias que pueden estar
 * rotas en un paquete manipulado (enlaces internos, campos `reference`,
 * galería, portada, miniaturas, relaciones o tipos ausentes) se sanean en
 * `plan.ts` con avisos; los IDs repetidos, slugs repetidos y recuentos
 * incoherentes invalidan el paquete.
 */
import { z } from 'zod';

import {
  ENTITY_ALIASES_MAX,
  ENTITY_ALIAS_MAX_LENGTH,
  ENTITY_GALLERY_MAX,
  ENTITY_NAME_MAX_LENGTH,
  ENTITY_SLUG_MAX_LENGTH,
  ENTITY_SLUG_PATTERN,
  ENTITY_STATUSES,
  ENTITY_SUMMARY_MAX_LENGTH,
  ENTITY_TAGS_MAX,
  ENTITY_TAG_NAME_MAX_LENGTH,
} from '../../../shared/contracts/entities';
import {
  ENTITY_FIELD_KEY_MAX_LENGTH,
  ENTITY_TEXT_MAX_LENGTH,
  ENTITY_TYPE_COLORS,
  ENTITY_TYPE_FIELDS_MAX,
  ENTITY_TYPE_KEY_MAX_LENGTH,
  ENTITY_TYPE_KEY_PATTERN,
  ENTITY_TYPE_TRANSFER_VERSION,
} from '../../../shared/contracts/entity-types';
import {
  RELATION_LABEL_MAX_LENGTH,
  RELATION_METADATA_JSON_MAX_LENGTH,
  RELATION_METADATA_KEY_MAX_LENGTH,
  RELATION_METADATA_MAX_KEYS,
  RELATION_METADATA_VALUE_MAX_LENGTH,
  RELATION_NOTES_MAX_LENGTH,
  RELATION_STRENGTH_MAX,
  RELATION_STRENGTH_MIN,
  RELATION_TYPE_KEY_MAX_LENGTH,
  RELATION_TYPE_KEY_PATTERN,
  RELATION_TYPE_NAME_MAX_LENGTH,
  RELATION_TYPE_TRANSFER_VERSION,
} from '../../../shared/contracts/relations';
import {
  TRANSFER_FORMAT,
  TRANSFER_FORMAT_VERSION_V3,
  TRANSFER_FORMAT_VERSION_V4,
  TRANSFER_MAX_ASSETS,
  TRANSFER_MAX_ENTITIES,
  TRANSFER_MAX_ENTITY_TYPES,
  TRANSFER_MAX_MAPS,
  TRANSFER_MAX_RELATIONS,
  TRANSFER_MAX_RELATION_TYPES,
  TRANSFER_MAX_TAGS,
  TRANSFER_MAX_VERSIONS,
  TRANSFER_WORLD_JSON_MAX_BYTES,
  type TransferCounts,
} from '../../../shared/contracts/transfer';
import {
  MAP_DESCRIPTION_MAX_LENGTH,
  MAP_NAME_MAX_LENGTH,
  MAP_TIMESTAMP_MAX,
} from '../../../shared/contracts/maps';
import { mapBoundsSchema } from '../../../shared/maps/bounds';
import {
  parseMapDocument,
  validateMapDocument,
} from '../../../shared/maps/document';
import {
  parseAnyMapDocument,
  validateAnyMapDocument,
} from '../../../shared/maps/document-dispatch';
import { parseMapStyle } from '../../../shared/maps/style';
import {
  WORLD_DESCRIPTION_TEXT_MAX_LENGTH,
  WORLD_GENRES_MAX,
  WORLD_GENRE_MAX_LENGTH,
  WORLD_LANGUAGES,
  WORLD_NAME_MAX_LENGTH,
  WORLD_SLUG_MAX_LENGTH,
  WORLD_SLUG_PATTERN,
  WORLD_SUMMARY_MAX_LENGTH,
} from '../../../shared/contracts/worlds';
import {
  entityDescriptionDocumentSchema,
  plainTextToRichTextDocument,
} from '../../../shared/entities/description';
import { validateWorldDescription } from '../../../shared/worlds/description';
import { isSystemEntityTypeKey } from '../../../shared/entity-types/catalog';
import { entityTypeTransferEntrySchema } from '../../entity-types/transfer';
import { isSystemRelationTypeKey } from '../../../shared/relations/catalog';
import { UUID_V7_PATTERN } from '../../db/ids';
import { TransferError } from '../errors';
import type { TransferManifest } from './manifest';
import { buildTransferAssetPath } from './paths';
import { assertSupportedTransferFormat } from './version';

const uuidSchema = z.string().regex(UUID_V7_PATTERN);

const attributeValueSchema = z.union([
  z.string().max(ENTITY_TEXT_MAX_LENGTH),
  z.number().finite(),
]);

const attributesSchema = z
  .record(
    z
      .string()
      .min(1)
      .max(ENTITY_FIELD_KEY_MAX_LENGTH)
      .regex(ENTITY_TYPE_KEY_PATTERN),
    attributeValueSchema,
  )
  .refine(
    (value) => Object.keys(value).length <= ENTITY_TYPE_FIELDS_MAX,
    'La ficha tiene demasiados atributos.',
  );

const galleryItemSchema = z
  .strictObject({
    assetId: uuidSchema,
  })
  .strict();

const versionSchema = z
  .strictObject({
    description: entityDescriptionDocumentSchema.nullable(),
    label: z.string().trim().min(1).max(120).nullable(),
    /** Se sanea a `auto` si no es un origen conocido. */
    origin: z.string().min(1).max(20),
    createdAt: z.number().int().min(0),
  })
  .strict();

const entitySchema = z
  .strictObject({
    id: uuidSchema,
    typeKey: z
      .string()
      .min(1)
      .max(ENTITY_TYPE_KEY_MAX_LENGTH)
      .regex(ENTITY_TYPE_KEY_PATTERN),
    name: z.string().trim().min(1).max(ENTITY_NAME_MAX_LENGTH),
    slug: z
      .string()
      .min(1)
      .max(ENTITY_SLUG_MAX_LENGTH)
      .regex(ENTITY_SLUG_PATTERN),
    aliases: z
      .array(z.string().trim().min(1).max(ENTITY_ALIAS_MAX_LENGTH))
      .max(ENTITY_ALIASES_MAX),
    summary: z.string().max(ENTITY_SUMMARY_MAX_LENGTH).nullable(),
    description: entityDescriptionDocumentSchema.nullable(),
    attributes: attributesSchema,
    status: z.enum(ENTITY_STATUSES),
    isFavorite: z.boolean(),
    imageAssetId: uuidSchema.nullable(),
    gallery: z
      .array(galleryItemSchema)
      .max(ENTITY_GALLERY_MAX)
      .refine(
        (items) =>
          new Set(items.map((item) => item.assetId)).size === items.length,
        'La galería no puede repetir un asset.',
      ),
    tagNames: z
      .array(z.string().trim().min(1).max(ENTITY_TAG_NAME_MAX_LENGTH))
      .max(ENTITY_TAGS_MAX)
      .refine(
        (names) => new Set(names).size === names.length,
        'La ficha no puede repetir una etiqueta.',
      ),
    createdAt: z.number().int().min(0),
    updatedAt: z.number().int().min(0),
    versions: z.array(versionSchema).max(TRANSFER_MAX_VERSIONS),
  })
  .strict();

const relationSchema = z
  .strictObject({
    sourceId: uuidSchema,
    targetId: uuidSchema,
    typeKey: z
      .string()
      .min(1)
      .max(RELATION_TYPE_KEY_MAX_LENGTH)
      .regex(RELATION_TYPE_KEY_PATTERN),
    label: z.string().trim().min(1).max(RELATION_LABEL_MAX_LENGTH).nullable(),
    inverseLabel: z
      .string()
      .trim()
      .min(1)
      .max(RELATION_LABEL_MAX_LENGTH)
      .nullable(),
    notes: z.string().max(RELATION_NOTES_MAX_LENGTH).nullable(),
    strength: z
      .number()
      .int()
      .min(RELATION_STRENGTH_MIN)
      .max(RELATION_STRENGTH_MAX),
    metadata: z
      .record(
        z.string().min(1).max(RELATION_METADATA_KEY_MAX_LENGTH),
        z.union([
          z.string().max(RELATION_METADATA_VALUE_MAX_LENGTH),
          z.number().finite(),
          z.boolean(),
        ]),
      )
      .refine(
        (value) => Object.keys(value).length <= RELATION_METADATA_MAX_KEYS,
        'La relación tiene demasiados metadatos.',
      )
      .refine(
        (value) =>
          JSON.stringify(value).length <= RELATION_METADATA_JSON_MAX_LENGTH,
        'Los metadatos de la relación son demasiado grandes.',
      ),
    createdAt: z.number().int().min(0),
    updatedAt: z.number().int().min(0),
  })
  .strict();

const tagSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(ENTITY_TAG_NAME_MAX_LENGTH),
    color: z.enum(ENTITY_TYPE_COLORS),
    createdAt: z.number().int().min(0),
  })
  .strict();

const assetSchema = z
  .strictObject({
    id: uuidSchema,
    /** En v3 distingue imágenes de fichas y miniaturas de mapas. */
    kind: z.enum(['image', 'map']),
    alt: z.string().max(500).nullable(),
    width: z.number().int().min(1).nullable(),
    height: z.number().int().min(1).nullable(),
    createdAt: z.number().int().min(0),
  })
  .strict();

function isMapDocumentSizeError(code: string): boolean {
  return (
    code === 'MAP_DOCUMENT_TOO_LARGE' || code === 'MAP_DOCUMENT_V4_TOO_LARGE'
  );
}

/**
 * Documento de mapa v3 de un paquete v3.
 *
 * Las versiones 1, 2 y 3 se leen con `parseMapDocument` y se normalizan a v3;
 * una versión 4 o superior no se puede interpretar y el paquete se rechaza.
 */
const mapDocumentTransferSchema = z.unknown().transform((value, context) => {
  const result = parseMapDocument(value);

  if (!result.ok) {
    // Un documento desmedido es un límite de transferencia, no contenido
    // inválido: se distingue igual que en `assertMapDocuments`.
    if (isMapDocumentSizeError(result.error.code)) {
      throw new TransferError('TRANSFER_LIMIT_EXCEEDED', {
        cause: result.error,
      });
    }

    context.addIssue({
      code: 'custom',
      message: 'El documento del mapa no es válido.',
    });

    return z.NEVER;
  }

  return result.document;
});

/**
 * Documento de mapa v3 o v4 de un paquete v4.
 *
 * `parseAnyMapDocument` acepta v1, v2 y v3 con el validador v3 (migra los dos
 * primeros) y v4 con el validador v4, sin migrarlo. Una versión futura invalida
 * el paquete y un documento desmedido es un límite de transferencia.
 */
const mapDocumentAnyTransferSchema = z.unknown().transform((value, context) => {
  const result = parseAnyMapDocument(value);

  if (!result.ok) {
    if (isMapDocumentSizeError(result.error.code)) {
      throw new TransferError('TRANSFER_LIMIT_EXCEEDED', {
        cause: result.error,
      });
    }

    context.addIssue({
      code: 'custom',
      message: 'El documento del mapa no es válido.',
    });

    return z.NEVER;
  }

  return result.document;
});

/** Estilo de mapa aceptado en un paquete; se normaliza a v3. */
const mapStyleTransferSchema = z.unknown().transform((value, context) => {
  const result = parseMapStyle(value);

  if (!result.ok) {
    context.addIssue({
      code: 'custom',
      message: 'El estilo del mapa no es válido.',
    });

    return z.NEVER;
  }

  return result.style;
});

const mapFieldsShape = {
  id: uuidSchema,
  name: z.string().trim().min(1).max(MAP_NAME_MAX_LENGTH),
  description: z.string().max(MAP_DESCRIPTION_MAX_LENGTH).nullable(),
  style: mapStyleTransferSchema,
  bounds: mapBoundsSchema.nullable(),
  revision: z.number().int().min(1),
  featureCount: z.number().int().min(0),
  thumbnailAssetId: uuidSchema.nullable(),
  createdAt: z.number().int().min(0).max(MAP_TIMESTAMP_MAX),
  updatedAt: z.number().int().min(0).max(MAP_TIMESTAMP_MAX),
};

/** Mapa de un paquete v3: solo admite documentos v3. */
const mapV3Schema = z
  .strictObject({
    ...mapFieldsShape,
    document: mapDocumentTransferSchema,
  })
  .strict();

/**
 * Mapa de un paquete v4: admite documentos v3 y v4.
 *
 * Un documento v4 es raster y no tiene encuadre geográfico: sus bounds deben
 * ser `null`, igual que impone el servicio de mapas. Un documento v3 dentro de
 * un paquete v4 conserva sus bounds como hasta ahora.
 */
const mapV4Schema = z
  .strictObject({
    ...mapFieldsShape,
    document: mapDocumentAnyTransferSchema,
  })
  .strict()
  .superRefine((map, context) => {
    if (map.document.version === 4 && map.bounds !== null) {
      context.addIssue({
        code: 'custom',
        message: 'Un mapa v4 no admite bounds geográficos.',
        path: ['bounds'],
      });
    }
  });

const relationTypeEntrySchema = z
  .strictObject({
    key: z
      .string()
      .min(1)
      .max(RELATION_TYPE_KEY_MAX_LENGTH)
      .regex(RELATION_TYPE_KEY_PATTERN)
      .refine((key) => !isSystemRelationTypeKey(key), {
        message: 'La clave pertenece a un tipo del sistema.',
      }),
    name: z.string().trim().min(1).max(RELATION_TYPE_NAME_MAX_LENGTH),
    inverseName: z.string().trim().min(1).max(RELATION_TYPE_NAME_MAX_LENGTH),
    color: z.enum(ENTITY_TYPE_COLORS),
  })
  .strict();

const entityTypesSchema = z
  .strictObject({
    version: z.literal(ENTITY_TYPE_TRANSFER_VERSION),
    types: z
      .array(entityTypeTransferEntrySchema)
      .max(TRANSFER_MAX_ENTITY_TYPES)
      .refine(
        (types) => new Set(types.map((type) => type.key)).size === types.length,
        'Los tipos no pueden repetir su clave.',
      ),
  })
  .strict();

const relationTypesSchema = z
  .strictObject({
    version: z.literal(RELATION_TYPE_TRANSFER_VERSION),
    types: z
      .array(relationTypeEntrySchema)
      .max(TRANSFER_MAX_RELATION_TYPES)
      .refine(
        (types) => new Set(types.map((type) => type.key)).size === types.length,
        'Los tipos no pueden repetir su clave.',
      ),
  })
  .strict();

const worldFieldsShape = {
  name: z.string().trim().min(1).max(WORLD_NAME_MAX_LENGTH),
  slug: z.string().min(1).max(WORLD_SLUG_MAX_LENGTH).regex(WORLD_SLUG_PATTERN),
  summary: z.string().max(WORLD_SUMMARY_MAX_LENGTH).nullable(),
  genres: z
    .array(z.string().trim().min(1).max(WORLD_GENRE_MAX_LENGTH))
    .max(WORLD_GENRES_MAX),
  language: z.enum(WORLD_LANGUAGES),
  createdAt: z.number().int().min(0),
  updatedAt: z.number().int().min(0),
};

const worldTransferShape = {
  format: z.literal(TRANSFER_FORMAT),
  entityTypes: entityTypesSchema,
  relationTypes: relationTypesSchema,
  tags: z.array(tagSchema).max(TRANSFER_MAX_TAGS),
  assets: z.array(assetSchema).max(TRANSFER_MAX_ASSETS),
  entities: z.array(entitySchema).max(TRANSFER_MAX_ENTITIES),
  relations: z.array(relationSchema).max(TRANSFER_MAX_RELATIONS),
  coverAssetId: uuidSchema.nullable(),
};

/** Formato 1: la descripción del mundo era texto plano y no había mapas. */
const worldV1TransferSchema = z
  .strictObject({
    ...worldTransferShape,
    assets: z
      .array(
        assetSchema.omit({ kind: true }).extend({
          kind: z.literal('image').default('image'),
        }),
      )
      .max(TRANSFER_MAX_ASSETS),
    formatVersion: z.literal(1),
    world: z
      .strictObject({
        ...worldFieldsShape,
        description: z
          .string()
          .max(WORLD_DESCRIPTION_TEXT_MAX_LENGTH)
          .nullable(),
      })
      .strict(),
  })
  .strict()
  .superRefine(refineWorldPayload);

/** Formato 2: descripción en ProseMirror, todavía sin mapas. */
const worldV2TransferSchema = z
  .strictObject({
    ...worldTransferShape,
    assets: z
      .array(
        assetSchema.omit({ kind: true }).extend({
          kind: z.literal('image').default('image'),
        }),
      )
      .max(TRANSFER_MAX_ASSETS),
    formatVersion: z.literal(2),
    world: z
      .strictObject({
        ...worldFieldsShape,
        description: entityDescriptionDocumentSchema.nullable(),
      })
      .strict(),
  })
  .strict()
  .superRefine(refineWorldPayload);

/** Formato 3: mapas con documento v3, estilo, bounds y miniatura. */
const worldV3TransferSchema = z
  .strictObject({
    ...worldTransferShape,
    formatVersion: z.literal(TRANSFER_FORMAT_VERSION_V3),
    world: z
      .strictObject({
        ...worldFieldsShape,
        description: entityDescriptionDocumentSchema.nullable(),
      })
      .strict(),
    maps: z
      .array(mapV3Schema)
      .max(TRANSFER_MAX_MAPS)
      .superRefine((maps, context) => refineMapCollection(maps, context)),
  })
  .strict()
  .superRefine((payload, context) => {
    refineWorldPayload(payload, context);
    refineMapThumbnails(payload, context);
  });

/** Formato 4: como v3, pero los mapas pueden ser documentos v3 o v4. */
const worldV4TransferSchema = z
  .strictObject({
    ...worldTransferShape,
    formatVersion: z.literal(TRANSFER_FORMAT_VERSION_V4),
    world: z
      .strictObject({
        ...worldFieldsShape,
        description: entityDescriptionDocumentSchema.nullable(),
      })
      .strict(),
    maps: z
      .array(mapV4Schema)
      .max(TRANSFER_MAX_MAPS)
      .superRefine((maps, context) => refineMapCollection(maps, context)),
  })
  .strict()
  .superRefine((payload, context) => {
    refineWorldPayload(payload, context);
    refineMapThumbnails(payload, context);
  });

export type WorldTransferV1 = z.infer<typeof worldV1TransferSchema>;
export type WorldTransferV2 = z.infer<typeof worldV2TransferSchema>;
export type WorldTransferV3 = z.infer<typeof worldV3TransferSchema>;
export type WorldTransferV4 = z.infer<typeof worldV4TransferSchema>;
export type WorldTransfer = WorldTransferV3 | WorldTransferV4;

interface WorldPayloadShape {
  readonly entities: readonly {
    readonly id: string;
    readonly slug: string;
    readonly versions: readonly unknown[];
  }[];
  readonly tags: readonly { readonly name: string }[];
  readonly assets: readonly { readonly id: string }[];
  readonly entityTypes: {
    readonly types: readonly { readonly key: string }[];
  };
}

interface RefinementContext {
  addIssue(issue: {
    code: 'custom';
    message: string;
    path?: (string | number)[];
  }): void;
}

function refineWorldPayload(
  payload: WorldPayloadShape,
  context: RefinementContext,
): void {
  const entityIds = new Set<string>();
  const entitySlugs = new Set<string>();
  const tagNames = new Set<string>();
  const assetIds = new Set<string>();
  let versionCount = 0;

  for (const entity of payload.entities) {
    if (entityIds.has(entity.id)) {
      context.addIssue({
        code: 'custom',
        message: 'El mundo repite el identificador de una ficha.',
        path: ['entities'],
      });
    }

    entityIds.add(entity.id);

    if (entitySlugs.has(entity.slug)) {
      context.addIssue({
        code: 'custom',
        message: 'El mundo repite el slug de una ficha.',
        path: ['entities'],
      });
    }

    entitySlugs.add(entity.slug);
    versionCount += entity.versions.length;
  }

  for (const tag of payload.tags) {
    if (tagNames.has(tag.name)) {
      context.addIssue({
        code: 'custom',
        message: 'El mundo repite una etiqueta.',
        path: ['tags'],
      });
    }

    tagNames.add(tag.name);
  }

  for (const asset of payload.assets) {
    if (assetIds.has(asset.id)) {
      context.addIssue({
        code: 'custom',
        message: 'El mundo repite un asset.',
        path: ['assets'],
      });
    }

    assetIds.add(asset.id);
  }

  // Los tipos del sistema se resuelven por clave en la importación. Una
  // entidad con un tipo desconocido se descarta con aviso en `plan.ts`, no
  // aquí, porque el paquete sigue siendo estructuralmente válido.
  for (const type of payload.entityTypes.types) {
    if (isSystemEntityTypeKey(type.key)) {
      context.addIssue({
        code: 'custom',
        message: 'Un tipo personalizado no puede usar una clave del sistema.',
        path: ['entityTypes'],
      });
    }
  }

  if (versionCount > TRANSFER_MAX_VERSIONS) {
    context.addIssue({
      code: 'custom',
      message: 'El mundo supera el número máximo de versiones.',
      path: ['entities'],
    });
  }
}

/** Exige identificadores y nombres de mapa únicos dentro del mundo. */
function refineMapCollection(
  maps: readonly {
    readonly id: string;
    readonly name: string;
  }[],
  context: RefinementContext,
): void {
  if (new Set(maps.map((map) => map.id)).size !== maps.length) {
    context.addIssue({
      code: 'custom',
      message: 'El mundo repite el identificador de un mapa.',
      path: ['maps'],
    });
  }

  if (new Set(maps.map((map) => map.name)).size !== maps.length) {
    context.addIssue({
      code: 'custom',
      message: 'El mundo repite el nombre de un mapa.',
      path: ['maps'],
    });
  }
}

interface MapThumbnailPayload {
  readonly assets: readonly {
    readonly id: string;
    readonly kind: 'image' | 'map';
  }[];
  readonly maps: readonly {
    readonly thumbnailAssetId: string | null;
  }[];
}

/**
 * Una miniatura de mapa solo puede apuntar a un asset `kind:'map'` del paquete.
 *
 * Un asset ausente se sanea en el plan con aviso, como el resto de referencias
 * rotas; un asset presente con otro tipo es un paquete incoherente.
 */
function refineMapThumbnails(
  payload: MapThumbnailPayload,
  context: RefinementContext,
): void {
  const kindsById = new Map(
    payload.assets.map((asset) => [asset.id, asset.kind]),
  );

  for (const [index, map] of payload.maps.entries()) {
    if (map.thumbnailAssetId === null) {
      continue;
    }

    const kind = kindsById.get(map.thumbnailAssetId);

    if (kind !== undefined && kind !== 'map') {
      context.addIssue({
        code: 'custom',
        message: 'La miniatura de un mapa debe ser un asset de tipo mapa.',
        path: ['maps', index, 'thumbnailAssetId'],
      });
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Convierte el paquete v1 a la forma normalizada v3. */
function normalizeWorldV1(payload: WorldTransferV1): WorldTransfer {
  const document =
    payload.world.description === null
      ? null
      : plainTextToRichTextDocument(payload.world.description);
  const validated = validateWorldDescription(document);

  if (!validated.ok) {
    throw new TransferError('TRANSFER_WORLD_INVALID');
  }

  return {
    ...payload,
    assets: payload.assets.map((asset) => ({
      ...asset,
      kind: 'image' as const,
    })),
    formatVersion: 3,
    maps: [],
    world: {
      ...payload.world,
      description: validated.document,
    },
  };
}

/** Convierte el paquete v2 (sin mapas) a la forma normalizada v3. */
function normalizeWorldV2(payload: WorldTransferV2): WorldTransfer {
  return {
    ...payload,
    assets: payload.assets.map((asset) => ({
      ...asset,
      kind: 'image' as const,
    })),
    formatVersion: 3,
    maps: [],
  };
}

function parseWorldValue(value: unknown): WorldTransfer {
  assertSupportedTransferFormat(value);

  if (isRecord(value) && value.formatVersion === 1) {
    const parsedV1 = worldV1TransferSchema.safeParse(value);

    if (!parsedV1.success) {
      throw new TransferError('TRANSFER_WORLD_INVALID', {
        cause: parsedV1.error,
      });
    }

    return normalizeWorldV1(parsedV1.data);
  }

  if (isRecord(value) && value.formatVersion === 2) {
    const parsedV2 = worldV2TransferSchema.safeParse(value);

    if (!parsedV2.success) {
      throw new TransferError('TRANSFER_WORLD_INVALID', {
        cause: parsedV2.error,
      });
    }

    return normalizeWorldV2(parsedV2.data);
  }

  if (isRecord(value) && value.formatVersion === TRANSFER_FORMAT_VERSION_V4) {
    const parsedV4 = worldV4TransferSchema.safeParse(value);

    if (!parsedV4.success) {
      throw new TransferError('TRANSFER_WORLD_INVALID', {
        cause: parsedV4.error,
      });
    }

    assertMapDocuments(parsedV4.data.maps, TRANSFER_FORMAT_VERSION_V4);

    return parsedV4.data;
  }

  const parsed = worldV3TransferSchema.safeParse(value);

  if (!parsed.success) {
    throw new TransferError('TRANSFER_WORLD_INVALID', { cause: parsed.error });
  }

  assertMapDocuments(parsed.data.maps, TRANSFER_FORMAT_VERSION_V3);

  return parsed.data;
}

/**
 * Valida el documento completo de cada mapa, incluido el tamaño serializado.
 *
 * El transform ya normaliza y mide el documento, pero se repite la validación
 * con el validador de la versión para no depender de que no se relaje. Un
 * exceso de tamaño es un límite de transferencia; el resto, contenido inválido.
 */
function assertMapDocuments(
  maps: readonly { readonly document: unknown }[],
  formatVersion:
    typeof TRANSFER_FORMAT_VERSION_V3 | typeof TRANSFER_FORMAT_VERSION_V4,
): void {
  for (const map of maps) {
    const result =
      formatVersion === TRANSFER_FORMAT_VERSION_V4
        ? validateAnyMapDocument(map.document)
        : validateMapDocument(map.document);

    if (!result.ok) {
      throw new TransferError(
        isMapDocumentSizeError(result.error.code)
          ? 'TRANSFER_LIMIT_EXCEEDED'
          : 'TRANSFER_WORLD_INVALID',
        { cause: result.error },
      );
    }
  }
}

/** Lee y valida `world.json` desde texto. */
export function parseWorldTransferJson(text: string): WorldTransfer {
  if (Buffer.byteLength(text, 'utf8') > TRANSFER_WORLD_JSON_MAX_BYTES) {
    throw new TransferError('TRANSFER_LIMIT_EXCEEDED');
  }

  let value: unknown;

  try {
    value = JSON.parse(text) as unknown;
  } catch {
    throw new TransferError('TRANSFER_WORLD_INVALID');
  }

  assertSupportedTransferFormat(value);

  return parseWorldValue(value);
}

/** Valida un `world.json` ya deserializado. */
export function parseWorldTransfer(value: unknown): WorldTransfer {
  return parseWorldValue(value);
}

/**
 * Serializa `world.json` según la versión del paquete.
 *
 * v3 conserva el formato legible histórico. v4 se escribe compacto para que el
 * límite de 8 MiB por documento y el tamaño del paquete midan la misma forma.
 */
export function serializeWorldTransfer(world: WorldTransfer): string {
  return world.formatVersion === TRANSFER_FORMAT_VERSION_V4
    ? JSON.stringify(world)
    : `${JSON.stringify(world, null, 2)}\n`;
}

/** Cuenta el contenido de un `world.json` ya validado. */
export function countWorldTransfer(world: WorldTransfer): TransferCounts {
  return {
    entities: world.entities.length,
    entityTypes: world.entityTypes.types.length,
    relationTypes: world.relationTypes.types.length,
    tags: world.tags.length,
    relations: world.relations.length,
    versions: world.entities.reduce(
      (total, entity) => total + entity.versions.length,
      0,
    ),
    assets: world.assets.length,
    maps: world.maps.length,
  };
}

/** Comprueba que el manifiesto y `world.json` describen el mismo mundo. */
export function verifyWorldAgainstManifest(
  world: WorldTransfer,
  manifest: TransferManifest,
): void {
  const counts = countWorldTransfer(world);
  // Un manifiesto 1 o 2 se normaliza a la forma v3; 3 y 4 exigen su versión.
  const expectedWorldVersion =
    manifest.formatVersion === TRANSFER_FORMAT_VERSION_V4
      ? TRANSFER_FORMAT_VERSION_V4
      : TRANSFER_FORMAT_VERSION_V3;

  if (
    world.formatVersion !== expectedWorldVersion ||
    world.world.name !== manifest.world.name ||
    world.world.slug !== manifest.world.slug ||
    counts.entities !== manifest.counts.entities ||
    counts.entityTypes !== manifest.counts.entityTypes ||
    counts.relationTypes !== manifest.counts.relationTypes ||
    counts.tags !== manifest.counts.tags ||
    counts.relations !== manifest.counts.relations ||
    counts.versions !== manifest.counts.versions ||
    counts.assets !== manifest.counts.assets ||
    counts.maps !== manifest.counts.maps
  ) {
    throw new TransferError('TRANSFER_MANIFEST_INVALID');
  }

  for (const asset of world.assets) {
    const path = buildTransferAssetPath(asset.id);

    if (!manifest.files.some((file) => file.path === path)) {
      throw new TransferError('TRANSFER_MANIFEST_INVALID');
    }
  }
}
