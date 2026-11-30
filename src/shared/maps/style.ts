/**
 * Estilo de mapa v3 (`world-craft-map-style`).
 *
 * Los colores son **roles del tema** o `null`. Un `null` hereda: en una capa,
 * del estilo de su tipo; en un tipo, del rol por defecto de la familia
 * (`--entity-moss`, `--entity-ochre`, `--entity-prussian`). Cambiar de tema no
 * reescribe el documento ni recrea el mapa.
 *
 * El estilo v3 guarda `{ fill, stroke, width, opacity }` por familia y un
 * `background` opcional que referencia un asset local del mismo mundo con
 * `kind: 'map'`, sus `bounds` geográficos y una `opacity`. La lectura de v1 y
 * v2 se migra a v3 (`color` → `fill`/`stroke`, `strokeWidth` → `width`,
 * `place` → `point`, fondo nulo) y la escritura siempre serializa v3.
 *
 * El contrato no admite hex. Si una versión futura lo admite, el visor deberá
 * añadir un halo de 1 px en `--border-strong`/`--surface-raised` a cada trazo
 * para garantizar 3:1; es un requisito, no una opción. El fondo sin raster sigue
 * siendo `--surface-sunken` del tema activo.
 */
import { z } from 'zod';

import { UUID_V7_PATTERN } from '../entities/uuid';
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
export const MAP_STYLE_VERSION = 3 as const;

/** Versión 2 que se sigue leyendo y se migra a v3. */
export const MAP_STYLE_V2_VERSION = 2 as const;

/** Versión 1 que se sigue leyendo y se migra a v3. */
export const MAP_STYLE_LEGACY_VERSION = 1 as const;

/** Patrón estricto del `assetId` del fondo (UUID v7 en minúsculas). */
export const MAP_ASSET_ID_PATTERN = UUID_V7_PATTERN;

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

/** Encuadre geográfico del raster: grados WGS84, sin `zoom`. */
export interface MapBackgroundBounds {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

/** Fondo raster local georreferenciado por `bounds`. */
export interface MapBackground {
  /** Asset del mismo mundo con `kind: 'map'` (UUID v7). */
  readonly assetId: string;
  readonly bounds: MapBackgroundBounds;
  /** Opacidad del raster entre 0 y 1. */
  readonly opacity: number;
}

/** Estilo completo del mapa. */
export interface MapStyle {
  readonly format: typeof MAP_STYLE_FORMAT;
  readonly version: typeof MAP_STYLE_VERSION;
  /** `null` es un mapa sin raster; el fondo vectorial lo pone el tema. */
  readonly background: MapBackground | null;
  readonly region: MapLayerStyle;
  readonly path: MapLayerStyle;
  readonly point: MapLayerStyle;
}

/** Estilo v2: fondo nulo y estilos por familia. */
export interface MapStyleV2 {
  readonly format: typeof MAP_STYLE_FORMAT;
  readonly version: typeof MAP_STYLE_V2_VERSION;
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

/** Esquema estricto del estilo v2 (solo lectura, se migra a v3). */
export const mapStyleV2Schema = z.strictObject({
  format: z.literal(MAP_STYLE_FORMAT),
  version: z.literal(MAP_STYLE_V2_VERSION),
  background: z.null(),
  region: layerStyleSchema,
  path: layerStyleSchema,
  point: layerStyleSchema,
});

const backgroundBoundsSchema = z
  .strictObject({
    west: z.number().finite().min(-180).max(180),
    south: z.number().finite().min(-90).max(90),
    east: z.number().finite().min(-180).max(180),
    north: z.number().finite().min(-90).max(90),
  })
  .refine((bounds) => bounds.west <= bounds.east, {
    message: 'Los bounds del raster tienen el oeste al este del este.',
  })
  .refine((bounds) => bounds.south <= bounds.north, {
    message: 'Los bounds del raster tienen el sur por encima del norte.',
  });

/** Esquema estricto del fondo raster local. */
export const mapBackgroundSchema = z.strictObject({
  assetId: z.string().regex(MAP_ASSET_ID_PATTERN),
  bounds: backgroundBoundsSchema,
  opacity: z.number().finite().min(0).max(1),
});

/** Esquema estricto del estilo v3; es la puerta de escritura. */
export const mapStyleSchema = z.strictObject({
  format: z.literal(MAP_STYLE_FORMAT),
  version: z.literal(MAP_STYLE_VERSION),
  background: mapBackgroundSchema.nullable(),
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
 * Valida un estilo ya deserializado para **escritura** (solo v3).
 *
 * La lectura de v1 y v2 pasa por `parseMapStyle` o `parseMapStyleJson`.
 */
export function validateMapStyle(value: unknown): MapStyleResult {
  try {
    const parsed = mapStyleSchema.safeParse(value);

    return parsed.success ? { ok: true, style: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Migra un estilo v1 a v3 conservando los `null`. */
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

/** Migra un estilo v2 a v3; el fondo nulo se conserva. */
export function migrateMapStyleV2(style: MapStyleV2): MapStyle {
  return {
    format: MAP_STYLE_FORMAT,
    version: MAP_STYLE_VERSION,
    background: null,
    region: { ...style.region },
    path: { ...style.path },
    point: { ...style.point },
  };
}

/** Valida y normaliza un estilo ya deserializado (v1, v2 o v3). */
export function parseMapStyle(value: unknown): MapStyleResult {
  const version =
    typeof value === 'object' && value !== null
      ? (value as { readonly version?: unknown }).version
      : undefined;

  if (version === MAP_STYLE_LEGACY_VERSION) {
    try {
      const parsed = mapStyleV1Schema.safeParse(value);

      return parsed.success
        ? { ok: true, style: migrateMapStyleV1(parsed.data) }
        : { ok: false };
    } catch {
      return { ok: false };
    }
  }

  if (version === MAP_STYLE_V2_VERSION) {
    try {
      const parsed = mapStyleV2Schema.safeParse(value);

      return parsed.success
        ? { ok: true, style: migrateMapStyleV2(parsed.data) }
        : { ok: false };
    } catch {
      return { ok: false };
    }
  }

  return validateMapStyle(value);
}

/** Valida un estilo desde JSON; acepta v1, v2 y v3 y devuelve v3. */
export function parseMapStyleJson(text: string): MapStyleResult {
  try {
    return parseMapStyle(JSON.parse(text) as unknown);
  } catch {
    return { ok: false };
  }
}

/** Indica si el estilo tiene un fondo raster. */
export function hasMapBackground(
  style: MapStyle,
): style is MapStyle & { readonly background: MapBackground } {
  return style.background !== null;
}

/** Devuelve el fondo raster o `null` si el mapa no tiene. */
export function resolveMapBackground(style: MapStyle): MapBackground | null {
  return style.background;
}

/** Serializa el estilo con formato estable (siempre v3). */
export function serializeMapStyle(style: MapStyle): string {
  return `${JSON.stringify(style, null, 2)}\n`;
}

/** Tipos de capa que tienen entrada de estilo. */
export const MAP_STYLE_LAYER_KINDS = MAP_LAYER_KINDS;
