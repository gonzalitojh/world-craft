import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

import {
  ENTITY_ALIAS_MAX_LENGTH,
  ENTITY_ALIASES_MAX,
  ENTITY_CUSTOM_FIELDS_MAX,
  ENTITY_CUSTOM_FIELD_LABEL_MAX_LENGTH,
  ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH,
  ENTITY_CUSTOM_SECTIONS_MAX,
  ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH,
  ENTITY_GALLERY_MAX,
  ENTITY_TAGS_MAX,
  normalizeEntityCustomFieldLabel,
  normalizeEntityCustomFieldValue,
  normalizeEntityCustomSectionTitle,
  type EntityCustomField,
  type EntityCustomSection,
  type EntityDetail,
  type EntityRichTextDocument,
  type EntityStatus,
  type EntitySummary,
  type EntityTag,
  type EntityUpdateInput,
} from '../../shared/contracts/entities';
import {
  relationForwardLabel,
  type RelationCreateInput,
  type RelationEdge,
  type RelationType,
  type RelationTypeCreateInput,
  type RelationTypeRemoveInput,
  type RelationTypeUpdateInput,
  type RelationUpdateInput,
} from '../../shared/contracts/relations';
import type { AssetSummary } from '../../shared/contracts/assets';
import type { WorldDetail } from '../../shared/contracts/worlds';
import type {
  EntityTypeColor,
  EntityTypeIcon,
  EntityTypeSummary,
} from '../../shared/contracts/entity-types';
import {
  validateEntityFieldValues,
  type EntityFieldValue,
} from '../../shared/entity-types/fields';
import {
  extractEntityDescriptionText,
  validateEntityDescription,
} from '../../shared/entities/description';
import { Button } from '../components/button';
import { AssetPickerDialog } from '../components/assets/asset-picker-dialog';
import { Dialog } from '../components/dialog';
import { IconButton } from '../components/icon-button';
import { Skeleton, SkeletonText } from '../components/skeleton';
import { TextField } from '../components/text-field';
import { DisclosureSection } from '../components/disclosure-section';
import {
  customFieldLabelErrorKey,
  customFieldValueErrorKey,
  EntityAttributesFields,
} from '../components/entities/entity-attributes-fields';
import { EntityAttributesView } from '../components/entities/entity-attributes-view';
import { EntityDescriptionEditor } from '../components/entities/entity-description-editor';
import {
  EntityDocumentHeader,
  type DocumentMode,
  type SaveState,
} from '../components/entities/entity-document-header';
import { EntityHistorySection } from '../components/entities/entity-history-section';
import { EntityPropertiesPanel } from '../components/entities/entity-properties-panel';
import { EntityRelationDialog } from '../components/entities/entity-relation-dialog';
import {
  EntityRelationsActions,
  EntityRelationsPanel,
} from '../components/entities/entity-relations-panel';
import { EntityResourcesSection } from '../components/entities/entity-resources-section';
import { EntityTagDialog } from '../components/entities/entity-tag-dialog';
import { RelationTypeManager } from '../components/entities/relation-type-manager';
import { useI18n } from '../i18n/provider';
import {
  PROPERTIES_WIDTH_DEFAULT,
  PROPERTIES_WIDTH_MAX,
  PROPERTIES_WIDTH_MIN,
  clampPropertiesWidth,
  type EntitySectionId,
  type EntityViewPatch,
  type EntityViewPreferences,
} from '../lib/entity-view-memory';

interface Draft {
  readonly name: string;
  readonly aliasesText: string;
  readonly summary: string;
  readonly description: EntityRichTextDocument | null;
  readonly attributes: Readonly<Record<string, EntityFieldValue>>;
  readonly status: EntityStatus;
  readonly imageAssetId: string | null;
  readonly galleryAssetIds: readonly string[];
  readonly tagIds: readonly string[];
  readonly customSections: readonly EntityCustomSection[];
  readonly customFields: readonly EntityCustomField[];
}

/** Sección propia identificada en el borrador con el prefijo `custom:`. */
type CustomSectionKey = `custom:${string}`;

type EditableSection = 'description' | 'attributes' | CustomSectionKey;

type FocusTarget =
  | 'name'
  | 'description'
  | 'attributes'
  | 'edit-trigger'
  | 'edit-description-trigger'
  | 'edit-attributes-trigger'
  | 'alert'
  | 'add-images'
  | 'add-relation'
  | 'add-custom-section'
  | 'add-custom-field'
  | 'history-toggle'
  | { readonly kind: 'custom-title'; readonly id: string }
  | { readonly kind: 'custom-edit'; readonly id: string }
  | { readonly kind: 'custom-field'; readonly id: string };

interface FocusRequest {
  readonly target: FocusTarget;
  readonly token: number;
  readonly onlyIfFocusLost: boolean;
  readonly previousActive: HTMLElement | null;
}

interface ValidationFailure {
  readonly ok: false;
  readonly errors: Readonly<Record<string, string>>;
  readonly sections: readonly EntitySectionId[];
  /** IDs de secciones propias con error, en orden de aparición. */
  readonly customSections: readonly string[];
  readonly firstTarget: FocusTarget;
}

type ValidationResult =
  { readonly ok: true; readonly input: EntityUpdateInput } | ValidationFailure;

type FlushOutcome =
  | { readonly status: 'saved'; readonly stale: boolean }
  | { readonly status: 'invalid'; readonly failure: ValidationFailure }
  | { readonly status: 'error' };

interface FlushOptions {
  readonly showState: boolean;
  readonly explicit: boolean;
  /** En desmontaje no se toca estado ni se mueve el foco. */
  readonly silent?: boolean;
}

/**
 * Resultado de importar imágenes del ordenador. «cancelled» cubre tanto la
 * cancelación del diálogo nativo (sin imágenes) como el guard de `pending`:
 * en ambos casos es un retorno silencioso sin tocar el borrador.
 */
type AssetsImportOutcome =
  | { readonly status: 'imported'; readonly imported: readonly AssetSummary[] }
  | { readonly status: 'cancelled' }
  | { readonly status: 'error' };

export interface EntityDetailPageProps {
  readonly world: WorldDetail;
  readonly entityId: string;
  readonly onBack: () => void;
  readonly onOpenEntity: (entityId: string) => void;
  /**
   * Avisa del nombre cargado para completar el destino de Inicio y alimenta
   * los metadatos de la pestaña: nombre, icono y color del tipo.
   */
  readonly onEntityLoaded?: (entity: {
    readonly id: string;
    readonly name: string;
    readonly typeIcon: EntityTypeIcon;
    readonly typeColor: EntityTypeColor;
  }) => void;
  /** Avisa del borrado para limpiar un destino «Continuar» obsoleto. */
  readonly onEntityRemoved?: (entityId: string) => void;
  /** Estado persistido del panel y las secciones, controlado desde `App`. */
  readonly entityView: EntityViewPreferences;
  /** Consumidores del estado; solo se emiten commits explícitos. */
  readonly onEntityViewChange: (patch: EntityViewPatch) => void;
  readonly onNotify: (tone: 'success' | 'error', message: string) => void;
}

function PanelIcon() {
  return (
    <svg viewBox="0 0 20 20" focusable="false" aria-hidden="true">
      <rect
        x="3"
        y="4"
        width="14"
        height="12"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path d="M12.5 4v12" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      <path d="M4 16l1-4 8.5-8.5a1.8 1.8 0 012.5 2.5L7.5 14.5 4 16z" />
      <path d="M11.5 5.5l3 3" />
    </svg>
  );
}

/**
 * Detalle de una ficha como documento vivo.
 *
 * Lectura por defecto. La cabecera (nombre, alias y resumen) tiene su propio
 * modo de edición, independiente de la edición por sección: descripción y
 * atributos se editan una a la vez, sin obligar a entrar en el modo de cabecera
 * ni viceversa. El contenido se autoguarda con una cola serializada; el panel
 * de propiedades solo edita portada, estado y etiquetas. Las secciones
 * conservan su estado de plegado en la memoria de sesión y los errores abren
 * la sección afectada antes de mover el foco.
 */
