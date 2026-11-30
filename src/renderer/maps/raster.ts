/**
 * Raster georreferenciado del mapa (#155, fase F4b).
 *
 * Módulo puro: no toca el DOM ni MapLibre. Traduce los `bounds` del fondo a las
 * cuatro esquinas que espera una fuente `canvas`/`image` de MapLibre, acota el
 * canvas fuera del DOM a 4096 px por lado sin deformar la imagen y convierte los
 * bytes WebP en una data URL para el SVG/PNG exportado.
 *
 * La CSP del renderer ya permite `img-src data: blob:`; este módulo no añade
 * ninguna URL remota ni cambia el protocolo `wc-asset`.
 */
import type { MapPosition } from '../../shared/maps/document';
import type { MapBackgroundBounds } from '../../shared/maps/style';

/** Lado máximo del canvas intermedio del raster. */
export const MAP_RASTER_MAX_DIMENSION = 4_096;

/** Esquinas de la fuente raster: noroeste, noreste, sureste y suroeste. */
export type MapRasterCoordinates = readonly [
  MapPosition,
  MapPosition,
  MapPosition,
  MapPosition,
];

/** Tamaño del canvas intermedio del raster. */
export interface MapRasterCanvasSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Esquinas geográficas del raster en el orden de MapLibre.
 *
 * MapLibre espera `[noroeste, noreste, sureste, suroeste]`; el orden importa
 * porque define la orientación de la textura. No hay rotación ni cruce del
 * antimeridiano: el estilo ya valida `west <= east` y `south <= north`.
 */
export function mapRasterCoordinates(
  bounds: MapBackgroundBounds,
): MapRasterCoordinates {
  return [
    [bounds.west, bounds.north],
    [bounds.east, bounds.north],
    [bounds.east, bounds.south],
    [bounds.west, bounds.south],
  ];
}

function positiveDimension(value: number): number | null {
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Calcula el tamaño del canvas del raster.
 *
 * Mantiene la proporción de la imagen y reduce el lado mayor a
 * `MAP_RASTER_MAX_DIMENSION`. Un tamaño no finito o no positivo cae a 1×1 para
 * que MapLibre nunca reciba un canvas de cero píxeles.
 */
export function mapRasterCanvasSize(
  width: number,
  height: number,
  maxDimension: number = MAP_RASTER_MAX_DIMENSION,
): MapRasterCanvasSize {
  const safeWidth = positiveDimension(width) ?? 1;
  const safeHeight = positiveDimension(height) ?? 1;
  const limit = positiveDimension(maxDimension) ?? MAP_RASTER_MAX_DIMENSION;
  const scale = Math.min(1, limit / Math.max(safeWidth, safeHeight));

  return {
    width: Math.max(1, Math.round(safeWidth * scale)),
    height: Math.max(1, Math.round(safeHeight * scale)),
  };
}

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Codifica bytes a base64 sin depender de `btoa`.
 *
 * Se usa una implementación propia para que el módulo funcione igual en el
 * renderer y en las pruebas de Node, sin `Buffer` ni APIs de Electron.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let result = '';

  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    const triplet =
      (first << 16) | ((second ?? 0) << 8) | (third ?? 0);

    result += BASE64_ALPHABET[(triplet >> 18) & 0x3f];
    result += BASE64_ALPHABET[(triplet >> 12) & 0x3f];
    result +=
      second === undefined ? '=' : BASE64_ALPHABET[(triplet >> 6) & 0x3f];
    result += third === undefined ? '=' : BASE64_ALPHABET[triplet & 0x3f];
  }

  return result;
}

/** Data URL del raster a partir de sus bytes y su MIME validado. */
export function mapRasterDataUrl(
  bytes: Uint8Array,
  mime: string = 'image/webp',
): string {
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}
