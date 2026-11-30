/**
 * Paleta del visor y del editor de mapas (#153, #154, #155).
 *
 * Módulo puro: no importa MapLibre, React ni Electron. Los colores llegan de
 * los roles del tema activo; el visor y el editor solo leen valores ya
 * resueltos por CSS. El fondo del mapa es `--surface-sunken` y no se guarda en
 * el documento.
 *
 * El editor añade `selection` (`--focus`) y `strong` (`--border-strong`): son
 * los roles de la selección, los vértices de Terra Draw y las guías (§9.1 del
 * contrato de #154). #155 añade `ink` (`--fg`), `accent` (`--accent`), `muted`
 * (`--muted`) y los colores de etiqueta por rol, que salen de tokens existentes
 * (nunca hex nuevos). No se inventan colores: todo sale del tema.
 */
import {
  MAP_LABEL_COLOR_TOKENS,
  type MapLabelColorRole,
} from '../../shared/maps/kinds';
import type { MapColorRole } from '../../shared/maps/style';

/** Variables CSS que consumen el visor y el editor. */
export const MAP_VIEWER_TOKENS = Object.freeze({
  background: '--wc-map-bg',
  frame: '--wc-map-frame',
  moss: '--entity-moss',
  ochre: '--entity-ochre',
  prussian: '--entity-prussian',
  danger: '--entity-danger',
  raised: '--surface-raised',
  selection: '--focus',
  strong: '--border-strong',
  ink: '--fg',
  accent: '--accent',
  muted: '--muted',
});

/** Colores resueltos del mapa para el tema activo. */
export interface MapPalette {
  readonly background: string;
  readonly frame: string;
  /** Superficie elevada: halo de selección y relleno de las asas. */
  readonly raised: string;
  /** Foco del tema: línea de selección, asas y guías. */
  readonly selection: string;
  /** Borde fuerte: guías y contraste de los vértices. */
  readonly strong: string;
  /** Tinta del tema: etiquetas `ink`, escala y leyenda. */
  readonly ink: string;
  /** Acento del tema: etiqueta `moss`. */
  readonly accent: string;
  /** Texto secundario: títulos de leyenda y meta. */
  readonly muted: string;
  /** Color resuelto de cada rol de etiqueta. */
  readonly labelColors: Readonly<Record<MapLabelColorRole, string>>;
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
  selection: '#2e5b45',
  strong: '#7d847c',
  ink: '#222723',
  accent: '#2e5b45',
  muted: '#626a64',
  labelColors: Object.freeze({
    ink: '#222723',
    moss: '#2e5b45',
    ochre: '#8c6d2f',
    prussian: '#4c6672',
    danger: '#a03a32',
  }),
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
    selection: readOrFallback(
      read,
      MAP_VIEWER_TOKENS.selection,
      fallback.selection,
    ),
    strong: readOrFallback(read, MAP_VIEWER_TOKENS.strong, fallback.strong),
    ink: readOrFallback(read, MAP_VIEWER_TOKENS.ink, fallback.ink),
    accent: readOrFallback(read, MAP_VIEWER_TOKENS.accent, fallback.accent),
    muted: readOrFallback(read, MAP_VIEWER_TOKENS.muted, fallback.muted),
    labelColors: {
      ink: readOrFallback(
        read,
        MAP_LABEL_COLOR_TOKENS.ink,
        fallback.labelColors.ink,
      ),
      moss: readOrFallback(
        read,
        MAP_LABEL_COLOR_TOKENS.moss,
        fallback.labelColors.moss,
      ),
      ochre: readOrFallback(
        read,
        MAP_LABEL_COLOR_TOKENS.ochre,
        fallback.labelColors.ochre,
      ),
      prussian: readOrFallback(
        read,
        MAP_LABEL_COLOR_TOKENS.prussian,
        fallback.labelColors.prussian,
      ),
      danger: readOrFallback(
        read,
        MAP_LABEL_COLOR_TOKENS.danger,
        fallback.labelColors.danger,
      ),
    },
    colors: {
      moss: readOrFallback(read, MAP_VIEWER_TOKENS.moss, fallback.colors.moss),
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
