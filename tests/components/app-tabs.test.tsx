import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { App } from '@/renderer/App';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import { tabKey } from '@/renderer/shell/tabs';
import { registerCloseGuard } from '@/renderer/shell/use-shell-tabs';
import type { EntityDetail } from '@/shared/contracts/entities';
import type { EntityTypeSummary } from '@/shared/contracts/entity-types';
import type { MapSummary } from '@/shared/contracts/maps';
import type { SearchHit } from '@/shared/contracts/search';
import {
  createDefaultUiPreferences,
  type UiPreferences,
  type WorldTabsPreference,
} from '@/shared/contracts/preferences';
import { createIdleUpdateSnapshot } from '@/shared/contracts/updates';
import type { WorldCraftApi } from '@/shared/contracts/world-craft-api';
import type { WorldDetail, WorldUpdateInput } from '@/shared/contracts/worlds';
import type {
  WritingChapterDetail,
  WritingChapterGetInput,
  WritingChapterSummary,
} from '@/shared/contracts/writing';
import { plainTextToRichTextDocument } from '@/shared/entities/description';

const MAP_ID = '01900000-0000-7000-8000-0000000000c1';
// El stub de `listBooks` devuelve `book-1`: el capítulo de prueba vive ahí.
const BOOK_ID = 'book-1';
const CHAPTER_ID = '01900000-0000-7000-8000-0000000000c2';

// El shell reinicia el scroll al cambiar de vista: jsdom no implementa
// `scrollTo` en los elementos y el de la ventana es un stub sin efecto.
const windowScrollTo = vi.fn();
const elementScrollTo = vi.fn();

function makeWorld(overrides: Partial<WorldDetail> = {}): WorldDetail {
  return {
    id: '01900000-0000-7000-8000-000000000001',
    name: 'Crónica de las Mareas',
    summary: '',
    description: '',
    coverAssetId: null,
    status: 'active',
    favorite: false,
    genres: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    entityCount: 0,
    mapCount: 0,
    relationCount: 0,
    ...overrides,
  };
}

function makeEntity(overrides: Partial<EntityDetail> = {}): EntityDetail {
  return {
    id: '01900000-0000-7000-8000-0000000000e1',
    worldId: '01900000-0000-7000-8000-000000000001',
    typeId: '01900000-0000-7000-8000-0000000000a1',
    typeKey: 'character',
    typeName: 'Personaje',
    typeIcon: 'user-round',
    typeColor: 'moss',
    name: 'La Ficha Perdida',
    slug: 'la-ficha-perdida',
    aliases: [],
    summary: '',
    imageAssetId: null,
    isFavorite: false,
    status: 'active',
    tags: [],
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
    description: null,
    attributes: {},
    gallery: [],
    ...overrides,
  };
}

function makeMapSummary(overrides: Partial<MapSummary> = {}): MapSummary {
  return {
    id: MAP_ID,
    worldId: '01900000-0000-7000-8000-000000000001',
    name: 'Costa norte',
    description: null,
    layerCount: 2,
    featureCount: 7,
    thumbnailAssetId: null,
    revision: 1,
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
    ...overrides,
  };
}

function makeChapter(
  overrides: Partial<WritingChapterSummary> = {},
): WritingChapterSummary {
  return {
    id: CHAPTER_ID,
    worldId: '01900000-0000-7000-8000-000000000001',
    bookId: BOOK_ID,
    title: 'Capítulo de prueba',
    orderIndex: 0,
    wordCount: 0,
    textPreview: '',
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
    ...overrides,
  };
}

function makeChapterDetail(
  chapter: WritingChapterSummary,
): WritingChapterDetail {
  return { ...chapter, document: null, text: '' };
}

function idlePreferences(): UiPreferences {
  return createDefaultUiPreferences();
}

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  // La paleta desplaza el resultado activo; jsdom no implementa este método.
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: windowScrollTo,
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    configurable: true,
    value: elementScrollTo,
  });
  // La página del capítulo monta TipTap: ProseMirror consulta la geometría de
  // `Range` al enfocar o desplazar la selección y jsdom no la implementa. Un
  // rectángulo estable evita el fallo sin convertir estas pruebas en una
  // simulación de layout.
  const rect = {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 2,
    bottom: 18,
    width: 2,
    height: 18,
    toJSON: () => rect,
  };
  const rectList = {
    length: 1,
    0: rect,
    item: () => rect,
    [Symbol.iterator]: function* iterate() {
      yield rect;
    },
  };

  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value: () => rectList,
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => rect,
  });
  Object.defineProperty(Document.prototype, 'elementFromPoint', {
    configurable: true,
    value: () => null,
  });
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  windowScrollTo.mockClear();
  elementScrollTo.mockClear();
});

function installApi(
  worlds: readonly WorldDetail[],
  entities: readonly EntityDetail[] = [],
): {
  readonly remove: ReturnType<typeof vi.fn>;
  readonly update: ReturnType<typeof vi.fn>;
  readonly updateWorld: ReturnType<typeof vi.fn>;
  readonly addEntity: (entity: EntityDetail) => void;
  readonly removeEntity: (entityId: string) => void;
} {
  // Almacén mutable de fichas: `addEntity`/`removeEntity` simulan el alta,
  // el duplicado o la baja ya persistidos fuera de la navegación del shell,
  // para comprobar que el recuento del rail se refresca sin remontar App.
  const entityStore: EntityDetail[] = [...entities];
  const remove = vi.fn(async () => ({ ok: true, data: { deleted: true } }));
  const update = vi.fn(async (patch: unknown) => ({ ok: true, data: patch }));
  // Almacén mutable para que `updateWorld` (worlds.update) y `get`/`list`
  // reflejen lo guardado al refrescar la biblioteca y el mundo seleccionado,
  // como hace la API real.
  const worldStore: WorldDetail[] = [...worlds];
  const updateWorld = vi.fn(async (input: WorldUpdateInput) => {
    const index = worldStore.findIndex((world) => world.id === input.id);

    if (index === -1) {
      return { ok: true, data: null };
    }

    const current = worldStore[index];

    if (current === undefined) {
      return { ok: true, data: null };
    }

    const patch = Object.fromEntries(
      Object.entries(input).filter(([, value]) => value !== undefined),
    );
    const updated = { ...current, ...patch } as WorldDetail;

    worldStore[index] = updated;

    return { ok: true, data: updated };
  });
  const api = {
    appInfo: { name: 'World Craft', version: '0.1.0' },
    shell: { openExternal: vi.fn() },
    updates: {
      getState: vi.fn(async () => ({
        ok: true,
        data: createIdleUpdateSnapshot('0.1.0'),
      })),
      onStateChanged: vi.fn(() => () => {}),
    },
    preferences: {
      update,
      reset: vi.fn(async () => ({ ok: true, data: idlePreferences() })),
    },
    worlds: {
      list: vi.fn(async () => ({ ok: true, data: worldStore })),
      get: vi.fn(async (id: string) => ({
        ok: true,
        data: worldStore.find((world) => world.id === id) ?? null,
      })),
      listActivity: vi.fn(async () => ({ ok: true, data: [] })),
      update: updateWorld,
      remove,
    },
    entities: {
      get: vi.fn(async ({ id }: { readonly id: string }) => ({
        ok: true,
        data: entityStore.find((entity) => entity.id === id) ?? null,
      })),
      // El autoguardado silencioso del desmontaje siempre llama a update.
      update: vi.fn(async (input: { readonly id: string }) => {
        const entity = entityStore.find((entry) => entry.id === input.id);

        return entity === undefined
          ? { ok: true, data: null }
          : { ok: true, data: { ...entity, ...input } };
      }),
      list: vi.fn(async ({ worldId }: { readonly worldId: string }) => ({
        ok: true,
        data: entityStore.filter((entity) => entity.worldId === worldId),
      })),
    },
    entityTypes: {
      list: vi.fn(async () => ({ ok: true, data: [] })),
    },
    tags: {
      list: vi.fn(async () => ({ ok: true, data: [] })),
    },
    assets: {
      list: vi.fn(async () => ({ ok: true, data: [] })),
    },
    relationTypes: {
      list: vi.fn(async () => ({ ok: true, data: [] })),
    },
    relations: {
      list: vi.fn(async () => ({ ok: true, data: [] })),
    },
    maps: {
      list: vi.fn(async () => ({
        ok: true,
        data: { items: [], nextCursor: null, available: true },
      })),
    },
    // La vista de Escritura llama a IPC al visitarse; el stub vacío mantiene
    // su vacío existente sin tocar las aserciones de navegación.
    writing: {
      listChapters: vi.fn(async () => ({ ok: true, data: [] })),
      getChapter: vi.fn(async () => ({ ok: true, data: null })),
      saveChapter: vi.fn(async () => ({ ok: true, data: null })),
      listBooks: vi.fn(async ({ worldId }: { readonly worldId: string }) => ({
        ok: true,
        data: [
          {
            id: 'book-1',
            worldId,
            title: 'Manuscrito',
            description: '',
            orderIndex: 0,
            chapterCount: 0,
            wordCount: 0,
            createdAt: 0,
            updatedAt: 0,
          },
        ],
      })),
      createBook: vi.fn(async () => ({
        ok: false,
        error: { code: 'INTERNAL_ERROR' },
      })),
      renameBook: vi.fn(async () => ({ ok: true, data: null })),
      createChapter: vi.fn(async () => ({
        ok: false,
        error: { code: 'INTERNAL_ERROR' },
      })),
      renameChapter: vi.fn(async () => ({ ok: true, data: null })),
      reorderChapter: vi.fn(async () => ({ ok: true, data: [] })),
      removeChapter: vi.fn(async () => ({
        ok: true,
        data: { deleted: false },
      })),
      listIdeas: vi.fn(async () => ({ ok: true, data: [] })),
      createIdea: vi.fn(async () => ({
        ok: false,
        error: { code: 'INTERNAL_ERROR' },
      })),
      updateIdea: vi.fn(async () => ({ ok: true, data: null })),
      setIdeaStatus: vi.fn(async () => ({ ok: true, data: null })),
      removeIdea: vi.fn(async () => ({ ok: true, data: { removed: false } })),
    },
    trash: {
      list: vi.fn(async () => ({
        ok: true,
        data: { items: [], nextCursor: null },
      })),
      restore: vi.fn(async () => ({ ok: true, data: { restored: true } })),
      purge: vi.fn(async () => ({ ok: true, data: { purged: true } })),
      empty: vi.fn(async () => ({
        ok: true,
        data: {
          backup: 'created',
          purged: { worlds: 0, entities: 0, maps: 0, entityTypes: 0 },
          skipped: 0,
        },
      })),
    },
    search: {
      query: vi.fn(async () => ({
        ok: true,
        data: { items: [], total: 0, tookMs: 0, fuzzyTerms: [] },
      })),
      suggestions: vi.fn(async () => ({
        ok: true,
        data: { recent: [], favorites: [] },
      })),
      rebuild: vi.fn(async () => ({
        ok: true,
        data: { documents: 0, tookMs: 0 },
      })),
    },
    transfer: {
      exportWorld: vi.fn(async () => ({
        ok: true,
        data: { status: 'cancelled' },
      })),
      importWorld: vi.fn(async () => ({
        ok: true,
        data: { status: 'cancelled' },
      })),
      cancel: vi.fn(async () => ({ ok: true, data: { cancelled: false } })),
      onEvent: vi.fn(() => () => {}),
    },
  } as unknown as WorldCraftApi;

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: api,
  });

  return {
    remove,
    update,
    updateWorld,
    addEntity: (entity: EntityDetail) => {
      entityStore.push(entity);
    },
    removeEntity: (entityId: string) => {
      const index = entityStore.findIndex((entity) => entity.id === entityId);

      if (index !== -1) {
        entityStore.splice(index, 1);
      }
    },
  };
}

