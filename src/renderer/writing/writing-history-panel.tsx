/**
 * Historial de versiones del capítulo activo.
 *
 * Es la sección de la vista de Escritura que permite consultar, guardar y
 * restaurar versiones de un capítulo sin bloquear el autoguardado. Solo pide
 * metadatos y una vista previa recortada: el documento completo nunca llega al
 * renderer; restaurar delega en el proceso principal.
 *
 * La carga se difiere con `setTimeout(0)` y se identifica por clave de
 * capítulo para descartar respuestas tardías al cambiar de capítulo. El estado
 * «cargando» se deriva en render porque el efecto nunca fija estado de forma
 * síncrona; un refresco silencioso conserva la lista montada para no perder el
 * foco del usuario.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  WRITING_VERSION_LABEL_MAX_LENGTH,
  WRITING_VERSION_LIST_LIMIT_MAX,
  type WritingChapterVersionSummary,
  type WritingVersionOrigin,
} from '../../shared/contracts/writing';
import { Badge, type BadgeTone } from '../components/badge';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { DisclosureSection } from '../components/disclosure-section';
import { Skeleton, SkeletonText } from '../components/skeleton';
import { TextField } from '../components/text-field';
import { useI18n } from '../i18n/provider';

export interface WritingHistoryPanelProps {
  /** Mundo abierto; null deshabilita el panel. */
  readonly worldId: string | null;
  /** Capítulo activo; null deshabilita el panel. */
  readonly chapterId: string | null;
  /** Deshabilita guardar y restaurar mientras la vista está ocupada o el autoguardado falló. */
  readonly disabled?: boolean;
  /**
   * Fuerza el autoguardado pendiente antes de guardar o restaurar.
   *
   * Resuelve si el capítulo quedó realmente guardado: con `false` no se abre
   * ninguna acción destructiva y el error del autoguardado se anuncia.
   */
  readonly onBeforeAction: () => Promise<boolean>;
  /** Tras restaurar: la vista recarga el capítulo activo. */
  readonly onRestored: () => void;
  /** Anuncia un resultado en la región aria-live de la vista. */
  readonly onNotify: (message: string) => void;
}

/** Estado de la lectura del historial. */
type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

const ORIGIN_TONES: Readonly<Record<WritingVersionOrigin, BadgeTone>> = {
  auto: 'neutral',
  manual: 'accent',
  restore: 'warning',
};

/** Clave estable de capítulo: mundo y capítulo nunca se mezclan. */
function chapterKey(worldId: string, chapterId: string): string {
  return `${worldId}\u0000${chapterId}`;
}

/**
 * Historial del capítulo con vista previa y restauración.
 *
 * La sección arranca plegada como el historial de una ficha: no pide nada a la
 * API hasta que la persona usuaria la abre. Guardar y restaurar fuerzan antes
 * el autoguardado pendiente para que la versión no se cree sobre texto viejo.
 */
