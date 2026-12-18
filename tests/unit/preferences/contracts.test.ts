import { describe, expect, it } from 'vitest';

import {
  DEFAULT_UI_PREFERENCES,
  PROPERTIES_WIDTH_DEFAULT,
  PROPERTIES_WIDTH_MAX,
  PROPERTIES_WIDTH_MIN,
  WORLD_TABS_ACTIVE_KEY_MAX_LENGTH,
  WORLD_TABS_MAX_TABS_PER_WORLD,
  WORLD_TABS_MAX_WORLDS,
  WORLD_TAB_TITLE_MAX_LENGTH,
  applyEntityViewPatch,
  applyUiPreferencesPatch,
  clampPropertiesWidth,
  createDefaultUiPreferences,
  isPersistedAppView,
  isUiPreferences,
  isWorldTabsPreference,
  type UiPreferences,
  type WorldTabsPreference,
} from '@/shared/contracts/preferences';

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const ENTITY_ID = '01900000-0000-7000-8000-000000000002';
const MAP_ID = '01900000-0000-7000-8000-000000000003';
const OTHER_WORLD_ID = '01900000-0000-7000-8000-000000000004';
const BOOK_ID = '01900000-0000-7000-8000-000000000005';
const CHAPTER_ID = '01900000-0000-7000-8000-000000000006';

const EMPTY_WORLD_TABS: WorldTabsPreference = {
  currentWorldId: null,
  entries: {},
};

function worldIdAt(index: number): string {
  return `01900000-0000-7000-8000-${String(index).padStart(12, '0')}`;
}

function createWorldTabs(): WorldTabsPreference {
  return {
    currentWorldId: WORLD_ID,
    entries: {
      [WORLD_ID]: {
        tabs: [
          { kind: 'world', worldId: WORLD_ID, section: 'entities' },
          {
            kind: 'entity',
            worldId: WORLD_ID,
            entityId: ENTITY_ID,
            meta: {
              title: 'Mara Viento',
              icon: 'user-round',
              color: 'moss',
            },
          },
          {
            kind: 'map',
            worldId: WORLD_ID,
            mapId: MAP_ID,
            meta: { title: 'Costa Norte', icon: 'map', color: 2 },
          },
          {
            kind: 'chapter',
            worldId: WORLD_ID,
            bookId: BOOK_ID,
            chapterId: CHAPTER_ID,
            meta: { title: 'Capítulo I', icon: 'chapter', color: 'moss' },
          },
        ],
        activeKey: `entity:${WORLD_ID}:${ENTITY_ID}`,
      },
      [OTHER_WORLD_ID]: {
        tabs: [{ kind: 'world', worldId: OTHER_WORLD_ID, section: 'summary' }],
        activeKey: `world:${OTHER_WORLD_ID}`,
      },
    },
  };
}

function createPreferences(
  overrides: Partial<UiPreferences> = {},
): UiPreferences {
  return { ...createDefaultUiPreferences(), ...overrides };
}

