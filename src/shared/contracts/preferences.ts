/**
 * Contrato compartido de las preferencias de interfaz (#132).
 *
 * Es un módulo puro: no importa Electron, Node, Zod ni React. El proceso
 * principal valida las escrituras con Zod, el preload comprueba la forma de las
 * respuestas con estas guardas y el renderer consume los tipos y la fusión de
 * parches sin duplicar reglas.
 *
 * Las preferencias son de aplicación, no de mundo: viven en `app_settings` con
 * el prefijo reservado `ui.` y nunca se exportan con un mundo.
 */
import { ENTITY_NAME_MAX_LENGTH } from './entities';
import {
  ENTITY_TYPE_ICONS,
  isEntityTypeColor,
  type EntityTypeColor,
} from './entity-types';
import { UUID_V7_PATTERN } from '../entities/uuid';

/** Temas admitidos (ADR 0006). No existe el modo «sistema». */
export const THEME_PREFERENCES = ['light', 'dark'] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/** Densidad de la interfaz: espaciado cómodo o compacto. */
export const DENSITY_PREFERENCES = ['comfortable', 'compact'] as const;

export type DensityPreference = (typeof DENSITY_PREFERENCES)[number];

/** Presets de tamaño de texto; nunca cambian el tamaño raíz. */
export const FONT_SCALE_PREFERENCES = ['small', 'normal', 'large'] as const;

export type FontScalePreference = (typeof FONT_SCALE_PREFERENCES)[number];

/** Secciones plegables de la ficha, con identificadores estables. */
export const ENTITY_SECTION_IDS = [
  'description',
  'attributes',
  'relations',
  'resources',
] as const;

export type EntitySectionId = (typeof ENTITY_SECTION_IDS)[number];

/**
 * Secciones de la pestaña base de un mundo.
 *
 * Vive en `shared` para que el modelo de pestañas del shell y el contrato de
 * preferencias compartan los mismos literales: una sección nueva se añade una
 * sola vez y ambos lados la ven.
 */
export const WORLD_SECTIONS = [
  'summary',
  'entities',
  'maps',
  'graph',
  'writing',
] as const;

export type WorldSection = (typeof WORLD_SECTIONS)[number];

/** Ancho mínimo, máximo y por defecto del panel de propiedades, en píxeles. */
export const PROPERTIES_WIDTH_MIN = 280;
export const PROPERTIES_WIDTH_MAX = 360;
export const PROPERTIES_WIDTH_DEFAULT = 320;

/** Estado persistido de la vista de ficha (global, no por ficha). */
export interface EntityViewPreferences {
  readonly propertiesOpen: boolean;
  readonly propertiesWidth: number;
  readonly sections: Readonly<Record<EntitySectionId, boolean>>;
}

/** Cambios parciales admitidos sobre la vista de ficha. */
export interface EntityViewPatch {
  readonly propertiesOpen?: boolean | undefined;
  readonly propertiesWidth?: number | undefined;
  readonly sections?:
    Partial<Record<EntitySectionId, boolean | undefined>> | undefined;
}

/**
 * Vistas que se recuerdan como «última vista».
 *
 * `samples` queda fuera a propósito: es un banco interno de desarrollo y nunca
 * se persiste (regla transversal del contrato UI/UX).
 */
export const PERSISTED_APP_VIEWS = [
  'home',
  'worlds',
  'search',
  'world',
  'entities',
  'entity',
  'maps',
  'map',
  'trash',
  'settings',
] as const;

export type PersistedAppView = (typeof PERSISTED_APP_VIEWS)[number];

/**
 * Último mundo o ficha abierta para la tarjeta «Continuar».
 *
 * Una ficha se guarda con su nombre resuelto cuando se conoce; `null` indica
 * que todavía no se ha cargado y la interfaz muestra el texto de respaldo.
 */
export type RecentLocationPreference =
  | { readonly kind: 'world'; readonly worldId: string }
  | {
      readonly kind: 'entity';
      readonly worldId: string;
      readonly entityId: string;
      readonly entityName: string | null;
    };

/**
 * Límites del snapshot de pestañas.
 *
 * `app_settings` es una tabla clave-valor y esta preferencia se reescribe
 * entera en cada parche: acotar mundos y pestañas evita que un uso prolongado
 * infle la fila. Lo que excede los límites se descarta al leer.
 */
export const WORLD_TABS_MAX_WORLDS = 50;
export const WORLD_TABS_MAX_TABS_PER_WORLD = 20;
export const WORLD_TABS_ACTIVE_KEY_MAX_LENGTH = 120;

/** Longitud máxima del título persistido de una pestaña. */
export const WORLD_TAB_TITLE_MAX_LENGTH = 120;