function renderApp(preferences: UiPreferences = idlePreferences()) {
  return render(
    <I18nProvider locale="es">
      <App initialPreferences={preferences} />
    </I18nProvider>,
  );
}

function rail() {
  return screen.getByRole('navigation', {
    name: messages.shell.navigationLabel,
  });
}

function worldNavGroup(): HTMLElement {
  return screen.getByRole('navigation', {
    name: messages.shell.worldNav.label,
  });
}

async function expectRailEntityCount(count: string): Promise<void> {
  // Regex anclada al texto completo del botón («Fichas 1», «Fichas 200+»):
  // un substring suelto pasaría con conteos como '10' o '12' buscando '1'.
  const label = messages.shell.worldNav.entities;
  const escapedCount = count.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const countPattern = new RegExp(`^${label}\\s*${escapedCount}$`);

  await waitFor(() => {
    expect(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    ).toHaveTextContent(countPattern);
  });
}

function strip(): HTMLElement {
  return screen.getByRole('tablist', { name: messages.shell.tabs.label });
}

/**
 * Sin pestañas de elemento abiertas no hay tira (#286): la base del mundo
 * es un ancla interna del modelo, no un ítem visible.
 */
function expectNoTabStrip(): void {
  expect(
    screen.queryByRole('tablist', { name: messages.shell.tabs.label }),
  ).toBeNull();
}

async function openWorldCard(name: string): Promise<void> {
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole('button', {
      name: messages.worlds.card.openNamed(name),
    }),
  );
}

/**
 * Espera a que el capítulo indicado monte su editor.
 *
 * El área editable lleva el título del capítulo en el nombre accesible: es la
 * comprobación de que la página cargó, no solo de que existe su contenedor,
 * que también está durante la carga o el error. Se consulta por etiqueta y no
 * por rol porque el editor alterna entre `textbox` y `combobox` según estén
 * listas las menciones.
 */
function findChapterEditor(title: string): Promise<HTMLElement> {
  return screen.findByLabelText(messages.writing.editor.labelNamed(title));
}

function makeType(entity: EntityDetail): EntityTypeSummary {
  return {
    id: entity.typeId,
    worldId: entity.worldId,
    key: entity.typeKey,
    name: entity.typeName,
    icon: entity.typeIcon,
    color: entity.typeColor,
    isSystem: true,
    fields: [],
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
  };
}

function entityHit(entity: EntityDetail, world: WorldDetail): SearchHit {
  return {
    id: `entity:${entity.id}`,
    kind: 'entity',
    sourceId: entity.id,
    contextId: null,
    worldId: world.id,
    worldName: world.name,
    title: entity.name,
    titleHighlight: entity.name,
    snippet: '',
    status: 'active',
    isFavorite: false,
    updatedAt: 1_760_000_000_000,
  };
}

async function openSearchHitFromPalette(
  hit: SearchHit,
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.click(
    screen.getByRole('button', { name: messages.shell.searchTrigger }),
  );
  await user.type(
    screen.getByRole('combobox', { name: messages.palette.inputLabel }),
    hit.title,
  );
  await user.click(
    await screen.findByRole('option', {
      name: new RegExp(`${hit.title}.*${messages.search.kinds[hit.kind]}`),
    }),
  );
}

describe('vistas globales y selector de mundo', () => {
  it('arranca en el selector de mundo, sin pestaña Inicio ni grupo de mundo', async () => {
    installApi([makeWorld()]);

    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('tablist', { name: messages.shell.tabs.label }),
    ).toBeNull();
    expect(
      screen.queryByRole('navigation', {
        name: messages.shell.worldNav.label,
      }),
    ).toBeNull();
    expect(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('restaura Ajustes desde el hash y limpia la URL al volver al selector', async () => {
    installApi([]);
    window.location.hash = '#/settings';
    const user = userEvent.setup();

    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.settings,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/settings');

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('reactiva Ajustes si el hash vuelve a pedirla', async () => {
    installApi([]);
    window.location.hash = '#/settings';

    renderApp();
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.settings,
    });

    const user = userEvent.setup();

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.worlds,
    });

    window.location.hash = '#/settings';

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.settings,
      }),
    ).toBeInTheDocument();
  });

  it('mantiene Muestras como vista interna solo por hash', async () => {
    installApi([]);
    window.location.hash = '#/internal/samples';

    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.samples,
      }),
    ).toBeInTheDocument();
  });

  it('un hash desconocido cae en el selector de mundo', async () => {
    installApi([]);
    window.location.hash = '#/desconocido';

    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });
});

