import { useId, useMemo, useRef, useState, type MouseEvent } from 'react';

import {
  ENTITY_NAME_MAX_LENGTH,
  ENTITY_SUMMARY_MAX_LENGTH,
  type EntityDetail,
  type EntityStatus,
} from '../../../shared/contracts/entities';
import type { EntityTypeSummary } from '../../../shared/contracts/entity-types';
import { buildImagePrompt } from '../../../shared/entities/image-prompt';
import { Badge, type BadgeTone } from '../badge';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { IconButton } from '../icon-button';
import { Menu } from '../menu';
import { TextAreaField } from '../text-area-field';
import { TextField } from '../text-field';
import { TypeIcon } from './type-icon';
import { useI18n } from '../../i18n/provider';

export type DocumentMode = 'read' | 'edit';
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

type ImagePromptCopyState = 'idle' | 'copied' | 'error';

export interface EntityDocumentHeaderProps {
  readonly entity: EntityDetail;
  readonly type: EntityTypeSummary;
  readonly mode: DocumentMode;
  readonly saveState: SaveState;
  readonly name: string;
  readonly aliasesText: string;
  readonly summary: string;
  readonly status: EntityStatus;
  readonly nameError?: string | undefined;
  readonly favoritePending: boolean;
  readonly duplicatePending: boolean;
  readonly nameId: string;
  readonly onEdit: () => void;
  readonly onDone: () => void;
  readonly onSaveNow: () => void;
  readonly onToggleFavorite: () => void;
  readonly onDuplicate: () => void;
  /** El historial está montado en la página; el menú lo refleja y lo alterna. */
  readonly historyOpen: boolean;
  readonly onToggleHistory: () => void;
  readonly onDelete: () => void;
  readonly onChangeName: (value: string) => void;
  readonly onChangeAliases: (value: string) => void;
  readonly onChangeSummary: (value: string) => void;
}

const STATUS_TONES: Readonly<Record<EntityStatus, BadgeTone>> = {
  active: 'success',
  draft: 'warning',
  archived: 'neutral',
};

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
 * Cabecera del documento de una ficha.
 *
 * En lectura muestra el tipo, el estado, el título, los alias y el resumen como
 * texto; en edición sustituye alias y resumen por sus campos y añade «Guardar
 * ahora» y «Listo». El estado de guardado es una región viva siempre montada.
 * El clic en el título es solo un atajo de ratón: el camino accesible es
 * «Editar».
 */
