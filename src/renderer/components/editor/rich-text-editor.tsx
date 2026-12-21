/**
 * Editor enriquecido reutilizable.
 *
 * Compone la barra mínima, el contenteditable de Tiptap, el selector de
 * menciones `@` / `[[`, el diálogo de enlace y el menú contextual de enlace.
 * No conoce la página de fichas ni el autoguardado: recibe el documento, las
 * candidatas y notifica los cambios y las aperturas de enlaces internos. El
 * manuscrito de M3 podrá usarlo con la misma API.
 */
import { Extension } from '@tiptap/core';
import Link from '@tiptap/extension-link';
import type { MarkType, Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from 'react';

import {
  ENTITY_LINK_PREFIX,
  isEntityTextAlign,
  type EntityRichTextDocument,
  type EntityRichTextNode,
  type EntitySummary,
  type EntityTextAlign,
} from '../../../shared/contracts/entities';
import { UUID_V7_PATTERN } from '../../../shared/entities/uuid';
import { useMessages } from '../../i18n/provider';
import type { FloatingAnchor } from '../../lib/floating-panel';
import { EditorToolbar, type EditorToolbarVariant } from './editor-toolbar';
import {
  EMPTY_MENTION_STATE,
  Mention,
  closeMention,
  getMentionState,
  insertMention,
  insertMentionTrigger,
  setActiveMention,
  setMentionCandidates,
  setMentionEnabled,
} from './extensions/mention';
import { LinkDialog } from './link-dialog';
import { buildMentionContent } from './mention-content';
import { MentionPopover } from './mention-popover';
import { filterMentionCandidates } from './mention-query';

export type EntityLinkMode = 'enabled' | 'disabled' | 'off';

export interface RichTextEditorProps {
  readonly document: EntityRichTextDocument | null;
  /** Nombre accesible del editor y de su barra. */
  readonly label: string;
  readonly labelledBy?: string | undefined;
  readonly describedBy?: string | undefined;
  readonly invalid?: boolean;
  readonly hintId?: string | undefined;
  readonly candidates: readonly EntitySummary[];
  readonly hint?: string | undefined;
  readonly disabled?: boolean;
  /** Modo lectura: sin barra, sin selector y sin atributos de formulario. */
  readonly readOnly?: boolean;
  /**
   * Corrector ortográfico del área editable. Ausente conserva la herencia del
   * contenedor (activada en la ventana); `false` lo apaga sin tocar el texto.
   */
  readonly spellCheck?: boolean | undefined;
  /** Código BCP 47 del idioma del texto; ausente no declara idioma. */
  readonly language?: string | undefined;
  /** `off` no monta enlace ni menciones; `disabled` los deja deshabilitados. */
  readonly entityLinks?: EntityLinkMode;
  /** Con `false`, Ctrl/Cmd+clic y «Abrir enlace» no navegan. */
  readonly navigateLinks?: boolean;
  /** Variante de la barra: completa o fila compacta del capítulo. */
  readonly toolbarVariant?: EditorToolbarVariant;
  /** Controles propios de la página que se suman a la barra compacta. */
  readonly toolbarExtraControls?: ReactNode;
  /**
   * Inserta un separador de escena desde el menú de la barra de novela; sin
   * callback el ítem se deshabilita.
   */
  readonly onInsertSceneSeparator?: (() => void) | undefined;
  readonly onChange: (document: EntityRichTextDocument | null) => void;
  readonly onOpenEntity?: (entityId: string) => void;
  /** Referencia al editor para foco o desplazamiento programático. */
  readonly editorRef?: Ref<Editor | null> | undefined;
}

const EMPTY_DOCUMENT: EntityRichTextDocument = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

/**
 * Retardo de la reserva con `setTimeout` cuando el navegador no ofrece
 * `requestIdleCallback`, en ms. Difiere los cambios de props para no competir
 * con la escritura.
 */
export const SPELLCHECK_DEBOUNCE_MS = 300;

/**
 * Espera máxima antes de forzar la aplicación del corrector y el idioma, en
 * ms, cuando el navegador no queda ocioso.
 */
export const SPELLCHECK_IDLE_TIMEOUT_MS = 1000;

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    entityTextAlign: {
      /** Aplica una alineación a los párrafos y títulos de la selección. */
      setTextAlign: (alignment: EntityTextAlign) => ReturnType;
      /** Devuelve la alineación por defecto a los bloques de la selección. */
      unsetTextAlign: () => ReturnType;
    };
  }
}

