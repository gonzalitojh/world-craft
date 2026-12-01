/**
 * Banda de instrumentos del editor de mapas (#154).
 *
 * Grupos `role="group"` con nombres accesibles y sin etiquetas visibles para que
 * quepa a 1024. Cada herramienta es un conmutador (`aria-pressed`) y su tooltip
 * añade el atajo; el motivo de un mando deshabilitado vive en el aviso visible
 * de la capa activa, no en el tooltip.
 */
import type { ReactNode, Ref } from 'react';

import type { MapLayer } from '../../../shared/maps/document';
import type { MapAutosaveState } from '../../maps/editor/autosave';
import type { MapEditorTool } from '../../maps/editor/shortcuts';
import { useI18n } from '../../i18n/provider';
import { Dialog } from '../dialog';
import { IconButton } from '../icon-button';
import { Menu, type MenuItem } from '../menu';
import {
  CartographyIcon,
  CircleToolIcon,
  ExitFullscreenIcon,
  ExportIcon,
  FitIcon,
  FullscreenIcon,
  ImportIcon,
  LineToolIcon,
  MeasureIcon,
  PanelsIcon,
  PointToolIcon,
  PolygonToolIcon,
  RectangleToolIcon,
  RedoIcon,
  SaveIcon,
  SelectToolIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './map-icons';

/** Valor estable de `data-tool`/`data-active-tool` para cada herramienta. */
export const MAP_EDITOR_TOOL_DATA: Readonly<Record<MapEditorTool, string>> = {
  select: 'select',
  point: 'point',
  linestring: 'line',
  polygon: 'polygon',
  rectangle: 'rectangle',
  circle: 'circle',
  // Herramienta efímera de #155: el control llega en F5; el valor estable ya
  // forma parte del contrato de datos.
  measure: 'measure',
};

export interface MapEditorToolbarProps {
  readonly mapReady: boolean;
  readonly activeLayer: MapLayer | null;
  readonly hasVisibleLayers: boolean;
  readonly hasVisibleFeatures: boolean;
  /** La capa activa existe, es visible y no está bloqueada. */
  readonly canImport: boolean;
  readonly tool: MapEditorTool;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly saveState: MapAutosaveState;
  readonly operationBusy: boolean;
  readonly panelsOpen: boolean;
  /** Aviso de capa activa oculta/bloqueada; describe las herramientas. */
  readonly noticeId: string | null;
  readonly labelsVisible: boolean;
  readonly labelCount: number;
  readonly snapEnabled: boolean;
  readonly scaleVisible: boolean;
  readonly legendVisible: boolean;
  readonly fullscreen: boolean;
  readonly fullscreenPending: boolean;
  /** Referencia al botón para devolverle el foco al salir de pantalla completa. */
  readonly fullscreenButtonRef: Ref<HTMLButtonElement>;
  readonly onSelectTool: (tool: MapEditorTool) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onSave: () => void;
  readonly onOpenExport: () => void;
  readonly onImport: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onFit: () => void;
  readonly onTogglePanels: () => void;
  readonly onToggleLabels: () => void;
  readonly onToggleSnap: () => void;
  readonly onToggleScale: () => void;
  readonly onToggleLegend: () => void;
  readonly onOpenBackground: () => void;
  readonly onToggleFullscreen: () => void;
}

function GroupDivider() {
  return <span className="wc-map-editor__toolbar-divider" aria-hidden="true" />;
}

export function MapEditorToolbar({
  mapReady,
  activeLayer,
  hasVisibleLayers,
  hasVisibleFeatures,
  canImport,
  tool,
  canUndo,
  canRedo,
  saveState,
  operationBusy,
  panelsOpen,
  noticeId,
  labelsVisible,
  labelCount,
  snapEnabled,
  scaleVisible,
  legendVisible,
  fullscreen,
  fullscreenPending,
  fullscreenButtonRef,
  onSelectTool,
  onUndo,
  onRedo,
  onSave,
  onOpenExport,
  onImport,
  onZoomIn,
  onZoomOut,
  onFit,
  onTogglePanels,
  onToggleLabels,
  onToggleSnap,
  onToggleScale,
  onToggleLegend,
  onOpenBackground,
  onToggleFullscreen,
}: MapEditorToolbarProps) {
  const { messages } = useI18n();
  const toolbar = messages.maps.editor.toolbar;
  const cartography = messages.maps.editor.cartography;
  const canSelect = mapReady && hasVisibleLayers;
  const canMeasure = mapReady && hasVisibleLayers;
  const layerUsable =
    activeLayer !== null && activeLayer.visible && !activeLayer.locked;
  const canDraw = mapReady && layerUsable;
  const drawDescription = noticeId ?? undefined;

  const toolButton = (
    value: MapEditorTool,
    kind: MapLayer['kind'] | null,
    label: string,
    shortcut: string,
    icon: ReactNode,
  ) => {
    const enabled =
      value === 'select'
        ? canSelect
        : canDraw && kind !== null && activeLayer?.kind === kind;
    const pressed = tool === value;

    return (
      <IconButton
        key={value}
        className="wc-map-editor__tool"
        label={label}
        tooltip={toolbar.withShortcut(label, shortcut)}
        icon={icon}
        pressed={pressed}
        disabled={!enabled}
        aria-describedby={
          !enabled && value !== 'select' && drawDescription !== undefined
            ? drawDescription
            : undefined
        }
        data-tool={MAP_EDITOR_TOOL_DATA[value]}
        aria-keyshortcuts={shortcut}
        onClick={() => {
          onSelectTool(value);
        }}
      />
    );
  };

  const saveEnabled =
    mapReady && (saveState === 'dirty' || saveState === 'error');
  const exportEnabled = mapReady && !operationBusy && hasVisibleLayers;
  const importEnabled = mapReady && !operationBusy && canImport;
  const cartographyItems: readonly MenuItem[] = [
    {
      id: 'labels',
      label: cartography.labels,
      role: 'menuitemcheckbox',
      checked: labelsVisible,
      disabled: labelCount === 0,
      description: labelCount === 0 ? cartography.labelsEmpty : undefined,
      onSelect: onToggleLabels,
    },
    {
      id: 'snap',
      label: toolbar.withShortcut(cartography.snap, 'A'),
      role: 'menuitemcheckbox',
      checked: snapEnabled,
      onSelect: onToggleSnap,
    },
    {
      id: 'scale',
      label: cartography.scale,
      role: 'menuitemcheckbox',
      checked: scaleVisible,
      onSelect: onToggleScale,
    },
    {
      id: 'legend',
      label: cartography.legend,
      role: 'menuitemcheckbox',
      checked: legendVisible,
      onSelect: onToggleLegend,
    },
    { id: 'cartography-separator', separator: true },
    {
      id: 'background',
      label: cartography.background,
      onSelect: onOpenBackground,
    },
  ];

  return (
    <div
      className="wc-map-editor__toolbar"
      role="presentation"
      data-toolbar="true"
    >
      <div
        className="wc-map-editor__toolbar-group"
        role="group"
        aria-label={toolbar.drawGroup}
      >
        {toolButton('select', null, toolbar.select, 'V', <SelectToolIcon />)}
        {toolButton('point', 'point', toolbar.point, 'P', <PointToolIcon />)}
        {toolButton('linestring', 'path', toolbar.line, 'L', <LineToolIcon />)}
        {toolButton(
          'polygon',
          'region',
          toolbar.polygon,
          'G',
          <PolygonToolIcon />,
        )}
        {toolButton(
          'rectangle',
          'region',
          toolbar.rectangle,
          'R',
          <RectangleToolIcon />,
        )}
        {toolButton(
          'circle',
          'region',
          toolbar.circle,
          'C',
          <CircleToolIcon />,
        )}
      </div>

      <GroupDivider />

      <div
        className="wc-map-editor__toolbar-group"
        role="group"
        aria-label={toolbar.historyGroup}
      >
        <IconButton
          label={toolbar.undo}
          tooltip={toolbar.withShortcut(toolbar.undo, 'Ctrl+Z')}
          icon={<UndoIcon />}
          disabled={!mapReady || !canUndo}
          aria-keyshortcuts="Control+Z"
          onClick={onUndo}
        />
        <IconButton
          label={toolbar.redo}
          tooltip={toolbar.withShortcut(toolbar.redo, 'Ctrl+Mayús+Z')}
          icon={<RedoIcon />}
          disabled={!mapReady || !canRedo}
          aria-keyshortcuts="Control+Shift+Z Control+Y"
          onClick={onRedo}
        />
      </div>

      <GroupDivider />

      <div
        className="wc-map-editor__toolbar-group"
        role="group"
        aria-label={toolbar.documentGroup}
      >
        <IconButton
          label={toolbar.save}
          tooltip={toolbar.withShortcut(toolbar.save, 'Ctrl+S')}
          icon={<SaveIcon />}
          disabled={!saveEnabled}
          aria-keyshortcuts="Control+S"
          onClick={onSave}
        />
        <span
          className="wc-map-editor__toolbar-inner-divider"
          aria-hidden="true"
        />
        <IconButton
          label={toolbar.export}
          tooltip={toolbar.export}
          icon={<ExportIcon />}
          disabled={!exportEnabled}
          onClick={onOpenExport}
        />
        <IconButton
          label={toolbar.import}
          tooltip={toolbar.import}
          icon={<ImportIcon />}
          disabled={!importEnabled}
          onClick={onImport}
        />
      </div>

      <GroupDivider />

      <div
        className="wc-map-editor__toolbar-group"
        role="group"
        aria-label={toolbar.viewGroup}
      >
        <IconButton
          label={toolbar.zoomOut}
          tooltip={toolbar.zoomOut}
          icon={<ZoomOutIcon />}
          disabled={!mapReady}
          aria-keyshortcuts="-"
          onClick={onZoomOut}
        />
        <IconButton
          label={toolbar.zoomIn}
          tooltip={toolbar.zoomIn}
          icon={<ZoomInIcon />}
          disabled={!mapReady}
          aria-keyshortcuts="+"
          onClick={onZoomIn}
        />
        <IconButton
          label={toolbar.fit}
          tooltip={toolbar.fit}
          icon={<FitIcon />}
          disabled={!mapReady || !hasVisibleFeatures}
          aria-keyshortcuts="0"
          onClick={onFit}
        />
        <span
          className="wc-map-editor__toolbar-inner-divider"
          aria-hidden="true"
        />
        <IconButton
          ref={fullscreenButtonRef}
          data-fullscreen-toggle="true"
          label={toolbar.fullscreen}
          tooltip={toolbar.withShortcut(
            fullscreen ? toolbar.exitFullscreen : toolbar.fullscreen,
            'F11',
          )}
          icon={fullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
          pressed={fullscreen}
          loading={fullscreenPending}
          disabled={!mapReady}
          aria-keyshortcuts="F11"
          onClick={onToggleFullscreen}
        />
      </div>

      <GroupDivider />

      <div
        className="wc-map-editor__toolbar-group"
        role="group"
        aria-label={toolbar.cartographyGroup}
      >
        <IconButton
          label={toolbar.measure}
          tooltip={toolbar.withShortcut(toolbar.measure, 'M')}
          icon={<MeasureIcon />}
          pressed={tool === 'measure'}
          disabled={!canMeasure}
          aria-keyshortcuts="M"
          data-tool={MAP_EDITOR_TOOL_DATA.measure}
          onClick={() => {
            onSelectTool(tool === 'measure' ? 'select' : 'measure');
          }}
        />
        <Menu
          label={toolbar.cartographyMenu}
          triggerTooltip={toolbar.cartographyMenu}
          triggerIcon={<CartographyIcon />}
          checkable
          align="start"
          disabled={!mapReady}
          items={cartographyItems}
        />
      </div>

      <GroupDivider />

      <div
        className="wc-map-editor__toolbar-group wc-map-editor__toolbar-group--panels"
        role="group"
        aria-label={toolbar.panelsGroup}
      >
        <IconButton
          label={toolbar.panels}
          tooltip={toolbar.panels}
          icon={<PanelsIcon />}
          pressed={panelsOpen}
          aria-expanded={panelsOpen}
          aria-controls="wc-map-editor-panel"
          onClick={onTogglePanels}
        />
      </div>
    </div>
  );
}

export interface MapShortcutsDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

/** Diálogo compacto con la tabla completa de atajos. */
export function MapShortcutsDialog({ open, onClose }: MapShortcutsDialogProps) {
  const { messages } = useI18n();
  const shortcuts = messages.maps.editor.shortcuts;

  const rows = [
    { key: 'tools', keys: shortcuts.keys.tools, label: shortcuts.rows.tools },
    {
      key: 'measure',
      keys: shortcuts.keys.measure,
      label: shortcuts.rows.measure,
    },
    { key: 'mode', keys: shortcuts.keys.mode, label: shortcuts.rows.mode },
    { key: 'snap', keys: shortcuts.keys.snap, label: shortcuts.rows.snap },
    {
      key: 'features',
      keys: shortcuts.keys.features,
      label: shortcuts.rows.features,
    },
    { key: 'nudge', keys: shortcuts.keys.nudge, label: shortcuts.rows.nudge },
    {
      key: 'addPoint',
      keys: shortcuts.keys.addPoint,
      label: shortcuts.rows.addPoint,
    },
    { key: 'undo', keys: shortcuts.keys.undo, label: shortcuts.rows.undo },
    { key: 'redo', keys: shortcuts.keys.redo, label: shortcuts.rows.redo },
    { key: 'save', keys: shortcuts.keys.save, label: shortcuts.rows.save },
    {
      key: 'delete',
      keys: shortcuts.keys.delete,
      label: shortcuts.rows.delete,
    },
    {
      key: 'cancel',
      keys: shortcuts.keys.cancel,
      label: shortcuts.rows.cancel,
    },
    {
      key: 'finish',
      keys: shortcuts.keys.finish,
      label: shortcuts.rows.finish,
    },
    { key: 'pan', keys: shortcuts.keys.pan, label: shortcuts.rows.pan },
    { key: 'zoom', keys: shortcuts.keys.zoom, label: shortcuts.rows.zoom },
    { key: 'fit', keys: shortcuts.keys.fit, label: shortcuts.rows.fit },
    {
      key: 'fullscreen',
      keys: shortcuts.keys.fullscreen,
      label: shortcuts.rows.fullscreen,
    },
    {
      key: 'reorder',
      keys: shortcuts.keys.reorder,
      label: shortcuts.rows.reorder,
    },
  ];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={shortcuts.title}
      actions={null}
    >
      <dl className="wc-map-editor__shortcuts">
        {rows.map((row) => (
          <div className="wc-map-editor__shortcut" key={row.key}>
            <dt>{row.label}</dt>
            <dd>{row.keys}</dd>
          </div>
        ))}
      </dl>
      <p className="wc-map-editor__shortcuts-note">{shortcuts.pointerLimit}</p>
    </Dialog>
  );
}