/**
 * Iconos admitidos en los metadatos de una pestaña.
 *
 * Une los iconos propios del shell (mundo, mapa y capítulo) con el catálogo de
 * tipos de ficha: el contrato valida el mismo conjunto que pinta la interfaz.
 */
export const WORLD_TAB_ICONS = [
  'world',
  'map',
  'chapter',
  ...ENTITY_TYPE_ICONS,
] as const;

export type WorldTabIcon = (typeof WORLD_TAB_ICONS)[number];

/**
 * Tonos de marca admitidos como color de pestaña (mundo o mapa).
 *
 * Espeja `WorldMarkTone` del renderer: el contrato compartido no puede
 * importar un módulo de interfaz, así que fija aquí el rango numérico.
 */
export const WORLD_TAB_MARK_TONES = [0, 1, 2, 3] as const;

export type WorldTabMarkTone = (typeof WORLD_TAB_MARK_TONES)[number];

/** Color admitido de una pestaña: tono de marca o color de tipo de ficha. */
export type WorldTabColor = EntityTypeColor | WorldTabMarkTone;

/**
 * Metadatos de presentación persistidos de una pestaña.
 *
 * Todos los campos son opcionales: un snapshot antiguo sin `meta` sigue siendo
 * válido y se lee como vacío. Los valores están acotados para que un snapshot
 * manipulado no meta datos arbitrarios en la interfaz.
 */
export interface PersistedTabMeta {
  /** Nombre visible de la ficha o del mapa. */
  readonly title?: string | undefined;
  /** Icono del shell o del tipo de la ficha. */
  readonly icon?: WorldTabIcon | undefined;
  /** Tono de marca del mundo/mapa o color del tipo de la ficha. */
  readonly color?: WorldTabColor | undefined;
}

/**
 * Pestaña persistida.
 *
 * Es la réplica serializable del modelo del shell: la pestaña base guarda su
 * sección, la ficha su `entityId`, el mapa su `mapId` y el capítulo su `bookId`
 * y `chapterId` (un capítulo no existe sin libro). Todas llevan `worldId` para
 * que una entrada no mezcle pestañas de mundos distintos. Las pestañas de
 * documento conservan además sus metadatos de presentación, para que al
 * reabrirlas muestren su nombre e icono desde el primer render.
 */
export type PersistedWorldTab =
  | {
      readonly kind: 'world';
      readonly worldId: string;
      readonly section: WorldSection;
    }
  | {
      readonly kind: 'entity';
      readonly worldId: string;
      readonly entityId: string;
      readonly meta?: PersistedTabMeta | undefined;
    }
  | {
      readonly kind: 'map';
      readonly worldId: string;
      readonly mapId: string;
      readonly meta?: PersistedTabMeta | undefined;
    }
  | {
      readonly kind: 'chapter';
      readonly worldId: string;
      readonly bookId: string;
      readonly chapterId: string;
      readonly meta?: PersistedTabMeta | undefined;
    };

/** Pestañas guardadas de un mundo y la clave de la activa. */
export interface WorldTabsEntry {
  readonly tabs: readonly PersistedWorldTab[];
  readonly activeKey: string;
}

/**
 * Snapshot serializable de pestañas por mundo.
 *
 * `entries` se indexa por id de mundo y `currentWorldId` recuerda el último
 * mundo seleccionado. El parche reemplaza el snapshot completo: no hay merge
 * profundo entre mundos ni entre pestañas.
 */
export interface WorldTabsPreference {
  readonly currentWorldId: string | null;
  readonly entries: Readonly<Record<string, WorldTabsEntry>>;
}

/** Snapshot completo de preferencias de interfaz. */
export interface UiPreferences {
  readonly theme: ThemePreference;
  readonly density: DensityPreference;
  readonly fontScale: FontScalePreference;
  readonly railCollapsed: boolean;
  readonly entityView: EntityViewPreferences;
  readonly lastView: PersistedAppView;
  readonly recentLocation: RecentLocationPreference | null;
  readonly worldTabs: WorldTabsPreference | null;
}

/** Parche parcial: las claves ausentes conservan su valor actual. */
export interface UiPreferencesPatch {
  readonly theme?: ThemePreference | undefined;
  readonly density?: DensityPreference | undefined;
  readonly fontScale?: FontScalePreference | undefined;
  readonly railCollapsed?: boolean | undefined;
  readonly entityView?: EntityViewPatch | undefined;
  readonly lastView?: PersistedAppView | undefined;
  readonly recentLocation?: RecentLocationPreference | null | undefined;
  readonly worldTabs?: WorldTabsPreference | null | undefined;
}