export function WritingHistoryPanel({
  worldId,
  chapterId,
  disabled = false,
  onBeforeAction,
  onRestored,
  onNotify,
}: WritingHistoryPanelProps) {
  const { messages, formats } = useI18n();
  const history = messages.writing.history;
  const api = window.worldCraft.writing;

  const [open, setOpen] = useState(false);
  // Última lectura y capítulo al que pertenece. El estado «cargando» inicial
  // se deriva en render cuando la clave no coincide, sin setState en efecto.
  const [loadState, setLoadState] = useState<{
    readonly key: string | null;
    readonly status: LoadStatus;
  }>({ key: null, status: 'idle' });
  const [versions, setVersions] = useState<
    readonly WritingChapterVersionSummary[]
  >([]);
  const [loadToken, setLoadToken] = useState(0);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveLabel, setSaveLabel] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [restoreTarget, setRestoreTarget] =
    useState<WritingChapterVersionSummary | null>(null);
  const [restorePending, setRestorePending] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  // Token de la última lectura: solo la respuesta más reciente escribe estado.
  const requestRef = useRef(0);
  // Guardia síncrona de las acciones que esperan al autoguardado: el estado de
  // React llega tarde a un doble clic.
  const openingRef = useRef(false);
  // Guardia síncrona del envío de la versión: un doble Enter o doble clic no
  // debe crear dos versiones antes de que React repinte el botón ocupado.
  const savingRef = useRef(false);

  const currentKey =
    worldId === null || chapterId === null
      ? null
      : chapterKey(worldId, chapterId);
  const status: LoadStatus = !open
    ? 'idle'
    : loadState.key === currentKey
      ? loadState.status
      : 'loading';

  const load = useCallback(async (): Promise<void> => {
    if (worldId === null || chapterId === null) {
      return;
    }

    const key = chapterKey(worldId, chapterId);
    requestRef.current += 1;
    const request = requestRef.current;
    const result = await api.listVersions({
      worldId,
      chapterId,
      limit: WRITING_VERSION_LIST_LIMIT_MAX,
    });

    if (request !== requestRef.current) {
      return;
    }

    if (!result.ok) {
      setLoadState({ key, status: 'error' });
      return;
    }

    setVersions(result.data);
    setLoadState({ key, status: 'ready' });
  }, [api, chapterId, worldId]);

  useEffect(() => {
    if (!open || worldId === null || chapterId === null) {
      return;
    }

    // Difiero la carga para no fijar estado de forma síncrona en el efecto
    // (mismo patrón que la lista de capítulos de la vista).
    const timer = window.setTimeout(() => {
      void load();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      // Cambiar de capítulo o cerrar la sección invalida la lectura en vuelo:
      // su respuesta ya no puede pisar la del capítulo nuevo.
      requestRef.current += 1;
    };
  }, [load, loadToken, open, worldId, chapterId]);

  const retry = (): void => {
    if (currentKey !== null) {
      // Reintentar sí marca «cargando»: es una acción de la persona usuaria y
      // el esqueleto comunica que hay una lectura nueva en curso.
      setLoadState({ key: currentKey, status: 'loading' });
    }

    setLoadToken((current) => current + 1);
  };

  /**
   * Fuerza el autoguardado pendiente y después ejecuta la acción pedida.
   *
   * Se aborta si el guardado no termina bien: restaurar o versionar sobre un
   * borrador sin guardar lo descartaría (y el borrador viejo volvería a
   * escribirse encima). El disparador no se deshabilita mientras se guarda:
   * deshabilitar el botón enfocado mueve el foco a `<body>` y el diálogo ya no
   * podría devolverlo al cerrar. El bloqueo contra dobles clics vive en una ref
   * síncrona.
   */
  const requestOpen = async (action: () => void): Promise<void> => {
    if (openingRef.current || disabled) {
      return;
    }

    openingRef.current = true;

    let saved = false;

    try {
      saved = await onBeforeAction();
    } catch {
      // Un rechazo inesperado deja `saved` en false: no se abre la acción.
    } finally {
      openingRef.current = false;
    }

    if (!saved) {
      onNotify(history.unsavedError);
      return;
    }

    action();
  };

  const submitSave = async (): Promise<void> => {
    if (savingRef.current || worldId === null || chapterId === null) {
      return;
    }

    const label = saveLabel.trim();

    if (label.length === 0) {
      setSaveError(history.saveDialog.required);
      return;
    }

    if (label.length > WRITING_VERSION_LABEL_MAX_LENGTH) {
      setSaveError(
        history.saveDialog.tooLong(
          formats.formatNumber(WRITING_VERSION_LABEL_MAX_LENGTH),
        ),
      );
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setSaveError(null);

    try {
      const result = await api.createVersion({ worldId, chapterId, label });

      if (!result.ok) {
        setSaveError(history.saveDialog.error);
        return;
      }

      if (!result.data.created) {
        setSaveError(
          result.data.reason === 'manual-limit'
            ? history.saveDialog.limit
            : history.saveDialog.missing,
        );
        return;
      }

      // La versión devuelta ya es un resumen válido: se antepone sin pedir la
      // lista otra vez. Una segunda lectura competiría con el autoguardado que
      // aún vacía su cola y era el bucle que bloqueaba el panel.
      const createdVersion = result.data.version;

      setVersions((current) => [createdVersion, ...current]);
      setSaveOpen(false);
      setSaveLabel('');
      onNotify(history.saveDialog.success);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const submitRestore = async (): Promise<void> => {
    if (
      restoreTarget === null ||
      restorePending ||
      worldId === null ||
      chapterId === null
    ) {
      return;
    }

    setRestorePending(true);
    setRestoreError(null);
    const result = await api.restoreVersion({
      worldId,
      chapterId,
      versionId: restoreTarget.id,
    });
    setRestorePending(false);

    if (!result.ok) {
      setRestoreError(history.restoreDialog.error);
      return;
    }

    if (!result.data.restored) {
      setRestoreError(
        result.data.reason === 'unchanged'
          ? history.restoreDialog.unchanged
          : history.restoreDialog.missing,
      );
      return;
    }

    setRestoreTarget(null);
    onNotify(history.restoreDialog.success);
    onRestored();
    setLoadToken((current) => current + 1);
  };

  // Después de los hooks: sin mundo o sin capítulo no hay historial que pedir.
  if (worldId === null || chapterId === null) {
    return null;
  }

  const meta =
    status === 'ready'
      ? formats.plural(versions.length, history.count)
      : undefined;
  const maxLabel = formats.formatNumber(WRITING_VERSION_LABEL_MAX_LENGTH);

  return (
    <DisclosureSection
      id="wc-writing-section-history"
      title={history.title}
      open={open}
      onToggle={(next) => {
        setOpen(next);
      }}
      meta={meta}
      actions={
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={() => {
            void requestOpen(() => {
              setSaveLabel('');
              setSaveError(null);
              setSaveOpen(true);
            });
          }}
        >
          {history.save}
        </Button>
      }
    >
      {status === 'loading' || status === 'idle' ? (
        <div className="wc-history__loading" aria-busy="true">
          <span className="wc-visually-hidden">{history.loading}</span>
          <SkeletonText lines={3} />
          <Skeleton width="40%" height="1rem" />
        </div>
      ) : status === 'error' ? (
        <div className="wc-alert wc-alert--inline" role="alert">
          <p>{history.loadError}</p>
          <div className="wc-alert__actions">
            <Button variant="secondary" size="sm" onClick={retry}>
              {history.retry}
            </Button>
          </div>
        </div>
      ) : versions.length === 0 ? (
        <>
          <p className="wc-history__empty">{history.empty}</p>
          <p className="wc-history__note">{history.emptyDescription}</p>
        </>
      ) : (
        <ul className="wc-history-list" aria-label={history.listLabel}>
          {versions.map((version) => {
            const date = formats.formatDateTime(version.createdAt);
            const preview = version.textPreview.trim();

            return (
              <li className="wc-history-item" key={version.id}>
                <div className="wc-history-item__head">
                  <Badge tone={ORIGIN_TONES[version.origin]}>
                    {history.origins[version.origin]}
                  </Badge>
                  {version.label === null ? null : (
                    <span className="wc-history-item__label">
                      {version.label}
                    </span>
                  )}
                  <time
                    className="wc-history-item__date"
                    dateTime={new Date(version.createdAt).toISOString()}
                  >
                    {date}
                  </time>
                </div>
                <p className="wc-history-item__preview">
                  {preview.length === 0 ? history.previewEmpty : preview}
                </p>
                <div className="wc-history-item__actions">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    aria-label={history.restoreNamed(version.label, date)}
                    onClick={() => {
                      void requestOpen(() => {
                        setRestoreError(null);
                        setRestoreTarget(version);
                      });
                    }}
                  >
                    {history.restore}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="wc-history__retention">{history.retention}</p>

      {saveOpen ? (
        <Dialog
          open
          onClose={() => {
            if (!saving) {
              setSaveOpen(false);
              setSaveError(null);
            }
          }}
          title={history.saveDialog.title}
          dismissible={!saving}
          busy={saving}
          actions={
            <>
              <Button
                variant="ghost"
                data-autofocus
                disabled={saving}
                onClick={() => {
                  setSaveOpen(false);
                  setSaveError(null);
                }}
              >
                {history.saveDialog.cancel}
              </Button>
              <Button
                variant="primary"
                loading={saving}
                onClick={() => {
                  void submitSave();
                }}
              >
                {history.saveDialog.submit}
              </Button>
            </>
          }
        >
          <p className="wc-dialog__lead">{history.saveDialog.lead}</p>
          <TextField
            label={history.saveDialog.label}
            hint={history.saveDialog.hint(maxLabel)}
            error={saveError ?? undefined}
            required
            autoFocusOnOpen
            maxLength={WRITING_VERSION_LABEL_MAX_LENGTH}
            value={saveLabel}
            onChange={(event) => {
              setSaveLabel(event.currentTarget.value);
              setSaveError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void submitSave();
              }
            }}
          />
        </Dialog>
      ) : null}

      {restoreTarget !== null ? (
        <Dialog
          open
          onClose={() => {
            if (!restorePending) {
              setRestoreTarget(null);
              setRestoreError(null);
            }
          }}
          title={history.restoreDialog.title(
            formats.formatDateTime(restoreTarget.createdAt),
          )}
          dismissible={!restorePending}
          busy={restorePending}
          actions={
            <>
              <Button
                variant="ghost"
                data-autofocus
                disabled={restorePending}
                onClick={() => {
                  setRestoreTarget(null);
                  setRestoreError(null);
                }}
              >
                {history.restoreDialog.cancel}
              </Button>
              <Button
                variant="primary"
                loading={restorePending}
                onClick={() => {
                  void submitRestore();
                }}
              >
                {history.restoreDialog.submit}
              </Button>
            </>
          }
        >
          <p className="wc-dialog__lead">{history.restoreDialog.lead}</p>
          <div
            className="wc-history-preview"
            role="region"
            tabIndex={0}
            aria-label={history.restoreDialog.previewLabel}
          >
            {restoreTarget.textPreview.trim().length === 0
              ? history.previewEmpty
              : restoreTarget.textPreview}
          </div>
          {restoreError === null ? null : (
            <p className="wc-field__error" role="alert">
              {restoreError}
            </p>
          )}
        </Dialog>
      ) : null}
    </DisclosureSection>
  );
}