describe('vuelta desde Ajustes', () => {
  async function openSettingsFromRail(
    user: ReturnType<typeof userEvent.setup>,
  ): Promise<void> {
    await user.click(
      screen.getByRole('button', {
        name: messages.shell.views.settings,
        exact: true,
      }),
    );
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.settings,
    });
  }

  async function goBack(
    user: ReturnType<typeof userEvent.setup>,
  ): Promise<void> {
    // El Atrás de Ajustes es único y vive en la barra superior del shell:
    // la página ya no pinta el suyo ni repite el título (solo queda el h1).
    const backButtons = screen.getAllByRole('button', {
      name: messages.shell.tabs.back,
    });

    expect(backButtons).toHaveLength(1);
    expect(backButtons[0]?.closest('.wc-topbar')).not.toBeNull();
    expect(
      screen.queryByRole('heading', {
        level: 2,
        name: messages.shell.views.settings,
      }),
    ).toBeNull();

    await user.click(backButtons[0] as HTMLElement);
  }

  it('desde un mundo devuelve al mismo mundo y a su pestaña activa', async () => {
    const world = makeWorld();
    const entity = makeEntity({ worldId: world.id });

    installApi([world], [entity]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

    await user.click(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: messages.entities.card.openNamed(entity.name),
      }),
    );
    await within(strip()).findByRole('tab', { name: entity.name });

    await openSettingsFromRail(user);
    await goBack(user);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();
    expect(
      within(strip()).getByRole('tab', { name: entity.name }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('desde el selector devuelve al selector', async () => {
    installApi([makeWorld()]);

    renderApp();
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.worlds,
    });

    const user = userEvent.setup();

    await openSettingsFromRail(user);
    await goBack(user);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
  });

  it('desde la papelera devuelve a la papelera', async () => {
    installApi([makeWorld()]);

    renderApp();
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.worlds,
    });

    const user = userEvent.setup();

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.trash }),
    );
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.trash,
    });

    await openSettingsFromRail(user);
    await goBack(user);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.trash,
      }),
    ).toBeInTheDocument();
  });

  it('un enlace directo a Ajustes vuelve al selector y limpia el hash', async () => {
    installApi([makeWorld()]);
    window.location.hash = '#/settings';

    renderApp();
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.settings,
    });

    const user = userEvent.setup();

    await goBack(user);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('reabrir Ajustes no apila historial: vuelve a la última pantalla anterior', async () => {
    installApi([makeWorld()]);

    renderApp();
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.worlds,
    });

    const user = userEvent.setup();

    // Primero desde el selector y después desde la papelera: la vuelta va a
    // la pantalla inmediatamente anterior, no a la primera de la pila.
    await openSettingsFromRail(user);
    await goBack(user);
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.worlds,
    });

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.trash }),
    );
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.trash,
    });

    // Pulsar Ajustes otra vez estando dentro no cambia el origen recordado.
    await openSettingsFromRail(user);
    await openSettingsFromRail(user);
    await goBack(user);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.trash,
      }),
    ).toBeInTheDocument();
  });
});

describe('conexión de la tira de pestañas con App', () => {
  it('solo muestra las pestañas de elemento del mundo actual y la base no aparece como ítem', async () => {
    const first = makeWorld();
    const second = makeWorld({
      id: '01900000-0000-7000-8000-000000000002',
      name: 'Crónica del Faro',
    });

    installApi([first, second]);

    renderApp();
    await openWorldCard(first.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: first.name }),
    ).toBeInTheDocument();
    // Al abrir un mundo no hay tira: la base no es un ítem visible ni
    // cerrable porque no se muestra (#286).
    expectNoTabStrip();
    expect(screen.queryByRole('tab', { name: first.name })).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: messages.shell.tabs.close(first.name),
      }),
    ).toBeNull();

    const user = userEvent.setup();

    // El selector es una vista global: tampoco hay tira y el mundo sigue
    // siendo el actual hasta que se elija otro.
    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );
    expectNoTabStrip();

    await openWorldCard(second.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: second.name }),
    ).toBeInTheDocument();
    expectNoTabStrip();
    expect(screen.queryByRole('tab', { name: second.name })).toBeNull();

    // Volver al primer mundo tampoco muestra tira sin pestañas de elemento.
    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );
    await openWorldCard(first.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: first.name }),
    ).toBeInTheDocument();
    expectNoTabStrip();
  });

  it('cambiar de sección en el rail no crea pestañas y deselecciona las de elemento', async () => {
    const world = makeWorld();
    const entity = makeEntity({ worldId: world.id });

    installApi([world], [entity]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

    // Sin pestañas de elemento, el rail no crea ninguna pestaña: no hay tira.
    for (const label of [
      messages.shell.worldNav.entities,
      messages.shell.worldNav.maps,
      messages.shell.worldNav.writing,
      messages.shell.worldNav.graph,
      messages.shell.worldNav.summary,
    ]) {
      await user.click(
        within(worldNavGroup()).getByRole('button', {
          name: new RegExp(`^${label}`),
        }),
      );

      expectNoTabStrip();
    }

    // Abrir una ficha sí crea su pestaña, seleccionada.
    await user.click(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: messages.entities.card.openNamed(entity.name),
      }),
    );
    const entityTab = await within(strip()).findByRole('tab', {
      name: entity.name,
    });

    expect(entityTab).toHaveAttribute('aria-selected', 'true');

    // Pulsar cualquier sección activa la base: la pestaña de la ficha sigue
    // presente, pero sin selección (#286).
    for (const label of [
      messages.shell.worldNav.summary,
      messages.shell.worldNav.entities,
      messages.shell.worldNav.maps,
      messages.shell.worldNav.writing,
      messages.shell.worldNav.graph,
    ]) {
      await user.click(
        within(worldNavGroup()).getByRole('button', {
          name: new RegExp(`^${label}`),
        }),
      );

      expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
      expect(
        within(strip()).getByRole('tab', { name: entity.name }),
      ).toHaveAttribute('aria-selected', 'false');
    }

    // Re-pulsar la pestaña vuelve a seleccionarla…
    await user.click(entityTab);

    expect(
      within(strip()).getByRole('tab', { name: entity.name }),
    ).toHaveAttribute('aria-selected', 'true');

    // …y cerrarla cae a la base, sin tira ni selección visible.
    await user.click(
      within(strip()).getByRole('button', {
        name: messages.shell.tabs.close(entity.name),
      }),
    );

    expectNoTabStrip();
    expect(screen.queryByRole('tab', { selected: true })).toBeNull();
  });

  it('Escritura abre su sección sin crear pestaña y conserva el mundo en el h1', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.writing,
      }),
    );

    // La vista real de Escritura sustituye al resumen con su marco y la
    // portada del libro inicial, sin descripción ni capítulos.
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: messages.writing.title,
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(messages.writing.bookView.noDescription),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.writing.chapters.empty),
    ).toBeInTheDocument();

    // La sección no es una pestaña de elemento: el h1 sigue siendo el mundo.
    expect(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.writing,
      }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      screen.getByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();
    expectNoTabStrip();
  });

  it('Ajustes se muestra fuera de la tira y el rail retira su hash al salir', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });
    expectNoTabStrip();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: messages.shell.views.settings,
        exact: true,
      }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.settings,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/settings');
    expect(
      screen.queryByRole('tablist', { name: messages.shell.tabs.label }),
    ).toBeNull();

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('al borrar el mundo abierto olvida sus pestañas y vuelve al selector', async () => {
    const world = makeWorld();
    const { remove } = installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.shell.viewMenuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.worlds.card.delete }),
    );
    await user.click(
      screen.getByRole('button', {
        name: messages.worlds.confirm.deleteSubmit,
      }),
    );

    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(world.id);
    });
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: messages.shell.views.worlds,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 1, name: world.name }),
    ).not.toBeInTheDocument();
  });
});

