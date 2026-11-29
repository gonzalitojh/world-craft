/**
 * Accesibilidad del lienzo del visor de mapas (#153).
 *
 * Módulo puro: devuelve los atributos ARIA y el texto de estado sin tocar el
 * DOM. El lienzo es un único tab stop con `role="application"`; las features no
 * se enumeran una a una, y el equivalente textual es la lista de capas.
 */

/** Id del texto de ayuda visible bajo el lienzo. */
export const MAP_CANVAS_HELP_ID = 'wc-map-help';

/** Id de la ayuda visible del editor de mapas (#154). */
export const MAP_EDITOR_CANVAS_HELP_ID = 'wc-map-editor-help';

/** Atajos que anuncia el lienzo. */
export const MAP_CANVAS_KEY_SHORTCUTS =
  'ArrowUp ArrowDown ArrowLeft ArrowRight + - 0';

/** Atributos ARIA del contenedor del lienzo de MapLibre. */
export interface MapCanvasAttributes {
  readonly role: 'application';
  readonly 'aria-label': string;
  readonly 'aria-describedby': string;
  readonly tabIndex: 0;
  readonly 'aria-keyshortcuts': string;
}

/** Construye los atributos accesibles del lienzo para un mapa con nombre. */
export function mapCanvasAttributes(
  label: string,
  helpId: string = MAP_CANVAS_HELP_ID,
): MapCanvasAttributes {
  return {
    role: 'application',
    'aria-label': label,
    'aria-describedby': helpId,
    tabIndex: 0,
    'aria-keyshortcuts': MAP_CANVAS_KEY_SHORTCUTS,
  };
}

/**
 * Formatea el zoom visible con la misma utilidad `Intl` del renderer.
 *
 * Se inyecta el formateador para poder probarlo en Node y para no duplicar
 * reglas de idioma. Siempre hay un decimal para que el estado no salte de
 * «Zoom 3» a «Zoom 3,4».
 */
export function formatZoomLabel(
  zoom: number,
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string,
): string {
  const safe = Number.isFinite(zoom) ? zoom : 0;

  return formatNumber(safe, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}
