/**
 * Esquemas y lectura tolerante de preferencias.
 *
 * Hay dos familias de esquemas, a propósito:
 *
 * - **Estrictos de entrada**: validan el parche IPC con claves exactas, tipos,
 *   rangos y enums. Un valor fuera de rango se rechaza con `INVALID_INPUT`.
 * - **Lenientes de lectura**: cada clave cae a su defecto si el JSON está roto
 *   o el valor no encaja, sin contagiar al resto. Leer nunca escribe ni repara.
 */
import { z } from 'zod';

import { UUID_V7_PATTERN } from '../db/ids';
import { ENTITY_NAME_MAX_LENGTH } from '../../shared/contracts/entities';
import { ENTITY_TYPE_COLORS } from '../../shared/contracts/entity-types';
import {
  DENSITY_PREFERENCES,
  FONT_SCALE_PREFERENCES,
  PERSISTED_APP_VIEWS,
  PROPERTIES_WIDTH_DEFAULT,
  PROPERTIES_WIDTH_MAX,
  PROPERTIES_WIDTH_MIN,
  THEME_PREFERENCES,
  WORLD_SECTIONS,
  WORLD_TABS_ACTIVE_KEY_MAX_LENGTH,
  WORLD_TABS_MAX_TABS_PER_WORLD,
  WORLD_TABS_MAX_WORLDS,
  WORLD_TAB_ICONS,
  WORLD_TAB_TITLE_MAX_LENGTH,
  createDefaultUiPreferences,
  isWorldTabColor,
  isWorldTabIcon,
  isWorldTabMarkTone,
  type EntityViewPreferences,
  type PersistedTabMeta,
  type PersistedWorldTab,
  type UiPreferences,
  type WorldTabMarkTone,
  type WorldTabsEntry,
  type WorldTabsPreference,
} from '../../shared/contracts/preferences';
import { UI_PREFERENCE_KEYS } from './keys';

const entityIdSchema = z.string().regex(UUID_V7_PATTERN);

const recentLocationInputSchema = z.union([
  z.strictObject({
    kind: z.literal('world'),
    worldId: entityIdSchema,
  }),
  z.strictObject({
    kind: z.literal('entity'),
    worldId: entityIdSchema,
    entityId: entityIdSchema,
    entityName: z.string().min(1).max(ENTITY_NAME_MAX_LENGTH).nullable(),
  }),
]);

const entityViewInputSchema = z.strictObject({
  propertiesOpen: z.boolean().optional(),
  propertiesWidth: z
    .number()
    .int()
    .min(PROPERTIES_WIDTH_MIN)
    .max(PROPERTIES_WIDTH_MAX)
    .optional(),
  sections: z
    .strictObject({
      description: z.boolean().optional(),
      attributes: z.boolean().optional(),
      relations: z.boolean().optional(),
      resources: z.boolean().optional(),
    })
    .optional(),
});

const tabMarkToneSchema = z.custom<WorldTabMarkTone>(
  (value) => isWorldTabMarkTone(value),
  { message: 'Tono de pestaña no admitido.' },
);

const tabColorSchema = z.union([z.enum(ENTITY_TYPE_COLORS), tabMarkToneSchema]);

const worldTabMetaInputSchema = z.strictObject({
  title: z.string().min(1).max(WORLD_TAB_TITLE_MAX_LENGTH).optional(),
  icon: z.enum(WORLD_TAB_ICONS).optional(),
  color: tabColorSchema.optional(),
});

const worldTabInputSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('world'),
    worldId: entityIdSchema,
    section: z.enum(WORLD_SECTIONS),
  }),
  z.strictObject({
    kind: z.literal('entity'),
    worldId: entityIdSchema,
    entityId: entityIdSchema,
    meta: worldTabMetaInputSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('map'),
    worldId: entityIdSchema,
    mapId: entityIdSchema,
    meta: worldTabMetaInputSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('chapter'),
    worldId: entityIdSchema,
    bookId: entityIdSchema,
    chapterId: entityIdSchema,
    meta: worldTabMetaInputSchema.optional(),
  }),
]);

const worldTabsEntryInputSchema = z.strictObject({
  tabs: z.array(worldTabInputSchema).min(1).max(WORLD_TABS_MAX_TABS_PER_WORLD),
  activeKey: z.string().min(1).max(WORLD_TABS_ACTIVE_KEY_MAX_LENGTH),
});

/** Snapshot estricto de pestañas por mundo dentro de un parche. */
export const worldTabsInputSchema = z
  .strictObject({
    currentWorldId: entityIdSchema.nullable(),
    entries: z.record(entityIdSchema, worldTabsEntryInputSchema),
  })
  .refine(
    (value) => Object.keys(value.entries).length <= WORLD_TABS_MAX_WORLDS,
    { message: 'Demasiados mundos con pestañas guardadas.' },
  )
  .refine(
    (value) =>
      Object.entries(value.entries).every(([worldId, entry]) =>
        entry.tabs.every((tab) => tab.worldId === worldId),
      ),
    { message: 'Una pestaña no pertenece al mundo de su entrada.' },
  );

