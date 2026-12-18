/**
 * Guards de sesión: permisos restringidos, descargas bloqueadas y cancelación
 * de peticiones remotas.
 *
 * Todo permiso del navegador (cámara, micrófono, notificaciones, ubicación...)
 * se deniega salvo `fullscreen`, que exige la Fullscreen API del lienzo del
 * editor. Las descargas se cancelan en origen y las peticiones HTTP(S) y
 * WebSocket se cancelan salvo el loopback que Vite necesita en desarrollo
 * (ADR 0004).
 */
import type { Session } from 'electron';

import { isRemoteRequest } from './guards';

/**
 * Idiomas admitidos por el corrector, en orden de preferencia. La lista es
 * extensible sin cambiar la UI: basta con añadir códigos que Chromium soporte.
 */
export const SPELLCHECK_LANGUAGES: readonly string[] = ['es'];

/**
 * Configura el corrector con los idiomas admitidos que la sesión tenga
 * disponibles. `setSpellCheckerLanguages` lanza un error si recibe un idioma
 * desconocido, así que se descartan los que no estén instalados.
 */
function configureSpellChecker(ses: Session): void {
  const available = new Set(ses.availableSpellCheckerLanguages);
  const languages = SPELLCHECK_LANGUAGES.filter((language) =>
    available.has(language),
  );

  if (languages.length > 0) {
    ses.setSpellCheckerLanguages([...languages]);
  }
}

/** Instala los guards sobre una sesión de Electron. */
export function registerSessionGuards(
  ses: Session,
  options: { readonly development: boolean },
): void {
  configureSpellChecker(ses);

  // La pantalla completa del editor se pide desde la página; cualquier otro
  // permiso (media, notificaciones, ubicación...) sigue denegado.
  ses.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'fullscreen');
  });

  ses.setPermissionCheckHandler((_contents, permission) => {
    return permission === 'fullscreen';
  });

  // `will-download` vive en la sesión, no en `webContents`. Sin descargas no
  // hay escritura de archivos iniciada desde el renderer.
  ses.on('will-download', (event) => {
    event.preventDefault();
  });

  ses.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, callback) => {
      callback({ cancel: isRemoteRequest(details.url, options) });
    },
  );
}
