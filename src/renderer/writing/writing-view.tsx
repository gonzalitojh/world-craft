/**
 * Vista base de Escritura.
 *
 * Es una sección del mundo, no una pestaña propia: no llama a la API de
 * pestañas ni modifica la navegación existente. En esta rebanada tampoco lee de
 * SQLite ni de IPC; recibe el mundo y los callbacks de navegación que usará
 * cuando se conecten capítulos, editor e ideas.
 */
import type { WorldDetail } from '../../shared/contracts/worlds';
import { Button } from '../components/button';
import { EmptyState } from '../components/empty-state';
import { useI18n } from '../i18n/provider';

/** Estado del contenido del manuscrito. */
export type WritingLoadState = 'loading' | 'ready' | 'error';

export interface WritingPageProps {
  /** Mundo de la sección; `null` cuando todavía no hay ninguno abierto. */
  readonly world: WorldDetail | null;
  /** Estado del manuscrito; por defecto, listo (sin datos que pintar aún). */
  readonly state?: WritingLoadState;
  /** Reintenta la carga cuando el estado es `error`. */
  readonly onRetry?: () => void;
  /**
   * Abre la pestaña de una ficha existente (menciones, ideas o referencias).
   *
   * Contrato para las rebanadas siguientes: esta vista aún no tiene contenido
   * interactivo, así que no se desestructura.
   */
  readonly onOpenEntity?: (entityId: string) => void;
  /**
   * Abre un capítulo en el editor.
   *
   * Contrato para las rebanadas siguientes: todavía no hay capítulos.
   */
  readonly onOpenChapter?: (chapterId: string) => void;
}

/**
 * Sección de Escritura de un mundo.
 *
 * Presentacional a propósito: no carga datos por su cuenta. El mundo identifica
 * el manuscrito y el estado llega desde fuera; sin contenido se explica el
 * vacío, y un error ofrece reintentar solo si el poseedor pasa el callback.
 */
export function WritingPage({
  world,
  state = 'ready',
  onRetry,
}: WritingPageProps) {
  const { messages } = useI18n();
  const writing = messages.writing;

  return (
    <div className="wc-page">
      <header className="wc-page__intro">
        <h2 className="wc-page__title">{writing.title}</h2>
        <p className="wc-page__section-lead">{writing.lead}</p>
      </header>

      {world === null ? (
        <EmptyState
          title={writing.noWorldTitle}
          description={writing.noWorldDescription}
        />
      ) : state === 'loading' ? (
        <p className="wc-page__status" role="status">
          {writing.loading}
        </p>
      ) : state === 'error' ? (
        <section className="wc-alert" role="alert">
          <h3 className="wc-alert__title">{writing.errorTitle}</h3>
          <p>{writing.errorDescription}</p>
          {onRetry === undefined ? null : (
            <div className="wc-alert__actions">
              <Button variant="secondary" onClick={onRetry}>
                {writing.retry}
              </Button>
            </div>
          )}
        </section>
      ) : (
        <EmptyState
          title={writing.emptyTitle}
          description={writing.emptyDescription(world.name)}
        />
      )}
    </div>
  );
}