describe('pestaña de capítulo', () => {
  /**
   * Abre el mundo y entra en Escritura hasta pulsar el primer capítulo.
   *
   * Deja la pestaña del capítulo activa, con `getChapter` devolviendo el
   * detalle del capítulo pedido para que la página monte el editor. La lista
   * de la columna muestra todos los capítulos recibidos.
   */
  async function openChapterApp(
    chapters: readonly WritingChapterSummary[] = [makeChapter()],
  ): Promise<{
    readonly world: WorldDetail;
    readonly chapter: WritingChapterSummary;
    readonly user: ReturnType<typeof userEvent.setup>;
  }> {
    const world = makeWorld();
    const bookChapters = chapters.map((chapter) => ({
      ...chapter,
      worldId: world.id,
      bookId: BOOK_ID,
    }));
    const [chapter] = bookChapters;

    if (chapter === undefined) {
      throw new Error('openChapterApp necesita al menos un capítulo');
    }

    installApi([world]);
    window.worldCraft.writing.listChapters = vi.fn(async () => ({
      ok: true,
      data: bookChapters,
    }));
    window.worldCraft.writing.getChapter = vi.fn(
      async ({ chapterId }: WritingChapterGetInput) => {
        const found = bookChapters.find((entry) => entry.id === chapterId);

        return found === undefined
          ? { ok: true, data: null }
          : { ok: true, data: makeChapterDetail(found) };
      },
    );

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.writing,
      }),
    );
    await screen.findByRole('heading', {
      level: 2,
      name: messages.writing.title,
    });
    await user.click(
      await screen.findByRole('button', {
        name: new RegExp(`^${chapter.title}`),
      }),
    );

    return { world, chapter, user };
  }

  it('abrir un capítulo crea su pestaña y muestra la página', async () => {
    const { world, chapter } = await openChapterApp();

    const tab = await within(strip()).findByRole('tab', {
      name: chapter.title,
    });

    expect(tab).toHaveAttribute('aria-selected', 'true');

    // El título del capítulo ya no es una cabecera de la página: lo
    // identifican su pestaña activa y el editor, que lo lleva en el nombre.
    await findChapterEditor(chapter.title);
    expect(
      screen.queryByRole('heading', { level: 2, name: chapter.title }),
    ).toBeNull();
    // La página del capítulo es una pestaña de elemento: el h1 sigue siendo
    // el nombre del mundo.
    expect(
      screen.getByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();
  });

  it('cambiar de sección conserva la pestaña', async () => {
    const { chapter, user } = await openChapterApp();

    await within(strip()).findByRole('tab', { name: chapter.title });

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.writing,
      }),
    );

    const tab = within(strip()).getByRole('tab', { name: chapter.title });

    expect(tab).toHaveAttribute('aria-selected', 'false');
    // Solo se monta el panel activo: el lienzo del capítulo no está.
    expect(document.querySelector('.wc-writing-chapter-page')).toBeNull();

    await user.click(tab);

    await findChapterEditor(chapter.title);
  });

  it('cerrar la pestaña vuelve a una vista coherente', async () => {
    const { chapter, user } = await openChapterApp();

    await within(strip()).findByRole('tab', { name: chapter.title });

    await user.click(
      within(strip()).getByRole('button', {
        name: messages.shell.tabs.close(chapter.title),
      }),
    );

    expectNoTabStrip();
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: messages.writing.title,
      }),
    ).toBeInTheDocument();
  });

  it('reabrir el mismo capítulo activa su pestaña sin duplicarla', async () => {
    const { chapter, user } = await openChapterApp();

    await within(strip()).findByRole('tab', { name: chapter.title });

    // Vuelve a la sección Escritura y pulsa otra vez el mismo capítulo.
    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.writing,
      }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: new RegExp(`^${chapter.title}`),
      }),
    );

    const tabs = within(strip()).getAllByRole('tab');

    expect(tabs).toHaveLength(1);
    expect(tabs[0]).toHaveAccessibleName(chapter.title);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('cambiar entre dos capítulos conserva ambas pestañas y activa la pulsada', async () => {
    const world = makeWorld();
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });

    installApi([world]);
    window.worldCraft.writing.listChapters = vi.fn(async () => ({
      ok: true,
      data: [first, second],
    }));
    window.worldCraft.writing.getChapter = vi.fn(
      async ({ chapterId }: WritingChapterGetInput) => ({
        ok: true,
        data: makeChapterDetail(chapterId === second.id ? second : first),
      }),
    );

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();
    const openWriting = async (): Promise<void> => {
      await user.click(
        within(worldNavGroup()).getByRole('button', {
          name: messages.shell.worldNav.writing,
        }),
      );
      await screen.findByRole('heading', {
        level: 2,
        name: messages.writing.title,
      });
    };

    await openWriting();
    await user.click(
      await screen.findByRole('button', {
        name: new RegExp(`^${first.title}`),
      }),
    );
    await within(strip()).findByRole('tab', { name: first.title });

    // El segundo capítulo se abre volviendo a la portada del libro.
    await openWriting();
    await user.click(
      await screen.findByRole('button', {
        name: new RegExp(`^${second.title}`),
      }),
    );

    expect(within(strip()).getAllByRole('tab')).toHaveLength(2);
    expect(
      within(strip()).getByRole('tab', { name: second.title }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      within(strip()).getByRole('tab', { name: first.title }),
    ).toHaveAttribute('aria-selected', 'false');
    await findChapterEditor(second.title);

    // Pulsar la otra pestaña cambia el activo sin cerrar ninguna.
    await user.click(within(strip()).getByRole('tab', { name: first.title }));

    expect(within(strip()).getAllByRole('tab')).toHaveLength(2);
    expect(
      within(strip()).getByRole('tab', { name: first.title }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      within(strip()).getByRole('tab', { name: second.title }),
    ).toHaveAttribute('aria-selected', 'false');
    await findChapterEditor(first.title);
  });

  it('abrir otro capítulo desde la columna del capítulo activa su pestaña', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });

    const { user } = await openChapterApp([first, second]);

    await within(strip()).findByRole('tab', { name: first.title });

    const column = screen.getByRole('list', {
      name: messages.writing.chapters.listLabel,
    });

    await user.click(
      within(column).getByRole('button', {
        name: new RegExp(`^${second.title}`),
      }),
    );

    expect(within(strip()).getAllByRole('tab')).toHaveLength(2);
    expect(
      within(strip()).getByRole('tab', { name: second.title }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      within(strip()).getByRole('tab', { name: first.title }),
    ).toHaveAttribute('aria-selected', 'false');
    await findChapterEditor(second.title);
  });

  it('pulsar el capítulo ya activo no duplica la pestaña', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });

    const { user } = await openChapterApp([first, second]);

    await within(strip()).findByRole('tab', { name: first.title });

    const column = screen.getByRole('list', {
      name: messages.writing.chapters.listLabel,
    });
    const activeChapter = within(column).getByRole('button', {
      name: new RegExp(`^${first.title}`),
    });

    expect(activeChapter).toHaveAttribute('aria-current', 'true');

    await user.click(activeChapter);

    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    expect(
      within(strip()).getByRole('tab', { name: first.title }),
    ).toHaveAttribute('aria-selected', 'true');
    await findChapterEditor(first.title);
  });

  it('crear un capítulo desde la columna lo abre en una pestaña nueva', async () => {
    const created = makeChapter({
      id: 'cap-new',
      title: 'Capítulo nuevo',
      orderIndex: 1,
    });
    const { chapter, user } = await openChapterApp();

    await within(strip()).findByRole('tab', { name: chapter.title });

    window.worldCraft.writing.createChapter = vi.fn(async () => ({
      ok: true,
      data: makeChapterDetail(created),
    }));
    window.worldCraft.writing.getChapter = vi.fn(
      async ({ chapterId }: WritingChapterGetInput) => ({
        ok: true,
        data: makeChapterDetail(chapterId === created.id ? created : chapter),
      }),
    );

    await user.click(
      screen.getByRole('button', { name: messages.writing.chapters.create }),
    );

    const tab = await within(strip()).findByRole('tab', {
      name: created.title,
    });

    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(within(strip()).getAllByRole('tab')).toHaveLength(2);
    await findChapterEditor(created.title);
  });

  it('reabrir desde la columna un capítulo abierto e inactivo activa su pestaña sin duplicarla', async () => {
    const first = makeChapter({ id: 'cap-1', title: 'Capítulo uno' });
    const second = makeChapter({
      id: 'cap-2',
      title: 'Capítulo dos',
      orderIndex: 1,
    });

    const { user } = await openChapterApp([first, second]);

    await within(strip()).findByRole('tab', { name: first.title });

    // B se abre desde la columna y queda activo…
    await user.click(
      within(
        screen.getByRole('list', {
          name: messages.writing.chapters.listLabel,
        }),
      ).getByRole('button', { name: new RegExp(`^${second.title}`) }),
    );
    await within(strip()).findByRole('tab', { name: second.title });

    // …se vuelve a A por su pestaña…
    await user.click(within(strip()).getByRole('tab', { name: first.title }));

    expect(
      within(strip()).getByRole('tab', { name: first.title }),
    ).toHaveAttribute('aria-selected', 'true');

    // …y pulsar B, que sigue abierto pero inactivo, activa el existente.
    await user.click(
      within(
        screen.getByRole('list', {
          name: messages.writing.chapters.listLabel,
        }),
      ).getByRole('button', { name: new RegExp(`^${second.title}`) }),
    );

    expect(within(strip()).getAllByRole('tab')).toHaveLength(2);
    expect(
      within(strip()).getByRole('tab', { name: second.title }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      within(strip()).getByRole('tab', { name: first.title }),
    ).toHaveAttribute('aria-selected', 'false');
    await findChapterEditor(second.title);
  });
});

