/**
 * Piezas compartidas entre el documento y el estilo de mapa (`v3`).
 *
 * Este módulo rompe el ciclo `document ↔ style`: define los tipos de capa, los
 * roles de color cerrados, sus tokens CSS, los roles de etiqueta y los valores
 * por defecto de cada familia. Ni el documento ni el estilo importan el uno del
 * otro; ambos consumen estas piezas.
 *
 * Es un módulo puro: no importa Electron, Node, React ni MapLibre. Lo usan el
 * proceso principal, el worker de transferencia, el preload y el renderer.
 */

/** Tipos de capa visibles en la interfaz. `place` de v1 pasa a `point`. */
export const MAP_LAYER_KINDS = ['region', 'path', 'point'] as const;

export type MapLayerKind = (typeof MAP_LAYER_KINDS)[number];

/** Roles de color admitidos; se resuelven con tokens `--entity-*`. */
export const MAP_COLOR_ROLES = ['moss', 'ochre', 'prussian', 'danger'] as const;

export type MapColorRole = (typeof MAP_COLOR_ROLES)[number];

/** Token CSS de cada rol. */
export const MAP_COLOR_TOKENS: Readonly<Record<MapColorRole, string>> = {
  moss: '--entity-moss',
  ochre: '--entity-ochre',
  prussian: '--entity-prussian',
  danger: '--entity-danger',
};

/** Rol de color por defecto de cada tipo cuando el estilo no fija uno. */
export const MAP_DEFAULT_LAYER_COLORS: Readonly<
  Record<MapLayerKind, MapColorRole>
> = {
  region: 'moss',
  path: 'ochre',
  point: 'prussian',
};

/** Grosor mínimo y máximo admitido por el estilo. */
export const MAP_LAYER_STYLE_WIDTH_MIN = 0.5;
export const MAP_LAYER_STYLE_WIDTH_MAX = 8;

/** Roles de color admitidos en una etiqueta (subconjunto AA). */
export const MAP_LABEL_COLOR_ROLES = [
  'ink',
  'moss',
  'ochre',
  'prussian',
  'danger',
] as const;

export type MapLabelColorRole = (typeof MAP_LABEL_COLOR_ROLES)[number];

/**
 * Token CSS de cada rol de etiqueta.
 *
 * No se reutiliza `MAP_COLOR_TOKENS`: los roles de etiqueta incluyen `ink` y
 * resuelven tokens distintos (`--fg`, `--accent`).
 */
export const MAP_LABEL_COLOR_TOKENS: Readonly<
  Record<MapLabelColorRole, string>
> = {
  ink: '--fg',
  moss: '--accent',
  ochre: '--entity-ochre',
  prussian: '--entity-prussian',
  danger: '--danger',
};

/** Tamaño de etiqueta admitido, en píxeles de pantalla. */
export const MAP_LABEL_SIZE_MIN = 8;
export const MAP_LABEL_SIZE_MAX = 48;

/** Longitud máxima del texto de una etiqueta. */
export const MAP_LABEL_TEXT_MAX_LENGTH = 200;

/**
 * Ajustes de estilo de una capa o de una familia.
 *
 * `null` significa «hereda»: en una capa hereda de su familia; en una familia
 * hereda del rol por defecto del tipo. El documento solo usa esta forma con
 * todos los campos a `null` al crear capas.
 */
export interface MapLayerStyleSettings {
  readonly fill: MapColorRole | null;
  readonly stroke: MapColorRole | null;
  readonly width: number | null;
  readonly opacity: number | null;
}

/** Ajustes neutros: todo hereda del tipo. */
export function createDefaultMapLayerStyle(): MapLayerStyleSettings {
  return { fill: null, stroke: null, width: null, opacity: null };
}

/** Estilo por defecto de una familia: roles heredados y métricas concretas. */
export interface MapLayerKindStyle {
  readonly fill: MapColorRole | null;
  readonly stroke: MapColorRole | null;
  readonly width: number;
  readonly opacity: number;
}

/**
 * Métricas por defecto de cada familia.
 *
 * Los colores quedan a `null` para que se resuelvan con
 * `MAP_DEFAULT_LAYER_COLORS`; así cambiar de tema no reescribe el documento.
 */
export const MAP_DEFAULT_LAYER_KIND_STYLE: Readonly<
  Record<MapLayerKind, MapLayerKindStyle>
> = {
  region: { fill: null, stroke: null, width: 1.5, opacity: 0.35 },
  path: { fill: null, stroke: null, width: 2, opacity: 0.9 },
  point: { fill: null, stroke: null, width: 2, opacity: 1 },
};

/** Indica si un valor es un tipo de capa admitido. */
export function isMapLayerKind(value: unknown): value is MapLayerKind {
  return (
    typeof value === 'string' &&
    (MAP_LAYER_KINDS as readonly string[]).includes(value)
  );
}

/** Indica si un valor es un rol de color admitido. */
export function isMapColorRole(value: unknown): value is MapColorRole {
  return (
    typeof value === 'string' &&
    (MAP_COLOR_ROLES as readonly string[]).includes(value)
  );
}

/** Indica si un valor es un rol de color de etiqueta admitido. */
export function isMapLabelColorRole(
  value: unknown,
): value is MapLabelColorRole {
  return (
    typeof value === 'string' &&
    (MAP_LABEL_COLOR_ROLES as readonly string[]).includes(value)
  );
}
