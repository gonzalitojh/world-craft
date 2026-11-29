/**
 * Estilo de mapa v2 (`world-craft-map-style`).
 *
 * Los colores son **roles del tema** o `null`. Un `null` hereda: en una capa,
 * del estilo de su tipo; en un tipo, del rol por defecto de la familia
 * (`--entity-moss`, `--entity-ochre`, `--entity-prussian`). Cambiar de tema no
 * reescribe el documento ni recrea el mapa.
 *
 * El estilo v2 guarda `{ fill, stroke, width, opacity }` por familia. La lectura
 * de v1 se migra a esta forma (`color` → `fill`/`stroke`, `strokeWidth` →
 * `width`, `place` → `point`) y la escritura siempre serializa v2.
 *
 * El contrato no admite hex. Si una versión futura lo admite, el visor deberá
 * añadir un halo de 1 px en `--border-strong`/`--surface-raised` a cada trazo
 * para garantizar 3:1; es un requisito, no una opción. El fondo del mapa
 * tampoco se guarda: es `--surface-sunken` del tema activo.
 */
import { z } from 'zod';

import {
  MAP_COLOR_ROLES,
  MAP_COLOR_TOKENS,
  MAP_DEFAULT_LAYER_COLORS,
  MAP_DEFAULT_LAYER_KIND_STYLE,
  MAP_LAYER_KINDS,
  MAP_LAYER_STYLE_WIDTH_MAX,
  MAP_LAYER_STYLE_WIDTH_MIN,
  isMapColorRole,
  type MapColorRole,
  type MapLayerKind,
} from './kinds';

/** Identificador del formato del estilo. */
export const MAP_STYLE_FORMAT = 'world-craft-map-style' as const;

/** Versión del estilo que entiende esta aplicación. */
export const MAP_STYLE_VERSION = 2 as const;

/** Versión anterior que se sigue leyendo y se migra a v2. */
export const MAP_STYLE_LEGACY_VERSION = 1 as const;

export type { MapColorRole, MapLayerKind };
export {
  MAP_COLOR_ROLES,
  MAP_COLOR_TOKENS,
  MAP_DEFAULT_LAYER_COLORS,
  isMapColorRole,
};

/** Estilo de una familia de capas. */
export interface MapLayerStyle {
  /** `null` usa el rol por defecto del tipo de capa. */
  readonly fill: MapColorRole | null;
  /** `null` usa el rol por defecto del tipo de capa. */
  readonly stroke: MapColorRole | null;
  readonly width: number;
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
  readonly point: MapLayerStyle;
}

/** Estilo v1: un solo color y un solo grosor por familia. */
export interface MapLayerStyleV1 {
  readonly color: MapColorRole | null;
  readonly strokeWidth: number;
  readonly opacity: number;
}

export interface MapStyleV1 {
  readonly format: typeof MAP_STYLE_FORMAT;
  readonly version: typeof MAP_STYLE_LEGACY_VERSION;
  readonly background: null;
  readonly region: MapLayerStyleV1;
  readonly path: MapLayerStyleV1;
  readonly place: MapLayerStyleV1;
}

/** Estilo efectivo de una capa tras resolver herencias. */
export interface ResolvedMapLayerStyle {
  readonly fill: MapColorRole;
  readonly stroke: MapColorRole;
  readonly width: number;
  readonly opacity: number;
}

const colorRoleSchema = z.enum(MAP_COLOR_ROLES);

const layerStyleSchema = z.strictObject({
  fill: colorRoleSchema.nullable(),
  stroke: colorRoleSchema.nullable(),
  width: z
    .number()
    .finite()
    .min(MAP_LAYER_STYLE_WIDTH_MIN)
    .max(MAP_LAYER_STYLE_WIDTH_MAX),
  opacity: z.number().finite().min(0).max(1),
});

const layerStyleV1Schema = z.strictObject({
  color: colorRoleSchema.nullable(),
  strokeWidth: z
    .number()
    .finite()
    .min(MAP_LAYER_STYLE_WIDTH_MIN)
    .max(MAP_LAYER_STYLE_WIDTH_MAX),
  opacity: z.number().finite().min(0).max(1),
});

/** Esquema estricto del estilo v1 (solo lectura). */
export const mapStyleV1Schema = z.strictObject({
  format: z.literal(MAP_STYLE_FORMAT),
  version: z.literal(MAP_STYLE_LEGACY_VERSION),
  background: z.null(),
  region: layerStyleV1Schema,
  path: layerStyleV1Schema,
  place: layerStyleV1Schema,
});

/** Esquema estricto del estilo v2; es la puerta de escritura. */
export const mapStyleSchema = z.strictObject({
  format: z.literal(MAP_STYLE_FORMAT),
  version: z.literal(MAP_STYLE_VERSION),
  background: z.null(),
  region: layerStyleSchema,
  path: layerStyleSchema,
  point: layerStyleSchema,
});

