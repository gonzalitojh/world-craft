import { describe, expect, it } from 'vitest';

import {
  readStoredPreferences,
  uiPreferencesPatchSchema,
} from '@/main/preferences/validation';
import { UI_PREFERENCE_KEYS } from '@/main/preferences/keys';
import {
  WORLD_TABS_MAX_TABS_PER_WORLD,
  WORLD_TABS_MAX_WORLDS,
  WORLD_TAB_TITLE_MAX_LENGTH,
  createDefaultUiPreferences,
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
            meta: { title: 'Capítulo I', icon: 'chapter' },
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

describe('validación estricta de escritura', () => {
  it('acepta parches parciales válidos', () => {
    for (const patch of [
      { theme: 'dark' },
      { railCollapsed: true },
      { density: 'compact' },
      { fontScale: 'large' },
      { entityView: { propertiesWidth: 360 } },
      { entityView: { sections: { relations: true } } },
      { lastView: 'entity' },
      { recentLocation: null },
      { recentLocation: { kind: 'world', worldId: WORLD_ID } },
      {
        recentLocation: {
          kind: 'entity',
          worldId: WORLD_ID,
          entityId: ENTITY_ID,
          entityName: 'Mara Viento',
        },
      },
      { worldTabs: null },
      { worldTabs: EMPTY_WORLD_TABS },
      { worldTabs: createWorldTabs() },
      {
        worldTabs: {
          currentWorldId: WORLD_ID,
          entries: {
            [WORLD_ID]: {
              tabs: [{ kind: 'world', worldId: WORLD_ID, section: 'graph' }],
              activeKey: `world:${WORLD_ID}`,
            },
          },
        },
      },
      {
        worldTabs: {
          currentWorldId: WORLD_ID,
          entries: {
            [WORLD_ID]: {
              tabs: [{ kind: 'world', worldId: WORLD_ID, section: 'writing' }],
              activeKey: `world:${WORLD_ID}`,
            },
          },
        },
      },
    ]) {
      expect(
        uiPreferencesPatchSchema.safeParse(patch).success,
        JSON.stringify(patch),
      ).toBe(true);
    }
  });

  it('rechaza parche vacío, claves extra y valores fuera de contrato', () => {
    for (const patch of [
      {},
      { theme: 'sepia' },
      { theme: 'dark', extra: true },
      { railCollapsed: 'yes' },
      { density: 'amplia' },
      { fontScale: 'gigante' },
      { density: null },
      { entityView: { propertiesWidth: 279 } },
      { entityView: { propertiesWidth: 361 } },
      { entityView: { propertiesWidth: 320.5 } },
      { entityView: { extra: true } },
      { entityView: { sections: { desconocida: true } } },
      { lastView: 'samples' },
      { lastView: 'desconocida' },
      { recentLocation: { kind: 'world', worldId: 'world-1' } },
      {
        recentLocation: {
          kind: 'entity',
          worldId: WORLD_ID,
          entityId: ENTITY_ID,
        },
      },
      {
        recentLocation: {
          kind: 'entity',
          worldId: WORLD_ID,
          entityId: ENTITY_ID,
          entityName: '',
        },
      },
      {
        recentLocation: {
          kind: 'entity',
          worldId: WORLD_ID,
          entityId: ENTITY_ID,
          entityName: 'x'.repeat(121),
        },
      },
      { worldTabs: { currentWorldId: 'world-1', entries: {} } },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: [
                {
                  kind: 'entity',
                  worldId: WORLD_ID,
                  entityId: ENTITY_ID,
                  meta: { title: '' },
                },
              ],
              activeKey: 'x',
            },
          },
        },
      },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: [
                {
                  kind: 'entity',
                  worldId: WORLD_ID,
                  entityId: ENTITY_ID,
                  meta: { icon: 'desconocido' },
                },
              ],
              activeKey: 'x',
            },
          },
        },
      },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: [
                {
                  kind: 'map',
                  worldId: WORLD_ID,
                  mapId: MAP_ID,
                  meta: { color: 4 },
                },
              ],
              activeKey: 'x',
            },
          },
        },
      },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: [
                {
                  kind: 'entity',
                  worldId: WORLD_ID,
                  entityId: ENTITY_ID,
                  meta: { extra: true },
                },
              ],
              activeKey: 'x',
            },
          },
        },
      },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: [
                {
                  kind: 'world',
                  worldId: WORLD_ID,
                  section: 'summary',
                  meta: { title: 'La base no guarda meta' },
                },
              ],
              activeKey: 'x',
            },
          },
        },
      },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: [
                { kind: 'world', worldId: WORLD_ID, section: 'desconocida' },
              ],
              activeKey: 'x',
            },
          },
        },
      },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: [{ kind: 'entity', worldId: WORLD_ID }],
              activeKey: 'x',
            },
          },
        },
      },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: [
                { kind: 'world', worldId: OTHER_WORLD_ID, section: 'summary' },
              ],
              activeKey: 'x',
            },
          },
        },
      },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: [{ kind: 'world', worldId: WORLD_ID, section: 'summary' }],
              activeKey: '',
            },
          },
        },
      },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: [{ kind: 'world', worldId: WORLD_ID, section: 'summary' }],
              activeKey: 'x',
              extra: true,
            },
          },
        },
      },
      {
        worldTabs: {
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
        },
      },
      {
        worldTabs: {
          currentWorldId: null,
          entries: {
            [WORLD_ID]: {
              tabs: Array.from(
                { length: WORLD_TABS_MAX_TABS_PER_WORLD + 1 },
                () => ({
                  kind: 'world',
                  worldId: WORLD_ID,
                  section: 'summary',
                }),
              ),
              activeKey: 'x',
            },
          },
        },
      },
    ]) {
      expect(
        uiPreferencesPatchSchema.safeParse(patch).success,
        JSON.stringify(patch),
      ).toBe(false);
    }
  });
});