const DEFAULT_SECTIONS: Readonly<Record<EntitySectionId, boolean>> =
  Object.freeze({
    description: true,
    attributes: false,
    relations: false,
    resources: false,
  });

const DEFAULT_ENTITY_VIEW: EntityViewPreferences = Object.freeze({
  propertiesOpen: true,
  propertiesWidth: PROPERTIES_WIDTH_DEFAULT,
  sections: DEFAULT_SECTIONS,
});

/** Valores por defecto canónicos, congelados para evitar mutaciones. */
export const DEFAULT_UI_PREFERENCES: UiPreferences = Object.freeze({
  theme: 'light',
  density: 'comfortable',
  fontScale: 'normal',
  railCollapsed: false,
  entityView: DEFAULT_ENTITY_VIEW,
  lastView: 'home',
  recentLocation: null,
  worldTabs: null,
});

/** Crea una copia mutable de los valores por defecto. */
export function createDefaultUiPreferences(): UiPreferences {
  return {
    theme: 'light',
    density: 'comfortable',
    fontScale: 'normal',
    railCollapsed: false,
    entityView: {
      propertiesOpen: true,
      propertiesWidth: PROPERTIES_WIDTH_DEFAULT,
      sections: { ...DEFAULT_SECTIONS },
    },
    lastView: 'home',
    recentLocation: null,
    worldTabs: null,
  };
}

/**
 * Normaliza el ancho del panel.
 *
 * Redondea al píxel entero y lo limita a 280–360. Un valor no finito vuelve al
 * ancho por defecto en lugar de propagar `NaN` al estilo.
 */
export function clampPropertiesWidth(value: number): number {
  if (!Number.isFinite(value)) {
    return PROPERTIES_WIDTH_DEFAULT;
  }

  return Math.min(
    PROPERTIES_WIDTH_MAX,
    Math.max(PROPERTIES_WIDTH_MIN, Math.round(value)),
  );
}

/** Fusiona un parche de la vista de ficha sin mutar el estado actual. */
export function applyEntityViewPatch(
  current: EntityViewPreferences,
  patch: EntityViewPatch,
): EntityViewPreferences {
  const sections: Record<EntitySectionId, boolean> = { ...current.sections };

  if (patch.sections !== undefined) {
    for (const id of ENTITY_SECTION_IDS) {
      const value = patch.sections[id];

      if (value !== undefined) {
        sections[id] = value;
      }
    }
  }

  return {
    propertiesOpen: patch.propertiesOpen ?? current.propertiesOpen,
    propertiesWidth:
      patch.propertiesWidth === undefined
        ? current.propertiesWidth
        : clampPropertiesWidth(patch.propertiesWidth),
    sections,
  };
}

/**
 * Fusiona un parche de preferencias sin mutar el estado actual.
 *
 * `recentLocation: null` es un valor explícito (borra el destino) y no se
 * confunde con una clave ausente. `worldTabs` se reemplaza entero: no hay
 * merge profundo entre mundos ni entre pestañas.
 */
