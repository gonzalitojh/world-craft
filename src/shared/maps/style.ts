/**
 * Estilo de mapa v1 (`world-craft-map-style`).
 *
 * Los colores son **roles del tema** o `null`. Un `null` se resuelve con el
 * token por defecto de su tipo de capa (`--entity-moss`, `--entity-ochre`,
 * `--entity-prussian`), de modo que cambiar de tema no reescribe el documento.
 *
 * El contrato no admite hex en v1. Si una versión futura lo admite, el visor
 * deberá añadir un halo de 1 px en `--border-strong`/`--surface-raised` a cada
 * trazo para garantizar 3:1; es un requisito, no una opción. El fondo del mapa
 * tampoco se guarda: es `--surface-sunken` del tema activo.
 */
import { z } from 'zod';

import { MAP_LAYER_KINDS, type MapLayerKind } from './document';

/** Identificador del formato del estilo. */
export const MAP_STYLE_FORMAT = 'world-craft-map-style' as const;

/** Versión del estilo que entiende esta aplicación. */
export const MAP_STYLE_VERSION = 1 as const;

/** Roles de color admitidos; se resuelven con tokens `--entity-*`. */
export const MAP_COLOR_ROLES = [
  'moss',
  'ochre',
  'prussian',
  'danger',
] as const;

export type MapColorRole = (typeof MAP_COLOR_ROLES)[number];

/** Token CSS de cada rol. */
export const MAP_COLOR_TOKENS: Readonly<Record<MapColorRole, string>> = {
  moss: '--entity-moss',
  ochre: '--entity-ochre',
  prussian: '--entity-prussian',
  danger: '--entity-danger',
};

/** Rol por defecto de cada tipo de capa cuando el estilo guarda `null`. */
export const MAP_DEFAULT_LAYER_COLORS: Readonly<
  Record<MapLayerKind, MapColorRole>
> = {
  region: 'moss',
  path: 'ochre',
  place: 'prussian',
};

/** Estilo de una familia de capas. */
export interface MapLayerStyle {
  /** `null` usa el rol por defecto del tipo de capa. */
  readonly color: MapColorRole | null;
  readonly strokeWidth: number;
  readonly opacity: number;
}

/** Estilo completo del mapa. */
export interface MapStyle {
  readonly format: typeof MAP_STYLE_FORMAT;
  readonly version: typeof MAP_STYLE_VERSION;
  /** Siempre `null`: el fondo pertenece al tema, no al documento. */
  readonly background: null;
  readonly region: MapLayerStyle;
  readonly path: MapLayerStyle;
  readonly place: MapLayerStyle;
}

const layerStyleSchema = z.strictObject({
  color: z.enum(MAP_COLOR_ROLES).nullable(),
  strokeWidth: z.number().finite().min(0.5).max(8),
  opacity: z.number().finite().min(0).max(1),
});

/** Esquema estricto del estilo. */
export const mapStyleSchema = z.strictObject({
  format: z.literal(MAP_STYLE_FORMAT),
  version: z.literal(MAP_STYLE_VERSION),
  background: z.null(),
  region: layerStyleSchema,
  path: layerStyleSchema,
  place: layerStyleSchema,
});

/** Estilo por defecto de un mapa nuevo. */
export const DEFAULT_MAP_STYLE: MapStyle = Object.freeze({
  format: MAP_STYLE_FORMAT,
  version: MAP_STYLE_VERSION,
  background: null,
  region: Object.freeze({ color: null, strokeWidth: 1.5, opacity: 0.35 }),
  path: Object.freeze({ color: null, strokeWidth: 2, opacity: 0.9 }),
  place: Object.freeze({ color: null, strokeWidth: 2, opacity: 1 }),
});

/** Devuelve una copia mutable del estilo por defecto. */
export function createDefaultMapStyle(): MapStyle {
  return {
    format: MAP_STYLE_FORMAT,
    version: MAP_STYLE_VERSION,
    background: null,
    region: { ...DEFAULT_MAP_STYLE.region },
    path: { ...DEFAULT_MAP_STYLE.path },
    place: { ...DEFAULT_MAP_STYLE.place },
  };
}

/** Indica si un valor es un rol de color admitido. */
export function isMapColorRole(value: unknown): value is MapColorRole {
  return (
    typeof value === 'string' &&
    (MAP_COLOR_ROLES as readonly string[]).includes(value)
  );
}

/** Resuelve el rol efectivo de una capa: el guardado o el del tipo. */
export function resolveMapColorRole(
  style: MapStyle,
  kind: MapLayerKind,
): MapColorRole {
  return style[kind].color ?? MAP_DEFAULT_LAYER_COLORS[kind];
}

/** Resuelve el token CSS efectivo de una capa. */
export function resolveMapColorToken(
  style: MapStyle,
  kind: MapLayerKind,
): string {
  return MAP_COLOR_TOKENS[resolveMapColorRole(style, kind)];
}

/** Resultado de validar un estilo. */
export type MapStyleResult =
  | { readonly ok: true; readonly style: MapStyle }
  | { readonly ok: false };

/** Valida un estilo deserializado. */
export function validateMapStyle(value: unknown): MapStyleResult {
  try {
    const parsed = mapStyleSchema.safeParse(value);

    return parsed.success
      ? { ok: true, style: parsed.data }
      : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Valida un estilo desde JSON. */
export function parseMapStyleJson(text: string): MapStyleResult {
  try {
    return validateMapStyle(JSON.parse(text) as unknown);
  } catch {
    return { ok: false };
  }
}

/** Serializa el estilo con formato estable. */
export function serializeMapStyle(style: MapStyle): string {
  return `${JSON.stringify(style, null, 2)}\n`;
}

/** Tipos de capa que tienen entrada de estilo. */
export const MAP_STYLE_LAYER_KINDS = MAP_LAYER_KINDS;
