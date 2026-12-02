/**
 * Despacho de versiones del documento de mapa.
 *
 * Módulo puro (solo Zod): no importa Electron, Node ni el DOM. Une la API v3
 * (`parseMapDocument`, que migra v1 y v2) con la API v4
 * (`parseMapDocumentV4`) para que el contrato, el preload y el IPC puedan
 * admitir ambas versiones sin duplicar reglas.
 *
 * Reglas:
 * - `parseAnyMapDocument` lee v1, v2 y v3 con el validador v3 (migra a v3) y
 *   v4 con el validador v4 (sin migrar). v5 o superior devuelve
 *   `MAP_DOCUMENT_UNSUPPORTED_VERSION`; una versión desconocida,
 *   `MAP_DOCUMENT_INVALID`.
 * - `validateAnyMapDocument` es la puerta de escritura: solo v3 y v4. v1, v2,
 *   v5 o superior devuelven `MAP_DOCUMENT_UNSUPPORTED_VERSION`; una versión
 *   desconocida, `MAP_DOCUMENT_INVALID`.
 * - El JSON de entrada se acota a 64 MiB (`maxInputBytes` de v4) antes de
 *   parsear; después, el validador de cada versión aplica su propio techo de
 *   8 MiB. Un JSON roto devuelve `MAP_DOCUMENT_INVALID_JSON`.
 * - Los errores de v4 conservan su `path`; el resto se emite sin `path`. Nunca
 *   se materializa `path: undefined`.
 *
 * No se inventan códigos de error: la unión usa los códigos ya publicados por
 * `document.ts` y `document-v4.ts`.
 */
import { z } from 'zod';

import {
  byteLength,
  mapDocumentSchema,
  parseMapDocument,
  serializeMapDocument,
  serializeMapDocumentCompact,
  validateMapDocument,
  type MapDocument,
  type MapDocumentErrorCode,
} from './document';
import {
  MAP_DOCUMENT_V4_LIMITS,
  MAP_DOCUMENT_V4_VERSION,
  mapDocumentV4Schema,
  parseMapDocumentV4,
  readMapDocumentVersion,
  serializeMapDocumentV4,
  serializeMapDocumentV4Compact,
  validateMapDocumentV4,
  type MapDocumentV4,
  type MapDocumentV4ErrorCode,
} from './document-v4';

/** Documento de mapa admitido por el puente de versiones. */
export type AnyMapDocument = MapDocument | MapDocumentV4;

/** Códigos estables de rechazo de cualquiera de las dos versiones. */
export type AnyMapDocumentErrorCode =
  MapDocumentErrorCode | MapDocumentV4ErrorCode;

/** Resultado tipado con la ruta opcional del campo afectado. */
export type AnyMapDocumentResult =
  | { readonly ok: true; readonly document: AnyMapDocument }
  | {
      readonly ok: false;
      readonly error: {
        readonly code: AnyMapDocumentErrorCode;
        readonly path?: string;
      };
    };

/**
 * Lee la versión numérica en bruto sin validar el resto.
 *
 * Se usa para despachar antes de Zod. Cualquier valor que no sea un entero
 * (incluido `version: '3'`) no identifica una versión y devuelve `null`.
 */
function readRawVersion(value: unknown): number | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  const version = (value as { readonly version?: unknown }).version;

  return typeof version === 'number' && Number.isInteger(version)
    ? version
    : null;
}

function failAnyMapDocument(
  code: AnyMapDocumentErrorCode,
  path?: string,
): AnyMapDocumentResult {
  return path === undefined
    ? { ok: false, error: { code } }
    : { ok: false, error: { code, path } };
}

function isKnownReadVersion(version: number | null): boolean {
  return version === 1 || version === 2 || version === 3 || version === 4;
}

/**
 * Valida y normaliza un documento ya deserializado (v1, v2, v3 o v4).
 *
 * v1, v2 y v3 se delegan al validador v3, que migra las dos primeras a v3. v4
 * se delega al validador v4 sin migrar. v5 o superior devuelve
 * `MAP_DOCUMENT_UNSUPPORTED_VERSION` y una versión desconocida,
 * `MAP_DOCUMENT_INVALID`. Nunca lanza por datos del usuario.
 */
