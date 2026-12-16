import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { EntityDetailPage } from '@/renderer/pages/entity-detail-page';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  applyEntityViewPatch,
  createDefaultUiPreferences,
  type EntityViewPatch,
  type EntityViewPreferences,
} from '@/shared/contracts/preferences';
import type {
  AssetImportResult,
  AssetSummary,
} from '@/shared/contracts/assets';
import {
  ENTITY_CUSTOM_FIELDS_MAX,
  ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH,
  ENTITY_CUSTOM_SECTIONS_MAX,
  ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH,
  type EntityCustomField,
  type EntityCustomSection,
  type EntityDetail,
  type EntityDuplicateInput,
  type EntityDuplicateResult,
  type EntitySummary,
  type EntityTag,
  type EntityUpdateInput,
} from '@/shared/contracts/entities';
import type { EntityTypeSummary } from '@/shared/contracts/entity-types';
import type { RelationEdge, RelationType } from '@/shared/contracts/relations';
import type { IpcResult } from '@/shared/contracts/result';
import type { WorldCraftApi } from '@/shared/contracts/world-craft-api';
import type { WorldDetail } from '@/shared/contracts/worlds';
import {
  buildImagePrompt,
  MAX_IMAGE_PROMPT_LENGTH,
} from '@/shared/entities/image-prompt';

process.env.TZ = 'America/Los_Angeles';

const BASE_TIME = 1_760_000_000_000;
const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const ENTITY_ID = '01900000-0000-7000-8000-000000000002';
const PUERTO_ID = '01900000-0000-7000-8000-000000000003';
const TYPE_ID = '018f0000-0000-7000-8000-000000000109';
const RELATION_TYPE_ID = '018f0000-0000-7000-8000-000000000110';
const TAG_ID = '01900000-0000-7000-8000-000000000004';
const TAG_SUR_ID = '01900000-0000-7000-8000-000000000005';
const ASSET_ID = '01900000-0000-7000-8000-000000000006';
const NUEVA_ID = '01900000-0000-7000-8000-000000000007';
const GALERIA_ID = '01900000-0000-7000-8000-000000000008';
const OTRA_ENTITY_ID = '01900000-0000-7000-8000-000000000009';
const COPIA_ID = '01900000-0000-7000-8000-000000000010';

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
});

// Portapapeles de #303: se guarda el descriptor propio al cargar el módulo
// (si jsdom no define ninguno, borrar la propiedad propia expone el original)
// y cada mock se restaura en `afterEach` para no contaminar el resto de la suite.
const clipboardDescriptorAtLoad = Object.getOwnPropertyDescriptor(
  navigator,
  'clipboard',
);

function setClipboardMock(value: unknown): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value,
  });
}

afterEach(() => {
  if (clipboardDescriptorAtLoad !== undefined) {
    Object.defineProperty(navigator, 'clipboard', clipboardDescriptorAtLoad);
  } else {
    Reflect.deleteProperty(navigator, 'clipboard');
  }
});

const world: WorldDetail = {
  id: WORLD_ID,
  name: 'Las Mareas Grises',
  slug: 'las-mareas-grises',
  summary: 'Una historia de mareas y cartógrafos.',
  genres: ['Fantasía'],
  language: 'es',
  status: 'active',
  coverAssetId: null,
  createdAt: BASE_TIME,
  updatedAt: BASE_TIME,
  archivedAt: null,
  description: null,
};

const norte: EntityTag = {
  id: TAG_ID,
  worldId: WORLD_ID,
  name: 'Norte',
  color: 'ochre',
  createdAt: BASE_TIME,
};

const sur: EntityTag = {
  id: TAG_SUR_ID,
  worldId: WORLD_ID,
  name: 'Sur',
  color: 'moss',
  createdAt: BASE_TIME,
};

const retrato: AssetSummary = {
  id: ASSET_ID,
  worldId: WORLD_ID,
  width: 512,
  height: 512,
  alt: 'Retrato',
  createdAt: BASE_TIME,
};

const imagenNueva: AssetSummary = {
  id: NUEVA_ID,
  worldId: WORLD_ID,
  width: 800,
  height: 600,
  alt: 'Imagen nueva',
  createdAt: BASE_TIME + 10,
};

const imagenGaleria: AssetSummary = {
  id: GALERIA_ID,
  worldId: WORLD_ID,
  width: 640,
  height: 480,
  alt: 'Foto de la galería',
  createdAt: BASE_TIME + 20,
};

const puerto: EntitySummary = {
  id: PUERTO_ID,
  worldId: WORLD_ID,
  typeId: TYPE_ID,
  typeKey: 'city',
  typeName: 'Ciudad',
  typeIcon: 'building-2',
  typeColor: 'ochre',
  name: 'Puerto Sal',
  slug: 'puerto-sal',
  aliases: [],
  summary: null,
  imageAssetId: null,
  isFavorite: false,
  status: 'active',
  tags: [],
  createdAt: BASE_TIME,
  updatedAt: BASE_TIME,
};

const baseType: EntityTypeSummary = {
  id: TYPE_ID,
  worldId: null,
  key: 'character',
  name: 'Personaje',
  icon: 'user-round',
  color: 'moss',
  isSystem: true,
  fields: [
    { key: 'origen', label: 'Origen', type: 'text', required: false },
    { key: 'edad', label: 'Edad', type: 'number', required: false },
    { key: 'fundacion', label: 'Fundación', type: 'date', required: false },
    {
      key: 'rango',
      label: 'Rango',
      type: 'select',
      required: false,
      options: [
        { value: 'capitana', label: 'Capitana' },
        { value: 'piloto', label: 'Piloto' },
      ],
    },
    {
      key: 'aliado',
      label: 'Aliado',
      type: 'reference',
      required: false,
    },
  ],
  createdAt: BASE_TIME,
  updatedAt: BASE_TIME,
};

/**
 * Plantilla de #311 con las secciones entrelazadas a propósito:
 * general (`origen`) → «Trayectoria» (`edad`) → general (`fundacion`) →
 * «Trayectoria» (`rango`) → «Vínculos» (`aliado`). Al agrupar, los dos campos
 * generales deben fusionarse en su primera posición y «Trayectoria» reunirse
 * en un solo grupo, sin que `baseType` cambie para el resto de la suite.
 */
const sectionedType: EntityTypeSummary = {
  ...baseType,
  fields: [
    { key: 'origen', label: 'Origen', type: 'text', required: false },
    {
      key: 'edad',
      label: 'Edad',
      type: 'number',
      required: false,
      section: 'Trayectoria',
    },
    { key: 'fundacion', label: 'Fundación', type: 'date', required: false },
    {
      key: 'rango',
      label: 'Rango',
      type: 'select',
      required: false,
      section: 'Trayectoria',
      options: [
        { value: 'capitana', label: 'Capitana' },
        { value: 'piloto', label: 'Piloto' },
      ],
    },
    {
      key: 'aliado',
      label: 'Aliado',
      type: 'reference',
      required: false,
      section: 'Vínculos',
    },
  ],
};

const baseEntity: EntityDetail = {
  id: ENTITY_ID,
  worldId: WORLD_ID,
  typeId: TYPE_ID,
  typeKey: 'character',
  typeName: 'Personaje',
  typeIcon: 'user-round',
  typeColor: 'moss',
  name: 'Mara Viento',
  slug: 'mara-viento',
  aliases: ['La Cartógrafa'],
  summary: 'Cartógrafa de las mareas.',
  description: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Mara dibuja mapas con tinta de sal.' },
        ],
      },
    ],
  },
  attributes: {
    origen: 'Puerto Sal',
    edad: 34,
    fundacion: '2026-01-01',
    rango: 'capitana',
    aliado: PUERTO_ID,
  },
  imageAssetId: ASSET_ID,
  gallery: [{ assetId: ASSET_ID, width: 512, height: 512, alt: 'Retrato' }],
  isFavorite: false,
  status: 'active',
  tags: [norte],
  createdAt: BASE_TIME,
  updatedAt: BASE_TIME,
};

const entidadDuplicada: EntityDetail = {
  ...baseEntity,
  id: COPIA_ID,
  name: 'Copia de Mara Viento',
  slug: 'copia-de-mara-viento',
};

const historiaSection: EntityCustomSection = {
  id: 'seccion-historia',
  title: 'Historia',
  document: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Nació entre mareas.' }],
      },
    ],
  },
};

const rasgosSection: EntityCustomSection = {
  id: 'seccion-rasgos',
  title: 'Rasgos físicos',
  document: { type: 'doc' },
};

const relationType: RelationType = {
  id: RELATION_TYPE_ID,
  worldId: null,
  key: 'located-in',
  name: 'Ubicado en',
  inverseName: 'Contiene',
  color: 'prussian',
  isSystem: true,
  createdAt: BASE_TIME,
  updatedAt: BASE_TIME,
};

const RELATION_ID = '01900000-0000-7000-8000-000000000020';
const BACKLINK_ID = '01900000-0000-7000-8000-000000000021';
const ALTAR_ID = '01900000-0000-7000-8000-000000000022';

const outgoingRelation: RelationEdge = {
  id: RELATION_ID,
  worldId: WORLD_ID,
  typeId: RELATION_TYPE_ID,
  typeKey: relationType.key,
  typeName: relationType.name,
  typeInverseName: relationType.inverseName,
  typeColor: relationType.color,
  isSystemType: true,
  label: null,
  inverseLabel: null,
  notes: 'Vive aquí desde niña.',
  strength: 4,
  metadata: {},
  source: {
    id: ENTITY_ID,
    name: 'Mara Viento',
    typeKey: 'character',
    typeName: 'Personaje',
    typeIcon: 'user-round',
    typeColor: 'moss',
  },
  target: {
    id: PUERTO_ID,
    name: 'Puerto Sal',
    typeKey: 'city',
    typeName: 'Ciudad',
    typeIcon: 'building-2',
    typeColor: 'ochre',
  },
  createdAt: BASE_TIME,
  updatedAt: BASE_TIME,
};

const backlinkRelation: RelationEdge = {
  ...outgoingRelation,
  id: BACKLINK_ID,
  notes: null,
  source: {
    id: ALTAR_ID,
    name: 'Altar de sal',
    typeKey: 'place',
    typeName: 'Lugar',
    typeIcon: 'map-pin',
    typeColor: 'danger',
  },
  target: {
    id: ENTITY_ID,
    name: 'Mara Viento',
    typeKey: 'character',
    typeName: 'Personaje',
    typeIcon: 'user-round',
    typeColor: 'moss',
  },
};

interface ApiOptions {
  readonly type?: EntityTypeSummary;
  readonly entity?: EntityDetail;
  /** Detalles alternativos por id para ejercitar el cambio de ficha. */
  readonly entitiesById?: Readonly<Record<string, EntityDetail>>;
  readonly entityError?: boolean;
  readonly updateError?: boolean | (() => boolean);
  readonly updateImpl?: (
    input: EntityUpdateInput,
  ) => Promise<IpcResult<EntityDetail>>;
  readonly duplicateImpl?: (
    input: EntityDuplicateInput,
  ) => Promise<IpcResult<EntityDuplicateResult>>;
  readonly relationsErrorOnce?: boolean;
  readonly relations?: readonly RelationEdge[];
  readonly assets?: readonly AssetSummary[];
  readonly importImpl?: (input: {
    readonly worldId: string;
  }) => Promise<IpcResult<AssetImportResult>>;
}

function createApi(options: ApiOptions = {}) {
  const entity = options.entity ?? baseEntity;
  const type = options.type ?? baseType;
  const update = vi.fn(async (input: EntityUpdateInput) => {
    if (options.updateImpl !== undefined) {
      return options.updateImpl(input);
    }

    const shouldFail =
      typeof options.updateError === 'function'
        ? options.updateError()
        : options.updateError === true;

    return shouldFail
      ? { ok: false as const, error: { code: 'internal', message: 'fallo' } }
      : {
          ok: true as const,
          data: {
            ...entity,
            ...input,
            updatedAt: BASE_TIME + 1,
          } as EntityDetail,
        };
  });
  const get = vi.fn(async (input?: { readonly id: string }) =>
    options.entityError === true
      ? { ok: false as const, error: { code: 'internal', message: 'fallo' } }
      : {
          ok: true as const,
          data:
            (input === undefined
              ? undefined
              : options.entitiesById?.[input.id]) ?? entity,
        },
  );
  let relationListCalls = 0;
  const listRelations = vi.fn(async () => {
    relationListCalls += 1;

    return options.relationsErrorOnce === true && relationListCalls === 1
      ? { ok: false as const, error: { code: 'internal', message: 'fallo' } }
      : { ok: true as const, data: options.relations ?? [] };
  });
  const setFavorite = vi.fn(async (input: { readonly favorite: boolean }) => ({
    ok: true as const,
    data: { ...entity, isFavorite: input.favorite },
  }));
  const duplicate = vi.fn(async (input: EntityDuplicateInput) => {
    if (options.duplicateImpl !== undefined) {
      return options.duplicateImpl(input);
    }

    return { ok: true as const, data: entidadDuplicada };
  });
  const remove = vi.fn(async () => ({
    ok: true as const,
    data: { deleted: true },
  }));
  const removeRelation = vi.fn(async () => ({
    ok: true as const,
    data: { deleted: true },
  }));
  const importAssets = vi.fn(async (input: { readonly worldId: string }) => {
    if (options.importImpl !== undefined) {
      return options.importImpl(input);
    }

    return {
      ok: true as const,
      data: { imported: [] },
    };
  });
  // Solo el listado vacío: el detalle monta el historial, pero la cobertura
  // completa de guardado/restauración vive en entity-history.test.tsx.
  const listVersions = vi.fn(async () => ({ ok: true as const, data: [] }));

  const api = {
    entities: {
      get,
      list: vi.fn(async () => ({ ok: true as const, data: [puerto] })),
      update,
      setFavorite,
      duplicate,
      remove,
    },
    entityTypes: {
      list: vi.fn(async () => ({ ok: true as const, data: [type] })),
    },
    tags: {
      list: vi.fn(async () => ({
        ok: true as const,
        data: [norte, sur],
      })),
      create: vi.fn(),
    },
    assets: {
      list: vi.fn(async () => ({
        ok: true as const,
        data: options.assets ?? [retrato],
      })),
      import: importAssets,
    },
    relationTypes: {
      list: vi.fn(async () => ({
        ok: true as const,
        data: [relationType],
      })),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
    },
    relations: {
      list: listRelations,
      create: vi.fn(),
      update: vi.fn(),
      remove: removeRelation,
    },
    versions: {
      list: listVersions,
    },
  } as unknown as WorldCraftApi;

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: api,
  });

  return {
    api,
    get,
    update,
    setFavorite,
    duplicate,
    remove,
    removeRelation,
    importAssets,
    listVersions,
  };
}

let viewState: EntityViewPreferences = createDefaultUiPreferences().entityView;

