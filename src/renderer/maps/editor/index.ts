/**
 * Superficie pública del dominio puro del editor de mapas (#154).
 *
 * F4 (hook de MapLibre/Terra Draw) consume estos módulos; F5 solo usa la UI. El
 * editor no importa React, Electron ni MapLibre en esta capa.
 *
 * - `document-ops`: operaciones inmutables y validadas sobre el documento v2.
 * - `history`: snapshots con 50 pasos y 32 MiB.
 * - `autosave`: debounce, maxWait, reintentos y conflicto.
 * - `geometry`: normalización de borradores, hit test y proyección de geometría.
 * - `selection`: reglas de edición y selección superior.
 * - `shortcuts`: teclado a comandos y `aria-keyshortcuts`.
 * - `svg` y `export-plan`: exportación determinista SVG/GeoJSON/PNG.
 * - `apply`: fuentes, capas y pintura para el render diferencial.
 * - `projection`: Web Mercator puro para pantalla y exportación.
 */

export * from './document-ops';
export * from './history';
export * from './autosave';
export * from './geometry';
export * from './selection';
export * from './shortcuts';
export * from './svg';
export * from './export-plan';
export * from './apply';
export * from './projection';

export type { MapCaptureCamera, MapCapturePlan } from '../capture-plan';