/** Estilo por defecto de un mapa nuevo. */
export const DEFAULT_MAP_STYLE: MapStyle = Object.freeze({
  format: MAP_STYLE_FORMAT,
  version: MAP_STYLE_VERSION,
  background: null,
  region: Object.freeze({ ...MAP_DEFAULT_LAYER_KIND_STYLE.region }),
  path: Object.freeze({ ...MAP_DEFAULT_LAYER_KIND_STYLE.path }),
  point: Object.freeze({ ...MAP_DEFAULT_LAYER_KIND_STYLE.point }),
});

/** Devuelve una copia mutable del estilo por defecto. */
export function createDefaultMapStyle(): MapStyle {
  return {
    format: MAP_STYLE_FORMAT,
    version: MAP_STYLE_VERSION,
    background: null,
    region: { ...MAP_DEFAULT_LAYER_KIND_STYLE.region },
    path: { ...MAP_DEFAULT_LAYER_KIND_STYLE.path },
    point: { ...MAP_DEFAULT_LAYER_KIND_STYLE.point },
  };
}

/** Resuelve el rol efectivo de relleno de una familia: el guardado o el del tipo. */
export function resolveMapColorRole(
  style: MapStyle,
  kind: MapLayerKind,
): MapColorRole {
  return style[kind].fill ?? MAP_DEFAULT_LAYER_COLORS[kind];
}

/** Resuelve el token CSS efectivo de una familia. */
export function resolveMapColorToken(
  style: MapStyle,
  kind: MapLayerKind,
): string {
  return MAP_COLOR_TOKENS[resolveMapColorRole(style, kind)];
}

/**
 * Resuelve el estilo efectivo de una capa.
 *
 * Es la única fuente de verdad de la apariencia: cada campo de la capa que sea
 * `null` hereda de su familia; cada rol de familia que sea `null` cae al rol
 * por defecto del tipo. Nunca devuelve `null` en los campos efectivos.
 */
export function resolveMapLayerStyle(
  style: MapStyle,
  layer: {
    readonly kind: MapLayerKind;
    readonly style: {
      readonly fill: MapColorRole | null;
      readonly stroke: MapColorRole | null;
      readonly width: number | null;
      readonly opacity: number | null;
    };
  },
): ResolvedMapLayerStyle {
  const family = style[layer.kind];
  const defaultRole = MAP_DEFAULT_LAYER_COLORS[layer.kind];

  return {
    fill: layer.style.fill ?? family.fill ?? defaultRole,
    stroke: layer.style.stroke ?? family.stroke ?? defaultRole,
    width: layer.style.width ?? family.width,
    opacity: layer.style.opacity ?? family.opacity,
  };
}

/** Resultado de validar un estilo. */
export type MapStyleResult =
  { readonly ok: true; readonly style: MapStyle } | { readonly ok: false };

/**
 * Valida un estilo ya deserializado para **escritura** (solo v2).
 *
 * La lectura de v1 pasa por `parseMapStyle` o `parseMapStyleJson`.
 */
export function validateMapStyle(value: unknown): MapStyleResult {
  try {
    const parsed = mapStyleSchema.safeParse(value);

    return parsed.success ? { ok: true, style: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Migra un estilo v1 a v2 conservando los `null`. */
export function migrateMapStyleV1(style: MapStyleV1): MapStyle {
  const convert = (source: MapLayerStyleV1): MapLayerStyle => ({
    fill: source.color,
    stroke: source.color,
    width: source.strokeWidth,
    opacity: source.opacity,
  });

  return {
    format: MAP_STYLE_FORMAT,
    version: MAP_STYLE_VERSION,
    background: null,
    region: convert(style.region),
    path: convert(style.path),
    point: convert(style.place),
  };
}

/** Valida y normaliza un estilo ya deserializado (v1 o v2). */
export function parseMapStyle(value: unknown): MapStyleResult {
  if (
    typeof value === 'object' &&
    value !== null &&
    (value as { readonly version?: unknown }).version ===
      MAP_STYLE_LEGACY_VERSION
  ) {
    try {
      const parsed = mapStyleV1Schema.safeParse(value);

      return parsed.success
        ? { ok: true, style: migrateMapStyleV1(parsed.data) }
        : { ok: false };
    } catch {
      return { ok: false };
    }
  }

  return validateMapStyle(value);
}

/** Valida un estilo desde JSON; acepta v1 y v2 y devuelve v2. */
export function parseMapStyleJson(text: string): MapStyleResult {
  try {
    return parseMapStyle(JSON.parse(text) as unknown);
  } catch {
    return { ok: false };
  }
}

/** Serializa el estilo con formato estable (siempre v2). */
export function serializeMapStyle(style: MapStyle): string {
  return `${JSON.stringify(style, null, 2)}\n`;
}

/** Tipos de capa que tienen entrada de estilo. */
export const MAP_STYLE_LAYER_KINDS = MAP_LAYER_KINDS;