function renderPage(options: ApiOptions = {}) {
  const mocks = createApi(options);
  const onBack = vi.fn();
  const onNotify = vi.fn();
  const onOpenEntity = vi.fn();
  const onEntityLoaded = vi.fn();
  const onEntityRemoved = vi.fn();

  function Harness({ entityId }: { readonly entityId: string }) {
    const [entityView, setEntityView] = useState<EntityViewPreferences>(
      () => viewState,
    );
    const onEntityViewChange = (patch: EntityViewPatch): void => {
      viewState = applyEntityViewPatch(viewState, patch);
      setEntityView(viewState);
    };

    return (
      <EntityDetailPage
        world={world}
        entityId={entityId}
        onBack={onBack}
        onOpenEntity={onOpenEntity}
        onNotify={onNotify}
        onEntityLoaded={onEntityLoaded}
        onEntityRemoved={onEntityRemoved}
        entityView={entityView}
        onEntityViewChange={onEntityViewChange}
      />
    );
  }

  function pageTree(id: string) {
    return (
      <I18nProvider locale="es">
        <Harness entityId={id} />
      </I18nProvider>
    );
  }

  const view = render(pageTree(ENTITY_ID));

  return {
    ...view,
    ...mocks,
    onBack,
    onNotify,
    onOpenEntity,
    onEntityLoaded,
    onEntityRemoved,
    // Renderiza la misma instancia de página con otra ficha, sin `key`:
    // ejercita el efecto de carga que reinicia cabecera y sección en edición.
    rerenderWithEntityId: (id: string): void => {
      view.rerender(pageTree(id));
    },
  };
}

async function waitForEntity(name = 'Mara Viento'): Promise<void> {
  await screen.findByRole('heading', { level: 2, name });
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

function saveStatus(): HTMLElement {
  const status = document.querySelector<HTMLElement>('.wc-save-state');

  if (status === null) {
    throw new Error('No se encontró el estado de guardado.');
  }

  return status;
}

function headerNameField(): HTMLInputElement {
  const header = document.querySelector<HTMLElement>('.wc-document-header');

  if (header === null) {
    throw new Error('No se encontró la cabecera del documento.');
  }

  return within(header).getByLabelText(messages.entities.detail.nameLabel, {
    exact: false,
  }) as HTMLInputElement;
}

async function enterEdit(
  user: ReturnType<typeof userEvent.setup>,
): Promise<HTMLInputElement> {
  await user.click(
    screen.getByRole('button', { name: messages.entities.detail.edit }),
  );
  const name = headerNameField();

  await waitFor(() => {
    expect(name).toHaveFocus();
  });

  return name;
}

function descriptionSection(): HTMLElement {
  const section = document.getElementById('wc-entity-section-description');

  if (section === null) {
    throw new Error('No se encontró la sección de descripción.');
  }

  return section;
}

function attributesSection(): HTMLElement {
  const section = document.getElementById('wc-entity-section-attributes');

  if (section === null) {
    throw new Error('No se encontró la sección de atributos.');
  }

  return section;
}

/** Secciones propias montadas, en orden de aparición. */
function customSections(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      'section[id^="wc-entity-section-custom-"]',
    ),
  );
}

function customSectionElement(id: string): HTMLElement {
  const section = document.getElementById(`wc-entity-section-custom-${id}`);

  if (section === null) {
    throw new Error(`No se encontró la sección propia ${id}.`);
  }

  return section;
}

function customTitleInput(section: HTMLElement): HTMLInputElement {
  return within(section).getByLabelText(
    messages.entities.detail.customSectionTitleLabel,
  ) as HTMLInputElement;
}

function headerElement(): HTMLElement {
  const header = document.querySelector<HTMLElement>('.wc-document-header');

  if (header === null) {
    throw new Error('No se encontró la cabecera del documento.');
  }

  return header;
}

/** Campo Nombre de la cabecera, o `null` si la cabecera sigue en lectura. */
function headerNameInputOrNull(): HTMLElement | null {
  return within(headerElement()).queryByLabelText(
    messages.entities.detail.nameLabel,
    { exact: false },
  );
}

function descriptionEditor(): HTMLElement {
  const editor = descriptionSection().querySelector<HTMLElement>(
    '.wc-editor__content',
  );

  if (editor === null) {
    throw new Error('No se encontró el editor de descripción.');
  }

  return editor;
}

/** Envoltorio del editor: `data-readonly` refleja la edición por sección. */
function descriptionEditorWrapper(): HTMLElement {
  const wrapper = descriptionSection().querySelector<HTMLElement>('.wc-editor');

  if (wrapper === null) {
    throw new Error('No se encontró el envoltorio del editor de descripción.');
  }

  return wrapper;
}

function descriptionToolbarOrNull(): HTMLElement | null {
  return within(descriptionSection()).queryByRole('toolbar', {
    name: messages.entities.editor.label,
  });
}

/**
 * Botón «Listo» acotado a una sección: cabecera y sección pueden mostrarlo a
 * la vez, así que nunca se selecciona en toda la página.
 */
function sectionDoneButton(section: HTMLElement): HTMLElement {
  return within(section).getByRole('button', {
    name: messages.entities.detail.done,
  });
}

function headerDoneButton(): HTMLElement {
  return within(headerElement()).getByRole('button', {
    name: messages.entities.detail.done,
  });
}

async function enterDescriptionEdit(
  user: ReturnType<typeof userEvent.setup>,
  triggerName: string = messages.entities.detail.editDescription,
): Promise<HTMLElement> {
  await user.click(
    within(descriptionSection()).getByRole('button', { name: triggerName }),
  );
  const editor = descriptionEditor();

  await waitFor(() => {
    expect(descriptionEditor()).toHaveFocus();
  });

  return editor;
}

async function enterAttributesEdit(
  user: ReturnType<typeof userEvent.setup>,
): Promise<HTMLElement> {
  await user.click(
    within(attributesSection()).getByRole('button', {
      name: messages.entities.detail.editFields,
    }),
  );
  const control = attributeControl();

  if (control === null) {
    throw new Error('No apareció el primer campo de atributos al editar.');
  }

  await waitFor(() => {
    expect(attributeControl()).toHaveFocus();
  });

  return control;
}

/**
 * Disparador de edición como IconButton: solo icono SVG, sin texto visible.
 * El nombre accesible se verifica al localizarlo con `getByRole`.
 */
function expectEditIconTrigger(trigger: HTMLElement): void {
  expect(trigger.textContent).toBe('');
  expect(trigger.querySelector('svg')).not.toBeNull();
  expect(trigger).toHaveClass('wc-icon-button');
}