describe('cierre masivo desde el menú contextual de la tira', () => {
  const WORLD = makeWorld();
  const FIRST = makeEntity({
    id: '01900000-0000-7000-8000-0000000000e1',
    worldId: WORLD.id,
    name: 'Mara Viento',
  });
  const SECOND = makeEntity({
    id: '01900000-0000-7000-8000-0000000000e2',
    worldId: WORLD.id,
    name: 'Puerto Sal',
  });

  /**
   * Preferencias con las dos fichas abiertas en el mundo y la clave indicada
   * activa: la base o una de las fichas.
   */
  function tabsPreferences(active: 'base' | 'first' | 'second'): UiPreferences {
    const activeKeys = {
      base: `world:${WORLD.id}`,
      first: `entity:${WORLD.id}:${FIRST.id}`,
      second: `entity:${WORLD.id}:${SECOND.id}`,
    };

    return {
      ...idlePreferences(),
      worldTabs: {
        currentWorldId: WORLD.id,
        entries: {
          [WORLD.id]: {
            tabs: [
              { kind: 'world', worldId: WORLD.id, section: 'summary' },
              { kind: 'entity', worldId: WORLD.id, entityId: FIRST.id },
              { kind: 'entity', worldId: WORLD.id, entityId: SECOND.id },
            ],
            activeKey: activeKeys[active],
          },
        },
      },
    };
  }

  async function openTabsApp(active: 'base' | 'first' | 'second') {
    installApi([WORLD], [FIRST, SECOND]);
    renderApp(tabsPreferences(active));
    await openWorldCard(WORLD.name);
    await screen.findByRole('heading', { level: 1, name: WORLD.name });
  }

  it('cerrar todas elimina las pestañas de elemento y enfoca el contenido', async () => {
    await openTabsApp('first');

    const firstTab = await within(strip()).findByRole('tab', {
      name: FIRST.name,
    });

    fireEvent.contextMenu(firstTab, { clientX: 10, clientY: 10 });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('menuitem', { name: messages.shell.tabs.closeAll }),
    );

    expectNoTabStrip();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.getElementById('wc-main')).toHaveFocus();
  });

  it('cerrar las demás conserva la pulsada, la activa y le devuelve el foco', async () => {
    await openTabsApp('first');

    // La pulsada no es la activa: cerrar las demás cierra la activa y deja
    // esta como pestaña activa resultante. Se espera a que la activa cargue
    // para que la única pestaña con título genérico sea esta.
    await within(strip()).findByRole('tab', { name: FIRST.name });

    const secondTab = within(strip()).getByRole('tab', {
      name: messages.shell.views.entity,
    });

    fireEvent.contextMenu(secondTab, { clientX: 10, clientY: 10 });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('menuitem', { name: messages.shell.tabs.closeOthers }),
    );

    // Al quedar activa, la ficha termina de cargar y la pestaña recupera su
    // nombre real sin perder el foco.
    const remaining = await within(strip()).findByRole('tab', {
      name: SECOND.name,
    });

    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    expect(remaining).toHaveAttribute('aria-selected', 'true');
    expect(remaining).toHaveFocus();
  });

  it('una guardia que veta mantiene todas las pestañas y muestra un aviso', async () => {
    await openTabsApp('first');

    const firstTab = await within(strip()).findByRole('tab', {
      name: FIRST.name,
    });
    const unregister = registerCloseGuard(
      tabKey({ kind: 'entity', worldId: WORLD.id, entityId: SECOND.id }),
      () => false,
    );

    try {
      fireEvent.contextMenu(firstTab, { clientX: 10, clientY: 10 });

      const user = userEvent.setup();

      await user.click(
        screen.getByRole('menuitem', { name: messages.shell.tabs.closeAll }),
      );

      expect(
        await screen.findByText(messages.shell.tabs.closeBlocked),
      ).toBeInTheDocument();
      expect(within(strip()).getAllByRole('tab')).toHaveLength(2);
      expect(firstTab).toHaveAttribute('aria-selected', 'true');
    } finally {
      unregister();
    }
  });
});

describe('grupo contextual del mundo en el rail', () => {
  it('aparece con el mundo abierto y sigue a la sección desde el rail', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp();

    expect(
      screen.queryByRole('navigation', {
        name: messages.shell.worldNav.label,
      }),
    ).toBeNull();

    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const group = worldNavGroup();

    expect(within(group).getByText(world.name)).toBeInTheDocument();
    expect(
      within(group).getByRole('button', {
        name: messages.shell.worldNav.summary,
      }),
    ).toHaveAttribute('aria-current', 'page');
    await expectRailEntityCount('0');

    const user = userEvent.setup();

    await user.click(within(group).getByRole('button', { name: /^Fichas/ }));

    expect(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    ).toHaveAttribute('aria-current', 'page');

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.maps,
      }),
    );

    expect(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.maps,
      }),
    ).toHaveAttribute('aria-current', 'page');

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.graph,
      }),
    );

    expect(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.graph,
      }),
    ).toHaveAttribute('aria-current', 'page');

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: messages.graph.title,
      }),
    ).toBeInTheDocument();

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.summary,
      }),
    );

    expect(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.summary,
      }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('refresca el contador al abrir una ficha nueva y al bajarla al cambiar de vista', async () => {
    const world = makeWorld();
    const first = makeEntity({ worldId: world.id });
    const second = makeEntity({
      id: '01900000-0000-7000-8000-0000000000e5',
      worldId: world.id,
      name: 'Ficha Duplicada',
      slug: 'ficha-duplicada',
    });
    const { addEntity, removeEntity } = installApi([world], [first]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });
    await expectRailEntityCount('1');

    const user = userEvent.setup();

    await user.click(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    );
    await screen.findByRole('button', {
      name: messages.entities.card.openNamed(first.name),
    });

    // Alta ya persistida (crear o duplicar): sin remontar App y sin
    // recargar la ventana, el cambio de vista vuelve a leer el recuento.
    addEntity(second);

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.summary,
      }),
    );
    await expectRailEntityCount('2');

    // Al volver a la lista la ficha nueva ya aparece y abrirla mantiene
    // el contador refrescado en el rail.
    await user.click(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: messages.entities.card.openNamed(second.name),
      }),
    );
    await within(strip()).findByRole('tab', { name: second.name });
    await expectRailEntityCount('2');

    // Baja ya persistida (mover a la papelera): se refleja al cambiar de
    // pestaña/vista, sin recargar.
    removeEntity(second.id);

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.summary,
      }),
    );
    await expectRailEntityCount('1');
  });

  it('abrir otra ficha con la misma vista entity refresca el contador por la pestaña activa', async () => {
    const world = makeWorld();
    const first = makeEntity({ worldId: world.id });
    const second = makeEntity({
      id: '01900000-0000-7000-8000-0000000000e8',
      worldId: world.id,
      name: 'Ficha Copia',
      slug: 'ficha-copia',
    });
    const { addEntity } = installApi([world], [first]);

    // La copia se abre desde la paleta, sin pasar por la lista ni cambiar
    // de vista: la vista sigue siendo 'entity' y solo cambia la pestaña
    // activa (así importa activeKey en la clave de refresco).
    window.worldCraft.search.query = vi.fn(async () => ({
      ok: true,
      data: {
        items: [entityHit(second, world)],
        total: 1,
        tookMs: 1,
        fuzzyTerms: [],
      },
    }));

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });
    await expectRailEntityCount('1');

    const user = userEvent.setup();

    await user.click(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: messages.entities.card.openNamed(first.name),
      }),
    );
    await within(strip()).findByRole('tab', { name: first.name });
    await expectRailEntityCount('1');

    // Duplicado ya persistido; abrir su ficha activa su pestaña sin
    // cambiar de vista, lo que debe refrescar el recuento a 2.
    addEntity(second);

    await openSearchHitFromPalette(entityHit(second, world), user);

    const secondTab = await within(strip()).findByRole('tab', {
      name: second.name,
    });

    expect(secondTab).toHaveAttribute('aria-selected', 'true');
    await expectRailEntityCount('2');
  });

  it('al cambiar de mundo muestra el recuento del nuevo mundo, no el anterior', async () => {
    const firstWorld = makeWorld();
    const secondWorld = makeWorld({
      id: '01900000-0000-7000-8000-000000000002',
      name: 'Crónica del Faro',
    });
    const entityA = makeEntity({ worldId: firstWorld.id });
    const entityB1 = makeEntity({
      id: '01900000-0000-7000-8000-0000000000e6',
      worldId: secondWorld.id,
      name: 'Ficha del Faro Uno',
      slug: 'ficha-del-faro-uno',
    });
    const entityB2 = makeEntity({
      id: '01900000-0000-7000-8000-0000000000e7',
      worldId: secondWorld.id,
      name: 'Ficha del Faro Dos',
      slug: 'ficha-del-faro-dos',
    });

    installApi([firstWorld, secondWorld], [entityA, entityB1, entityB2]);

    renderApp();
    await openWorldCard(firstWorld.name);
    await screen.findByRole('heading', { level: 1, name: firstWorld.name });
    await expectRailEntityCount('1');

    const user = userEvent.setup();

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );
    await openWorldCard(secondWorld.name);
    await screen.findByRole('heading', { level: 1, name: secondWorld.name });
    await expectRailEntityCount('2');

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );
    await openWorldCard(firstWorld.name);
    await screen.findByRole('heading', { level: 1, name: firstWorld.name });
    await expectRailEntityCount('1');
  });

  it('se oculta al volver al selector sin olvidar el mundo actual', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });
    expect(worldNavGroup()).toBeInTheDocument();

    const user = userEvent.setup();

    await user.click(
      within(rail()).getByRole('button', { name: messages.shell.views.worlds }),
    );

    expect(
      screen.queryByRole('navigation', {
        name: messages.shell.worldNav.label,
      }),
    ).toBeNull();

    await openWorldCard(world.name);

    expect(worldNavGroup()).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();
  });
});

