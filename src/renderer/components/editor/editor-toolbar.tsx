/**
 * Barra del editor enriquecido con dos variantes.
 *
 * La variante por defecto es la barra mínima de las descripciones de ficha:
 * negrita, cursiva, menú «Formato», enlace y mención. La variante de novela
 * concentra en una sola fila los controles primarios (estilo de bloque, marcas
 * y listas), admite controles extra de la página (las acciones de diálogo y
 * verso del capítulo) y deja los secundarios (cita y quitar formato) en un menú
 * «⋯».
 *
 * Las acciones avanzadas reutilizan el primitivo `Menu` con disparador
 * etiquetado e ítems marcables. Los enlaces internos no se gestionan aquí: el
 * menú contextual del editor los abre o los quita sobre el texto enlazado.
 */
import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { ReactNode } from 'react';

import { useMessages } from '../../i18n/provider';
import { IconButton } from '../icon-button';
import { Menu, type MenuItem } from '../menu';

export type EntityLinkMode = 'enabled' | 'disabled' | 'off';

/** Variante visual de la barra: completa o fila fina del capítulo. */
export type EditorToolbarVariant = 'default' | 'novel';

export interface EditorToolbarProps {
  readonly editor: Editor | null;
  readonly disabled: boolean;
  readonly entityLinks: EntityLinkMode;
  readonly onOpenLink: () => void;
  readonly onInsertMention: () => void;
  /** Se llama al abrir cualquier menú para cerrar el selector de menciones. */
  readonly onMenuOpen: () => void;
  /** `default`, la barra de las descripciones; `novel`, la fila del capítulo. */
  readonly variant?: EditorToolbarVariant;
  /** Controles propios de la página, solo en la variante de novela. */
  readonly extraControls?: ReactNode;
  /**
   * Inserta un separador de escena en el capítulo; lo aporta `WritingEditor` o
   * la página del capítulo. Sin él, el ítem del menú se deshabilita.
   */
  readonly onInsertSceneSeparator?: (() => void) | undefined;
}

function ChevronIcon() {
  return (
    <svg
      className="wc-menu__chevron"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m6 8 4 4 4-4" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.2-2.2a3.5 3.5 0 0 0-5-5L9.5 5.5" />
      <path d="M11.5 8.5a3.5 3.5 0 0 0-5 0l-2.2 2.2a3.5 3.5 0 0 0 5 5l1.2-1.2" />
    </svg>
  );
}

/** Icono de lista con viñetas: puntos y líneas de texto. */
function BulletListIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="4.5" cy="5.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="14.5" r="1" fill="currentColor" stroke="none" />
      <path d="M8.5 5.5h7M8.5 10h7M8.5 14.5h7" />
    </svg>
  );
}

/** Icono de lista numerada: cifras pequeñas y líneas de texto. */
function OrderedListIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M9 5.5h6.5M9 10h6.5M9 14.5h6.5" />
      <text
        x="4.5"
        y="7"
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
        fontSize="5.5"
      >
        1
      </text>
      <text
        x="4.5"
        y="11.5"
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
        fontSize="5.5"
      >
        2
      </text>
      <text
        x="4.5"
        y="16"
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
        fontSize="5.5"
      >
        3
      </text>
    </svg>
  );
}

/**
 * Envuelve la selección con comillas angulares («»), sin duplicar las que ya
 * estén presentes en el texto o en sus bordes. La inserción es un paso propio
 * del historial de deshacer.
 */
function insertGuillemets(editor: Editor): void {
  const { from, to, empty, $from, $to } = editor.state.selection;

  if (empty || !$from.parent.inlineContent || !$to.parent.inlineContent) {
    return;
  }

  const { doc, schema } = editor.state;
  const selected = doc.textBetween(from, to);
  const before = from > 0 ? doc.textBetween(from - 1, from) : '';
  const after = to < doc.content.size ? doc.textBetween(to, to + 1) : '';
  const transaction = editor.state.tr;

  // Cada acción es su propio paso de deshacer: no se funde con la edición
  // anterior ni con la siguiente pulsación del botón.
  closeHistory(transaction);

  // De atrás hacia delante: las posiciones menores no se desplazan. Cada
  // comilla solo se añade si ni el texto ni su borde ya la tienen.
  if (!selected.endsWith('»') && after !== '»') {
    transaction.insert(to, schema.text('»'));
  }

  if (!selected.startsWith('«') && before !== '«') {
    transaction.insert(from, schema.text('«'));
  }

  // Sin cambios no se despacha: un paso vacío ensuciaría el historial.
  if (transaction.docChanged) {
    editor.view.dispatch(transaction);
  }

  editor.view.focus();
}