export function parseAnyMapDocument(value: unknown): AnyMapDocumentResult {
  const version = readRawVersion(value);

  if (version === MAP_DOCUMENT_V4_VERSION) {
    return parseMapDocumentV4(value);
  }

  if (isKnownReadVersion(version)) {
    return parseMapDocument(value);
  }

  if (version !== null && version > MAP_DOCUMENT_V4_VERSION) {
    return failAnyMapDocument('MAP_DOCUMENT_UNSUPPORTED_VERSION');
  }

  return failAnyMapDocument('MAP_DOCUMENT_INVALID');
}

/**
 * Valida un documento desde JSON.
 *
 * El texto crudo se acota con el techo de entrada de 64 MiB; después se parsea
 * y se despacha por versión, de modo que el validador de cada versión aplique
 * su propio límite de 8 MiB sobre el documento normalizado.
 */
export function parseAnyMapDocumentJson(text: string): AnyMapDocumentResult {
  if (typeof text !== 'string') {
    return failAnyMapDocument('MAP_DOCUMENT_INVALID');
  }

  if (byteLength(text) > MAP_DOCUMENT_V4_LIMITS.maxInputBytes) {
    return failAnyMapDocument('MAP_DOCUMENT_TOO_LARGE');
  }

  let value: unknown;

  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return failAnyMapDocument('MAP_DOCUMENT_INVALID_JSON');
  }

  return parseAnyMapDocument(value);
}

/**
 * Valida un documento ya deserializado para **escritura**.
 *
 * Solo se admiten v3 y v4; v1 y v2 se leen y migran en `parseAnyMapDocument`,
 * pero nunca se escriben. v5 o superior y las versiones desconocidas se
 * rechazan con códigos estables.
 */
export function validateAnyMapDocument(value: unknown): AnyMapDocumentResult {
  const version = readRawVersion(value);

  if (version === MAP_DOCUMENT_V4_VERSION) {
    return validateMapDocumentV4(value);
  }

  if (version === 3) {
    return validateMapDocument(value);
  }

  if (
    version === 1 ||
    version === 2 ||
    (version !== null && version > MAP_DOCUMENT_V4_VERSION)
  ) {
    return failAnyMapDocument('MAP_DOCUMENT_UNSUPPORTED_VERSION');
  }

  return failAnyMapDocument('MAP_DOCUMENT_INVALID');
}

/** Serializa un documento con el formato estable de su versión. */
export function serializeAnyMapDocument(document: AnyMapDocument): string {
  return document.version === MAP_DOCUMENT_V4_VERSION
    ? serializeMapDocumentV4(document)
    : serializeMapDocument(document);
}

/** Serializa sin indentación con el serializador de su versión. */
export function serializeAnyMapDocumentCompact(
  document: AnyMapDocument,
): string {
  return document.version === MAP_DOCUMENT_V4_VERSION
    ? serializeMapDocumentV4Compact(document)
    : serializeMapDocumentCompact(document);
}

/**
 * Cuenta los elementos del documento según su versión.
 *
 * v3 cuenta features y v4 operaciones; es el equivalente del recuento que
 * persiste el resumen del mapa sin recorrer geometrías.
 */
export function countMapDocumentElements(document: AnyMapDocument): number {
  return document.version === MAP_DOCUMENT_V4_VERSION
    ? document.operations.length
    : document.features.length;
}

/**
 * Esquema Zod de la unión v3/v4 discriminada por `version`.
 *
 * Zod 4 conserva el `ZodObject` al aplicar `superRefine`, así que
 * `discriminatedUnion` elige una sola rama: un documento v3 no intenta validar
 * `operations` y un v4 no recorre `features`. Si una versión futura o
 * desconocida llega aquí, el esquema falla y el router la traduce a
 * `INVALID_INPUT`.
 */
export const anyMapDocumentSchema: z.ZodType<AnyMapDocument> =
  z.discriminatedUnion('version', [mapDocumentSchema, mapDocumentV4Schema]);

export { readMapDocumentVersion };
