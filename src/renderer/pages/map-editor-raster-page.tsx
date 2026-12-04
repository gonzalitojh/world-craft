/**
 * Página del editor raster v4 (#190, ampliada en #191).
 *
 * El host ya cargó el detalle y eligió este editor por `document.version === 4`.
 * Aquí se monta el viewport WebGL2, el hook del documento y la salida con
 * cambios; la presentación se delega en la vista. No importa MapLibre ni Terra
 * Draw.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import type { MapDetail } from '../../shared/contracts/maps';
import type { WorldDetail } from '../../shared/contracts/worlds';
import { createEmptyMapDocumentV4 } from '../../shared/maps/document-v4';
import { MapConflictBanner } from '../components/maps/map-conflict-banner';
import { MapEditorExitDialog } from '../components/maps/map-editor-exit-dialog';
import { useRasterEditor } from '../hooks/use-raster-editor';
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
  world,
  detail,
  onBack,
  onNotify,
}: MapEditorRasterPageProps) {
  const document = detail.document;
  const rasterDocument = useMemo(
    () =>
      document !== null && document.version === 4
        ? document
        : createEmptyMapDocumentV4(),
    [document],
  );
  const editor = useRasterEditor({
    worldId: world.id,
    mapId: detail.id,
    mapName: detail.name,
    initialDocument: rasterDocument,
    initialRevision: detail.revision,
    style: detail.style,
    onNotify,
  });
  // El viewport observa el documento vivo del editor: cada cambio publicado por
  // el hook (capas, operaciones, escala…) vuelve a pintar sin recrear WebGL2 ni
  // reiniciar la cámara.
  const viewport = useRasterViewport({ document: editor.state.document });
  const [exitOpen, setExitOpen] = useState(false);
  const [exitPending, setExitPending] = useState(false);
  const [dismissedConflictRevision, setDismissedConflictRevision] = useState<
    number | null
  >(null);
  const saveRef = useRef(editor.state.save);

  useEffect(() => {
    saveRef.current = editor.state.save;
  }, [editor.state.save]);

  const valid = document !== null && document.version === 4;
  const status: RasterScreenStatus = !valid
    ? 'invalid'
    : viewport.status === 'unsupported'
      ? 'webgl-unsupported'
      : viewport.status === 'lost'
        ? 'lost'
        : viewport.status === 'loading'
          ? 'loading'
          : editor.state.document.operations.length === 0
            ? 'empty'
            : 'ready';

  const handleBack = (): void => {
    const save = saveRef.current;

    if (save.dirty || save.state === 'error' || save.state === 'conflict') {
      setExitOpen(true);
      return;
    }

    onBack();
  };

  const handleSaveAndExit = async (): Promise<void> => {
    setExitPending(true);
    // El hook devuelve la instantánea final del controlador: no se depende de
    // que React haya publicado aún el último estado.
    const current = await editor.actions.saveNow();

    setExitPending(false);

    if (
      current.dirty ||
      current.state === 'error' ||
      current.state === 'conflict'
    ) {
      return;
    }

    setExitOpen(false);
    onBack();
  };

  const handleDiscardAndExit = async (): Promise<void> => {
    setExitPending(true);
    await editor.actions.discardChanges();
    setExitPending(false);
    setExitOpen(false);
    onBack();
  };

  const conflictRevision =
    editor.state.conflictRevision ?? editor.state.save.revision;
  const conflictVisible =
    editor.state.save.state === 'conflict' &&
    dismissedConflictRevision !== conflictRevision;

  return (
    <>
      <MapEditorRasterView
        detail={detail}
        status={status}
        camera={viewport.camera}
        viewport={viewport.viewport}
        actions={viewport.actions}
        documentState={editor.state}
        documentActions={editor.actions}
        conflictBanner={
          conflictVisible ? (
            <MapConflictBanner
              mapName={detail.name}
              onReload={editor.actions.reloadAfterConflict}
              onSaveCopy={editor.actions.saveAsCopy}
              onKeepEditing={() => {
                setDismissedConflictRevision(conflictRevision);
              }}
            />
          ) : null
        }
        onResolveConflict={() => {
          setDismissedConflictRevision(null);
        }}
        setCanvasRef={viewport.setCanvasRef}
        setOperationsCanvasRef={viewport.setOperationsCanvasRef}
        setContainerRef={viewport.setContainerRef}
        onBack={handleBack}
      />
      {exitOpen ? (
        <MapEditorExitDialog
          open
          saveState={editor.state.save.state}
          pending={exitPending}
          onStay={() => {
            if (!exitPending) {
              setExitOpen(false);
            }
          }}
          onSaveAndExit={() => {
            void handleSaveAndExit();
          }}
          onDiscardAndExit={() => {
            void handleDiscardAndExit();
          }}
        />
      ) : null}
    </>
  );
}
