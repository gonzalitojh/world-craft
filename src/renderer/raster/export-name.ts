/**
 * Nombre de archivo de la exportación PNG (#220).
 *
 * Módulo puro: sanea el nombre visible del mapa para sugerir un nombre de
 * archivo sin rutas ni extensión. El proceso principal es quien abre el
 * diálogo nativo y escribe el archivo.
 */

/** Largo máximo del nombre de archivo sugerido. */
export const MAP_EXPORT_NAME_MAX_LENGTH = 120;
/** Nombre de reserva si el mapa no tiene uno utilizable. */
export const MAP_EXPORT_FALLBACK_NAME = 'mapa';

/**
 * Sanea un nombre de archivo sugerido.
 *
 * Quita rutas, caracteres prohibidos por Windows, controles, puntos finales y
 * una extensión de exportación escrita por el usuario. Mantiene acentos y
 * espacios simples, limita a 120 caracteres y cae a «mapa» si queda vacío.
 */
export function sanitizeMapExportName(name: string): string {
  const source = typeof name === 'string' ? name : '';
  const withoutExtension = source.replace(/\.(geojson|svg|png)\s*$/i, '');
  const cleaned = withoutExtension
    .replace(/[\p{Cc}<>:"/\\|?*]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const limited = [...cleaned].slice(0, MAP_EXPORT_NAME_MAX_LENGTH).join('');
  const trimmed = limited.trim();

  return trimmed.length > 0 ? trimmed : MAP_EXPORT_FALLBACK_NAME;
}

/** Nombre sugerido a partir del nombre visible del mapa. */
export function suggestMapExportName(mapName: string): string {
  return sanitizeMapExportName(mapName);
}
