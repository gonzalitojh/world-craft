/**
 * Selector nativo de imágenes para la galería de fichas.
 *
 * Las rutas las produce Electron y se quedan en el proceso principal: el
 * renderer solo recibe los metadatos del asset ya importado. El diálogo se
 * abre sobre la ventana principal y no acepta selección de directorios.
 */
import { dialog, type OpenDialogOptions } from 'electron';

import { messages } from '../messages/es';
import { getMainWindow } from '../window';

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'];

/** El catálogo de mapas solo importa PNG y SVG. */
const MAP_ASSET_EXTENSIONS = ['png', 'svg'];

/** Abre el diálogo nativo y devuelve las rutas elegidas; vacío al cancelar. */
export async function pickImageFiles(): Promise<readonly string[]> {
  const options: OpenDialogOptions = {
    title: messages.assetsPicker.title,
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: messages.assetsPicker.filterName, extensions: IMAGE_EXTENSIONS },
    ],
  };
  const window = getMainWindow();
  const result =
    window === null
      ? await dialog.showOpenDialog(options)
      : await dialog.showOpenDialog(window, options);

  return result.canceled ? [] : result.filePaths;
}

/**
 * Selector nativo de assets cartográficos (PNG y SVG, varios a la vez).
 *
 * Devuelve las rutas elegidas o una lista vacía al cancelar. Las rutas se
 * quedan en el proceso principal: el renderer solo recibe los resúmenes.
 */
export async function pickMapAssetFiles(): Promise<readonly string[]> {
  const options: OpenDialogOptions = {
    title: messages.mapAssetsPicker.title,
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: messages.mapAssetsPicker.filterName,
        extensions: MAP_ASSET_EXTENSIONS,
      },
    ],
  };
  const window = getMainWindow();
  const result =
    window === null
      ? await dialog.showOpenDialog(options)
      : await dialog.showOpenDialog(window, options);

  return result.canceled ? [] : result.filePaths;
}

/**
 * Selector nativo de una sola imagen para el fondo raster de un mapa (#155).
 *
 * Devuelve la ruta elegida o `null` al cancelar. La ruta se queda en el proceso
 * principal: el renderer solo recibe el resumen del asset importado.
 */
export async function pickMapBackgroundFile(): Promise<string | null> {
  const options: OpenDialogOptions = {
    title: messages.maps.backgroundDialogTitle,
    properties: ['openFile'],
    filters: [
      {
        name: messages.maps.backgroundFilterName,
        extensions: IMAGE_EXTENSIONS,
      },
    ],
  };
  const window = getMainWindow();
  const result =
    window === null
      ? await dialog.showOpenDialog(options)
      : await dialog.showOpenDialog(window, options);

  if (result.canceled) {
    return null;
  }

  return result.filePaths[0] ?? null;
}