describe('edición desde el Resumen del mundo', () => {
  it('abre el diálogo desde el Resumen y guardar actualiza la vista', async () => {
    const world = makeWorld({
      slug: 'cronica-de-las-mareas',
      language: 'es',
      summary: 'Resumen original',
      description: plainTextToRichTextDocument('Descripción original.'),
      genres: ['Fantasía'],
    });
    const { updateWorld } = installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', {
      level: 2,
      name: messages.worlds.detail.summaryTitle,
    });

    const user = userEvent.setup();

    // Entrada directa desde el Resumen (#287), sin abrir el menú superior.
    await user.click(
      screen.getByRole('button', { name: messages.worlds.card.edit }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: messages.worlds.form.editTitle(world.name),
    });

    expect(dialog).toBeVisible();
    expect(
      within(dialog).getByLabelText(messages.worlds.form.nameLabel, {
        exact: false,
      }),
    ).toHaveValue(world.name);

    const summary = within(dialog).getByLabelText(
      messages.worlds.form.summaryLabel,
      { exact: false },
    );

    await user.clear(summary);
    await user.type(summary, 'Resumen actualizado');

    await user.click(
      screen.getByRole('button', { name: messages.worlds.form.submitEdit }),
    );

    await waitFor(() => {
      expect(updateWorld).toHaveBeenCalledWith(
        expect.objectContaining({
          id: world.id,
          summary: 'Resumen actualizado',
        }),
      );
    });
    expect(
      screen.queryByRole('dialog', {
        name: messages.worlds.form.editTitle(world.name),
      }),
    ).toBeNull();

    // refreshLibrary + refreshSelected dejan el nuevo resumen en la vista.
    expect(await screen.findByText('Resumen actualizado')).toBeInTheDocument();
    expect(screen.queryByText('Resumen original')).toBeNull();
  });
});