/** Parche estricto de `preferences:update`; al menos una clave. */
export const uiPreferencesPatchSchema = z
  .strictObject({
    theme: z.enum(THEME_PREFERENCES).optional(),
    density: z.enum(DENSITY_PREFERENCES).optional(),
    fontScale: z.enum(FONT_SCALE_PREFERENCES).optional(),
    railCollapsed: z.boolean().optional(),
    entityView: entityViewInputSchema.optional(),
    lastView: z.enum(PERSISTED_APP_VIEWS).optional(),
    recentLocation: recentLocationInputSchema.nullable().optional(),
    worldTabs: worldTabsInputSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'El parche de preferencias no puede estar vacío.',
  });

export type UiPreferencesPatchInput = z.infer<typeof uiPreferencesPatchSchema>;

const DEFAULT_ENTITY_VIEW: EntityViewPreferences = Object.freeze({
  propertiesOpen: true,
  propertiesWidth: PROPERTIES_WIDTH_DEFAULT,
  sections: Object.freeze({
    description: true,
    attributes: false,
    relations: false,
    resources: false,
  }),
});

const themeReadSchema = z.enum(THEME_PREFERENCES).catch('light');
const densityReadSchema = z.enum(DENSITY_PREFERENCES).catch('comfortable');
const fontScaleReadSchema = z.enum(FONT_SCALE_PREFERENCES).catch('normal');
const railReadSchema = z.boolean().catch(false);
const lastViewReadSchema = z.enum(PERSISTED_APP_VIEWS).catch('home');

const entityViewReadSchema = z
  .object({
    propertiesOpen: z.boolean().catch(true),
    propertiesWidth: z
      .number()
      .int()
      .min(PROPERTIES_WIDTH_MIN)
      .max(PROPERTIES_WIDTH_MAX)
      .catch(PROPERTIES_WIDTH_DEFAULT),
    sections: z
      .object({
        description: z.boolean().catch(true),
        attributes: z.boolean().catch(false),
        relations: z.boolean().catch(false),
        resources: z.boolean().catch(false),
      })
      .catch(DEFAULT_ENTITY_VIEW.sections),
  })
  .catch(DEFAULT_ENTITY_VIEW);

const recentLocationReadSchema = z
  .union([
    z.object({ kind: z.literal('world'), worldId: entityIdSchema }),
    z.object({
      kind: z.literal('entity'),
      worldId: entityIdSchema,
      entityId: entityIdSchema,
      entityName: z
        .string()
        .min(1)
        .max(ENTITY_NAME_MAX_LENGTH)
        .nullable()
        .catch(null),
    }),
  ])
  .nullable()
  .catch(null);

const worldTabReadSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('world'),
    worldId: entityIdSchema,
    section: z.enum(WORLD_SECTIONS).catch('summary'),
  }),
  z.object({
    kind: z.literal('entity'),
    worldId: entityIdSchema,
    entityId: entityIdSchema,
    // Se valida campo a campo al normalizar: una meta corrupta no invalida la
    // pestaña ni el resto del snapshot.
    meta: z.unknown().optional(),
  }),
  z.object({
    kind: z.literal('map'),
    worldId: entityIdSchema,
    mapId: entityIdSchema,
    meta: z.unknown().optional(),
  }),
  z.object({
    kind: z.literal('chapter'),
    worldId: entityIdSchema,
    bookId: entityIdSchema,
    chapterId: entityIdSchema,
    meta: z.unknown().optional(),
  }),
]);

type WorldTabReadValue = z.infer<typeof worldTabReadSchema>;

/**
 * Sanea los metadatos leídos campo a campo.
 *
 * Un título excesivo o un icono desconocido desaparecen sin arrastrar al resto
 * de la pestaña ni al resto del `meta`; si no queda ningún campo, no se guarda
 * el objeto vacío.
 */
function normalizeTabMeta(value: unknown): PersistedTabMeta | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }

  const meta = value as Record<string, unknown>;
  const title =
    typeof meta.title === 'string' &&
    meta.title.length > 0 &&
    meta.title.length <= WORLD_TAB_TITLE_MAX_LENGTH
      ? meta.title
      : undefined;
  const icon = isWorldTabIcon(meta.icon) ? meta.icon : undefined;
  const color = isWorldTabColor(meta.color) ? meta.color : undefined;

  const normalized: PersistedTabMeta = {
    ...(title === undefined ? {} : { title }),
    ...(icon === undefined ? {} : { icon }),
    ...(color === undefined ? {} : { color }),
  };

  return Object.keys(normalized).length === 0 ? undefined : normalized;
}

