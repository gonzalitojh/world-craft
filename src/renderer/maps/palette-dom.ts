/**
 * Lectura de la paleta del visor desde el DOM.
 *
 * Se separa de `palette.ts` para que la resolución pura se pueda probar en
 * Node. Este módulo solo se importa desde el chunk diferido del visor.
 */
import { resolveMapPalette, type MapPalette } from './palette';

/**
 * Lee la paleta del documento en el tema activo.
 *
 * Los alias `--wc-map-*` y los roles `--entity-*` se resuelven con el tema
 * actual. Se llama tras montar el mapa y en cada cambio de `data-theme`; no
 * crea ningún estado propio.
 */
export function readMapPalette(
  element: Element = document.documentElement,
): MapPalette {
  const computed = getComputedStyle(element);

  return resolveMapPalette((token) => computed.getPropertyValue(token));
}