export function applyUiPreferencesPatch(
  current: UiPreferences,
  patch: UiPreferencesPatch,
): UiPreferences {
  return {
    theme: patch.theme ?? current.theme,
    density: patch.density ?? current.density,
    fontScale: patch.fontScale ?? current.fontScale,
    railCollapsed: patch.railCollapsed ?? current.railCollapsed,
    entityView:
      patch.entityView === undefined
        ? current.entityView
        : applyEntityViewPatch(current.entityView, patch.entityView),
    lastView: patch.lastView ?? current.lastView,
    recentLocation:
      patch.recentLocation === undefined
        ? current.recentLocation
        : patch.recentLocation,
    // Reemplazo completo a propósito: un parche de pestañas nunca mezcla
    // mundos ni pestañas con el snapshot anterior. `null` borra el snapshot.
    worldTabs:
      patch.worldTabs === undefined ? current.worldTabs : patch.worldTabs,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  const actual = Object.keys(value);

  return (
    actual.length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

/** Indica si un valor es un tema admitido. */
export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === 'string' &&
    (THEME_PREFERENCES as readonly string[]).includes(value)
  );
}

/** Indica si un valor es una densidad admitida. */
export function isDensityPreference(
  value: unknown,
): value is DensityPreference {
  return (
    typeof value === 'string' &&
    (DENSITY_PREFERENCES as readonly string[]).includes(value)
  );
}

/** Indica si un valor es un tamaño de texto admitido. */
export function isFontScalePreference(
  value: unknown,
): value is FontScalePreference {
  return (
    typeof value === 'string' &&
    (FONT_SCALE_PREFERENCES as readonly string[]).includes(value)
  );
}

/** Indica si un valor es una vista persistible. */
export function isPersistedAppView(value: unknown): value is PersistedAppView {
  return (
    typeof value === 'string' &&
    (PERSISTED_APP_VIEWS as readonly string[]).includes(value)
  );
}

/** Indica si un valor es una sección de mundo admitida. */
export function isWorldSection(value: unknown): value is WorldSection {
  return (
    typeof value === 'string' &&
    (WORLD_SECTIONS as readonly string[]).includes(value)
  );
}

/** Indica si un valor es un icono de pestaña admitido. */
export function isWorldTabIcon(value: unknown): value is WorldTabIcon {
  return (
    typeof value === 'string' &&
    (WORLD_TAB_ICONS as readonly string[]).includes(value)
  );
}

/** Indica si un valor es un tono de marca admitido. */
export function isWorldTabMarkTone(value: unknown): value is WorldTabMarkTone {
  return (
    typeof value === 'number' &&
    (WORLD_TAB_MARK_TONES as readonly number[]).includes(value)
  );
}

/** Indica si un valor es un color de pestaña admitido. */
export function isWorldTabColor(value: unknown): value is WorldTabColor {
  return isWorldTabMarkTone(value) || isEntityTypeColor(value);
}

const TAB_META_KEYS = ['title', 'icon', 'color'] as const;

/**
 * Comprueba la forma estricta de los metadatos de una pestaña.
 *
 * Cada campo es opcional, pero si está debe caber en su catálogo o límite: un
 * icono desconocido o un título excesivo invalidan el `meta` entero.
 */
export function isPersistedTabMeta(value: unknown): value is PersistedTabMeta {
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) => !(TAB_META_KEYS as readonly string[]).includes(key),
    )
  ) {
    return false;
  }

  return (
    (value.title === undefined ||
      (typeof value.title === 'string' &&
        value.title.length > 0 &&
        value.title.length <= WORLD_TAB_TITLE_MAX_LENGTH)) &&
    (value.icon === undefined || isWorldTabIcon(value.icon)) &&
    (value.color === undefined || isWorldTabColor(value.color))
  );
}

/** Comprueba la forma estricta de la vista de ficha. */
export function isEntityViewPreferences(
  value: unknown,
): value is EntityViewPreferences {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['propertiesOpen', 'propertiesWidth', 'sections'])
  ) {
    return false;
  }

  const sections = value.sections;

  if (
    typeof value.propertiesOpen !== 'boolean' ||
    typeof value.propertiesWidth !== 'number' ||
    !Number.isInteger(value.propertiesWidth) ||
    value.propertiesWidth < PROPERTIES_WIDTH_MIN ||
    value.propertiesWidth > PROPERTIES_WIDTH_MAX ||
    !isRecord(sections) ||
    !hasExactKeys(sections, ENTITY_SECTION_IDS)
  ) {
    return false;
  }

  return ENTITY_SECTION_IDS.every((id) => typeof sections[id] === 'boolean');
}

/** Comprueba la forma estricta del último destino. */
export function isRecentLocationPreference(
  value: unknown,
): value is RecentLocationPreference {
  if (!isRecord(value)) {
    return false;
  }

  if (value.kind === 'world') {
    return (
      hasExactKeys(value, ['kind', 'worldId']) &&
      typeof value.worldId === 'string' &&
      UUID_V7_PATTERN.test(value.worldId)
    );
  }

  if (value.kind === 'entity') {
    return (
      hasExactKeys(value, ['kind', 'worldId', 'entityId', 'entityName']) &&
      typeof value.worldId === 'string' &&
      UUID_V7_PATTERN.test(value.worldId) &&
      typeof value.entityId === 'string' &&
      UUID_V7_PATTERN.test(value.entityId) &&
      (value.entityName === null ||
        (typeof value.entityName === 'string' &&
          value.entityName.length > 0 &&
          value.entityName.length <= ENTITY_NAME_MAX_LENGTH))
    );
  }

  return false;
}

/**
 * Comprueba las claves obligatorias admitiendo `meta` como clave opcional.
 *
 * Las pestañas de documento pueden llevar metadatos, pero ninguna otra clave
 * extra: la forma sigue siendo estricta.
 */
function hasTabKeys(
  value: Record<string, unknown>,
  required: readonly string[],
): boolean {
  const actual = Object.keys(value);

  return (
    required.every((key) => Object.hasOwn(value, key)) &&
    actual.every((key) => key === 'meta' || required.includes(key))
  );
}

