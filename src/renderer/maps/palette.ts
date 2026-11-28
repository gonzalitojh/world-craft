/**
 * Paleta del visor de mapas (#153).
 *
 * Módulo puro: no importa MapLibre, React ni Electron. Los colores llegan de
 * los roles del tema activo; el visor solo lee valores ya resueltos por CSS.
 * El fondo del mapa es `--surface-sunken` y no se guarda en el documento.
 */
import type { MapColorRole } from '../../shared/maps/style';

/** Variables CSS que consume el visor. */
export const MAP_VIEWER_TOKENS = Object.freeze({
  background: '--wc-map-bg',
  frame: '--wc-map-frame',
  moss: '--entity-moss',
  ochre: '--entity-ochre',
  prussian: '--entity-prussian',
  danger: '--entity-danger',
  raised: '--surface-raised',
});

/** Colores resueltos del mapa para el tema activo. */
export interface MapPalette {
  readonly background: string;
  readonly frame: string;
  readonly raised: string;
  readonly colors: Readonly<Record<MapColorRole, string>>;
}

/**
 * Reservas del tema Claro si un token no estuviera disponible.
 *
 * Son los mismos valores de la capa semántica; solo cubren un documento sin
 * CSS cargado o una prueba con un lector vacío. No son una fuente de color.
 */
export const MAP_PALETTE_FALLBACK: MapPalette = Object.freeze({
  background: '#efece4',
  frame: '#7d847c',
  raised: '#ffffff',
  colors: Object.freeze({
    moss: '#2e5b45',
    ochre: '#8c6d2f',
    prussian: '#4c6672',
    danger: '#a03a32',
  }),
});

/** Lector inyectable de variables CSS. */
export type MapTokenReader = (token: string) => string;

function readOrFallback(
  read: MapTokenReader,
  token: string,
  fallback: string,
): string {
  const value = read(token).trim();

  return value.length > 0 ? value : fallback;
}

/** Resuelve la paleta del visor con un lector inyectable. */
export function resolveMapPalette(
  read: MapTokenReader,
  fallback: MapPalette = MAP_PALETTE_FALLBACK,
): MapPalette {
  return {
    background: readOrFallback(
      read,
      MAP_VIEWER_TOKENS.background,
      fallback.background,
    ),
    frame: readOrFallback(read, MAP_VIEWER_TOKENS.frame, fallback.frame),
    raised: readOrFallback(read, MAP_VIEWER_TOKENS.raised, fallback.raised),
    colors: {
      moss: readOrFallback(
        read,
        MAP_VIEWER_TOKENS.moss,
        fallback.colors.moss,
      ),
      ochre: readOrFallback(
        read,
        MAP_VIEWER_TOKENS.ochre,
        fallback.colors.ochre,
      ),
      prussian: readOrFallback(
        read,
        MAP_VIEWER_TOKENS.prussian,
        fallback.colors.prussian,
      ),
      danger: readOrFallback(
        read,
        MAP_VIEWER_TOKENS.danger,
        fallback.colors.danger,
      ),
    },
  };
}