/**
 * Documento serializable a partir del JSON del editor.
 *
 * Al declarar `textAlign`, ProseMirror serializa `attrs` en cada párrafo y
 * título aunque la alineación no se haya fijado. Se retiran los atributos sin
 * valor (y el `attrs` vacío) para que lo emitido sea idéntico a lo guardado y
 * no ensucie borradores ni dispare sincronizaciones.
 */
function toEntityDocument(
  document: EntityRichTextDocument,
): EntityRichTextDocument {
  const clean = (node: EntityRichTextNode): EntityRichTextNode => {
    const { attrs: rawAttrs, ...rest } = node;
    const attrs = Object.entries(rawAttrs ?? {}).filter(
      ([, value]) => value !== undefined,
    );

    return {
      ...rest,
      ...(attrs.length === 0 ? {} : { attrs: Object.fromEntries(attrs) }),
      ...(node.content === undefined
        ? {}
        : { content: node.content.map(clean) }),
    };
  };

  return { type: 'doc', content: (document.content ?? []).map(clean) };
}

/**
 * Alineación de párrafos y títulos con los valores del contrato compartido.
 *
 * Extensión local mínima, sin paquete externo: declara `textAlign` como
 * atributo global de los bloques de texto, lo refleja en el DOM con
 * `text-align` y expone `setTextAlign`/`unsetTextAlign`. La alineación ausente
 * equivale a izquierda y no se guarda, así el JSON del documento queda limpio.
 */
const alignmentExtension = Extension.create({
  name: 'entityTextAlign',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          textAlign: {
            // Sin valor por defecto explícito el esquema de ProseMirror
            // rechazaría crear bloques sin el atributo; `undefined` lo deja
            // ausente y el contrato lo interpreta como izquierda.
            default: undefined,
            parseHTML: (element) => {
              const value = element.style.textAlign;

              return isEntityTextAlign(value) ? value : undefined;
            },
            renderHTML: (attributes) => {
              const value = attributes.textAlign;

              return isEntityTextAlign(value) && value !== 'left'
                ? { style: `text-align: ${value}` }
                : {};
            },
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setTextAlign:
        (alignment) =>
        ({ commands }) => {
          const value = alignment === 'left' ? undefined : alignment;

          // Ambos tipos comparten la transacción de la cadena: un solo paso de
          // historial aunque la selección mezcle párrafos y títulos.
          commands.updateAttributes('paragraph', { textAlign: value });
          commands.updateAttributes('heading', { textAlign: value });

          return true;
        },
      unsetTextAlign:
        () =>
        ({ commands }) => {
          commands.updateAttributes('paragraph', { textAlign: undefined });
          commands.updateAttributes('heading', { textAlign: undefined });

          return true;
        },
    };
  },
});

/** Rango de un enlace resuelto sobre el documento. */
interface LinkRange {
  readonly href: string;
  readonly from: number;
  readonly to: number;
}

/** Enlace bajo el puntero y coordenadas donde se abrió el menú. */
interface OpenLinkMenu extends LinkRange {
  readonly x: number;
  readonly y: number;
  /** Documento sobre el que se resolvió el rango: si cambia, el menú caduca. */
  readonly doc: ProseMirrorNode;
}

/** Posición del menú de enlace ya recortada al viewport. */
interface LinkMenuPosition {
  readonly top: number;
  readonly left: number;
}

/** Id de la ficha de un href interno válido; `null` si no lo es. */
function entityIdFromHref(href: string): string | null {
  if (!href.startsWith(ENTITY_LINK_PREFIX)) {
    return null;
  }

  const entityId = href.slice(ENTITY_LINK_PREFIX.length);

  // El href puede venir de un documento importado: solo se navega si el
  // identificador cumple el UUID v7 del contrato de enlaces internos.
  return UUID_V7_PATTERN.test(entityId) ? entityId : null;
}