describe('pestañas persistidas entre arranques', () => {
  function preferencesWith(worldTabs: WorldTabsPreference): UiPreferences {
    return { ...idlePreferences(), worldTabs };
  }

  it('restaura las pestañas guardadas de un mundo al abrirlo', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp(
      preferencesWith({
        currentWorldId: world.id,
        entries: {
          [world.id]: {
            tabs: [
              { kind: 'world', worldId: world.id, section: 'summary' },
              { kind: 'map', worldId: world.id, mapId: MAP_ID },
            ],
            activeKey: `world:${world.id}`,
          },
        },
      }),
    );
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();

    const tabs = within(strip()).getAllByRole('tab');

    // El snapshot guarda la base activa, pero esta no es un ítem visible:
    // solo aparece el mapa y ninguna pestaña queda seleccionada (#286).
    expect(tabs).toHaveLength(1);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'false');
    expect(
      within(strip()).getByRole('button', {
        name: messages.shell.tabs.close(messages.shell.views.map),
      }),
    ).toBeInTheDocument();

    const mapTab = tabs[0];

    expect(mapTab).toHaveAccessibleName(messages.shell.views.map);
    expect(mapTab).not.toHaveAccessibleName(world.name);
    expect(mapTab.querySelector('.wc-tab-strip__icon svg')).not.toBeNull();
    expect(mapTab.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
  });

  it('restaura la sección Grafo guardada al abrir el mundo', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp(
      preferencesWith({
        currentWorldId: world.id,
        entries: {
          [world.id]: {
            tabs: [{ kind: 'world', worldId: world.id, section: 'graph' }],
            activeKey: `world:${world.id}`,
          },
        },
      }),
    );
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: messages.graph.title,
      }),
    ).toBeInTheDocument();
    expect(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.graph,
      }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      await screen.findByText(messages.graph.emptyEntitiesTitle),
    ).toBeInTheDocument();
  });

  it('restaura la sección Escritura guardada al abrir el mundo', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp(
      preferencesWith({
        currentWorldId: world.id,
        entries: {
          [world.id]: {
            tabs: [{ kind: 'world', worldId: world.id, section: 'writing' }],
            activeKey: `world:${world.id}`,
          },
        },
      }),
    );
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: messages.writing.title,
      }),
    ).toBeInTheDocument();
    expect(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.writing,
      }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      await screen.findByText(messages.writing.chapters.empty),
    ).toBeInTheDocument();
  });

  it('restaura la pestaña de capítulo activa y monta su página', async () => {
    const world = makeWorld();
    const chapter = makeChapter({ worldId: world.id });
    const chapterTab = {
      kind: 'chapter' as const,
      worldId: world.id,
      bookId: BOOK_ID,
      chapterId: chapter.id,
    };

    installApi([world]);
    window.worldCraft.writing.getChapter = vi.fn(async () => ({
      ok: true,
      data: makeChapterDetail(chapter),
    }));

    renderApp(
      preferencesWith({
        currentWorldId: world.id,
        entries: {
          [world.id]: {
            tabs: [
              { kind: 'world', worldId: world.id, section: 'writing' },
              chapterTab,
            ],
            activeKey: tabKey(chapterTab),
          },
        },
      }),
    );
    await openWorldCard(world.name);

    await findChapterEditor(chapter.title);
    expect(
      screen.queryByRole('heading', { level: 2, name: chapter.title }),
    ).toBeNull();
    expect(
      within(strip()).getByRole('tab', {
        name: messages.shell.views['writing-chapter'],
      }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('nombra la ficha abierta desde la lista con su nombre e icono', async () => {
    const world = makeWorld();
    const entity = makeEntity({ worldId: world.id });

    installApi([world], [entity]);

    renderApp({
      ...preferencesWith({
        currentWorldId: world.id,
        entries: {
          [world.id]: {
            tabs: [
              { kind: 'world', worldId: world.id, section: 'summary' },
              { kind: 'entity', worldId: world.id, entityId: entity.id },
            ],
            activeKey: `world:${world.id}`,
          },
        },
      }),
      recentLocation: {
        kind: 'entity',
        worldId: world.id,
        entityId: entity.id,
        entityName: 'La Ficha Perdida',
      },
    });
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();

    // La lista entrega el resumen de la ficha al abrirla: la pestaña nace con
    // su nombre y su icono sin esperar a que cargue.
    const user = userEvent.setup();

    await user.click(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: messages.entities.card.openNamed(entity.name),
      }),
    );

    const entityTab = await within(strip()).findByRole('tab', {
      name: entity.name,
    });

    expect(entityTab).toHaveAccessibleName(entity.name);
    expect(entityTab).not.toHaveAccessibleName(world.name);
    expect(entityTab.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
    expect(entityTab.querySelector('.wc-tab-strip__icon svg')).not.toBeNull();
  });

  it('nombra la pestaña del mapa abierto desde la lista con su nombre e icono', async () => {
    const world = makeWorld();
    const map = makeMapSummary({ worldId: world.id });
    const renamed = { ...map, name: 'Costa renombrada' };

    installApi([world]);
    // La lista entrega el resumen del mapa al abrirlo; la segunda carga
    // simula un renombrado para comprobar que la pestaña se actualiza.
    window.worldCraft.maps.list = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        data: { items: [map], nextCursor: null, available: true },
      })
      .mockResolvedValue({
        ok: true,
        data: { items: [renamed], nextCursor: null, available: true },
      });
    // El editor se carga en diferido: sin detalle no entra en el raster.
    window.worldCraft.maps.get = vi.fn(async () => ({ ok: true, data: null }));

    renderApp(
      preferencesWith({
        currentWorldId: world.id,
        entries: {
          [world.id]: {
            tabs: [
              { kind: 'world', worldId: world.id, section: 'summary' },
              { kind: 'map', worldId: world.id, mapId: MAP_ID },
            ],
            activeKey: `world:${world.id}`,
          },
        },
      }),
    );
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();

    // La pestaña persistida no trae metadatos: muestra la etiqueta genérica
    // hasta que la lista aporta el nombre del mapa.
    expect(
      within(strip()).getByRole('tab', { name: messages.shell.views.map }),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.maps,
      }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: messages.maps.card.openNamed(map.name),
      }),
    );

    const mapTab = await within(strip()).findByRole('tab', { name: map.name });

    expect(mapTab).toHaveAccessibleName(map.name);
    expect(mapTab).not.toHaveAccessibleName(world.name);
    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    expect(mapTab.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
    expect(mapTab.querySelector('.wc-tab-strip__icon svg')).not.toBeNull();

    // Reabrir el mismo mapa no duplica la pestaña: el nombre fresco sustituye
    // al anterior.
    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.maps,
      }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: messages.maps.card.openNamed(renamed.name),
      }),
    );

    const renamedTab = await within(strip()).findByRole('tab', {
      name: renamed.name,
    });

    expect(renamedTab).toHaveAccessibleName(renamed.name);
    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    expect(renamedTab.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
  });

  it('crea la pestaña del mapa pulsado en la lista cuando aún no estaba abierta', async () => {
    const world = makeWorld();
    const map = makeMapSummary({ worldId: world.id, name: 'Costa nueva' });

    installApi([world]);
    window.worldCraft.maps.list = vi.fn(async () => ({
      ok: true,
      data: { items: [map], nextCursor: null, available: true },
    }));
    window.worldCraft.maps.get = vi.fn(async () => ({ ok: true, data: null }));

    renderApp(
      preferencesWith({
        currentWorldId: world.id,
        entries: {
          [world.id]: {
            tabs: [{ kind: 'world', worldId: world.id, section: 'summary' }],
            activeKey: `world:${world.id}`,
          },
        },
      }),
    );
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();
    // Solo está la base en el modelo: sin tira visible.
    expectNoTabStrip();

    const user = userEvent.setup();

    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.maps,
      }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: messages.maps.card.openNamed(map.name),
      }),
    );

    const mapTab = await within(strip()).findByRole('tab', { name: map.name });

    expect(mapTab).toHaveAccessibleName(map.name);
    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    expect(mapTab.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
    expect(mapTab.querySelector('.wc-tab-strip__icon svg')).not.toBeNull();
  });

  it('abre un mapa desde la búsqueda con su título genérico y sin duplicar', async () => {
    const world = makeWorld();
    const hit: SearchHit = {
      id: `map:${MAP_ID}`,
      kind: 'map',
      sourceId: MAP_ID,
      contextId: null,
      worldId: world.id,
      worldName: world.name,
      title: 'Costa norte',
      titleHighlight: 'Costa norte',
      snippet: '',
      status: 'active',
      isFavorite: false,
      updatedAt: 1_760_000_000_000,
    };

    installApi([world]);
    window.worldCraft.maps.get = vi.fn(async () => ({ ok: true, data: null }));
    window.worldCraft.search.query = vi.fn(async () => ({
      ok: true,
      data: { items: [hit], total: 1, tookMs: 1, fuzzyTerms: [] },
    }));

    renderApp();
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    async function openMapFromPalette(): Promise<void> {
      await user.click(
        screen.getByRole('button', { name: messages.shell.searchTrigger }),
      );
      await user.type(
        screen.getByRole('combobox', { name: messages.palette.inputLabel }),
        hit.title,
      );
      await user.click(
        await screen.findByRole('option', {
          name: new RegExp(`${hit.title}.*${messages.search.kinds.map}`),
        }),
      );
    }

    await openMapFromPalette();

    const mapTab = await within(strip()).findByRole('tab', {
      name: messages.shell.views.map,
    });

    expect(mapTab).toHaveAccessibleName(messages.shell.views.map);
    expect(mapTab).not.toHaveAccessibleName(hit.title);
    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    expect(mapTab.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
    expect(mapTab.querySelector('.wc-tab-strip__icon svg')).not.toBeNull();

    // La búsqueda no entrega descriptor: reabrir el mismo resultado activa la
    // pestaña existente sin duplicarla ni cambiar su título genérico.
    await openMapFromPalette();

    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
    expect(
      within(strip()).getByRole('tab', { name: messages.shell.views.map }),
    ).toBeInTheDocument();
  });

  it('titula la ficha abierta desde la búsqueda cuando termina de cargar', async () => {
    const world = makeWorld();
    const entity = makeEntity({ worldId: world.id });
    const hit = entityHit(entity, world);

    installApi([world], [entity]);
    window.worldCraft.search.query = vi.fn(async () => ({
      ok: true,
      data: { items: [hit], total: 1, tookMs: 1, fuzzyTerms: [] },
    }));

    renderApp();
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSearchHitFromPalette(hit, user);

    // La búsqueda no entrega descriptor: sin el aviso de carga la pestaña se
    // quedaría con la etiqueta genérica (caso cubierto más abajo).
    const entityTab = await within(strip()).findByRole('tab', {
      name: entity.name,
    });

    expect(entityTab).toHaveAccessibleName(entity.name);
    expect(entityTab).not.toHaveAccessibleName(messages.shell.views.entity);
    expect(entityTab.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
    expect(entityTab.querySelector('.wc-tab-strip__icon svg')).not.toBeNull();
    expect(within(strip()).getAllByRole('tab')).toHaveLength(1);
  });

  it('actualiza solo la pestaña de la ficha que carga', async () => {
    const world = makeWorld();
    const first = makeEntity({
      id: '01900000-0000-7000-8000-0000000000e3',
      name: 'Mara Viento',
      typeIcon: 'user-round',
      typeColor: 'moss',
    });
    const second = makeEntity({
      id: '01900000-0000-7000-8000-0000000000e4',
      name: 'Puerto Sal',
      typeIcon: 'building-2',
      typeColor: 'ochre',
    });
    const firstHit = entityHit(first, world);
    const secondHit = entityHit(second, world);

    installApi([world], [first, second]);
    window.worldCraft.search.query = vi.fn(async () => ({
      ok: true,
      data: {
        items: [firstHit, secondHit],
        total: 2,
        tookMs: 1,
        fuzzyTerms: [],
      },
    }));

    renderApp();
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSearchHitFromPalette(firstHit, user);
    const firstTab = await within(strip()).findByRole('tab', {
      name: first.name,
    });

    await openSearchHitFromPalette(secondHit, user);
    const secondTab = await within(strip()).findByRole('tab', {
      name: second.name,
    });

    expect(firstTab).toHaveAccessibleName(first.name);
    expect(secondTab).toHaveAccessibleName(second.name);
    expect(within(strip()).getAllByRole('tab')).toHaveLength(2);
    expect(firstTab.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
    expect(secondTab.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
    expect(firstTab.querySelector('.wc-tab-strip__icon svg')).not.toBeNull();
    expect(secondTab.querySelector('.wc-tab-strip__icon svg')).not.toBeNull();
  });

  it('borrar la ficha cierra su pestaña sin dejar título colgado', async () => {
    const world = makeWorld();
    const entity = makeEntity({ worldId: world.id });
    const hit = entityHit(entity, world);
    const removeEntity = vi.fn(async () => ({
      ok: true as const,
      data: { deleted: true },
    }));
    const type = makeType(entity);

    installApi([world], [entity]);
    window.worldCraft.search.query = vi.fn(async () => ({
      ok: true,
      data: { items: [hit], total: 1, tookMs: 1, fuzzyTerms: [] },
    }));
    // Sin tipo resuelto la ficha no dibuja la cabecera con el menú de acciones.
    window.worldCraft.entityTypes.list = vi.fn(async () => ({
      ok: true as const,
      data: [type],
    }));
    window.worldCraft.entities.remove = removeEntity;

    renderApp();
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSearchHitFromPalette(hit, user);
    await within(strip()).findByRole('tab', { name: entity.name });

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.entities.detail.delete }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.entities.detail.deleteTitle(entity.name),
    });

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.deleteSubmit,
      }),
    );

    await waitFor(() => {
      expect(removeEntity).toHaveBeenCalled();
      expect(screen.queryByRole('tab', { name: entity.name })).toBeNull();
    });
    // Al borrarse la única pestaña de elemento, la vista cae a la sección
    // base: no hay tira ni pestaña del mundo visible (#286).
    expectNoTabStrip();
    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();
  });

  it('renombrar la ficha actualiza el título de su pestaña', async () => {
    const world = makeWorld();
    const entity = makeEntity({ worldId: world.id });
    const hit = entityHit(entity, world);
    const renamed = 'Mara de las Nieblas';

    installApi([world], [entity]);
    window.worldCraft.search.query = vi.fn(async () => ({
      ok: true,
      data: { items: [hit], total: 1, tookMs: 1, fuzzyTerms: [] },
    }));
    window.worldCraft.entityTypes.list = vi.fn(async () => ({
      ok: true as const,
      data: [makeType(entity)],
    }));

    renderApp();
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();

    const user = userEvent.setup();

    await openSearchHitFromPalette(hit, user);
    await within(strip()).findByRole('tab', { name: entity.name });

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.edit }),
    );

    const header = document.querySelector<HTMLElement>('.wc-document-header');
    const name = within(header as HTMLElement).getByLabelText(
      messages.entities.detail.nameLabel,
      { exact: false },
    );

    await user.clear(name);
    await user.type(name, renamed);
    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.done }),
    );

    // El efecto de carga se repite con la ficha guardada: el título de la
    // pestaña se refresca sin lógica extra de renombrado.
    expect(
      await within(strip()).findByRole('tab', { name: renamed }),
    ).toBeInTheDocument();
    expect(
      within(strip()).queryByRole('tab', { name: entity.name }),
    ).toBeNull();
  });

  it('usa la etiqueta de Ficha como respaldo sin metadatos ni destino recordado', async () => {
    const world = makeWorld();
    const entityId = '01900000-0000-7000-8000-0000000000e2';

    installApi([world]);

    renderApp(
      preferencesWith({
        currentWorldId: world.id,
        entries: {
          [world.id]: {
            tabs: [
              { kind: 'world', worldId: world.id, section: 'summary' },
              { kind: 'entity', worldId: world.id, entityId },
            ],
            activeKey: `world:${world.id}`,
          },
        },
      }),
    );
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();

    const entityTab = within(strip()).getByRole('tab', {
      name: messages.shell.views.entity,
    });

    expect(entityTab).toHaveAccessibleName(messages.shell.views.entity);
    // La base activa no selecciona ninguna pestaña de elemento (#286).
    expect(entityTab).toHaveAttribute('aria-selected', 'false');
    expect(entityTab).not.toHaveAccessibleName(world.name);
    expect(entityTab.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
    expect(entityTab.querySelector('.wc-tab-strip__icon svg')).not.toBeNull();
  });

  it('descarta el snapshot de mundos que ya no existen', async () => {
    const world = makeWorld();
    const ghostId = '01900000-0000-7000-8000-0000000000ff';

    installApi([world]);

    renderApp(
      preferencesWith({
        currentWorldId: ghostId,
        entries: {
          [ghostId]: {
            tabs: [{ kind: 'world', worldId: ghostId, section: 'maps' }],
            activeKey: `world:${ghostId}`,
          },
        },
      }),
    );
    await openWorldCard(world.name);

    expect(
      await screen.findByRole('heading', { level: 1, name: world.name }),
    ).toBeInTheDocument();
    expectNoTabStrip();
  });

  it('persiste el snapshot con debounce al cambiar de sección', async () => {
    const world = makeWorld();
    const { update } = installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

    await user.click(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    );

    await waitFor(() => {
      expect(
        update.mock.calls.some(
          ([patch]) => 'worldTabs' in (patch as Record<string, unknown>),
        ),
      ).toBe(true);
    });

    const lastWorldTabsSnapshot = (): WorldTabsPreference | undefined =>
      update.mock.calls
        .map(
          ([patch]) => (patch as { worldTabs?: WorldTabsPreference }).worldTabs,
        )
        .filter(
          (snapshot): snapshot is WorldTabsPreference => snapshot !== undefined,
        )
        .at(-1);
    const persisted = lastWorldTabsSnapshot();

    expect(persisted?.currentWorldId).toBe(world.id);
    expect(persisted?.entries[world.id]?.tabs).toEqual([
      { kind: 'world', worldId: world.id, section: 'entities' },
    ]);

    // Escritura es otra sección de la base: también se persiste.
    await user.click(
      within(worldNavGroup()).getByRole('button', {
        name: messages.shell.worldNav.writing,
      }),
    );

    await waitFor(() => {
      expect(lastWorldTabsSnapshot()?.entries[world.id]?.tabs).toEqual([
        { kind: 'world', worldId: world.id, section: 'writing' },
      ]);
    });
  });

  it('retira del snapshot el mundo borrado', async () => {
    const world = makeWorld();
    const { update } = installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: messages.shell.viewMenuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.worlds.card.delete }),
    );
    await user.click(
      screen.getByRole('button', {
        name: messages.worlds.confirm.deleteSubmit,
      }),
    );

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith({
        worldTabs: { currentWorldId: null, entries: {} },
      });
    });
  });

  it('vacía el debounce pendiente al desmontar', async () => {
    const world = makeWorld();
    const { update } = installApi([world]);

    const { unmount } = renderApp();

    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

    await user.click(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    );
    update.mockClear();
    unmount();

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        worldTabs: expect.objectContaining({
          currentWorldId: world.id,
          entries: expect.objectContaining({
            [world.id]: expect.objectContaining({
              activeKey: `world:${world.id}`,
            }),
          }),
        }),
      }),
    );
  });
});