describe('contrato de preferencias', () => {
  it('congela los valores por defecto y devuelve copias mutables', () => {
    expect(Object.isFrozen(DEFAULT_UI_PREFERENCES)).toBe(true);
    expect(Object.isFrozen(DEFAULT_UI_PREFERENCES.entityView)).toBe(true);
    expect(Object.isFrozen(DEFAULT_UI_PREFERENCES.entityView.sections)).toBe(
      true,
    );

    const copy = createDefaultUiPreferences();

    expect(copy).toEqual(DEFAULT_UI_PREFERENCES);
    expect(copy).not.toBe(DEFAULT_UI_PREFERENCES);
    expect(copy.entityView).not.toBe(DEFAULT_UI_PREFERENCES.entityView);
    expect(copy.entityView.sections).not.toBe(
      DEFAULT_UI_PREFERENCES.entityView.sections,
    );
  });

  it('parte de densidad cómoda y tamaño normal', () => {
    expect(DEFAULT_UI_PREFERENCES.density).toBe('comfortable');
    expect(DEFAULT_UI_PREFERENCES.fontScale).toBe('normal');
    expect(createDefaultUiPreferences()).toMatchObject({
      density: 'comfortable',
      fontScale: 'normal',
    });
  });

  it('normaliza el ancho con redondeo y límites', () => {
    expect(clampPropertiesWidth(279)).toBe(PROPERTIES_WIDTH_MIN);
    expect(clampPropertiesWidth(361)).toBe(PROPERTIES_WIDTH_MAX);
    expect(clampPropertiesWidth(320.4)).toBe(320);
    expect(clampPropertiesWidth(319.6)).toBe(320);
    expect(clampPropertiesWidth(Number.NaN)).toBe(PROPERTIES_WIDTH_DEFAULT);
    expect(clampPropertiesWidth(Number.POSITIVE_INFINITY)).toBe(
      PROPERTIES_WIDTH_DEFAULT,
    );
  });

  it('fusiona parches sin mutar el estado actual', () => {
    const current = createPreferences();
    const snapshot = structuredClone(current);
    const next = applyUiPreferencesPatch(current, {
      theme: 'dark',
      entityView: {
        propertiesOpen: false,
        propertiesWidth: 999,
        sections: { relations: true },
      },
      lastView: 'world',
      recentLocation: { kind: 'world', worldId: WORLD_ID },
    });

    expect(next.theme).toBe('dark');
    expect(next.railCollapsed).toBe(false);
    expect(next.density).toBe('comfortable');
    expect(next.fontScale).toBe('normal');
    expect(next.entityView.propertiesOpen).toBe(false);
    expect(next.entityView.propertiesWidth).toBe(PROPERTIES_WIDTH_MAX);
    expect(next.entityView.sections).toEqual({
      description: true,
      attributes: false,
      relations: true,
      resources: false,
    });
    expect(next.lastView).toBe('world');
    expect(next.recentLocation).toEqual({ kind: 'world', worldId: WORLD_ID });
    expect(current).toEqual(snapshot);
  });

  it('fusiona densidad y tamaño de texto sin tocar el resto', () => {
    const current = createPreferences();
    const next = applyUiPreferencesPatch(current, {
      density: 'compact',
      fontScale: 'large',
    });

    expect(next.density).toBe('compact');
    expect(next.fontScale).toBe('large');
    expect(next.theme).toBe(current.theme);
    expect(next.entityView).toBe(current.entityView);
  });

  it('distingue un destino borrado de una clave ausente', () => {
    const current = createPreferences({
      recentLocation: { kind: 'world', worldId: WORLD_ID },
    });

    expect(
      applyUiPreferencesPatch(current, { railCollapsed: true }).recentLocation,
    ).toEqual({ kind: 'world', worldId: WORLD_ID });
    expect(
      applyUiPreferencesPatch(current, { recentLocation: null }).recentLocation,
    ).toBeNull();
  });

  it('fusiona la vista de ficha sin mutar secciones', () => {
    const current = createDefaultUiPreferences().entityView;
    const next = applyEntityViewPatch(current, {
      sections: { description: false, resources: true },
    });

    expect(next.sections).toEqual({
      description: false,
      attributes: false,
      relations: false,
      resources: true,
    });
    expect(current.sections.description).toBe(true);
  });

  it('reconoce solo vistas persistibles', () => {
    for (const view of [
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
    ]) {
      expect(isPersistedAppView(view), view).toBe(true);
    }

    expect(isPersistedAppView('samples')).toBe(false);
    expect(isPersistedAppView('graph')).toBe(false);
    expect(isPersistedAppView('desconocida')).toBe(false);
    expect(isPersistedAppView(null)).toBe(false);
  });

  it('acepta un snapshot completo y rechaza claves extra o valores inválidos', () => {
    const valid = createPreferences();

    expect(isUiPreferences(valid)).toBe(true);
    expect(
      isUiPreferences({
        ...valid,
        recentLocation: {
          kind: 'entity',
          worldId: WORLD_ID,
          entityId: ENTITY_ID,
          entityName: null,
        },
      }),
    ).toBe(true);

    for (const invalid of [
      null,
      [],
      { ...valid, extra: true },
      { ...valid, theme: 'sepia' },
      { ...valid, railCollapsed: 'yes' },
      { ...valid, density: 'amplia' },
      { ...valid, fontScale: 'gigante' },
      { ...valid, lastView: 'samples' },
      {
        ...valid,
        entityView: { ...valid.entityView, propertiesWidth: 999 },
      },
      {
        ...valid,
        entityView: {
          ...valid.entityView,
          sections: { description: true },
        },
      },
      {
        ...valid,
        entityView: {
          ...valid.entityView,
          sections: { ...valid.entityView.sections, extra: true },
        },
      },
      { ...valid, recentLocation: { kind: 'world', worldId: 'world-1' } },
      {
        ...valid,
        recentLocation: {
          kind: 'entity',
          worldId: WORLD_ID,
          entityId: ENTITY_ID,
        },
      },
      {
        ...valid,
        recentLocation: {
          kind: 'entity',
          worldId: WORLD_ID,
          entityId: ENTITY_ID,
          entityName: '',
        },
      },
      {
        ...valid,
        recentLocation: {
          kind: 'entity',
          worldId: WORLD_ID,
          entityId: ENTITY_ID,
          entityName: 'x'.repeat(121),
        },
      },
    ]) {
      expect(isUiPreferences(invalid), JSON.stringify(invalid)).toBe(false);
    }
  });

  it('hace round-trip de worldTabs vacío y con varios mundos', () => {
    for (const worldTabs of [EMPTY_WORLD_TABS, createWorldTabs()]) {
      const preferences = createPreferences({ worldTabs });
      const roundTrip = JSON.parse(
        JSON.stringify(preferences),
      ) as UiPreferences;

      expect(isUiPreferences(roundTrip)).toBe(true);
      expect(roundTrip.worldTabs).toEqual(worldTabs);
    }
  });

  it('acepta una pestaña de capítulo con su libro y metadatos', () => {
    const worldTabs: WorldTabsPreference = {
      currentWorldId: WORLD_ID,
      entries: {
        [WORLD_ID]: {
          tabs: [
            { kind: 'world', worldId: WORLD_ID, section: 'writing' },
            {
              kind: 'chapter',
              worldId: WORLD_ID,
              bookId: BOOK_ID,
              chapterId: CHAPTER_ID,
              meta: { title: 'Capítulo I', icon: 'chapter' },
            },
          ],
          activeKey: `chapter:${WORLD_ID}:${BOOK_ID}:${CHAPTER_ID}`,
        },
      },
    };

    expect(isWorldTabsPreference(worldTabs)).toBe(true);
    expect(isUiPreferences(createPreferences({ worldTabs }))).toBe(true);
  });

  it('sigue hidratando snapshots antiguos de ficha y mapa', () => {
    const legacy: WorldTabsPreference = {
      currentWorldId: WORLD_ID,
      entries: {
        [WORLD_ID]: {
          tabs: [
            { kind: 'world', worldId: WORLD_ID, section: 'entities' },
            { kind: 'entity', worldId: WORLD_ID, entityId: ENTITY_ID },
            { kind: 'map', worldId: WORLD_ID, mapId: MAP_ID },
          ],
          activeKey: `map:${WORLD_ID}:${MAP_ID}`,
        },
      },
    };

    expect(isWorldTabsPreference(legacy)).toBe(true);
    expect(isUiPreferences(createPreferences({ worldTabs: legacy }))).toBe(
      true,
    );
  });

  it.each([
    {
      kind: 'chapter',
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
    },
    {
      kind: 'chapter',
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: 'no-es-un-uuid',
    },
    {
      kind: 'chapter',
      worldId: WORLD_ID,
      bookId: BOOK_ID,
      chapterId: CHAPTER_ID,
      meta: { icon: 'desconocido' },
    },
  ])('rechaza un capítulo inválido %#', (chapter) => {
    const worldTabs = {
      currentWorldId: null,
      entries: {
        [WORLD_ID]: {
          tabs: [chapter],
          activeKey: `chapter:${WORLD_ID}:${BOOK_ID}:${CHAPTER_ID}`,
        },
      },
    };

    expect(isWorldTabsPreference(worldTabs)).toBe(false);
  });

  it.each(['graph', 'writing'] as const)(
    'acepta %s como sección base del mundo',
    (section) => {
      const worldTabs: WorldTabsPreference = {
        currentWorldId: WORLD_ID,
        entries: {
          [WORLD_ID]: {
            tabs: [{ kind: 'world', worldId: WORLD_ID, section }],
            activeKey: `world:${WORLD_ID}`,
          },
        },
      };

      expect(isWorldTabsPreference(worldTabs)).toBe(true);
      expect(isUiPreferences(createPreferences({ worldTabs }))).toBe(true);
    },
  );

  it('rechaza una sección base desconocida', () => {
    expect(
      isWorldTabsPreference({
        currentWorldId: WORLD_ID,
        entries: {
          [WORLD_ID]: {
            tabs: [
              { kind: 'world', worldId: WORLD_ID, section: 'desconocida' },
            ],
            activeKey: `world:${WORLD_ID}`,
          },
        },
      }),
    ).toBe(false);
  });

  it('reemplaza el snapshot de pestañas completo y null lo borra', () => {
    const current = createPreferences({ worldTabs: createWorldTabs() });

    expect(
      applyUiPreferencesPatch(current, { theme: 'dark' }).worldTabs,
    ).toEqual(createWorldTabs());
    expect(
      applyUiPreferencesPatch(current, { worldTabs: EMPTY_WORLD_TABS })
        .worldTabs,
    ).toEqual(EMPTY_WORLD_TABS);
    expect(
      applyUiPreferencesPatch(current, { worldTabs: null }).worldTabs,
    ).toBeNull();
  });

  it('rechaza snapshots de pestañas inválidos', () => {
    const valid = createPreferences({ worldTabs: createWorldTabs() });
    const entry = createWorldTabs().entries[WORLD_ID];
    const baseTab = {
      kind: 'world',
      worldId: WORLD_ID,
      section: 'summary',
    } as const;

    expect(entry).toBeDefined();
    expect(isWorldTabsPreference(EMPTY_WORLD_TABS)).toBe(true);
    expect(isWorldTabsPreference(createWorldTabs())).toBe(true);

    const tooManyWorlds = {
      currentWorldId: null,
      entries: Object.fromEntries(
        Array.from({ length: WORLD_TABS_MAX_WORLDS + 1 }, (_, index) => {
          const worldId = worldIdAt(index);

          return [
            worldId,
            {
              tabs: [{ kind: 'world', worldId, section: 'summary' }],
              activeKey: `world:${worldId}`,
            },
          ];
        }),
      ),
    };

    for (const invalid of [
      { ...EMPTY_WORLD_TABS, extra: true },
      { currentWorldId: 'world-1', entries: {} },
      { currentWorldId: null, entries: { 'no-es-un-mundo': entry } },
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            tabs: [{ kind: 'world', worldId: WORLD_ID }],
          },
        },
      },
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            tabs: [
              { kind: 'world', worldId: WORLD_ID, section: 'desconocida' },
            ],
          },
        },
      },
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            tabs: [{ kind: 'entity', worldId: WORLD_ID }],
          },
        },
      },
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            tabs: [{ ...baseTab, worldId: OTHER_WORLD_ID }],
          },
        },
      },
      { currentWorldId: null, entries: { [WORLD_ID]: { ...entry, tabs: [] } } },
      {
        currentWorldId: null,
        entries: { [WORLD_ID]: { ...entry, activeKey: '' } },
      },
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            activeKey: 'x'.repeat(WORLD_TABS_ACTIVE_KEY_MAX_LENGTH + 1),
          },
        },
      },
      {
        currentWorldId: null,
        entries: { [WORLD_ID]: { ...entry, extra: true } },
      },
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            tabs: [
              {
                kind: 'entity',
                worldId: WORLD_ID,
                entityId: ENTITY_ID,
                meta: { title: 'x'.repeat(WORLD_TAB_TITLE_MAX_LENGTH + 1) },
              },
            ],
          },
        },
      },
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            tabs: [
              {
                kind: 'map',
                worldId: WORLD_ID,
                mapId: MAP_ID,
                meta: { icon: 'desconocido' },
              },
            ],
          },
        },
      },
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            tabs: [
              {
                kind: 'entity',
                worldId: WORLD_ID,
                entityId: ENTITY_ID,
                meta: { color: 'rosa' },
              },
            ],
          },
        },
      },
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            tabs: [
              {
                kind: 'entity',
                worldId: WORLD_ID,
                entityId: ENTITY_ID,
                meta: { extra: true },
              },
            ],
          },
        },
      },
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            tabs: [
              {
                kind: 'entity',
                worldId: WORLD_ID,
                entityId: ENTITY_ID,
                meta: 'no-es-objeto',
              },
            ],
          },
        },
      },
      tooManyWorlds,
      {
        currentWorldId: null,
        entries: {
          [WORLD_ID]: {
            ...entry,
            tabs: Array.from(
              { length: WORLD_TABS_MAX_TABS_PER_WORLD + 1 },
              () => baseTab,
            ),
          },
        },
      },
    ]) {
      expect(isWorldTabsPreference(invalid), JSON.stringify(invalid)).toBe(
        false,
      );
      expect(
        isUiPreferences({ ...valid, worldTabs: invalid }),
        JSON.stringify(invalid),
      ).toBe(false);
    }
  });
});
