/**
 * Página del editor raster v4 (#190).
 *
 * El host ya cargó el detalle y eligió este editor por `document.version === 4`.
 * Aquí se monta el viewport WebGL2, se resuelve el estado de pantalla y se
 * delega la presentación en la vista. No importa MapLibre ni Terra Draw.
 */
import { useMemo } from 'react';

import type { MapDetail } from '../../shared/contracts/maps';
import type { WorldDetail } from '../../shared/contracts/worlds';
import { createEmptyMapDocumentV4 } from '../../shared/maps/document-v4';
import { useRasterViewport } from '../raster/use-raster-viewport';
import {
  MapEditorRasterView,
  type RasterScreenStatus,
} from './map-editor-raster-view';
import '../styles/raster-editor.css';

type NotifyTone = 'success' | 'error' | 'info';

export interface MapEditorRasterPageProps {
  readonly world: WorldDetail;
  readonly detail: MapDetail;
  readonly onBack: () => void;
  readonly onNotify: (tone: NotifyTone, message: string) => void;
}

export function MapEditorRasterPage({
  detail,
  onBack,
}: MapEditorRasterPageProps) {
  const document = detail.document;
  const rasterDocument = useMemo(
    () =>
      document !== null && document.version === 4
        ? document
        : createEmptyMapDocumentV4(),
    [document],
  );
  const viewport = useRasterViewport({ document: rasterDocument });

  const valid = document !== null && document.version === 4;
  const status: RasterScreenStatus = !valid
    ? 'invalid'
    : viewport.status === 'unsupported'
      ? 'webgl-unsupported'
      : viewport.status === 'lost'
        ? 'lost'
        : viewport.status === 'loading'
          ? 'loading'
          : rasterDocument.operations.length === 0
            ? 'empty'
            : 'ready';

  return (
    <MapEditorRasterView
      detail={detail}
      status={status}
      camera={viewport.camera}
      viewport={viewport.viewport}
      actions={viewport.actions}
      setCanvasRef={viewport.setCanvasRef}
      setContainerRef={viewport.setContainerRef}
      onBack={onBack}
    />
  );
}