/** El foco muestra el tooltip del disparador y lo referencia por id. */
async function expectEditTriggerTooltip(
  trigger: HTMLElement,
  label: string,
): Promise<void> {
  trigger.focus();

  const tooltip = await screen.findByRole('tooltip', { name: label });

  expect(tooltip).toHaveTextContent(label);
  expect(trigger).toHaveAttribute('aria-describedby', tooltip.id);

  trigger.blur();
  await waitFor(() => {
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
}

/** Primer campo de la plantilla base (`origen`); solo existe en edición. */
function attributeControl(key = 'origen'): HTMLElement | null {
  return document.getElementById(`wc-attribute-${key}`);
}

/** Los atributos están en vista si no hay controles y sí la lista `dl`. */
function expectAttributesInView(): void {
  expect(attributeControl()).toBeNull();
  expect(attributesSection().querySelector('dl')).not.toBeNull();
  expect(attributesSection().querySelector('.wc-form-grid')).toBeNull();
}

/** Los atributos están en edición si hay controles y no la lista `dl`. */
function expectAttributesInEdit(): void {
  expect(attributeControl()).not.toBeNull();
  expect(attributesSection().querySelector('dl')).toBeNull();
  expect(attributesSection().querySelector('.wc-form-grid')).not.toBeNull();
}

/** Despliega la sección de atributos (arranca plegada en lectura). */
async function expandAttributesSection(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.click(
    screen.getByRole('button', {
      name: new RegExp(messages.entities.detail.attributesTitle),
    }),
  );
}

/**
 * Grupos de sección dentro de la ficha técnica (#311), en orden de aparición.
 * `querySelectorAll` no incluye el propio elemento, así que no cuenta la
 * sección exterior de atributos, solo los `<section>` de cada grupo.
 */
function attributeGroupSections(): HTMLElement[] {
  return Array.from(
    attributesSection().querySelectorAll<HTMLElement>('section'),
  );
}

function attributeGroupAt(index: number): HTMLElement {
  const group = attributeGroupSections()[index];

  if (group === undefined) {
    throw new Error(`No se encontró el grupo de atributos ${index}.`);
  }

  return group;
}

/** Grupo de sección nombrado, localizado por su `<h4>` de sección. */
function attributeGroupByHeading(name: string): HTMLElement {
  const heading = within(attributesSection()).getByRole('heading', {
    level: 4,
    name,
  });
  const group = heading.closest('section');

  if (group === null) {
    throw new Error(`El encabezado «${name}» no está en un grupo.`);
  }

  return group;
}

/** Etiquetas (`dt`) de un grupo de lectura, en su orden. */
function attributeGroupLabels(group: HTMLElement): (string | null)[] {
  return Array.from(group.querySelectorAll('dt'), (term) => term.textContent);
}

function expectHeaderInRead(): void {
  expect(headerNameInputOrNull()).toBeNull();
  expect(
    screen.getByRole('button', { name: messages.entities.detail.edit }),
  ).toBeVisible();
}

function expectDescriptionReadOnly(): void {
  expect(descriptionToolbarOrNull()).toBeNull();
  expect(descriptionEditorWrapper()).toHaveAttribute('data-readonly', 'true');
}

function propertiesPanel(): HTMLElement {
  return screen.getByRole('complementary', {
    name: messages.entities.detail.propertiesTitle,
  });
}

async function openCoverPicker(
  user: ReturnType<typeof userEvent.setup>,
  coverButtonName: string = messages.entities.detail.changeCover,
): Promise<HTMLElement> {
  await user.click(
    await within(propertiesPanel()).findByRole('button', {
      name: coverButtonName,
    }),
  );

  return screen.getByRole('dialog', {
    name: messages.components.assetPicker.title,
  });
}

/**
 * Abre el prompt de dibujo (#303) desde el menú de la cabecera y devuelve el
 * diálogo, su textarea y el rol de estado de copia. El prompt esperado se
 * calcula con el módulo puro sobre la ficha/tipo cargados, sin resolver
 * referencias (igual que la cabecera).
 */
async function openImagePromptDialog(
  user: ReturnType<typeof userEvent.setup>,
  options: {
    readonly entity?: EntityDetail;
    readonly type?: EntityTypeSummary;
  } = {},
): Promise<{
  readonly dialog: HTMLElement;
  readonly textarea: HTMLTextAreaElement;
  readonly status: HTMLElement;
  readonly expectedPrompt: string;
}> {
  await user.click(
    screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
  );
  await user.click(
    screen.getByRole('menuitem', {
      name: messages.entities.detail.generateImagePrompt,
    }),
  );

  const dialog = await screen.findByRole('dialog', {
    name: messages.entities.detail.imagePromptTitle,
  });
  const textarea = within(dialog).getByLabelText(
    messages.entities.detail.imagePromptLabel,
  ) as HTMLTextAreaElement;
  const status = within(dialog).getByRole('status');

  return {
    dialog,
    textarea,
    status,
    expectedPrompt: buildImagePrompt({
      entity: options.entity ?? baseEntity,
      entityType: options.type ?? baseType,
    }),
  };
}

/** El `<dialog>` de la cabecera deja de estar abierto (sin atributo `open`). */
async function expectImagePromptDialogClosed(
  dialog: HTMLElement,
): Promise<void> {
  await waitFor(() => {
    expect(dialog).not.toHaveAttribute('open');
  });
  expect(
    screen.queryByRole('dialog', {
      name: messages.entities.detail.imagePromptTitle,
    }),
  ).toBeNull();
}

function coverImageSrc(): string | null {
  return (
    propertiesPanel()
      .querySelector('.wc-entity-cover__picture')
      ?.getAttribute('src') ?? null
  );
}

async function waitPastAutosave(): Promise<void> {
  await new Promise((resolve) => {
    window.setTimeout(resolve, 800);
  });
}

beforeEach(() => {
  viewState = createDefaultUiPreferences().entityView;
});

describe('ficha como documento vivo', () => {
  it('se abre en lectura, sin campos de nombre, alias ni resumen', async () => {
    renderPage();
    await waitForEntity();

    expect(saveStatus()).toHaveTextContent(messages.entities.detail.saved);
    expect(
      screen.queryByRole('textbox', {
        name: messages.entities.detail.nameLabel,
      }),
    ).toBeNull();
    expect(
      screen.queryByLabelText(messages.entities.detail.aliasesLabel),
    ).toBeNull();
    expect(
      screen.queryByLabelText(messages.entities.detail.summaryLabel),
    ).toBeNull();
    expect(screen.getByText('Cartógrafa de las mareas.')).toBeVisible();
    expect(
      screen.getByText('Mara dibuja mapas con tinta de sal.'),
    ).toBeVisible();
    const favoriteButton = screen.getByRole('button', {
      name: messages.entities.card.favorite,
      exact: true,
    });

    expect(favoriteButton).toHaveAttribute('aria-pressed', 'false');
    expect(favoriteButton).toHaveTextContent(/^☆$/);
    const editTrigger = screen.getByRole('button', {
      name: messages.entities.detail.edit,
    });

    expect(editTrigger).toBeVisible();
    expect(editTrigger).toHaveAttribute('id', 'wc-entity-edit-trigger');
    expectEditIconTrigger(editTrigger);
    await expectEditTriggerTooltip(editTrigger, messages.entities.detail.edit);
    // Activa es el estado por defecto: no se muestra insignia de estado.
    expect(
      screen.queryByText(messages.entities.status.active, {
        selector: '.wc-badge',
      }),
    ).toBeNull();
    // La cabecera ya no muestra el slug de la ficha.
    expect(document.querySelector('.wc-document-header__slug')).toBeNull();

    // El editor de lectura no conserva el rol de formulario de Tiptap.
    const editor = document.querySelector<HTMLElement>('.wc-editor__content');

    expect(editor).not.toBeNull();
    await waitFor(() => {
      expect(editor?.getAttribute('role')).toBeNull();
      expect(editor?.getAttribute('aria-label')).toBeNull();
      expect(editor?.getAttribute('aria-expanded')).toBeNull();
      expect(editor?.getAttribute('aria-controls')).toBeNull();
      expect(editor?.getAttribute('aria-activedescendant')).toBeNull();
      expect(editor?.getAttribute('aria-autocomplete')).toBeNull();
      expect(editor?.getAttribute('tabindex')).toBeNull();
    });

    // La ficha técnica se lee como `dl`, no como tabla.
    await userEvent.click(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.detail.attributesTitle),
      }),
    );
    const attributesSection = document.getElementById(
      'wc-entity-section-attributes',
    );

    expect(attributesSection?.querySelector('dl')).not.toBeNull();
    expect(attributesSection?.querySelector('table')).toBeNull();
    expect(screen.getByText('Origen')).toBeVisible();
  });

  it('avisar al cargar incluye nombre, icono y color del tipo', async () => {
    const { onEntityLoaded } = renderPage();
    await waitForEntity();

    expect(onEntityLoaded).toHaveBeenCalledWith({
      id: ENTITY_ID,
      name: 'Mara Viento',
      typeIcon: 'user-round',
      typeColor: 'moss',
    });
  });

  it.each(['draft', 'archived'] as const)(
    'muestra la insignia de estado cuando la ficha está en %s',
    async (status) => {
      renderPage({ entity: { ...baseEntity, status } });
      await waitForEntity();

      expect(
        screen.getByText(messages.entities.status[status], {
          selector: '.wc-badge',
        }),
      ).toBeVisible();
    },
  );

  it('cambia la insignia de estado desde el panel sin recargar', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();

    const panel = screen.getByRole('complementary', {
      name: messages.entities.detail.propertiesTitle,
    });
    const statusSelect = within(panel).getByLabelText(
      messages.entities.detail.statusLabel,
    );

    await user.selectOptions(statusSelect, 'archived');

    expect(
      screen.getByText(messages.entities.status.archived, {
        selector: '.wc-badge',
      }),
    ).toBeVisible();
    await waitFor(() => {
      expect(update).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'archived' }),
      );
    });

    await user.selectOptions(statusSelect, 'active');

    expect(
      screen.queryByText(messages.entities.status.archived, {
        selector: '.wc-badge',
      }),
    ).toBeNull();
    await waitFor(() => {
      expect(update).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'active' }),
      );
    });
  });

  // La salida vive en el Atrás del shell: la ficha ya no dibuja su propio
  // «Volver» en ninguna cabecera de estado.
  it('no muestra Volver en la cabecera normal', async () => {
    renderPage();
    await waitForEntity();

    expect(
      screen.queryByRole('button', { name: messages.entities.detail.back }),
    ).toBeNull();
  });

  it('no muestra Volver mientras carga', async () => {
    renderPage();

    expect(
      screen.queryByRole('button', { name: messages.entities.detail.back }),
    ).toBeNull();

    await waitForEntity();
  });

  it('en el error no muestra Volver pero conserva el reintento', async () => {
    renderPage({ entityError: true });

    const alert = await screen.findByRole('alert');

    expect(
      within(alert).getByRole('button', {
        name: messages.entities.detail.retry,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: messages.entities.detail.back }),
    ).toBeNull();
  });

  it('Editar la cabecera no hace editable la descripción: la barra aparece solo al editar la descripción y tiene cinco controles', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    await enterEdit(user);

    // Aislamiento de la cabecera: su modo de edición no toca descripción ni
    // atributos, que siguen en lectura/vista.
    expectDescriptionReadOnly();
    expectAttributesInView();
    expect(
      within(descriptionSection()).getByRole('button', {
        name: messages.entities.detail.editDescription,
      }),
    ).toBeVisible();

    await enterDescriptionEdit(user);

    const toolbar = screen.getByRole('toolbar', {
      name: messages.entities.editor.label,
    });

    expect(within(toolbar).getAllByRole('button')).toHaveLength(5);
    expect(
      within(toolbar).queryByRole('button', {
        name: messages.entities.editor.bulletList,
      }),
    ).toBeNull();

    await user.click(
      within(toolbar).getByRole('button', {
        name: messages.entities.editor.format,
      }),
    );

    expect(
      screen.getByRole('menuitemradio', {
        name: messages.entities.editor.paragraph,
      }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('menuitemcheckbox', {
        name: messages.entities.editor.quote,
      }),
    ).toHaveAttribute('aria-checked', 'false');

    const editor = document.querySelector<HTMLElement>('.wc-editor__content');

    expect(editor).toHaveAttribute('role', 'combobox');
    expect(editor).toHaveAttribute('aria-expanded', 'false');
    expect(editor?.getAttribute('aria-controls')).toMatch(/^wc-mention-/);
    expect(editor).not.toHaveAttribute('aria-multiline');
  });

  it('Editar enfoca Nombre y Listo guarda y devuelve el foco a Editar', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();

    const name = await enterEdit(user);

    expect(
      screen.getByLabelText(messages.entities.detail.aliasesLabel),
    ).toBeVisible();
    expect(
      screen.getByLabelText(messages.entities.detail.summaryLabel),
    ).toBeVisible();

    await user.clear(name);
    await user.type(name, 'Mara de las Nieblas');
    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.done }),
    );

    await waitFor(() => {
      expect(update).toHaveBeenCalled();
    });
    expect(update.mock.calls[0]?.[0].name).toBe('Mara de las Nieblas');
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: messages.entities.detail.edit }),
      ).toHaveFocus();
    });
    const header = document.querySelector<HTMLElement>('.wc-document-header');

    expect(header).not.toBeNull();
    expect(
      within(header as HTMLElement).queryByLabelText(
        messages.entities.detail.nameLabel,
        { exact: false },
      ),
    ).toBeNull();
  });

  it('vuelve a avisar con el nombre nuevo tras renombrar y guardar', async () => {
    const user = userEvent.setup();
    const { onEntityLoaded } = renderPage();
    await waitForEntity();

    onEntityLoaded.mockClear();
    const name = await enterEdit(user);
    await user.clear(name);
    await user.type(name, 'Mara de las Nieblas');
    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.done }),
    );

    await waitFor(() => {
      expect(onEntityLoaded).toHaveBeenCalledWith({
        id: ENTITY_ID,
        name: 'Mara de las Nieblas',
        typeIcon: 'user-round',
        typeColor: 'moss',
      });
    });
  });

  it('Guardar ahora llama a update y el autoguardado conserva la última edición', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();

    const name = await enterEdit(user);

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.save }),
    );
    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getByRole('button', { name: messages.entities.detail.done }),
    ).toBeVisible();

    await user.type(name, ' II');
    await waitFor(
      () => {
        expect(update.mock.calls.length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 3000 },
    );
    expect(update.mock.calls.at(-1)?.[0].name).toContain('II');
  });

  it('un error de campo con Listo abre Campos del tipo y enfoca el control', async () => {
    const requiredType: EntityTypeSummary = {
      ...baseType,
      fields: [
        {
          key: 'origen',
          label: 'Origen',
          type: 'text',
          required: true,
        },
      ],
    };
    const user = userEvent.setup();
    const { update } = renderPage({
      type: requiredType,
      entity: { ...baseEntity, attributes: {} },
    });
    await waitForEntity();

    await enterEdit(user);
    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.done }),
    );

    const toggle = screen.getByRole('button', {
      name: new RegExp(messages.entities.detail.attributesTitle),
    });
    const control = document.getElementById('wc-attribute-origen');

    expect(control).not.toBeNull();

    await waitFor(() => {
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(control).toHaveFocus();
    });
    expect(update).not.toHaveBeenCalled();
    expect(
      screen.getByText(messages.entities.detail.invalid),
    ).toBeInTheDocument();
  });

  it('el error de autoguardado abre la sección sin robar el foco', async () => {
    const requiredType: EntityTypeSummary = {
      ...baseType,
      fields: [
        {
          key: 'origen',
          label: 'Origen',
          type: 'text',
          required: true,
        },
      ],
    };
    const user = userEvent.setup();
    const { update } = renderPage({
      type: requiredType,
      entity: { ...baseEntity, attributes: {} },
    });
    await waitForEntity();

    const name = await enterEdit(user);
    await user.type(name, ' II');

    await waitFor(
      () => {
        expect(
          screen.getByText(messages.entities.detail.invalid),
        ).toBeInTheDocument();
      },
      { timeout: 3000 },
    );

    expect(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.detail.attributesTitle),
      }),
    ).toHaveAttribute('aria-expanded', 'true');
    expect(name).toHaveFocus();
    expect(update).not.toHaveBeenCalled();
  });

  it('Editar descripción hace editable solo la descripción y enfoca el editor', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    expectDescriptionReadOnly();

    const descriptionTrigger = within(descriptionSection()).getByRole(
      'button',
      { name: messages.entities.detail.editDescription },
    );

    expect(descriptionTrigger).toHaveAttribute(
      'id',
      'wc-entity-edit-description-trigger',
    );
    expectEditIconTrigger(descriptionTrigger);
    await expectEditTriggerTooltip(
      descriptionTrigger,
      messages.entities.detail.editDescription,
    );

    const editor = await enterDescriptionEdit(user);

    // Descripción editable: barra presente, editor interactivo y con foco.
    expect(descriptionToolbarOrNull()).not.toBeNull();
    expect(descriptionEditorWrapper()).toHaveAttribute(
      'data-readonly',
      'false',
    );
    expect(editor).toHaveAttribute('role', 'combobox');
    expect(editor).toHaveFocus();
    expect(sectionDoneButton(descriptionSection())).toBeVisible();
    expect(
      document.getElementById('wc-entity-edit-description-trigger'),
    ).toBeNull();

    // Cabecera intacta en lectura y atributos en vista, sin controles.
    expectHeaderInRead();
    expect(
      within(headerElement()).getByRole('heading', {
        level: 2,
        name: 'Mara Viento',
      }),
    ).toBeVisible();
    expectAttributesInView();
  });

  it('Añadir descripción con la descripción vacía hace editable solo la descripción y enfoca el editor', async () => {
    const user = userEvent.setup();
    renderPage({ entity: { ...baseEntity, description: null } });
    await waitForEntity();

    expect(
      within(descriptionSection()).getByText(
        messages.entities.detail.descriptionEmpty,
      ),
    ).toBeVisible();
    const addDescriptionTrigger = within(descriptionSection()).getByRole(
      'button',
      {
        name: messages.entities.detail.addDescription,
      },
    );

    expect(addDescriptionTrigger).toHaveAttribute(
      'id',
      'wc-entity-edit-description-trigger',
    );
    expectEditIconTrigger(addDescriptionTrigger);
    await expectEditTriggerTooltip(
      addDescriptionTrigger,
      messages.entities.detail.addDescription,
    );
    expect(
      descriptionSection().querySelector('.wc-editor__content'),
    ).toBeNull();

    const editor = await enterDescriptionEdit(
      user,
      messages.entities.detail.addDescription,
    );

    expect(descriptionToolbarOrNull()).not.toBeNull();
    expect(descriptionEditorWrapper()).toHaveAttribute(
      'data-readonly',
      'false',
    );
    expect(editor).toHaveFocus();
    expect(
      within(descriptionSection()).queryByText(
        messages.entities.detail.descriptionEmpty,
      ),
    ).toBeNull();

    expectHeaderInRead();
    expectAttributesInView();
  });

  it('Editar campos hace editables solo los atributos y enfoca el primer campo', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    expectAttributesInView();

    const attributesTrigger = within(attributesSection()).getByRole('button', {
      name: messages.entities.detail.editFields,
    });

    expect(attributesTrigger).toHaveAttribute(
      'id',
      'wc-entity-edit-attributes-trigger',
    );
    expectEditIconTrigger(attributesTrigger);
    await expectEditTriggerTooltip(
      attributesTrigger,
      messages.entities.detail.editFields,
    );

    const control = await enterAttributesEdit(user);

    expect(control).toHaveFocus();
    expect(control).toHaveValue('Puerto Sal');
    expectAttributesInEdit();
    expect(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.detail.attributesTitle),
      }),
    ).toHaveAttribute('aria-expanded', 'true');
    expect(sectionDoneButton(attributesSection())).toBeVisible();
    expect(
      document.getElementById('wc-entity-edit-attributes-trigger'),
    ).toBeNull();

    // Descripción sigue en lectura y la cabecera no entra en edición.
    expectDescriptionReadOnly();
    expectHeaderInRead();
  });

  it('Listo de la descripción devuelve solo esa sección a lectura y enfoca su botón', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();

    await enterDescriptionEdit(user);
    await user.click(sectionDoneButton(descriptionSection()));

    await waitFor(() => {
      expect(update).toHaveBeenCalled();
    });
    await waitFor(() => {
      expectDescriptionReadOnly();
      expect(
        document.getElementById('wc-entity-edit-description-trigger'),
      ).toHaveFocus();
    });
    expectHeaderInRead();
    expectAttributesInView();
  });

  it('Listo de campos devuelve solo esa sección a vista, conserva la cabecera en edición y enfoca su botón', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();

    // Cabecera y sección en edición a la vez: hay dos botones «Listo».
    await enterEdit(user);
    await enterAttributesEdit(user);
    expect(headerNameInputOrNull()).not.toBeNull();
    expect(headerDoneButton()).toBeVisible();
    expect(sectionDoneButton(attributesSection())).toBeVisible();

    await user.click(sectionDoneButton(attributesSection()));

    await waitFor(() => {
      expect(update).toHaveBeenCalled();
      expectAttributesInView();
      expect(
        document.getElementById('wc-entity-edit-attributes-trigger'),
      ).toHaveFocus();
    });

    // La cabecera sigue en edición: no se ha tocado su modo.
    expect(headerNameInputOrNull()).not.toBeNull();
    expect(headerDoneButton()).toBeVisible();
    expect(
      screen.queryByRole('button', { name: messages.entities.detail.edit }),
    ).toBeNull();
    expectDescriptionReadOnly();
  });

  it('Listo de cabecera también limpia la sección en edición simultánea', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();

    await enterEdit(user);
    await enterDescriptionEdit(user);
    expect(descriptionToolbarOrNull()).not.toBeNull();
    expect(headerDoneButton()).toBeVisible();

    await user.click(headerDoneButton());

    await waitFor(() => {
      expect(update).toHaveBeenCalled();
    });
    await waitFor(() => {
      expectHeaderInRead();
      expectDescriptionReadOnly();
      expect(
        screen.getByRole('button', { name: messages.entities.detail.edit }),
      ).toHaveFocus();
    });
  });

  it('un error de nombre y de campo con Listo de cabecera enfoca Nombre y monta los campos inválidos', async () => {
    const requiredType: EntityTypeSummary = {
      ...baseType,
      fields: [
        {
          key: 'origen',
          label: 'Origen',
          type: 'text',
          required: true,
        },
      ],
    };
    const user = userEvent.setup();
    const { update } = renderPage({
      type: requiredType,
      entity: { ...baseEntity, attributes: {} },
    });
    await waitForEntity();

    const name = await enterEdit(user);
    await user.clear(name);
    await user.click(headerDoneButton());

    // Prioridad nombre > atributos: foco en Nombre, cabecera en edición y
    // la sección de atributos montada en edición con el control inválido.
    await waitFor(() => {
      expect(name).toHaveFocus();
      expectAttributesInEdit();
    });
    expect(name).toHaveValue('');
    expect(headerNameInputOrNull()).not.toBeNull();
    expect(attributeControl()).toHaveAttribute('aria-invalid', 'true');
    expect(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.detail.attributesTitle),
      }),
    ).toHaveAttribute('aria-expanded', 'true');
    expect(sectionDoneButton(attributesSection())).toBeVisible();
    expectDescriptionReadOnly();
    expect(update).not.toHaveBeenCalled();
  });

  it('editar una sección devuelve la anterior a lectura y luego a vista', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    await enterDescriptionEdit(user);
    expect(descriptionToolbarOrNull()).not.toBeNull();

    // Al pasar a campos, la descripción vuelve a lectura automáticamente.
    const control = await enterAttributesEdit(user);

    expect(control).toHaveFocus();
    expectDescriptionReadOnly();
    expectAttributesInEdit();
    expectHeaderInRead();

    // Y al volver a la descripción, los campos regresan a la vista.
    await enterDescriptionEdit(user);
    expect(descriptionToolbarOrNull()).not.toBeNull();
    expectAttributesInView();
    expectHeaderInRead();
  });

  it('Ctrl+S tras editar solo la descripción guarda y limpia la sección', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();

    await enterDescriptionEdit(user);
    expectHeaderInRead();

    expect(fireEvent.keyDown(window, { key: 's', ctrlKey: true })).toBe(false);

    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expectDescriptionReadOnly();
    });
    expect(
      document.getElementById('wc-entity-edit-description-trigger'),
    ).not.toBeNull();
    expectHeaderInRead();
  });

  it('cambiar de ficha reinicia la cabecera y la sección en edición', async () => {
    const user = userEvent.setup();
    const otra: EntityDetail = {
      ...baseEntity,
      id: OTRA_ENTITY_ID,
      name: 'Otra Cartógrafa',
      slug: 'otra-cartografa',
    };
    const { rerenderWithEntityId } = renderPage({
      entitiesById: { [OTRA_ENTITY_ID]: otra },
    });
    await waitForEntity();

    await enterEdit(user);
    await enterDescriptionEdit(user);
    expect(headerNameInputOrNull()).not.toBeNull();
    expect(descriptionToolbarOrNull()).not.toBeNull();

    rerenderWithEntityId(OTRA_ENTITY_ID);
    await waitForEntity('Otra Cartógrafa');

    expectHeaderInRead();
    expectDescriptionReadOnly();
    expectAttributesInView();
    expect(
      document.getElementById('wc-entity-edit-description-trigger'),
    ).not.toBeNull();
    expect(
      document.getElementById('wc-entity-edit-attributes-trigger'),
    ).not.toBeNull();
  });

  it('las secciones se pliegan con teclado y su cuerpo cerrado queda oculto', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    const descriptionToggle = screen.getByRole('button', {
      name: new RegExp(messages.entities.detail.descriptionLabel),
    });
    const attributesToggle = screen.getByRole('button', {
      name: new RegExp(messages.entities.detail.attributesTitle),
    });
    const attributesBody = document.getElementById(
      'wc-entity-section-attributes-body',
    );

    expect(descriptionToggle).toHaveAttribute('aria-expanded', 'true');
    expect(attributesToggle).toHaveAttribute('aria-expanded', 'false');
    expect(attributesToggle).toHaveAttribute(
      'aria-controls',
      'wc-entity-section-attributes-body',
    );
    expect(attributesBody).toHaveAttribute('hidden');

    descriptionToggle.focus();
    await user.keyboard('{Enter}');
    expect(descriptionToggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      document.getElementById('wc-entity-section-description-body'),
    ).toHaveAttribute('hidden');

    await user.keyboard(' ');
    expect(descriptionToggle).toHaveAttribute('aria-expanded', 'true');

    await user.click(attributesToggle);
    expect(attributesToggle).toHaveAttribute('aria-expanded', 'true');
    expect(attributesBody).not.toHaveAttribute('hidden');
  });

  it('el panel de propiedades solo contiene portada, estado y etiquetas', async () => {
    renderPage();
    await waitForEntity();

    const panel = screen.getByRole('complementary', {
      name: messages.entities.detail.propertiesTitle,
    });

    expect(
      within(panel).getByRole('heading', {
        name: messages.entities.detail.coverTitle,
      }),
    ).toBeInTheDocument();
    expect(
      within(panel).getByRole('heading', {
        name: messages.entities.detail.tagsTitle,
      }),
    ).toBeInTheDocument();
    expect(
      within(panel).getByLabelText(messages.entities.detail.statusLabel),
    ).toBeInTheDocument();
    expect(within(panel).queryByRole('textbox')).toBeNull();
    expect(panel.querySelector('dl')).toBeNull();
    expect(panel.querySelector('.wc-gallery')).toBeNull();
  });

  it('elige la portada con el selector compartido y ofrece importar una imagen', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    const panel = screen.getByRole('complementary', {
      name: messages.entities.detail.propertiesTitle,
    });

    await user.click(
      await within(panel).findByRole('button', {
        name: messages.entities.detail.changeCover,
      }),
    );

    expect(
      screen.getByRole('dialog', {
        name: messages.components.assetPicker.title,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.components.assetPicker.lead),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: messages.components.assetPicker.addImage,
      }),
    ).toBeInTheDocument();

    const option = screen.getByRole('button', {
      name: messages.components.assetPicker.option(1),
    });

    expect(option).toHaveAttribute('aria-pressed', 'true');
    expect(option.querySelector('.wc-image-picker__badge')).toHaveTextContent(
      messages.components.assetPicker.selected,
    );
    await user.click(option);

    expect(
      screen.queryByRole('dialog', {
        name: messages.components.assetPicker.title,
      }),
    ).toBeNull();
    expect(
      within(panel).getByRole('button', {
        name: messages.entities.detail.changeCover,
      }),
    ).toBeInTheDocument();
  });

  it('importar desde el selector de portada deja la imagen nueva como portada y cierra el diálogo', async () => {
    const user = userEvent.setup();
    const { importAssets, update } = renderPage({
      importImpl: async () => ({
        ok: true as const,
        data: { imported: [imagenNueva] },
      }),
    });
    await waitForEntity();

    const dialog = await openCoverPicker(user);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.components.assetPicker.addImage,
      }),
    );

    await waitFor(() => {
      expect(importAssets).toHaveBeenCalledWith({ worldId: WORLD_ID });
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', {
          name: messages.components.assetPicker.title,
        }),
      ).toBeNull();
    });
    expect(coverImageSrc()).toBe(`wc-asset://asset/${NUEVA_ID}`);

    await waitFor(
      () => {
        expect(update).toHaveBeenLastCalledWith(
          expect.objectContaining({
            imageAssetId: NUEVA_ID,
            galleryAssetIds: [ASSET_ID, NUEVA_ID],
          }),
        );
      },
      { timeout: 3000 },
    );

    // Sin duplicar: al reabrir, la lista tiene el retrato y la nueva una vez.
    const reopened = await openCoverPicker(user);
    const optionIds = [...reopened.querySelectorAll('[data-asset-id]')].map(
      (option) => option.getAttribute('data-asset-id'),
    );

    expect(optionIds).toHaveLength(2);
    expect(new Set(optionIds).size).toBe(2);
    expect(optionIds).toContain(NUEVA_ID);
    expect(
      within(reopened).getByRole('button', {
        name: messages.components.assetPicker.option(1),
      }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('cancelar la importación desde el selector de portada conserva la portada sin avisar ni guardar', async () => {
    const user = userEvent.setup();
    const { importAssets, onNotify, update } = renderPage();
    await waitForEntity();

    const dialog = await openCoverPicker(user);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.components.assetPicker.addImage,
      }),
    );

    await waitFor(() => {
      expect(importAssets).toHaveBeenCalledWith({ worldId: WORLD_ID });
    });
    await waitPastAutosave();

    expect(
      screen.getByRole('dialog', {
        name: messages.components.assetPicker.title,
      }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(
      within(dialog).queryByText(messages.components.assetPicker.importError),
    ).toBeNull();
    expect(
      within(dialog).getByRole('button', {
        name: messages.components.assetPicker.option(1),
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(coverImageSrc()).toBe(`wc-asset://asset/${ASSET_ID}`);
    expect(update).not.toHaveBeenCalled();
    expect(onNotify).not.toHaveBeenCalledWith('error', expect.anything());
  });

  it('un fallo al importar desde el selector de portada avisa dentro del diálogo y conserva la portada', async () => {
    const user = userEvent.setup();
    const { onNotify, update } = renderPage({
      importImpl: async () => ({
        ok: false as const,
        error: { code: 'INVALID_INPUT' as const },
      }),
    });
    await waitForEntity();

    const dialog = await openCoverPicker(user);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.components.assetPicker.addImage,
      }),
    );

    const alert = await within(dialog).findByRole('alert');

    expect(alert).toHaveTextContent(
      messages.components.assetPicker.importError,
    );
    expect(
      screen.getByRole('dialog', {
        name: messages.components.assetPicker.title,
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', {
        name: messages.components.assetPicker.addImage,
      }),
    ).toBeEnabled();
    expect(
      within(dialog).getByRole('button', {
        name: messages.components.assetPicker.option(1),
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(coverImageSrc()).toBe(`wc-asset://asset/${ASSET_ID}`);

    await waitPastAutosave();
    expect(update).not.toHaveBeenCalled();
    expect(onNotify).not.toHaveBeenCalledWith('error', expect.anything());

    // El error se limpia al cerrar y reabrir el selector.
    await user.click(
      within(dialog).getAllByRole('button', {
        name: messages.components.assetPicker.close,
      })[0] as HTMLElement,
    );
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', {
          name: messages.components.assetPicker.title,
        }),
      ).toBeNull();
    });

    const reopened = await openCoverPicker(user);

    expect(within(reopened).queryByRole('alert')).toBeNull();
  });

  it('el rechazo del servicio al importar la portada se anuncia sin bloquear el selector', async () => {
    const user = userEvent.setup();
    const { importAssets, update } = renderPage({
      importImpl: async () => {
        throw new Error('servicio de assets no disponible');
      },
    });
    await waitForEntity();

    const dialog = await openCoverPicker(user);
    const addImage = within(dialog).getByRole('button', {
      name: messages.components.assetPicker.addImage,
    });

    await user.click(addImage);

    const alert = await within(dialog).findByRole('alert');

    expect(alert).toHaveTextContent(
      messages.components.assetPicker.importError,
    );
    expect(addImage).toBeEnabled();
    expect(coverImageSrc()).toBe(`wc-asset://asset/${ASSET_ID}`);

    // `pending` quedó reseteado: se puede volver a intentar sin recargar.
    await user.click(addImage);

    await waitFor(() => {
      expect(importAssets).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.getByRole('dialog', {
        name: messages.components.assetPicker.title,
      }),
    ).toBeInTheDocument();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      messages.components.assetPicker.importError,
    );

    await waitPastAutosave();
    expect(update).not.toHaveBeenCalled();
  });

  it('una ficha sin imágenes ofrece «Elegir portada» y la primera importación se convierte en portada', async () => {
    const user = userEvent.setup();
    const { importAssets, update } = renderPage({
      entity: { ...baseEntity, imageAssetId: null, gallery: [] },
      assets: [],
      importImpl: async () => ({
        ok: true as const,
        data: { imported: [imagenNueva] },
      }),
    });
    await waitForEntity();

    expect(
      within(propertiesPanel()).getByText(messages.entities.detail.coverEmpty),
    ).toBeInTheDocument();

    const dialog = await openCoverPicker(
      user,
      messages.entities.detail.chooseCover,
    );

    expect(
      within(dialog).getByText(messages.components.assetPicker.empty),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.components.assetPicker.addImage,
      }),
    );

    await waitFor(() => {
      expect(importAssets).toHaveBeenCalledWith({ worldId: WORLD_ID });
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', {
          name: messages.components.assetPicker.title,
        }),
      ).toBeNull();
    });
    expect(coverImageSrc()).toBe(`wc-asset://asset/${NUEVA_ID}`);

    await waitFor(
      () => {
        expect(update).toHaveBeenLastCalledWith(
          expect.objectContaining({
            imageAssetId: NUEVA_ID,
            galleryAssetIds: [NUEVA_ID],
          }),
        );
      },
      { timeout: 3000 },
    );
  });

  it('ocultar y mostrar el panel recuerda el estado durante la sesión', async () => {
    const user = userEvent.setup();
    const first = renderPage();
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: messages.entities.detail.propertiesHide,
      }),
    );
    expect(
      screen.getByRole('button', {
        name: messages.entities.detail.propertiesShow,
      }),
    ).toHaveAttribute('aria-expanded', 'false');

    first.unmount();
    renderPage();
    await waitForEntity();

    const toggle = screen.getByRole('button', {
      name: messages.entities.detail.propertiesShow,
    });

    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);
    expect(
      screen.getByRole('button', {
        name: messages.entities.detail.propertiesHide,
      }),
    ).toHaveAttribute('aria-expanded', 'true');
  });

  it('el separador cambia el ancho con teclado y lo recuerda', async () => {
    const user = userEvent.setup();
    const first = renderPage();
    await waitForEntity();

    const separator = screen.getByRole('separator', {
      name: messages.entities.detail.propertiesResize,
    });

    expect(separator).toHaveAttribute('aria-valuemin', '280');
    expect(separator).toHaveAttribute('aria-valuemax', '360');
    expect(separator).toHaveAttribute('aria-valuenow', '320');

    separator.focus();
    await user.keyboard('{ArrowRight}');
    expect(separator).toHaveAttribute('aria-valuenow', '336');
    await user.keyboard('{Home}');
    expect(separator).toHaveAttribute('aria-valuenow', '280');
    await user.keyboard('{End}');
    expect(separator).toHaveAttribute('aria-valuenow', '360');
    expect(separator).toHaveAttribute('aria-valuetext', '360 píxeles');
    await user.keyboard('{ArrowRight}');
    expect(separator).toHaveAttribute('aria-valuenow', '360');

    first.unmount();
    renderPage();
    await waitForEntity();

    expect(
      screen.getByRole('separator', {
        name: messages.entities.detail.propertiesResize,
      }),
    ).toHaveAttribute('aria-valuenow', '360');
  });

  it('la galería vive en Recursos y no repite «Usar como principal»', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    await user.click(screen.getByRole('button', { name: /^Recursos/ }));

    const resources = document.getElementById('wc-entity-section-resources');

    expect(resources).not.toBeNull();
    expect(resources?.querySelector('.wc-gallery__thumb')).not.toBeNull();
    expect(
      within(resources as HTMLElement).getByText(
        messages.entities.detail.coverBadge,
      ),
    ).toBeInTheDocument();
    expect(
      within(resources as HTMLElement).getByRole('button', {
        name: messages.entities.detail.removeCoverNamed('Retrato'),
      }),
    ).toBeInTheDocument();
    expect(
      within(resources as HTMLElement).queryByRole('button', {
        name: /Usar como principal/,
      }),
    ).toBeNull();
    expect(
      within(resources as HTMLElement).getByRole('button', {
        name: messages.entities.detail.addImages,
      }),
    ).toBeInTheDocument();
  });

  it('importar en Recursos añade la imagen a la galería sin cambiar la portada', async () => {
    const user = userEvent.setup();
    const { importAssets, update } = renderPage({
      importImpl: async () => ({
        ok: true as const,
        data: { imported: [imagenGaleria] },
      }),
    });
    await waitForEntity();

    await user.click(screen.getByRole('button', { name: /^Recursos/ }));

    const resources = document.getElementById(
      'wc-entity-section-resources',
    ) as HTMLElement;

    await user.click(
      within(resources).getByRole('button', {
        name: messages.entities.detail.addImages,
      }),
    );

    await waitFor(() => {
      expect(importAssets).toHaveBeenCalledWith({ worldId: WORLD_ID });
      expect(resources.querySelectorAll('.wc-gallery__thumb')).toHaveLength(2);
    });
    expect(
      within(resources).getByRole('button', {
        name: messages.entities.detail.removeImageNamed(
          imagenGaleria.alt as string,
        ),
      }),
    ).toBeInTheDocument();
    expect(
      within(resources).getAllByText(messages.entities.detail.coverBadge),
    ).toHaveLength(1);
    expect(coverImageSrc()).toBe(`wc-asset://asset/${ASSET_ID}`);

    await waitFor(
      () => {
        expect(update).toHaveBeenLastCalledWith(
          expect.objectContaining({
            imageAssetId: ASSET_ID,
            galleryAssetIds: [ASSET_ID, GALERIA_ID],
          }),
        );
      },
      { timeout: 3000 },
    );
  });

  it('un fallo al importar en Recursos notifica el error y conserva la galería', async () => {
    const user = userEvent.setup();
    const { onNotify, update } = renderPage({
      importImpl: async () => ({
        ok: false as const,
        error: { code: 'INTERNAL_ERROR' as const },
      }),
    });
    await waitForEntity();

    await user.click(screen.getByRole('button', { name: /^Recursos/ }));

    const resources = document.getElementById(
      'wc-entity-section-resources',
    ) as HTMLElement;
    const addImages = within(resources).getByRole('button', {
      name: messages.entities.detail.addImages,
    });

    await user.click(addImages);

    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledWith(
        'error',
        messages.entities.detail.imageError,
      );
    });
    expect(resources.querySelectorAll('.wc-gallery__thumb')).toHaveLength(1);
    expect(addImages).toBeEnabled();

    await waitPastAutosave();
    expect(update).not.toHaveBeenCalled();
  });

  it('cancelar la importación en Recursos es silencioso y conserva la galería', async () => {
    const user = userEvent.setup();
    const { importAssets, onNotify, update } = renderPage();
    await waitForEntity();

    await user.click(screen.getByRole('button', { name: /^Recursos/ }));

    const resources = document.getElementById(
      'wc-entity-section-resources',
    ) as HTMLElement;

    await user.click(
      within(resources).getByRole('button', {
        name: messages.entities.detail.addImages,
      }),
    );

    await waitFor(() => {
      expect(importAssets).toHaveBeenCalledWith({ worldId: WORLD_ID });
    });
    await waitPastAutosave();

    expect(onNotify).not.toHaveBeenCalled();
    expect(resources.querySelectorAll('.wc-gallery__thumb')).toHaveLength(1);
    expect(update).not.toHaveBeenCalled();
  });

  it('Ctrl+S guarda solo en edición de cabecera, no sale del modo y no actúa con un diálogo abierto', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();

    // Fuera de edición se evita el diálogo del navegador, pero no se guarda.
    expect(fireEvent.keyDown(window, { key: 's', ctrlKey: true })).toBe(false);
    expect(update).not.toHaveBeenCalled();

    await enterEdit(user);
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });

    // Ctrl+S persiste sin salir del modo de edición de la cabecera.
    expect(headerDoneButton()).toBeVisible();

    // Con un diálogo abierto, el atajo se cancela pero no guarda.
    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.entities.detail.delete }),
    );
    expect(
      screen.getByRole('dialog', {
        name: messages.entities.detail.deleteTitle('Mara Viento'),
      }),
    ).toBeVisible();

    expect(fireEvent.keyDown(window, { key: 's', ctrlKey: true })).toBe(false);
    await new Promise((resolve) => {
      window.setTimeout(resolve, 50);
    });
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('al desmontar guarda el último borrador aunque el debounce no haya vencido', async () => {
    const user = userEvent.setup();
    const { update, unmount } = renderPage();
    await waitForEntity();

    const name = await enterEdit(user);
    await user.clear(name);
    await user.type(name, 'Mara Inacabada');

    unmount();

    await waitFor(() => {
      expect(update).toHaveBeenCalled();
    });
    expect(update.mock.calls[0]?.[0].name).toBe('Mara Inacabada');
  });

  it('reintentar las relaciones no recarga la ficha ni descarta el borrador', async () => {
    const user = userEvent.setup();
    const { get } = renderPage({ relationsErrorOnce: true });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.relations.title),
      }),
    );
    expect(
      screen.getByText(messages.entities.relations.loadError),
    ).toBeVisible();

    const name = await enterEdit(user);
    await user.clear(name);
    await user.type(name, 'Mara Inacabada');

    await user.click(
      screen.getByRole('button', { name: messages.entities.relations.retry }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(messages.entities.relations.emptyTitle),
      ).toBeVisible();
    });

    expect(get).toHaveBeenCalledTimes(1);
    expect(name).toHaveValue('Mara Inacabada');
    expect(
      screen.getByRole('button', { name: messages.entities.detail.done }),
    ).toBeVisible();
    expect(screen.queryByText(messages.entities.detail.saveError)).toBeNull();
  });

  it('integra relaciones, navega al backlink y borra sin tocar fichas', async () => {
    const user = userEvent.setup();
    const { remove, removeRelation, onOpenEntity } = renderPage({
      relations: [outgoingRelation, backlinkRelation],
    });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.relations.title),
      }),
    );

    const section = document.querySelector<HTMLElement>(
      '[data-section="relations"]',
    );

    expect(section).not.toBeNull();

    expect(
      within(section as HTMLElement).queryByRole('heading', {
        name: messages.entities.relations.outgoingTitle,
      }),
    ).toBeNull();
    expect(
      within(section as HTMLElement).queryByRole('heading', {
        name: messages.entities.relations.incomingTitle,
      }),
    ).toBeNull();
    expect(
      within(section as HTMLElement).getByRole('heading', {
        level: 4,
        name: 'Ubicado en',
      }),
    ).toBeInTheDocument();
    expect(
      within(section as HTMLElement).getByRole('heading', {
        level: 4,
        name: 'Contiene',
      }),
    ).toBeInTheDocument();
    expect(section?.querySelector('.wc-disclosure__meta')?.textContent).toBe(
      messages.entities.detail.relationsMeta(2),
    );

    await user.click(
      within(section as HTMLElement).getByRole('button', {
        name: messages.entities.relations.openEntityNamed('Altar de sal'),
      }),
    );
    expect(onOpenEntity).toHaveBeenCalledWith(ALTAR_ID);

    const row = section?.querySelector<HTMLElement>(
      `li[data-relation-id="${RELATION_ID}"]`,
    );

    expect(row).not.toBeNull();

    await user.click(
      within(row as HTMLElement).getByRole('button', {
        name: /^Acciones de la relación/,
      }),
    );
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.relations.removeMenuItem,
      }),
    );

    // La cabecera monta además el diálogo (cerrado) del prompt de dibujo
    // (#303); el de relaciones es el único `dialog[open]`.
    const dialog = document.querySelector<HTMLElement>('dialog[open]');

    await user.click(
      within(dialog as HTMLElement).getByRole('button', {
        name: messages.entities.relations.removeSubmit,
      }),
    );

    await waitFor(() => {
      expect(removeRelation).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: RELATION_ID,
      });
    });
    await waitFor(() => {
      expect(
        section?.querySelector(`li[data-relation-id="${RELATION_ID}"]`),
      ).toBeNull();
    });

    // Las dos fichas siguen existiendo y el backlink permanece.
    expect(remove).not.toHaveBeenCalled();
    expect(
      within(section as HTMLElement).getByRole('button', {
        name: messages.entities.relations.openEntityNamed('Altar de sal'),
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: messages.entities.relations.openEntityNamed('Puerto Sal'),
      }),
    ).toBeNull();
    expect(section?.querySelector('.wc-disclosure__meta')?.textContent).toBe(
      messages.entities.detail.relationsMeta(1),
    );
  });

  it('un fallo al guardar conserva el borrador y el reintento lo persiste', async () => {
    const user = userEvent.setup();
    let fail = true;
    const { update } = renderPage({ updateError: () => fail });
    await waitForEntity();

    const name = await enterEdit(user);
    await user.clear(name);
    await user.type(name, 'Mara de las Nieblas');

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.save }),
    );

    expect(
      await screen.findByText(messages.entities.detail.saveError),
    ).toBeVisible();
    expect(name).toHaveValue('Mara de las Nieblas');
    expect(update.mock.calls[0]?.[0].name).toBe('Mara de las Nieblas');
    expect(saveStatus()).toHaveTextContent(
      messages.entities.detail.saveFailedShort,
    );

    // El autoguardado pendiente también falla y deja el estado estable antes
    // de reintentar, para que el recuento de llamadas sea determinista.
    await waitFor(
      () => {
        expect(update.mock.calls.length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 3000 },
    );
    const callsBeforeRetry = update.mock.calls.length;

    fail = false;
    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.retry }),
    );

    await waitFor(() => {
      expect(screen.queryByText(messages.entities.detail.saveError)).toBeNull();
      expect(saveStatus()).toHaveTextContent(messages.entities.detail.saved);
    });
    expect(update.mock.calls.length).toBeGreaterThan(callsBeforeRetry);
    expect(update.mock.calls.at(-1)?.[0].name).toBe('Mara de las Nieblas');
    expect(name).toHaveValue('Mara de las Nieblas');
  });

  it('un guardado en curso no anuncia Guardado si el borrador cambió', async () => {
    const user = userEvent.setup();
    const gates: {
      readonly input: EntityUpdateInput;
      readonly gate: Deferred<IpcResult<EntityDetail>>;
    }[] = [];
    let updateCall = 0;
    const { update } = renderPage({
      updateImpl: (input) => {
        const call = updateCall;
        updateCall += 1;

        // Las llamadas posteriores a las dos controladas se resuelven solas
        // para que un autoguardado tardío no deje el estado colgado.
        if (call >= 2) {
          return Promise.resolve({
            ok: true,
            data: { ...baseEntity, ...input, updatedAt: BASE_TIME + call },
          } as IpcResult<EntityDetail>);
        }

        const gate = deferred<IpcResult<EntityDetail>>();
        gates[call] = { input, gate };

        return gate.promise;
      },
    });
    await waitForEntity();

    const name = await enterEdit(user);
    await user.clear(name);
    await user.type(name, 'Mara uno');

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.save }),
    );
    await waitFor(() => {
      expect(gates).toHaveLength(1);
    });

    await user.type(name, ' y dos');
    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.save }),
    );
    expect(update).toHaveBeenCalledTimes(1);

    const first = gates[0];

    first?.gate.resolve({
      ok: true,
      data: {
        ...baseEntity,
        ...first.input,
        updatedAt: BASE_TIME + 1,
      } as EntityDetail,
    });

    await waitFor(() => {
      expect(gates).toHaveLength(2);
    });
    expect(update).toHaveBeenCalledTimes(2);
    expect(gates[1]?.input.name).toBe('Mara uno y dos');
    expect(saveStatus()).not.toHaveTextContent(messages.entities.detail.saved);

    const second = gates[1];

    second?.gate.resolve({
      ok: true,
      data: {
        ...baseEntity,
        ...second.input,
        updatedAt: BASE_TIME + 2,
      } as EntityDetail,
    });

    await waitFor(() => {
      expect(saveStatus()).toHaveTextContent(messages.entities.detail.saved);
    });
    expect(name).toHaveValue('Mara uno y dos');
  });

  it('favorita alterna aria-pressed y el glifo, y la papelera confirma el borrado', async () => {
    const user = userEvent.setup();
    const { setFavorite, remove, onBack, onEntityRemoved } = renderPage();
    await waitForEntity();

    const favorite = screen.getByRole('button', {
      name: messages.entities.card.favorite,
      exact: true,
    });

    // Sin CSS en los tests se valida por clases del primitivo Button: variante
    // fantasma (sin borde ni fondo en reposo), tamaño sm intacto y clase propia.
    expect(favorite).toHaveClass(
      'wc-button--ghost',
      'wc-button--sm',
      'wc-document-header__favorite',
    );
    expect(favorite).not.toHaveClass('wc-button--secondary');

    await user.click(favorite);
    await waitFor(() => {
      expect(setFavorite).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: ENTITY_ID,
        favorite: true,
      });
    });
    const pressed = screen.getByRole('button', {
      name: messages.entities.card.unfavorite,
      exact: true,
    });

    expect(pressed).toHaveAttribute('aria-pressed', 'true');
    expect(pressed).toHaveTextContent(/^★$/);

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: messages.entities.detail.delete }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.entities.detail.deleteTitle('Mara Viento'),
    });

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.deleteSubmit,
      }),
    );

    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: ENTITY_ID,
      });
      expect(onEntityRemoved).toHaveBeenCalledWith(ENTITY_ID);
      expect(onBack).toHaveBeenCalled();
    });
  });

  it('duplicar desde el menú notifica el éxito y abre la copia', async () => {
    const user = userEvent.setup();
    const { duplicate, onNotify, onOpenEntity } = renderPage();
    await waitForEntity();

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.detail.duplicate,
      }),
    );

    await waitFor(() => {
      expect(duplicate).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: ENTITY_ID,
      });
      expect(onNotify).toHaveBeenCalledWith(
        'success',
        messages.entities.notices.duplicated(entidadDuplicada.name),
      );
      expect(onOpenEntity).toHaveBeenCalledWith(COPIA_ID);
    });
  });

  it('mientras duplica, el ítem Duplicar está deshabilitado y no repite la llamada', async () => {
    const gate = deferred<IpcResult<EntityDuplicateResult>>();
    const user = userEvent.setup();
    const { duplicate, onNotify, onOpenEntity } = renderPage({
      duplicateImpl: () => gate.promise,
    });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.detail.duplicate,
      }),
    );

    await waitFor(() => {
      expect(duplicate).toHaveBeenCalledTimes(1);
    });

    // La promesa sigue pendiente: al reabrir el menú, Duplicar está
    // deshabilitado y seleccionarlo no vuelve a llamar al servicio.
    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    const pendingItem = screen.getByRole('menuitem', {
      name: messages.entities.detail.duplicate,
    });

    expect(pendingItem).toBeDisabled();
    await user.click(pendingItem);
    expect(duplicate).toHaveBeenCalledTimes(1);

    gate.resolve({ ok: true, data: entidadDuplicada });

    await waitFor(() => {
      expect(onOpenEntity).toHaveBeenCalledWith(COPIA_ID);
    });
    expect(onNotify).toHaveBeenCalledWith(
      'success',
      messages.entities.notices.duplicated(entidadDuplicada.name),
    );

    // El pending se libera: el menú, aún abierto, vuelve a ofrecer Duplicar.
    await waitFor(() => {
      expect(
        screen.getByRole('menuitem', {
          name: messages.entities.detail.duplicate,
        }),
      ).not.toBeDisabled();
    });
  });

  it('un error al duplicar avisa del fallo sin navegar ni perder la ficha', async () => {
    const user = userEvent.setup();
    const { duplicate, onNotify, onOpenEntity } = renderPage({
      duplicateImpl: async () => ({
        ok: false as const,
        error: { code: 'INTERNAL_ERROR' as const },
      }),
    });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.detail.duplicate,
      }),
    );

    await waitFor(() => {
      expect(duplicate).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: ENTITY_ID,
      });
      expect(onNotify).toHaveBeenCalledWith(
        'error',
        messages.entities.notices.failed,
      );
    });
    expect(onOpenEntity).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Mara Viento' }),
    ).toBeVisible();

    // El error liberó el pending: al reabrir el menú, Duplicar ya no está
    // deshabilitado.
    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    expect(
      screen.getByRole('menuitem', {
        name: messages.entities.detail.duplicate,
      }),
    ).not.toBeDisabled();
  });

  it('si la ficha original ya no existe, duplicar avisa sin navegar ni perder la ficha', async () => {
    const user = userEvent.setup();
    const { duplicate, onNotify, onOpenEntity } = renderPage({
      duplicateImpl: async () => ({ ok: true as const, data: null }),
    });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.detail.duplicate,
      }),
    );

    await waitFor(() => {
      expect(duplicate).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: ENTITY_ID,
      });
      expect(onNotify).toHaveBeenCalledWith(
        'error',
        messages.entities.notices.notFound,
      );
    });
    expect(onOpenEntity).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Mara Viento' }),
    ).toBeVisible();
  });

  it('una excepción al duplicar avisa del fallo sin navegar', async () => {
    const user = userEvent.setup();
    const { duplicate, onNotify, onOpenEntity } = renderPage({
      duplicateImpl: async () => {
        throw new Error('servicio de entidades no disponible');
      },
    });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.detail.duplicate,
      }),
    );

    await waitFor(() => {
      expect(duplicate).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: ENTITY_ID,
      });
      expect(onNotify).toHaveBeenCalledWith(
        'error',
        messages.entities.notices.failed,
      );
    });
    expect(onOpenEntity).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Mara Viento' }),
    ).toBeVisible();
  });

  it('con cambios sin guardar, duplicar abre la copia sin bloquearse', async () => {
    const user = userEvent.setup();
    const { duplicate, onNotify, onOpenEntity } = renderPage();
    await waitForEntity();

    const name = await enterEdit(user);
    await user.type(name, ' II');

    // Cambios sin guardar: el autoguardado aún no ha disparado.
    expect(saveStatus()).toHaveTextContent(messages.entities.detail.unsaved);

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.detail.duplicate,
      }),
    );

    await waitFor(() => {
      expect(duplicate).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        id: ENTITY_ID,
      });
      expect(onNotify).toHaveBeenCalledWith(
        'success',
        messages.entities.notices.duplicated(entidadDuplicada.name),
      );
      expect(onOpenEntity).toHaveBeenCalledWith(COPIA_ID);
    });
  });

  it('el historial se abre y se oculta desde el menú, anuncia su estado y enfoca donde toca', async () => {
    const user = userEvent.setup();
    const { listVersions } = renderPage();
    await waitForEntity();

    // Al abrir la ficha no hay sección ni toggle de historial (#298).
    expect(document.getElementById('wc-entity-section-history')).toBeNull();
    expect(document.querySelector('[data-section="history"]')).toBeNull();
    expect(listVersions).not.toHaveBeenCalled();

    const menuTrigger = screen.getByRole('button', {
      name: messages.entities.detail.menuLabel,
    });

    await user.click(menuTrigger);
    const historyItem = screen.getByRole('menuitemcheckbox', {
      name: messages.entities.history.title,
    });

    // El ítem anuncia el montaje del historial, no su plegado interno.
    expect(historyItem).toHaveAttribute('aria-checked', 'false');
    await user.click(historyItem);

    // La sección aparece montada pero plegada: cargar solo al desplegarla.
    await waitFor(() => {
      expect(
        document.getElementById('wc-entity-section-history'),
      ).not.toBeNull();
    });
    const section = document.getElementById(
      'wc-entity-section-history',
    ) as HTMLElement;
    const toggle = section.querySelector<HTMLElement>('.wc-disclosure__toggle');

    expect(section).toHaveAttribute('data-open', 'false');
    expect(toggle).not.toBeNull();
    await waitFor(() => {
      expect(toggle).toHaveFocus();
    });
    expect(listVersions).not.toHaveBeenCalled();

    // Desplegar carga las versiones (mock mínimo; el detalle completo está
    // en entity-history.test.tsx) y volver a plegar oculta sin desmontar.
    await user.click(toggle as HTMLElement);

    await waitFor(() => {
      expect(section).toHaveAttribute('data-open', 'true');
      expect(listVersions).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        entityId: ENTITY_ID,
        limit: 200,
      });
    });
    await waitFor(() => {
      expect(
        screen.getByText(messages.entities.history.empty),
      ).toBeInTheDocument();
    });

    await user.click(toggle as HTMLElement);

    await waitFor(() => {
      expect(section).toHaveAttribute('data-open', 'false');
    });
    expect(document.getElementById('wc-entity-section-history')).toBe(section);

    // Volver a elegir Historial desmonta la sección y devuelve el foco al menú.
    await user.click(menuTrigger);
    const checkedHistoryItem = screen.getByRole('menuitemcheckbox', {
      name: messages.entities.history.title,
    });

    expect(checkedHistoryItem).toHaveAttribute('aria-checked', 'true');
    await user.click(checkedHistoryItem);

    await waitFor(() => {
      expect(document.getElementById('wc-entity-section-history')).toBeNull();
    });
    expect(menuTrigger).toHaveFocus();

    // El menú sigue ofreciendo Borrar tras abrir y volver a ocultar.
    await user.click(menuTrigger);
    expect(
      screen.getByRole('menuitem', { name: messages.entities.detail.delete }),
    ).toBeVisible();
  });

  it('el menú ofrece «Generar prompt de dibujo» y el diálogo muestra el prompt calculado de la ficha', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    await user.click(
      screen.getByRole('button', { name: messages.entities.detail.menuLabel }),
    );
    expect(
      screen.getByRole('menuitem', {
        name: messages.entities.detail.generateImagePrompt,
      }),
    ).toBeVisible();

    await user.click(
      screen.getByRole('menuitem', {
        name: messages.entities.detail.generateImagePrompt,
      }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: messages.entities.detail.imagePromptTitle,
    });
    const textarea = within(dialog).getByLabelText(
      messages.entities.detail.imagePromptLabel,
    ) as HTMLTextAreaElement;
    const expectedPrompt = buildImagePrompt({
      entity: baseEntity,
      entityType: baseType,
    });

    expect(textarea.readOnly).toBe(true);
    expect(textarea).toHaveValue(expectedPrompt);
    expect(textarea.value).toContain(
      'Sujeto: Mara Viento (Personaje), también conocido como: La Cartógrafa',
    );
    expect(textarea.value).toContain('Cartógrafa de las mareas.');
    expect(textarea.value).toContain('Origen: Puerto Sal');
    expect(textarea.value).toContain('Edad: 34');
    expect(textarea.value).toContain('Fundación: 01/01/2026');
    expect(textarea.value).toContain('Rango: Capitana');
    expect(textarea.value).toContain('etiquetas: Norte');
    expect(textarea.value).toContain(
      'Ambiente: Mara dibuja mapas con tinta de sal.',
    );
    expect(textarea.value).toContain('Estilo:');
    // La referencia sin resolver se omite entera, como en el módulo puro.
    expect(textarea.value).not.toContain(PUERTO_ID);
    // Sin copiar todavía: la región de estado está vacía y el foco inicial
    // es el botón Copiar (`data-autofocus`).
    expect(within(dialog).getByRole('status')).toHaveTextContent('');
    expect(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.imagePromptCopy,
      }),
    ).toHaveFocus();
  });

  it('copia el prompt exacto con el portapapeles disponible y anuncia el copiado', async () => {
    const writeText = vi.fn(async () => undefined);

    // userEvent instala su propio stub de `navigator.clipboard` en `setup()`,
    // así que el mock debe definirse después y restaurarse en `afterEach`.
    const user = userEvent.setup();

    setClipboardMock({ writeText });

    renderPage();
    await waitForEntity();

    const { dialog, textarea, status, expectedPrompt } =
      await openImagePromptDialog(user);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.imagePromptCopy,
      }),
    );

    await waitFor(() => {
      expect(status).toHaveTextContent(
        messages.entities.detail.imagePromptCopied,
      );
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(expectedPrompt);
    expect(writeText).toHaveBeenCalledWith(textarea.value);
    expect(
      within(dialog).queryByText(messages.entities.detail.imagePromptCopyError),
    ).toBeNull();
    expect(dialog).toHaveAttribute('open');
  });

  it('con el portapapeles denegado selecciona el texto para copia manual sin anunciar copiado', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('permiso denegado');
    });

    // Como en el caso disponible: el mock va tras `userEvent.setup()`.
    const user = userEvent.setup();

    setClipboardMock({ writeText });

    renderPage();
    await waitForEntity();

    const { dialog, textarea, status, expectedPrompt } =
      await openImagePromptDialog(user);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.imagePromptCopy,
      }),
    );

    await waitFor(() => {
      expect(status).toHaveTextContent(
        messages.entities.detail.imagePromptCopyError,
      );
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(expectedPrompt);
    expect(
      within(dialog).queryByText(messages.entities.detail.imagePromptCopied),
    ).toBeNull();
    await waitFor(() => {
      expect(textarea).toHaveFocus();
    });
    expect(textarea.selectionStart).toBe(0);
    expect(textarea.selectionEnd).toBe(expectedPrompt.length);
    // El diálogo sigue abierto y el textarea conserva el prompt.
    expect(dialog).toHaveAttribute('open');
    expect(textarea).toHaveValue(expectedPrompt);
  });

  it('sin portapapeles disponible cae al fallback manual sin falso copiado', async () => {
    // Como en los casos anteriores: el mock va tras `userEvent.setup()`, que
    // instala su propio stub de portapapeles.
    const user = userEvent.setup();

    setClipboardMock(undefined);

    renderPage();
    await waitForEntity();

    const { dialog, textarea, status, expectedPrompt } =
      await openImagePromptDialog(user);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.imagePromptCopy,
      }),
    );

    await waitFor(() => {
      expect(status).toHaveTextContent(
        messages.entities.detail.imagePromptCopyError,
      );
    });
    expect(
      within(dialog).queryByText(messages.entities.detail.imagePromptCopied),
    ).toBeNull();
    await waitFor(() => {
      expect(textarea).toHaveFocus();
    });
    expect(textarea.selectionStart).toBe(0);
    expect(textarea.selectionEnd).toBe(expectedPrompt.length);
    expect(dialog).toHaveAttribute('open');
    expect(textarea).toHaveValue(expectedPrompt);
  });

  it('cierra el prompt de dibujo con Escape y con «Cerrar» sin perder la ficha', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    const opened = await openImagePromptDialog(user);

    fireEvent.keyDown(opened.dialog, { key: 'Escape' });
    await expectImagePromptDialogClosed(opened.dialog);

    expect(
      screen.getByRole('heading', { level: 2, name: 'Mara Viento' }),
    ).toBeVisible();
    expect(screen.getByText('Cartógrafa de las mareas.')).toBeVisible();

    const reopened = await openImagePromptDialog(user);

    expect(reopened.textarea).toHaveValue(reopened.expectedPrompt);

    // Hay dos «Cerrar»: el icono de la cabecera del diálogo y el botón del
    // pie; se usa el del pie (último en el DOM).
    const closeButtons = within(reopened.dialog).getAllByRole('button', {
      name: messages.entities.detail.close,
    });

    expect(closeButtons.length).toBeGreaterThanOrEqual(2);
    await user.click(closeButtons.at(-1) as HTMLElement);
    await expectImagePromptDialogClosed(reopened.dialog);

    expect(
      screen.getByRole('heading', { level: 2, name: 'Mara Viento' }),
    ).toBeVisible();
    expect(screen.getByText('Cartógrafa de las mareas.')).toBeVisible();
  });

  it('abre el prompt de dibujo desde el menú con el teclado', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    const trigger = screen.getByRole('button', {
      name: messages.entities.detail.menuLabel,
    });

    trigger.focus();
    expect(trigger).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    await waitFor(() => {
      expect(
        screen.getByRole('menuitemcheckbox', {
          name: messages.entities.history.title,
        }),
      ).toHaveFocus();
    });

    await user.keyboard('{ArrowDown}');
    await waitFor(() => {
      expect(
        screen.getByRole('menuitem', {
          name: messages.entities.detail.generateImagePrompt,
        }),
      ).toHaveFocus();
    });

    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', {
      name: messages.entities.detail.imagePromptTitle,
    });
    const textarea = within(dialog).getByLabelText(
      messages.entities.detail.imagePromptLabel,
    ) as HTMLTextAreaElement;

    expect(textarea).toHaveValue(
      buildImagePrompt({ entity: baseEntity, entityType: baseType }),
    );
    expect(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.imagePromptCopy,
      }),
    ).toHaveFocus();
  });

  it('una ficha mínima sigue mostrando un prompt con nombre y tipo', async () => {
    const user = userEvent.setup();
    const minimalEntity: EntityDetail = {
      ...baseEntity,
      summary: null,
      description: null,
      aliases: [],
      tags: [],
      attributes: {},
    };

    renderPage({ entity: minimalEntity });
    await waitForEntity();

    const { textarea, expectedPrompt } = await openImagePromptDialog(user, {
      entity: minimalEntity,
    });

    expect(textarea).toHaveValue(expectedPrompt);
    expect(textarea.value).toContain('Sujeto: Mara Viento (Personaje)');
    expect(textarea.value).toContain('Estilo:');
    expect(textarea.value).not.toContain('Atributos:');
    expect(textarea.value).not.toContain('Ambiente:');
    expect(textarea.value.split('\n')).toHaveLength(2);
  });

  it('un prompt largo cabe en el textarea de solo lectura sin romperse', async () => {
    const user = userEvent.setup();
    const longEntity: EntityDetail = {
      ...baseEntity,
      description: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: `El faro guarda un secreto antiguo ${'x'.repeat(5000)}`,
              },
            ],
          },
        ],
      },
    };

    renderPage({ entity: longEntity });
    await waitForEntity();

    const { textarea, expectedPrompt } = await openImagePromptDialog(user, {
      entity: longEntity,
    });

    expect(textarea.readOnly).toBe(true);
    expect(textarea).toHaveAttribute('rows', '10');
    expect(textarea).toHaveValue(expectedPrompt);
    expect(textarea.value.length).toBeLessThanOrEqual(MAX_IMAGE_PROMPT_LENGTH);
    expect(textarea.value.length).toBeGreaterThan(
      MAX_IMAGE_PROMPT_LENGTH * 0.9,
    );
    expect(textarea.value).toContain('Sujeto: Mara Viento (Personaje)');
    expect(textarea.value).toContain('Ambiente: El faro guarda un secreto');
    expect(textarea.value).toContain('…');
    expect(textarea.value).toContain('Estilo:');
  });

  it('oculta los valores vacíos en la ficha técnica y explica las referencias rotas', async () => {
    const user = userEvent.setup();
    renderPage({
      entity: {
        ...baseEntity,
        attributes: {
          edad: 34,
          rango: 'capitana',
          aliado: '01900000-0000-7000-8000-000000000999',
        },
      },
    });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.detail.attributesTitle),
      }),
    );

    const attributesSection = document.getElementById(
      'wc-entity-section-attributes',
    );

    expect(attributesSection).not.toBeNull();
    const section = within(attributesSection as HTMLElement);

    // Los campos omitidos (origen, fundacion) no aparecen en modo lectura,
    // ni con el antiguo texto «Sin valor».
    expect(section.queryByText('Origen')).toBeNull();
    expect(section.queryByText('Fundación')).toBeNull();
    expect(screen.queryByText('Sin valor')).toBeNull();

    // La mezcla con valores sí se muestra: edad y rango.
    expect(section.getByText('Edad')).toBeVisible();
    expect(
      section.getByText(new Intl.NumberFormat('es-ES').format(34)),
    ).toBeVisible();
    expect(section.getByText('Rango')).toBeVisible();
    expect(section.getByText('Capitana')).toBeVisible();

    // La referencia eliminada conserva su estado explicativo.
    expect(
      screen.getByText(messages.entities.detail.referenceMissing),
    ).toBeVisible();
  });

  it('muestra el número cero en la ficha técnica', async () => {
    const user = userEvent.setup();
    renderPage({
      entity: {
        ...baseEntity,
        attributes: {
          edad: 0,
        },
      },
    });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.detail.attributesTitle),
      }),
    );

    const attributesSection = document.getElementById(
      'wc-entity-section-attributes',
    );

    expect(attributesSection).not.toBeNull();
    const section = within(attributesSection as HTMLElement);

    expect(section.getByText('Edad')).toBeVisible();
    expect(
      section.getByText(new Intl.NumberFormat('es-ES').format(0)),
    ).toBeVisible();
  });

  it('oculta las cadenas vacías en la ficha técnica', async () => {
    const user = userEvent.setup();
    renderPage({
      entity: {
        ...baseEntity,
        attributes: {
          origen: '',
          edad: 34,
        },
      },
    });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.detail.attributesTitle),
      }),
    );

    const attributesSection = document.getElementById(
      'wc-entity-section-attributes',
    );

    expect(attributesSection).not.toBeNull();
    const section = within(attributesSection as HTMLElement);

    expect(section.queryByText('Origen')).toBeNull();
    expect(screen.queryByText('Sin valor')).toBeNull();
    expect(section.getByText('Edad')).toBeVisible();
  });

  it('no muestra ningún campo cuando todos los valores están vacíos', async () => {
    const user = userEvent.setup();
    renderPage({
      entity: {
        ...baseEntity,
        attributes: {},
      },
    });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.detail.attributesTitle),
      }),
    );

    const attributesSection = document.getElementById(
      'wc-entity-section-attributes',
    );

    expect(attributesSection).not.toBeNull();
    const section = within(attributesSection as HTMLElement);

    for (const label of ['Origen', 'Edad', 'Fundación', 'Rango', 'Aliado']) {
      expect(section.queryByText(label)).toBeNull();
    }
    expect(screen.queryByText('Sin valor')).toBeNull();
  });

  it('explica que el tipo no tiene campos adicionales y permite añadir campos propios', async () => {
    const user = userEvent.setup();
    renderPage({
      type: { ...baseType, fields: [] },
    });
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.detail.attributesTitle),
      }),
    );

    expect(
      screen.getByText(messages.entities.detail.attributesEmpty),
    ).toBeVisible();
    // Aunque el tipo no defina campos, la sección siempre se puede editar
    // para añadir campos propios.
    expect(
      document.getElementById('wc-entity-edit-attributes-trigger'),
    ).not.toBeNull();

    await user.click(
      screen.getByRole('button', {
        name: messages.entities.detail.editFields,
      }),
    );

    expect(
      within(attributesSection()).getByRole('button', {
        name: messages.entities.detail.customFieldAdd,
      }),
    ).toBeVisible();
  });

  it('formatea las fechas de campo en UTC sin desplazar el día', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: new RegExp(messages.entities.detail.attributesTitle),
      }),
    );

    const expected = new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }).format(new Date('2026-01-01T00:00:00Z'));

    expect(screen.getByText(expected)).toBeVisible();
  });

  it('la ficha técnica agrupa los campos entrelazados por sección en lectura', async () => {
    const user = userEvent.setup();
    renderPage({ type: sectionedType });
    await waitForEntity();
    await expandAttributesSection(user);

    const section = within(attributesSection());

    // Un solo `<h4>` por sección nombrada, en orden de primera aparición.
    expect(
      section.getAllByRole('heading', { level: 4 }).map((h) => h.textContent),
    ).toEqual(['Trayectoria', 'Vínculos']);

    // Tres grupos: el general fusionado, «Trayectoria» y «Vínculos».
    expect(attributeGroupSections()).toHaveLength(3);

    const general = attributeGroupAt(0);
    const trayectoria = attributeGroupByHeading('Trayectoria');
    const vinculos = attributeGroupByHeading('Vínculos');

    expect(attributeGroupAt(1)).toBe(trayectoria);
    expect(attributeGroupAt(2)).toBe(vinculos);

    // El grupo sin nombre ocupa su primera posición (la de `origen`), sin
    // encabezado, y reúne también `fundacion`, que en la plantilla aparece
    // tras un campo de «Trayectoria».
    expect(general.querySelector('h4')).toBeNull();
    expect(attributeGroupLabels(general)).toEqual(['Origen', 'Fundación']);
    expect(within(general).getByText('Puerto Sal')).toBeVisible();
    expect(general.querySelectorAll('dl')).toHaveLength(1);

    // «Trayectoria» reúne `edad` y `rango` pese al campo general intermedio.
    expect(attributeGroupLabels(trayectoria)).toEqual(['Edad', 'Rango']);
    expect(within(trayectoria).getByText('Capitana')).toBeVisible();
    expect(trayectoria.querySelectorAll('dl')).toHaveLength(1);

    expect(attributeGroupLabels(vinculos)).toEqual(['Aliado']);
    expect(
      within(vinculos).getByRole('button', { name: 'Puerto Sal' }),
    ).toBeVisible();
    expect(vinculos.querySelectorAll('dl')).toHaveLength(1);
  });

  it('la ficha técnica agrupa los campos entrelazados por sección en edición', async () => {
    const user = userEvent.setup();
    renderPage({ type: sectionedType });
    await waitForEntity();

    await enterAttributesEdit(user);
    expectAttributesInEdit();

    // Solo los encabezados de los grupos del tipo: el bloque de campos propios
    // añade su propio `<h4>` («Campos de esta ficha») al final.
    expect(
      Array.from(
        attributesSection().querySelectorAll('section > h4'),
        (heading) => heading.textContent,
      ),
    ).toEqual(['Trayectoria', 'Vínculos']);
    expect(attributeGroupSections()).toHaveLength(3);
    expect(attributesSection().querySelectorAll('.wc-form-grid')).toHaveLength(
      3,
    );

    const general = attributeGroupAt(0);
    const trayectoria = attributeGroupByHeading('Trayectoria');
    const vinculos = attributeGroupByHeading('Vínculos');

    // El grupo general no tiene encabezado y comparte una única rejilla
    // para `origen` y `fundacion`, aunque estén entrelazadas en la plantilla.
    expect(general.querySelector('h4')).toBeNull();
    expect(attributeControl('origen')?.closest('.wc-form-grid')).not.toBeNull();
    expect(attributeControl('fundacion')?.closest('.wc-form-grid')).toBe(
      attributeControl('origen')?.closest('.wc-form-grid'),
    );
    expect(general.contains(attributeControl('origen'))).toBe(true);
    expect(general.contains(attributeControl('fundacion'))).toBe(true);

    // Cada `<h4>` queda fuera de la rejilla de su grupo, y los controles de
    // la sección comparten esa rejilla (los ids se conservan).
    for (const [group, name] of [
      [trayectoria, 'Trayectoria'],
      [vinculos, 'Vínculos'],
    ] as const) {
      const heading = within(group).getByRole('heading', {
        level: 4,
        name,
      });
      const grid = group.querySelector('.wc-form-grid');

      expect(grid).not.toBeNull();
      expect(grid?.contains(heading)).toBe(false);
      expect(group.querySelectorAll('.wc-form-grid')).toHaveLength(1);
    }

    expect(attributeControl('rango')?.closest('.wc-form-grid')).toBe(
      attributeControl('edad')?.closest('.wc-form-grid'),
    );
    expect(trayectoria.contains(attributeControl('edad'))).toBe(true);
    expect(trayectoria.contains(attributeControl('rango'))).toBe(true);
    expect(vinculos.contains(attributeControl('aliado'))).toBe(true);
    expect(trayectoria.contains(attributeControl('aliado'))).toBe(false);
  });

  it('la ficha técnica oculta la sección sin valores en lectura y la muestra en edición', async () => {
    const user = userEvent.setup();
    renderPage({
      type: sectionedType,
      entity: {
        ...baseEntity,
        attributes: {
          origen: 'Puerto Sal',
          edad: 34,
          fundacion: '2026-01-01',
          rango: 'capitana',
          // `aliado` (sección «Vínculos») queda vacío a propósito.
        },
      },
    });
    await waitForEntity();
    await expandAttributesSection(user);

    const section = within(attributesSection());

    // Sin valores visibles no hay encabezado huérfano ni `<dl>` vacío.
    expect(
      section.queryByRole('heading', { level: 4, name: 'Vínculos' }),
    ).toBeNull();
    expect(attributeGroupSections()).toHaveLength(2);
    expect(attributesSection().querySelectorAll('dl')).toHaveLength(2);
    expect(section.queryByText('Aliado')).toBeNull();

    // En edición la sección sí aparece, con su campo vacío editable.
    await enterAttributesEdit(user);

    expect(
      within(attributesSection()).getByRole('heading', {
        level: 4,
        name: 'Vínculos',
      }),
    ).toBeVisible();
    expect(attributeGroupSections()).toHaveLength(3);
    expect(attributeControl('aliado')).not.toBeNull();
    expect(
      attributeGroupByHeading('Vínculos').contains(attributeControl('aliado')),
    ).toBe(true);
    expect(attributeControl('aliado')).toHaveValue('');
  });

  it('la ficha técnica conserva la sección de una referencia rota', async () => {
    const user = userEvent.setup();
    renderPage({
      type: sectionedType,
      entity: {
        ...baseEntity,
        attributes: {
          origen: 'Puerto Sal',
          aliado: '01900000-0000-7000-8000-000000000999',
        },
      },
    });
    await waitForEntity();
    await expandAttributesSection(user);

    const vinculos = attributeGroupByHeading('Vínculos');

    expect(attributeGroupLabels(vinculos)).toEqual(['Aliado']);
    expect(
      within(vinculos).getByText(messages.entities.detail.referenceMissing),
    ).toBeVisible();
  });

  it('en la ficha técnica, un error en un campo de una sección conserva mensaje, aria-invalid y foco', async () => {
    const sectionRequiredType: EntityTypeSummary = {
      ...baseType,
      fields: [
        { key: 'origen', label: 'Origen', type: 'text', required: false },
        {
          key: 'edad',
          label: 'Edad',
          type: 'number',
          required: true,
          section: 'Trayectoria',
        },
      ],
    };
    const user = userEvent.setup();
    const { update } = renderPage({
      type: sectionRequiredType,
      entity: {
        ...baseEntity,
        attributes: { origen: 'Puerto Sal' },
      },
    });
    await waitForEntity();

    await enterAttributesEdit(user);
    await user.click(sectionDoneButton(attributesSection()));

    const edad = attributeControl('edad');

    expect(edad).not.toBeNull();
    await waitFor(() => {
      expect(edad).toHaveFocus();
    });
    expect(edad).toHaveAttribute('aria-invalid', 'true');
    expect(
      within(attributesSection()).getByText(
        messages.entities.attributes.errors.required,
      ),
    ).toBeVisible();
    expect(update).not.toHaveBeenCalled();

    // El campo inválido sigue dentro de la rejilla de su sección.
    const trayectoria = attributeGroupByHeading('Trayectoria');

    expect(trayectoria.contains(edad)).toBe(true);
    expect(trayectoria.querySelector('.wc-form-grid')?.contains(edad)).toBe(
      true,
    );
    expect(
      screen
        .getByRole('button', {
          name: new RegExp(messages.entities.detail.attributesTitle),
        })
        .getAttribute('aria-expanded'),
    ).toBe('true');
  });

  it('la ficha técnica sin secciones usa un solo dl/grid y ningún h4 de sección', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForEntity();
    await expandAttributesSection(user);

    expect(attributesSection().querySelectorAll('dl')).toHaveLength(1);
    expect(attributesSection().querySelectorAll('h4')).toHaveLength(0);

    await enterAttributesEdit(user);

    expect(attributesSection().querySelectorAll('.wc-form-grid')).toHaveLength(
      1,
    );
    // El bloque de campos propios siempre está en edición y trae su `<h4>`,
    // pero ningún grupo del tipo con sección.
    expect(attributesSection().querySelectorAll('section > h4')).toHaveLength(
      0,
    );
    expect(attributeControl('origen')).not.toBeNull();
  });

  it('la ficha técnica conserva en lectura el orden de la plantilla aunque el primer campo de una sección esté vacío', async () => {
    // Plantilla mínima que discrimina el refinamiento de #311: la sección
    // «Trayectoria» abre la plantilla (`edad`, que queda vacía), sigue el
    // grupo general (`origen`, visible) y la sección se repite (`rango`,
    // visible). Si la lectura filtrara antes de agrupar, el grupo general
    // pasaría delante; al agrupar primero, «Trayectoria» conserva su sitio.
    const sectionFirstType: EntityTypeSummary = {
      ...baseType,
      fields: [
        {
          key: 'edad',
          label: 'Edad',
          type: 'number',
          required: false,
          section: 'Trayectoria',
        },
        { key: 'origen', label: 'Origen', type: 'text', required: false },
        {
          key: 'rango',
          label: 'Rango',
          type: 'select',
          required: false,
          section: 'Trayectoria',
          options: [
            { value: 'capitana', label: 'Capitana' },
            { value: 'piloto', label: 'Piloto' },
          ],
        },
      ],
    };
    const user = userEvent.setup();
    renderPage({
      type: sectionFirstType,
      entity: {
        ...baseEntity,
        attributes: {
          origen: 'Puerto Sal',
          rango: 'capitana',
          // `edad` (primer campo de «Trayectoria») queda vacío a propósito.
        },
      },
    });
    await waitForEntity();
    await expandAttributesSection(user);

    // Lectura: orden de la plantilla —«Trayectoria» (solo `rango` visible)
    // antes que el grupo general—, igual que en edición.
    expect(
      within(attributesSection())
        .getAllByRole('heading', { level: 4 })
        .map((h) => h.textContent),
    ).toEqual(['Trayectoria']);
    expect(attributeGroupSections()).toHaveLength(2);

    const trayectoria = attributeGroupByHeading('Trayectoria');
    const general = attributeGroupAt(1);

    expect(attributeGroupAt(0)).toBe(trayectoria);
    expect(attributeGroupLabels(trayectoria)).toEqual(['Rango']);
    expect(within(trayectoria).getByText('Capitana')).toBeVisible();
    expect(general.querySelector('h4')).toBeNull();
    expect(attributeGroupLabels(general)).toEqual(['Origen']);

    // Edición: el mismo orden de grupos, con `edad` ya editable en el
    // primer grupo (y por eso con el foco al entrar, no `origen`).
    await user.click(
      within(attributesSection()).getByRole('button', {
        name: messages.entities.detail.editFields,
      }),
    );
    await waitFor(() => {
      expect(attributeControl('edad')).toHaveFocus();
    });

    const trayectoriaEdit = attributeGroupByHeading('Trayectoria');
    const generalEdit = attributeGroupAt(1);

    expect(attributeGroupSections()).toHaveLength(2);
    expect(attributeGroupAt(0)).toBe(trayectoriaEdit);
    expect(trayectoriaEdit.contains(attributeControl('edad'))).toBe(true);
    expect(trayectoriaEdit.contains(attributeControl('rango'))).toBe(true);
    expect(generalEdit.querySelector('h4')).toBeNull();
    expect(generalEdit.contains(attributeControl('origen'))).toBe(true);
  });
});