export function EntityDetailPage({
  world,
  entityId,
  onBack,
  onOpenEntity,
  onEntityLoaded,
  onEntityRemoved,
  entityView,
  onEntityViewChange,
  onNotify,
}: EntityDetailPageProps) {
  const { messages, formats } = useI18n();
  const nameId = useId();
  const propertiesTitleId = useId();

  const [entity, setEntity] = useState<EntityDetail | null>(null);
  const [types, setTypes] = useState<readonly EntityTypeSummary[]>([]);
  const [tags, setTags] = useState<readonly EntityTag[]>([]);
  const [assets, setAssets] = useState<readonly AssetSummary[]>([]);
  const [candidates, setCandidates] = useState<readonly EntitySummary[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [mode, setMode] = useState<DocumentMode>('read');
  const [editingSection, setEditingSection] = useState<EditableSection | null>(
    null,
  );
  /** Plegado local de las secciones propias; no forma parte de la memoria. */
  const [customOpen, setCustomOpen] = useState<
    Readonly<Record<string, boolean>>
  >({});
  const [customDeleteId, setCustomDeleteId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [alertKind, setAlertKind] = useState<'invalid' | 'save' | null>(null);
  const [pending, setPending] = useState(false);
  const [favoritePending, setFavoritePending] = useState(false);
  const [duplicatePending, setDuplicatePending] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [coverImportError, setCoverImportError] = useState<string | null>(null);
  const [tagOpen, setTagOpen] = useState(false);
  const [tagKey, setTagKey] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [relationTypes, setRelationTypes] = useState<readonly RelationType[]>(
    [],
  );
  const [relationTypesState, setRelationTypesState] = useState<
    'loading' | 'ready' | 'error'
  >('loading');
  const [relations, setRelations] = useState<readonly RelationEdge[]>([]);
  const [relationState, setRelationState] = useState<
    'loading' | 'ready' | 'error'
  >('loading');
  const [relationPending, setRelationPending] = useState(false);
  const [relationDialog, setRelationDialog] = useState<{
    readonly mode: 'create' | 'edit';
    readonly relation: RelationEdge | null;
  } | null>(null);
  const [relationTypesOpen, setRelationTypesOpen] = useState(false);
  const [relationReloadToken, setRelationReloadToken] = useState(0);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [dragWidth, setDragWidth] = useState<number | null>(null);

  const draftRef = useRef<Draft | null>(null);
  const typeRef = useRef<EntityTypeSummary | null>(null);
  const modeRef = useRef<DocumentMode>('read');
  const editingSectionRef = useRef<EditableSection | null>(null);
  const skipAutosave = useRef(false);
  const requestRef = useRef(0);
  const relationRequestRef = useRef(0);
  const revisionRef = useRef(0);
  const focusTokenRef = useRef(0);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const flushRef = useRef<(options: FlushOptions) => Promise<FlushOutcome>>(
    async () => ({ status: 'error' }),
  );
  const mountedRef = useRef(true);
  const dragRef = useRef<{
    readonly startX: number;
    readonly startWidth: number;
    readonly pointerId: number;
  } | null>(null);

  const type = types.find((entry) => entry.id === entity?.typeId) ?? null;
  const propertiesOpen = entityView.propertiesOpen;
  const propertiesWidth = dragWidth ?? entityView.propertiesWidth;

  useEffect(() => {
    typeRef.current = type;
  }, [type]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    editingSectionRef.current = editingSection;
  }, [editingSection]);

  useEffect(() => {
    if (entity !== null) {
      onEntityLoaded?.({
        id: entity.id,
        name: entity.name,
        typeIcon: entity.typeIcon,
        typeColor: entity.typeColor,
      });
    }
  }, [entity, onEntityLoaded]);

  const commitMemory = useCallback(
    (patch: EntityViewPatch) => {
      onEntityViewChange(patch);
    },
    [onEntityViewChange],
  );

  const ensureSectionOpen = useCallback(
    (section: EntitySectionId) => {
      commitMemory({ sections: { [section]: true } });
    },
    [commitMemory],
  );

  const requestFocus = useCallback(
    (
      target: FocusTarget,
      options: {
        readonly onlyIfFocusLost?: boolean;
        readonly previousActive?: HTMLElement | null;
      } = {},
    ) => {
      focusTokenRef.current += 1;
      setFocusRequest({
        target,
        token: focusTokenRef.current,
        onlyIfFocusLost: options.onlyIfFocusLost ?? false,
        previousActive: options.previousActive ?? null,
      });
    },
    [],
  );

  useEffect(() => {
    if (focusRequest === null) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      if (focusRequest.onlyIfFocusLost) {
        const previous = focusRequest.previousActive;
        const lost =
          previous === null ||
          previous === document.body ||
          !document.contains(previous) ||
          document.activeElement === document.body;

        if (!lost) {
          setFocusRequest(null);
          return;
        }
      }

      let element: HTMLElement | null = null;
      const target = focusRequest.target;

      if (typeof target === 'object') {
        switch (target.kind) {
          case 'custom-title':
            element = document.getElementById(
              `wc-entity-custom-title-${target.id}`,
            );
            break;
          case 'custom-edit':
            element = document.getElementById(
              `wc-entity-custom-edit-${target.id}`,
            );
            break;
          case 'custom-field':
            element = document.getElementById(
              `wc-custom-field-label-${target.id}`,
            );
            break;
        }
      } else {
        switch (target) {
          case 'name':
            element = document.getElementById(nameId);
            break;
          case 'description':
            element = document.querySelector<HTMLElement>(
              '[data-section="description"] .wc-editor__content',
            );
            break;
          case 'attributes': {
            const invalid = document.querySelector<HTMLElement>(
              '[data-section="attributes"] [aria-invalid="true"]',
            );
            const controls = document.querySelectorAll<HTMLElement>(
              '[data-section="attributes"] .wc-form-grid input, [data-section="attributes"] .wc-form-grid select, [data-section="attributes"] .wc-form-grid textarea',
            );
            element =
              invalid ??
              [...controls].find(
                (control) =>
                  !(control as HTMLInputElement | HTMLSelectElement).disabled,
              ) ??
              null;
            break;
          }
          case 'edit-trigger':
            element = document.getElementById('wc-entity-edit-trigger');
            break;
          case 'edit-description-trigger':
            element = document.getElementById(
              'wc-entity-edit-description-trigger',
            );
            break;
          case 'edit-attributes-trigger':
            element = document.getElementById(
              'wc-entity-edit-attributes-trigger',
            );
            break;
          case 'alert':
            element = document.getElementById('wc-entity-save-alert');
            break;
          case 'add-images':
            element = document.getElementById('wc-entity-add-images');
            break;
          case 'add-relation':
            element = document.getElementById('wc-entity-add-relation');
            break;
          case 'add-custom-section':
            element = document.getElementById('wc-entity-add-custom-section');
            break;
          case 'add-custom-field':
            element = document.getElementById('wc-entity-add-custom-field');
            break;
          case 'history-toggle':
            element = document.querySelector<HTMLElement>(
              '[data-section="history"] .wc-disclosure__toggle',
            );
            break;
        }
      }

      if (element !== null) {
        element.focus();

        if (element instanceof HTMLInputElement) {
          if (focusRequest.target === 'name') {
            const end = element.value.length;
            element.setSelectionRange(end, end);
          } else if (
            typeof focusRequest.target === 'object' &&
            (focusRequest.target.kind === 'custom-title' ||
              focusRequest.target.kind === 'custom-field')
          ) {
            element.select();
          }
        }
      }

      setFocusRequest(null);
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [focusRequest, nameId]);

  const validateDraft = useCallback((): ValidationResult => {
    const current = draftRef.current;
    const currentType = typeRef.current;

    if (current === null || currentType === null) {
      return {
        ok: false,
        errors: {},
        sections: [],
        customSections: [],
        firstTarget: 'alert',
      };
    }

    const nextErrors: Record<string, string> = {};
    const affected = new Set<EntitySectionId>();
    const affectedCustom = new Set<string>();
    let firstTarget: FocusTarget | null = null;

    if (current.name.trim().length === 0) {
      nextErrors.name = messages.components.form.requiredField;
      firstTarget = 'name';
    }

    const values = validateEntityFieldValues(
      currentType.fields,
      current.attributes,
    );

    if (!values.ok) {
      for (const error of values.errors) {
        nextErrors[error.fieldKey] =
          messages.entities.attributes.errors[error.code];
      }

      affected.add('attributes');

      if (firstTarget === null) {
        firstTarget = 'attributes';
      }
    }

    const description = validateEntityDescription(current.description);

    if (!description.ok) {
      nextErrors.description = messages.entities.detail.invalid;
      affected.add('description');
      firstTarget ??= 'description';
    }

    const customSections: EntityCustomSection[] = [];

    for (const section of current.customSections) {
      const title = normalizeEntityCustomSectionTitle(section.title);
      const document = validateEntityDescription(section.document);
      let sectionValid = true;

      if (title.length === 0) {
        nextErrors[customTitleErrorKey(section.id)] =
          messages.entities.detail.customSectionTitleRequired;
        sectionValid = false;
      } else if (title.length > ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH) {
        nextErrors[customTitleErrorKey(section.id)] =
          messages.entities.detail.customSectionTitleTooLong(
            ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH,
          );
        sectionValid = false;
      }

      if (!document.ok) {
        nextErrors[customDocumentErrorKey(section.id)] =
          messages.entities.detail.invalid;
        sectionValid = false;
      }

      if (!sectionValid) {
        affectedCustom.add(section.id);
        firstTarget ??= { kind: 'custom-title', id: section.id };
      }

      customSections.push({
        id: section.id,
        title,
        // El contrato exige documento no nulo; vacío se guarda como raíz.
        document: document.ok
          ? (document.document ?? { type: 'doc' })
          : section.document,
      });
    }

    const customFields: EntityCustomField[] = [];

    for (const field of current.customFields) {
      const label = normalizeEntityCustomFieldLabel(field.label);
      const value = normalizeEntityCustomFieldValue(field.value);
      let fieldValid = true;

      if (label.length === 0) {
        nextErrors[customFieldLabelErrorKey(field.id)] =
          messages.entities.detail.customFieldLabelRequired;
        fieldValid = false;
      } else if (label.length > ENTITY_CUSTOM_FIELD_LABEL_MAX_LENGTH) {
        nextErrors[customFieldLabelErrorKey(field.id)] =
          messages.entities.detail.customFieldLabelTooLong(
            ENTITY_CUSTOM_FIELD_LABEL_MAX_LENGTH,
          );
        fieldValid = false;
      }

      if (value.length > ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH) {
        nextErrors[customFieldValueErrorKey(field.id)] =
          messages.entities.detail.customFieldValueTooLong(
            ENTITY_CUSTOM_FIELD_VALUE_MAX_LENGTH,
          );
        fieldValid = false;
      }

      if (!fieldValid) {
        affected.add('attributes');
        firstTarget ??= 'attributes';
      }

      customFields.push({ id: field.id, label, value });
    }

    // `applyValidationFailure` prioriza la sección de atributos: el foco debe
    // apuntar al mismo sitio para no quedar en una sección que no se edita.
    if (affected.has('attributes') && firstTarget !== 'name') {
      firstTarget = 'attributes';
    }

    if (Object.keys(nextErrors).length > 0 || !values.ok || !description.ok) {
      return {
        ok: false,
        errors: nextErrors,
        sections: [...affected],
        customSections: [...affectedCustom],
        firstTarget: firstTarget ?? 'alert',
      };
    }

    const aliases = current.aliasesText
      .split(',')
      .map((alias) => alias.trim())
      .filter((alias) => alias.length > 0)
      .slice(0, ENTITY_ALIASES_MAX)
      .map((alias) => alias.slice(0, ENTITY_ALIAS_MAX_LENGTH));

    return {
      ok: true,
      input: {
        worldId: world.id,
        id: entityId,
        name: current.name,
        aliases,
        summary:
          current.summary.trim().length === 0 ? null : current.summary.trim(),
        description: description.document,
        attributes: values.values,
        imageAssetId: current.imageAssetId,
        galleryAssetIds: current.galleryAssetIds,
        tagIds: current.tagIds,
        status: current.status,
        customSections,
        customFields,
      },
    };
  }, [entityId, messages, world.id]);

  const applyValidationFailure = useCallback(
    (failure: ValidationFailure, explicit: boolean) => {
      const previousActive =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;

      setErrors(failure.errors);
      setAlertKind('invalid');
      setSaveState('dirty');

      // El modo de cabecera solo se fuerza ante un error de nombre; un error
      // de sección entra en edición de esa sección sin tocar la cabecera. Si
      // solo falla el nombre, la sección en edición (si la hay) se conserva.
      if (failure.errors.name !== undefined) {
        setMode('edit');
        modeRef.current = 'edit';
      }

      if (failure.sections.includes('attributes')) {
        setEditingSection('attributes');
        editingSectionRef.current = 'attributes';
      } else if (failure.sections.includes('description')) {
        setEditingSection('description');
        editingSectionRef.current = 'description';
      } else if (failure.customSections.length > 0) {
        const key = customSectionKey(failure.customSections[0] ?? '');

        setEditingSection(key);
        editingSectionRef.current = key;
      }

      for (const section of failure.sections) {
        ensureSectionOpen(section);
      }

      if (failure.customSections.length > 0) {
        setCustomOpen((current) => {
          const next = { ...current };

          for (const id of failure.customSections) {
            next[id] = true;
          }

          return next;
        });
      }

      requestFocus(failure.firstTarget, {
        onlyIfFocusLost: !explicit,
        previousActive,
      });
    },
    [ensureSectionOpen, requestFocus],
  );

  const flush = useCallback(
    async (options: FlushOptions): Promise<FlushOutcome> => {
      const validation = validateDraft();

      if (!validation.ok) {
        if (!options.silent && mountedRef.current) {
          applyValidationFailure(validation, options.explicit);
        }

        return { status: 'invalid', failure: validation };
      }

      const revision = revisionRef.current;
      const input = validation.input;

      if (mountedRef.current && !options.silent) {
        setErrors({});
        setAlertKind((current) => (current === 'invalid' ? null : current));
      }

      const run = async (): Promise<'saved' | 'error'> => {
        if (options.showState && mountedRef.current && !options.silent) {
          setSaveState('saving');
        }

        const result = await window.worldCraft.entities.update(input);

        if (!result.ok || result.data === null) {
          if (mountedRef.current && !options.silent) {
            setSaveState('error');
            setAlertKind('save');

            if (options.explicit) {
              requestFocus('alert');
            }
          }

          return 'error';
        }

        if (mountedRef.current && !options.silent) {
          setEntity(result.data);
          const stale = revisionRef.current !== revision;
          setSaveState(stale ? 'dirty' : 'saved');

          if (!stale) {
            setAlertKind(null);
          }
        }

        return 'saved';
      };

      const queued = saveQueueRef.current.then(run, run);
      saveQueueRef.current = queued.then(
        () => undefined,
        () => undefined,
      );
      const status = await queued;

      return status === 'saved'
        ? { status: 'saved', stale: revisionRef.current !== revision }
        : { status: 'error' };
    },
    [applyValidationFailure, requestFocus, validateDraft],
  );

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      document.body.classList.remove('wc-is-resizing');
      void flushRef.current({
        showState: false,
        explicit: false,
        silent: true,
      });
    };
  }, []);

  useEffect(() => {
    requestRef.current += 1;
    const request = requestRef.current;
    relationRequestRef.current += 1;

    void Promise.all([
      window.worldCraft.entities.get({ worldId: world.id, id: entityId }),
      window.worldCraft.entityTypes.list(world.id),
      window.worldCraft.tags.list(world.id),
      window.worldCraft.assets.list(world.id),
      window.worldCraft.entities.list({ worldId: world.id }),
      window.worldCraft.relationTypes.list(world.id),
      window.worldCraft.relations.list({
        worldId: world.id,
        filter: { entityId },
      }),
    ]).then(
      ([
        detail,
        typeList,
        tagList,
        assetList,
        entityList,
        relationTypeList,
        relationList,
      ]) => {
        if (request !== requestRef.current) {
          return;
        }

        if (detail.ok && detail.data !== null) {
          setEntity(detail.data);
          setDraft(toDraft(detail.data));
          skipAutosave.current = true;
          setSaveState('saved');
          setErrors({});
          setAlertKind(null);
          setMode('read');
          modeRef.current = 'read';
          setEditingSection(null);
          editingSectionRef.current = null;
          setCustomOpen({});
          setCustomDeleteId(null);
          setState('ready');
        } else {
          setState('error');
        }

        if (typeList.ok) setTypes(typeList.data);
        if (tagList.ok) setTags(tagList.data);
        if (assetList.ok) setAssets(assetList.data);
        if (entityList.ok) {
          setCandidates(
            entityList.data.filter((candidate) => candidate.id !== entityId),
          );
        }
        if (relationTypeList.ok) {
          setRelationTypes(relationTypeList.data);
          setRelationTypesState('ready');
        } else {
          setRelationTypesState('error');
        }
        if (relationList.ok) {
          setRelations(relationList.data);
          setRelationState('ready');
        } else {
          setRelationState('error');
        }
      },
    );
  }, [entityId, reloadToken, world.id]);

  // Reintento aislado de relaciones y tipos de relación: no vuelve a pedir la
  // ficha ni reemplaza el borrador, de modo que un fallo de carga de relaciones
  // no descarta cambios sin guardar. El valor inicial 0 ya lo cubre la carga
  // principal.
  useEffect(() => {
    if (relationReloadToken === 0) {
      return;
    }

    relationRequestRef.current += 1;
    const request = relationRequestRef.current;

    void Promise.all([
      window.worldCraft.relationTypes.list(world.id),
      window.worldCraft.relations.list({
        worldId: world.id,
        filter: { entityId },
      }),
    ]).then(([relationTypeList, relationList]) => {
      if (request !== relationRequestRef.current) {
        return;
      }

      if (relationTypeList.ok) {
        setRelationTypes(relationTypeList.data);
        setRelationTypesState('ready');
      } else {
        setRelationTypesState('error');
      }

      if (relationList.ok) {
        setRelations(relationList.data);
        setRelationState('ready');
      } else {
        setRelationState('error');
      }
    });
  }, [entityId, relationReloadToken, world.id]);

  useEffect(() => {
    draftRef.current = draft;

    if (draft === null) {
      return;
    }

    revisionRef.current += 1;

    if (skipAutosave.current) {
      skipAutosave.current = false;
      return;
    }

    setSaveState('dirty');
    const timer = window.setTimeout(() => {
      void flushRef.current({ showState: true, explicit: false });
    }, 700);

    return () => {
      window.clearTimeout(timer);
    };
  }, [draft]);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        (event.key !== 's' && event.key !== 'S')
      ) {
        return;
      }

      // Siempre se evita el diálogo de «guardar página» de Electron.
      event.preventDefault();

      if (modeRef.current !== 'edit' && editingSectionRef.current === null) {
        return;
      }

      if (document.querySelector('dialog[open]') !== null) {
        return;
      }

      void (async () => {
        const sectionAtSave = editingSectionRef.current;
        const outcome = await flushRef.current({
          showState: true,
          explicit: true,
        });

        if (
          outcome.status === 'saved' &&
          editingSectionRef.current === sectionAtSave
        ) {
          setEditingSection(null);
          editingSectionRef.current = null;
        }
      })();
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Edición de cabecera: no hace editables descripción ni atributos.
  const enterEdit = useCallback(() => {
    setMode('edit');
    modeRef.current = 'edit';
    requestFocus('name');
  }, [requestFocus]);

  // Edición de una sección: no toca el modo de cabecera y sustituye a la
  // otra sección si estaba en edición.
  const enterSectionEdit = useCallback(
    (section: EditableSection) => {
      if (section === 'description' || section === 'attributes') {
        ensureSectionOpen(section);
        requestFocus(section);
      } else {
        const id = customSectionId(section);

        setCustomOpen((current) => ({ ...current, [id]: true }));
        requestFocus({ kind: 'custom-title', id });
      }

      setEditingSection(section);
      editingSectionRef.current = section;
    },
    [ensureSectionOpen, requestFocus],
  );

  const flushExplicitUntilSettled = async (): Promise<FlushOutcome> => {
    let outcome = await flush({ showState: true, explicit: true });
    let guard = 0;

    while (outcome.status === 'saved' && outcome.stale && guard < 5) {
      outcome = await flush({ showState: true, explicit: true });
      guard += 1;
    }

    return outcome;
  };

  const handleDone = async (): Promise<void> => {
    const outcome = await flushExplicitUntilSettled();

    if (outcome.status === 'saved') {
      setMode('read');
      modeRef.current = 'read';
      setEditingSection(null);
      editingSectionRef.current = null;
      requestFocus('edit-trigger');
    }
  };

  const handleSectionDone = async (section: EditableSection): Promise<void> => {
    const outcome = await flushExplicitUntilSettled();

    if (outcome.status === 'saved' && editingSectionRef.current === section) {
      setEditingSection(null);
      editingSectionRef.current = null;

      if (section === 'description') {
        requestFocus('edit-description-trigger');
      } else if (section === 'attributes') {
        requestFocus('edit-attributes-trigger');
      } else {
        requestFocus({ kind: 'custom-edit', id: customSectionId(section) });
      }
    }
  };

  const handleSaveNow = async (): Promise<void> => {
    const sectionAtSave = editingSectionRef.current;
    const outcome = await flush({ showState: true, explicit: true });

    if (
      outcome.status === 'saved' &&
      editingSectionRef.current === sectionAtSave
    ) {
      setEditingSection(null);
      editingSectionRef.current = null;
    }
  };

  /**
   * Crea una sección propia vacía: ID opaco, título por defecto, sección
   * abierta y foco en el título para escribir encima. El autoguardado existente
   * persiste el cambio en el siguiente ciclo.
   */
  const addCustomSection = (): void => {
    const current = draftRef.current;

    if (
      current === null ||
      current.customSections.length >= ENTITY_CUSTOM_SECTIONS_MAX
    ) {
      return;
    }

    const section: EntityCustomSection = {
      id: createCustomSectionId(),
      title: messages.entities.detail.customSectionDefaultTitle,
      document: { type: 'doc' },
    };
    const key = customSectionKey(section.id);

    setDraft((entry) =>
      entry === null
        ? entry
        : { ...entry, customSections: [...entry.customSections, section] },
    );
    setCustomOpen((open) => ({ ...open, [section.id]: true }));
    setEditingSection(key);
    editingSectionRef.current = key;
    requestFocus({ kind: 'custom-title', id: section.id });
  };

  /** Elimina la sección confirmada solo del borrador; el autoguardado la persiste. */
  const confirmCustomSectionDelete = (): void => {
    const id = customDeleteId;

    if (id === null) {
      return;
    }

    setDraft((current) =>
      current === null
        ? current
        : {
            ...current,
            customSections: current.customSections.filter(
              (section) => section.id !== id,
            ),
          },
    );
    setCustomOpen((current) => {
      const next = { ...current };

      delete next[id];

      return next;
    });
    setCustomDeleteId(null);

    const key = customSectionKey(id);

    if (editingSectionRef.current === key) {
      setEditingSection(null);
      editingSectionRef.current = null;
      requestFocus('add-custom-section');
    }
  };

  /**
   * Añade un campo propio vacío: ID opaco y foco en su etiqueta para escribir
   * encima. El autoguardado existente persiste el cambio en el siguiente ciclo.
   */
  const addCustomField = (): void => {
    const current = draftRef.current;

    if (
      current === null ||
      current.customFields.length >= ENTITY_CUSTOM_FIELDS_MAX
    ) {
      return;
    }

    const field: EntityCustomField = {
      id: createCustomFieldId(),
      label: '',
      value: '',
    };

    setDraft((entry) =>
      entry === null
        ? entry
        : { ...entry, customFields: [...entry.customFields, field] },
    );
    requestFocus({ kind: 'custom-field', id: field.id });
  };

  /** Cambia la etiqueta de un campo propio sin mutar el resto del borrador. */
  const changeCustomFieldLabel = (id: string, label: string): void => {
    setDraft((current) => {
      if (current === null) {
        return current;
      }

      const existing = current.customFields.find((field) => field.id === id);

      if (existing === undefined || existing.label === label) {
        return current;
      }

      return {
        ...current,
        customFields: current.customFields.map((field) =>
          field.id === id ? { ...field, label } : field,
        ),
      };
    });
  };

  /** Cambia el valor de un campo propio sin mutar el resto del borrador. */
  const changeCustomFieldValue = (id: string, value: string): void => {
    setDraft((current) => {
      if (current === null) {
        return current;
      }

      const existing = current.customFields.find((field) => field.id === id);

      if (existing === undefined || existing.value === value) {
        return current;
      }

      return {
        ...current,
        customFields: current.customFields.map((field) =>
          field.id === id ? { ...field, value } : field,
        ),
      };
    });
  };

  /** Elimina un campo propio del borrador; el autoguardado lo persiste. */
  const removeCustomField = (id: string): void => {
    setDraft((current) => {
      if (current === null) {
        return current;
      }

      const customFields = current.customFields.filter(
        (field) => field.id !== id,
      );

      return customFields.length === current.customFields.length
        ? current
        : { ...current, customFields };
    });
    // La fila enfocada desaparece: el foco vuelve a un control estable.
    requestFocus('add-custom-field');
  };

  /** El historial guarda una versión manual solo con la ficha ya persistida. */
  const ensureSavedBeforeHistory = useCallback(async (): Promise<boolean> => {
    const outcome = await flush({ showState: true, explicit: true });

    return outcome.status === 'saved';
  }, [flush]);

  const toggleFavorite = async (): Promise<void> => {
    if (entity === null || favoritePending) {
      return;
    }

    setFavoritePending(true);
    const result = await window.worldCraft.entities.setFavorite({
      worldId: world.id,
      id: entity.id,
      favorite: !entity.isFavorite,
    });
    setFavoritePending(false);

    if (!result.ok || result.data === null) {
      onNotify('error', messages.entities.notices.failed);
      return;
    }

    setEntity(result.data);
    onNotify(
      'success',
      entity.isFavorite
        ? messages.entities.notices.unfavorite(entity.name)
        : messages.entities.notices.favorite(entity.name),
    );
  };

  const duplicateEntity = async (): Promise<void> => {
    if (duplicatePending) {
      return;
    }

    setDuplicatePending(true);

    try {
      const result = await window.worldCraft.entities.duplicate({
        worldId: world.id,
        id: entityId,
      });

      if (!result.ok) {
        onNotify('error', messages.entities.notices.failed);
        return;
      }

      if (result.data === null) {
        onNotify('error', messages.entities.notices.notFound);
        return;
      }

      onNotify(
        'success',
        messages.entities.notices.duplicated(result.data.name),
      );
      onOpenEntity(result.data.id);
    } catch {
      onNotify('error', messages.entities.notices.failed);
    } finally {
      setDuplicatePending(false);
    }
  };

  /**
   * Importación compartida de galería y portada: un único `assets.import`,
   * guard `pending` siempre reseteado (también ante excepción) y prepend
   * desduplicado por id a la lista única `assets`. No anuncia errores: cada
   * llamador decide cómo avisar según su superficie.
   */
  const importAssets = async (): Promise<AssetsImportOutcome> => {
    if (pending) {
      return { status: 'cancelled' };
    }

    setPending(true);

    try {
      const result = await window.worldCraft.assets.import({
        worldId: world.id,
      });

      if (!result.ok) {
        return { status: 'error' };
      }

      if (result.data.imported.length === 0) {
        return { status: 'cancelled' };
      }

      const imported = result.data.imported;

      setAssets((current) => {
        const known = new Set(current.map((asset) => asset.id));
        const fresh = imported.filter((asset) => !known.has(asset.id));

        return fresh.length === 0 ? current : [...fresh, ...current];
      });

      return { status: 'imported', imported };
    } catch {
      return { status: 'error' };
    } finally {
      setPending(false);
    }
  };

  const importImages = async (): Promise<void> => {
    if (pending) {
      return;
    }

    ensureSectionOpen('resources');
    const outcome = await importAssets();

    if (outcome.status === 'error') {
      onNotify('error', messages.entities.detail.imageError);
      return;
    }

    if (outcome.status !== 'imported') {
      return;
    }

    const imported = outcome.imported;

    setDraft((current) => {
      if (current === null) {
        return current;
      }

      const ids = [
        ...current.galleryAssetIds,
        ...imported.map((asset) => asset.id),
      ].slice(0, ENTITY_GALLERY_MAX);

      return { ...current, galleryAssetIds: ids };
    });
  };

  const removeImage = (assetId: string): void => {
    setDraft((current) => {
      if (current === null) {
        return current;
      }

      return {
        ...current,
        imageAssetId:
          current.imageAssetId === assetId ? null : current.imageAssetId,
        galleryAssetIds: current.galleryAssetIds.filter(
          (entry) => entry !== assetId,
        ),
      };
    });
  };

  const setMainImage = (assetId: string): void => {
    setDraft((current) =>
      current === null
        ? current
        : {
            ...current,
            imageAssetId: assetId,
            galleryAssetIds: current.galleryAssetIds.includes(assetId)
              ? current.galleryAssetIds
              : [...current.galleryAssetIds, assetId].slice(
                  0,
                  ENTITY_GALLERY_MAX,
                ),
          },
    );
  };

  /**
   * Importación desde el selector de portada: la primera imagen nueva pasa a
   * ser la portada y el selector se cierra. La cancelación es silenciosa y el
   * error se anuncia dentro del selector; en ambos casos la portada actual
   * queda intacta y el selector abierto.
   */
  const importCoverImage = async (): Promise<void> => {
    if (pending) {
      return;
    }

    setCoverImportError(null);
    const outcome = await importAssets();

    if (outcome.status === 'error') {
      setCoverImportError(messages.components.assetPicker.importError);
      return;
    }

    if (outcome.status !== 'imported') {
      return;
    }

    const first = outcome.imported[0];

    if (first === undefined) {
      return;
    }

    setMainImage(first.id);
    setCoverPickerOpen(false);
  };

  const createTag = async (input: {
    readonly worldId: string;
    readonly name: string;
    readonly color: EntityTag['color'];
  }): Promise<EntityTag | null> => {
    setPending(true);
    const result = await window.worldCraft.tags.create(input);
    setPending(false);

    if (!result.ok) {
      return null;
    }

    setTags((current) =>
      current.some((entry) => entry.id === result.data.id)
        ? current
        : [...current, result.data],
    );
    setDraft((current) =>
      current === null || current.tagIds.includes(result.data.id)
        ? current
        : { ...current, tagIds: [...current.tagIds, result.data.id] },
    );
    onNotify('success', messages.entities.tags.created(result.data.name));
    setTagOpen(false);
    return result.data;
  };

  const submitRelation = async (
    input: RelationCreateInput | RelationUpdateInput,
  ): Promise<boolean> => {
    if (relationPending) {
      return false;
    }

    setRelationPending(true);

    if ('id' in input) {
      const result = await window.worldCraft.relations.update(input);
      setRelationPending(false);

      if (!result.ok || result.data === null) {
        onNotify('error', messages.entities.relations.error);
        return false;
      }

      const updated = result.data;

      setRelations((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      setRelationDialog(null);
      onNotify('success', messages.entities.relations.updated);
      return true;
    }

    const result = await window.worldCraft.relations.create(input);
    setRelationPending(false);

    if (!result.ok) {
      onNotify('error', messages.entities.relations.error);
      return false;
    }

    setRelations((current) => [result.data, ...current]);
    setRelationDialog(null);
    requestFocus('add-relation');
    onNotify(
      'success',
      messages.entities.relations.created(
        relationForwardLabel(result.data),
        result.data.target.name,
      ),
    );
    return true;
  };

  const removeRelation = async (relation: RelationEdge): Promise<boolean> => {
    if (relationPending) {
      return false;
    }

    setRelationPending(true);
    const result = await window.worldCraft.relations.remove({
      worldId: world.id,
      id: relation.id,
    });
    setRelationPending(false);

    if (!result.ok || !result.data.deleted) {
      onNotify('error', messages.entities.relations.deleteError);
      return false;
    }

    setRelations((current) =>
      current.filter((entry) => entry.id !== relation.id),
    );
    onNotify('success', messages.entities.relations.removed);
    return true;
  };

  const createRelationType = async (
    input: RelationTypeCreateInput,
  ): Promise<RelationType | null> => {
    if (relationPending) {
      return null;
    }

    setRelationPending(true);
    const result = await window.worldCraft.relationTypes.create(input);
    setRelationPending(false);

    if (!result.ok) {
      return null;
    }

    setRelationTypes((current) => [...current, result.data]);
    onNotify(
      'success',
      messages.entities.relations.types.created(result.data.name),
    );
    return result.data;
  };

  const updateRelationType = async (
    input: RelationTypeUpdateInput,
  ): Promise<RelationType | null> => {
    if (relationPending) {
      return null;
    }

    setRelationPending(true);
    const result = await window.worldCraft.relationTypes.update(input);
    setRelationPending(false);

    if (!result.ok || result.data === null) {
      return null;
    }

    const updated = result.data;

    setRelationTypes((current) =>
      current.map((entry) => (entry.id === updated.id ? updated : entry)),
    );
    setRelations((current) =>
      current.map((entry) =>
        entry.typeId === updated.id
          ? {
              ...entry,
              typeName: updated.name,
              typeInverseName: updated.inverseName,
              typeColor: updated.color,
            }
          : entry,
      ),
    );
    onNotify(
      'success',
      messages.entities.relations.types.updated(updated.name),
    );
    return updated;
  };

  const removeRelationType = async (
    input: RelationTypeRemoveInput,
  ): Promise<boolean> => {
    if (relationPending) {
      return false;
    }

    setRelationPending(true);
    const result = await window.worldCraft.relationTypes.remove(input);
    setRelationPending(false);

    if (!result.ok || !result.data.deleted) {
      return false;
    }

    const removedName =
      relationTypes.find((entry) => entry.id === input.id)?.name ?? '';

    setRelationTypes((current) =>
      current.filter((entry) => entry.id !== input.id),
    );
    onNotify('success', messages.entities.relations.types.removed(removedName));
    return true;
  };

  const deleteEntity = async (): Promise<void> => {
    if (pending) {
      return;
    }

    setPending(true);
    const result = await window.worldCraft.entities.remove({
      worldId: world.id,
      id: entityId,
    });
    setPending(false);

    if (!result.ok || !result.data.deleted) {
      onNotify('error', messages.entities.notices.notFound);
      return;
    }

    setDeleteOpen(false);
    onEntityRemoved?.(entityId);
    onNotify('success', messages.entities.notices.removed(entity?.name ?? ''));
    onBack();
  };

  const commitWidth = (value: number): void => {
    const width = clampPropertiesWidth(value);
    setDragWidth(null);
    commitMemory({ propertiesWidth: width });
  };

  const handleResizerKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && dragRef.current !== null) {
      event.preventDefault();
      dragRef.current = null;
      setDragWidth(null);
      document.body.classList.remove('wc-is-resizing');
      return;
    }

    let next: number | null = null;

    if (event.key === 'ArrowLeft') {
      next = propertiesWidth - 16;
    } else if (event.key === 'ArrowRight') {
      next = propertiesWidth + 16;
    } else if (event.key === 'Home') {
      next = PROPERTIES_WIDTH_MIN;
    } else if (event.key === 'End') {
      next = PROPERTIES_WIDTH_MAX;
    }

    if (next === null) {
      return;
    }

    event.preventDefault();
    commitWidth(next);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
      return;
    }

    // El foco explícito permite que Escape cancele el arrastre también cuando
    // se empieza con el ratón; `preventDefault` evita que el navegador lo
    // coloque después de iniciar la captura.
    event.currentTarget.focus();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startWidth: propertiesWidth,
      pointerId: event.pointerId,
    };
    setDragWidth(propertiesWidth);
    document.body.classList.add('wc-is-resizing');
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;

    if (drag === null) {
      return;
    }

    setDragWidth(
      clampPropertiesWidth(drag.startWidth + event.clientX - drag.startX),
    );
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;

    if (drag === null) {
      return;
    }

    dragRef.current = null;

    if (event.currentTarget.hasPointerCapture(drag.pointerId)) {
      event.currentTarget.releasePointerCapture(drag.pointerId);
    }

    document.body.classList.remove('wc-is-resizing');
    commitWidth(drag.startWidth + event.clientX - drag.startX);
  };

  const handlePointerCancel = (): void => {
    dragRef.current = null;
    setDragWidth(null);
    document.body.classList.remove('wc-is-resizing');
  };

  if (state === 'loading') {
    return (
      <div className="wc-page wc-page--entity">
        <div className="wc-page__header wc-entity-pagebar" />
        <div className="wc-entity-doc wc-entity-doc--loading" aria-busy="true">
          <div className="wc-entity-doc__main">
            <p className="wc-visually-hidden" role="status">
              {messages.entities.detail.loading}
            </p>
            <div className="wc-document-header wc-document-header--skeleton">
              <Skeleton width="8rem" height="1.25rem" />
              <Skeleton width="70%" height="2.25rem" />
              <SkeletonText lines={3} />
              <Skeleton width="40%" height="1rem" />
            </div>
            <div className="wc-disclosure wc-disclosure--skeleton">
              <Skeleton width="30%" height="1.5rem" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (state === 'error' || entity === null || draft === null || type === null) {
    return (
      <div className="wc-page wc-page--entity">
        <div className="wc-page__header wc-entity-pagebar" />
        <section
          className="wc-alert wc-alert--inline"
          role="alert"
          tabIndex={-1}
        >
          <h2 className="wc-alert__title">
            {messages.entities.detail.errorTitle}
          </h2>
          <p>{messages.entities.detail.errorDescription}</p>
          <div className="wc-alert__actions">
            <Button
              variant="secondary"
              onClick={() => {
                setState('loading');
                setReloadToken((current) => current + 1);
              }}
            >
              {messages.entities.detail.retry}
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const assignedTags = draft.tagIds
    .map((tagId) => tags.find((tag) => tag.id === tagId))
    .filter((tag): tag is EntityTag => tag !== undefined);
  const availableTags = tags.filter((tag) => !draft.tagIds.includes(tag.id));
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));
  const gallery = draft.galleryAssetIds
    .map((assetId) => assetMap.get(assetId))
    .filter((asset): asset is AssetSummary => asset !== undefined);
  const mainAsset =
    draft.imageAssetId === null
      ? null
      : (assetMap.get(draft.imageAssetId) ?? null);
  const descriptionText =
    draft.description === null
      ? ''
      : extractEntityDescriptionText(draft.description);
  const descriptionEmpty = descriptionText.trim().length === 0;
  const descriptionWords = descriptionEmpty
    ? 0
    : descriptionText.trim().split(/\s+/).length;
  const tagsLimitReached = draft.tagIds.length >= ENTITY_TAGS_MAX;
  const fields = type.fields;
  const propertiesWidthLabel = messages.entities.detail.propertiesWidth(
    formats.formatNumber(propertiesWidth),
  );
  const deletingCustomSection =
    customDeleteId === null
      ? null
      : (draft.customSections.find(
          (section) => section.id === customDeleteId,
        ) ?? null);

  return (
    <div className="wc-page wc-page--entity" data-mode={mode}>
      <div className="wc-page__header wc-entity-pagebar">
        <IconButton
          className="wc-entity-pagebar__toggle"
          label={
            propertiesOpen
              ? messages.entities.detail.propertiesHide
              : messages.entities.detail.propertiesShow
          }
          tooltip={
            propertiesOpen
              ? messages.entities.detail.propertiesHide
              : messages.entities.detail.propertiesShow
          }
          icon={<PanelIcon />}
          variant={propertiesOpen ? 'secondary' : 'ghost'}
          aria-expanded={propertiesOpen}
          aria-controls="wc-entity-properties"
          onClick={() => {
            commitMemory({ propertiesOpen: !propertiesOpen });
          }}
        />
      </div>

      <div
        className="wc-entity-doc"
        data-properties={propertiesOpen ? 'open' : 'closed'}
        style={
          {
            '--wc-properties-width': `${propertiesWidth}px`,
          } as CSSProperties
        }
      >
        <div className="wc-entity-doc__main">
          <EntityDocumentHeader
            entity={entity}
            type={type}
            mode={mode}
            saveState={saveState}
            name={draft.name}
            aliasesText={draft.aliasesText}
            summary={draft.summary}
            status={draft.status}
            nameError={errors.name}
            favoritePending={favoritePending}
            duplicatePending={duplicatePending}
            nameId={nameId}
            onEdit={() => {
              enterEdit();
            }}
            onDone={() => {
              void handleDone();
            }}
            onSaveNow={() => {
              void handleSaveNow();
            }}
            onToggleFavorite={() => {
              void toggleFavorite();
            }}
            onDuplicate={() => {
              void duplicateEntity();
            }}
            onDelete={() => {
              setDeleteOpen(true);
            }}
            historyOpen={historyOpen}
            onToggleHistory={() => {
              const next = !historyOpen;

              setHistoryOpen(next);

              // Al cerrar, el menú ya devolvió el foco a su disparador antes
              // de ejecutar la acción; al abrir, el foco va al control de
              // plegado del historial recién montado.
              if (next) {
                requestFocus('history-toggle');
              }
            }}
            onChangeName={(value) => {
              setDraft((current) =>
                current === null ? current : { ...current, name: value },
              );
            }}
            onChangeAliases={(value) => {
              setDraft((current) =>
                current === null ? current : { ...current, aliasesText: value },
              );
            }}
            onChangeSummary={(value) => {
              setDraft((current) =>
                current === null ? current : { ...current, summary: value },
              );
            }}
          />

          {alertKind === null ? null : (
            <div
              className="wc-alert wc-alert--inline"
              role="alert"
              tabIndex={-1}
              id="wc-entity-save-alert"
            >
              <p>
                {alertKind === 'invalid'
                  ? messages.entities.detail.invalid
                  : messages.entities.detail.saveError}
              </p>
              {alertKind === 'save' ? (
                <div className="wc-alert__actions">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      void flush({ showState: true, explicit: true });
                    }}
                  >
                    {messages.entities.detail.retry}
                  </Button>
                </div>
              ) : null}
            </div>
          )}

          <DisclosureSection
            id="wc-entity-section-description"
            title={messages.entities.detail.descriptionLabel}
            open={entityView.sections.description}
            onToggle={(open) => {
              commitMemory({ sections: { description: open } });
            }}
            meta={messages.entities.detail.descriptionMeta(descriptionWords)}
            actions={
              editingSection === 'description' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void handleSectionDone('description');
                  }}
                >
                  {messages.entities.detail.done}
                </Button>
              ) : (
                <IconButton
                  id="wc-entity-edit-description-trigger"
                  label={
                    descriptionEmpty
                      ? messages.entities.detail.addDescription
                      : messages.entities.detail.editDescription
                  }
                  tooltip={
                    descriptionEmpty
                      ? messages.entities.detail.addDescription
                      : messages.entities.detail.editDescription
                  }
                  icon={<EditIcon />}
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    enterSectionEdit('description');
                  }}
                />
              )
            }
          >
            {descriptionEmpty && editingSection !== 'description' ? (
              <p className="wc-entity-description__empty">
                {messages.entities.detail.descriptionEmpty}
              </p>
            ) : (
              <>
                <EntityDescriptionEditor
                  document={draft.description}
                  candidates={candidates}
                  disabled={pending}
                  readOnly={editingSection !== 'description'}
                  onChange={(description) => {
                    setDraft((current) => {
                      if (current === null) {
                        return current;
                      }

                      // Tiptap puede emitir un documento vacío al montarse.
                      // Se normaliza a `null` y solo se marca el borrador
                      // cuando el contenido cambia de verdad.
                      const nextDescription =
                        description === null ||
                        extractEntityDescriptionText(description).trim()
                          .length === 0
                          ? null
                          : description;

                      if (
                        JSON.stringify(current.description) ===
                        JSON.stringify(nextDescription)
                      ) {
                        return current;
                      }

                      return { ...current, description: nextDescription };
                    });
                  }}
                  onOpenEntity={onOpenEntity}
                />
                {editingSection === 'description' &&
                errors.description !== undefined ? (
                  <p className="wc-field__error" role="alert">
                    {errors.description}
                  </p>
                ) : null}
              </>
            )}
          </DisclosureSection>

          {draft.customSections.map((section) => {
            const key = customSectionKey(section.id);
            const editing = editingSection === key;
            // Arrancan plegadas y el cuerpo solo se monta al desplegar: evita
            // un editor Tiptap oculto por cada sección guardada.
            const open = editing || (customOpen[section.id] ?? false);
            const title =
              normalizeEntityCustomSectionTitle(section.title) ||
              messages.entities.detail.customSectionUntitled;
            const text = extractEntityDescriptionText(section.document);
            const words =
              text.trim().length === 0 ? 0 : text.trim().split(/\s+/).length;

            return (
              <DisclosureSection
                key={section.id}
                id={`wc-entity-section-custom-${section.id}`}
                title={title}
                open={open}
                onToggle={(nextOpen) => {
                  setCustomOpen((current) => ({
                    ...current,
                    [section.id]: nextOpen,
                  }));
                }}
                meta={
                  words === 0
                    ? undefined
                    : messages.entities.detail.descriptionMeta(words)
                }
                actions={
                  editing ? (
                    <>
                      <Button
                        id={`wc-entity-custom-delete-${section.id}`}
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setCustomDeleteId(section.id);
                        }}
                      >
                        {messages.entities.detail.customSectionDelete}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          void handleSectionDone(key);
                        }}
                      >
                        {messages.entities.detail.done}
                      </Button>
                    </>
                  ) : (
                    <IconButton
                      id={`wc-entity-custom-edit-${section.id}`}
                      label={messages.entities.detail.customSectionEdit}
                      tooltip={messages.entities.detail.customSectionEdit}
                      icon={<EditIcon />}
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        enterSectionEdit(key);
                      }}
                    />
                  )
                }
              >
                {open ? (
                  <>
                    {editing ? (
                      <TextField
                        id={`wc-entity-custom-title-${section.id}`}
                        label={messages.entities.detail.customSectionTitleLabel}
                        maxLength={ENTITY_CUSTOM_SECTION_TITLE_MAX_LENGTH}
                        value={section.title}
                        error={errors[customTitleErrorKey(section.id)]}
                        onChange={(event) => {
                          const value = event.target.value;

                          setDraft((current) =>
                            current === null
                              ? current
                              : {
                                  ...current,
                                  customSections: current.customSections.map(
                                    (entry) =>
                                      entry.id === section.id
                                        ? { ...entry, title: value }
                                        : entry,
                                  ),
                                },
                          );
                        }}
                      />
                    ) : null}
                    {text.trim().length === 0 && !editing ? (
                      <p className="wc-entity-description__empty">
                        {messages.entities.detail.customSectionEmpty}
                      </p>
                    ) : (
                      <EntityDescriptionEditor
                        document={section.document}
                        label={title}
                        candidates={candidates}
                        disabled={pending}
                        readOnly={!editing}
                        onChange={(document) => {
                          const nextDocument =
                            document === null ||
                            extractEntityDescriptionText(document).trim()
                              .length === 0
                              ? { type: 'doc' as const }
                              : document;

                          setDraft((current) => {
                            if (current === null) {
                              return current;
                            }

                            const existing = current.customSections.find(
                              (entry) => entry.id === section.id,
                            );

                            if (
                              existing === undefined ||
                              JSON.stringify(existing.document) ===
                                JSON.stringify(nextDocument)
                            ) {
                              return current;
                            }

                            return {
                              ...current,
                              customSections: current.customSections.map(
                                (entry) =>
                                  entry.id === section.id
                                    ? { ...entry, document: nextDocument }
                                    : entry,
                              ),
                            };
                          });
                        }}
                        onOpenEntity={onOpenEntity}
                      />
                    )}
                    {editing && errors[customDocumentErrorKey(section.id)] ? (
                      <p className="wc-field__error" role="alert">
                        {errors[customDocumentErrorKey(section.id)]}
                      </p>
                    ) : null}
                  </>
                ) : null}
              </DisclosureSection>
            );
          })}

          <div className="wc-field-group__actions">
            <Button
              id="wc-entity-add-custom-section"
              variant="secondary"
              size="sm"
              disabled={
                pending ||
                draft.customSections.length >= ENTITY_CUSTOM_SECTIONS_MAX
              }
              onClick={addCustomSection}
            >
              {messages.entities.detail.customSectionAdd}
            </Button>
          </div>

          {historyOpen ? (
            <EntityHistorySection
              worldId={world.id}
              entityId={entityId}
              descriptionEmpty={descriptionEmpty}
              refreshToken={reloadToken}
              onBeforeAction={ensureSavedBeforeHistory}
              onEntityChanged={() => {
                setReloadToken((current) => current + 1);
              }}
              onNotify={onNotify}
            />
          ) : null}

          <DisclosureSection
            id="wc-entity-section-attributes"
            title={messages.entities.detail.attributesTitle}
            open={entityView.sections.attributes}
            onToggle={(open) => {
              commitMemory({ sections: { attributes: open } });
            }}
            meta={
              fields.length === 0
                ? undefined
                : messages.entities.detail.fieldsMeta(fields.length)
            }
            actions={
              editingSection === 'attributes' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void handleSectionDone('attributes');
                  }}
                >
                  {messages.entities.detail.done}
                </Button>
              ) : (
                <IconButton
                  id="wc-entity-edit-attributes-trigger"
                  label={messages.entities.detail.editFields}
                  tooltip={messages.entities.detail.editFields}
                  icon={<EditIcon />}
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    enterSectionEdit('attributes');
                  }}
                />
              )
            }
          >
            {editingSection === 'attributes' ? (
              <EntityAttributesFields
                fields={fields}
                values={draft.attributes}
                candidates={candidates}
                errors={errors}
                disabled={pending}
                onChange={(key, value) => {
                  setDraft((current) => {
                    if (current === null) {
                      return current;
                    }

                    const attributes = { ...current.attributes };

                    if (value === undefined) {
                      delete attributes[key];
                    } else {
                      attributes[key] = value;
                    }

                    return { ...current, attributes };
                  });
                }}
                customFields={draft.customFields}
                onCustomFieldAdd={addCustomField}
                onCustomFieldLabelChange={changeCustomFieldLabel}
                onCustomFieldValueChange={changeCustomFieldValue}
                onCustomFieldRemove={removeCustomField}
              />
            ) : (
              <>
                {fields.length === 0 ? (
                  <p className="wc-page__section-lead">
                    {messages.entities.detail.attributesEmpty}
                  </p>
                ) : (
                  <EntityAttributesView
                    fields={fields}
                    values={draft.attributes}
                    candidates={candidates}
                    onOpenEntity={onOpenEntity}
                  />
                )}
                {draft.customFields.length === 0 ? null : (
                  <div
                    className="wc-page__section"
                    role="group"
                    aria-label={messages.entities.detail.customFieldsTitle}
                  >
                    <h4 className="wc-page__section-title">
                      {messages.entities.detail.customFieldsTitle}
                    </h4>
                    <dl className="wc-attributes-view">
                      {draft.customFields.map((field) => (
                        <Fragment key={field.id}>
                          <dt>
                            {normalizeEntityCustomFieldLabel(field.label) ||
                              messages.entities.detail.customFieldUntitled}
                          </dt>
                          <dd>
                            {field.value.length === 0
                              ? messages.entities.attributes.emptyOption
                              : field.value}
                          </dd>
                        </Fragment>
                      ))}
                    </dl>
                  </div>
                )}
              </>
            )}
          </DisclosureSection>

          <DisclosureSection
            id="wc-entity-section-relations"
            title={messages.entities.relations.title}
            open={entityView.sections.relations}
            onToggle={(open) => {
              commitMemory({ sections: { relations: open } });
            }}
            meta={messages.entities.detail.relationsMeta(relations.length)}
            actions={
              <EntityRelationsActions
                onAdd={() => {
                  ensureSectionOpen('relations');
                  setRelationDialog({ mode: 'create', relation: null });
                }}
                onManageTypes={() => {
                  setRelationTypesOpen(true);
                }}
                addDisabled={
                  relationTypes.length === 0 || candidates.length === 0
                }
              />
            }
          >
            <EntityRelationsPanel
              entityId={entityId}
              relations={relations}
              state={relationState}
              pending={relationPending}
              editingRelationId={
                relationDialog?.mode === 'edit'
                  ? (relationDialog.relation?.id ?? null)
                  : null
              }
              onEdit={(relation) => {
                setRelationDialog({ mode: 'edit', relation });
              }}
              onRemove={removeRelation}
              onOpenEntity={onOpenEntity}
              onRetry={() => {
                setRelationState('loading');
                setRelationReloadToken((current) => current + 1);
              }}
            />
          </DisclosureSection>

          <DisclosureSection
            id="wc-entity-section-resources"
            title={messages.entities.detail.resourcesTitle}
            open={entityView.sections.resources}
            onToggle={(open) => {
              commitMemory({ sections: { resources: open } });
            }}
            meta={messages.entities.detail.resourcesMeta(gallery.length)}
            actions={
              <Button
                id="wc-entity-add-images"
                variant="secondary"
                size="sm"
                loading={pending}
                onClick={() => {
                  void importImages();
                }}
              >
                {messages.entities.detail.addImages}
              </Button>
            }
          >
            <EntityResourcesSection
              mainAssetId={draft.imageAssetId}
              gallery={gallery}
              pending={pending}
              onRemoveImage={removeImage}
            />
          </DisclosureSection>
        </div>

        <div
          className="wc-properties-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-controls="wc-entity-properties"
          aria-label={messages.entities.detail.propertiesResize}
          aria-valuemin={PROPERTIES_WIDTH_MIN}
          aria-valuemax={PROPERTIES_WIDTH_MAX}
          aria-valuenow={propertiesWidth}
          aria-valuetext={propertiesWidthLabel}
          tabIndex={0}
          onKeyDown={handleResizerKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onDoubleClick={() => {
            commitWidth(PROPERTIES_WIDTH_DEFAULT);
          }}
        >
          <span className="wc-properties-resizer__pill" aria-hidden="true" />
        </div>

        <EntityPropertiesPanel
          headingId={propertiesTitleId}
          mainAsset={mainAsset}
          hasAssets
          status={draft.status}
          assignedTags={assignedTags}
          availableTags={availableTags}
          tagsLimitReached={tagsLimitReached}
          pending={pending}
          onChangeStatus={(status) => {
            setDraft((current) =>
              current === null ? current : { ...current, status },
            );
          }}
          onChooseCover={() => {
            setCoverImportError(null);
            setCoverPickerOpen(true);
          }}
          onAddTag={(tagId) => {
            setDraft((current) =>
              current === null || current.tagIds.includes(tagId)
                ? current
                : { ...current, tagIds: [...current.tagIds, tagId] },
            );
          }}
          onRemoveTag={(tagId) => {
            setDraft((current) =>
              current === null
                ? current
                : {
                    ...current,
                    tagIds: current.tagIds.filter((entry) => entry !== tagId),
                  },
            );
          }}
          onCreateTag={() => {
            setTagKey((current) => current + 1);
            setTagOpen(true);
          }}
          onGoToResources={() => {
            ensureSectionOpen('resources');
            requestFocus('add-images');
          }}
        />
      </div>

      <AssetPickerDialog
        open={coverPickerOpen}
        assets={assets}
        state="ready"
        selectedAssetId={draft.imageAssetId}
        onSelect={(assetId) => {
          setMainImage(assetId);
          setCoverPickerOpen(false);
        }}
        onImport={() => void importCoverImage()}
        importing={pending}
        importError={coverImportError}
        onClose={() => {
          setCoverPickerOpen(false);
        }}
      />

      <EntityTagDialog
        key={tagKey}
        open={tagOpen}
        worldId={world.id}
        pending={pending}
        onClose={() => {
          setTagOpen(false);
        }}
        onCreate={createTag}
      />

      {relationDialog !== null ? (
        <EntityRelationDialog
          open
          mode={relationDialog.mode}
          worldId={world.id}
          entityId={entityId}
          relation={relationDialog.relation}
          types={relationTypes}
          candidates={candidates}
          pending={relationPending}
          onClose={() => {
            const wasCreate = relationDialog.mode === 'create';
            setRelationDialog(null);

            if (wasCreate) {
              requestFocus('add-relation');
            }
          }}
          onSubmit={submitRelation}
        />
      ) : null}

      {relationTypesOpen ? (
        <RelationTypeManager
          open
          worldId={world.id}
          types={relationTypes}
          state={relationTypesState}
          pending={relationPending}
          onClose={() => {
            setRelationTypesOpen(false);
          }}
          onRetry={() => {
            setRelationTypesState('loading');
            setRelationReloadToken((current) => current + 1);
          }}
          onCreate={createRelationType}
          onUpdate={updateRelationType}
          onRemove={removeRelationType}
        />
      ) : null}

      {deletingCustomSection === null ? null : (
        <Dialog
          open
          onClose={() => {
            setCustomDeleteId(null);
          }}
          title={messages.entities.detail.customSectionDeleteTitle(
            normalizeEntityCustomSectionTitle(deletingCustomSection.title) ||
              messages.entities.detail.customSectionUntitled,
          )}
          actions={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setCustomDeleteId(null);
                }}
              >
                {messages.entities.tags.cancel}
              </Button>
              <Button variant="danger" onClick={confirmCustomSectionDelete}>
                {messages.entities.detail.customSectionDeleteSubmit}
              </Button>
            </>
          }
        >
          <p>{messages.entities.detail.customSectionDeleteBody}</p>
        </Dialog>
      )}

      <Dialog
        open={deleteOpen}
        onClose={() => {
          setDeleteOpen(false);
        }}
        title={messages.entities.detail.deleteTitle(entity.name)}
        actions={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setDeleteOpen(false);
              }}
              disabled={pending}
            >
              {messages.entities.tags.cancel}
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() => {
                void deleteEntity();
              }}
            >
              {messages.entities.detail.deleteSubmit}
            </Button>
          </>
        }
      >
        <p>{messages.entities.detail.deleteBody}</p>
      </Dialog>
    </div>
  );
}

