/**
 * Utilidades de texto de la sección de escritura.
 *
 * Las comparten el servicio de capítulos y el historial de versiones: recortar
 * vistas previas sin partir pares sustitutos y contar palabras ignorando los
 * marcadores que el texto plano añade a los ítems de lista.
 */

/** Recorta un texto sin partir un par sustituto (emoji). */
export function truncateText(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }

  const last = text.charCodeAt(max - 1);
  const isHighSurrogate = last >= 0xd800 && last <= 0xdbff;

  return text.slice(0, isHighSurrogate ? max - 1 : max);
}

/**
 * Palabras separadas por espacios en blanco; texto vacío cuenta cero.
 *
 * El texto plano de las listas incluye el marcador del ítem (`•` o `1.`), que
 * no es una palabra del autor y se descarta al contar.
 */
export function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0 && !isListMarker(token)).length;
}

function isListMarker(token: string): boolean {
  return token === '•' || /^\d+\.$/.test(token);
}
