/**
 * Errores de entrada del dominio de mapas.
 *
 * El handler IPC traduce `MapInputError` a `INVALID_INPUT`; los resultados de
 * dominio (conflicto, nombre ocupado, no encontrado) viajan como uniones
 * discriminadas y no como excepciones. Ningún mensaje incluye rutas, SQL ni
 * valores de la base.
 */

/** Códigos estables de entrada rechazada. */
export type MapInputErrorCode =
  | 'MAP_NAME_INVALID'
  | 'MAP_NAME_TAKEN'
  | 'MAP_DESCRIPTION_INVALID'
  | 'MAP_DOCUMENT_INVALID'
  | 'MAP_DOCUMENT_VERSION_MISMATCH'
  | 'MAP_CANVAS_INVALID'
  | 'MAP_BASE_INVALID'
  | 'MAP_STYLE_INVALID'
  | 'MAP_BOUNDS_INVALID'
  | 'MAP_REVISION_INVALID'
  | 'MAP_WORLD_NOT_FOUND'
  | 'MAP_THUMBNAIL_INVALID'
  | 'MAP_THUMBNAIL_TOO_LARGE'
  | 'MAP_THUMBNAIL_DIMENSIONS'
  | 'MAP_ASSET_FAILED';

export class MapInputError extends Error {
  readonly code: MapInputErrorCode;

  constructor(code: MapInputErrorCode) {
    super(`Entrada de mapa rechazada: ${code}`);
    this.name = 'MapInputError';
    this.code = code;
  }
}