/** Comprueba la forma estricta de una pestaña persistida. */
export function isPersistedWorldTab(
  value: unknown,
): value is PersistedWorldTab {
  if (!isRecord(value)) {
    return false;
  }

  const worldId = value.worldId;

  if (typeof worldId !== 'string' || !UUID_V7_PATTERN.test(worldId)) {
    return false;
  }

  switch (value.kind) {
    case 'world':
      return (
        hasExactKeys(value, ['kind', 'worldId', 'section']) &&
        isWorldSection(value.section)
      );
    case 'entity':
      return (
        hasTabKeys(value, ['kind', 'worldId', 'entityId']) &&
        typeof value.entityId === 'string' &&
        UUID_V7_PATTERN.test(value.entityId) &&
        (value.meta === undefined || isPersistedTabMeta(value.meta))
      );
    case 'map':
      return (
        hasTabKeys(value, ['kind', 'worldId', 'mapId']) &&
        typeof value.mapId === 'string' &&
        UUID_V7_PATTERN.test(value.mapId) &&
        (value.meta === undefined || isPersistedTabMeta(value.meta))
      );
    case 'chapter':
      return (
        hasTabKeys(value, ['kind', 'worldId', 'bookId', 'chapterId']) &&
        typeof value.bookId === 'string' &&
        UUID_V7_PATTERN.test(value.bookId) &&
        typeof value.chapterId === 'string' &&
        UUID_V7_PATTERN.test(value.chapterId) &&
        (value.meta === undefined || isPersistedTabMeta(value.meta))
      );
    default:
      return false;
  }
}

/**
 * Comprueba la forma estricta de las pestañas de un mundo.
 *
 * Si se conoce el `worldId` de la entrada, toda pestaña debe pertenecer a él:
 * una pestaña de otro mundo no se puede restaurar sin mezclar espacios.
 */
export function isWorldTabsEntry(
  value: unknown,
  worldId?: string,
): value is WorldTabsEntry {
  if (!isRecord(value) || !hasExactKeys(value, ['tabs', 'activeKey'])) {
    return false;
  }

  const tabs = value.tabs;

  if (
    !Array.isArray(tabs) ||
    tabs.length === 0 ||
    tabs.length > WORLD_TABS_MAX_TABS_PER_WORLD
  ) {
    return false;
  }

  if (
    typeof value.activeKey !== 'string' ||
    value.activeKey.length === 0 ||
    value.activeKey.length > WORLD_TABS_ACTIVE_KEY_MAX_LENGTH
  ) {
    return false;
  }

  return tabs.every(
    (tab) =>
      isPersistedWorldTab(tab) &&
      (worldId === undefined || tab.worldId === worldId),
  );
}

/** Comprueba la forma estricta del snapshot de pestañas por mundo. */
export function isWorldTabsPreference(
  value: unknown,
): value is WorldTabsPreference {
  if (!isRecord(value) || !hasExactKeys(value, ['currentWorldId', 'entries'])) {
    return false;
  }

  const currentWorldId = value.currentWorldId;

  if (
    currentWorldId !== null &&
    (typeof currentWorldId !== 'string' ||
      !UUID_V7_PATTERN.test(currentWorldId))
  ) {
    return false;
  }

  const entries = value.entries;

  if (!isRecord(entries)) {
    return false;
  }

  const worldIds = Object.keys(entries);

  return (
    worldIds.length <= WORLD_TABS_MAX_WORLDS &&
    worldIds.every(
      (worldId) =>
        UUID_V7_PATTERN.test(worldId) &&
        isWorldTabsEntry(entries[worldId], worldId),
    )
  );
}

/**
 * Guarda estricta del snapshot de preferencias.
 *
 * La usa el preload para no reenviar una respuesta manipulada o de otra
 * versión. Cualquier clave extra o valor fuera de rango se rechaza.
 */
export function isUiPreferences(value: unknown): value is UiPreferences {
  if (!isRecord(value)) {
    return false;
  }

  if (
    !hasExactKeys(value, [
      'theme',
      'density',
      'fontScale',
      'railCollapsed',
      'entityView',
      'lastView',
      'recentLocation',
      'worldTabs',
    ])
  ) {
    return false;
  }

  return (
    isThemePreference(value.theme) &&
    isDensityPreference(value.density) &&
    isFontScalePreference(value.fontScale) &&
    typeof value.railCollapsed === 'boolean' &&
    isEntityViewPreferences(value.entityView) &&
    isPersistedAppView(value.lastView) &&
    (value.recentLocation === null ||
      isRecentLocationPreference(value.recentLocation)) &&
    (value.worldTabs === null || isWorldTabsPreference(value.worldTabs))
  );
}
