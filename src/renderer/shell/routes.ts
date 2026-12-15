import {
  PERSISTED_APP_VIEWS,
  type PersistedAppView,
} from '../../shared/contracts/preferences';
import { resolveInternalView } from './internal-views';
import type { AppView } from './views';

/**
 * Ruta de la página de Ajustes.
 *
 * El hash es estable para que el enlace pueda restaurarse al recargar la
 * ventana y para que la navegación no dependa de estado en memoria.
 */
export const SETTINGS_HASH = '#/settings';

/**
 * Resuelve una vista de producto a partir del hash de la ventana.
 *
 * Delega primero en las vistas internas (Muestras) para conservar su acceso
 * reservado. El resto de hashes desconocidos devuelve `null`; el consumidor
 * decide la vista de respaldo (Inicio), nunca Muestras.
 */
export function resolveAppView(hash: string): AppView | null {
  const internal = resolveInternalView(hash);

  if (internal !== null) {
    return internal;
  }

  return hash.trim().toLowerCase() === SETTINGS_HASH ? 'settings' : null;
}

/**
 * Indica si una vista se puede recordar en `lastView`.
 *
 * Las vistas internas (Muestras) nunca se persisten: son herramientas de
 * desarrollo y no deben restaurarse como última pantalla de producto. También
 * actúa de guarda de tipo para el parche de preferencias: `home` sigue en el
 * contrato persistido por compatibilidad con datos antiguos, pero ya no es una
 * vista de la aplicación (#269).
 */
export function isPersistedView(
  view: AppView,
): view is Extract<PersistedAppView, AppView> {
  return (PERSISTED_APP_VIEWS as readonly string[]).includes(view);
}