describe('secciones personalizadas', () => {
  it('Añadir sección crea una sección vacía, la abre, enfoca el título y la autoguarda', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: messages.entities.detail.customSectionAdd,
      }),
    );

    const sections = customSections();
    expect(sections).toHaveLength(1);
    const section = sections[0]!;
    const title = customTitleInput(section);

    expect(title).toHaveValue(
      messages.entities.detail.customSectionDefaultTitle,
    );
    expect(section).toHaveAttribute('data-open', 'true');
    await waitFor(() => {
      expect(title).toHaveFocus();
    });

    await user.clear(title);
    await user.type(title, 'Historia');
    await waitPastAutosave();

    await waitFor(() => {
      expect(update.mock.calls.at(-1)?.[0].customSections?.[0]?.title).toBe(
        'Historia',
      );
    });
    const input = update.mock.calls.at(-1)?.[0];
    expect(input?.customSections).toHaveLength(1);
    expect(input?.customSections?.[0]?.document).toEqual({ type: 'doc' });
  });

  it('editar una sección propia activa su editor y Listo la devuelve a lectura', async () => {
    const user = userEvent.setup();
    const { update } = renderPage({
      entity: { ...baseEntity, customSections: [historiaSection] },
    });
    await waitForEntity();

    const section = customSectionElement(historiaSection.id);

    expect(section).toHaveAttribute('data-open', 'false');
    expect(section.querySelector('.wc-editor')).toBeNull();

    await user.click(
      within(section).getByRole('button', {
        name: messages.entities.detail.customSectionEdit,
      }),
    );

    await waitFor(() => {
      expect(customTitleInput(section)).toHaveFocus();
    });

    const wrapper = section.querySelector<HTMLElement>('.wc-editor');

    expect(within(section).getByText('Nació entre mareas.')).toBeVisible();
    expect(wrapper).toHaveAttribute('data-readonly', 'false');
    expect(within(section).getByRole('toolbar')).toBeVisible();

    await user.click(
      within(section).getByRole('button', {
        name: messages.entities.detail.done,
      }),
    );

    await waitFor(() => {
      expect(update).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(wrapper).toHaveAttribute('data-readonly', 'true');
      expect(
        document.getElementById(`wc-entity-custom-edit-${historiaSection.id}`),
      ).toHaveFocus();
    });
  });

  it('varias secciones se editan de forma independiente', async () => {
    const user = userEvent.setup();
    renderPage({
      entity: {
        ...baseEntity,
        customSections: [historiaSection, rasgosSection],
      },
    });
    await waitForEntity();

    const first = customSectionElement(historiaSection.id);
    const second = customSectionElement(rasgosSection.id);

    await user.click(
      within(first).getByRole('button', {
        name: messages.entities.detail.customSectionEdit,
      }),
    );
    await waitFor(() => {
      expect(customTitleInput(first)).toHaveFocus();
    });
    expect(first.querySelector('.wc-editor')).toHaveAttribute(
      'data-readonly',
      'false',
    );
    // La sección plegada no monta editor ni mensaje de vacío.
    expect(second).toHaveAttribute('data-open', 'false');
    expect(second.querySelector('.wc-editor')).toBeNull();

    await user.click(
      within(second).getByRole('button', {
        name: messages.entities.detail.customSectionEdit,
      }),
    );
    await waitFor(() => {
      expect(customTitleInput(second)).toHaveFocus();
    });
    expect(first.querySelector('.wc-editor')).toHaveAttribute(
      'data-readonly',
      'true',
    );
    expect(second.querySelector('.wc-editor')).toHaveAttribute(
      'data-readonly',
      'false',
    );
  });

  it('respeta el máximo de secciones y el límite de título del contrato', async () => {
    const user = userEvent.setup();
    const fullList: EntityCustomSection[] = Array.from(
      { length: ENTITY_CUSTOM_SECTIONS_MAX },
      (_, index) => ({
        id: `seccion-${index}`,
        title: `Sección ${index}`,
        document: { type: 'doc' },
      }),
    );

    renderPage({
      entity: { ...baseEntity, customSections: fullList },
    });
    await waitForEntity();

    expect(
      screen.getByRole('button', {
        name: messages.entities.detail.customSectionAdd,
      }),
    ).toBeDisabled();

    const section = customSectionElement('seccion-0');

    await user.click(
      within(section).getByRole('button', {
        name: messages.entities.detail.customSectionEdit,
      }),
    );
    expect(customTitleInput(section)).toHaveAttribute(
      'maxlength',
      String(ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH),
    );
  });

  it('eliminar una sección pide confirmación y solo cambia el borrador al aceptar', async () => {
    const user = userEvent.setup();
    const { update } = renderPage({
      entity: {
        ...baseEntity,
        customSections: [historiaSection, rasgosSection],
      },
    });
    await waitForEntity();

    const section = customSectionElement(historiaSection.id);

    await user.click(
      within(section).getByRole('button', {
        name: messages.entities.detail.customSectionEdit,
      }),
    );
    await user.click(
      within(section).getByRole('button', {
        name: messages.entities.detail.customSectionDelete,
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.entities.detail.customSectionDeleteTitle('Historia'),
    });

    expect(customSections()).toHaveLength(2);

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.entities.tags.cancel,
      }),
    );
    expect(customSections()).toHaveLength(2);
    expect(update).not.toHaveBeenCalled();

    await user.click(
      within(section).getByRole('button', {
        name: messages.entities.detail.customSectionDelete,
      }),
    );
    await user.click(
      within(
        screen.getByRole('dialog', {
          name: messages.entities.detail.customSectionDeleteTitle('Historia'),
        }),
      ).getByRole('button', {
        name: messages.entities.detail.customSectionDeleteSubmit,
      }),
    );

    expect(customSections()).toHaveLength(1);
    expect(customSections()[0]).toBe(customSectionElement(rasgosSection.id));

    await waitPastAutosave();
    await waitFor(() => {
      expect(update.mock.calls.at(-1)?.[0].customSections).toEqual([
        rasgosSection,
      ]);
    });
  });

  it('un título vacío bloquea el guardado con error visible', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();

    await user.click(
      screen.getByRole('button', {
        name: messages.entities.detail.customSectionAdd,
      }),
    );

    const section = customSections()[0]!;
    const title = customTitleInput(section);

    // Se deja asentar el autoguardado del alta para medir solo el del título.
    await waitPastAutosave();
    await waitFor(() => {
      expect(update).toHaveBeenCalled();
    });
    update.mockClear();

    await user.clear(title);
    await waitPastAutosave();

    await waitFor(() => {
      expect(within(section).getByRole('alert')).toHaveTextContent(
        messages.entities.detail.customSectionTitleRequired,
      );
    });
    expect(title).toHaveAttribute('aria-invalid', 'true');
    expect(update).not.toHaveBeenCalled();

    await user.type(title, 'Historia');
    await waitPastAutosave();
    await waitFor(() => {
      expect(update).toHaveBeenCalled();
    });
  });

  it('un título por encima del máximo bloquea el guardado con error visible', async () => {
    const user = userEvent.setup();
    const longSection: EntityCustomSection = {
      ...historiaSection,
      id: 'seccion-larga',
      title: 'x'.repeat(ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH + 1),
    };
    const { update } = renderPage({
      entity: { ...baseEntity, customSections: [longSection] },
    });
    await waitForEntity();

    const section = customSectionElement(longSection.id);

    await user.click(
      within(section).getByRole('button', {
        name: messages.entities.detail.customSectionEdit,
      }),
    );

    // Ctrl+S fuerza la validación explícita sin depender de un cambio válido.
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() => {
      expect(within(section).getByRole('alert')).toHaveTextContent(
        messages.entities.detail.customSectionTitleTooLong(
          ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH,
        ),
      );
    });
    expect(update).not.toHaveBeenCalled();
  });

  it('un documento inválido bloquea el guardado con error visible', async () => {
    const invalidSection: EntityCustomSection = {
      id: 'seccion-invalida',
      title: 'Rasgos',
      document: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Enlace externo',
                marks: [
                  {
                    type: 'link',
                    attrs: { href: 'https://example.com' },
                  },
                ],
              },
            ],
          },
        ],
      },
    };
    const user = userEvent.setup();
    const { update } = renderPage({
      entity: { ...baseEntity, customSections: [invalidSection] },
    });
    await waitForEntity();

    const section = customSectionElement(invalidSection.id);

    await user.click(
      within(section).getByRole('button', {
        name: messages.entities.detail.customSectionEdit,
      }),
    );
    await user.type(customTitleInput(section), '!');
    await waitPastAutosave();

    await waitFor(() => {
      expect(within(section).getByRole('alert')).toHaveTextContent(
        messages.entities.detail.invalid,
      );
    });
    expect(update).not.toHaveBeenCalled();
  });
});