describe('lectura tolerante', () => {
  it('devuelve los defectos sin filas y sin tocar el mapa', () => {
    const entries = new Map<string, string>();

    expect(readStoredPreferences(entries)).toEqual(
      createDefaultUiPreferences(),
    );
    expect(entries.size).toBe(0);
  });

  it('cae al defecto por clave ante JSON roto o tipos erróneos', () => {
    const entries = new Map<string, string>([
      [UI_PREFERENCE_KEYS.theme, 'no-json'],
      [UI_PREFERENCE_KEYS.railCollapsed, '"yes"'],
      [UI_PREFERENCE_KEYS.density, '"amplia"'],
      [UI_PREFERENCE_KEYS.fontScale, '"gigante"'],
      [UI_PREFERENCE_KEYS.lastView, '"samples"'],
      [UI_PREFERENCE_KEYS.recentLocation, '{"kind":"entity"}'],
      [UI_PREFERENCE_KEYS.entityView, '{"propertiesWidth":999}'],
      [UI_PREFERENCE_KEYS.worldTabs, 'no-json'],
    ]);
    const preferences = readStoredPreferences(entries);

    expect(preferences.theme).toBe('light');
    expect(preferences.railCollapsed).toBe(false);
    expect(preferences.density).toBe('comfortable');
    expect(preferences.fontScale).toBe('normal');
    expect(preferences.lastView).toBe('home');
    expect(preferences.recentLocation).toBeNull();
    expect(preferences.entityView.propertiesWidth).toBe(320);
    expect(preferences.worldTabs).toBeNull();
  });

  it('recupera por campo una vista de ficha parcialmente inválida', () => {
    const entries = new Map<string, string>([
      [
        UI_PREFERENCE_KEYS.entityView,
        JSON.stringify({
          propertiesOpen: false,
          propertiesWidth: 999,
          sections: {
            description: false,
            attributes: true,
            relations: 'yes',
            extra: true,
          },
        }),
      ],
    ]);
    const preferences = readStoredPreferences(entries);

    expect(preferences.entityView).toEqual({
      propertiesOpen: false,
      propertiesWidth: 320,
      sections: {
        description: false,
        attributes: true,
        relations: false,
        resources: false,
      },
    });
  });

  it('ignora claves ui.* desconocidas y conserva las válidas', () => {
    const entries = new Map<string, string>([
      [UI_PREFERENCE_KEYS.theme, '"dark"'],
      ['ui.futuro', '{"cualquier":"cosa"}'],
    ]);
    const preferences = readStoredPreferences(entries);

    expect(preferences.theme).toBe('dark');
    expect(preferences.railCollapsed).toBe(false);
    expect(Object.keys(preferences).sort()).toEqual([
      'density',
      'entityView',
      'fontScale',
      'lastView',
      'railCollapsed',
      'recentLocation',
      'theme',
      'worldTabs',
    ]);
  });

  it('lee densidad y tamaño válidos por clave', () => {
    const entries = new Map<string, string>([
      [UI_PREFERENCE_KEYS.density, '"compact"'],
      [UI_PREFERENCE_KEYS.fontScale, '"small"'],
    ]);
    const preferences = readStoredPreferences(entries);

    expect(preferences.density).toBe('compact');
    expect(preferences.fontScale).toBe('small');
  });

  it('normaliza una ficha con nombre nulo y conserva un mundo válido', () => {
    const entries = new Map<string, string>([
      [
        UI_PREFERENCE_KEYS.recentLocation,
        JSON.stringify({
          kind: 'entity',
          worldId: WORLD_ID,
          entityId: ENTITY_ID,
          entityName: null,
        }),
      ],
    ]);

    expect(readStoredPreferences(entries).recentLocation).toEqual({
      kind: 'entity',
      worldId: WORLD_ID,
      entityId: ENTITY_ID,
      entityName: null,
    });
  });

  it('sanea y recorta las pestañas guardadas al leer', () => {
    const validTab = {
      kind: 'world',
      worldId: WORLD_ID,
      section: 'writing',
    } as const;
    const entries = new Map<string, string>([
      [
        UI_PREFERENCE_KEYS.worldTabs,
        JSON.stringify({
          currentWorldId: OTHER_WORLD_ID,
          entries: {
            [WORLD_ID]: {
              tabs: [
                validTab,
                {
                  kind: 'entity',
                  worldId: OTHER_WORLD_ID,
                  entityId: ENTITY_ID,
                },
                { kind: 'world', worldId: WORLD_ID, section: 'desconocida' },
                ...Array.from(
                  { length: WORLD_TABS_MAX_TABS_PER_WORLD },
                  () => validTab,
                ),
              ],
              activeKey: 'x',
            },
            'no-es-un-mundo': {
              tabs: [validTab],
              activeKey: 'x',
            },
            [OTHER_WORLD_ID]: {
              tabs: [
                { kind: 'world', worldId: OTHER_WORLD_ID, section: 'summary' },
              ],
              activeKey: `world:${OTHER_WORLD_ID}`,
            },
          },
        }),
      ],
    ]);
    const worldTabs = readStoredPreferences(entries).worldTabs;

    expect(worldTabs?.currentWorldId).toBe(OTHER_WORLD_ID);
    expect(Object.keys(worldTabs?.entries ?? {})).toEqual([
      WORLD_ID,
      OTHER_WORLD_ID,
    ]);
    expect(worldTabs?.entries[WORLD_ID]?.tabs[0]).toEqual({
      kind: 'world',
      worldId: WORLD_ID,
      section: 'writing',
    });
    expect(worldTabs?.entries[WORLD_ID]?.tabs).toHaveLength(
      WORLD_TABS_MAX_TABS_PER_WORLD,
    );
    expect(
      worldTabs?.entries[WORLD_ID]?.tabs.every(
        (tab) => tab.worldId === WORLD_ID,
      ),
    ).toBe(true);
  });

  it('sanea los metadatos de las pestañas sin perder la pestaña', () => {
    const entries = new Map<string, string>([
      [
        UI_PREFERENCE_KEYS.worldTabs,
        JSON.stringify({
          currentWorldId: WORLD_ID,
          entries: {
            [WORLD_ID]: {
              tabs: [
                { kind: 'world', worldId: WORLD_ID, section: 'summary' },
                {
                  kind: 'entity',
                  worldId: WORLD_ID,
                  entityId: ENTITY_ID,
                  meta: {
                    title: 'Mara Viento',
                    icon: 'desconocido',
                    color: 'moss',
                    extra: true,
                  },
                },
                {
                  kind: 'map',
                  worldId: WORLD_ID,
                  mapId: MAP_ID,
                  meta: {
                    title: 'x'.repeat(WORLD_TAB_TITLE_MAX_LENGTH + 1),
                    icon: 'map',
                  },
                },
                {
                  kind: 'chapter',
                  worldId: WORLD_ID,
                  bookId: BOOK_ID,
                  chapterId: CHAPTER_ID,
                  meta: {
                    title: 'Capítulo I',
                    icon: 'chapter',
                    color: 9,
                  },
                },
                {
                  kind: 'entity',
                  worldId: WORLD_ID,
                  entityId: OTHER_WORLD_ID,
                  meta: 'no-es-objeto',
                },
              ],
              activeKey: `entity:${WORLD_ID}:${ENTITY_ID}`,
            },
          },
        }),
      ],
    ]);
    const worldTabs = readStoredPreferences(entries).worldTabs;

    expect(worldTabs?.entries[WORLD_ID]?.tabs).toEqual([
      { kind: 'world', worldId: WORLD_ID, section: 'summary' },
      {
        kind: 'entity',
        worldId: WORLD_ID,
        entityId: ENTITY_ID,
        meta: { title: 'Mara Viento', color: 'moss' },
      },
      {
        kind: 'map',
        worldId: WORLD_ID,
        mapId: MAP_ID,
        meta: { icon: 'map' },
      },
      {
        kind: 'chapter',
        worldId: WORLD_ID,
        bookId: BOOK_ID,
        chapterId: CHAPTER_ID,
        meta: { title: 'Capítulo I', icon: 'chapter' },
      },
      {
        kind: 'entity',
        worldId: WORLD_ID,
        entityId: OTHER_WORLD_ID,
      },
    ]);
  });

  it('olvida el mundo actual si su entrada no sobrevive', () => {
    const entries = new Map<string, string>([
      [
        UI_PREFERENCE_KEYS.worldTabs,
        JSON.stringify({
          currentWorldId: OTHER_WORLD_ID,
          entries: {
            [WORLD_ID]: {
              tabs: [{ kind: 'world', worldId: WORLD_ID, section: 'summary' }],
              activeKey: `world:${WORLD_ID}`,
            },
          },
        }),
      ],
    ]);

    expect(readStoredPreferences(entries).worldTabs?.currentWorldId).toBeNull();
  });

  it('descarta los mundos que exceden el límite al leer', () => {
    const entries = new Map<string, string>([
      [
        UI_PREFERENCE_KEYS.worldTabs,
        JSON.stringify({
          currentWorldId: worldIdAt(WORLD_TABS_MAX_WORLDS),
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
        }),
      ],
    ]);
    const worldTabs = readStoredPreferences(entries).worldTabs;

    expect(Object.keys(worldTabs?.entries ?? {})).toHaveLength(
      WORLD_TABS_MAX_WORLDS,
    );
    expect(worldTabs?.currentWorldId).toBeNull();
  });
});