function toDraft(entity: EntityDetail): Draft {
  return {
    name: entity.name,
    aliasesText: entity.aliases.join(', '),
    summary: entity.summary ?? '',
    description: entity.description,
    attributes: entity.attributes,
    status: entity.status,
    imageAssetId: entity.imageAssetId,
    galleryAssetIds: entity.gallery.map((item) => item.assetId),
    tagIds: entity.tags.map((tag) => tag.id),
    customSections: entity.customSections ?? [],
    customFields: entity.customFields ?? [],
  };
}

function customSectionKey(id: string): CustomSectionKey {
  return `custom:${id}`;
}

function customSectionId(key: CustomSectionKey): string {
  return key.slice('custom:'.length);
}

function customTitleErrorKey(id: string): string {
  return `custom-title:${id}`;
}

function customDocumentErrorKey(id: string): string {
  return `custom-document:${id}`;
}

/** ID opaco de sección propia; `randomUUID` no existe en entornos antiguos. */
function createCustomSectionId(): string {
  const random = globalThis.crypto?.randomUUID?.();

  return random ?? `custom-${Math.random().toString(36).slice(2, 10)}`;
}

/** ID opaco de campo propio, con el mismo respaldo que las secciones. */
function createCustomFieldId(): string {
  const random = globalThis.crypto?.randomUUID?.();

  return random ?? `field-${Math.random().toString(36).slice(2, 10)}`;
}