/** Sanea una pestaña leída: descarta metadatos inválidos y deja la identidad. */
function normalizeWorldTab(tab: WorldTabReadValue): PersistedWorldTab {
  if (tab.kind === 'world') {
    return { kind: 'world', worldId: tab.worldId, section: tab.section };
  }

  const meta = normalizeTabMeta(tab.meta);
  const base =
    tab.kind === 'entity'
      ? {
          kind: 'entity' as const,
          worldId: tab.worldId,
          entityId: tab.entityId,
        }
      : tab.kind === 'map'
        ? { kind: 'map' as const, worldId: tab.worldId, mapId: tab.mapId }
        : {
            kind: 'chapter' as const,
            worldId: tab.worldId,
            bookId: tab.bookId,
            chapterId: tab.chapterId,
          };

  return meta === undefined ? base : { ...base, meta };
}

const worldTabsEntryReadSchema = z.object({
  tabs: z.array(worldTabReadSchema).catch([]),
  activeKey: z.string().min(1).max(WORLD_TABS_ACTIVE_KEY_MAX_LENGTH).catch(''),
});

type WorldTabsEntryReadValue = z.infer<typeof worldTabsEntryReadSchema>;

interface WorldTabsReadValue {
  readonly currentWorldId: string | null;
  readonly entries: Readonly<Record<string, WorldTabsEntryReadValue | null>>;
}

/**
 * Sanea el snapshot leído sin reparar la base.
 *
 * Descarta entradas con clave que no es un mundo, pestañas de otro mundo y
 * entradas sin pestañas, y recorta a los límites del contrato. Si el mundo
 * actual no sobrevive, la selección vuelve a `null`.
 */
function normalizeWorldTabs(
  value: WorldTabsReadValue | null,
): WorldTabsPreference | null {
  if (value === null) {
    return null;
  }

  const entries: Record<string, WorldTabsEntry> = {};

  for (const [worldId, entry] of Object.entries(value.entries)) {
    if (
      entry === null ||
      entry.activeKey.length === 0 ||
      !UUID_V7_PATTERN.test(worldId)
    ) {
      continue;
    }

    const tabs = entry.tabs
      .filter((tab) => tab.worldId === worldId)
      .slice(0, WORLD_TABS_MAX_TABS_PER_WORLD)
      .map(normalizeWorldTab);

    if (tabs.length === 0) {
      continue;
    }

    entries[worldId] = { tabs, activeKey: entry.activeKey };

    if (Object.keys(entries).length >= WORLD_TABS_MAX_WORLDS) {
      break;
    }
  }

  return {
    currentWorldId:
      value.currentWorldId !== null &&
      Object.hasOwn(entries, value.currentWorldId)
        ? value.currentWorldId
        : null,
    entries,
  };
}

const worldTabsReadSchema = z
  .object({
    currentWorldId: entityIdSchema.nullable().catch(null),
    entries: z
      .record(z.string(), worldTabsEntryReadSchema.nullable().catch(null))
      .catch({}),
  })
  .nullable()
  .catch(null)
  .transform((value) => normalizeWorldTabs(value));

function readKey<T>(
  entries: ReadonlyMap<string, string>,
  key: string,
  schema: z.ZodType<T>,
  fallback: T,
): T {
  const raw = entries.get(key);

  if (raw === undefined) {
    return fallback;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return fallback;
  }

  const result = schema.safeParse(parsed);

  return result.success ? result.data : fallback;
}

/**
 * Convierte las filas crudas en un snapshot canónico.
 *
 * Las claves `ui.*` desconocidas se ignoran para permitir evolución futura; no
 * se lanzan errores por una fila inválida ni se reescribe nada.
 */
export function readStoredPreferences(
  entries: ReadonlyMap<string, string>,
): UiPreferences {
  const defaults = createDefaultUiPreferences();

  return {
    theme: readKey(
      entries,
      UI_PREFERENCE_KEYS.theme,
      themeReadSchema,
      defaults.theme,
    ),
    density: readKey(
      entries,
      UI_PREFERENCE_KEYS.density,
      densityReadSchema,
      defaults.density,
    ),
    fontScale: readKey(
      entries,
      UI_PREFERENCE_KEYS.fontScale,
      fontScaleReadSchema,
      defaults.fontScale,
    ),
    railCollapsed: readKey(
      entries,
      UI_PREFERENCE_KEYS.railCollapsed,
      railReadSchema,
      defaults.railCollapsed,
    ),
    entityView: readKey(
      entries,
      UI_PREFERENCE_KEYS.entityView,
      entityViewReadSchema,
      defaults.entityView,
    ),
    lastView: readKey(
      entries,
      UI_PREFERENCE_KEYS.lastView,
      lastViewReadSchema,
      defaults.lastView,
    ),
    recentLocation: readKey(
      entries,
      UI_PREFERENCE_KEYS.recentLocation,
      recentLocationReadSchema,
      defaults.recentLocation,
    ),
    worldTabs: readKey(
      entries,
      UI_PREFERENCE_KEYS.worldTabs,
      worldTabsReadSchema,
      defaults.worldTabs,
    ),
  };
}
