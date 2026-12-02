/**
 * Normalización de la entrada del dominio de mapas.
 *
 * La interfaz valida para dar mensajes por campo, pero el proceso principal es
 * la frontera de confianza: repite todas las reglas antes de escribir. Los
 * límites coinciden con los `CHECK` de SQLite y con los contratos compartidos.
 */
import {
  MAP_DESCRIPTION_MAX_LENGTH,
  MAP_NAME_MAX_LENGTH,
  MAPS_PAGE_LIMIT_DEFAULT,
  MAPS_PAGE_LIMIT_MAX,
} from '../../shared/contracts/maps';
import { readMapDocumentVersion } from '../../shared/maps/document-v4';
import { MapInputError } from './errors';

/** Cursor ya normalizado del listado. */
export interface MapCursor {
  readonly updatedAt: number;
  readonly id: string;
}

/** Normaliza el nombre visible. */
export function normalizeMapName(raw: string): string {
  if (typeof raw !== 'string') {
    throw new MapInputError('MAP_NAME_INVALID');
  }

  const name = raw.trim().replace(/\s+/g, ' ');

  if (name.length === 0 || name.length > MAP_NAME_MAX_LENGTH) {
    throw new MapInputError('MAP_NAME_INVALID');
  }

  if (/[\p{Cc}]/u.test(name)) {
    throw new MapInputError('MAP_NAME_INVALID');
  }

  return name;
}

/**
 * Normaliza la descripción.
 *
 * Es texto plano: se admiten saltos de línea y tabuladores, pero no otros
 * caracteres de control. Una cadena vacía se guarda como `null`.
 */
export function normalizeMapDescription(
  raw: string | null | undefined,
): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }

  if (typeof raw !== 'string') {
    throw new MapInputError('MAP_DESCRIPTION_INVALID');
  }

  const description = raw.trim();

  if (description.length === 0) {
    return null;
  }

  if (description.length > MAP_DESCRIPTION_MAX_LENGTH) {
    throw new MapInputError('MAP_DESCRIPTION_INVALID');
  }

  if (/[\p{Cc}]/u.test(description.replace(/[\n\r\t]/g, ''))) {
    throw new MapInputError('MAP_DESCRIPTION_INVALID');
  }

  return description;
}

/** Acota el límite de página entre 1 y el máximo. */
export function normalizeMapLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return MAPS_PAGE_LIMIT_DEFAULT;
  }

  return Math.min(MAPS_PAGE_LIMIT_MAX, Math.max(1, Math.trunc(limit)));
}

/** Convierte un cursor opaco `${updatedAt}:${id}`; `null` si no es válido. */
export function parseMapCursor(raw: string | undefined): MapCursor | null {
  if (raw === undefined) {
    return null;
  }

  const separator = raw.indexOf(':');

  if (separator <= 0) {
    return null;
  }

  const updatedAt = Number(raw.slice(0, separator));
  const id = raw.slice(separator + 1);

  if (
    !Number.isSafeInteger(updatedAt) ||
    updatedAt < 0 ||
    !/^[0-9a-f-]{36}$/.test(id)
  ) {
    return null;
  }

  return { updatedAt, id };
}

/** Codifica el cursor opaco de una fila. */
export function encodeMapCursor(cursor: MapCursor): string {
  return `${cursor.updatedAt}:${cursor.id}`;
}

/** Calcula el cursor siguiente de una página. */
export function nextMapCursor(
  rows: readonly { readonly updatedAt: number; readonly id: string }[],
  limit: number,
): string | null {
  if (rows.length < limit) {
    return null;
  }

  const last = rows[rows.length - 1];

  return last === undefined
    ? null
    : encodeMapCursor({ updatedAt: last.updatedAt, id: last.id });
}

/** Valida la revisión base de un guardado. */
export function normalizeBaseRevision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new MapInputError('MAP_REVISION_INVALID');
  }

  return value;
}

/** Versión con la que se puede escribir un documento ya almacenado. */
export type PersistedMapDocumentVersion = 3 | 4;

/**
 * Lee la versión de un documento ya persistido sin validar el resto.
 *
 * v1 y v2 se normalizan a 3 porque el servicio solo escribe v3 o v4. Un JSON
 * ilegible o una versión desconocida lanzan `MAP_DOCUMENT_INVALID`: el guardado
 * nunca debe sobrescribir un documento que no puede interpretar.
 *
 * Hace un único `JSON.parse`; el resto de la validación se delega al validador
 * de la versión correspondiente.
 */
export function readPersistedMapDocumentVersion(
  text: string,
): PersistedMapDocumentVersion {
  let value: unknown;

  try {
    value = JSON.parse(text) as unknown;
  } catch {
    throw new MapInputError('MAP_DOCUMENT_INVALID');
  }

  const version = readMapDocumentVersion(value);

  if (version === 3 || version === 4) {
    return version;
  }

  if (version === 1 || version === 2) {
    return 3;
  }

  throw new MapInputError('MAP_DOCUMENT_INVALID');
}
