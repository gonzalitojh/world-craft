/**
 * Editor vectorial v3 (#154), movido desde `map-editor-page` en #190.
 *
 * El host ya cargó el detalle y comprobó que el documento es v3; esta página
 * monta el hook de MapLibre/Terra Draw, resuelve el diálogo de descarte y pinta
 * la vista presentacional. Se carga con `lazy()` para que MapLibre y Terra Draw
 * solo entren en este chunk.
 */
import { useEffect, useRef, useState } from 'react';

import type { MapDetail } from '../../shared/contracts/maps';
import type { WorldDetail } from '../../shared/contracts/worlds';
import { createEmptyMapDocument } from '../../shared/maps/document';
import { DEFAULT_MAP_STYLE } from '../../shared/maps/style';
import { useI18n } from '../i18n/provider';
import { useMapEditor } from '../hooks/use-map-editor';
import { EditorAlert } from '../components/maps/editor-alert';
import { Button } from '../components/button';
import { MapEditorExitDialog } from '../components/maps/map-editor-exit-dialog';
import { MapEditorView, type MapEditorScreenStatus } from './map-editor-view';

type NotifyTone = 'success' | 'error' | 'info';

/** Documento vacío estable para el hook mientras la carga no ha terminado. */
const EMPTY_DOCUMENT = createEmptyMapDocument();

export interface MapEditorVectorPageProps {
  readonly world: WorldDetail;
  readonly detail: MapDetail;
  readonly onBack: () => void;
  readonly onNotify: (tone: NotifyTone, message: string) => void;
}

export function MapEditorVectorPage({
  world,
  detail,
  onBack,
  onNotify,
}: MapEditorVectorPageProps) {
  const { messages } = useI18n();
  const [exitOpen, setExitOpen] = useState(false);
  const [exitPending, setExitPending] = useState(false);
  const mapDocument =
    detail.document !== null && detail.document.version === 3
      ? detail.document
      : null;

  const editor = useMapEditor({
    worldId: world.id,
    mapId: detail.id,
    mapName: detail.name,
    initialDocument: mapDocument ?? EMPTY_DOCUMENT,
    initialRevision: detail.revision,
    style: detail.style ?? DEFAULT_MAP_STYLE,
    bounds: detail.bounds,
    active: mapDocument !== null,
    retryToken: 0,
    onNotify,
  });

  const saveRef = useRef(editor.state.save);

  useEffect(() => {
    saveRef.current = editor.state.save;
  }, [editor.state.save]);

  const status: MapEditorScreenStatus =
    mapDocument === null
      ? 'invalid'
      : editor.state.status === 'webgl'
        ? 'webgl'
        : editor.state.status === 'engine' ||
            editor.state.status === 'tools-error'
          ? 'engine'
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
    await editor.actions.saveNow();
    // Se deja un turno para que el hook publique el estado del guardado antes
    // de decidir si se puede navegar.
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
    const current = saveRef.current;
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

  if (mapDocument === null) {
    return (
      <div className="wc-page wc-map-viewer wc-map-editor">
        <header className="wc-page__header wc-map-viewer__bar wc-map-editor__bar">
          <Button variant="ghost" onClick={onBack}>
            {messages.maps.editor.back}
          </Button>
        </header>
        <EditorAlert
          title={messages.maps.editor.canvas.invalidTitle}
          description={messages.maps.editor.canvas.invalidDescription}
        >
          <Button variant="secondary" onClick={onBack}>
            {messages.maps.editor.canvas.backToMaps}
          </Button>
        </EditorAlert>
      </div>
    );
  }

  return (
    <>
      <MapEditorView
        status={status}
        detail={detail}
        state={editor.state}
        actions={editor.actions}
        containerRef={editor.containerRef}
        onBack={handleBack}
        onRetryLoad={onBack}
        onRetryEngine={editor.actions.retry}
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