describe('reinicio del scroll al cambiar de vista', () => {
  function main(): HTMLElement {
    const el = document.getElementById('wc-main');

    expect(el).not.toBeNull();

    return el as HTMLElement;
  }

  /**
   * Deja el contenedor desplazado y las llamadas a `scrollTo` a cero para
   * poder atribuir el siguiente reinicio a la navegación que viene.
   */
  function prepareScroll(): HTMLElement {
    const el = main();

    el.scrollTop = 240;
    el.scrollLeft = 32;
    windowScrollTo.mockClear();
    elementScrollTo.mockClear();

    return el;
  }

  function expectScrollReset(el: HTMLElement): void {
    expect(windowScrollTo).toHaveBeenCalledWith({
      top: 0,
      left: 0,
      behavior: 'instant',
    });
    expect(elementScrollTo).toHaveBeenCalledWith({
      top: 0,
      left: 0,
      behavior: 'instant',
    });
    expect(el.scrollTop).toBe(0);
    expect(el.scrollLeft).toBe(0);
  }

  it('en el primer render no roba el foco ni reinicia el scroll', async () => {
    installApi([makeWorld()]);

    renderApp();
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.worlds,
    });

    const el = main();

    el.scrollTop = 240;

    expect(windowScrollTo).not.toHaveBeenCalled();
    expect(elementScrollTo).not.toHaveBeenCalled();
    expect(el.scrollTop).toBe(240);
    expect(document.activeElement).not.toBe(el);
  });

  it('al cambiar de sección o de vista global reinicia ventana y contenedor', async () => {
    const world = makeWorld();

    installApi([world]);

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();
    const el = prepareScroll();

    await user.click(
      within(worldNavGroup()).getByRole('button', { name: /^Fichas/ }),
    );

    await waitFor(() => {
      expectScrollReset(el);
      expect(el).toHaveFocus();
    });

    // Ajustes es una vista global: también empieza arriba del todo.
    prepareScroll();
    await user.click(
      screen.getByRole('button', {
        name: messages.shell.views.settings,
        exact: true,
      }),
    );
    await screen.findByRole('heading', {
      level: 1,
      name: messages.shell.views.settings,
    });

    expectScrollReset(el);
  });

  it('abrir otra ficha con la misma vista también reinicia el scroll', async () => {
    const world = makeWorld();
    const first = makeEntity({
      id: '01900000-0000-7000-8000-0000000000e3',
      name: 'Mara Viento',
    });
    const second = makeEntity({
      id: '01900000-0000-7000-8000-0000000000e4',
      name: 'Puerto Sal',
      typeIcon: 'building-2',
      typeColor: 'ochre',
    });

    installApi([world], [first, second]);
    window.worldCraft.search.query = vi.fn(async () => ({
      ok: true,
      data: {
        items: [entityHit(first, world), entityHit(second, world)],
        total: 2,
        tookMs: 1,
        fuzzyTerms: [],
      },
    }));

    renderApp();
    await openWorldCard(world.name);
    await screen.findByRole('heading', { level: 1, name: world.name });

    const user = userEvent.setup();

    await openSearchHitFromPalette(entityHit(first, world), user);
    await within(strip()).findByRole('tab', { name: first.name });

    const el = prepareScroll();

    // La vista sigue siendo `entity`: manda el cambio de pestaña activa.
    await openSearchHitFromPalette(entityHit(second, world), user);
    await within(strip()).findByRole('tab', { name: second.name });

    expectScrollReset(el);
  });
});
