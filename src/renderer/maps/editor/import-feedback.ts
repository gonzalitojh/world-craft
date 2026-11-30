/**
 * Mensajes de importación de GeoJSON del editor (#155, §10.4).
 *
 * El parser de `main` devuelve códigos estables (`MapGeoJsonErrorCode`); el
 * renderer los traduce aquí para que el hook no mezcle reglas de presentación
 * con la orquestación del motor. Se mantiene aislado porque es lógica pura y
 * testeable sin MapLibre ni Terra Draw.
 */
import type { MapGeoJsonErrorCode } from '../../../shared/maps/geojson';
import type { MessageCatalog } from '../../messages';

/** Errores de importación del catálogo de mensajes. */
export type MapImportErrorCopy =
  MessageCatalog['maps']['editor']['import']['errors'];

/** Traduce un código de error de importación a un mensaje legible. */
export function importErrorMessage(
  reason: MapGeoJsonErrorCode,
  errors: MapImportErrorCopy,
): string {
  switch (reason) {
    case 'MAP_GEOJSON_INVALID_INPUT':
    case 'MAP_GEOJSON_INVALID_JSON':
    case 'MAP_GEOJSON_INVALID_COLLECTION':
      return errors.invalidJson;
    case 'MAP_GEOJSON_TOO_LARGE':
      return errors.tooLarge;
    case 'MAP_GEOJSON_TOO_MANY_FEATURES':
      return errors.tooManyFeatures;
    case 'MAP_GEOJSON_MULTI_GEOMETRY':
      return errors.multiGeometry;
    case 'MAP_GEOJSON_GEOMETRY_COLLECTION':
      return errors.geometryCollection;
    case 'MAP_GEOJSON_UNSUPPORTED_GEOMETRY':
    case 'MAP_GEOJSON_INVALID_GEOMETRY':
      return errors.unsupportedGeometry;
    case 'MAP_GEOJSON_POLYGON_HOLES':
      return errors.holes;
    case 'MAP_GEOJSON_INVALID_LAYER':
    case 'MAP_GEOJSON_LAYER_MISMATCH':
      return errors.layerUnavailable;
    default:
      return errors.unknown;
  }
}