export function EntityDocumentHeader({
  entity,
  type,
  mode,
  saveState,
  name,
  aliasesText,
  summary,
  status,
  nameError,
  favoritePending,
  duplicatePending,
  nameId,
  onEdit,
  onDone,
  onSaveNow,
  onToggleFavorite,
  onDuplicate,
  historyOpen,
  onToggleHistory,
  onDelete,
  onChangeName,
  onChangeAliases,
  onChangeSummary,
}: EntityDocumentHeaderProps) {
  const { messages, formats } = useI18n();
  const aliases = aliasesText
    .split(',')
    .map((alias) => alias.trim())
    .filter((alias) => alias.length > 0);
  const summaryText = summary.trim();
  const title =
    name.trim().length > 0 ? name : messages.entities.detail.untitled;
  const saveLabel =
    saveState === 'saving'
      ? messages.entities.detail.saving
      : saveState === 'dirty'
        ? messages.entities.detail.unsaved
        : saveState === 'error'
          ? messages.entities.detail.saveFailedShort
          : messages.entities.detail.saved;

  const [isImagePromptOpen, setIsImagePromptOpen] = useState(false);
  const [imagePromptCopyState, setImagePromptCopyState] =
    useState<ImagePromptCopyState>('idle');
  const imagePromptTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imagePromptId = useId();
  // El prompt se compone solo desde la ficha y el tipo ya cargados, sin usar
  // el borrador en edición ni resolver referencias (limitación conocida).
  const imagePrompt = useMemo(
    () => buildImagePrompt({ entity, entityType: type }),
    [entity, type],
  );

  // Si el prompt cambia (p. ej. un guardado en segundo plano actualiza la
  // ficha), la confirmación o el error de copia ya no le corresponden. Se
  // ajusta durante el render (patrón recomendado por React para derivar
  // estado de un valor anterior) en lugar de un efecto con setState.
  const [previousImagePrompt, setPreviousImagePrompt] = useState(imagePrompt);

  if (previousImagePrompt !== imagePrompt) {
    setPreviousImagePrompt(imagePrompt);
    setImagePromptCopyState('idle');
  }

  const handleOpenImagePrompt = (): void => {
    setImagePromptCopyState('idle');
    setIsImagePromptOpen(true);
  };

  const handleCloseImagePrompt = (): void => {
    setIsImagePromptOpen(false);
    setImagePromptCopyState('idle');
  };

  const focusImagePromptForManualCopy = (): void => {
    const textarea = imagePromptTextareaRef.current;

    textarea?.focus();
    textarea?.select();
  };

  const handleCopyImagePrompt = async (): Promise<void> => {
    if (typeof navigator.clipboard?.writeText !== 'function') {
      setImagePromptCopyState('error');
      focusImagePromptForManualCopy();
      return;
    }

    try {
      await navigator.clipboard.writeText(imagePrompt);
      setImagePromptCopyState('copied');
    } catch {
      setImagePromptCopyState('error');
      focusImagePromptForManualCopy();
    }
  };

  const handleTitleClick = (event: MouseEvent<HTMLHeadingElement>): void => {
    if (mode !== 'read') {
      return;
    }

    const selection = window.getSelection();

    if (selection !== null && !selection.isCollapsed) {
      return;
    }

    // Solo se evita el atajo si el clic venía de un enlace u otro control
    // dentro del título; hoy el título solo contiene texto.
    event.preventDefault();
    onEdit();
  };

  return (
    <header className="wc-document-header" data-mode={mode}>
      <div className="wc-document-header__top">
        <div className="wc-document-header__badges">
          <Badge tone="neutral">
            <TypeIcon name={type.icon} className="wc-badge__icon" />
            {type.name}
          </Badge>
          {status !== 'active' ? (
            <Badge tone={STATUS_TONES[status]}>
              {messages.entities.status[status]}
            </Badge>
          ) : null}
        </div>

        <div className="wc-document-header__actions">
          <p
            className={`wc-save-state wc-save-state--${saveState}`}
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {saveLabel}
          </p>
          <Button
            className="wc-document-header__favorite"
            variant="secondary"
            size="sm"
            aria-pressed={entity.isFavorite}
            aria-label={
              entity.isFavorite
                ? messages.entities.card.unfavorite
                : messages.entities.card.favorite
            }
            disabled={favoritePending}
            onClick={onToggleFavorite}
          >
            <span className="wc-document-header__star" aria-hidden="true">
              {entity.isFavorite ? '★' : '☆'}
            </span>
          </Button>
          {mode === 'read' ? (
            <IconButton
              id="wc-entity-edit-trigger"
              label={messages.entities.detail.edit}
              tooltip={messages.entities.detail.edit}
              icon={<EditIcon />}
              variant="secondary"
              size="sm"
              onClick={onEdit}
            />
          ) : (
            <>
              <Button
                variant="secondary"
                size="sm"
                aria-keyshortcuts="Control+S"
                onClick={onSaveNow}
              >
                {messages.entities.detail.save}
              </Button>
              <Button variant="primary" size="md" onClick={onDone}>
                {messages.entities.detail.done}
              </Button>
            </>
          )}
          <Menu
            label={messages.entities.detail.menuLabel}
            triggerTooltip={messages.entities.detail.menuLabel}
            align="end"
            checkable
            items={[
              {
                id: 'history',
                label: messages.entities.history.title,
                role: 'menuitemcheckbox',
                checked: historyOpen,
                onSelect: onToggleHistory,
              },
              {
                id: 'generate-image-prompt',
                label: messages.entities.detail.generateImagePrompt,
                onSelect: handleOpenImagePrompt,
              },
              {
                id: 'duplicate',
                label: messages.entities.detail.duplicate,
                disabled: duplicatePending,
                onSelect: onDuplicate,
              },
              {
                id: 'delete-entity',
                label: messages.entities.detail.delete,
                tone: 'danger',
                onSelect: onDelete,
              },
            ]}
          />
        </div>
      </div>

      <h2
        className="wc-document-header__title"
        data-editable={mode === 'read' ? 'true' : undefined}
        data-untitled={name.trim().length === 0 ? 'true' : undefined}
        onClick={handleTitleClick}
      >
        {title}
      </h2>

      {mode === 'read' ? (
        <>
          {aliases.length > 0 ? (
            <p className="wc-document-header__aliases">
              {messages.entities.detail.aliasLine(formats.formatList(aliases))}
            </p>
          ) : null}
          {summaryText.length > 0 ? (
            <p className="wc-document-header__summary">{summaryText}</p>
          ) : null}
        </>
      ) : (
        <div className="wc-document-header__fields">
          <TextField
            id={nameId}
            label={messages.entities.detail.nameLabel}
            value={name}
            maxLength={ENTITY_NAME_MAX_LENGTH}
            required
            error={nameError}
            onChange={(event) => {
              onChangeName(event.target.value);
            }}
          />
          <TextField
            label={messages.entities.detail.aliasesLabel}
            hint={messages.entities.detail.aliasesHint}
            value={aliasesText}
            onChange={(event) => {
              onChangeAliases(event.target.value);
            }}
          />
          <TextAreaField
            label={messages.entities.detail.summaryLabel}
            placeholder={messages.entities.detail.summaryPlaceholder}
            value={summary}
            maxLength={ENTITY_SUMMARY_MAX_LENGTH}
            rows={2}
            onChange={(event) => {
              onChangeSummary(event.target.value);
            }}
          />
        </div>
      )}

      <p className="wc-document-header__meta">
        <time dateTime={new Date(entity.updatedAt).toISOString()}>
          {messages.entities.card.updated(formats.formatDate(entity.updatedAt))}
        </time>
      </p>

      <Dialog
        open={isImagePromptOpen}
        onClose={handleCloseImagePrompt}
        title={messages.entities.detail.imagePromptTitle}
        actions={
          <>
            <Button variant="ghost" onClick={handleCloseImagePrompt}>
              {messages.entities.detail.close}
            </Button>
            <Button
              variant="primary"
              data-autofocus
              onClick={() => {
                void handleCopyImagePrompt();
              }}
            >
              {messages.entities.detail.imagePromptCopy}
            </Button>
          </>
        }
      >
        <div className="wc-field">
          <label className="wc-field__label" htmlFor={imagePromptId}>
            {messages.entities.detail.imagePromptLabel}
          </label>
          <textarea
            ref={imagePromptTextareaRef}
            id={imagePromptId}
            className="wc-field__control wc-field__control--area"
            value={imagePrompt}
            readOnly
            rows={10}
          />
        </div>
        <p role="status" aria-live="polite" aria-atomic="true">
          {imagePromptCopyState === 'copied'
            ? messages.entities.detail.imagePromptCopied
            : imagePromptCopyState === 'error'
              ? messages.entities.detail.imagePromptCopyError
              : ''}
        </p>
      </Dialog>
    </header>
  );
}
