/**
 * Tipos de navegación del shell.
 *
 * Viven en un módulo `.ts` sin JSX para que las pruebas unitarias de Node
 * puedan importarlos sin arrastrar el renderer de React. `graph` y `writing`
 * son secciones del mundo, no destinos globales del rail.
 */
export type AppView =
  | 'search'
  | 'worlds'
  | 'world'
  | 'entities'
  | 'entity'
  | 'maps'
  | 'map'
  | 'graph'
  | 'writing'
  | 'writing-chapter'
  | 'trash'
  | 'settings'
  | 'samples';

/**
 * Vistas con entrada propia en la navegación del rail.
 *
 * `worlds` representa el selector de mundo, primera entrada desde #268.
 */
export type AppNavView = 'worlds' | 'trash' | 'settings';

/** Acción primaria contextual de la barra superior. */
export interface ShellPrimaryAction {
  readonly label: string;
  readonly onSelect: () => void;
  readonly disabled?: boolean;
}
