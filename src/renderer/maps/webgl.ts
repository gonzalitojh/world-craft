/**
 * Sonda WebGL2 del visor de mapas (#153).
 *
 * MapLibre 6 exige WebGL2. Se crea un lienzo desechable y se libera el
 * contexto antes de montar el mapa, para no dejar un contexto vivo cuando la
 * sesión no puede mostrar el visor.
 */
export function supportsWebGl2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2');

    if (context === null) {
      return false;
    }

    context.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}