describe('campos propios', () => {
  const campoClima: EntityCustomField = {
    id: 'campo-clima',
    label: 'Clima',
    value: 'Tormenta',
  };

  const campoFauna: EntityCustomField = {
    id: 'campo-fauna',
    label: 'Fauna',
    value: 'Peces',
  };

  function customFieldLabel(id: string): HTMLInputElement {
    const input = document.getElementById(`wc-custom-field-label-${id}`);

    if (!(input instanceof HTMLInputElement)) {
      throw new Error(`No se encontró la etiqueta del campo propio ${id}.`);
    }

    return input;
  }

  function customFieldValue(id: string): HTMLInputElement {
    const input = document.getElementById(`wc-custom-field-value-${id}`);

    if (!(input instanceof HTMLInputElement)) {
      throw new Error(`No se encontró el valor del campo propio ${id}.`);
    }

    return input;
  }

  function customFieldsGroup(): HTMLElement {
    return within(attributesSection()).getByRole('group', {
      name: messages.entities.detail.customFieldsTitle,
    });
  }

  function customFieldRow(id: string): HTMLElement {
    const row = document.querySelector<HTMLElement>(
      `[data-custom-field="${id}"]`,
    );

    if (row === null) {
      throw new Error(`No se encontró la fila del campo propio ${id}.`);
    }

    return row;
  }

  it('muestra los campos guardados en lectura y los edita sin perderlos', async () => {
    const user = userEvent.setup();
    renderPage({
      entity: { ...baseEntity, customFields: [campoClima] },
    });
    await waitForEntity();
    await expandAttributesSection(user);

    const group = customFieldsGroup();

    expect(within(group).getByText('Clima')).toBeVisible();
    expect(within(group).getByText('Tormenta')).toBeVisible();
    expect(group.querySelector('dl')).not.toBeNull();

    await enterAttributesEdit(user);

    expect(customFieldLabel(campoClima.id)).toHaveValue('Clima');
    expect(customFieldValue(campoClima.id)).toHaveValue('Tormenta');

    await user.click(sectionDoneButton(attributesSection()));

    await waitFor(() => {
      expect(
        document.getElementById(`wc-custom-field-label-${campoClima.id}`),
      ).toBeNull();
    });

    const readGroup = customFieldsGroup();

    expect(within(readGroup).getByText('Clima')).toBeVisible();
    expect(within(readGroup).getByText('Tormenta')).toBeVisible();
  });

  it('Añadir campo crea una fila vacía, enfoca su etiqueta y autoguarda el campo normalizado', async () => {
    const user = userEvent.setup();
    const { update } = renderPage();
    await waitForEntity();
    await enterAttributesEdit(user);

    await user.click(
      within(attributesSection()).getByRole('button', {
        name: messages.entities.detail.customFieldAdd,
      }),
    );

    const row = customFieldsGroup().querySelector<HTMLElement>(
      '[data-custom-field]',
    );

    expect(row).not.toBeNull();
    const id = row?.getAttribute('data-custom-field') ?? '';
    const label = customFieldLabel(id);
    const value = customFieldValue(id);

    expect(label).toHaveValue('');
    expect(value).toHaveValue('');
    await waitFor(() => {
      expect(label).toHaveFocus();
    });

    await user.type(label, '  Clima  ');
    await user.type(value, '  Tormenta  ');
    await waitPastAutosave();

    await waitFor(() => {
      expect(update.mock.calls.at(-1)?.[0].customFields).toEqual([
        { id, label: 'Clima', value: 'Tormenta' },
      ]);
    });
  });

  it('editar y quitar campos propios autoguarda el array final', async () => {
    const user = userEvent.setup();
    const { update } = renderPage({
      entity: { ...baseEntity, customFields: [campoClima, campoFauna] },
    });
    await waitForEntity();
    await enterAttributesEdit(user);

    const label = customFieldLabel(campoClima.id);

    await user.clear(label);
    await user.type(label, 'Clima costero');
    await user.click(
      screen.getByRole('button', {
        name: messages.entities.detail.customFieldRemoveNamed('Fauna'),
      }),
    );
    await waitPastAutosave();

    await waitFor(() => {
      expect(update.mock.calls.at(-1)?.[0].customFields).toEqual([
        { id: campoClima.id, label: 'Clima costero', value: 'Tormenta' },
      ]);
    });
  });

  it('una etiqueta vacía bloquea el guardado y se recupera al escribir', async () => {
    const user = userEvent.setup();
    const { update } = renderPage({
      entity: { ...baseEntity, customFields: [campoClima] },
    });
    await waitForEntity();
    await enterAttributesEdit(user);

    const label = customFieldLabel(campoClima.id);

    await user.clear(label);
    await waitPastAutosave();

    await waitFor(() => {
      expect(label).toHaveAttribute('aria-invalid', 'true');
    });
    expect(
      within(customFieldRow(campoClima.id)).getByRole('alert'),
    ).toHaveTextContent(messages.entities.detail.customFieldLabelRequired);
    expect(update).not.toHaveBeenCalled();

    await user.type(label, 'Clima');
    await waitPastAutosave();

    await waitFor(() => {
      expect(update).toHaveBeenCalled();
    });
    expect(update.mock.calls.at(-1)?.[0].customFields).toEqual([
      { id: campoClima.id, label: 'Clima', value: 'Tormenta' },
    ]);
  });

  it('un valor por encima del máximo bloquea el guardado', async () => {
    const user = userEvent.setup();
    const { update } = renderPage({
      entity: { ...baseEntity, customFields: [campoClima] },
    });
    await waitForEntity();
    await enterAttributesEdit(user);

    const value = customFieldValue(campoClima.id);

    // El input no recorta con maxlength a propósito: decide el contrato.
    expect(value).not.toHaveAttribute('maxlength');
    fireEvent.change(value, {
      target: { value: 'x'.repeat(ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH + 1) },
    });
    // Ctrl+S fuerza la validación explícita sin esperar al autoguardado.
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() => {
      expect(
        within(customFieldRow(campoClima.id)).getByRole('alert'),
      ).toHaveTextContent(
        messages.entities.detail.customFieldValueTooLong(
          ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH,
        ),
      );
    });
    expect(value).toHaveAttribute('aria-invalid', 'true');
    expect(update).not.toHaveBeenCalled();
  });

  it('con el máximo de campos el botón de añadir está deshabilitado', async () => {
    const user = userEvent.setup();
    const fullFields: EntityCustomField[] = Array.from(
      { length: ENTITY_CUSTOM_FIELDS_MAX },
      (_, index) => ({
        id: `campo-${index}`,
        label: `Campo ${index}`,
        value: `Valor ${index}`,
      }),
    );

    renderPage({
      entity: { ...baseEntity, customFields: fullFields },
    });
    await waitForEntity();
    await enterAttributesEdit(user);

    expect(
      customFieldsGroup().querySelectorAll('[data-custom-field]'),
    ).toHaveLength(ENTITY_CUSTOM_FIELDS_MAX);
    expect(
      within(attributesSection()).getByRole('button', {
        name: messages.entities.detail.customFieldAdd,
      }),
    ).toBeDisabled();
  });

  it('conserva y autoguarda etiquetas duplicadas porque solo los ids son únicos', async () => {
    const user = userEvent.setup();
    const primerClima: EntityCustomField = { ...campoClima, value: 'Sol' };
    const segundoClima: EntityCustomField = {
      id: 'campo-clima-2',
      label: 'Clima',
      value: 'Lluvia',
    };
    const { update } = renderPage({
      entity: {
        ...baseEntity,
        customFields: [primerClima, segundoClima],
      },
    });
    await waitForEntity();
    await enterAttributesEdit(user);

    const value = customFieldValue(segundoClima.id);

    await user.clear(value);
    await user.type(value, 'Tormenta');
    await waitPastAutosave();

    await waitFor(() => {
      expect(update.mock.calls.at(-1)?.[0].customFields).toEqual([
        { id: primerClima.id, label: 'Clima', value: 'Sol' },
        { id: segundoClima.id, label: 'Clima', value: 'Tormenta' },
      ]);
    });
  });
});