/** Barra de herramientas del editor enriquecido. */
export function EditorToolbar({
  editor,
  disabled,
  entityLinks,
  onOpenLink,
  onInsertMention,
  onMenuOpen,
  variant = 'default',
  extraControls,
  onInsertSceneSeparator,
}: EditorToolbarProps) {
  const messages = useMessages();
  const controlsDisabled = disabled || editor === null;
  const linksDisabled = controlsDisabled || entityLinks === 'disabled';
  const headingLevel = ([1, 2, 3] as const).find(
    (level) => editor?.isActive('heading', { level }) === true,
  );
  // Las comillas angulares solo tienen sentido sobre texto seleccionado.
  const selection = editor?.state.selection;
  const canQuote =
    selection !== undefined &&
    !selection.empty &&
    selection.$from.parent.inlineContent &&
    selection.$to.parent.inlineContent;

  /** Cierra el selector de menciones cuando cualquier menú se abre. */
  const handleMenuOpenChange = (open: boolean): void => {
    if (open) {
      onMenuOpen();
    }
  };

  /** Estilos de bloque: los comparten el menú «Formato» y el de estilo. */
  const blockStyleItems: readonly MenuItem[] = [
    {
      id: 'paragraph',
      label: messages.entities.editor.paragraph,
      role: 'menuitemradio',
      checked: editor?.isActive('heading') !== true,
      onSelect: () => {
        editor?.chain().focus().setParagraph().run();
      },
    },
    {
      id: 'heading-1',
      label: messages.entities.editor.heading1,
      role: 'menuitemradio',
      checked: editor?.isActive('heading', { level: 1 }) ?? false,
      onSelect: () => {
        editor?.chain().focus().setHeading({ level: 1 }).run();
      },
    },
    {
      id: 'heading-2',
      label: messages.entities.editor.heading2,
      role: 'menuitemradio',
      checked: editor?.isActive('heading', { level: 2 }) ?? false,
      onSelect: () => {
        editor?.chain().focus().setHeading({ level: 2 }).run();
      },
    },
    {
      id: 'heading-3',
      label: messages.entities.editor.heading3,
      role: 'menuitemradio',
      checked: editor?.isActive('heading', { level: 3 }) ?? false,
      onSelect: () => {
        editor?.chain().focus().setHeading({ level: 3 }).run();
      },
    },
  ];

  /** Menú completo de la variante por defecto. */
  const formatItems: readonly MenuItem[] = [
    ...blockStyleItems,
    {
      id: 'bullet-list',
      label: messages.entities.editor.bulletList,
      role: 'menuitemcheckbox',
      checked: editor?.isActive('bulletList') ?? false,
      separatorBefore: true,
      onSelect: () => {
        editor?.chain().focus().toggleBulletList().run();
      },
    },
    {
      id: 'ordered-list',
      label: messages.entities.editor.orderedList,
      role: 'menuitemcheckbox',
      checked: editor?.isActive('orderedList') ?? false,
      onSelect: () => {
        editor?.chain().focus().toggleOrderedList().run();
      },
    },
    {
      id: 'quote',
      label: messages.entities.editor.quote,
      role: 'menuitemcheckbox',
      checked: editor?.isActive('blockquote') ?? false,
      onSelect: () => {
        editor?.chain().focus().toggleBlockquote().run();
      },
    },
  ];

  /** Acciones secundarias del menú «⋯» de la variante de novela. */
  const moreItems: readonly MenuItem[] = [
    {
      id: 'quote',
      label: messages.entities.editor.quote,
      role: 'menuitemcheckbox',
      checked: editor?.isActive('blockquote') ?? false,
      onSelect: () => {
        editor?.chain().focus().toggleBlockquote().run();
      },
    },
    {
      id: 'strike',
      label: messages.entities.editor.strike,
      role: 'menuitemcheckbox',
      checked: editor?.isActive('strike') ?? false,
      // Hasta que el esquema declare la marca (#414/#415) el ítem se pinta
      // deshabilitado en lugar de romper el menú.
      disabled: editor?.schema.marks.strike === undefined,
      onSelect: () => {
        // Además del estado deshabilitado, la acción se protege por si el
        // esquema pierde la marca entre el render y la pulsación.
        if (editor?.schema.marks.strike === undefined) {
          return;
        }

        editor.chain().focus().toggleStrike().run();
      },
    },
    {
      id: 'guillemets',
      label: messages.entities.editor.guillemets,
      separatorBefore: true,
      disabled: !canQuote,
      onSelect: () => {
        if (editor !== null) {
          insertGuillemets(editor);
        }
      },
    },
    {
      id: 'scene-separator',
      label: messages.entities.editor.sceneSeparator,
      // La página aún no pasa el callback (#416): se muestra deshabilitado.
      disabled: onInsertSceneSeparator === undefined,
      onSelect: () => {
        onInsertSceneSeparator?.();
      },
    },
    {
      id: 'clear-format',
      label: messages.entities.editor.clearFormat,
      separatorBefore: true,
      onSelect: () => {
        editor?.chain().focus().unsetAllMarks().clearNodes().run();
      },
    },
  ];

  /** Marcas compartidas por las dos variantes. */
  const boldButton = (
    <IconButton
      label={messages.entities.editor.bold}
      icon={
        <span
          className="wc-editor__glyph wc-editor__glyph--bold"
          data-glyph={messages.entities.editor.boldShort}
          aria-hidden="true"
        />
      }
      pressed={editor?.isActive('bold') ?? false}
      disabled={controlsDisabled}
      onClick={() => {
        editor?.chain().focus().toggleBold().run();
      }}
    />
  );
  const italicButton = (
    <IconButton
      label={messages.entities.editor.italic}
      icon={
        <span
          className="wc-editor__glyph wc-editor__glyph--italic"
          data-glyph={messages.entities.editor.italicShort}
          aria-hidden="true"
        />
      }
      pressed={editor?.isActive('italic') ?? false}
      disabled={controlsDisabled}
      onClick={() => {
        editor?.chain().focus().toggleItalic().run();
      }}
    />
  );
  /** Enlace y mención: el mismo par en ambas variantes, ausente con `off`. */
  const linkControls =
    entityLinks === 'off' ? null : (
      <>
        <IconButton
          label={messages.entities.editor.link}
          icon={<LinkIcon />}
          disabled={linksDisabled}
          onClick={onOpenLink}
        />
        <IconButton
          label={messages.entities.editor.mention}
          tooltip={messages.entities.editor.mentionHint}
          icon={
            // El glifo `@` es un símbolo tipográfico decorativo, no texto de
            // interfaz: el nombre accesible lo aporta `mention`.
            <span
              className="wc-editor__glyph"
              data-glyph="@"
              aria-hidden="true"
            />
          }
          disabled={linksDisabled}
          onClick={onInsertMention}
        />
      </>
    );

  return (
    <div
      className="wc-editor__toolbar"
      role="toolbar"
      aria-label={messages.entities.editor.label}
      data-variant={variant}
    >
      {variant === 'novel' ? (
        <>
          <Menu
            label={messages.entities.editor.styleMenu}
            triggerIcon={
              <span
                className="wc-editor__glyph"
                data-glyph={
                  headingLevel === undefined
                    ? '¶'
                    : messages.entities.editor.headingShort(headingLevel)
                }
                aria-hidden="true"
              />
            }
            triggerClassName="wc-editor__format-trigger"
            disabled={controlsDisabled}
            checkable
            onOpenChange={handleMenuOpenChange}
            items={blockStyleItems}
          />
          <span className="wc-editor__divider" aria-hidden="true" />
          {boldButton}
          {italicButton}
          <span className="wc-editor__divider" aria-hidden="true" />
          <IconButton
            label={messages.entities.editor.bulletList}
            icon={<BulletListIcon />}
            pressed={editor?.isActive('bulletList') ?? false}
            disabled={controlsDisabled}
            onClick={() => {
              editor?.chain().focus().toggleBulletList().run();
            }}
          />
          <IconButton
            label={messages.entities.editor.orderedList}
            icon={<OrderedListIcon />}
            pressed={editor?.isActive('orderedList') ?? false}
            disabled={controlsDisabled}
            onClick={() => {
              editor?.chain().focus().toggleOrderedList().run();
            }}
          />
          {extraControls === undefined ? null : (
            <>
              <span className="wc-editor__divider" aria-hidden="true" />
              {extraControls}
            </>
          )}
          {linkControls === null ? null : (
            <>
              <span className="wc-editor__divider" aria-hidden="true" />
              {linkControls}
            </>
          )}
          <span className="wc-editor__divider" aria-hidden="true" />
          <Menu
            label={messages.entities.editor.moreOptions}
            disabled={controlsDisabled}
            checkable
            onOpenChange={handleMenuOpenChange}
            items={moreItems}
          />
        </>
      ) : (
        <>
          {boldButton}
          {italicButton}
          <span className="wc-editor__divider" aria-hidden="true" />
          <Menu
            label={messages.entities.editor.formatMenu}
            className="wc-editor__format"
            triggerContent={
              <>
                <span>{messages.entities.editor.format}</span>
                <ChevronIcon />
              </>
            }
            triggerClassName="wc-editor__format-trigger"
            disabled={controlsDisabled}
            checkable
            onOpenChange={handleMenuOpenChange}
            items={formatItems}
          />
          {linkControls}
        </>
      )}
    </div>
  );
}