/**
 * Rango contiguo de texto enlazado que contiene `pos`, o `null`.
 *
 * Un enlace puede partirse en varios nodos de texto por otras marcas, así que
 * se siembra con el nodo enlazado que contiene la posición (bordes incluidos) y
 * se expande mientras los vecinos compartan el mismo href.
 */
function linkRangeAt(
  doc: ProseMirrorNode,
  pos: number,
  linkType: MarkType,
): LinkRange | null {
  const $pos = doc.resolve(pos);

  if (!$pos.parent.inlineContent) {
    return null;
  }

  const segments: Array<{ href: string; from: number; to: number }> = [];
  let offset = 0;

  $pos.parent.forEach((node) => {
    const mark = node.marks.find((candidate) => candidate.type === linkType);
    const href = mark?.attrs.href;
    const from = $pos.start() + offset;

    if (typeof href === 'string') {
      segments.push({ href, from, to: from + node.nodeSize });
    }

    offset += node.nodeSize;
  });

  const seedIndex = segments.findIndex(
    (segment) => pos >= segment.from && pos <= segment.to,
  );
  const seed = seedIndex === -1 ? undefined : segments[seedIndex];

  if (seed === undefined) {
    return null;
  }

  let first = seed;
  let last = seed;

  for (let index = seedIndex - 1; index >= 0; index -= 1) {
    const previous = segments[index];

    // Un hueco sin marca u otro destino cortan el enlace.
    if (
      previous === undefined ||
      previous.href !== seed.href ||
      previous.to !== first.from
    ) {
      break;
    }

    first = previous;
  }

  for (let index = seedIndex + 1; index < segments.length; index += 1) {
    const next = segments[index];

    if (
      next === undefined ||
      next.href !== seed.href ||
      next.from !== last.to
    ) {
      break;
    }

    last = next;
  }

  return { href: seed.href, from: first.from, to: last.to };
}

/**
 * Editor Tiptap con la lista cerrada de nodos de la descripción y un único
 * enlace interno `wc-entity://<id>`. El JSON resultante se valida otra vez en
 * el proceso principal.
 */
