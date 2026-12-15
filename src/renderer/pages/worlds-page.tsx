import type { WorldSummary } from '../../shared/contracts/worlds';
import { Button } from '../components/button';
import { EmptyState } from '../components/empty-state';
import {
  WorldCard,
  type WorldCardActions,
} from '../components/worlds/world-card';
import { useI18n } from '../i18n/provider';

/** Estado de carga de la biblioteca de mundos que pinta el selector. */
export type WorldLibraryState = 'loading' | 'ready' | 'error';

export interface WorldsPageProps {
  readonly worlds: readonly WorldSummary[];
  readonly state: WorldLibraryState;
  readonly actions: WorldCardActions;
  readonly onCreate: () => void;
  readonly onRetry: () => void;
}

/**
 * Selector de mundos.
 *
 * Muestra la rejilla de tarjetas o el estado vacío; elegir una tarjeta abre ese
 * mundo. La lista ya viene aislada por mundo y sin filas en papelera, así que no
 * hay búsqueda ni filtros locales.
 */
export function WorldsPage({
  worlds,
  state,
  actions,
  onCreate,
  onRetry,
}: WorldsPageProps) {
  const { messages } = useI18n();

  if (state === 'loading') {
    return (
      <div className="wc-page">
        <p className="wc-page__status" role="status">
          {messages.worlds.list.loading}
        </p>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="wc-page">
        <section className="wc-alert" role="alert">
          <h2 className="wc-alert__title">{messages.worlds.list.errorTitle}</h2>
          <p>{messages.worlds.list.errorDescription}</p>
          <Button variant="secondary" onClick={onRetry}>
            {messages.worlds.list.retry}
          </Button>
        </section>
      </div>
    );
  }

  if (worlds.length === 0) {
    return (
      <div className="wc-page">
        <EmptyState
          title={messages.worlds.list.emptyTitle}
          description={messages.worlds.list.emptyDescription}
          action={
            <Button onClick={onCreate}>{messages.worlds.actions.create}</Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="wc-page">
      <ul className="wc-world-grid">
        {worlds.map((world) => (
          <li className="wc-world-grid__item" key={world.id}>
            <WorldCard world={world} actions={actions} />
          </li>
        ))}
      </ul>
    </div>
  );
}