export function RichTextEditor({
  document,
  label,
  labelledBy,
  describedBy,
  invalid = false,
  hintId,
  candidates,
  hint,
  disabled = false,
  readOnly = false,
  spellCheck,
  language,
  entityLinks = 'enabled',
  navigateLinks = true,
  toolbarVariant,
  toolbarExtraControls,
  onInsertSceneSeparator,
  onChange,
  onOpenEntity,
  editorRef,
}: RichTextEditorProps) {
  const messages = useMessages();
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkMenu, setLinkMenu] = useState<OpenLinkMenu | null>(null);
  const [linkMenuPosition, setLinkMenuPosition] =
    useState<LinkMenuPosition | null>(null);
  const onChangeRef = useRef(onChange);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const linkMenuRef = useRef<HTMLDivElement | null>(null);
  const rawId = useId();
  const listboxId = `wc-mention-${rawId.replaceAll(':', '')}`;

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        code: false,
        codeBlock: false,
        horizontalRule: false,
        trailingNode: false,
        link: false,
      }),
      alignmentExtension,
      Link.configure({
        openOnClick: false,
        autolink: false,
        linkOnPaste: false,
        enableClickSelection: true,
        protocols: ['wc-entity'],
        isAllowedUri: (url: string) => url.startsWith(ENTITY_LINK_PREFIX),
        validate: (url: string) => url.startsWith(ENTITY_LINK_PREFIX),
      }),
      Mention.configure({
        limit: 8,
      }),
    ],
    [],
  );

  const editor = useEditor({
    extensions,
    editable: !disabled && !readOnly,
    // Las marcas activas y el estado del selector cambian al mover el cursor,
    // no solo al editar: la barra y el combobox deben repintarse.
    shouldRerenderOnTransaction: true,
    content: (document ?? EMPTY_DOCUMENT) as never,
    editorProps: {
      // El corrector y el idioma los gestiona el efecto debounced de abajo:
      // Tiptap reaplica estas opciones en cada render y pisaría la espera.
      attributes: {
        class: 'wc-editor__content',
      },
    },
    onUpdate: ({ editor: current }) => {
      onChangeRef.current(
        toEntityDocument(current.getJSON() as EntityRichTextDocument),
      );
    },
  });

  useEffect(() => {
    if (editor === null) {
      return;
    }

    editor.setEditable(!disabled && !readOnly);
    setMentionEnabled(editor, entityLinks === 'enabled' && !readOnly);

    if (entityLinks !== 'enabled') {
      closeMention(editor);
    }
  }, [editor, disabled, readOnly, entityLinks]);

  useImperativeHandle(editorRef, () => editor ?? null, [editor]);

  useEffect(() => {
    if (editor === null) {
      return;
    }

    setMentionCandidates(editor.view, candidates);
  }, [editor, candidates]);

  const mentionState =
    useEditorState({
      editor,
      selector: ({ editor: current }) =>
        current === null ? EMPTY_MENTION_STATE : getMentionState(current.state),
    }) ?? EMPTY_MENTION_STATE;

  const search = useMemo(
    () => filterMentionCandidates(candidates, mentionState.query),
    [candidates, mentionState.query],
  );
  const matches = search.matches;
  const activeIndex = Math.min(
    mentionState.activeIndex,
    Math.max(0, matches.length - 1),
  );
  const activeOptionId =
    mentionState.open && matches.length > 0
      ? `${listboxId}-option-${activeIndex}`
      : null;
  // Solo la opción activa resuelta: el popover no conoce el editor.
  const activeEntity = matches[activeIndex] ?? null;

  const anchor = useMemo<FloatingAnchor | null>(() => {
    if (editor === null || !mentionState.open) {
      return null;
    }

    try {
      const coords = editor.view.coordsAtPos(mentionState.to);

      return {
        top: coords.top,
        left: coords.left,
        right: coords.right,
        bottom: coords.bottom,
      };
    } catch {
      return null;
    }
  }, [editor, mentionState.open, mentionState.to]);

  // Matriz ARIA del contrato: combobox solo con menciones habilitadas; textbox
  // multilínea mientras cargan, fallan o no hay enlaces; lectura sin atributos
  // de formulario. El rol cambia sin recrear el editor para no perder foco.
  useEffect(() => {
    if (editor === null) {
      return;
    }

    const dom = editor.view.dom;

    if (readOnly) {
      for (const attribute of [
        'role',
        'aria-label',
        'aria-labelledby',
        'aria-describedby',
        'aria-invalid',
        'aria-disabled',
        'aria-expanded',
        'aria-controls',
        'aria-activedescendant',
        'aria-autocomplete',
        'aria-multiline',
        'aria-owns',
        'tabindex',
      ]) {
        dom.removeAttribute(attribute);
      }

      return;
    }

    dom.setAttribute('tabindex', '0');
    dom.removeAttribute('aria-owns');

    if (disabled) {
      dom.setAttribute('aria-disabled', 'true');
    } else {
      dom.removeAttribute('aria-disabled');
    }

    if (labelledBy !== undefined) {
      dom.setAttribute('aria-labelledby', labelledBy);
      dom.removeAttribute('aria-label');
    } else {
      dom.setAttribute('aria-label', label);
      dom.removeAttribute('aria-labelledby');
    }

    if (describedBy !== undefined && describedBy.length > 0) {
      dom.setAttribute('aria-describedby', describedBy);
    } else {
      dom.removeAttribute('aria-describedby');
    }

    if (invalid) {
      dom.setAttribute('aria-invalid', 'true');
    } else {
      dom.removeAttribute('aria-invalid');
    }

    if (entityLinks === 'enabled') {
      dom.setAttribute('role', 'combobox');
      dom.setAttribute('aria-expanded', mentionState.open ? 'true' : 'false');
      dom.setAttribute('aria-controls', listboxId);
      dom.setAttribute('aria-autocomplete', 'list');
      dom.removeAttribute('aria-multiline');

      if (activeOptionId === null) {
        dom.removeAttribute('aria-activedescendant');
      } else {
        dom.setAttribute('aria-activedescendant', activeOptionId);
      }

      return;
    }

    dom.setAttribute('role', 'textbox');
    dom.setAttribute('aria-multiline', 'true');
    dom.removeAttribute('aria-expanded');
    dom.removeAttribute('aria-controls');
    dom.removeAttribute('aria-activedescendant');
    dom.removeAttribute('aria-autocomplete');
  }, [
    editor,
    readOnly,
    disabled,
    label,
    labelledBy,
    describedBy,
    invalid,
    entityLinks,
    listboxId,
    mentionState.open,
    activeOptionId,
  ]);

  // El corrector y el idioma son atributos del área editable, no del
  // documento: se actualizan en el DOM sin transacción para que no disparen
  // `onUpdate` ni el autoguardado. El trabajo se programa en tiempo ocioso
  // (con reserva por timeout) para no competir con la escritura; cada cambio
  // reinicia el pendiente y el desmontaje o una composición IME lo cancelan.
  // Apagar el corrector se aplica de inmediato.
  useEffect(() => {
    if (editor === null) {
      return;
    }

    const dom = editor.view.dom;
    const supportsIdle =
      typeof window.requestIdleCallback === 'function' &&
      typeof window.cancelIdleCallback === 'function';
    let disposed = false;
    let pending: { idle: boolean; handle: number } | null = null;

    const cancel = (): void => {
      if (pending === null) {
        return;
      }

      const { idle, handle } = pending;
      pending = null;

      if (idle) {
        window.cancelIdleCallback(handle);
      } else {
        window.clearTimeout(handle);
      }
    };

    const apply = (): void => {
      // El handle ya se ejecutó: una cancelación posterior no debe tocarlo.
      pending = null;

      if (disposed) {
        return;
      }

      if (spellCheck === undefined) {
        dom.removeAttribute('spellcheck');
      } else {
        dom.setAttribute('spellcheck', spellCheck ? 'true' : 'false');
      }

      if (language === undefined) {
        dom.removeAttribute('lang');
      } else {
        dom.setAttribute('lang', language);
      }
    };

    const schedule = (): void => {
      cancel();

      if (supportsIdle) {
        pending = {
          idle: true,
          handle: window.requestIdleCallback(apply, {
            timeout: SPELLCHECK_IDLE_TIMEOUT_MS,
          }),
        };
        return;
      }

      pending = {
        idle: false,
        handle: window.setTimeout(apply, SPELLCHECK_DEBOUNCE_MS),
      };
    };

    const handleCompositionStart = (): void => {
      cancel();
    };

    const handleCompositionEnd = (): void => {
      schedule();
    };

    if (spellCheck === false) {
      dom.setAttribute('spellcheck', 'false');
    }

    dom.addEventListener('compositionstart', handleCompositionStart);
    dom.addEventListener('compositionend', handleCompositionEnd);
    schedule();

    return () => {
      disposed = true;
      cancel();
      dom.removeEventListener('compositionstart', handleCompositionStart);
      dom.removeEventListener('compositionend', handleCompositionEnd);
    };
  }, [editor, spellCheck, language]);

  useEffect(() => {
    if (editor === null) {
      return;
    }

    const current = JSON.stringify(
      toEntityDocument(editor.getJSON() as EntityRichTextDocument),
    );
    const next = JSON.stringify(toEntityDocument(document ?? EMPTY_DOCUMENT));

    if (current !== next) {
      editor.commands.setContent((document ?? EMPTY_DOCUMENT) as never, {
        emitUpdate: false,
      });
    }
  }, [document, editor]);

  // Al desplazar la página o redimensionar, el ancla del cursor deja de ser
  // fiable: se cierra sin borrar la consulta. El scroll interno del popup no
  // cuenta.
  useEffect(() => {
    if (editor === null || readOnly || !mentionState.open) {
      return;
    }

    const close = (): void => {
      closeMention(editor);
    };
    const handleScroll = (event: Event): void => {
      const target = event.target;

      if (target instanceof Node && popoverRef.current?.contains(target)) {
        return;
      }

      close();
    };

    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', close);

    return () => {
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [editor, readOnly, mentionState.open]);

  // El rango guardado solo vale para el documento y el modo con los que se
  // resolvió: si el contenido o las props cambian por fuera (otro capítulo,
  // recarga, deshabilitado), el menú caduca sin esperar a un efecto.
  const activeLinkMenu =
    linkMenu !== null &&
    editor !== null &&
    !readOnly &&
    !disabled &&
    entityLinks === 'enabled' &&
    editor.state.doc === linkMenu.doc
      ? linkMenu
      : null;

  // El menú de enlace se posiciona respecto al viewport y se recorta para no
  // salirse por ningún borde. En el primer render se mide oculto.
  useLayoutEffect(() => {
    if (activeLinkMenu === null) {
      return;
    }

    const list = linkMenuRef.current;

    if (list === null) {
      return;
    }

    const margin = 8;
    const rect = list.getBoundingClientRect();
    // `document` es la prop del documento rico: el DOM global se pide a
    // `globalThis` para no depender del ensombrecimiento.
    const viewportWidth = globalThis.document.documentElement.clientWidth;
    const viewportHeight = globalThis.document.documentElement.clientHeight;
    const left = Math.min(
      Math.max(activeLinkMenu.x, margin),
      Math.max(margin, viewportWidth - margin - rect.width),
    );
    const top = Math.min(
      Math.max(activeLinkMenu.y, margin),
      Math.max(margin, viewportHeight - margin - rect.height),
    );

    setLinkMenuPosition((current) =>
      current?.top === top && current.left === left ? current : { top, left },
    );
  }, [activeLinkMenu]);

  // Al abrirse y estar posicionado, el foco entra en el primer ítem para poder
  // usar el teclado.
  useEffect(() => {
    if (activeLinkMenu === null || linkMenuPosition === null) {
      return;
    }

    linkMenuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]')
      ?.focus();
  }, [activeLinkMenu, linkMenuPosition]);

  // Cierre global del menú de enlace: clic fuera, Escape, pérdida de foco,
  // scroll o resize. El scroll interno del propio menú no cuenta.
  useEffect(() => {
    if (activeLinkMenu === null) {
      return;
    }

    const close = (): void => {
      setLinkMenu(null);
      setLinkMenuPosition(null);
    };
    const handlePointerDown = (event: globalThis.MouseEvent): void => {
      const target = event.target;

      if (
        target instanceof Node &&
        linkMenuRef.current?.contains(target) !== true
      ) {
        close();
      }
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }

      event.preventDefault();
      close();
      editor?.commands.focus();
    };
    const handleFocusIn = (event: FocusEvent): void => {
      const target = event.target;

      if (target instanceof Node && linkMenuRef.current?.contains(target)) {
        return;
      }

      close();
    };
    const handleScroll = (event: Event): void => {
      const target = event.target;

      if (target instanceof Node && linkMenuRef.current?.contains(target)) {
        return;
      }

      close();
    };

    globalThis.document.addEventListener('mousedown', handlePointerDown);
    globalThis.document.addEventListener('keydown', handleKeyDown);
    globalThis.document.addEventListener('focusin', handleFocusIn);
    window.addEventListener('blur', close);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', close);

    return () => {
      globalThis.document.removeEventListener('mousedown', handlePointerDown);
      globalThis.document.removeEventListener('keydown', handleKeyDown);
      globalThis.document.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('blur', close);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [editor, activeLinkMenu]);

  const openLinkFromEvent = (event: MouseEvent<HTMLDivElement>): void => {
    if (readOnly) {
      // En lectura basta un clic o Enter: los enlaces son la única parada.
    } else if (!navigateLinks || (!event.ctrlKey && !event.metaKey)) {
      return;
    }

    const anchorElement = (
      event.target as HTMLElement
    ).closest<HTMLAnchorElement>('a[href^="wc-entity://"]');

    if (anchorElement === null) {
      return;
    }

    event.preventDefault();

    const href = anchorElement.getAttribute('href');
    const entityId = href === null ? null : entityIdFromHref(href);

    if (entityId === null) {
      return;
    }

    onOpenEntity?.(entityId);
  };

  /**
   * Menú contextual sobre un enlace del área editable.
   *
   * Sin enlace bajo el puntero no se hace nada: el menú nativo del navegador
   * sigue intacto. Con enlace se abre el menú ligero de abrir o quitar.
   */
  const handleContextMenu = (event: MouseEvent<HTMLDivElement>): void => {
    const target = event.target;

    if (
      editor === null ||
      readOnly ||
      disabled ||
      entityLinks !== 'enabled' ||
      !(target instanceof Node) ||
      !editor.view.dom.contains(target)
    ) {
      return;
    }

    const linkType = editor.schema.marks.link;

    if (linkType === undefined) {
      return;
    }

    let position: number | null;

    try {
      position =
        editor.view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        })?.pos ?? null;
    } catch {
      position = null;
    }

    let range =
      position === null
        ? null
        : linkRangeAt(editor.state.doc, position, linkType);

    // En los bordes del enlace (o sin layout para resolver coordenadas) se
    // usa el ancla del DOM, que da una posición interior fiable.
    if (range === null) {
      const anchorElement =
        target instanceof Element
          ? target.closest<HTMLAnchorElement>('a[href]')
          : null;

      if (anchorElement !== null && editor.view.dom.contains(anchorElement)) {
        try {
          range = linkRangeAt(
            editor.state.doc,
            editor.view.posAtDOM(anchorElement, 0),
            linkType,
          );
        } catch {
          range = null;
        }
      }
    }

    // Un contextmenu de teclado (Shift+F10) llega con el botón primario y sin
    // coordenadas fiables: se resuelve el enlace desde la selección.
    if (range === null && event.button === 0) {
      range = linkRangeAt(
        editor.state.doc,
        editor.state.selection.from,
        linkType,
      );
    }

    if (range === null) {
      return;
    }

    event.preventDefault();
    closeMention(editor);
    setLinkMenuPosition(null);
    setLinkMenu({
      ...range,
      x: event.clientX,
      y: event.clientY,
      doc: editor.state.doc,
    });
  };

  const handleOpenLink = (): void => {
    if (editor !== null) {
      closeMention(editor);
    }

    setLinkOpen(true);
  };

  const handleSelectLink = (entity: EntitySummary): void => {
    if (editor === null) {
      setLinkOpen(false);
      return;
    }

    const href = `${ENTITY_LINK_PREFIX}${entity.id}`;
    const chain = editor.chain().focus();

    if (editor.state.selection.empty) {
      const [mention] = buildMentionContent(editor.schema, entity, {
        trailingSpace: false,
      });

      if (mention !== undefined) {
        chain.insertContent(mention as never).run();
      }
    } else {
      chain.extendMarkRange('link').setLink({ href }).run();
    }

    setLinkOpen(false);
  };

  const handleInsertMention = (): void => {
    if (editor === null) {
      return;
    }

    insertMentionTrigger(editor);
  };

  const linkEntityId =
    activeLinkMenu !== null && navigateLinks && onOpenEntity !== undefined
      ? entityIdFromHref(activeLinkMenu.href)
      : null;

  const closeLinkMenu = (): void => {
    setLinkMenu(null);
    setLinkMenuPosition(null);
  };

  const handleLinkMenuOpen = (): void => {
    if (activeLinkMenu === null || linkEntityId === null) {
      return;
    }

    const { from, to } = activeLinkMenu;

    closeLinkMenu();
    editor?.chain().focus().setTextSelection({ from, to }).run();
    onOpenEntity?.(linkEntityId);
  };

  const handleLinkMenuRemove = (): void => {
    if (activeLinkMenu === null) {
      return;
    }

    const { from, to } = activeLinkMenu;

    closeLinkMenu();
    editor
      ?.chain()
      .focus()
      .setTextSelection({ from, to })
      .extendMarkRange('link')
      .unsetLink()
      .run();
  };

  const handleLinkMenuKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
  ): void => {
    if (event.key === 'Tab') {
      // Un menú contextual no atrapa el foco: Tab lo cierra y vuelve al texto.
      event.preventDefault();
      closeLinkMenu();
      editor?.commands.focus();
      return;
    }

    const items = Array.from(
      linkMenuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]',
      ) ?? [],
    );

    if (items.length === 0) {
      return;
    }

    const active = globalThis.document.activeElement;
    const current =
      active instanceof HTMLButtonElement ? items.indexOf(active) : -1;
    let nextIndex: number;

    switch (event.key) {
      case 'ArrowDown':
        nextIndex = current < 0 ? 0 : (current + 1) % items.length;
        break;
      case 'ArrowUp':
        nextIndex = current <= 0 ? items.length - 1 : current - 1;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = items.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    items[nextIndex]?.focus();
  };

  return (
    <div
      className="wc-editor"
      data-readonly={readOnly ? 'true' : 'false'}
      data-disabled={disabled ? 'true' : 'false'}
      data-entity-links={entityLinks}
    >
      {readOnly ? null : (
        <EditorToolbar
          editor={editor}
          disabled={disabled}
          entityLinks={entityLinks}
          variant={toolbarVariant ?? 'default'}
          extraControls={toolbarExtraControls}
          onInsertSceneSeparator={onInsertSceneSeparator}
          onOpenLink={handleOpenLink}
          onInsertMention={handleInsertMention}
          onMenuOpen={() => {
            if (editor !== null) {
              closeMention(editor);
            }
          }}
        />
      )}

      <div
        className="wc-editor__surface"
        onClickCapture={openLinkFromEvent}
        onContextMenu={handleContextMenu}
      >
        <EditorContent editor={editor} />

        {readOnly || entityLinks !== 'enabled' ? null : (
          <MentionPopover
            id={listboxId}
            open={mentionState.open}
            hasCandidates={candidates.length > 0}
            matches={matches}
            total={search.total}
            activeIndex={activeIndex}
            activeEntity={activeEntity}
            anchor={anchor}
            onSelect={(entity) => {
              if (editor !== null) {
                insertMention(editor.view, entity);
              }
            }}
            onHover={(index) => {
              if (editor !== null) {
                setActiveMention(editor, index);
              }
            }}
            elementRef={popoverRef}
          />
        )}

        {activeLinkMenu === null ? null : (
          <div
            ref={linkMenuRef}
            role="menu"
            aria-label={messages.entities.editor.link}
            className="wc-menu__list"
            style={{
              position: 'fixed',
              top: linkMenuPosition?.top,
              left: linkMenuPosition?.left,
              visibility: linkMenuPosition === null ? 'hidden' : 'visible',
            }}
            onKeyDown={handleLinkMenuKeyDown}
            onBlur={(event) => {
              const next = event.relatedTarget;

              if (next instanceof Node && event.currentTarget.contains(next)) {
                return;
              }

              closeLinkMenu();
            }}
          >
            {linkEntityId === null ? null : (
              <button
                type="button"
                role="menuitem"
                className="wc-menu__item"
                onClick={handleLinkMenuOpen}
              >
                <span className="wc-menu__item-label">
                  {messages.entities.editor.linkOpen}
                </span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="wc-menu__item"
              onClick={handleLinkMenuRemove}
            >
              <span className="wc-menu__item-label">
                {messages.entities.editor.linkRemove}
              </span>
            </button>
          </div>
        )}
      </div>

      {!readOnly && hint !== undefined ? (
        <p className="wc-field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}

      {readOnly || entityLinks !== 'enabled' ? null : (
        <LinkDialog
          open={linkOpen}
          candidates={candidates}
          onSelect={handleSelectLink}
          onClose={() => {
            setLinkOpen(false);
          }}
        />
      )}
    </div>
  );
}
